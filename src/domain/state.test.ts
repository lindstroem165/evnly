import { describe, expect, it } from 'vitest';
import { computeState, undoLast } from './state';
import { EventBody, GK_SLOT, Match, MatchEvent } from './types';

const MIN = 60_000;
const T0 = 1_700_000_000_000;

/** 2+1 auf dem Feld ("1-1"), 5 Kinder: g=TW, a,b Feld, c,d Bank */
function baseMatch(): Match {
  return {
    id: 'm',
    createdAt: T0,
    date: '2026-12-02',
    format: { fieldPlayers: 2, halves: 2, halfMinutes: 20 },
    formation: '1-1',
    presentIds: ['g', 'a', 'b', 'c', 'd'],
    lineup: { [GK_SLOT]: 'g', r0c0: 'a', r1c0: 'b' },
    status: 'live',
    events: [],
  };
}

let n = 0;
function ev(m: Match, atMin: number, body: EventBody, g?: string): MatchEvent {
  const e = { ...body, id: `e${n++}`, t: T0 + atMin * MIN, g: g ?? `g${n}` } as MatchEvent;
  m.events.push(e);
  return e;
}
const at = (min: number) => T0 + min * MIN;

describe('Spieluhr', () => {
  it('vor dem Anpfiff läuft nichts', () => {
    const s = computeState(baseMatch(), at(10));
    expect(s.phase).toBe('pre');
    expect(s.gameMs).toBe(0);
    expect(s.players.a.totalMs).toBe(0);
  });

  it('zählt nur, während die Uhr läuft (Pause)', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 5, { type: 'clock_stop' });
    ev(m, 8, { type: 'clock_start' }); // 3 min Unterbrechung
    const s = computeState(m, at(10));
    expect(s.phase).toBe('running');
    expect(s.halfMs).toBe(7 * MIN);
    expect(s.players.a.fieldMs).toBe(7 * MIN);
    expect(s.players.g.gkMs).toBe(7 * MIN);
    expect(s.players.c.totalMs).toBe(0);
  });

  it('ist im Pausenzustand eingefroren', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 5, { type: 'clock_stop' });
    expect(computeState(m, at(6)).phase).toBe('paused');
    expect(computeState(m, at(60)).players.a.totalMs).toBe(5 * MIN);
  });

  it('Hintergrund/gesperrt: Zeit stimmt, egal wann neu berechnet wird', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    // App war 13 Minuten im Hintergrund, kein einziger Tick dazwischen
    const s = computeState(m, at(13) + 500);
    expect(s.halfMs).toBe(13 * MIN + 500);
    expect(s.players.b.fieldMs).toBe(13 * MIN + 500);
    // Neu laden (gleiche Events, gleiches now) ⇒ gleiches Ergebnis
    const copy = JSON.parse(JSON.stringify(m)) as Match;
    expect(computeState(copy, at(13) + 500)).toEqual(s);
  });

  it('Halbzeit stoppt die Uhr und setzt die Halbzeit-Uhr zurück', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 21, { type: 'half_end' }); // 1 min Nachspielzeit
    let s = computeState(m, at(30));
    expect(s.phase).toBe('halftime');
    expect(s.half).toBe(1);
    expect(s.halfMs).toBe(0);
    expect(s.gameMs).toBe(21 * MIN);
    ev(m, 31, { type: 'clock_start' });
    s = computeState(m, at(36));
    expect(s.phase).toBe('running');
    expect(s.halfMs).toBe(5 * MIN);
    expect(s.players.a.totalMs).toBe(26 * MIN);
    ev(m, 51, { type: 'half_end' });
    s = computeState(m, at(70));
    expect(s.phase).toBe('ended');
    expect(s.players.a.totalMs).toBe(41 * MIN);
  });

  it('Uhr läuft rückwärts (Systemzeit verstellt) ⇒ keine negativen Zeiten', () => {
    const m = baseMatch();
    ev(m, 10, { type: 'clock_start' });
    const s = computeState(m, at(5));
    expect(s.players.a.totalMs).toBe(0);
  });
});

describe('Wechsel', () => {
  it('Einwechslung übernimmt die Position, Ausgewechselter sitzt auf der Bank', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 6, { type: 'sub', slot: 'r0c0', inId: 'c', outId: 'a' });
    const s = computeState(m, at(10));
    expect(s.lineup.r0c0).toBe('c');
    expect(s.players.a.status).toBe('bench');
    expect(s.players.c.status).toBe('field');
    expect(s.players.a.fieldMs).toBe(6 * MIN);
    expect(s.players.c.fieldMs).toBe(4 * MIN);
    expect(s.players.c.sinceGameMs).toBe(6 * MIN);
    expect(s.players.c.roleMs.ABW).toBe(4 * MIN);
  });

  it('Positionstausch und Torwartwechsel mit Feldspieler', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 4, { type: 'swap', a: 'a', b: 'g' });
    const s = computeState(m, at(10));
    expect(s.lineup[GK_SLOT]).toBe('a');
    expect(s.players.a.gkMs).toBe(6 * MIN);
    expect(s.players.a.fieldMs).toBe(4 * MIN);
    expect(s.players.g.status).toBe('field');
    expect(s.players.g.gkMs).toBe(4 * MIN);
  });

  it('Wechsel in der Pause/Halbzeit kostet keine Spielzeit', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 20, { type: 'half_end' });
    ev(m, 22, { type: 'sub', slot: 'r0c0', inId: 'c', outId: 'a' });
    ev(m, 30, { type: 'clock_start' });
    const s = computeState(m, at(35));
    expect(s.players.a.totalMs).toBe(20 * MIN);
    expect(s.players.c.totalMs).toBe(5 * MIN);
  });

  it('nicht verfügbar: Zeit stoppt, Position wird frei, Soll läuft nicht weiter', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 5, { type: 'unavailable', playerId: 'a' });
    let s = computeState(m, at(10));
    expect(s.players.a.status).toBe('out');
    expect(s.lineup.r0c0).toBeNull();
    expect(s.players.a.totalMs).toBe(5 * MIN);
    const expectedA = s.players.a.expectedMs;
    // Lücke auffüllen
    ev(m, 10, { type: 'sub', slot: 'r0c0', inId: 'c', outId: null });
    ev(m, 15, { type: 'available', playerId: 'a' });
    s = computeState(m, at(15));
    expect(s.players.a.status).toBe('bench');
    expect(s.players.a.expectedMs).toBeCloseTo(expectedA, 5); // während "out" kein Soll
    expect(s.players.c.fieldMs).toBe(5 * MIN);
  });
});

describe('Faire Soll-Zeit (Ampel)', () => {
  it('Soll = Plätze × Zeit / verfügbare Kinder', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    const s = computeState(m, at(10));
    // 3 Plätze, 5 Kinder ⇒ 6 min Soll für jeden
    for (const id of m.presentIds) expect(s.players[id].expectedMs).toBeCloseTo(6 * MIN, 5);
    expect(s.players.a.deltaMs).toBeCloseTo(4 * MIN, 5);
    expect(s.players.c.deltaMs).toBeCloseTo(-6 * MIN, 5);
    // Summe der Abweichungen = 0
    const sum = Object.values(s.players).reduce((x, p) => x + p.deltaMs, 0);
    expect(Math.abs(sum)).toBeLessThan(1);
  });
});

describe('Tore', () => {
  it('Spielstand und Torschützen mit Minute', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 3, { type: 'goal', side: 'us', scorerId: 'b' });
    ev(m, 7, { type: 'goal', side: 'them' });
    ev(m, 9, { type: 'goal', side: 'us' });
    const s = computeState(m, at(10));
    expect(s.score).toEqual({ us: 2, them: 1 });
    expect(s.goals[0]).toMatchObject({ scorerId: 'b', half: 0, halfMs: 3 * MIN });
  });
});

describe('Rückgängig', () => {
  it('entfernt die letzte Aktion inkl. aller Events der Gruppe', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 8, { type: 'sub', slot: 'r0c0', inId: 'c', outId: 'a' }, 'G');
    ev(m, 8, { type: 'sub', slot: 'r1c0', inId: 'd', outId: 'b' }, 'G');
    ev(m, 8, { type: 'plan_done', entryId: 'p1' }, 'G');
    const { events, removed } = undoLast(m.events);
    expect(removed).toHaveLength(3);
    const s = computeState({ ...m, events }, at(10));
    expect(s.lineup.r0c0).toBe('a');
    expect(s.players.a.fieldMs).toBe(10 * MIN); // Zeit wird korrekt zurückgerechnet
    expect(s.players.c.totalMs).toBe(0);
    expect(s.plan.p1).toBeUndefined();
  });

  it('versehentliche Pause rückgängig ⇒ Zeit läuft durch, als wäre nichts passiert', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 5, { type: 'clock_stop' });
    const { events } = undoLast(m.events);
    const s = computeState({ ...m, events }, at(9));
    expect(s.phase).toBe('running');
    expect(s.halfMs).toBe(9 * MIN);
  });

  it('versehentliche Halbzeit rückgängig', () => {
    const m = baseMatch();
    ev(m, 0, { type: 'clock_start' });
    ev(m, 12, { type: 'half_end' });
    const { events } = undoLast(m.events);
    const s = computeState({ ...m, events }, at(14));
    expect(s.half).toBe(0);
    expect(s.halfMs).toBe(14 * MIN);
  });

  it('leeres Log', () => {
    expect(undoLast([]).removed).toEqual([]);
  });
});

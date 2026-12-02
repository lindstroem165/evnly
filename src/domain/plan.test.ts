import { describe, expect, it } from 'vitest';
import { formationSlots } from './formation';
import { changePoints, createPlan, dueEntry, generatePlan, replan, simulatePlan } from './plan';
import { computeState } from './state';
import { resolveEntry, suggestSwaps, toEvents } from './suggest';
import {
  DEFAULT_PLAN_CONFIG,
  EventBody,
  Id,
  Match,
  MatchEvent,
  PlanConfig,
  PlanEntry,
  Player,
} from './types';

const MIN = 60_000;
const T0 = 1_700_000_000_000;

function roster(n: number): Record<Id, Player> {
  const r: Record<Id, Player> = {};
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    r[id] = { id, name: id, roles: [], isGoalie: i === 0 || i === 1, createdAt: 0 };
  }
  return r;
}

function e7Match(present: number, formation = '2-3-1'): Match {
  const players = Object.keys(roster(present));
  const slots = formationSlots(formation);
  const lineup: Record<string, Id | null> = {};
  slots.forEach((s, i) => (lineup[s.id] = players[i] ?? null)); // p0 = TW
  return {
    id: 'm',
    createdAt: T0,
    date: '2026-12-02',
    format: { fieldPlayers: 6, halves: 2, halfMinutes: 25 },
    formation,
    presentIds: players,
    lineup,
    status: 'setup',
    events: [],
  };
}

function simulate(match: Match, entries: PlanEntry[]): Record<Id, number> {
  return simulatePlan(match, entries);
}

const cfg = (over: Partial<PlanConfig> = {}): PlanConfig => ({ ...DEFAULT_PLAN_CONFIG, ...over });

describe('Wechselzeitpunkte', () => {
  it('Intervall 8 min bei 2×25: 8, 16 je HZ + Beginn 2. HZ', () => {
    const pts = changePoints({ fieldPlayers: 6, halves: 2, halfMinutes: 25 }, cfg());
    expect(pts).toEqual([
      { half: 0, atMin: 8 },
      { half: 0, atMin: 16 },
      { half: 1, atMin: 0 },
      { half: 1, atMin: 8 },
      { half: 1, atMin: 16 },
    ]);
  });
  it('feste Zeitpunkte werden sortiert und gefiltert', () => {
    const pts = changePoints(
      { fieldPlayers: 6, halves: 1, halfMinutes: 20 },
      cfg({ mode: 'times', times: [15, 5, 5, 30, 0] }),
    );
    expect(pts.map((p) => p.atMin)).toEqual([5, 15]);
  });
});

describe('Wechselplan', () => {
  it.each([8, 9, 10, 11, 12])('verteilt Feldzeit fair bei %i Kindern (TW fest)', (n) => {
    const m = e7Match(n);
    const players = roster(n);
    const plan = createPlan(m, players, cfg({ intervalMin: 6, minSpellMin: 4 }));
    const mins = simulate(m, plan.entries);
    const outfield = m.presentIds.filter((id) => id !== 'p0');
    const vals = outfield.map((id) => mins[id]);
    const spread = Math.max(...vals) - Math.min(...vals);
    // jeder Feldspieler spielt, Abstand höchstens ~ ein Wechselintervall
    expect(Math.min(...vals)).toBeGreaterThan(0);
    expect(spread).toBeLessThanOrEqual(8);
    expect(mins.p0).toBe(50); // TW spielt durch
  });

  it('Torwartwechsel zur Halbzeit: TW-Minuten zählen als Spielzeit', () => {
    const m = e7Match(10);
    const players = roster(10);
    const plan = createPlan(m, players, cfg({ goalies: ['p0', 'p1'], intervalMin: 8 }));
    const ht = plan.entries.find((e) => e.half === 1 && e.atMin === 0)!;
    expect(ht.gk).toBe('p1');
    const mins = simulate(m, plan.entries);
    const vals = Object.values(mins);
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(10);
    // Summe = 7 Plätze × 50 min
    expect(vals.reduce((a, b) => a + b, 0)).toBe(350);
  });

  it('Mindestzeit am Stück: niemand wird nach kurzer Zeit wieder rausgenommen', () => {
    const m = e7Match(10);
    const entries = generatePlan({
      format: m.format,
      formation: m.formation,
      lineup: m.lineup,
      presentIds: m.presentIds,
      players: roster(10),
      config: cfg({ mode: 'times', times: [5, 7, 15, 20], minSpellMin: 5 }),
    });
    const cameIn: Record<Id, number> = {};
    for (const e of entries) {
      const t = e.half * 25 + e.atMin;
      for (const s of e.swaps) {
        if (s.outId && cameIn[s.outId] !== undefined && e.atMin !== 0)
          expect(t - cameIn[s.outId]).toBeGreaterThanOrEqual(5);
        cameIn[s.inId] = t;
      }
    }
  });

  it('kein Plan nötig, wenn keine Ersatzspieler da sind', () => {
    const m = e7Match(7);
    expect(createPlan(m, roster(7), cfg()).entries).toEqual([]);
  });

  it('berücksichtigt Lieblingspositionen beim Einwechseln', () => {
    const m = e7Match(9);
    const players = roster(9);
    players.p7.roles = ['STU'];
    players.p8.roles = ['ABW'];
    const plan = createPlan(m, players, cfg({ mode: 'times', times: [10] }));
    const e = plan.entries[0];
    const roleOf = (slot: string) => formationSlots(m.formation).find((s) => s.id === slot)!.role;
    for (const s of e.swaps) {
      if (s.inId === 'p7' && roleOf(s.slot!) !== 'STU') {
        // nur erlaubt, wenn keine Sturm-Position frei wurde
        expect(e.swaps.some((x) => roleOf(x.slot!) === 'STU')).toBe(false);
      }
    }
  });
});

describe('Plan im Live-Spiel', () => {
  function live(m: Match, events: [number, EventBody][]): Match {
    let i = 0;
    return {
      ...m,
      status: 'live',
      events: events.map(
        ([min, b]) => ({ ...b, id: `e${i}`, g: `g${i++}`, t: T0 + min * MIN }) as MatchEvent,
      ),
    };
  }

  it('Eintrag wird fällig und lässt sich verschieben/überspringen', () => {
    const base = e7Match(9);
    base.plan = createPlan(base, roster(9), cfg({ mode: 'times', times: [8] }));
    const entry = base.plan.entries[0];
    let m = live(base, [[0, { type: 'clock_start' }]]);
    expect(dueEntry(m.plan, computeState(m, T0 + 7 * MIN))).toBeNull();
    expect(dueEntry(m.plan, computeState(m, T0 + 8 * MIN))?.id).toBe(entry.id);
    m = live(base, [
      [0, { type: 'clock_start' }],
      [8, { type: 'plan_snooze', entryId: entry.id, minutes: 2 }],
    ]);
    expect(dueEntry(m.plan, computeState(m, T0 + 9 * MIN))).toBeNull();
    expect(dueEntry(m.plan, computeState(m, T0 + 10 * MIN))?.id).toBe(entry.id);
    m = live(base, [
      [0, { type: 'clock_start' }],
      [8, { type: 'plan_skip', entryId: entry.id }],
    ]);
    expect(dueEntry(m.plan, computeState(m, T0 + 12 * MIN))).toBeNull();
  });

  it('Pause verschiebt die Fälligkeit (Spielzeit, nicht Wanduhr)', () => {
    const base = e7Match(9);
    base.plan = createPlan(base, roster(9), cfg({ mode: 'times', times: [8] }));
    const m = live(base, [
      [0, { type: 'clock_start' }],
      [5, { type: 'clock_stop' }],
      [10, { type: 'clock_start' }],
    ]);
    expect(dueEntry(m.plan, computeState(m, T0 + 12 * MIN))).toBeNull();
    expect(dueEntry(m.plan, computeState(m, T0 + 13 * MIN))).not.toBeNull();
  });

  it('ungültige Planwechsel werden ersetzt (z. B. verletzt)', () => {
    const base = e7Match(9);
    base.plan = createPlan(base, roster(9), cfg({ mode: 'times', times: [8] }));
    const entry = base.plan.entries[0];
    const hurt = entry.swaps[0].inId;
    const m = live(base, [
      [0, { type: 'clock_start' }],
      [3, { type: 'unavailable', playerId: hurt }],
    ]);
    const st = computeState(m, T0 + 8 * MIN);
    const r = resolveEntry(entry, st);
    expect(r.swaps.map((s) => s.inId)).not.toContain(hurt);
    for (const s of r.swaps) expect(st.players[s.inId].status).toBe('bench');
    const evs = toEvents(r, st);
    expect(evs.every((e) => e.type === 'sub')).toBe(true);
  });

  it('Neuplanung zur Halbzeit nutzt die echten Zeiten', () => {
    const base = e7Match(10);
    const players = roster(10);
    base.plan = createPlan(base, players, cfg({ goalies: ['p0', 'p1'] }));
    // Trainer hat in der 1. HZ gar nicht gewechselt
    const m = live(base, [
      [0, { type: 'clock_start' }],
      [25, { type: 'half_end' }],
    ]);
    const st = computeState(m, T0 + 30 * MIN);
    const p = replan(m, st, players);
    const ht = p.entries.find((e) => e.half === 1 && e.atMin === 0)!;
    // die drei, die noch nicht gespielt haben, kommen zur 2. HZ rein
    const ins = new Set([...ht.swaps.map((s) => s.inId), ht.gk]);
    for (const id of ['p7', 'p8', 'p9']) expect(ins.has(id) || id === 'p1').toBe(true);
    expect(p.entries.every((e) => e.half === 1)).toBe(true);
  });
});

describe('Live-Vorschlag ohne Plan', () => {
  it('wer am meisten unter dem Soll ist ↔ wer am meisten drüber ist', () => {
    const base = e7Match(9);
    const m: Match = {
      ...base,
      status: 'live',
      events: [
        { type: 'clock_start', id: 'a', g: 'a', t: T0 },
        { type: 'sub', slot: 'r0c0', inId: 'p7', outId: 'p1', id: 'b', g: 'b', t: T0 + 5 * MIN },
      ],
    };
    const st = computeState(m, T0 + 10 * MIN);
    const [s] = suggestSwaps(st);
    expect(s.inId).toBe('p8'); // hat noch gar nicht gespielt
    expect(s.outId).not.toBe('p7'); // war erst 5 min drin
  });

  it('füllt freie Positionen zuerst', () => {
    const base = e7Match(9);
    const m: Match = {
      ...base,
      status: 'live',
      events: [
        { type: 'clock_start', id: 'a', g: 'a', t: T0 },
        { type: 'unavailable', playerId: 'p3', id: 'b', g: 'b', t: T0 + 2 * MIN },
      ],
    };
    const st = computeState(m, T0 + 3 * MIN);
    const sug = suggestSwaps(st);
    expect(sug[0].outId).toBeNull();
    expect(sug[0].slot).toBe(base.presentIds.indexOf('p3') >= 0 ? formationSlots('2-3-1')[3].id : '');
  });
});

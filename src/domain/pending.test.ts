import { describe, expect, it } from 'vitest';
import { computeState, undoLast } from './state';
import { addPending, pendingToEvents, removePending, validPending } from './suggest';
import { GK_SLOT, Match, MatchEvent } from './types';

const MIN = 60_000;
const T0 = 1_700_000_000_000;

function match(events: Partial<MatchEvent>[] = []): Match {
  return {
    id: 'm',
    createdAt: T0,
    date: '2026-12-02',
    format: { fieldPlayers: 2, halves: 2, halfMinutes: 20 },
    formation: '1-1',
    presentIds: ['g', 'a', 'b', 'c', 'd'],
    lineup: { [GK_SLOT]: 'g', r0c0: 'a', r1c0: 'b' },
    status: 'live',
    events: events.map((e, i) => ({ id: `e${i}`, g: `g${i}`, t: T0, ...e }) as MatchEvent),
  };
}

describe('Vorbereitete Wechsel', () => {
  it('neues Paar ersetzt ältere Paare mit denselben Spielern', () => {
    let p = addPending([], { inId: 'c', outId: 'a' });
    p = addPending(p, { inId: 'd', outId: 'b' });
    expect(p).toHaveLength(2);
    p = addPending(p, { inId: 'c', outId: 'b' }); // c jetzt für b
    expect(p).toEqual([{ inId: 'c', outId: 'b' }]);
    expect(removePending(p, 'c')).toEqual([]);
  });

  it('vor dem Anpfiff vorbereiten, später mit einem Klick ausführen', () => {
    const m = match([{ type: 'clock_start', t: T0 }]);
    const pending = [
      { inId: 'c', outId: 'a' },
      { inId: 'd', outId: 'b' },
    ];
    const st = computeState(m, T0 + 8 * MIN);
    const evs = pendingToEvents(pending, st);
    expect(evs).toEqual([
      { type: 'sub', slot: 'r0c0', inId: 'c', outId: 'a' },
      { type: 'sub', slot: 'r1c0', inId: 'd', outId: 'b' },
    ]);
    // als eine Gruppe ausgeführt …
    m.events.push(...evs.map((e, i) => ({ ...e, id: `x${i}`, g: 'X', t: T0 + 8 * MIN }) as MatchEvent));
    const after = computeState(m, T0 + 10 * MIN);
    expect(after.players.c.fieldMs).toBe(2 * MIN);
    expect(after.players.a.status).toBe('bench');
    // … und mit einem Rückgängig komplett zurück
    const back = computeState({ ...m, events: undoLast(m.events).events }, T0 + 10 * MIN);
    expect(back.players.a.fieldMs).toBe(10 * MIN);
    expect(back.players.c.status).toBe('bench');
  });

  it('überholte Vorbereitungen werden ignoriert (z. B. verletzt oder schon gewechselt)', () => {
    const m = match([
      { type: 'clock_start', t: T0 },
      { type: 'unavailable', playerId: 'c', t: T0 + MIN },
      { type: 'sub', slot: 'r1c0', inId: 'd', outId: 'b', t: T0 + 2 * MIN },
    ]);
    const st = computeState(m, T0 + 3 * MIN);
    const pending = [
      { inId: 'c', outId: 'a' }, // c fällt aus
      { inId: 'b', outId: 'g' }, // b sitzt jetzt auf der Bank → TW-Wechsel möglich
      { inId: 'd', outId: 'a' }, // d ist schon drin
    ];
    expect(validPending(pending, st)).toEqual([{ inId: 'b', outId: 'g' }]);
    expect(pendingToEvents(pending, st)).toEqual([{ type: 'sub', slot: GK_SLOT, inId: 'b', outId: 'g' }]);
  });

  it('freie Position vorbereitet auffüllen', () => {
    const m = match([
      { type: 'clock_start', t: T0 },
      { type: 'unavailable', playerId: 'a', t: T0 + MIN },
    ]);
    const st = computeState(m, T0 + 2 * MIN);
    expect(pendingToEvents([{ inId: 'c', outId: null, slot: 'r0c0' }], st)).toEqual([
      { type: 'sub', slot: 'r0c0', inId: 'c', outId: null },
    ]);
  });
});

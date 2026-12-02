import { MatchState, PlayerStats } from './state';
import { EventBody, GK_SLOT, Id, PlanEntry, PlanSwap } from './types';

const byNeed = (a: PlayerStats, b: PlayerStats) =>
  a.deltaMs - b.deltaMs || a.sinceGameMs - b.sinceGameMs; // zu wenig gespielt / am längsten draußen zuerst
const byExcess = (a: PlayerStats, b: PlayerStats) =>
  b.deltaMs - a.deltaMs || a.sinceGameMs - b.sinceGameMs; // zu viel gespielt / am längsten drin zuerst

/**
 * Live-Vorschlag ohne Plan: freie Positionen auffüllen, dann wer am meisten
 * unter dem Soll liegt (bzw. am längsten auf der Bank sitzt) ↔ wer am meisten
 * drüber liegt (bzw. am längsten auf dem Feld steht).
 */
export function suggestSwaps(
  state: MatchState,
  opts: { count?: number; minSpellMs?: number; exclude?: Set<Id> } = {},
): PlanSwap[] {
  const count = opts.count ?? 1;
  const ex = opts.exclude ?? new Set<Id>();
  const all = Object.values(state.players);
  const bench = all.filter((p) => p.status === 'bench' && !ex.has(p.id)).sort(byNeed);
  const result: PlanSwap[] = [];

  for (const slot of Object.keys(state.lineup)) {
    if (state.lineup[slot] || bench.length === 0) continue;
    result.push({ inId: bench.shift()!.id, outId: null, slot });
  }

  const field = all
    .filter(
      (p) =>
        p.status === 'field' &&
        !ex.has(p.id) &&
        state.gameMs - p.sinceGameMs >= (opts.minSpellMs ?? 0),
    )
    .sort(byExcess);
  for (let i = 0; i < Math.min(count, bench.length, field.length); i++) {
    if (bench[i].deltaMs >= field[i].deltaMs) break;
    result.push({ inId: bench[i].id, outId: field[i].id });
  }
  return result;
}

export interface ResolvedEntry {
  gk?: Id;
  swaps: PlanSwap[];
}

/**
 * Macht einen Planeintrag mit dem aktuellen Zustand ausführbar: Wer nicht mehr
 * passt (verletzt, schon gewechselt …), wird durch den nächstbesten Vorschlag ersetzt.
 */
export function resolveEntry(entry: PlanEntry, state: MatchState): ResolvedEntry {
  // Status nach einem evtl. Torwartwechsel (der wird zuerst ausgeführt)
  const P: Record<Id, PlayerStats> = { ...state.players };
  const used = new Set<Id>();
  const res: ResolvedEntry = { swaps: [] };

  if (entry.gk && P[entry.gk] && P[entry.gk].status !== 'out' && P[entry.gk].status !== 'gk') {
    res.gk = entry.gk;
    used.add(entry.gk);
    const cur = state.lineup[GK_SLOT];
    if (cur) P[cur] = { ...P[cur], status: P[entry.gk].status === 'field' ? 'field' : 'bench' };
    P[entry.gk] = { ...P[entry.gk], status: 'gk' };
  }

  for (const s of entry.swaps) {
    let inId: Id | undefined = s.inId;
    if (!P[inId] || P[inId].status !== 'bench' || used.has(inId)) {
      inId = Object.values(P)
        .filter((p) => p.status === 'bench' && !used.has(p.id))
        .sort(byNeed)[0]?.id;
    }
    if (!inId) continue;
    if (s.outId === null && s.slot && state.lineup[s.slot] == null) {
      used.add(inId);
      res.swaps.push({ inId, outId: null, slot: s.slot });
      continue;
    }
    let outId: Id | null = s.outId;
    if (!outId || !P[outId] || P[outId].status !== 'field' || used.has(outId)) {
      outId =
        Object.values(P)
          .filter((p) => p.status === 'field' && !used.has(p.id))
          .sort(byExcess)[0]?.id ?? null;
    }
    if (!outId) continue;
    used.add(inId);
    used.add(outId);
    res.swaps.push({ inId, outId });
  }
  return res;
}

/** Übersetzt einen (aufgelösten) Wechsel in Events, Positionen werden fortgeschrieben. */
export function toEvents(r: ResolvedEntry, state: MatchState): EventBody[] {
  const lineup = { ...state.lineup };
  const slotOf = (pid: Id) => Object.keys(lineup).find((s) => lineup[s] === pid) ?? null;
  const events: EventBody[] = [];
  if (r.gk) {
    const cur = lineup[GK_SLOT];
    const ns = slotOf(r.gk);
    if (ns && cur) {
      events.push({ type: 'swap', a: r.gk, b: cur });
      lineup[ns] = cur;
    } else {
      events.push({ type: 'sub', slot: GK_SLOT, inId: r.gk, outId: cur });
      if (ns) lineup[ns] = null;
    }
    lineup[GK_SLOT] = r.gk;
  }
  for (const s of r.swaps) {
    const slot = s.outId ? slotOf(s.outId) : (s.slot ?? null);
    if (!slot) continue;
    events.push({ type: 'sub', slot, inId: s.inId, outId: s.outId });
    lineup[slot] = s.inId;
  }
  return events;
}

/** Ein Spieler soll ins Tor: Tausch mit dem TW (Feldspieler) oder Einwechslung (Bank). */
export function goalieChangeEvents(state: MatchState, newGk: Id): EventBody[] {
  const p = state.players[newGk];
  if (!p || p.status === 'gk') return [];
  const cur = state.lineup[GK_SLOT];
  if (p.status === 'field' && cur) return [{ type: 'swap', a: newGk, b: cur }];
  const ev: EventBody[] = [];
  if (p.status === 'out') ev.push({ type: 'available', playerId: newGk });
  ev.push({ type: 'sub', slot: GK_SLOT, inId: newGk, outId: cur });
  return ev;
}

/**
 * Vorbereiteten Wechsel hinzufügen. Wer schon in einem anderen vorbereiteten
 * Wechsel steckt, wird dort herausgenommen (neues Paar ersetzt altes).
 */
export function addPending(pending: PlanSwap[], swap: PlanSwap): PlanSwap[] {
  const involved = (s: PlanSwap) =>
    s.inId === swap.inId ||
    (swap.outId !== null && s.outId === swap.outId) ||
    (swap.outId === null && s.outId === null && s.slot === swap.slot);
  return [...pending.filter((s) => !involved(s)), swap];
}

export function removePending(pending: PlanSwap[], inId: string): PlanSwap[] {
  return pending.filter((s) => s.inId !== inId);
}

/** Nur die vorbereiteten Wechsel, die im aktuellen Zustand noch möglich sind. */
export function validPending(pending: PlanSwap[] | undefined, state: MatchState): PlanSwap[] {
  const P = state.players;
  return (pending ?? []).filter((s) => {
    if (P[s.inId]?.status !== 'bench') return false;
    if (s.outId === null) return !!s.slot && state.lineup[s.slot] === null;
    const out = P[s.outId]?.status;
    return out === 'field' || out === 'gk';
  });
}

/** Vorbereitete Wechsel → Events (in einer Gruppe auszuführen). */
export function pendingToEvents(pending: PlanSwap[] | undefined, state: MatchState): EventBody[] {
  const valid = validPending(pending, state);
  return valid.map((s) => ({
    type: 'sub' as const,
    slot: s.outId ? state.players[s.outId].slot! : s.slot!,
    inId: s.inId,
    outId: s.outId,
  }));
}

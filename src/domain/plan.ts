import { slotRoleMap } from './formation';
import { MatchState } from './state';
import {
  GK_SLOT,
  Id,
  Match,
  MatchFormat,
  Plan,
  PlanConfig,
  PlanEntry,
  PlanSwap,
  Player,
} from './types';
import { uid } from './id';

export interface ChangePoint {
  half: number;
  atMin: number;
}

/** Wechselzeitpunkte: Halbzeitbeginn (ab 2. HZ) + Intervall bzw. feste Minuten. */
export function changePoints(format: MatchFormat, config: PlanConfig): ChangePoint[] {
  const H = format.halfMinutes;
  let mins: number[];
  if (config.mode === 'interval') {
    mins = [];
    const k = Math.max(1, config.intervalMin);
    // nicht in den letzten 3 Minuten einer Halbzeit wechseln
    for (let m = k; m <= H - 3; m += k) mins.push(m);
  } else {
    mins = [...new Set(config.times)].filter((m) => m > 0 && m < H).sort((a, b) => a - b);
  }
  const pts: ChangePoint[] = [];
  for (let h = 0; h < format.halves; h++) {
    if (h > 0) pts.push({ half: h, atMin: 0 });
    for (const m of mins) pts.push({ half: h, atMin: m });
  }
  return pts;
}

export interface PlanInput {
  format: MatchFormat;
  formation: string;
  lineup: Record<string, Id | null>;
  /** verfügbare Spieler */
  presentIds: Id[];
  players: Record<Id, Pick<Player, 'roles'>>;
  config: PlanConfig;
  /** nur Zeitpunkte nach dieser Stelle planen (für Neuplanung im Spiel) */
  from?: { half: number; min: number; inclusive: boolean };
  /** bisherige Spielminuten (Feld + Tor) */
  minutesSoFar?: Record<Id, number>;
  /** globale Minute, seit der der Spieler im aktuellen Status ist */
  sinceMin?: Record<Id, number>;
}

/**
 * Gieriger Planer: Zu jedem Zeitpunkt kommen die Kinder mit der wenigsten
 * Spielzeit rein und die mit der meisten raus – aber nur, wenn das die
 * Verteilung wirklich verbessert und die Mindestzeit am Stück erfüllt ist.
 * Der TW wird nicht rotiert, sondern nur zum Halbzeitbeginn laut config.goalies gewechselt.
 * Torwart-Minuten zählen als Spielzeit.
 */
export function generatePlan(input: PlanInput): PlanEntry[] {
  const { format, config } = input;
  const H = format.halfMinutes;
  const roles = slotRoleMap(input.formation);
  const fieldSlots = Object.keys(roles).filter((s) => s !== GK_SLOT);
  const present = input.presentIds.filter((id) => input.players[id]);
  const presentSet = new Set(present);

  const lineup: Record<string, Id | null> = {};
  for (const s of Object.keys(roles)) {
    const pid = input.lineup[s] ?? null;
    lineup[s] = pid && presentSet.has(pid) ? pid : null;
  }
  const mins: Record<Id, number> = {};
  const since: Record<Id, number> = {};
  for (const id of present) {
    mins[id] = input.minutesSoFar?.[id] ?? 0;
    since[id] = input.sinceMin?.[id] ?? 0;
  }
  const slotOf = (pid: Id) => Object.keys(lineup).find((s) => lineup[s] === pid) ?? null;
  const onPitch = () => Object.values(lineup).filter((x): x is Id => !!x);
  const bench = () => present.filter((id) => !slotOf(id));

  const g = (p: ChangePoint) => p.half * H + p.atMin;
  const fromG = input.from ? input.from.half * H + input.from.min : 0;
  const pts = changePoints(format, config).filter((p) =>
    input.from ? (input.from.inclusive ? g(p) >= fromG : g(p) > fromG) : true,
  );

  const entries: PlanEntry[] = [];
  let prevG = fromG;
  pts.forEach((p, i) => {
    const now = g(p);
    for (const pid of onPitch()) mins[pid] += now - prevG;
    prevG = now;
    const halfStart = p.atMin === 0 && p.half > 0;
    const entry: PlanEntry = { id: uid(), half: p.half, atMin: p.atMin, swaps: [] };

    // 1) Torwartwechsel zur Halbzeit
    const newGk = config.goalies[p.half];
    if (halfStart && newGk && presentSet.has(newGk) && lineup[GK_SLOT] !== newGk) {
      const oldGk = lineup[GK_SLOT];
      const ns = slotOf(newGk);
      if (ns) lineup[ns] = oldGk;
      lineup[GK_SLOT] = newGk;
      entry.gk = newGk;
      since[newGk] = now;
      if (oldGk) since[oldGk] = now;
    }

    // 2) freie Positionen auffüllen
    for (const s of [GK_SLOT, ...fieldSlots]) {
      if (lineup[s]) continue;
      const b = bench().sort((x, y) => mins[x] - mins[y])[0];
      if (!b) break;
      lineup[s] = b;
      since[b] = now;
      entry.swaps.push({ inId: b, outId: null, slot: s });
    }

    // 3) Rotation
    const next = pts[i + 1];
    const segEnd = next && next.half === p.half ? g(next) : (p.half + 1) * H;
    // Tausch lohnt sich, sobald der Bankspieler spürbar weniger gespielt hat.
    // (Hin-und-her verhindert die Mindestzeit am Stück.)
    const threshold = Math.min(2, (segEnd - now) / 2);
    const minSpell = config.minSpellMin;
    const ins = bench().sort((x, y) => mins[x] - mins[y] || since[x] - since[y]);
    const outsCand = fieldSlots
      .map((s) => lineup[s])
      .filter((x): x is Id => !!x)
      .filter((pid) => halfStart || now - since[pid] >= minSpell)
      .sort((x, y) => mins[y] - mins[x] || since[x] - since[y]);
    const chosenIn: Id[] = [];
    const chosenOut: Id[] = [];
    for (let k = 0; k < Math.min(ins.length, outsCand.length); k++) {
      if (mins[ins[k]] + threshold > mins[outsCand[k]]) break;
      chosenIn.push(ins[k]);
      chosenOut.push(outsCand[k]);
    }
    // Positionswünsche berücksichtigen: wer bevorzugt die frei werdende Rolle?
    const remaining = [...chosenIn];
    for (const out of chosenOut) {
      const slot = slotOf(out)!;
      const role = roles[slot];
      let idx = remaining.findIndex((pid) => input.players[pid].roles.includes(role));
      if (idx < 0) idx = 0;
      const inId = remaining.splice(idx, 1)[0];
      lineup[slot] = inId;
      since[inId] = now;
      since[out] = now;
      entry.swaps.push({ inId, outId: out, slot });
    }

    if (entry.gk || entry.swaps.length) entries.push(entry);
  });
  return entries;
}

/** Plan vor dem Spiel aus Startaufstellung erstellen */
export function createPlan(
  match: Match,
  players: Record<Id, Player>,
  config: PlanConfig,
): Plan {
  return {
    config,
    entries: generatePlan({
      format: match.format,
      formation: match.formation,
      lineup: match.lineup,
      presentIds: match.presentIds,
      players,
      config,
    }),
  };
}

/**
 * Plan ab jetzt mit den echten Spielzeiten neu berechnen. Erledigte/übersprungene
 * und vergangene Einträge bleiben erhalten.
 */
export function replan(match: Match, state: MatchState, players: Record<Id, Player>): Plan {
  const config = match.plan?.config;
  if (!config) throw new Error('Kein Plan vorhanden');
  const H = match.format.halfMinutes;
  const curMin = state.halfMs / 60000;
  const inclusive = state.phase === 'halftime' || state.phase === 'pre' || state.halfMs === 0;
  const currentG = state.half * H + curMin;
  const offset = currentG - state.gameMs / 60000;
  const available = match.presentIds.filter((id) => state.players[id]?.status !== 'out');
  const minutesSoFar: Record<Id, number> = {};
  const sinceMin: Record<Id, number> = {};
  for (const id of available) {
    minutesSoFar[id] = state.players[id].totalMs / 60000;
    sinceMin[id] = state.players[id].sinceGameMs / 60000 + offset;
  }
  // Erledigtes bleibt (Historie), Verpasstes und Zukünftiges wird neu berechnet
  const keep = (match.plan?.entries ?? []).filter((e) => {
    const st = state.plan[e.id];
    return st?.done || st?.skipped;
  });
  const fresh = generatePlan({
    format: match.format,
    formation: match.formation,
    lineup: state.lineup,
    presentIds: available,
    players,
    config,
    from: { half: state.half, min: curMin, inclusive },
    minutesSoFar,
    sinceMin,
  });
  return { config, entries: [...keep, ...fresh] };
}

export function sortEntries(entries: PlanEntry[]): PlanEntry[] {
  return [...entries].sort((a, b) => a.half - b.half || a.atMin - b.atMin);
}

/** Fälliger Planeintrag (falls einer) */
export function dueEntry(plan: Plan | null | undefined, state: MatchState): PlanEntry | null {
  if (!plan || state.phase === 'ended' || state.phase === 'pre') return null;
  for (const e of sortEntries(plan.entries)) {
    const st = state.plan[e.id];
    if (st?.done || st?.skipped) continue;
    if (e.half !== state.half) continue;
    const at = (e.atMin + (st?.snoozeMin ?? 0)) * 60000;
    if (state.halfMs >= at) return e;
    return null;
  }
  return null;
}

/** Nächster noch offener Eintrag in dieser Halbzeit (für "nächster Wechsel in …") */
export function nextEntry(
  plan: Plan | null | undefined,
  state: MatchState,
): { entry: PlanEntry; inMs: number } | null {
  if (!plan) return null;
  for (const e of sortEntries(plan.entries)) {
    const st = state.plan[e.id];
    if (st?.done || st?.skipped || e.half !== state.half) continue;
    const at = (e.atMin + (st?.snoozeMin ?? 0)) * 60000;
    if (at > state.halfMs) return { entry: e, inMs: at - state.halfMs };
  }
  return null;
}

export type { PlanSwap };

/** Spielt einen Plan im Modell durch ⇒ geplante Minuten je Spieler (Vorschau). */
export function simulatePlan(
  match: Pick<Match, 'format' | 'lineup' | 'presentIds'>,
  entries: PlanEntry[],
  /** globale Startminute (für Vorschau mitten im Spiel) */
  startMin = 0,
): Record<Id, number> {
  const H = match.format.halfMinutes;
  const lineup = { ...match.lineup };
  const mins: Record<Id, number> = Object.fromEntries(match.presentIds.map((id) => [id, 0]));
  let prev = startMin;
  const tick = (to: number) => {
    for (const pid of Object.values(lineup)) if (pid && pid in mins) mins[pid] += to - prev;
    prev = to;
  };
  const slotOf = (pid: Id) => Object.keys(lineup).find((s) => lineup[s] === pid);
  for (const e of sortEntries(entries)) {
    if (e.half * H + e.atMin < startMin) continue;
    tick(e.half * H + e.atMin);
    if (e.gk) {
      const old = lineup[GK_SLOT] ?? null;
      const ns = slotOf(e.gk);
      if (ns) lineup[ns] = old;
      lineup[GK_SLOT] = e.gk;
    }
    for (const s of e.swaps) {
      const slot = s.outId ? slotOf(s.outId) : s.slot;
      if (!slot || slotOf(s.inId)) continue;
      lineup[slot] = s.inId;
    }
  }
  tick(match.format.halves * H);
  return mins;
}

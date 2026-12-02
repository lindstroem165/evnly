import { slotRoleMap } from './formation';
import { GK_SLOT, Id, Match, MatchEvent, Role } from './types';

export type Phase = 'pre' | 'running' | 'paused' | 'halftime' | 'ended';
export type PlayerStatus = 'field' | 'gk' | 'bench' | 'out';

export interface PlayerStats {
  id: Id;
  /** Zeit als Feldspieler */
  fieldMs: number;
  /** Zeit im Tor */
  gkMs: number;
  /** fieldMs + gkMs */
  totalMs: number;
  /** faire Soll-Zeit bis jetzt (nur Zeit, in der das Kind verfügbar war) */
  expectedMs: number;
  /** totalMs − expectedMs (negativ = hat zu wenig gespielt) */
  deltaMs: number;
  status: PlayerStatus;
  slot: string | null;
  /** Spielzeit (gameMs), seit der der aktuelle Status gilt */
  sinceGameMs: number;
  roleMs: Partial<Record<Role, number>>;
}

export interface GoalInfo {
  eventId: Id;
  side: 'us' | 'them';
  scorerId?: Id;
  half: number;
  /** Minute innerhalb der Halbzeit (ab 0) */
  halfMs: number;
}

export interface PlanEntryStatus {
  done: boolean;
  skipped: boolean;
  snoozeMin: number;
}

export interface MatchState {
  phase: Phase;
  /** aktuelle (bzw. als nächstes zu spielende) Halbzeit, 0-basiert */
  half: number;
  /** gelaufene Zeit in der aktuellen Halbzeit */
  halfMs: number;
  /** gelaufene Spielzeit gesamt */
  gameMs: number;
  lineup: Record<string, Id | null>;
  players: Record<Id, PlayerStats>;
  score: { us: number; them: number };
  goals: GoalInfo[];
  plan: Record<string, PlanEntryStatus>;
}

/**
 * Berechnet den kompletten Spielzustand aus dem Event-Log.
 * Rein funktional: dieselben Events + dasselbe `now` ⇒ dasselbe Ergebnis.
 * Die Uhr zählt nie selbst – nur Differenzen von Zeitstempeln zählen,
 * daher bleibt alles korrekt, wenn das Handy gesperrt ist oder die App neu lädt.
 */
export function computeState(match: Match, now: number): MatchState {
  const roles = slotRoleMap(match.formation);
  const halves = match.format.halves;
  const present = match.presentIds;

  const lineup: Record<string, Id | null> = {};
  for (const slot of Object.keys(roles)) lineup[slot] = match.lineup[slot] ?? null;

  const players: Record<Id, PlayerStats> = {};
  for (const id of present) {
    players[id] = {
      id,
      fieldMs: 0,
      gkMs: 0,
      totalMs: 0,
      expectedMs: 0,
      deltaMs: 0,
      status: 'bench',
      slot: null,
      sinceGameMs: 0,
      roleMs: {},
    };
  }
  const unavailable = new Set<Id>();

  let running = false;
  let started = false;
  let atHalftime = false;
  let last = 0;
  let gameMs = 0;
  let halfMs = 0;
  let half = 0;
  const goals: GoalInfo[] = [];
  const plan: Record<string, PlanEntryStatus> = {};
  const planOf = (id: string) => (plan[id] ??= { done: false, skipped: false, snoozeMin: 0 });

  const slotOf = (pid: Id): string | null => {
    for (const s in lineup) if (lineup[s] === pid) return s;
    return null;
  };
  const touch = (pid: Id | null | undefined) => {
    if (pid && players[pid]) players[pid].sinceGameMs = gameMs;
  };

  const advance = (t: number) => {
    if (running) {
      const dt = Math.max(0, t - last);
      if (dt > 0) {
        gameMs += dt;
        halfMs += dt;
        let onField = 0;
        for (const s in lineup) {
          const pid = lineup[s];
          const p = pid ? players[pid] : undefined;
          if (!p) continue;
          onField++;
          const role = roles[s];
          if (s === GK_SLOT) p.gkMs += dt;
          else p.fieldMs += dt;
          p.roleMs[role] = (p.roleMs[role] ?? 0) + dt;
        }
        const avail = present.filter((id) => !unavailable.has(id));
        if (avail.length > 0) {
          const share = (dt * Math.min(onField, avail.length)) / avail.length;
          for (const id of avail) players[id].expectedMs += share;
        }
      }
    }
    last = Math.max(last, t);
  };

  for (const e of match.events) {
    advance(e.t);
    switch (e.type) {
      case 'clock_start':
        if (half >= halves || running) break;
        running = true;
        started = true;
        atHalftime = false;
        last = e.t;
        break;
      case 'clock_stop':
        running = false;
        break;
      case 'half_end':
        if (half >= halves) break;
        running = false;
        half++;
        halfMs = 0;
        atHalftime = half < halves;
        started = true;
        break;
      case 'sub': {
        if (!players[e.inId] || !(e.slot in lineup)) break;
        const prev = slotOf(e.inId);
        if (prev) lineup[prev] = null;
        const occupant = lineup[e.slot];
        lineup[e.slot] = e.inId;
        touch(e.inId);
        if (occupant && occupant !== e.inId) touch(occupant);
        unavailable.delete(e.inId);
        break;
      }
      case 'swap': {
        const sa = slotOf(e.a);
        const sb = slotOf(e.b);
        if (!sa || !sb) break;
        lineup[sa] = e.b;
        lineup[sb] = e.a;
        // Positionswechsel auf dem Feld ändert nichts an "seit wann auf dem Feld",
        // außer jemand geht ins Tor bzw. kommt aus dem Tor.
        if (sa === GK_SLOT || sb === GK_SLOT) {
          touch(e.a);
          touch(e.b);
        }
        break;
      }
      case 'unavailable': {
        if (!players[e.playerId]) break;
        const s = slotOf(e.playerId);
        if (s) lineup[s] = null;
        unavailable.add(e.playerId);
        touch(e.playerId);
        break;
      }
      case 'available':
        if (unavailable.delete(e.playerId)) touch(e.playerId);
        break;
      case 'goal':
        goals.push({ eventId: e.id, side: e.side, scorerId: e.scorerId, half, halfMs });
        break;
      case 'plan_done':
        planOf(e.entryId).done = true;
        break;
      case 'plan_skip':
        planOf(e.entryId).skipped = true;
        break;
      case 'plan_snooze':
        planOf(e.entryId).snoozeMin += e.minutes;
        break;
    }
  }
  advance(now);

  for (const id of present) {
    const p = players[id];
    p.totalMs = p.fieldMs + p.gkMs;
    p.deltaMs = p.totalMs - p.expectedMs;
    const s = slotOf(id);
    p.slot = s;
    p.status = unavailable.has(id) ? 'out' : s === GK_SLOT ? 'gk' : s ? 'field' : 'bench';
  }

  const phase: Phase =
    half >= halves
      ? 'ended'
      : running
        ? 'running'
        : atHalftime
          ? 'halftime'
          : started
            ? 'paused'
            : 'pre';

  return {
    phase,
    half: Math.min(half, halves - 1),
    halfMs: half >= halves ? 0 : halfMs,
    gameMs,
    lineup,
    players,
    score: {
      us: goals.filter((g) => g.side === 'us').length,
      them: goals.filter((g) => g.side === 'them').length,
    },
    goals,
    plan,
  };
}

/** Entfernt die zuletzt ausgeführte Aktion (alle Events der letzten Gruppe). */
export function undoLast(events: MatchEvent[]): { events: MatchEvent[]; removed: MatchEvent[] } {
  if (events.length === 0) return { events, removed: [] };
  const g = events[events.length - 1].g;
  return {
    events: events.filter((e) => e.g !== g),
    removed: events.filter((e) => e.g === g),
  };
}

export const minutes = (ms: number) => Math.floor(ms / 60000);

export function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Ampel relativ zur fairen Zeit */
export type Light = 'green' | 'yellow' | 'red';
export function light(deltaMs: number): Light {
  const d = Math.abs(deltaMs) / 60000;
  return d <= 2 ? 'green' : d <= 4 ? 'yellow' : 'red';
}

export type Id = string;

/** Grobe Positionsgruppen. TW = Torwart. */
export type Role = 'TW' | 'ABW' | 'MIT' | 'STU';
export const FIELD_ROLES: Role[] = ['ABW', 'MIT', 'STU'];
export const ROLE_NAMES: Record<Role, string> = {
  TW: 'Tor',
  ABW: 'Abwehr',
  MIT: 'Mittelfeld',
  STU: 'Sturm',
};

export interface Player {
  id: Id;
  name: string;
  number?: number;
  /** bevorzugte Positionen */
  roles: Role[];
  isGoalie: boolean;
  /** archivierte Spieler tauchen im Kader nicht mehr auf, bleiben aber in der Historie */
  archived?: boolean;
  createdAt: number;
}

export interface MatchFormat {
  /** Feldspieler ohne Torwart */
  fieldPlayers: number;
  halves: number;
  halfMinutes: number;
}

export const DEFAULT_FORMAT: MatchFormat = { fieldPlayers: 6, halves: 2, halfMinutes: 25 };

export interface Template {
  id: Id;
  name: string;
  format: MatchFormat;
  formation?: string;
}

export const GK_SLOT = 'GK';

export interface Slot {
  id: string;
  role: Role;
  label: string;
  /** 0 = Abwehr (hinten) … n = Sturm (vorne); TW hat row -1 */
  row: number;
  col: number;
}

export type EventBody =
  | { type: 'clock_start' }
  | { type: 'clock_stop' }
  | { type: 'half_end' }
  /** inId übernimmt slot; outId (falls gesetzt) geht auf die Bank */
  | { type: 'sub'; slot: string; inId: Id; outId: Id | null }
  /** zwei Spieler auf dem Feld tauschen die Positionen (auch mit TW) */
  | { type: 'swap'; a: Id; b: Id }
  | { type: 'goal'; side: 'us' | 'them'; scorerId?: Id }
  | { type: 'unavailable'; playerId: Id }
  | { type: 'available'; playerId: Id }
  | { type: 'plan_done'; entryId: string }
  | { type: 'plan_skip'; entryId: string }
  | { type: 'plan_snooze'; entryId: string; minutes: number };

export type EventType = EventBody['type'];

/** t = Wanduhr-Zeitstempel (ms), g = Gruppe (eine Aktion = eine Gruppe, für Rückgängig) */
export type MatchEvent = EventBody & { id: Id; t: number; g: Id };

export interface PlanSwap {
  inId: Id;
  /** null = freie Position auffüllen */
  outId: Id | null;
  slot?: string;
}

export interface PlanEntry {
  id: string;
  /** 0-basiert */
  half: number;
  /** Minute innerhalb der Halbzeit */
  atMin: number;
  swaps: PlanSwap[];
  /** neuer Torwart (wird vor den Feldwechseln ausgeführt) */
  gk?: Id;
}

export interface PlanConfig {
  mode: 'interval' | 'times';
  intervalMin: number;
  /** feste Zeitpunkte (Minuten innerhalb jeder Halbzeit) */
  times: number[];
  /** Mindestzeit am Stück auf dem Feld, bevor jemand wieder raus soll */
  minSpellMin: number;
  /** Torwart je Halbzeit (null = keiner festgelegt / bleibt) */
  goalies: (Id | null)[];
}

export const DEFAULT_PLAN_CONFIG: PlanConfig = {
  mode: 'interval',
  intervalMin: 8,
  times: [8, 16],
  minSpellMin: 5,
  goalies: [],
};

export interface Plan {
  config: PlanConfig;
  entries: PlanEntry[];
}

export type MatchStatus = 'setup' | 'live' | 'done';

export interface Match {
  id: Id;
  createdAt: number;
  /** ISO-Datum YYYY-MM-DD */
  date: string;
  opponent?: string;
  home?: boolean | null;
  format: MatchFormat;
  formation: string;
  presentIds: Id[];
  /** Startaufstellung: slotId → Spieler */
  lineup: Record<string, Id | null>;
  plan?: Plan | null;
  /** vorbereitete, noch nicht ausgeführte Wechsel */
  pending?: PlanSwap[];
  status: MatchStatus;
  events: MatchEvent[];
}

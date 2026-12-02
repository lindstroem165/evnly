import { GK_SLOT, Role, Slot } from './types';

/** Vorschläge je Anzahl Feldspieler (Reihen von hinten nach vorne). */
export const FORMATIONS: Record<number, string[]> = {
  3: ['1-1-1', '2-1'],
  4: ['2-1-1', '1-2-1', '2-2'],
  5: ['2-2-1', '2-1-2', '3-1-1'],
  6: ['2-3-1', '3-2-1', '2-1-2-1', '3-1-2', '2-2-2'],
  7: ['3-3-1', '2-3-2', '3-2-2'],
  8: ['3-3-2', '3-4-1', '2-4-2'],
  9: ['3-4-2', '4-3-2', '3-3-3'],
  10: ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1'],
};

export function formationsFor(fieldPlayers: number): string[] {
  return FORMATIONS[fieldPlayers] ?? [genericFormation(fieldPlayers)];
}

export function genericFormation(n: number): string {
  if (n <= 2) return String(Math.max(1, n));
  const back = Math.ceil(n / 3);
  const front = Math.max(1, Math.floor(n / 4));
  return `${back}-${n - back - front}-${front}`;
}

export function parseFormation(s: string): number[] | null {
  const rows = s.split('-').map((x) => Number(x.trim()));
  if (rows.length === 0 || rows.some((r) => !Number.isInteger(r) || r < 1 || r > 5)) return null;
  return rows;
}

export function formationSize(s: string): number {
  return (parseFormation(s) ?? []).reduce((a, b) => a + b, 0);
}

const SIDE: Record<number, string[]> = {
  1: [''],
  2: ['L', 'R'],
  3: ['L', 'Z', 'R'],
  4: ['L', 'LZ', 'RZ', 'R'],
  5: ['L', 'LZ', 'Z', 'RZ', 'R'],
};
const SHORT: Record<Role, string> = { TW: 'TW', ABW: 'Abw', MIT: 'Mit', STU: 'St' };

/** Alle Positionen inkl. TW. Slot-IDs sind stabil (r{row}c{col}). */
export function formationSlots(s: string): Slot[] {
  const rows = parseFormation(s) ?? [1];
  const slots: Slot[] = [{ id: GK_SLOT, role: 'TW', label: 'TW', row: -1, col: 0 }];
  rows.forEach((size, row) => {
    const role: Role =
      rows.length === 1 ? 'MIT' : row === 0 ? 'ABW' : row === rows.length - 1 ? 'STU' : 'MIT';
    for (let col = 0; col < size; col++) {
      const side = SIDE[size]?.[col] ?? String(col + 1);
      slots.push({ id: `r${row}c${col}`, role, label: `${SHORT[role]} ${side}`.trim(), row, col });
    }
  });
  return slots;
}

/** Rollen-Lookup für eine Formation */
export function slotRoleMap(formation: string): Record<string, Role> {
  const m: Record<string, Role> = {};
  for (const s of formationSlots(formation)) m[s.id] = s.role;
  return m;
}

/**
 * Überträgt eine Aufstellung auf eine andere Formation: Spieler bleiben
 * möglichst in ihrer Reihe/Rolle, Rest wird der Reihe nach aufgefüllt.
 */
export function remapLineup(
  lineup: Record<string, string | null>,
  from: string,
  to: string,
): Record<string, string | null> {
  const fromSlots = formationSlots(from);
  const toSlots = formationSlots(to);
  const result: Record<string, string | null> = {};
  for (const s of toSlots) result[s.id] = null;
  result[GK_SLOT] = lineup[GK_SLOT] ?? null;
  const pending: string[] = [];
  const free = toSlots.filter((s) => s.id !== GK_SLOT);
  for (const s of fromSlots) {
    if (s.id === GK_SLOT) continue;
    const pid = lineup[s.id];
    if (!pid) continue;
    const same = free.find((t) => t.role === s.role && !result[t.id]);
    if (same) result[same.id] = pid;
    else pending.push(pid);
  }
  for (const pid of pending) {
    const any = free.find((t) => !result[t.id]);
    if (any) result[any.id] = pid;
  }
  return result;
}

import { formationSlots } from './formation';
import { GK_SLOT, Id, Player } from './types';

/**
 * Startaufstellung vorschlagen. `priority`: kleiner = startet eher
 * (z. B. Anteil Spielzeit im letzten Spiel).
 */
export function autoLineup(
  formation: string,
  presentIds: Id[],
  players: Record<Id, Player>,
  priority: (id: Id) => number = () => 0,
  keepGk?: Id | null,
): Record<string, Id | null> {
  const slots = formationSlots(formation);
  const lineup: Record<string, Id | null> = Object.fromEntries(slots.map((s) => [s.id, null]));
  const pool = presentIds
    .filter((id) => players[id])
    .sort((a, b) => priority(a) - priority(b) || players[a].name.localeCompare(players[b].name));

  const gk =
    keepGk && pool.includes(keepGk) ? keepGk : pool.find((id) => players[id].isGoalie) ?? null;
  lineup[GK_SLOT] = gk;
  const field = slots.filter((s) => s.id !== GK_SLOT);
  const starters = pool.filter((id) => id !== gk).slice(0, field.length);
  // 1. Durchgang: Wunschposition
  const rest = [...starters];
  for (const s of field) {
    const i = rest.findIndex((id) => players[id].roles.includes(s.role));
    if (i >= 0) lineup[s.id] = rest.splice(i, 1)[0];
  }
  // 2. Durchgang: auffüllen
  for (const s of field) if (!lineup[s.id] && rest.length) lineup[s.id] = rest.shift()!;
  return lineup;
}

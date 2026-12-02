import { computeState, MatchState, minutes } from './state';
import { Id, Match, Player } from './types';

export function matchTitle(m: Match, teamName: string): string {
  const opp = m.opponent?.trim() || 'Gegner';
  return m.home === false ? `${opp} – ${teamName}` : `${teamName} – ${opp}`;
}

export function scoreText(m: Match, s: MatchState): string {
  return m.home === false ? `${s.score.them}:${s.score.us}` : `${s.score.us}:${s.score.them}`;
}

export function scorerSummary(s: MatchState, players: Record<Id, Player>): { name: string; goals: number }[] {
  const count = new Map<string, number>();
  for (const g of s.goals) {
    if (g.side !== 'us') continue;
    const name = g.scorerId ? (players[g.scorerId]?.name ?? '?') : 'ohne Angabe';
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count.entries()]
    .map(([name, goals]) => ({ name, goals }))
    .sort((a, b) => (a.name === 'ohne Angabe' ? 1 : b.name === 'ohne Angabe' ? -1 : b.goals - a.goals));
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** Text für die Eltern-WhatsApp-Gruppe */
export function shareText(
  m: Match,
  players: Record<Id, Player>,
  teamName: string,
  withTimes: boolean,
): string {
  const s = computeState(m, Date.now());
  const lines = [`⚽ ${matchTitle(m, teamName)}  ${scoreText(m, s)}`, formatDate(m.date)];
  const scorers = scorerSummary(s, players);
  if (scorers.length)
    lines.push(
      `Tore: ${scorers.map((x) => (x.goals > 1 ? `${x.name} (${x.goals})` : x.name)).join(', ')}`,
    );
  if (withTimes) {
    lines.push('', 'Spielzeit:');
    for (const p of playerRows(m, s, players))
      lines.push(`${p.name}: ${p.min}′${p.gkMin ? ` (davon ${p.gkMin}′ Tor)` : ''}`);
  }
  lines.push('', '– erstellt mit evnly');
  return lines.join('\n');
}

export interface PlayerRow {
  id: Id;
  name: string;
  min: number;
  gkMin: number;
  goals: number;
}

export function playerRows(m: Match, s: MatchState, players: Record<Id, Player>): PlayerRow[] {
  return m.presentIds
    .map((id) => ({
      id,
      name: players[id]?.name ?? '?',
      min: Math.round(s.players[id].totalMs / 60000),
      gkMin: Math.round(s.players[id].gkMs / 60000),
      goals: s.goals.filter((g) => g.side === 'us' && g.scorerId === id).length,
    }))
    .sort((a, b) => b.min - a.min || a.name.localeCompare(b.name));
}

export interface SeasonRow {
  id: Id;
  name: string;
  games: number;
  minutes: number;
  gkMinutes: number;
  goals: number;
  /** Anteil an der möglichen Spielzeit in den Spielen, in denen das Kind da war */
  share: number;
}

export function seasonStats(matches: Match[], players: Record<Id, Player>): SeasonRow[] {
  const rows = new Map<Id, SeasonRow & { possible: number }>();
  for (const m of matches) {
    if (m.status !== 'done') continue;
    const s = computeState(m, Date.now());
    for (const id of m.presentIds) {
      const p = s.players[id];
      const r = rows.get(id) ?? {
        id,
        name: players[id]?.name ?? '?',
        games: 0,
        minutes: 0,
        gkMinutes: 0,
        goals: 0,
        share: 0,
        possible: 0,
      };
      r.games++;
      r.minutes += p.totalMs / 60000;
      r.gkMinutes += p.gkMs / 60000;
      r.possible += s.gameMs / 60000;
      r.goals += s.goals.filter((g) => g.side === 'us' && g.scorerId === id).length;
      rows.set(id, r);
    }
  }
  return [...rows.values()]
    .map(({ possible, ...r }) => ({
      ...r,
      minutes: Math.round(r.minutes),
      gkMinutes: Math.round(r.gkMinutes),
      share: possible > 0 ? r.minutes / possible : 0,
    }))
    .sort((a, b) => a.share - b.share);
}

/** Für die Auto-Aufstellung: wer zuletzt wenig gespielt hat, startet. */
export function lastShare(matches: Match[], id: Id): number {
  const done = matches
    .filter((m) => m.status === 'done' && m.presentIds.includes(id))
    .sort((a, b) => b.createdAt - a.createdAt);
  const last = done[0];
  if (!last) return 0.5;
  const s = computeState(last, Date.now());
  return s.gameMs > 0 ? s.players[id].totalMs / s.gameMs : 0.5;
}

export { minutes };

import { useState } from 'react';
import { formatDate, matchTitle, playerRows, scorerSummary, scoreText, shareText as buildText } from '../domain/report';
import { computeState } from '../domain/state';
import { Match, ROLE_NAMES, Role } from '../domain/types';
import { useStore } from '../store';
import { Header } from '../ui/components';
import { go } from '../ui/router';
import { renderShareImage, shareFile, shareText } from '../ui/shareImage';

export function Result({ match }: { match: Match }) {
  const { playersById: P, settings, deleteMatch, undo } = useStore();
  const [withTimes, setWithTimes] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const s = computeState(match, Date.now());
  const rows = playerRows(match, s, P);
  const max = Math.max(1, ...rows.map((r) => r.min));
  const scorers = scorerSummary(s, P);

  const flash = (t: string) => {
    setMsg(t);
    setTimeout(() => setMsg(null), 2500);
  };

  return (
    <div className="screen">
      <Header title="Auswertung" back="" />
      <main className="content stack">
        <div className="card center">
          <div className="muted">
            {formatDate(match.date)}
            {match.home === true ? ' · Heim' : match.home === false ? ' · Auswärts' : ''}
          </div>
          <h2>{matchTitle(match, settings.teamName)}</h2>
          <div className="result-score">{scoreText(match, s)}</div>
          {scorers.length > 0 && (
            <p>⚽ {scorers.map((x) => (x.goals > 1 ? `${x.name} (${x.goals})` : x.name)).join(', ')}</p>
          )}
        </div>

        <div className="card">
          <h3>Spielzeit</h3>
          <ul className="bars">
            {rows.map((r) => {
              const roles = Object.entries(s.players[r.id].roleMs)
                .filter(([, ms]) => (ms ?? 0) >= 60000)
                .map(([role, ms]) => `${ROLE_NAMES[role as Role]} ${Math.round((ms ?? 0) / 60000)}′`)
                .join(' · ');
              return (
                <li key={r.id} className="bar-li">
                  <span className="bar-name">
                    {r.name}
                    {r.goals > 0 && ` ${'⚽'.repeat(r.goals)}`}
                  </span>
                  <span className="bar">
                    <span style={{ width: `${(r.min / max) * 100}%` }} />
                  </span>
                  <span className="bar-val">{r.min}′</span>
                  {roles && <small className="bar-roles">{roles}</small>}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="card stack">
          <h3>Teilen</h3>
          <label className="check">
            <input type="checkbox" checked={withTimes} onChange={(e) => setWithTimes(e.target.checked)} />
            Spielzeiten mit teilen
          </label>
          <div className="row">
            <button
              className="btn btn-primary grow"
              onClick={async () => {
                const r = await shareText(buildText(match, P, settings.teamName, withTimes));
                if (r === 'copied') flash('Text kopiert – in WhatsApp einfügen');
              }}
            >
              💬 Als Text
            </button>
            <button
              className="btn grow"
              onClick={async () => {
                const blob = await renderShareImage(match, P, settings.teamName, withTimes);
                const r = await shareFile(blob, `evnly-${match.date}.png`);
                if (r === 'downloaded') flash('Bild gespeichert');
              }}
            >
              🖼 Als Bild
            </button>
          </div>
          {msg && <p className="ok">{msg}</p>}
        </div>

        <button className="btn btn-xl" onClick={() => go('')}>
          Fertig
        </button>
        <div className="row">
          <button
            className="btn btn-ghost grow"
            onClick={() => {
              undo(match.id);
              go(`spiel/${match.id}`);
            }}
          >
            ↶ Abpfiff zurücknehmen
          </button>
          {confirmDel ? (
            <button
              className="btn btn-danger grow"
              onClick={() => {
                deleteMatch(match.id);
                go('historie');
              }}
            >
              Wirklich löschen
            </button>
          ) : (
            <button className="btn btn-ghost grow" onClick={() => setConfirmDel(true)}>
              Spiel löschen
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

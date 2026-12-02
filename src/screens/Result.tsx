import { useState } from 'react';
import { formatDate, matchTitle, playerRows, scorerSummary, scoreText, shareText as buildText } from '../domain/report';
import { computeState } from '../domain/state';
import { Match, ROLE_NAMES, Role } from '../domain/types';
import { useStore } from '../store';
import { BallIcon, Icon } from '../ui/Icon';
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
        <div className="hero result-hero">
          <div className="muted">
            {formatDate(match.date)}
            {match.home === true ? ' · Heim' : match.home === false ? ' · Auswärts' : ''}
          </div>
          <h2>{matchTitle(match, settings.teamName)}</h2>
          <div className="result-score">{scoreText(match, s)}</div>
          {scorers.length > 0 && (
            <div className="scorers">
              {scorers.map((x) => (
                <span className="scorer" key={x.name}>
                  <BallIcon size={18} /> {x.name}
                  {x.goals > 1 && ` ×${x.goals}`}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <span className="card-title">Spielzeit</span>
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
                    {r.goals > 0 && ` · ${r.goals} ${r.goals > 1 ? 'Tore' : 'Tor'}`}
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
          <span className="card-title">Teilen</span>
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
              <Icon name="text" /> Als Text
            </button>
            <button
              className="btn grow"
              onClick={async () => {
                const blob = await renderShareImage(match, P, settings.teamName, withTimes);
                const r = await shareFile(blob, `evnly-${match.date}.png`);
                if (r === 'downloaded') flash('Bild gespeichert');
              }}
            >
              <Icon name="image" /> Als Bild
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
            <Icon name="undo" /> Abpfiff zurück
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

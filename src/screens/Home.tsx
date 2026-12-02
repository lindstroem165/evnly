import { computeState } from '../domain/state';
import { formatDate, matchTitle, scoreText } from '../domain/report';
import { useStore } from '../store';
import { Header } from '../ui/components';
import { go } from '../ui/router';

export function Home() {
  const { matches, players, settings } = useStore();
  const live = matches.find((m) => m.status === 'live');
  const drafts = matches.filter((m) => m.status === 'setup').sort((a, b) => b.createdAt - a.createdAt);
  const roster = players.filter((p) => !p.archived);
  const done = matches.filter((m) => m.status === 'done').length;

  return (
    <div className="screen">
      <Header />
      <main className="content stack">
        {live && (
          <button className="btn btn-primary btn-xl" onClick={() => go(`spiel/${live.id}`)}>
            ▶ Spiel fortsetzen
            <small>
              {matchTitle(live, settings.teamName)} · {scoreText(live, computeState(live, Date.now()))}
            </small>
          </button>
        )}
        {drafts[0] && !live && (
          <button className="btn btn-xl" onClick={() => go(`spiel/${drafts[0].id}`)}>
            Vorbereitung fortsetzen
            <small>
              {drafts[0].opponent || 'ohne Gegner'} · {formatDate(drafts[0].date)}
            </small>
          </button>
        )}
        {roster.length === 0 ? (
          <div className="card stack">
            <h2>Willkommen bei evnly</h2>
            <p>Leg zuerst deinen Kader an – danach ist jedes Spiel in einer Minute vorbereitet.</p>
            <button className="btn btn-primary btn-xl" onClick={() => go('kader')}>
              Kader anlegen
            </button>
          </div>
        ) : (
          <button
            className={`btn btn-xl ${live ? '' : 'btn-primary'}`}
            onClick={() => go('neu')}
          >
            ＋ Neues Spiel
          </button>
        )}
        <div className="grid2">
          <button className="btn btn-tile" onClick={() => go('kader')}>
            <span className="big">👥</span>Kader<small>{roster.length} Kinder</small>
          </button>
          <button className="btn btn-tile" onClick={() => go('historie')}>
            <span className="big">📋</span>Spiele<small>{done} gespielt</small>
          </button>
          <button className="btn btn-tile" onClick={() => go('saison')}>
            <span className="big">📊</span>Saison<small>Spielzeit gesamt</small>
          </button>
          <button className="btn btn-tile" onClick={() => go('einstellungen')}>
            <span className="big">⚙️</span>Einstellungen<small>Team, Backup</small>
          </button>
        </div>
      </main>
    </div>
  );
}

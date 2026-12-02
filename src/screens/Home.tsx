import { computeState } from '../domain/state';
import { formatDate, matchTitle, scoreText } from '../domain/report';
import { useStore } from '../store';
import { Header } from '../ui/components';
import { Icon, IconName } from '../ui/Icon';
import { go } from '../ui/router';

export function Home() {
  const { matches, players, settings } = useStore();
  const live = matches.find((m) => m.status === 'live');
  const drafts = matches.filter((m) => m.status === 'setup').sort((a, b) => b.createdAt - a.createdAt);
  const roster = players.filter((p) => !p.archived);
  const done = matches.filter((m) => m.status === 'done');
  const last = [...done].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];

  const nav: { to: string; icon: IconName; title: string; sub: string }[] = [
    { to: 'kader', icon: 'users', title: 'Kader', sub: `${roster.length} Kinder` },
    { to: 'historie', icon: 'list', title: 'Spiele', sub: `${done.length} gespielt` },
    { to: 'saison', icon: 'chart', title: 'Saison', sub: 'Spielzeit gesamt' },
    { to: 'einstellungen', icon: 'settings', title: 'Einstellungen', sub: 'Team & Backup' },
  ];

  return (
    <div className="screen">
      <Header />
      <main className="content stack">
        {live ? (
          <section className="hero">
            <span className="eyebrow">
              <span className="live-dot" />
              Spiel läuft
            </span>
            <div className="row between">
              <div className="hero-title">{matchTitle(live, settings.teamName)}</div>
              <div className="hero-score">{scoreText(live, computeState(live, Date.now()))}</div>
            </div>
            <button className="btn btn-primary btn-xl" onClick={() => go(`spiel/${live.id}`)}>
              <Icon name="play" fill /> Zum Spiel
            </button>
          </section>
        ) : roster.length === 0 ? (
          <section className="hero">
            <span className="eyebrow">Willkommen</span>
            <div className="hero-title">Faire Spielzeit für jedes Kind.</div>
            <p className="muted">Leg zuerst deinen Kader an – danach ist jedes Spiel in einer Minute vorbereitet.</p>
            <button className="btn btn-primary btn-xl" onClick={() => go('kader')}>
              <Icon name="users" /> Kader anlegen
            </button>
          </section>
        ) : (
          <section className="hero">
            <span className="eyebrow">Bereit für den Anpfiff?</span>
            <div className="hero-title">{settings.teamName}</div>
            {last && (
              <p className="muted">
                Zuletzt: {matchTitle(last, settings.teamName)} {scoreText(last, computeState(last, Date.now()))} ·{' '}
                {formatDate(last.date)}
              </p>
            )}
            {drafts[0] && (
              <button className="btn btn-lg" onClick={() => go(`spiel/${drafts[0].id}`)}>
                <Icon name="edit" /> Vorbereitung fortsetzen
              </button>
            )}
            <button className="btn btn-primary btn-xl" onClick={() => go('neu')}>
              <Icon name="plus" /> Neues Spiel
            </button>
          </section>
        )}
        <div className="grid2">
          {nav.map((n) => (
            <button key={n.to} className="navtile" onClick={() => go(n.to)}>
              <span className="ico">
                <Icon name={n.icon} />
              </span>
              <span>
                <b>{n.title}</b>
                <small>{n.sub}</small>
              </span>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}

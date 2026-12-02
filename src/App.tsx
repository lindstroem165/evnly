import { useEffect } from 'react';
import { formationsFor, formationSize } from './domain/formation';
import { uid } from './domain/id';
import { autoLineup } from './domain/lineup';
import { lastShare } from './domain/report';
import { DEFAULT_FORMAT, Match } from './domain/types';
import { Home } from './screens/Home';
import { History, Season, SettingsScreen } from './screens/Lists';
import { Live } from './screens/Live';
import { Result } from './screens/Result';
import { Roster } from './screens/Roster';
import { Setup } from './screens/Setup';
import { useStore } from './store';
import { go, useRoute } from './ui/router';

export function App() {
  const store = useStore();
  const route = useRoute();
  const [page, id] = route;

  // Neues Spiel anlegen (mit Vorlage/Defaults) und direkt in die Vorbereitung
  useEffect(() => {
    if (!store.ready || page !== 'neu') return;
    const tpl = store.templates.find((t) => t.id === store.settings.lastTemplateId);
    const format = tpl?.format ?? DEFAULT_FORMAT;
    const formation =
      tpl?.formation && formationSize(tpl.formation) === format.fieldPlayers ? tpl.formation : formationsFor(format.fieldPlayers)[0];
    const presentIds = store.players.filter((p) => !p.archived).map((p) => p.id);
    const m: Match = {
      id: uid(),
      createdAt: Date.now(),
      date: new Date().toLocaleDateString('sv-SE'),
      home: null,
      format,
      formation,
      presentIds,
      lineup: autoLineup(formation, presentIds, store.playersById, (pid) => lastShare(store.matches, pid)),
      plan: null,
      status: 'setup',
      events: [],
    };
    store.saveMatch(m);
    go(`spiel/${m.id}`, true);
  }, [store.ready, page]);

  if (!store.ready) return <div className="splash" />;

  const match = id ? store.matches.find((m) => m.id === id) : undefined;
  switch (page) {
    case 'kader':
      return <Roster />;
    case 'spiel':
      if (!match) return <NotFound />;
      if (match.status === 'setup') return <Setup match={match} />;
      return <Live match={match} />;
    case 'ergebnis':
      return match ? <Result match={match} /> : <NotFound />;
    case 'historie':
      return <History />;
    case 'saison':
      return <Season />;
    case 'einstellungen':
      return <SettingsScreen />;
    case 'neu':
      return <div className="splash" />;
    default:
      return <Home />;
  }
}

function NotFound() {
  return (
    <div className="screen">
      <main className="content stack">
        <p>Spiel nicht gefunden.</p>
        <button className="btn btn-xl" onClick={() => go('')}>
          Zur Startseite
        </button>
      </main>
    </div>
  );
}

import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as db from './db/db';
import { DEFAULT_SETTINGS, ExportData, Settings } from './db/db';
import { uid } from './domain/id';
import { computeState, undoLast } from './domain/state';
import { EventBody, Match, MatchEvent, Player, Template } from './domain/types';

interface Data {
  players: Player[];
  matches: Match[];
  templates: Template[];
  settings: Settings;
}

interface StoreApi extends Data {
  ready: boolean;
  playersById: Record<string, Player>;
  savePlayer(p: Player): void;
  removePlayer(id: string): void;
  saveMatch(m: Match): void;
  /** Teil-Update auf Basis des neuesten Stands (sicher direkt nach appendEvents) */
  patchMatch(id: string, patch: Partial<Match>): void;
  deleteMatch(id: string): void;
  saveTemplate(t: Template): void;
  deleteTemplate(id: string): void;
  saveSettings(s: Partial<Settings>): void;
  /** hängt eine Aktion (1..n Events, eine Gruppe) ans Log und speichert sofort */
  appendEvents(matchId: string, bodies: EventBody[]): MatchEvent[];
  undo(matchId: string): MatchEvent[];
  patchEvent(matchId: string, eventId: string, patch: Partial<MatchEvent>): void;
  exportAll(): ExportData;
  importAll(d: ExportData): Promise<void>;
}

const Ctx = createContext<StoreApi | null>(null);

/** Status ergibt sich aus dem Log (wichtig für Rückgängig nach Abpfiff). */
function withStatus(m: Match): Match {
  if (m.status === 'setup') return m;
  const phase = computeState(m, Date.now()).phase;
  return { ...m, status: phase === 'ended' ? 'done' : 'live' };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>({
    players: [],
    matches: [],
    templates: [],
    settings: DEFAULT_SETTINGS,
  });
  const [ready, setReady] = useState(false);
  // Ref, damit schnelle Taps hintereinander immer auf dem neuesten Stand aufbauen
  const ref = useRef(data);
  const commit = (next: Data) => {
    ref.current = next;
    setData(next);
  };

  useEffect(() => {
    db.requestPersistence();
    db.loadAll().then((d) => {
      commit(d);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', data.settings.theme === 'sun' ? '#FFFFFF' : '#020F0B');
  }, [data.settings.theme]);

  const upsert = <K extends 'players' | 'matches' | 'templates'>(key: K, item: Data[K][number]) => {
    const list = ref.current[key] as { id: string }[];
    const i = list.findIndex((x) => x.id === item.id);
    const next = i >= 0 ? list.map((x, j) => (j === i ? item : x)) : [...list, item];
    commit({ ...ref.current, [key]: next });
    void db.put(key, item);
  };
  const remove = (key: 'players' | 'matches' | 'templates', id: string) => {
    commit({ ...ref.current, [key]: (ref.current[key] as { id: string }[]).filter((x) => x.id !== id) });
    void db.del(key, id);
  };
  const getMatch = (id: string) => {
    const m = ref.current.matches.find((x) => x.id === id);
    if (!m) throw new Error('Spiel nicht gefunden');
    return m;
  };

  const api: StoreApi = {
    ...data,
    ready,
    playersById: Object.fromEntries(data.players.map((p) => [p.id, p])),
    savePlayer: (p) => upsert('players', p),
    removePlayer: (id) => {
      const used = ref.current.matches.some((m) => m.presentIds.includes(id));
      const p = ref.current.players.find((x) => x.id === id);
      if (!p) return;
      if (used) upsert('players', { ...p, archived: true });
      else remove('players', id);
    },
    saveMatch: (m) => upsert('matches', m),
    patchMatch: (id, patch) => upsert('matches', { ...getMatch(id), ...patch }),
    deleteMatch: (id) => remove('matches', id),
    saveTemplate: (t) => upsert('templates', t),
    deleteTemplate: (id) => remove('templates', id),
    saveSettings: (s) => {
      const settings = { ...ref.current.settings, ...s };
      commit({ ...ref.current, settings });
      void db.putSettings(settings);
    },
    appendEvents: (matchId, bodies) => {
      const m = getMatch(matchId);
      const g = uid();
      const t = Date.now();
      const evs = bodies.map((b) => ({ ...b, id: uid(), t, g }) as MatchEvent);
      upsert('matches', withStatus({ ...m, events: [...m.events, ...evs] }));
      return evs;
    },
    undo: (matchId) => {
      const m = getMatch(matchId);
      const { events, removed } = undoLast(m.events);
      if (removed.length) upsert('matches', withStatus({ ...m, events }));
      return removed;
    },
    patchEvent: (matchId, eventId, patch) => {
      const m = getMatch(matchId);
      upsert('matches', {
        ...m,
        events: m.events.map((e) => (e.id === eventId ? ({ ...e, ...patch } as MatchEvent) : e)),
      });
    },
    exportAll: () => ({
      app: 'evnly',
      version: 1,
      exportedAt: new Date().toISOString(),
      players: ref.current.players,
      matches: ref.current.matches,
      templates: ref.current.templates,
      settings: ref.current.settings,
    }),
    importAll: async (d) => {
      if (d.app !== 'evnly' || !Array.isArray(d.players) || !Array.isArray(d.matches))
        throw new Error('Keine gültige evnly-Datei');
      await db.replaceAll(d);
      commit(await db.loadAll());
    },
  };

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider fehlt');
  return s;
}

/** Aktuelle Zeit als State – nur zum Neuzeichnen, gerechnet wird mit Zeitstempeln. */
export function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now());
  const tick = useCallback(() => setNow(Date.now()), []);
  useEffect(() => {
    const t = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [intervalMs, tick]);
  return now;
}

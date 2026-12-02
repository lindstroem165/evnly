import { openDB, type IDBPDatabase } from 'idb';
import type { Match, Player, Template } from '../domain/types';

export interface Settings {
  teamName: string;
  theme: 'dark' | 'sun';
  /** Wechsel erst vorbereiten und gesammelt umsetzen (Standard) oder sofort */
  subMode: 'prepare' | 'instant';
  lastTemplateId?: string;
}

export const DEFAULT_SETTINGS: Settings = { teamName: 'Wir', theme: 'dark', subMode: 'prepare' };

export interface ExportData {
  app: 'evnly';
  version: 1;
  exportedAt: string;
  players: Player[];
  matches: Match[];
  templates: Template[];
  settings: Settings;
}

type Store = 'players' | 'matches' | 'templates';

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB('evnly', 1, {
    upgrade(d) {
      d.createObjectStore('players', { keyPath: 'id' });
      d.createObjectStore('matches', { keyPath: 'id' });
      d.createObjectStore('templates', { keyPath: 'id' });
      d.createObjectStore('kv');
    },
  });
  return dbp;
}

export async function loadAll() {
  const d = await db();
  const [players, matches, templates, settings] = await Promise.all([
    d.getAll('players') as Promise<Player[]>,
    d.getAll('matches') as Promise<Match[]>,
    d.getAll('templates') as Promise<Template[]>,
    d.get('kv', 'settings') as Promise<Settings | undefined>,
  ]);
  return { players, matches, templates, settings: { ...DEFAULT_SETTINGS, ...settings } };
}

export async function put<T>(store: Store, value: T) {
  await (await db()).put(store, value);
}

export async function del(store: Store, id: string) {
  await (await db()).delete(store, id);
}

export async function putSettings(s: Settings) {
  await (await db()).put('kv', s, 'settings');
}

export async function replaceAll(data: ExportData) {
  const d = await db();
  const tx = d.transaction(['players', 'matches', 'templates', 'kv'], 'readwrite');
  await Promise.all([
    tx.objectStore('players').clear(),
    tx.objectStore('matches').clear(),
    tx.objectStore('templates').clear(),
  ]);
  for (const p of data.players) await tx.objectStore('players').put(p);
  for (const m of data.matches) await tx.objectStore('matches').put(m);
  for (const t of data.templates) await tx.objectStore('templates').put(t);
  await tx.objectStore('kv').put({ ...DEFAULT_SETTINGS, ...data.settings }, 'settings');
  await tx.done;
}

/** Browser bitten, die Daten nicht automatisch zu löschen */
export function requestPersistence() {
  navigator.storage?.persist?.().catch(() => {});
}

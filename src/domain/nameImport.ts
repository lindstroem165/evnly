import { Player } from './types';

/** Ein erkannter Eintrag aus einer eingefügten Liste (DFBnet, Excel, WhatsApp …). */
export interface ParsedName {
  first: string;
  last?: string;
  number?: number;
  goalie: boolean;
}

export type NameOrder = 'first-last' | 'last-first';

const DATE = /\b\d{1,2}\.\d{1,2}\.(\d{2}|\d{4})\b/g;
const HEADER = /\b(vor)?name\b|\bspieler(in)?\b|\bpass(nr|nummer)?\b|\bgeb(\.|urtsdatum)?\b|\brückennummer\b/i;
const GOALIE = /^\(?(tw|torwart|torhüter(in)?)\)?$/i;

const isCaps = (w: string) => w.length > 1 && w === w.toLocaleUpperCase('de') && /\p{L}/u.test(w);
const titleCase = (w: string) =>
  isCaps(w) ? w.toLocaleLowerCase('de').replace(/(^|[-\s])\p{L}/gu, (c) => c.toLocaleUpperCase('de')) : w;

/** Vergleichsschlüssel: klein, ohne Akzente/Umlaut-Punkte. */
export const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

const splitLine = (line: string): string[] | null => {
  if (line.includes('\t')) return line.split('\t');
  if (line.includes(';')) return line.split(';');
  return null;
};

/** Rät die Reihenfolge: Spalten oder „Nachname, Vorname“ → Nachname zuerst. */
export function guessOrder(text: string): NameOrder {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !HEADER.test(l));
  const lastFirst = lines.filter((l) => splitLine(l) || /\p{L},\s*\p{L}/u.test(l)).length;
  return lastFirst > lines.length / 2 ? 'last-first' : 'first-last';
}

/**
 * Liest eine Namensliste. Pro Zeile ein Kind; Passnummern, Geburtsdaten und
 * Überschriften werden ignoriert, kleine Zahlen gelten als Rückennummer.
 */
export function parseNameList(text: string, order: NameOrder = guessOrder(text)): ParsedName[] {
  const out: ParsedName[] = [];
  let firstCol = -1;
  let lastCol = -1;

  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cols = splitLine(raw);

    if (HEADER.test(raw)) {
      // Kopfzeile aus Excel/CSV: Spalten merken, Zeile überspringen
      if (cols) {
        cols.forEach((c, i) => {
          if (/^\s*vorname\s*$/i.test(c)) firstCol = i;
          else if (/^\s*(nach)?name\s*$/i.test(c)) lastCol = i;
        });
      }
      continue;
    }

    let number: number | undefined;
    let goalie = false;
    let first = '';
    let last: string | undefined;

    const cleanWords = (s: string) =>
      s
        .replace(DATE, ' ')
        .replace(/[#()[\]]/g, ' ')
        .split(/\s+/)
        .filter((w) => {
          if (!w) return false;
          if (GOALIE.test(w)) return (goalie = true), false;
          const n = w.replace(/\.$/, '');
          if (/^\d+$/.test(n)) {
            if (n.length <= 2 && number === undefined) number = Number(n);
            return false;
          }
          return /\p{L}/u.test(w);
        })
        .map((w) => w.replace(/[.,:]+$/, ''));

    if (cols && firstCol >= 0) {
      first = cleanWords(cols[firstCol] ?? '').join(' ');
      last = lastCol >= 0 ? cleanWords(cols[lastCol] ?? '').join(' ') : undefined;
      cols.forEach((c, i) => i !== firstCol && i !== lastCol && cleanWords(c));
    } else if (cols) {
      const texts = cols.map(cleanWords).filter((w) => w.length);
      if (texts.length >= 2) {
        const [a, b] = order === 'last-first' ? [texts[1], texts[0]] : [texts[0], texts[1]];
        first = a.join(' ');
        last = b.join(' ');
      } else if (texts.length === 1) {
        ({ first, last } = fromWords(texts[0], order));
      }
    } else if (/,/.test(raw.replace(DATE, ''))) {
      // „Müller, Max“
      const [l, ...rest] = raw.split(',');
      const lw = cleanWords(l);
      const fw = cleanWords(rest.join(' '));
      first = fw.join(' ');
      last = lw.join(' ') || undefined;
      if (!first) ({ first, last } = fromWords(lw, order));
    } else {
      ({ first, last } = fromWords(cleanWords(raw), order));
    }

    // nur der (erste) Vorname
    first = titleCase(first.split(/\s+/)[0] ?? '');
    if (!first) continue;
    out.push({ first, last: last ? titleCase(last) : undefined, number, goalie });
  }
  return out;
}

function fromWords(words: string[], order: NameOrder): { first: string; last?: string } {
  if (words.length === 0) return { first: '' };
  if (words.length === 1) return { first: words[0] };
  // „MÜLLER Max“ – der großgeschriebene Teil ist der Nachname
  const caps = words.filter(isCaps);
  if (caps.length && caps.length < words.length) {
    return { first: words.filter((w) => !isCaps(w)).join(' '), last: caps.join(' ') };
  }
  return order === 'last-first'
    ? { first: words[words.length - 1], last: words.slice(0, -1).join(' ') }
    : { first: words[0], last: words.slice(1).join(' ') };
}

/** Vorname (+ Initiale), z. B. „Max M.“ → { first: 'max', initial: 'm' } */
function splitDisplay(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  return { first: nameKey(first ?? ''), initial: rest.length ? nameKey(rest[0])[0] : undefined };
}

/** Findet das passende Kind im Kader: über den Vornamen, bei Doppelten über die Initiale. */
export function findPlayer(entry: ParsedName, players: Player[]): Player | undefined {
  const key = nameKey(entry.first);
  const ini = entry.last ? nameKey(entry.last)[0] : undefined;
  const same = players.filter((p) => splitDisplay(p.name).first === key);
  if (same.length <= 1) {
    const p = same[0];
    // „Max M.“ im Kader passt nicht auf „Max Schmidt“
    if (p && ini && splitDisplay(p.name).initial && splitDisplay(p.name).initial !== ini) return undefined;
    return p;
  }
  return same.find((p) => splitDisplay(p.name).initial === ini);
}

/** Anzeigename für neue Kinder: Vorname, bei Doppelten mit Initiale („Max M.“). */
export function displayNames(entries: ParsedName[], existing: Player[]): string[] {
  const count = new Map<string, number>();
  const bump = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
  entries.forEach((e) => bump(nameKey(e.first)));
  existing.forEach((p) => {
    const k = splitDisplay(p.name).first;
    if (!entries.some((e) => nameKey(e.first) === k && findPlayer(e, [p]))) bump(k);
  });
  return entries.map((e) =>
    (count.get(nameKey(e.first)) ?? 0) > 1 && e.last ? `${e.first} ${e.last[0].toLocaleUpperCase('de')}.` : e.first,
  );
}

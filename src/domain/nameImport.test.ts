import { describe, expect, it } from 'vitest';
import { displayNames, findPlayer, guessOrder, parseNameList } from './nameImport';
import { Player } from './types';

const P = (id: string, name: string): Player => ({ id, name, roles: [], isGoalie: false, createdAt: 0 });
const firsts = (t: string) => parseNameList(t).map((p) => p.first);

describe('parseNameList', () => {
  it('„Nachname, Vorname“ mit Passnummer und Geburtsdatum', () => {
    const r = parseNameList('Müller, Max  12345678  03.04.2016\nSchmidt, Jan-Luca 87654321 12.11.2015');
    expect(r.map((p) => [p.first, p.last])).toEqual([
      ['Max', 'Müller'],
      ['Jan-Luca', 'Schmidt'],
    ]);
  });

  it('Rückennummer vorne, Vorname zuerst, nur erster Vorname', () => {
    const r = parseNameList('7 Max Paul Müller\n10. Ben Weber (TW)');
    expect(r).toEqual([
      { first: 'Max', last: 'Paul Müller', number: 7, goalie: false },
      { first: 'Ben', last: 'Weber', number: 10, goalie: true },
    ]);
  });

  it('Excel-Spalten mit Kopfzeile', () => {
    expect(firsts('Name\tVorname\tGeb.-Datum\nMüller\tMax\t03.04.2016\nWeber\tBen\t01.01.2016')).toEqual([
      'Max',
      'Ben',
    ]);
  });

  it('Spalten ohne Kopfzeile: Nachname zuerst', () => {
    expect(guessOrder('Müller\tMax\nWeber\tBen')).toBe('last-first');
    expect(firsts('Müller\tMax\nWeber\tBen')).toEqual(['Max', 'Ben']);
  });

  it('GROSSGESCHRIEBENER Nachname', () => {
    expect(firsts('MÜLLER Max\nBen WEBER')).toEqual(['Max', 'Ben']);
    expect(parseNameList('MAX')[0].first).toBe('Max');
  });

  it('Leerzeilen und reine Zahlen ignorieren', () => {
    expect(firsts('\n  \n12345\nLea\n')).toEqual(['Lea']);
  });
});

describe('findPlayer / displayNames', () => {
  it('findet über Vornamen, Doppelte über Initiale', () => {
    const team = [P('a', 'Max M.'), P('b', 'Max S.'), P('c', 'Ben')];
    const [m1, m2, ben, lea] = parseNameList('Müller, Max\nSchmidt, Max\nWeber, Ben\nLea Kurz');
    expect(findPlayer(m1, team)?.id).toBe('a');
    expect(findPlayer(m2, team)?.id).toBe('b');
    expect(findPlayer(ben, team)?.id).toBe('c');
    expect(findPlayer(lea, team)).toBeUndefined();
  });

  it('Umlaute/Akzente egal', () => {
    expect(findPlayer(parseNameList('Zoe')[0], [P('z', 'Zoë')])?.id).toBe('z');
  });

  it('Initiale nur bei doppelten Vornamen', () => {
    const e = parseNameList('Max Müller\nMax Schmidt\nBen Weber\nLea Kurz');
    expect(displayNames(e, [P('l', 'Lea')])).toEqual(['Max M.', 'Max S.', 'Ben', 'Lea']);
    expect(displayNames(parseNameList('Ben Weber'), [P('b', 'Ben S.')])).toEqual(['Ben W.']);
  });
});

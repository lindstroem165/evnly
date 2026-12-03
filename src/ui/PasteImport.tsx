import { useMemo, useState } from 'react';
import { uid } from '../domain/id';
import { displayNames, findPlayer, guessOrder, NameOrder, parseNameList, ParsedName } from '../domain/nameImport';
import { Id, Player } from '../domain/types';
import { useStore } from '../store';
import { Icon } from './Icon';
import { Seg, Sheet } from './components';

interface Row {
  entry: ParsedName;
  name: string;
  player?: Player;
}

/**
 * Namensliste einfügen (DFBnet, Excel, WhatsApp …).
 * - mode "kader": neue Kinder anlegen, vorhandene überspringen
 * - mode "spiel": gemeldete Kinder auf „da“, alle anderen abwählen
 */
export function PasteImport({
  mode,
  open,
  onClose,
  onApply,
}: {
  mode: 'kader' | 'spiel';
  open: boolean;
  onClose: () => void;
  /** nur im Spiel-Modus: die gemeldeten Kinder */
  onApply?: (presentIds: Id[]) => void;
}) {
  const { players, savePlayer } = useStore();
  const [text, setText] = useState('');
  const [order, setOrder] = useState<NameOrder | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());

  const effOrder = order ?? guessOrder(text);
  const rows = useMemo<Row[]>(() => {
    const entries = parseNameList(text, effOrder);
    const names = displayNames(entries, players);
    const seen = new Set<string>();
    const out: Row[] = [];
    entries.forEach((entry, i) => {
      const player = findPlayer(entry, players);
      const key = player ? player.id : names[i].toLowerCase();
      if (seen.has(key)) return; // doppelt eingefügt
      seen.add(key);
      out.push({ entry, name: names[i], player });
    });
    return out;
  }, [text, effOrder, players]);

  const isNew = (r: Row) => !r.player || r.player.archived;
  const chosen = (i: number) => !skip.has(i);
  const toggle = (i: number) => {
    const s = new Set(skip);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    setSkip(s);
  };

  const matchedIds = new Set(rows.filter((r) => r.player).map((r) => r.player!.id));
  const dropped = mode === 'spiel' ? players.filter((p) => !p.archived && !matchedIds.has(p.id)) : [];
  const newCount = rows.filter((r, i) => isNew(r) && chosen(i)).length;

  const close = () => {
    setText('');
    setOrder(null);
    setSkip(new Set());
    onClose();
  };

  const apply = () => {
    const ids: Id[] = [];
    rows.forEach((r, i) => {
      if (r.player && !r.player.archived) return void ids.push(r.player.id);
      if (!chosen(i)) return;
      if (r.player) {
        savePlayer({ ...r.player, archived: false });
        ids.push(r.player.id);
      } else {
        const p: Player = {
          id: uid(),
          name: r.name,
          number: r.entry.number,
          roles: [],
          isGoalie: r.entry.goalie,
          createdAt: Date.now(),
        };
        savePlayer(p);
        ids.push(p.id);
      }
    });
    if (mode === 'spiel') onApply?.(ids);
    close();
  };

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setText(t);
    } catch {
      /* kein Zugriff – dann eben per Hand einfügen */
    }
  };

  const canApply = mode === 'spiel' ? rows.length > 0 : newCount > 0;

  return (
    <Sheet open={open} onClose={close} title={mode === 'spiel' ? 'Gemeldete Kinder übernehmen' : 'Liste einfügen'}>
      <div className="stack">
        <p className="hint">
          {mode === 'spiel'
            ? 'Liste der fürs Spiel gemeldeten Kinder einfügen (z. B. aus dem DFBnet-Spielbericht). Alle anderen werden abgewählt.'
            : 'Namen aus DFBnet, Excel oder WhatsApp kopieren und hier einfügen – eine Zeile pro Kind. Übernommen wird nur der Vorname.'}
        </p>
        <textarea
          className="paste-area"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSkip(new Set());
          }}
          placeholder={'Müller, Max\nSchmidt, Lea\n…'}
          spellCheck={false}
        />
        {!text && 'clipboard' in navigator && (
          <button className="btn" onClick={paste}>
            Aus Zwischenablage einfügen
          </button>
        )}

        {rows.length > 0 && (
          <>
            <Seg
              options={[
                { value: 'first-last', label: 'Vorname zuerst' },
                { value: 'last-first', label: 'Nachname zuerst' },
              ]}
              value={effOrder}
              onChange={(v) => setOrder(v as NameOrder)}
            />
            <ul className="import-list">
              {rows.map((r, i) => {
                const known = r.player && !r.player.archived;
                return (
                  <li key={i}>
                    <label className={`check ${known && mode === 'kader' ? 'skipped' : ''}`}>
                      <input
                        type="checkbox"
                        checked={known ? true : chosen(i)}
                        disabled={!!known}
                        onChange={() => toggle(i)}
                      />
                      <span className="grow">
                        {known ? r.player!.name : r.name}
                        {r.entry.number !== undefined && <small> #{r.entry.number}</small>}
                        {r.entry.goalie && <small> · TW</small>}
                      </span>
                      <small className="muted">
                        {known
                          ? mode === 'kader'
                            ? 'schon im Kader'
                            : '✓ da'
                          : r.player
                            ? 'wieder in den Kader'
                            : mode === 'spiel'
                              ? 'neu im Kader'
                              : 'neu'}
                      </small>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {dropped.length > 0 && rows.length > 0 && (
          <p className="hint">
            <b>Nicht gemeldet, wird abgewählt:</b> {dropped.map((p) => p.name).join(', ')}
          </p>
        )}

        <button className="btn btn-primary btn-xl" onClick={apply} disabled={!canApply}>
          <Icon name="check" />
          {mode === 'spiel'
            ? `${rows.filter((r, i) => !isNew(r) || chosen(i)).length} Kinder übernehmen`
            : `${newCount} ${newCount === 1 ? 'Kind' : 'Kinder'} hinzufügen`}
        </button>
      </div>
    </Sheet>
  );
}

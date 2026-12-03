import { useState } from 'react';
import { uid } from '../domain/id';
import { FIELD_ROLES, Player, Role, ROLE_NAMES } from '../domain/types';
import { useStore } from '../store';
import { Icon } from '../ui/Icon';
import { Header, Sheet } from '../ui/components';
import { PasteImport } from '../ui/PasteImport';

const empty = (): Player => ({ id: uid(), name: '', roles: [], isGoalie: false, createdAt: Date.now() });

export function Roster() {
  const { players, savePlayer, removePlayer } = useStore();
  const [edit, setEdit] = useState<Player | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [importing, setImporting] = useState(false);
  const list = players
    .filter((p) => !p.archived)
    .sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.name.localeCompare(b.name));

  const open = (p: Player | null) => {
    setIsNew(!p);
    setEdit(p ? { ...p } : empty());
    setConfirmDel(false);
  };
  const save = (next: boolean) => {
    if (!edit || !edit.name.trim()) return;
    savePlayer({ ...edit, name: edit.name.trim() });
    if (next) setEdit(empty());
    else setEdit(null);
  };
  const toggleRole = (r: Role) =>
    edit &&
    setEdit({
      ...edit,
      roles: edit.roles.includes(r) ? edit.roles.filter((x) => x !== r) : [...edit.roles, r],
    });

  return (
    <div className="screen">
      <Header title="Kader" back="" />
      <main className="content stack">
        <button className="btn btn-primary btn-xl" onClick={() => open(null)}>
          <Icon name="plus" /> Kind hinzufügen
        </button>
        <button className="btn" onClick={() => setImporting(true)}>
          <Icon name="list" /> Liste einfügen (z. B. aus DFBnet)
        </button>
        {list.length === 0 && <p className="muted">Noch niemand im Kader.</p>}
        <ul className="list">
          {list.map((p) => (
            <li key={p.id}>
              <button className="list-item" onClick={() => open(p)}>
                <span className={`jersey ${p.isGoalie ? 'gk' : ''}`}>{p.number ?? p.name.slice(0, 1)}</span>
                <span className="grow">
                  <b>{p.name}</b>
                  <small>
                    {[p.isGoalie && 'Torwart', ...p.roles.map((r) => ROLE_NAMES[r])]
                      .filter(Boolean)
                      .join(' · ') || 'keine Position'}
                  </small>
                </span>
                <Icon name="chevron" className="chev" />
              </button>
            </li>
          ))}
        </ul>
      </main>

      <PasteImport mode="kader" open={importing} onClose={() => setImporting(false)} />

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={isNew ? 'Neues Kind' : 'Bearbeiten'}>
        {edit && (
          <div className="stack">
            <label className="field">
              <span>Name / Spitzname</span>
              <input
                autoFocus
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && save(isNew)}
                enterKeyHint={isNew ? 'next' : 'done'}
              />
            </label>
            <label className="field">
              <span>Rückennummer (optional)</span>
              <input
                inputMode="numeric"
                value={edit.number ?? ''}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '');
                  setEdit({ ...edit, number: v ? Number(v) : undefined });
                }}
              />
            </label>
            <div className="field">
              <span>Bevorzugte Positionen</span>
              <div className="chips">
                {FIELD_ROLES.map((r) => (
                  <button
                    key={r}
                    className={`chip ${edit.roles.includes(r) ? 'on' : ''}`}
                    onClick={() => toggleRole(r)}
                  >
                    {ROLE_NAMES[r]}
                  </button>
                ))}
                <button
                  className={`chip ${edit.isGoalie ? 'on' : ''}`}
                  onClick={() => setEdit({ ...edit, isGoalie: !edit.isGoalie })}
                >
                  <Icon name="glove" size={20} /> Torwart
                </button>
              </div>
            </div>
            <div className="row">
              {isNew && (
                <button className="btn grow" onClick={() => save(true)} disabled={!edit.name.trim()}>
                  Speichern + nächstes
                </button>
              )}
              <button
                className="btn btn-primary grow"
                onClick={() => save(false)}
                disabled={!edit.name.trim()}
              >
                Speichern
              </button>
            </div>
            {!isNew &&
              (confirmDel ? (
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    removePlayer(edit.id);
                    setEdit(null);
                  }}
                >
                  Wirklich entfernen
                </button>
              ) : (
                <button className="btn btn-ghost" onClick={() => setConfirmDel(true)}>
                  Aus dem Kader entfernen
                </button>
              ))}
          </div>
        )}
      </Sheet>
    </div>
  );
}

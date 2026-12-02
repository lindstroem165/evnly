import { useRef, useState } from 'react';
import { formatDate, matchTitle, scoreText, seasonStats } from '../domain/report';
import { computeState } from '../domain/state';
import { useStore } from '../store';
import { Icon } from '../ui/Icon';
import { Header, Seg } from '../ui/components';
import { go } from '../ui/router';

export function History() {
  const { matches, settings } = useStore();
  const list = matches.filter((m) => m.status === 'done').sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  return (
    <div className="screen">
      <Header title="Spiele" back="" />
      <main className="content stack">
        {list.length === 0 && <p className="muted">Noch keine abgeschlossenen Spiele.</p>}
        <ul className="list">
          {list.map((m) => {
            const s = computeState(m, Date.now());
            const res = s.score.us > s.score.them ? 'win' : s.score.us < s.score.them ? 'loss' : 'draw';
            return (
              <li key={m.id}>
                <button className="list-item" onClick={() => go(`ergebnis/${m.id}`)}>
                  <span className={`result-badge ${res}`}>{scoreText(m, s)}</span>
                  <span className="grow">
                    <b>{matchTitle(m, settings.teamName)}</b>
                    <small>{formatDate(m.date)}</small>
                  </span>
                  <Icon name="chevron" className="chev" />
                </button>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}

export function Season() {
  const { matches, playersById } = useStore();
  const rows = seasonStats(matches, playersById);
  const max = Math.max(1, ...rows.map((r) => r.share));
  const games = matches.filter((m) => m.status === 'done').length;
  return (
    <div className="screen">
      <Header title="Saison" back="" />
      <main className="content stack">
        <p className="muted">
          {games} Spiele. Sortiert nach Anteil an der möglichen Spielzeit – oben stehen die Kinder, die bisher am wenigsten gespielt haben.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Anteil</th>
                <th>Sp.</th>
                <th>Min</th>
                <th>TW</th>
                <th>Tore</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.name}</b>
                  </td>
                  <td className="share-cell">
                    <span className="bar">
                      <span style={{ width: `${(r.share / max) * 100}%` }} />
                    </span>
                    {Math.round(r.share * 100)}%
                  </td>
                  <td>{r.games}</td>
                  <td>{r.minutes}</td>
                  <td>{r.gkMinutes}</td>
                  <td>{r.goals}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

export function SettingsScreen() {
  const { settings, saveSettings, exportAll, importAll, templates, deleteTemplate } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<File | null>(null);

  const download = () => {
    const blob = new Blob([JSON.stringify(exportAll(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `evnly-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <div className="screen">
      <Header title="Einstellungen" back="" />
      <main className="content stack">
        <div className="card stack">
          <label className="field">
            <span>Teamname (für Spielstand & Teilen)</span>
            <input value={settings.teamName} onChange={(e) => saveSettings({ teamName: e.target.value })} />
          </label>
          <div className="field">
            <span>Design</span>
            <Seg
              options={[
                { value: 'dark', label: 'Dunkel' },
                { value: 'sun', label: 'Sonne (Kontrast)' },
              ]}
              value={settings.theme}
              onChange={(v) => saveSettings({ theme: v })}
            />
          </div>
          <div className="field">
            <span>Wechsel im Spiel</span>
            <Seg
              options={[
                { value: 'prepare', label: 'Vorbereiten' },
                { value: 'instant', label: 'Sofort' },
              ]}
              value={settings.subMode}
              onChange={(v) => saveSettings({ subMode: v })}
            />
            <small className="muted">
              Vorbereiten: Paare antippen, dann mit einem Knopf „Wechsel umsetzen“. Sofort: jeder Wechsel gilt direkt.
            </small>
          </div>
        </div>

        {templates.length > 0 && (
          <div className="card stack">
            <span className="card-title">Vorlagen</span>
            {templates.map((t) => (
              <div className="row between" key={t.id}>
                <span>
                  {t.name} <small className="muted">{t.formation}</small>
                </span>
                <button className="btn btn-sm btn-ghost" onClick={() => deleteTemplate(t.id)}>
                  Löschen
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="card stack">
          <span className="card-title">Daten sichern</span>
          <p className="muted">Alle Daten liegen nur auf diesem Gerät. Ab und zu ein Backup machen!</p>
          <button className="btn" onClick={download}>
            <Icon name="download" /> Export (JSON)
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" /> Import (JSON)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              setPending(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          {pending && (
            <div className="stack">
              <p className="warn">Import ersetzt alle Daten auf diesem Gerät durch „{pending.name}“.</p>
              <div className="row">
                <button className="btn grow" onClick={() => setPending(null)}>
                  Abbrechen
                </button>
                <button
                  className="btn btn-danger grow"
                  onClick={async () => {
                    try {
                      await importAll(JSON.parse(await pending.text()));
                      setMsg('Import erfolgreich');
                    } catch (err) {
                      setMsg(`Fehler: ${(err as Error).message}`);
                    }
                    setPending(null);
                  }}
                >
                  Ersetzen
                </button>
              </div>
            </div>
          )}
          {msg && <p className="ok">{msg}</p>}
        </div>
        <p className="muted center">evnly v{__APP_VERSION__}</p>
      </main>
    </div>
  );
}

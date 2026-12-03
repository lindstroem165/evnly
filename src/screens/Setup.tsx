import { useState } from 'react';
import { formationsFor, formationSize, parseFormation, remapLineup } from '../domain/formation';
import { uid } from '../domain/id';
import { autoLineup } from '../domain/lineup';
import { createPlan } from '../domain/plan';
import { lastShare } from '../domain/report';
import {
  DEFAULT_PLAN_CONFIG,
  GK_SLOT,
  Id,
  Match,
  MatchFormat,
  PlanConfig,
  Slot,
} from '../domain/types';
import { useStore } from '../store';
import { Icon } from '../ui/Icon';
import { Header, Seg, Stepper } from '../ui/components';
import { FieldView } from '../ui/field';
import { PasteImport } from '../ui/PasteImport';
import { PlanEditor } from '../ui/PlanEditor';
import { go } from '../ui/router';

const STEPS = ['Spiel', 'Aufstellung', 'Wechselplan'];

export function Setup({ match }: { match: Match }) {
  const store = useStore();
  const { players, templates, saveMatch, saveTemplate, saveSettings, settings } = store;
  const [step, setStep] = useState(0);
  const save = (patch: Partial<Match>) => saveMatch({ ...match, ...patch });
  const roster = players
    .filter((p) => !p.archived || match.presentIds.includes(p.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="screen">
      <Header title="Spiel vorbereiten" back="" />
      <nav className="steps">
        {STEPS.map((s, i) => (
          <button key={s} className={i === step ? 'on' : i < step ? 'done' : ''} onClick={() => setStep(i)}>
            {i + 1}. {s}
          </button>
        ))}
      </nav>
      <main className="content stack">
        {step === 0 && (
          <StepGame
            match={match}
            save={save}
            roster={roster}
            templates={templates}
            onSaveTemplate={(name) => {
              const t = { id: uid(), name, format: match.format, formation: match.formation };
              saveTemplate(t);
              saveSettings({ lastTemplateId: t.id });
            }}
            onPickTemplate={(id) => saveSettings({ lastTemplateId: id })}
            selectedTemplate={settings.lastTemplateId}
          />
        )}
        {step === 1 && <StepLineup match={match} save={save} />}
        {step === 2 && <StepPlan match={match} save={save} />}
      </main>
      <footer className="bottombar">
        {step > 0 && (
          <button className="btn" onClick={() => setStep(step - 1)}>
            <Icon name="back" /> Zurück
          </button>
        )}
        {step < 2 ? (
          <button className="btn btn-primary grow" onClick={() => setStep(step + 1)}>
            Weiter <Icon name="chevron" />
          </button>
        ) : (
          <button
            className="btn btn-primary grow"
            onClick={() => {
              save({ status: 'live' });
              go(`spiel/${match.id}`, true);
            }}
          >
            <Icon name="play" fill /> Zum Spiel
          </button>
        )}
      </footer>
    </div>
  );
}

function StepLineup({ match, save }: { match: Match; save: (p: Partial<Match>) => void }) {
  const { playersById, matches } = useStore();
  const [sel, setSel] = useState<{ kind: 'slot' | 'player'; id: string } | null>(null);
  const lineup = match.lineup;
  const onPitch = new Set(Object.values(lineup).filter(Boolean) as Id[]);
  const bench = match.presentIds.filter((id) => !onPitch.has(id) && playersById[id]);
  const name = (id: Id) => playersById[id]?.name ?? '?';
  const formations = formationsFor(match.format.fieldPlayers);
  const [custom, setCustom] = useState(formations.includes(match.formation) ? '' : match.formation);

  const setLineup = (l: Record<string, Id | null>) => save({ lineup: l });
  const tapSlot = (slot: Slot) => {
    if (sel?.kind === 'player') {
      setLineup({ ...lineup, [slot.id]: sel.id });
      setSel(null);
    } else if (sel?.kind === 'slot') {
      if (sel.id !== slot.id)
        setLineup({ ...lineup, [slot.id]: lineup[sel.id] ?? null, [sel.id]: lineup[slot.id] ?? null });
      setSel(null);
    } else setSel({ kind: 'slot', id: slot.id });
  };
  const tapBench = (id: Id) => {
    if (sel?.kind === 'slot') {
      setLineup({ ...lineup, [sel.id]: id });
      setSel(null);
    } else setSel(sel?.id === id ? null : { kind: 'player', id });
  };
  const setFormation = (f: string) => {
    if (formationSize(f) !== match.format.fieldPlayers) return;
    save({ formation: f, lineup: remapLineup(lineup, match.formation, f) });
  };
  const filled = Object.values(lineup).filter(Boolean).length;
  const missingGk = !lineup[GK_SLOT];

  return (
    <>
      <div className="chips">
        {formations.map((f) => (
          <button key={f} className={`chip ${match.formation === f ? 'on' : ''}`} onClick={() => setFormation(f)}>
            {f}
          </button>
        ))}
        <input
          className="chip-input"
          placeholder="eigene, z. B. 2-2-2"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            if (parseFormation(e.target.value)) setFormation(e.target.value);
          }}
        />
      </div>
      <div className="row between">
        <p className="hint">
          {sel ? 'Jetzt Position oder Spieler antippen' : 'Antippen: Spieler → Position'}
        </p>
        <button
          className="btn btn-sm"
          onClick={() =>
            setLineup(
              autoLineup(match.formation, match.presentIds, playersById, (id) => lastShare(matches, id), lineup[GK_SLOT]),
            )
          }
        >
          <Icon name="sparkle" size={20} /> Automatisch
        </button>
      </div>
      <FieldView
        formation={match.formation}
        renderSlot={(s) => {
          const pid = lineup[s.id];
          return (
            <button
              className={`tile ${pid ? '' : 'empty'} ${s.id === GK_SLOT ? 'gk' : ''} ${sel?.kind === 'slot' && sel.id === s.id ? 'selected' : ''}`}
              onClick={() => tapSlot(s)}
            >
              <span className="tile-name">{pid ? name(pid) : 'frei'}</span>
              <span className="tile-sub">{s.label}</span>
            </button>
          );
        }}
      />
      {bench.length > 0 && (
        <h3 className="section-title">
          Bank <small>{bench.length}</small>
        </h3>
      )}
      <div className="bench">
        {bench.map((id) => (
          <button
            key={id}
            className={`tile ${sel?.kind === 'player' && sel.id === id ? 'selected' : ''}`}
            onClick={() => tapBench(id)}
          >
            <span className="tile-name">{name(id)}</span>
            <span className="tile-sub">{playersById[id].isGoalie ? 'Torwart' : ' '}</span>
          </button>
        ))}
      </div>
      {sel?.kind === 'slot' && lineup[sel.id] && (
        <button
          className="btn"
          onClick={() => {
            setLineup({ ...lineup, [sel.id]: null });
            setSel(null);
          }}
        >
          {name(lineup[sel.id]!)} auf die Bank
        </button>
      )}
      {(missingGk || filled < match.format.fieldPlayers + 1) && (
        <p className="warn">
          {missingGk ? 'Noch kein Torwart. ' : ''}
          {filled}/{match.format.fieldPlayers + 1} Positionen besetzt.
        </p>
      )}
    </>
  );
}

function StepPlan({ match, save }: { match: Match; save: (p: Partial<Match>) => void }) {
  const { playersById } = useStore();
  const [config, setConfig] = useState<PlanConfig>(() => {
    const c = match.plan?.config ?? DEFAULT_PLAN_CONFIG;
    const goalies = Array.from({ length: match.format.halves }, (_, h) => c.goalies[h] ?? match.lineup[GK_SLOT] ?? null);
    return { ...c, goalies };
  });
  const [timesText, setTimesText] = useState(config.times.join(', '));
  const usePlan = !!match.plan;
  const bench = match.presentIds.length - (match.format.fieldPlayers + 1);
  const build = (c: PlanConfig) => {
    setConfig(c);
    save({ plan: createPlan(match, playersById, c) });
  };
  const goalieOptions = match.presentIds.filter((id) => playersById[id]);

  return (
    <>
      <Seg
        options={[
          { value: false, label: 'Ohne Plan' },
          { value: true, label: 'Mit Wechselplan' },
        ]}
        value={usePlan}
        onChange={(v) => (v ? build(config) : save({ plan: null }))}
      />
      {!usePlan && (
        <p className="muted">
          Kein Problem: Im Spiel schlägt evnly auf Knopfdruck vor, wer als Nächstes rein und raus sollte.
        </p>
      )}
      {bench <= 0 && <p className="muted">Keine Ersatzspieler da – ein Wechselplan ist nicht nötig.</p>}
      {usePlan && (
        <>
          <div className="card stack">
            <Seg
              options={[
                { value: 'interval', label: 'Intervall' },
                { value: 'times', label: 'Feste Minuten' },
              ]}
              value={config.mode}
              onChange={(mode) => build({ ...config, mode: mode as PlanConfig['mode'] })}
            />
            {config.mode === 'interval' ? (
              <Stepper
                label="Wechsel alle"
                value={config.intervalMin}
                min={2}
                max={match.format.halfMinutes}
                suffix="min"
                onChange={(v) => build({ ...config, intervalMin: v })}
              />
            ) : (
              <label className="field">
                <span>Minuten je Halbzeit (z. B. 8, 16)</span>
                <input
                  inputMode="numeric"
                  value={timesText}
                  onChange={(e) => setTimesText(e.target.value)}
                  onBlur={() =>
                    build({
                      ...config,
                      times: timesText
                        .split(/[^\d]+/)
                        .filter(Boolean)
                        .map(Number),
                    })
                  }
                />
              </label>
            )}
            <Stepper
              label="Mindestens am Stück"
              value={config.minSpellMin}
              min={0}
              max={match.format.halfMinutes}
              suffix="min"
              onChange={(v) => build({ ...config, minSpellMin: v })}
            />
            {Array.from({ length: match.format.halves }, (_, h) =>
              h === 0 ? null : (
                <label className="field" key={h}>
                  <span>Torwart {h + 1}. Halbzeit</span>
                  <select
                    className="select"
                    value={config.goalies[h] ?? ''}
                    onChange={(e) => {
                      const goalies = [...config.goalies];
                      goalies[h] = e.target.value || null;
                      build({ ...config, goalies });
                    }}
                  >
                    <option value="">wie bisher</option>
                    {goalieOptions.map((id) => (
                      <option key={id} value={id}>
                        {playersById[id].name}
                        {playersById[id].isGoalie ? ' (TW)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
            <button className="btn" onClick={() => build(config)}>
              <Icon name="refresh" /> Plan neu berechnen
            </button>
          </div>
          {match.plan && (
            <PlanEditor
              match={match}
              plan={match.plan}
              players={playersById}
              onChange={(p) => save({ plan: p })}
            />
          )}
        </>
      )}
    </>
  );
}

function StepGame({
  match,
  save,
  roster,
  templates,
  onSaveTemplate,
  onPickTemplate,
  selectedTemplate,
}: {
  match: Match;
  save: (p: Partial<Match>) => void;
  roster: { id: Id; name: string; isGoalie: boolean }[];
  templates: { id: string; name: string; format: MatchFormat; formation?: string }[];
  onSaveTemplate: (name: string) => void;
  onPickTemplate: (id: string) => void;
  selectedTemplate?: string;
}) {
  const [tplName, setTplName] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const present = new Set(match.presentIds);
  const setPresent = (next: Id[]) => {
    const lineup = { ...match.lineup };
    for (const s in lineup) if (lineup[s] && !next.includes(lineup[s]!)) lineup[s] = null;
    save({ presentIds: next, lineup, plan: null });
  };
  const togglePresent = (id: Id) =>
    setPresent(present.has(id) ? match.presentIds.filter((x) => x !== id) : [...match.presentIds, id]);
  const setFormat = (f: MatchFormat, formation?: string) => {
    let form = formation && formationSize(formation) === f.fieldPlayers ? formation : match.formation;
    if (formationSize(form) !== f.fieldPlayers) form = formationsFor(f.fieldPlayers)[0];
    save({ format: f, formation: form, lineup: remapLineup(match.lineup, match.formation, form), plan: null });
  };
  const f = match.format;

  return (
    <>
      <h3 className="section-title">
        Wer ist da? <small>{present.size} Kinder</small>
      </h3>
      <div className="bench">
        {roster.map((p) => (
          <button key={p.id} className={`tile ${present.has(p.id) ? 'on' : 'off'}`} onClick={() => togglePresent(p.id)}>
            <span className="tile-name">{p.name}</span>
            <span className="tile-sub">{present.has(p.id) ? '✓ da' : 'fehlt'}</span>
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn btn-sm" onClick={() => save({ presentIds: roster.map((p) => p.id), plan: null })}>
          Alle da
        </button>
        <button className="btn btn-sm" onClick={() => setImporting(true)}>
          <Icon name="list" size={20} /> Gemeldete einfügen
        </button>
      </div>
      <PasteImport mode="spiel" open={importing} onClose={() => setImporting(false)} onApply={setPresent} />

      <div className="card stack">
        <label className="field">
          <span>Gegner (optional)</span>
          <input value={match.opponent ?? ''} onChange={(e) => save({ opponent: e.target.value })} />
        </label>
        <div className="row">
          <label className="field grow">
            <span>Datum</span>
            <input type="date" value={match.date} onChange={(e) => save({ date: e.target.value })} />
          </label>
        </div>
        <Seg
          options={[
            { value: true, label: 'Heim' },
            { value: false, label: 'Auswärts' },
            { value: null, label: '–' },
          ]}
          value={match.home ?? null}
          onChange={(v) => save({ home: v })}
        />
      </div>

      <div className="card stack">
        <span className="card-title">Spielformat</span>
        {templates.length > 0 && (
          <div className="chips">
            {templates.map((t) => (
              <button
                key={t.id}
                className={`chip ${selectedTemplate === t.id ? 'on' : ''}`}
                onClick={() => {
                  onPickTemplate(t.id);
                  setFormat(t.format, t.formation);
                }}
              >
                {t.name}
              </button>
            ))}
          </div>
        )}
        <Stepper label="Feldspieler + TW" value={f.fieldPlayers} min={3} max={10} suffix="+1" onChange={(v) => setFormat({ ...f, fieldPlayers: v })} />
        <Stepper label="Halbzeiten" value={f.halves} min={1} max={4} onChange={(v) => setFormat({ ...f, halves: v })} />
        <Stepper label="Minuten je HZ" value={f.halfMinutes} min={5} max={45} suffix="min" onChange={(v) => setFormat({ ...f, halfMinutes: v })} />
        {tplName === null ? (
          <button className="btn btn-sm" onClick={() => setTplName(`${f.fieldPlayers}+1 · ${f.halves}×${f.halfMinutes}`)}>
            Als Vorlage speichern
          </button>
        ) : (
          <div className="row">
            <input className="grow" value={tplName} onChange={(e) => setTplName(e.target.value)} />
            <button
              className="btn btn-primary"
              onClick={() => {
                if (tplName.trim()) onSaveTemplate(tplName.trim());
                setTplName(null);
              }}
            >
              Speichern
            </button>
          </div>
        )}
      </div>
    </>
  );
}

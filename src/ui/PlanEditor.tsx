import { uid } from '../domain/id';
import { simulatePlan, sortEntries } from '../domain/plan';
import { Id, Match, Plan, PlanEntry, Player } from '../domain/types';
import { Icon } from './Icon';

/** Plan vor dem Spiel / zur Halbzeit von Hand anpassen. */
export function PlanEditor({
  match,
  plan,
  players,
  onChange,
  hide,
  lineup,
  minutesSoFar,
  startMin = 0,
}: {
  match: Match;
  plan: Plan;
  players: Record<Id, Player>;
  onChange: (p: Plan) => void;
  /** z. B. erledigte Einträge ausblenden */
  hide?: (e: PlanEntry) => boolean;
  /** Ausgangsaufstellung für die Vorschau (Standard: Startaufstellung) */
  lineup?: Record<string, Id | null>;
  minutesSoFar?: Record<Id, number>;
  startMin?: number;
}) {
  const ids = match.presentIds.filter((id) => players[id]);
  const name = (id: Id | null | undefined) => (id ? (players[id]?.name ?? '?') : '–');
  const entries = sortEntries(plan.entries).filter((e) => !hide?.(e));
  const setEntry = (id: string, patch: Partial<PlanEntry> | null) =>
    onChange({
      ...plan,
      entries: patch
        ? plan.entries.map((e) => (e.id === id ? { ...e, ...patch } : e))
        : plan.entries.filter((e) => e.id !== id),
    });

  const preview = simulatePlan(
    { ...match, lineup: lineup ?? match.lineup },
    entries,
    startMin,
  );
  const totals = ids
    .map((id) => ({ id, min: Math.round((minutesSoFar?.[id] ?? 0) + preview[id]) }))
    .sort((a, b) => a.min - b.min);
  const maxMin = Math.max(1, ...totals.map((t) => t.min));

  const PlayerSelect = ({ value, onPick }: { value: Id | null; onPick: (id: Id) => void }) => (
    <select className="select" value={value ?? ''} onChange={(e) => onPick(e.target.value)}>
      <option value="" disabled>
        wählen…
      </option>
      {ids.map((id) => (
        <option key={id} value={id}>
          {name(id)}
        </option>
      ))}
    </select>
  );

  return (
    <div className="stack">
      {entries.length === 0 && <p className="muted">Keine Wechsel geplant.</p>}
      {entries.map((e) => (
        <div className="card plan-entry" key={e.id}>
          <div className="row between">
            <span className="plan-time">
              {e.half + 1}. HZ · {e.atMin === 0 ? 'Beginn' : `${e.atMin}′`}
            </span>
            <span className="row">
              <button
                className="btn btn-sm"
                onClick={() => setEntry(e.id, { atMin: Math.max(0, e.atMin - 1) })}
              >
                −1
              </button>
              <button
                className="btn btn-sm"
                onClick={() =>
                  setEntry(e.id, { atMin: Math.min(match.format.halfMinutes - 1, e.atMin + 1) })
                }
              >
                +1
              </button>
              <button className="btn btn-sm btn-ghost" onClick={() => setEntry(e.id, null)} aria-label="Zeitpunkt löschen">
                <Icon name="close" size={18} />
              </button>
            </span>
          </div>
          {e.gk && (
            <div className="swap-row">
              <span className="tag">TW</span>
              <PlayerSelect value={e.gk} onPick={(id) => setEntry(e.id, { gk: id })} />
              <button className="btn btn-sm btn-ghost" onClick={() => setEntry(e.id, { gk: undefined })}>
                <Icon name="close" size={18} />
              </button>
            </div>
          )}
          {e.swaps.map((s, i) => (
            <div className="swap-row" key={i}>
              <span className="tag in">rein</span>
              <PlayerSelect
                value={s.inId}
                onPick={(id) =>
                  setEntry(e.id, { swaps: e.swaps.map((x, j) => (j === i ? { ...x, inId: id } : x)) })
                }
              />
              <span className="tag out">für</span>
              <PlayerSelect
                value={s.outId}
                onPick={(id) =>
                  setEntry(e.id, {
                    swaps: e.swaps.map((x, j) => (j === i ? { ...x, outId: id, slot: undefined } : x)),
                  })
                }
              />
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => setEntry(e.id, { swaps: e.swaps.filter((_, j) => j !== i) })}
                aria-label="Wechsel löschen"
              >
                <Icon name="close" size={18} />
              </button>
            </div>
          ))}
          <button
            className="btn btn-sm"
            onClick={() =>
              setEntry(e.id, { swaps: [...e.swaps, { inId: ids[0], outId: ids[1] ?? null }] })
            }
          >
            <Icon name="plus" size={18} /> Wechsel
          </button>
        </div>
      ))}
      <button
        className="btn"
        onClick={() => {
          const last = entries[entries.length - 1];
          onChange({
            ...plan,
            entries: [
              ...plan.entries,
              { id: uid(), half: last?.half ?? 0, atMin: Math.min((last?.atMin ?? 0) + 5, match.format.halfMinutes - 1), swaps: [] },
            ],
          });
        }}
      >
        <Icon name="plus" /> Zeitpunkt
      </button>
      {match.format.halves > 1 && (
        <div className="row wrap">
          {Array.from({ length: match.format.halves }, (_, h) => (
            <button
              key={h}
              className="btn btn-sm"
              onClick={() =>
                onChange({ ...plan, entries: [...plan.entries, { id: uid(), half: h, atMin: h === 0 ? 5 : 0, swaps: [] }] })
              }
            >
              <Icon name="plus" size={18} /> {h + 1}. HZ
            </button>
          ))}
        </div>
      )}
      <div className="card">
        <span className="card-title">Geplante Spielzeit</span>
        <ul className="bars">
          {totals.map((t) => (
            <li key={t.id}>
              <span className="bar-name">{name(t.id)}</span>
              <span className="bar">
                <span style={{ width: `${(t.min / maxMin) * 100}%` }} />
              </span>
              <span className="bar-val">{t.min}′</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

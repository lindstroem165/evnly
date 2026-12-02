import { useEffect, useRef, useState } from 'react';
import { dueEntry, nextEntry, replan, sortEntries } from '../domain/plan';
import { matchTitle } from '../domain/report';
import { computeState, formatClock, light, MatchState, minutes, PlayerStats } from '../domain/state';
import {
  addPending,
  goalieChangeEvents,
  pendingToEvents,
  removePending,
  resolveEntry,
  ResolvedEntry,
  suggestSwaps,
  toEvents,
  validPending,
} from '../domain/suggest';
import { DEFAULT_PLAN_CONFIG, EventBody, GK_SLOT, Id, Match, Player, PlanSwap, Slot } from '../domain/types';
import { useWakeLock, vibrate } from '../hooks/useWakeLock';
import { useNow, useStore } from '../store';
import { Sheet } from '../ui/components';
import { BallIcon, Icon } from '../ui/Icon';
import { FieldView } from '../ui/field';
import { PlanEditor } from '../ui/PlanEditor';
import { go } from '../ui/router';

const TOAST_MS = 7000;

export function Live({ match }: { match: Match }) {
  const store = useStore();
  const { playersById: P, appendEvents, undo, patchEvent, saveMatch, patchMatch, settings, saveSettings } = store;
  const now = useNow(250);
  const st = computeState(match, now);
  const H = match.format.halfMinutes;
  const isLastHalf = st.half >= match.format.halves - 1;
  useWakeLock(st.phase !== 'ended');

  const [sel, setSel] = useState<Id | null>(null);
  const [toast, setToast] = useState<{
    label: string;
    key: number;
    info?: boolean;
    /** bei Rückgängig wieder als Vorbereitung herstellen */
    restore?: PlanSwap[];
  } | null>(null);
  const [scorerFor, setScorerFor] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<ResolvedEntry | null>(null);
  const vibrated = useRef(new Set<string>());

  const name = (id: Id | null | undefined) => (id ? (P[id]?.name ?? '?') : '–');

  // Toast mit Rückgängig blendet sich nach ein paar Sekunden aus
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  // Torschützen-Auswahl schließt sich von selbst
  useEffect(() => {
    if (!scorerFor) return;
    const t = setTimeout(() => setScorerFor(null), 15000);
    return () => clearTimeout(t);
  }, [scorerFor]);

  const act = (bodies: EventBody[], label: string | null, restore?: PlanSwap[]) => {
    if (!bodies.length) return [];
    const evs = appendEvents(match.id, bodies);
    setSel(null);
    setSuggestion(null);
    if (label) setToast({ label, key: Date.now(), restore });
    vibrate(25);
    return evs;
  };
  const doUndo = () => {
    const removed = undo(match.id);
    if (toast?.restore) patchMatch(match.id, { pending: toast.restore });
    if (removed.some((e) => e.id === scorerFor)) setScorerFor(null);
    setToast(null);
    setSel(null);
    vibrate([20, 40, 20]);
  };

  // ---------- Geplanter Wechsel ----------
  // Nach Ablauf der Halbzeit keine alten Wechsel mehr anzeigen
  const due = st.halfMs >= match.format.halfMinutes * 60000 ? null : dueEntry(match.plan, st);
  const resolved = due ? resolveEntry(due, st) : null;
  const dueKey = due ? `${due.id}:${st.plan[due.id]?.snoozeMin ?? 0}` : null;
  useEffect(() => {
    if (!dueKey || vibrated.current.has(dueKey)) return;
    vibrated.current.add(dueKey);
    vibrate([300, 150, 300, 150, 300]);
  }, [dueKey]);
  const next = !due ? nextEntry(match.plan, st) : null;

  // ---------- Vorbereitete Wechsel ----------
  const prepare = settings.subMode !== 'instant';
  const pending = validPending(match.pending, st);
  const pendingIn = new Map(pending.map((s) => [s.inId, s.outId]));
  const pendingOut = new Map(pending.filter((s) => s.outId).map((s) => [s.outId!, s.inId]));
  const setPending = (p: PlanSwap[]) => patchMatch(match.id, { pending: p });
  /** Bank ↔ Feld: vormerken oder (Einstellung) sofort ausführen */
  const sub = (swap: PlanSwap, slot: string) => {
    if (!prepare)
      return act(
        [{ type: 'sub', slot, inId: swap.inId, outId: swap.outId }],
        `${name(swap.inId)} ⇄ ${swap.outId ? name(swap.outId) : 'frei'}`,
      );
    setPending(addPending(pending, swap));
    setSel(null);
    vibrate(15);
  };
  const runPending = () => {
    const evs = pendingToEvents(pending, st);
    if (!evs.length) return setPending([]);
    act(evs, evs.length === 1 ? 'Wechsel umgesetzt' : `${evs.length} Wechsel umgesetzt`, pending);
    patchMatch(match.id, { pending: [] });
  };

  // ---------- Tippen: Bank ↔ Feld ----------
  const tapPlayer = (id: Id) => {
    if (!sel) return setSel(id);
    if (sel === id) return setSel(null);
    const a = st.players[sel];
    const b = st.players[id];
    const onPitch = (p: PlayerStats) => p.status === 'field' || p.status === 'gk';
    if (a.status === 'bench' && onPitch(b)) sub({ inId: a.id, outId: b.id }, b.slot!);
    else if (onPitch(a) && b.status === 'bench') sub({ inId: b.id, outId: a.id }, a.slot!);
    else if (onPitch(a) && onPitch(b))
      act([{ type: 'swap', a: a.id, b: b.id }], `Positionstausch ${name(a.id)} ⇄ ${name(b.id)}`);
    else setSel(id);
  };
  const tapEmpty = (slot: Slot) => {
    if (!sel) return;
    const p = st.players[sel];
    if (p.status === 'out') return;
    if (p.status === 'bench') return sub({ inId: sel, outId: null, slot: slot.id }, slot.id);
    act([{ type: 'sub', slot: slot.id, inId: sel, outId: null }], `${name(sel)} → ${slot.label}`);
  };

  const selP = sel ? st.players[sel] : null;

  // ---------- Uhr ----------
  const clockBtn = () => {
    if (st.phase === 'running') return act([{ type: 'clock_stop' }], 'Uhr angehalten');
    if (st.phase !== 'ended') act([{ type: 'clock_start' }], null);
  };
  const endHalf = () =>
    act([{ type: 'half_end' }], isLastHalf ? 'Abpfiff' : `${st.half + 1}. Halbzeit beendet`);
  const overtime = st.halfMs >= H * 60000;

  const goal = (side: 'us' | 'them') => {
    const s = side === 'us' ? st.score.us + 1 : st.score.us;
    const t = side === 'them' ? st.score.them + 1 : st.score.them;
    const evs = act([{ type: 'goal', side }], `Tor ${side === 'us' ? settings.teamName : 'Gegner'} – ${s}:${t}`);
    if (side === 'us' && evs[0]) setScorerFor(evs[0].id);
  };

  const showSuggestion = () => {
    const swaps = suggestSwaps(st, { count: 1, minSpellMs: 3 * 60000 });
    if (!swaps.length) setToast({ label: 'Gerade ist kein Wechsel nötig 👍', key: Date.now(), info: true });
    else setSuggestion({ swaps });
  };

  // ---------- Layout ----------
  const players = Object.values(st.players);
  const bench = players.filter((p) => p.status === 'bench').sort((a, b) => a.deltaMs - b.deltaMs);
  const out = players.filter((p) => p.status === 'out');
  const clockLabel =
    st.phase === 'pre'
      ? 'Anpfiff'
      : st.phase === 'running'
        ? 'Pause'
        : st.phase === 'halftime'
          ? `${st.half + 1}. HZ`
          : st.phase === 'ended'
            ? 'Ende'
            : 'Weiter';
  const pill =
    st.phase === 'running'
      ? { cls: 'live', text: 'Live' }
      : st.phase === 'paused'
        ? { cls: 'paused', text: 'Pause' }
        : st.phase === 'halftime'
          ? { cls: 'paused', text: 'Halbzeit' }
          : st.phase === 'ended'
            ? { cls: 'idle', text: 'Abpfiff' }
            : { cls: 'idle', text: 'Vor dem Spiel' };
  const progress = Math.min(1, st.halfMs / (H * 60000));
  const marks = sortEntries(match.plan?.entries ?? []).filter((e) => e.half === st.half && e.atMin > 0);

  return (
    <div className={`screen live ${pending.length ? 'has-pending' : ''}`}>
      <header className="scoreboard">
        <div className="sb-card">
          <div className="sb-top">
            <span className={`pill ${pill.cls}`}>
              <span className="live-dot" />
              {pill.text}
            </span>
            <span className="pill">
              {st.phase === 'ended' ? 'Endstand' : `${st.half + 1}. HZ · ${H}′`}
            </span>
          </div>
          <div className="sb-main">
            <div className={`sb-clock ${st.phase !== 'running' ? 'stopped' : ''} ${overtime ? 'over' : ''}`}>
              <span className="sb-time">{formatClock(st.halfMs)}</span>
            </div>
            <button
              className={`btn sb-btn ${st.phase === 'running' ? 'btn-pause' : 'btn-primary'}`}
              onClick={clockBtn}
              disabled={st.phase === 'ended'}
              aria-label={clockLabel}
            >
              <Icon name={st.phase === 'running' ? 'pause' : st.phase === 'ended' ? 'flag' : 'play'} size={30} stroke={3} fill={st.phase !== 'running' && st.phase !== 'ended'} />
              {clockLabel}
            </button>
          </div>
          <div className="sb-score">
            <span className="sb-team">{settings.teamName}</span>
            <span className="sb-goals">
              {st.score.us}:{st.score.them}
            </span>
            <span className="sb-team">{match.opponent || 'Gegner'}</span>
          </div>
          <div className={`progress ${overtime ? 'over' : ''}`}>
            <span className="fill" style={{ width: `${progress * 100}%` }} />
            {marks.map((e) => (
              <span
                key={e.id}
                className={`mark ${st.plan[e.id]?.done || st.plan[e.id]?.skipped ? 'done' : ''}`}
                style={{ left: `${(e.atMin / H) * 100}%` }}
              />
            ))}
          </div>
        </div>
      </header>

      <main className="content stack live-main">
        {/* Banner: Zeit abgelaufen */}
        {overtime && st.phase === 'running' && (
          <div className="banner banner-warn">
            <b className="row">
              <Icon name="clock" /> {H}:00 erreicht
            </b>
            <button className="btn btn-primary btn-lg" onClick={endHalf}>
              <Icon name="flag" /> {isLastHalf ? 'Abpfiff' : 'Halbzeit'}
            </button>
          </div>
        )}

        {/* Banner: geplanter Wechsel */}
        {due && resolved && (
          <div className="banner banner-plan">
            <div className="banner-title">
              <Icon name="swap" size={26} /> Jetzt wechseln
            </div>
            <SwapLines r={resolved} name={name} st={st} />
            {resolved.swaps.length === 0 && !resolved.gk && <p>Dieser Wechsel ist nicht mehr nötig.</p>}
            <button
              className="btn btn-primary btn-xl"
              onClick={() =>
                act(
                  [...toEvents(resolved, st), { type: 'plan_done', entryId: due.id }],
                  resolved.swaps.length || resolved.gk ? 'Wechsel ausgeführt' : 'Erledigt',
                )
              }
            >
              <Icon name="check" stroke={3} /> Wechsel ausführen
            </button>
            <div className="row">
              <button
                className="btn grow"
                onClick={() => act([{ type: 'plan_snooze', entryId: due.id, minutes: 2 }], 'Wechsel um 2 Min verschoben')}
              >
                <Icon name="clock" /> +2 Min
              </button>
              <button
                className="btn grow"
                onClick={() => act([{ type: 'plan_skip', entryId: due.id }], 'Wechsel übersprungen')}
              >
                <Icon name="skip" /> Überspringen
              </button>
            </div>
          </div>
        )}

        {/* Banner: Vorschlag auf Wunsch */}
        {!due && suggestion && (
          <div className="banner banner-plan">
            <div className="banner-title">
              <Icon name="bulb" size={26} /> Vorschlag
            </div>
            <SwapLines r={suggestion} name={name} st={st} />
            <button
              className="btn btn-primary btn-xl"
              onClick={() => act(toEvents(resolveEntry({ id: 'x', half: 0, atMin: 0, ...suggestion }, st), st), 'Wechsel ausgeführt')}
            >
              <Icon name="check" stroke={3} /> Wechsel ausführen
            </button>
            <button className="btn" onClick={() => setSuggestion(null)}>
              Schließen
            </button>
          </div>
        )}

        {st.phase === 'halftime' && (
          <HalftimePanel
            match={match}
            st={st}
            P={P}
            onReplan={() => {
              saveMatch({ ...match, plan: replan(match, st, P) });
              setToast({ label: 'Plan mit echten Spielzeiten neu berechnet', key: Date.now(), info: true });
            }}
            onEditPlan={() => setPlanOpen(true)}
            onStart={clockBtn}
          />
        )}

        {st.phase === 'ended' && (
          <div className="banner">
            <div className="banner-title">
              <Icon name="flag" size={26} /> Abpfiff! {st.score.us}:{st.score.them}
            </div>
            <button className="btn btn-primary btn-xl" onClick={() => go(`ergebnis/${match.id}`)}>
              Zur Auswertung
            </button>
          </div>
        )}

        {st.phase === 'pre' && <p className="hint center">Aufstellung prüfen – dann oben auf Anpfiff.</p>}
        {next && !sel && (
          <p className="hint center">
            Nächster geplanter Wechsel in {Math.ceil(next.inMs / 60000)} Min
          </p>
        )}

        <FieldView
          formation={match.formation}
          renderSlot={(slot) => {
            const pid = st.lineup[slot.id];
            if (!pid)
              return (
                <button className={`tile empty ${sel ? 'target' : ''}`} onClick={() => tapEmpty(slot)}>
                  <span className="tile-name">
                    {pending.find((s) => s.slot === slot.id && !s.outId)
                      ? `▲ ${name(pending.find((s) => s.slot === slot.id && !s.outId)!.inId)}`
                      : 'frei'}
                  </span>
                  <span className="tile-sub">{slot.label}</span>
                </button>
              );
            return (
              <PlayerTile
                p={st.players[pid]}
                player={P[pid]}
                sel={sel}
                onTap={tapPlayer}
                pending={pendingOut.has(pid) ? { dir: 'out', partner: name(pendingOut.get(pid)) } : undefined}
              />
            );
          }}
        />

        <h3 className="section-title">
          Bank <small>{bench.length} · wenigste Spielzeit zuerst</small>
        </h3>
        <div className="bench">
          {bench.map((p) => (
            <PlayerTile
              key={p.id}
              p={p}
              player={P[p.id]}
              sel={sel}
              onTap={tapPlayer}
              pending={pendingIn.has(p.id) ? { dir: 'in', partner: name(pendingIn.get(p.id)) || 'frei' } : undefined}
            />
          ))}
          {bench.length === 0 && <p className="muted">Niemand auf der Bank.</p>}
        </div>

        {out.length > 0 && (
          <>
            <h3 className="section-title">Nicht verfügbar</h3>
            <div className="bench">
              {out.map((p) => (
                <PlayerTile key={p.id} p={p} player={P[p.id]} sel={sel} onTap={(id) => setSel(sel === id ? null : id)} />
              ))}
            </div>
          </>
        )}
        <p className="legend">
          <span className="dot green" /> fair (±2′) <span className="dot yellow" /> ±4′ <span className="dot red" /> mehr
        </p>
      </main>

      {/* Rückgängig + vorbereitete Wechsel, über der unteren Leiste gestapelt */}
      <div className="dock-stack">
        {toast && (
          <div className="toast" key={toast.key}>
            <span className="grow">{toast.label}</span>
            {!toast.info && (
              <button className="btn btn-undo" onClick={doUndo}>
                <Icon name="undo" /> Rückgängig
              </button>
            )}
          </div>
        )}
        {pending.length > 0 && st.phase !== 'ended' && (
          <div className="pending">
            <div className="pending-list">
              {pending.map((s) => (
                <button
                  key={s.inId}
                  className="pending-chip"
                  onClick={() => setPending(removePending(pending, s.inId))}
                  aria-label={`Vorbereitung ${name(s.inId)} entfernen`}
                >
                  <span className="in">▲ {name(s.inId)}</span>
                  <span className="out">▼ {s.outId ? name(s.outId) : 'frei'}</span>
                  <Icon name="close" size={16} />
                </button>
              ))}
            </div>
            <button className="btn btn-primary btn-xl" onClick={runPending}>
              <Icon name="swap" stroke={2.6} />
              {pending.length === 1 ? 'Wechsel umsetzen' : `${pending.length} Wechsel umsetzen`}
            </button>
          </div>
        )}
      </div>

      {/* Untere Leiste: Aktionen für Auswahl oder Standardaktionen */}
      <footer className="bottombar">
        {selP ? (
          <div className="stack grow">
            <div className="sel-hint">
              <b>{name(selP.id)}</b> –{' '}
              {selP.status === 'bench'
                ? prepare
                  ? 'Spieler auf dem Feld antippen – Wechsel wird vorbereitet'
                  : 'jetzt Spieler auf dem Feld antippen'
                : selP.status === 'out'
                  ? 'nicht verfügbar'
                  : 'Bankspieler antippen (oder Feldspieler = Positionstausch)'}
            </div>
            <div className="row">
              {selP.status === 'out' ? (
                <button
                  className="btn btn-primary grow"
                  onClick={() => act([{ type: 'available', playerId: selP.id }], `${name(selP.id)} wieder da`)}
                >
                  <Icon name="check" /> Wieder verfügbar
                </button>
              ) : (
                <>
                  {selP.status !== 'gk' && (
                    <button
                      className="btn grow"
                      onClick={() => act(goalieChangeEvents(st, selP.id), `${name(selP.id)} ist jetzt TW`)}
                    >
                      <Icon name="glove" /> Ins Tor
                    </button>
                  )}
                  <button
                    className="btn grow"
                    onClick={() => act([{ type: 'unavailable', playerId: selP.id }], `${name(selP.id)} nicht verfügbar`)}
                  >
                    <Icon name="medic" /> Fällt aus
                  </button>
                </>
              )}
              <button className="btn btn-square" onClick={() => setSel(null)} aria-label="Auswahl aufheben">
                <Icon name="close" />
              </button>
            </div>
          </div>
        ) : (
          <>
            <button className="btn btn-goal grow" onClick={() => goal('us')} disabled={st.phase === 'ended'}>
              <BallIcon /> Tor {settings.teamName}
            </button>
            <button className="btn btn-goal-them grow" onClick={() => goal('them')} disabled={st.phase === 'ended'}>
              Tor Gegner
            </button>
            <button className="btn btn-square" onClick={showSuggestion} aria-label="Wechselvorschlag">
              <Icon name="bulb" />
            </button>
            <button className="btn btn-square" onClick={() => setMenu(true)} aria-label="Menü">
              <Icon name="menu" />
            </button>
          </>
        )}
      </footer>

      {/* Torschütze */}
      <Sheet open={!!scorerFor} onClose={() => setScorerFor(null)} title="Wer hat getroffen?">
        <div className="bench">
          {players
            .filter((p) => p.status !== 'out')
            .sort((a, b) => Number(b.status !== 'bench') - Number(a.status !== 'bench'))
            .map((p) => (
              <button
                key={p.id}
                className={`tile ${p.status === 'bench' ? 'off' : ''}`}
                onClick={() => {
                  patchEvent(match.id, scorerFor!, { scorerId: p.id });
                  setScorerFor(null);
                  setToast({ label: `Torschütze: ${name(p.id)}`, key: Date.now() });
                }}
              >
                <span className="tile-name">{name(p.id)}</span>
              </button>
            ))}
        </div>
        <button className="btn btn-xl" onClick={() => setScorerFor(null)}>
          Überspringen
        </button>
      </Sheet>

      {/* Menü */}
      <Sheet open={menu} onClose={() => setMenu(false)} title={matchTitle(match, settings.teamName)}>
        <div className="stack">
          {st.phase !== 'ended' && st.phase !== 'pre' && st.phase !== 'halftime' && (
            <button
              className="btn btn-xl"
              onClick={() => {
                setMenu(false);
                endHalf();
              }}
            >
              <Icon name="flag" /> {isLastHalf ? 'Abpfiff' : 'Halbzeit'}
            </button>
          )}
          {st.phase !== 'ended' && st.phase !== 'pre' && !isLastHalf && (
            <button
              className="btn"
              onClick={() => {
                setMenu(false);
                const n = match.format.halves - st.half;
                act(Array.from({ length: n }, () => ({ type: 'half_end' as const })), 'Spiel beendet');
              }}
            >
              <Icon name="flag" /> Spiel jetzt beenden
            </button>
          )}
          {match.plan ? (
            <button
              className="btn"
              onClick={() => {
                setMenu(false);
                setPlanOpen(true);
              }}
            >
              <Icon name="list" /> Wechselplan ansehen / anpassen
            </button>
          ) : (
            st.phase !== 'ended' && (
              <button
                className="btn"
                onClick={() => {
                  const base = {
                    ...match,
                    plan: { config: { ...DEFAULT_PLAN_CONFIG, goalies: [] }, entries: [] },
                  };
                  saveMatch({ ...base, plan: replan(base, st, P) });
                  setMenu(false);
                  setPlanOpen(true);
                }}
              >
                <Icon name="list" /> Wechselplan ab jetzt (alle 8 Min)
              </button>
            )
          )}
          {st.phase === 'pre' && (
            <button className="btn" onClick={() => saveMatch({ ...match, status: 'setup' })}>
              <Icon name="edit" /> Vorbereitung bearbeiten
            </button>
          )}
          <button className="btn" onClick={() => saveSettings({ subMode: prepare ? 'instant' : 'prepare' })}>
            <Icon name="swap" /> {prepare ? 'Wechsel sofort ausführen' : 'Wechsel erst vorbereiten'}
          </button>
          <button className="btn" onClick={() => saveSettings({ theme: settings.theme === 'sun' ? 'dark' : 'sun' })}>
            <Icon name={settings.theme === 'sun' ? 'moon' : 'sun'} />
            {settings.theme === 'sun' ? 'Dunkles Design' : 'Sonnenmodus (mehr Kontrast)'}
          </button>
          <button className="btn" onClick={() => go('')}>
            <Icon name="home" /> Startseite (Spiel läuft weiter)
          </button>
        </div>
      </Sheet>

      {/* Plan */}
      <Sheet open={planOpen && !!match.plan} onClose={() => setPlanOpen(false)} title="Wechselplan">
        {match.plan && (
          <div className="stack">
            <button className="btn" onClick={() => saveMatch({ ...match, plan: replan(match, st, P) })}>
              <Icon name="refresh" /> Ab jetzt neu berechnen
            </button>
            <PlanEditor
              match={match}
              plan={match.plan}
              players={P}
              onChange={(plan) => saveMatch({ ...match, plan })}
              hide={(e) => !!(st.plan[e.id]?.done || st.plan[e.id]?.skipped || e.half < st.half)}
              lineup={st.lineup}
              minutesSoFar={Object.fromEntries(Object.values(st.players).map((p) => [p.id, p.totalMs / 60000]))}
              startMin={st.half * H + st.halfMs / 60000}
            />
            <button className="btn btn-primary btn-xl" onClick={() => setPlanOpen(false)}>
              Fertig
            </button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function SwapLines({ r, name, st }: { r: ResolvedEntry; name: (id: Id | null) => string; st: MatchState }) {
  return (
    <ul className="swaplines">
      {r.gk && (
        <li className="gkline">
          <Icon name="glove" />
          <span>
            <b>{name(r.gk)}</b> ins Tor{st.lineup[GK_SLOT] ? <> · {name(st.lineup[GK_SLOT])} raus</> : null}
          </span>
        </li>
      )}
      {r.swaps.map((s) => (
        <li key={s.inId}>
          <span className="in">
            <Icon name="upload" size={20} stroke={2.8} />
            <span className="grow">{name(s.inId)}</span>
          </span>
          <span className="arrow">
            <Icon name="swap" size={20} />
          </span>
          <span className="out">
            <span className="grow" style={{ textAlign: 'right' }}>{s.outId ? name(s.outId) : 'frei'}</span>
            <Icon name="download" size={20} stroke={2.8} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlayerTile({
  p,
  player,
  sel,
  onTap,
  pending,
}: {
  p: PlayerStats;
  player?: Player;
  sel: Id | null;
  onTap: (id: Id) => void;
  /** Teil eines vorbereiteten Wechsels */
  pending?: { dir: 'in' | 'out'; partner: string };
}) {
  const l = light(p.deltaMs);
  const d = Math.round(p.deltaMs / 60000);
  const cls = [
    'tile',
    'ptile',
    p.status === 'gk' ? 'gk' : `light-${l}`,
    p.status === 'out' ? 'off' : '',
    sel === p.id ? 'selected' : '',
    sel && sel !== p.id ? 'dim-target' : '',
    pending ? `pending-${pending.dir}` : '',
  ].join(' ');
  return (
    <button className={cls} onClick={() => onTap(p.id)}>
      <span className="tile-name">
        {player?.number != null && <span className="tile-num">{player.number}</span>}
        {player?.name ?? '?'}
      </span>
      {pending && (
        <span className="tile-pending">
          {pending.dir === 'in' ? `▲ für ${pending.partner}` : `▼ ${pending.partner} kommt`}
        </span>
      )}
      <span className="tile-stats">
        <span className="tile-min">{minutes(p.totalMs)}′</span>
        {p.status === 'gk' ? (
          <span className="tile-delta">
            <Icon name="glove" size={15} /> TW
          </span>
        ) : p.status === 'out' ? (
          <span className="tile-delta">
            <Icon name="medic" size={15} />
          </span>
        ) : (
          <span className="tile-delta">{d === 0 ? '±0' : d > 0 ? `+${d}` : `−${-d}`}</span>
        )}
      </span>
    </button>
  );
}

function HalftimePanel({
  match,
  st,
  P,
  onReplan,
  onEditPlan,
  onStart,
}: {
  match: Match;
  st: MatchState;
  P: Record<Id, Player>;
  onReplan: () => void;
  onEditPlan: () => void;
  onStart: () => void;
}) {
  const rows = Object.values(st.players).sort((a, b) => a.totalMs - b.totalMs);
  const max = Math.max(1, ...rows.map((r) => r.totalMs));
  return (
    <div className="card stack halftime">
      <h2>Halbzeit · Spielzeiten</h2>
      <ul className="bars">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="bar-name">{P[r.id]?.name}</span>
            <span className={`bar light-${light(r.deltaMs)}`}>
              <span style={{ width: `${(r.totalMs / max) * 100}%` }} />
            </span>
            <span className="bar-val">{minutes(r.totalMs)}′</span>
          </li>
        ))}
      </ul>
      <p className="hint">
        Wechsel für die {st.half + 1}. HZ einfach unten antippen (Bank → Feld). Zählt keine Spielzeit.
      </p>
      {match.plan && (
        <div className="row">
          <button className="btn grow" onClick={onReplan}>
            <Icon name="refresh" /> Neu berechnen
          </button>
          <button className="btn grow" onClick={onEditPlan}>
            <Icon name="edit" /> Anpassen
          </button>
        </div>
      )}
      <button className="btn btn-primary btn-xl" onClick={onStart}>
        <Icon name="play" fill /> {st.half + 1}. Halbzeit anpfeifen
      </button>
    </div>
  );
}

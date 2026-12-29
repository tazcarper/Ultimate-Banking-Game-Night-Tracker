import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOARD, FREE_PARKING_SPACE, GO_SALARY, JAIL_FEE, JAIL_SPACE, LOCATION_FEE } from '../data/game';
import { can, type Action, type GameState } from '../engine/engine';
import { Auction } from './Auction';
import { Board } from './Board';
import { EventSheet } from './EventSheet';
import { FxLayer } from './Fx';
import { DebtSheet, GameOver, HistorySheet, MenuSheet, PlayerSheet } from './Panels';
import { usePicking } from './Picking';
import type { Pick } from './pickRules';
import { Players } from './Players';
import { ActorPicker, LeaveJailFirst, PropertySheet } from './PropertySheet';
import { Sheet, money, tokenIcon } from './common';
import { play } from './sound';
import { navigate } from './router';
import { ShareSheet } from './Share';
import { SyncDot } from './SyncDot';
import type { SyncStatus } from './store';
import { TokenSprite } from './TokenSprite';

type Ui =
  | null
  | { kind: 'property'; deed: number }
  | { kind: 'event'; at?: number }
  | { kind: 'location'; at?: number }
  | { kind: 'corner'; space: Corner }
  | { kind: 'player'; id: number }
  | { kind: 'auction'; deed: number }
  | { kind: 'history' }
  | { kind: 'menu' }
  | { kind: 'share' };

type Corner = 'go' | 'jail' | 'goToJail' | 'freeParking';

interface Toast {
  id: number;
  text: string;
  error?: boolean;
}

export function Game({
  state,
  actionCount,
  dispatch: rawDispatch,
  undo,
  reset,
  gameId,
  gameName,
  onRename,
  sync,
  notice,
  clearNotice,
}: {
  state: GameState;
  actionCount: number;
  dispatch: (a: Action) => string | null;
  undo: () => void;
  reset: () => void;
  gameId: string;
  gameName: string;
  onRename: (name: string) => void;
  sync: SyncStatus;
  notice: string | null;
  clearNotice: () => void;
}) {
  const [ui, setUi] = useState<Ui>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const turn = state.players[state.turn];
  useEffect(() => {
    if (!notice) return;
    setToast({ id: Date.now(), text: notice });
    clearNotice();
  }, [notice, clearNotice]);

  const dispatch = useCallback(
    (a: Action) => {
      const err = rawDispatch(a);
      if (err) {
        play('error');
        setToast({ id: Date.now(), text: err, error: true });
        return false;
      }
      return true;
    },
    [rawDispatch],
  );

  const lastLog = state.log[state.log.length - 1];

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep the screen awake during play.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const req = async () => {
      try {
        lock = await navigator.wakeLock?.request('screen');
      } catch {
        /* not supported or denied */
      }
    };
    void req();
    const onVis = () => document.visibilityState === 'visible' && void req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, []);

  const flash = useMemo(() => new Set(state.fx.flatMap((f) => (f.kind === 'level' ? [f.deed] : []))), [state.fx]);

  const picking = usePicking({ state, pick, setPick, dispatch, onAuction: (deed) => setUi({ kind: 'auction', deed }) });

  const onSpace = (i: number) => {
    if (pick) return picking.tap(i);
    play('tap');
    const space = BOARD[i];
    switch (space.kind) {
      case 'property':
        return setUi({ kind: 'property', deed: space.deed });
      case 'event':
        return setUi({ kind: 'event', at: i });
      case 'location':
        return setUi({ kind: 'location', at: i });
      default:
        return setUi({ kind: 'corner', space: space.kind });
    }
  };

  const close = useCallback(() => setUi(null), []);
  const doUndo = () => {
    setPick(null);
    undo();
    play('down');
    setToast({ id: Date.now(), text: 'Undone.' });
  };
  const newGame = () => {
    reset();
    setUi(null);
  };

  // Space ends the turn, but only on the bare board: not with a sheet open or a move half done.
  const spaceEndsTurn = !ui && !pick && !state.debt && !state.over;
  const spaceHeld = useRef(false);
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      // Still held from ending the turn: don't end the next one, or press a focused button.
      if (e.repeat && spaceHeld.current) return e.preventDefault();
      if (!spaceEndsTurn || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      spaceHeld.current = true;
      dispatch({ type: 'endTurn' });
    };
    // Browsers press a focused button when Space is released, so the last button tapped would fire too.
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceHeld.current) return;
      e.preventDefault();
      spaceHeld.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [spaceEndsTurn, dispatch]);

  // The same board stays on the page when the game ends, to celebrate behind the scoreboard.
  const over = !!state.over;

  return (
    <div className={`game ${over ? 'over' : ''}`}>
      {!over && (
        <header className="topbar">
          <a
            className="brand"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            title="All games"
          >
            <span className="logo-badge small">M</span>
            <span className="brand-name">{gameName}</span>
            <SyncDot sync={sync} />
          </a>
          {state.onTheRun > 0 && <span className="pill warn">On the Run: {state.onTheRun} level-1 rent{state.onTheRun > 1 ? 's' : ''} left</span>}
          <div className="topbar-actions">
            <button className="icon-btn share-btn" onClick={() => setUi({ kind: 'share' })} aria-label="Share this game" title="Share">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
              </svg>
            </button>
            <button className="icon-btn" onClick={doUndo} disabled={actionCount === 0} aria-label="Undo last action" title="Undo">
              ↶
            </button>
            <button className="icon-btn" onClick={() => setUi({ kind: 'history' })} aria-label="History" title="History">
              ☰
            </button>
            <button className="icon-btn" onClick={() => setUi({ kind: 'menu' })} aria-label="Menu" title="Menu">
              ⚙
            </button>
          </div>
        </header>
      )}

      <div className="layout" inert={over}>
        {!over && <Players state={state} onPlayer={(id) => setUi({ kind: 'player', id })} />}

        <main className="table">
          <Board state={state} stamp={actionCount} onSpace={onSpace} picking={over ? undefined : picking.board} flash={flash}>
            {over
              ? null
              : (picking.panel ?? (
                  <div className="center-card" style={{ ['--pc' as string]: turn.color }}>
                    <div className="center-turn">
                      <span className="center-token"><TokenSprite token={turn.token} /></span>
                      <span>
                        <small>Now playing</small>
                        <b>{turn.name}</b>
                      </span>
                    </div>
                    {actionCount > 0 ? (
                      <div className="center-last" key={actionCount}>
                        <p>{lastLog.text}</p>
                        {lastLog.boardHint && (
                          <div className="center-board-hint">
                            <small>On the board</small>
                            {lastLog.boardHint}
                          </div>
                        )}
                        <button className="btn ghost small" onClick={doUndo}>
                          ↶ Undo
                        </button>
                      </div>
                    ) : (
                      <p className="center-hint">Tap the space you landed on</p>
                    )}
                  </div>
                ))}
          </Board>

          {!over && (
            <nav className="dock" inert={!!pick}>
              <button className="dock-btn" onClick={() => dispatch({ type: 'go', player: turn.id })}>
                <b>+{GO_SALARY}</b>
                <span>Passed GO</span>
              </button>
              <button className="dock-btn accent" onClick={() => setUi({ kind: 'event' })}>
                <b>★</b>
                <span>Event card</span>
              </button>
              <button className="dock-btn" onClick={() => setUi({ kind: 'location' })}>
                <b>⌖</b>
                <span>Location</span>
              </button>
              {turn.inJail ? (
                <button className="dock-btn" onClick={() => setUi({ kind: 'corner', space: 'jail' })}>
                  <b>▦</b>
                  <span>Leave Jail</span>
                </button>
              ) : (
                <button className="dock-btn" onClick={() => setUi({ kind: 'corner', space: 'goToJail' })}>
                  <b>▦</b>
                  <span>Go to Jail</span>
                </button>
              )}
              <button className="dock-btn primary" onClick={() => dispatch({ type: 'endTurn' })} title="End turn (Space)" aria-keyshortcuts="Space">
                <b>▶</b>
                <span>End turn</span>
              </button>
            </nav>
          )}
        </main>
      </div>

      {over && <GameOver state={state} gameName={gameName} onUndo={doUndo} />}
      {!over && (
        <>
          {toast && (
            <div className={`toast ${toast.error ? 'error' : ''}`} key={toast.id} role="status">
              {toast.text}
            </div>
          )}

          {ui?.kind === 'property' && (
            <PropertySheet
              key={ui.deed}
              state={state}
              deedId={ui.deed}
              defaultActor={state.turn}
              dispatch={dispatch}
              onAuction={(deed) => setUi({ kind: 'auction', deed })}
              onClose={close}
            />
          )}
          {ui?.kind === 'event' && (
            <EventSheet
              state={state}
              at={ui.at}
              defaultActor={state.turn}
              dispatch={dispatch}
              onPick={(card) => {
                setUi(null);
                setPick({ actor: state.turn, card, at: ui.at });
              }}
              onClose={close}
            />
          )}
          {ui?.kind === 'location' && (
            <LocationSheet
              state={state}
              at={ui.at}
              dispatch={dispatch}
              onPaid={(actor) => {
                setUi(null);
                setPick({ actor });
              }}
              onClose={close}
            />
          )}
          {ui?.kind === 'corner' && <CornerSheet state={state} space={ui.space} dispatch={dispatch} onClose={close} />}
          {ui?.kind === 'player' && (
            <PlayerSheet state={state} playerId={ui.id} dispatch={dispatch} onClose={close} onDeed={(deed) => setUi({ kind: 'property', deed })} />
          )}
          {ui?.kind === 'auction' && <Auction state={state} deedId={ui.deed} dispatch={dispatch} onClose={close} />}
          {ui?.kind === 'history' && <HistorySheet state={state} onUndo={doUndo} onClose={close} />}
          {ui?.kind === 'share' && <ShareSheet id={gameId} name={gameName} onClose={close} />}
          {ui?.kind === 'menu' && <MenuSheet onNewGame={newGame} onClose={close} sync={sync} name={gameName} onRename={onRename} />}
          {state.debt && <DebtSheet state={state} dispatch={dispatch} onUndo={doUndo} />}

          <FxLayer fx={state.fx} stamp={actionCount} />
        </>
      )}
    </div>
  );
}

function LocationSheet({
  state,
  at,
  dispatch,
  onPaid,
  onClose,
}: {
  state: GameState;
  at?: number;
  dispatch: (a: Action) => boolean;
  onPaid: (actor: number) => void;
  onClose: () => void;
}) {
  const [actor, setActor] = useState(state.turn);
  const a: Action = { type: 'locationFee', player: actor, at };
  return (
    <Sheet title="⌖ Location" onClose={onClose}>
      <p>Pay {money(LOCATION_FEE)} to move to any property. Buy it if it's unowned, or raise the rent if it's yours. No GO salary on the way.</p>
      <ActorPicker state={state} value={actor} onChange={setActor} />
      <div className="actions">
        {state.players[actor].inJail ? (
          <LeaveJailFirst state={state} player={actor} dispatch={dispatch} />
        ) : (
          <>
            <button className="btn primary big" disabled={!can(state, a)} onClick={() => dispatch(a) && onPaid(actor)}>
              Pay {money(LOCATION_FEE)} and pick the property
            </button>
            <button
              className="btn secondary"
              onClick={() => (at === undefined ? onClose() : dispatch({ type: 'moveTo', player: actor, space: at }) && onClose())}
            >
              Stay put, do nothing
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

function CornerSheet({
  state,
  space,
  dispatch,
  onClose,
}: {
  state: GameState;
  space: Corner;
  dispatch: (a: Action) => boolean;
  onClose: () => void;
}) {
  const [actor, setActor] = useState(state.turn);
  const p = state.players[actor];
  const run = (a: Action) => dispatch(a) && onClose();
  const title = { go: '➜ GO', jail: '▦ Jail / Just Visiting', goToJail: '⛓ Go to Jail', freeParking: 'P Free Parking' }[space];
  const jailed = state.players.filter((x) => x.inJail && !x.bankrupt);
  return (
    <Sheet title={title} onClose={onClose}>
      {space === 'jail' && jailed.length > 0 && (
        <p className="muted">In Jail: {jailed.map((x) => `${tokenIcon(x.token)} ${x.name}`).join(', ')}</p>
      )}
      <ActorPicker state={state} value={actor} onChange={setActor} label="Who landed here?" />
      <div className="actions">
        {space === 'go' &&
          (p.inJail ? (
            <LeaveJailFirst state={state} player={actor} dispatch={dispatch} />
          ) : (
            <button className="btn primary big" onClick={() => run({ type: 'go', player: actor, landed: true })}>
              Landed on GO: collect {money(GO_SALARY)}
            </button>
          ))}
        {space === 'freeParking' &&
          (p.inJail ? (
            <LeaveJailFirst state={state} player={actor} dispatch={dispatch} />
          ) : (
            <button className="btn primary big" onClick={() => run({ type: 'moveTo', player: actor, space: FREE_PARKING_SPACE })}>
              {p.name} is on Free Parking
              <small>Relax, nothing happens</small>
            </button>
          ))}
        {space === 'goToJail' &&
          (p.inJail ? (
            <p className="note">{p.name} is already in Jail.</p>
          ) : (
            <button className="btn primary big danger" onClick={() => run({ type: 'goToJail', player: actor })}>
              Send {p.name} to Jail
              <small>Turn over, no GO salary. No rent or auctions while in Jail.</small>
            </button>
          ))}
        {space === 'jail' &&
          (p.inJail ? (
            <>
              <button className="btn primary big" onClick={() => run({ type: 'payJail', player: actor })}>
                Pay {money(JAIL_FEE)} to get out
              </button>
              <button className="btn secondary" onClick={() => run({ type: 'leaveJailFree', player: actor })}>
                Rolled a double: leave free
              </button>
              <p className="muted">After 3 turns without a double, you must pay {money(JAIL_FEE)}.</p>
            </>
          ) : (
            <button className="btn primary big" onClick={() => run({ type: 'moveTo', player: actor, space: JAIL_SPACE })}>
              {p.name} is Just Visiting
              <small>Nothing happens. Marks {p.name}'s token on the Jail space.</small>
            </button>
          ))}
      </div>
    </Sheet>
  );
}

import { useState } from 'react';
import { COLOR_HEX, DEED_BY_ID, GO_SALARY, JAIL_FEE, spaceName } from '../data/game';
import { can, netWorth, ownedBy, standings, type Action, type GameState } from '../engine/engine';
import { Sheet, money, tokenIcon } from './common';
import { isMuted, setMuted } from './sound';
import { SPEEDS, setAnimationSpeed, useAnimationSpeed } from './speed';
import { navigate } from './router';
import type { SyncStatus } from './store';
import { startNewGame } from './newGame';
import { USE_3D } from './BoardFx';
import { TokenSprite } from './TokenSprite';

/** Blocking sheet shown while a player owes more than their cash. */
export function DebtSheet({ state, dispatch, onUndo }: { state: GameState; dispatch: (a: Action) => boolean; onUndo: () => void }) {
  const debt = state.debt!;
  const debtor = state.players[debt.debtor];
  const creditor = debt.creditor === 'bank' ? 'the Bank' : state.players[debt.creditor].name;
  const [pick, setPick] = useState<number | null>(null);
  return (
    <Sheet title={`${tokenIcon(debtor.token)} ${debtor.name} owes ${money(debt.remaining)} more`} accent="#e03131">
      <p>
        {debtor.name} paid all their cash for {debt.reason}. Hand over properties to {creditor} until the debt is covered. Each property counts at its purchase price,
        and any change comes back as cash.
      </p>
      <p className="muted">{debt.creditor === 'bank' ? 'Properties go back to the Bank and become unowned.' : `Properties go to ${creditor} at their current rent level.`}</p>
      <div className="deed-chips">
        {ownedBy(state, debt.debtor).map((id) => {
          const d = DEED_BY_ID[id];
          return (
            <button key={id} className={`deed-chip ${pick === id ? 'selected' : ''}`} style={{ ['--band' as string]: COLOR_HEX[d.color] }} onClick={() => setPick(id)}>
              <span className="deed-chip-num">{id}</span>
              {d.name} · {money(d.price)}
            </button>
          );
        })}
      </div>
      <div className="actions">
        <button className="btn primary big" disabled={pick === null} onClick={() => pick !== null && dispatch({ type: 'liquidate', deed: pick }) && setPick(null)}>
          {pick === null ? 'Pick a property' : `Hand over ${DEED_BY_ID[pick].name}`}
          {pick !== null && (
            <small>
              {DEED_BY_ID[pick].price >= debt.remaining ? `Covers the debt, ${money(DEED_BY_ID[pick].price - debt.remaining)} change` : `${money(debt.remaining - DEED_BY_ID[pick].price)} still owed after this`}
            </small>
          )}
        </button>
        <button className="btn ghost" onClick={onUndo}>
          Undo the payment
        </button>
      </div>
    </Sheet>
  );
}

export function PlayerSheet({
  state,
  playerId,
  dispatch,
  onClose,
  onDeed,
}: {
  state: GameState;
  playerId: number;
  dispatch: (a: Action) => boolean;
  onClose: () => void;
  onDeed: (deed: number) => void;
}) {
  const p = state.players[playerId];
  const [amount, setAmount] = useState('');
  const owned = ownedBy(state, playerId);
  const run = (a: Action) => dispatch(a) && onClose();
  const n = Number(amount);
  return (
    <Sheet title={`${tokenIcon(p.token)} ${p.name}`} accent={p.color} onClose={onClose}>
      <div className="deed-meta">
        <span>Cash {money(p.cash)}</span>
        <span>Property {money(netWorth(state, p.id) - p.cash)}</span>
        <span>Worth {money(netWorth(state, p.id))}</span>
        <span>{p.inJail ? 'In Jail' : p.position === 9 ? 'On Just Visiting' : `On ${spaceName(p.position)}`}</span>
      </div>
      <div className="quick-grid">
        <button className="btn tile" onClick={() => run({ type: 'go', player: p.id })}>
          <b>+{GO_SALARY}</b>Passed GO
        </button>
        {p.inJail ? (
          <>
            <button className="btn tile" disabled={!can(state, { type: 'payJail', player: p.id })} onClick={() => run({ type: 'payJail', player: p.id })}>
              <b>−{JAIL_FEE}</b>Pay to leave Jail
            </button>
            <button className="btn tile" onClick={() => run({ type: 'leaveJailFree', player: p.id })}>
              <b>⚅⚅</b>Rolled a double
            </button>
          </>
        ) : (
          <button className="btn tile" onClick={() => run({ type: 'goToJail', player: p.id })}>
            <b>▦</b>Go to Jail
          </button>
        )}
        {state.turn !== p.id && (
          <button className="btn tile" onClick={() => run({ type: 'setTurn', player: p.id })}>
            <b>▶</b>Make it their turn
          </button>
        )}
      </div>
      <h3>Properties ({owned.length})</h3>
      {owned.length ? (
        <div className="deed-chips">
          {owned.map((id) => {
            const d = DEED_BY_ID[id];
            return (
              <button key={id} className="deed-chip" style={{ ['--band' as string]: COLOR_HEX[d.color] }} onClick={() => onDeed(id)}>
                <span className="deed-chip-num">{id}</span>
                {d.name} · L{state.props[id].level} · {money(d.rents[state.props[id].level - 1])}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="muted">No properties yet.</p>
      )}
      <details className="adjust">
        <summary>Adjust balance by hand</summary>
        <p className="muted">For house rules or fixing a mistake. Use + or − amounts.</p>
        <div className="adjust-row">
          <input type="number" inputMode="numeric" placeholder="e.g. 50 or -50" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button className="btn secondary" disabled={!n || !can(state, { type: 'adjust', player: p.id, amount: n })} onClick={() => run({ type: 'adjust', player: p.id, amount: n })}>
            Apply
          </button>
        </div>
      </details>
    </Sheet>
  );
}

export function HistorySheet({ state, onUndo, onClose }: { state: GameState; onUndo: () => void; onClose: () => void }) {
  const entries = [...state.log].reverse();
  return (
    <Sheet title="History" onClose={onClose}>
      <button className="btn secondary" onClick={onUndo} disabled={state.log.length <= 1}>
        ↶ Undo last action
      </button>
      <ol className="history">
        {entries.map((e, i) => (
          <li key={state.log.length - i}>
            {e.text}
            {e.boardHint && <span className="hint">{e.boardHint}</span>}
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

const SAVE_TEXT: Record<SyncStatus, string> = {
  device: 'This game saves on this device after every action, so you can close the tab and come back.',
  saving: 'Saving to the cloud…',
  saved: 'Saved to the cloud after every action. Open this page on another device to pick up the same game.',
  offline: "Can't reach the cloud right now. Moves are saved on this device and will upload when the connection is back.",
};

export function MenuSheet({
  onNewGame,
  onClose,
  sync,
  name,
  onRename,
}: {
  onNewGame: () => void;
  onClose: () => void;
  sync: SyncStatus;
  name: string;
  onRename: (name: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  const saveName = () => {
    const n = draft.trim().slice(0, 60);
    if (n && n !== name) onRename(n);
    else setDraft(name);
  };
  const [muted, setM] = useState(isMuted());
  const speed = useAnimationSpeed();
  const [confirm, setConfirm] = useState(false);
  return (
    <Sheet title="Menu" onClose={onClose}>
      <form
        className="rename"
        onSubmit={(e) => {
          e.preventDefault();
          saveName();
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        <label htmlFor="rename">Game name</label>
        <input id="rename" value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} onBlur={saveName} autoComplete="off" />
      </form>
      <div className="speed">
        <label htmlFor="speed">Animation speed</label>
        <output htmlFor="speed">{speed === 1 ? 'Normal' : `${speed}×`}</output>
        <input
          id="speed"
          type="range"
          min={0}
          max={SPEEDS.length - 1}
          step={1}
          value={SPEEDS.indexOf(speed)}
          aria-valuetext={speed === 1 ? 'Normal' : `${speed} times normal`}
          onChange={(e) => setAnimationSpeed(SPEEDS[+e.target.value])}
        />
        <span aria-hidden>Slower</span>
        <span aria-hidden>Faster</span>
      </div>
      <div className="actions">
        <button
          className="btn secondary"
          onClick={() => {
            setMuted(!muted);
            setM(!muted);
          }}
        >
          {muted ? '🔇 Sound off' : '🔊 Sound on'}
        </button>
        <button className="btn secondary" onClick={() => navigate('/')}>
          All games
        </button>
        {confirm ? (
          <button className="btn primary danger" onClick={onNewGame}>
            Yes, wipe this game and pick players again
          </button>
        ) : (
          <button className="btn secondary" onClick={() => setConfirm(true)}>
            Restart this game…
          </button>
        )}
      </div>
      <p className="muted">{SAVE_TEXT[sync]}</p>
    </Sheet>
  );
}

export function GameOver({ state, gameName, onUndo }: { state: GameState; gameName: string; onUndo: () => void }) {
  const [undoing, setUndoing] = useState(false);
  const rows = standings(state);
  const winner = rows[0];
  const tie = rows.length > 1 && rows[1].total === winner.total && !rows[1].player.bankrupt;
  return (
    <div className="gameover">
      {!USE_3D && (
        <div className="confetti" aria-hidden>
          {Array.from({ length: 40 }, (_, i) => (
            <i key={i} style={{ ['--i' as string]: i, ['--c' as string]: ['#f5d90a', '#E69F00', '#56B4E9', '#009E73', '#CC79A7'][i % 5] }} />
          ))}
        </div>
      )}
      <div className="scorecard">
        <div className="sc-frame">
          <header className="sc-head">
            <span className="sc-kicker">★ Official Results ★</span>
            <h1>Final Scorecard</h1>
            <span className="sc-sub">
              {gameName} · {state.log.length} plays
            </span>
          </header>
          <div className="sc-champ" style={{ ['--pc' as string]: winner.player.color }}>
            <div className="sc-medal">
              <TokenSprite token={winner.player.token} />
            </div>
            <div>
              <div className="sc-champ-label">Champion</div>
              <div className="sc-champ-name">{winner.player.name}</div>
              <div className="sc-champ-total">{money(winner.total)}</div>
            </div>
          </div>
          {tie && <p className="sc-note">Tie on wealth, broken by the most expensive property owned.</p>}
          <table className="sc-table">
            <thead>
              <tr>
                <th>Place</th>
                <th>Player</th>
                <th className="num">Cash</th>
                <th className="num">Property</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.player.id} className={`place-${i + 1}`} style={{ ['--pc' as string]: r.player.color }}>
                  <td>
                    <span className="sc-place">{['1st', '2nd', '3rd', '4th'][i]}</span>
                  </td>
                  <td className="sc-who">
                    <span className="sc-token">
                      <TokenSprite token={r.player.token} />
                    </span>
                    {r.player.name}
                    {r.player.bankrupt && <span className="sc-stamp">Bankrupt</span>}
                  </td>
                  <td className="num">{money(r.cash)}</td>
                  <td className="num">{money(r.property)}</td>
                  <td className="num total">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        <details className="gameover-log">
          <summary>Game log ({state.log.length} entries)</summary>
          <ol className="history">
            {state.log.map((e, i) => (
              <li key={i}>
                {e.text}
                {e.boardHint && <span className="hint">{e.boardHint}</span>}
              </li>
            ))}
          </ol>
        </details>
        <div className="actions">
          <button className="btn primary big" onClick={() => startNewGame()}>
            Start a new game
          </button>
          <button className="btn secondary" onClick={() => navigate('/')}>
            All games
          </button>
          {undoing ? (
            <button className="btn ghost" onClick={onUndo}>
              Yes, undo the bankruptcy and keep playing
            </button>
          ) : (
            <button className="btn ghost small" onClick={() => setUndoing(true)}>
              Undo the last action…
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}


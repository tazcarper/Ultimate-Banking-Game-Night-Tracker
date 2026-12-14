import { useEffect, useRef, useState } from 'react';
import { AUCTION_STEP, COLOR_HEX, DEED_BY_ID } from '../data/game';
import type { Action, GameState } from '../engine/engine';
import { PlayerChip, Sheet, money, tokenIcon } from './common';
import { play } from './sound';
import { TokenSprite } from './TokenSprite';

const SECONDS = 5;

export function Auction({
  state,
  deedId,
  dispatch,
  onClose,
}: {
  state: GameState;
  deedId: number;
  dispatch: (a: Action) => boolean;
  onClose: () => void;
}) {
  const deed = DEED_BY_ID[deedId];
  const bidders = state.players.filter((p) => !p.bankrupt && !p.inJail);
  const [phase, setPhase] = useState<'ready' | 'running' | 'nobid' | 'manual'>('ready');
  const [bid, setBid] = useState(0);
  const [leader, setLeader] = useState<number | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const done = useRef(false);

  // Manual entry
  const [mPlayer, setMPlayer] = useState<number | null>(null);
  const [mPrice, setMPrice] = useState('');

  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [phase]);

  const left = Math.max(0, deadline - now);
  const secs = Math.ceil(left / 1000);
  const lastSecs = useRef(secs);
  useEffect(() => {
    if (phase === 'running' && secs !== lastSecs.current && secs > 0) play('tick');
    lastSecs.current = secs;
  }, [secs, phase]);

  useEffect(() => {
    if (phase !== 'running' || left > 0 || done.current) return;
    done.current = true;
    if (leader === null) {
      setPhase('nobid');
      return;
    }
    if (dispatch({ type: 'auctionWin', player: leader, deed: deedId, price: bid })) onClose();
  }, [phase, left, leader, bid, deedId, dispatch, onClose]);

  const startAuction = () => {
    done.current = false;
    setBid(0);
    setLeader(null);
    setDeadline(Date.now() + SECONDS * 1000);
    setNow(Date.now());
    setPhase('running');
    play('bid');
  };

  const placeBid = (pid: number) => {
    if (phase !== 'running' || left <= 0) return;
    const next = bid + AUCTION_STEP;
    if (state.players[pid].cash < next) return;
    setBid(next);
    setLeader(pid);
    setDeadline(Date.now() + SECONDS * 1000);
    play('bid');
  };

  const leaderP = leader !== null ? state.players[leader] : null;
  const manualPrice = Number(mPrice);
  const manualOk = mPlayer !== null && manualPrice >= AUCTION_STEP && manualPrice % AUCTION_STEP === 0 && state.players[mPlayer].cash >= manualPrice;

  return (
    <Sheet title={`Auction: ${deed.name}`} accent={COLOR_HEX[deed.color]} onClose={phase === 'running' ? undefined : onClose} wide>
      {phase === 'ready' && (
        <div className="auction-ready">
          <p>
            List price {money(deed.price)}. Each tap bids +{AUCTION_STEP}. The clock restarts at {SECONDS} seconds after every bid. Say your bid out loud!
          </p>
          {state.players.some((p) => p.inJail && !p.bankrupt) && <p className="muted">Players in Jail can't bid.</p>}
          <div className="actions">
            <button className="btn primary big" onClick={startAuction} disabled={!bidders.length}>
              Start auction
            </button>
            <button className="btn ghost" onClick={() => setPhase('manual')}>
              Enter the result by hand instead
            </button>
          </div>
        </div>
      )}

      {phase === 'running' && (
        <div className="auction">
          <div className="auction-status">
            <div className="countdown" style={{ ['--k' as string]: left / (SECONDS * 1000) }}>
              <span>{secs}</span>
            </div>
            <div>
              <div className="auction-bid">{bid ? money(bid) : 'No bids yet'}</div>
              <div className="auction-leader" style={{ color: leaderP?.color }}>
                {leaderP ? `${tokenIcon(leaderP.token)} ${leaderP.name} leads` : 'Tap your colour to bid'}
              </div>
            </div>
          </div>
          <div className="bid-grid">
            {bidders.map((p) => {
              const can = p.cash >= bid + AUCTION_STEP;
              return (
                <button key={p.id} className={`bid-btn ${leader === p.id ? 'leading' : ''}`} style={{ ['--pc' as string]: p.color }} disabled={!can} onClick={() => placeBid(p.id)}>
                  <span className="bid-token"><TokenSprite token={p.token} /></span>
                  <span className="bid-name">{p.name}</span>
                  <span className="bid-amt">{can ? `Bid ${money(bid + AUCTION_STEP)}` : `Max ${money(p.cash)}`}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {phase === 'nobid' && (
        <div className="actions">
          <p className="note">Nobody bid. Restart the auction, or leave the property unowned.</p>
          <button className="btn primary big" onClick={startAuction}>
            Restart auction
          </button>
          <button className="btn secondary" onClick={onClose}>
            Nobody wants it
          </button>
        </div>
      )}

      {phase === 'manual' && (
        <div className="auction-manual">
          <div className="actor">
            <span className="actor-label">Winner</span>
            <div className="chips">
              {bidders.map((p) => (
                <PlayerChip key={p.id} icon={<TokenSprite token={p.token} />} name={p.name} color={p.color} selected={mPlayer === p.id} sub={money(p.cash)} onClick={() => setMPlayer(p.id)} />
              ))}
            </div>
          </div>
          <label className="field">
            <span>Winning bid (steps of {AUCTION_STEP})</span>
            <input type="number" inputMode="numeric" step={AUCTION_STEP} min={AUCTION_STEP} value={mPrice} onChange={(e) => setMPrice(e.target.value)} />
          </label>
          <div className="actions">
            <button className="btn primary big" disabled={!manualOk} onClick={() => mPlayer !== null && dispatch({ type: 'auctionWin', player: mPlayer, deed: deedId, price: manualPrice }) && onClose()}>
              Confirm sale
            </button>
            <button className="btn ghost" onClick={() => setPhase('ready')}>
              ← Back to timed auction
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

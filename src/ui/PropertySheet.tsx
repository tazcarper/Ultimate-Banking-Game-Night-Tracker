import { useState } from 'react';
import { COLOR_HEX, COLOR_NAME, DEED_BY_ID } from '../data/game';
import { can, type Action, type GameState } from '../engine/engine';
import { PlayerChip, Sheet, money, tokenIcon } from './common';
import { TokenSprite } from './TokenSprite';

export function ActorPicker({
  state,
  value,
  onChange,
  label = 'Who?',
  exclude,
}: {
  state: GameState;
  value: number;
  onChange: (id: number) => void;
  label?: string;
  exclude?: number[];
}) {
  return (
    <div className="actor">
      <span className="actor-label">{label}</span>
      <div className="chips">
        {state.players
          .filter((p) => !p.bankrupt && !exclude?.includes(p.id))
          .map((p) => (
            <PlayerChip key={p.id} icon={<TokenSprite token={p.token} />} name={p.name} color={p.color} selected={value === p.id} onClick={() => onChange(p.id)} />
          ))}
      </div>
    </div>
  );
}

export function RentLadder({ deedId, level, owned }: { deedId: number; level: number; owned: boolean }) {
  const deed = DEED_BY_ID[deedId];
  return (
    <ol className="ladder" style={{ ['--band' as string]: COLOR_HEX[deed.color] }}>
      {[...deed.rents].reverse().map((rent, ri) => {
        const l = 5 - ri;
        return (
          <li key={l} className={`${owned && l === level ? 'current' : ''} ${owned && l < level ? 'below' : ''}`}>
            <span className="ladder-level">Level {l}</span>
            <span className="ladder-rent">{money(rent)}</span>
            {owned && l === level && <span className="ladder-house">⌂</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Sheet for a property space: the "tap the Title Deed" replacement. */
export function PropertySheet({
  state,
  deedId,
  via,
  defaultActor,
  dispatch,
  onAuction,
  onClose,
}: {
  state: GameState;
  deedId: number;
  /** "move" = arrived by Location space or Event card: no rent is due. */
  via: 'land' | 'move';
  defaultActor: number;
  dispatch: (a: Action) => boolean;
  onAuction: (deed: number) => void;
  onClose: () => void;
}) {
  const [actor, setActor] = useState(defaultActor);
  const deed = DEED_BY_ID[deedId];
  const prop = state.props[deedId];
  const owner = prop.owner !== null ? state.players[prop.owner] : null;
  const me = state.players[actor];
  const rentNow = state.onTheRun > 0 ? deed.rents[0] : deed.rents[prop.level - 1];

  const act = (a: Action) => {
    if (dispatch(a)) onClose();
  };

  let actions: React.ReactNode;
  if (!owner) {
    const buy: Action = { type: 'buy', player: actor, deed: deedId };
    actions = (
      <>
        <button className="btn primary big" disabled={!can(state, buy)} onClick={() => act(buy)}>
          Buy for {money(deed.price)}
          {me.cash < deed.price && <small>{me.name} only has {money(me.cash)}</small>}
        </button>
        <button className="btn secondary" onClick={() => onAuction(deedId)}>
          Auction it
        </button>
      </>
    );
  } else if (owner.id === actor) {
    const raise: Action = { type: 'raiseOwn', player: actor, deed: deedId };
    actions = (
      <button className="btn primary big" disabled={!can(state, raise)} onClick={() => act(raise)}>
        {prop.level >= 5 ? 'Rent is already at level 5' : `Raise rent to level ${prop.level + 1}`}
        <small>{via === 'move' ? 'You moved to your own property' : 'You landed on your own property'}</small>
      </button>
    );
  } else if (via === 'move') {
    actions = (
      <div className="note">
        You moved here with a card or the Location space, so no rent is due. Nothing else happens.
        <button className="btn secondary" onClick={onClose}>
          OK
        </button>
      </div>
    );
  } else {
    const pay: Action = { type: 'payRent', player: actor, deed: deedId };
    actions = owner.inJail ? (
      <button className="btn secondary big" onClick={() => act(pay)}>
        {owner.name} is in Jail: no rent
        <small>Log it and move on</small>
      </button>
    ) : (
      <button className="btn primary big danger-ish" onClick={() => act(pay)}>
        Pay {money(rentNow)} rent to {owner.name}
        <small>
          {state.onTheRun > 0 ? 'On the Run: level 1 rent' : `Then rent rises to level ${Math.min(5, prop.level + 1)}`}
          {me.cash < rentNow && ` · ${me.name} is short, property will be needed`}
        </small>
      </button>
    );
  }

  return (
    <Sheet
      onClose={onClose}
      accent={COLOR_HEX[deed.color]}
      title={
        <span className="deed-title">
          <span className="deed-num" style={{ background: COLOR_HEX[deed.color] }}>
            {deed.id}
          </span>
          {deed.name}
        </span>
      }
    >
      <div className="deed-meta">
        <span>{COLOR_NAME[deed.color]} set</span>
        <span>Price {money(deed.price)}</span>
        {owner ? (
          <span className="owner-tag" style={{ ['--pc' as string]: owner.color }}>
            {tokenIcon(owner.token)} {owner.name} · level {prop.level}
          </span>
        ) : (
          <span className="owner-tag unowned">Unowned</span>
        )}
      </div>
      <RentLadder deedId={deedId} level={prop.level} owned={!!owner} />
      <ActorPicker state={state} value={actor} onChange={setActor} label={via === 'move' ? 'Who moved here?' : 'Who landed here?'} />
      <div className="actions">{actions}</div>
    </Sheet>
  );
}

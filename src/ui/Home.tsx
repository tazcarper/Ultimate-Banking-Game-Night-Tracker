import { useEffect, useMemo, useState } from 'react';
import { Cloud, cloudState, type GameMeta } from './cloud';
import { normalizeCode } from './codes';
import { replay, standings } from '../engine/engine';
import { startNewGame } from './newGame';
import { Local } from './local';
import { navigate } from './router';
import { TokenSprite } from './TokenSprite';

const ago = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Replays a saved game to see whether it has finished, and who won. */
function outcome(id: string): { over: boolean; winner?: string } {
  const g = Local.get(id);
  if (!g?.setup) return { over: false };
  try {
    const s = replay(g.setup, g.actions);
    return s.over ? { over: true, winner: standings(s)[0]?.player.name } : { over: false };
  } catch {
    return { over: false };
  }
}

/** Start a game, join one by its code, or pick up one this device has played. */
export function Home() {
  const [games, setGames] = useState(() => Local.list());
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Game Night Banker';
  }, []);

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    startNewGame(name);
  };
  const results = useMemo(() => new Map(games.map((g) => [g.id, outcome(g.id)])), [games]);
  const playing = games.filter((g) => !results.get(g.id)?.over);
  const finished = games.filter((g) => results.get(g.id)?.over);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = normalizeCode(code);
    if (!id) return;
    if (Local.get(id)) return navigate(`/game/${id}`);
    setJoining(true);
    setJoinError(null);
    const found = await Cloud.get(id);
    setJoining(false);
    if (found) {
      Local.put(id, { ...found, syncedRev: found.rev });
      navigate(`/game/${id}`);
    } else if (found === null) setJoinError(`No game found with the code “${id}”. Check the spelling and try again.`);
    else if (cloudState() === 'off') setJoinError("Joining needs cloud saves, and they aren't switched on for this site yet.");
    else setJoinError("Couldn't reach the server. Check your connection and try again.");
  };

  const remove = (gid: string) => {
    Local.remove(gid);
    setGames(Local.list());
    setConfirm(null);
  };

  const row = (g: GameMeta, winner: string | null) => (
    <div key={g.id} className={`home-game ${winner !== null ? 'done' : ''}`}>
      <a
        className="home-game-main"
        href={`/game/${g.id}`}
        onClick={(e) => {
          e.preventDefault();
          navigate(`/game/${g.id}`);
        }}
      >
        <span className="home-game-name">
          {g.name}
          {winner && <span className="home-winner">🏆 {winner} won</span>}
        </span>
        <span className="home-game-players">
          {g.players.length ? (
            g.players.map((p) => (
              <span key={p.token} className="home-chip" style={{ ['--pc' as string]: p.color }} title={p.name}>
                <TokenSprite token={p.token} facing={0} />
              </span>
            ))
          ) : (
            <span className="muted small">Picking players</span>
          )}
        </span>
        <span className="muted small">
          <code>{g.id}</code> · {ago(g.updatedAt)}
        </span>
      </a>
      {confirm === g.id ? (
        <button className="btn primary danger small" onClick={() => remove(g.id)} title="Removes it from this device only">
          Remove
        </button>
      ) : (
        <button className="icon-btn" onClick={() => setConfirm(g.id)} aria-label={`Remove ${g.name} from this device`} title="Remove from this device">
          🗑
        </button>
      )}
    </div>
  );

  return (
    <div className="setup home">
      <div className="setup-hero">
        <div className="logo-badge">M</div>
        <h1>Game Night Banker</h1>
        <p>A fan-made banker for the Ultimate Banking board game.</p>
      </div>

      <div className="home-forms">
        <form className="home-new" onSubmit={create}>
          <label htmlFor="game-name">Start a new game</label>
          <div className="home-new-row">
            <input id="game-name" value={name} maxLength={60} placeholder="Name (optional)" onChange={(e) => setName(e.target.value)} autoComplete="off" />
            <button className="btn primary" type="submit">
              Start
            </button>
          </div>
          <p className="muted small">No name needed. You'll get a game code to share, like squid-juggles-pancakes.</p>
        </form>

        <form className="home-new" onSubmit={join}>
          <label htmlFor="game-code">Join an existing game</label>
          <div className="home-new-row">
            <input
              id="game-code"
              value={code}
              placeholder="squid-juggles-pancakes"
              onChange={(e) => {
                setCode(e.target.value);
                setJoinError(null);
              }}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button className="btn secondary" type="submit" disabled={!normalizeCode(code) || joining}>
              {joining ? 'Joining…' : 'Join'}
            </button>
          </div>
          {joinError ? <p className="home-error small">{joinError}</p> : <p className="muted small">Type the code, or paste the link someone shared.</p>}
        </form>
      </div>

      <section className="home-list">
        <h2>Playing</h2>
        {playing.length === 0 && <p className="muted">Games you start or join on this device show up here.</p>}
        {playing.map((g) => row(g, null))}
      </section>
      {finished.length > 0 && (
        <section className="home-list">
          <h2>Finished</h2>
          {finished.map((g) => row(g, results.get(g.id)?.winner ?? null))}
        </section>
      )}
      <p className="muted small home-foot">Only games this device has started or joined are listed here.</p>
    </div>
  );
}

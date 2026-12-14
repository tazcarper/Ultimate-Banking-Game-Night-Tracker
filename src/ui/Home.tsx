import { useEffect, useState } from 'react';
import { Cloud, cloudState } from './cloud';
import { newCode, normalizeCode } from './codes';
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

const suggestion = () => `${new Date().toLocaleDateString(undefined, { weekday: 'long' })} night`;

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
    const id = newCode();
    Local.put(id, { name: (name || suggestion()).trim().slice(0, 60), setup: null, actions: [], rev: 1, updatedAt: Date.now(), syncedRev: 0 });
    navigate(`/game/${id}`);
  };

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
            <input id="game-name" value={name} maxLength={60} placeholder={suggestion()} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            <button className="btn primary" type="submit">
              Start
            </button>
          </div>
          <p className="muted small">You'll get a game code to share, like squid-juggles-pancakes.</p>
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
        <h2>Your games</h2>
        {games.length === 0 && <p className="muted">Games you start or join on this device show up here.</p>}
        {games.map((g) => (
          <div key={g.id} className="home-game">
            <a
              className="home-game-main"
              href={`/game/${g.id}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/game/${g.id}`);
              }}
            >
              <span className="home-game-name">{g.name}</span>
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
        ))}
      </section>
    </div>
  );
}

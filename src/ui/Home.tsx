import { useEffect, useMemo, useState } from 'react';
import { Cloud, slugify, type GameMeta } from './cloud';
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

/** The games list: every game on this device plus every game in the cloud, newest first. */
export function Home() {
  const [local, setLocal] = useState(() => Local.list());
  const [cloud, setCloud] = useState<GameMeta[] | null | 'loading'>('loading');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Game Night Banker';
    let alive = true;
    void Cloud.list().then((g) => alive && setCloud(g));
    return () => {
      alive = false;
    };
  }, []);

  const games = useMemo(() => {
    const all = new Map<string, GameMeta & { where: 'device' | 'cloud' | 'both' }>();
    for (const g of local) all.set(g.id, { ...g, where: 'device' });
    for (const g of Array.isArray(cloud) ? cloud : []) {
      const mine = all.get(g.id);
      all.set(g.id, { ...(mine && mine.updatedAt > g.updatedAt ? mine : g), where: mine ? 'both' : 'cloud' });
    }
    return [...all.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [local, cloud]);

  const id = slugify(name || suggestion());
  const exists = games.some((g) => g.id === id);

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const title = (name || suggestion()).trim().slice(0, 60);
    if (!exists) Local.put(id, { name: title, setup: null, actions: [], rev: 1, updatedAt: Date.now(), syncedRev: 0 });
    navigate(`/game/${id}`);
  };

  const remove = async (gid: string) => {
    Local.remove(gid);
    await Cloud.remove(gid);
    setLocal(Local.list());
    setCloud((c) => (Array.isArray(c) ? c.filter((g) => g.id !== gid) : c));
    setConfirm(null);
  };

  return (
    <div className="setup home">
      <div className="setup-hero">
        <div className="logo-badge">M</div>
        <h1>Game Night Banker</h1>
        <p>A fan-made banker for the Ultimate Banking board game. Start a game, or pick up one in progress.</p>
      </div>

      <form className="home-new" onSubmit={create}>
        <label htmlFor="game-name">New game</label>
        <div className="home-new-row">
          <input
            id="game-name"
            value={name}
            maxLength={60}
            placeholder={suggestion()}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
          <button className="btn primary" type="submit" disabled={!id}>
            {exists ? 'Open' : 'Start'}
          </button>
        </div>
        <p className="muted small">
          {id ? (
            <>
              Address: <code>/game/{id}</code>
              {exists && ' (already exists, this will open it)'}
            </>
          ) : (
            'Use some letters or numbers in the name.'
          )}
        </p>
      </form>

      <section className="home-list">
        <h2>Games</h2>
        {games.length === 0 && cloud !== 'loading' && <p className="muted">No games yet. Start one above.</p>}
        {cloud === 'loading' && games.length === 0 && <p className="muted">Loading…</p>}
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
                {g.actions} {g.actions === 1 ? 'move' : 'moves'} · {ago(g.updatedAt)} · {g.where === 'device' ? '📱 this device' : '☁ cloud'}
              </span>
            </a>
            {confirm === g.id ? (
              <button className="btn primary danger small" onClick={() => void remove(g.id)}>
                Delete
              </button>
            ) : (
              <button className="icon-btn" onClick={() => setConfirm(g.id)} aria-label={`Delete ${g.name}`} title="Delete">
                🗑
              </button>
            )}
          </div>
        ))}
        {cloud === null && (
          <p className="muted small">Cloud saves aren't available here, so games are only kept on this device.</p>
        )}
      </section>
    </div>
  );
}

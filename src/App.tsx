import { useEffect, useState } from 'react';
import { Game } from './ui/Game';
import { Lab } from './ui/Lab';
import { Setup } from './ui/Setup';
import { useGame } from './ui/store';

const useHash = () => {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
};

export default function App() {
  const hash = useHash();
  if (hash === '#lab') return <Lab />;
  return <GameApp />;
}

function GameApp() {
  const { state, actionCount, start, reset, dispatch, undo } = useGame();
  if (!state) return <Setup onStart={start} />;
  return <Game state={state} actionCount={actionCount} dispatch={dispatch} undo={undo} reset={reset} />;
}

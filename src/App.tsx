import { Game } from './ui/Game';
import { Setup } from './ui/Setup';
import { useGame } from './ui/store';

export default function App() {
  const { state, actionCount, start, reset, dispatch, undo } = useGame();
  if (!state) return <Setup onStart={start} />;
  return <Game state={state} actionCount={actionCount} dispatch={dispatch} undo={undo} reset={reset} />;
}

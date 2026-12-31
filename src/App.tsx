import { useEffect, useLayoutEffect } from 'react';
import { Game } from './ui/Game';
import { Home } from './ui/Home';
import { Lab } from './ui/Lab';
import { Local } from './ui/local';
import { navigate, useRoute } from './ui/router';
import { Setup } from './ui/Setup';
import { useGame } from './ui/store';
import { HOME_TITLE } from './ui/title';

Local.migrate();

export default function App() {
  const route = useRoute();
  // index.html's guide for new visitors shows under the home page only.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('in-app', route.page !== 'home');
  }, [route.page]);
  if (route.page === 'lab') return <Lab />;
  if (route.page === 'game') return <GameApp key={route.id} id={route.id} />;
  return <Home />;
}

function GameApp({ id }: { id: string }) {
  const g = useGame(id);
  useEffect(() => {
    document.title = `${g.name} · Game Night Banker`;
    return () => {
      document.title = HOME_TITLE;
    };
  }, [g.name]);
  if (!g.state) return <Setup id={id} name={g.name} onStart={g.start} onBack={() => navigate('/')} />;
  return (
    <Game
      state={g.state}
      actionCount={g.actionCount}
      dispatch={g.dispatch}
      undo={g.undo}
      reset={g.reset}
      gameId={id}
      gameName={g.name}
      onRename={g.setName}
      sync={g.sync}
      notice={g.notice}
      clearNotice={g.clearNotice}
    />
  );
}

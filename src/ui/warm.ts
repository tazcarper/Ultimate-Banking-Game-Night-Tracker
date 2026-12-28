import type { BoardScene } from './three/scene';

/**
 * The 3D board takes a while to make: its landscape is worked out, not downloaded, and the graphics card
 * has to prepare for it. So it is made ahead, in small steps that leave the page free to animate, while
 * the players are on the home screen, pick their pieces and set the turn order. The game screen then only has to put it in place.
 */

/** How long to work before letting the page draw, in ms, and how long to let it. */
const WORK = 8;
const REST = 12;

let ahead: { scene: Promise<BoardScene | null>; hurry: () => void } | null = null;

/** Start making a board for the next game, unless there is one already. */
export function warmBoard() {
  if (ahead) return;
  const small = Math.min(window.innerWidth, window.innerHeight) < 560; // a phone can't show all the detail
  let hurried = false;
  let since = performance.now();
  const pause = async () => {
    if (hurried || performance.now() - since < WORK) return;
    await new Promise((done) => setTimeout(done, REST));
    since = performance.now();
  };
  const make = async () => {
    try {
      const { BoardScene } = await import('./three/scene');
      const scene = new BoardScene(document.createElement('canvas'));
      try {
        await scene.prebuild(pause, small);
      } catch (e) {
        scene.dispose();
        throw e;
      }
      return scene;
    } catch {
      ahead = null; // the game screen will try for itself
      return null;
    }
  };
  ahead = { scene: make(), hurry: () => (hurried = true) };
}

/** The same, once the page has settled. Returns a function that calls it off. */
export function warmBoardSoon() {
  const timer = window.setTimeout(warmBoard, 1200);
  return () => window.clearTimeout(timer);
}

/** The board made ahead, finishing it without breaks if need be. Otherwise a new one, still to be built. */
export async function takeBoard(): Promise<BoardScene> {
  const made = ahead;
  ahead = null;
  made?.hurry();
  const scene = await made?.scene;
  if (scene) return scene;
  const { BoardScene } = await import('./three/scene');
  return new BoardScene(document.createElement('canvas'));
}

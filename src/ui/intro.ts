/**
 * The entrance a new game makes once the players are chosen. This part decides whether to play it, and
 * holds the page back until the 3D scene is ready; `three/intro.ts` is the show itself.
 */
const WAIT_MS = 15000;
let armed = false;
let timer = 0;

const mark = (state: 'wait' | 'play' | null) => {
  if (state) document.documentElement.dataset.intro = state;
  else delete document.documentElement.dataset.intro;
};

/**
 * Play an entrance on the next board to appear. Until it starts, the game screen stays out of sight.
 * It plays on devices set to reduce motion too, on purpose; a tap hurries it along.
 */
export function armIntro() {
  armed = true;
  mark('wait');
  window.clearTimeout(timer);
  timer = window.setTimeout(cancelIntro, WAIT_MS); // never leave anyone looking at an empty screen
}
/** Whether an entrance is waiting to play. It is only offered once. */
export function takeIntro() {
  const waiting = armed;
  armed = false;
  window.clearTimeout(timer);
  return waiting;
}
export function cancelIntro() {
  takeIntro();
  mark(null);
}
export const introPlaying = (on: boolean) => mark(on ? 'play' : null);

/**
 * The entrance a new game makes once the players are chosen. This part decides whether to play it, and
 * holds the page back until the 3D scene is ready; `three/intro.ts` is the show itself.
 */
export type IntroKind = 'flyover' | 'unbox' | 'dice';

const WAIT_MS = 8000;
let armed: IntroKind | null = null;
let timer = 0;

const mark = (state: 'wait' | 'play' | null) => {
  if (state) document.documentElement.dataset.intro = state;
  else delete document.documentElement.dataset.intro;
};

/**
 * Play an entrance on the next board to appear. Until it starts, the game screen stays out of sight.
 * It plays on devices set to reduce motion too, on purpose; a tap hurries it along.
 */
export function armIntro(kind: IntroKind) {
  armed = kind;
  mark('wait');
  window.clearTimeout(timer);
  timer = window.setTimeout(cancelIntro, WAIT_MS); // never leave anyone looking at an empty screen
}
/** The entrance to play now, if one is waiting. */
export function takeIntro(): IntroKind | null {
  const kind = armed;
  armed = null;
  window.clearTimeout(timer);
  return kind;
}
export function cancelIntro() {
  takeIntro();
  mark(null);
}
export const introPlaying = (on: boolean) => mark(on ? 'play' : null);

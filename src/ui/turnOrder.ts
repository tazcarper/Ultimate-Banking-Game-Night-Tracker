/** The same players in the same seats, but counted from whoever goes first. */
export function startingWith<T>(order: T[], first: T): T[] {
  const i = order.indexOf(first);
  return i < 0 ? order : [...order.slice(i), ...order.slice(0, i)];
}

/** Draw who goes first. On a reroll the player who was just drawn sits it out, so it always lands on someone else. */
export function drawFirst(players: number, notThis: number | null = null): number {
  if (notThis === null || players < 2) return Math.floor(Math.random() * players);
  const i = Math.floor(Math.random() * (players - 1));
  return i < notThis ? i : i + 1;
}

/** Two players trade places. */
export function swapSeats<T>(seats: T[], a: number, b: number): T[] {
  const next = [...seats];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

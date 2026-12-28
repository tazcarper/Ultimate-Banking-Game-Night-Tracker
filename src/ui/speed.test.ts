import { expect, test, vi } from 'vitest';
import { SPEEDS, animationSpeed, onAnimationSpeed, paced, setAnimationSpeed } from './speed';

test('one speed scales every timing, and listeners hear about changes', () => {
  const heard = vi.fn();
  const stop = onAnimationSpeed(heard);
  expect(animationSpeed()).toBe(1);
  expect(paced(600)).toBe(600);
  setAnimationSpeed(2);
  expect(paced(600)).toBe(300);
  setAnimationSpeed(0.5);
  expect(paced(600)).toBe(1200);
  stop();
  setAnimationSpeed(1);
  expect(heard.mock.calls.flat()).toEqual([1, 2, 0.5]);
  expect(SPEEDS).toContain(1);
});

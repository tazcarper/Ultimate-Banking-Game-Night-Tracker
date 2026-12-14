import { describe, expect, it } from 'vitest';
import { newCode, normalizeCode, WORDS } from './codes';
import type { LocalGame } from './local';
import { parse } from './router';
import { reconcile } from './sync';

const g = (rev: number, syncedRev = 0): LocalGame => ({ name: 'G', setup: null, actions: [], rev, updatedAt: 0, syncedRev });

describe('reconcile', () => {
  it('keeps the local copy when the cloud is unreachable', () => expect(reconcile(g(3), undefined).kind).toBe('keep'));
  it('uploads a game the cloud has never seen', () => expect(reconcile(g(2), null).kind).toBe('push'));
  it('downloads a game this device has never seen', () => expect(reconcile(null, g(4)).kind).toBe('adopt'));
  it('uploads local changes made since the last sync', () => expect(reconcile(g(5, 3), g(3)).kind).toBe('push'));
  it('does nothing when in step', () => expect(reconcile(g(3, 3), g(3)).kind).toBe('keep'));
  it("catches up with another device's moves", () => expect(reconcile(g(3, 3), g(6))).toMatchObject({ kind: 'adopt', lost: false }));
  it('lets the cloud win when both changed', () => expect(reconcile(g(5, 3), g(4))).toMatchObject({ kind: 'adopt', lost: true }));
});

describe('names and addresses', () => {
  it('makes three-word codes that are valid addresses', () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    expect(WORDS.who.length * WORDS.does.length * WORDS.what.length).toBeGreaterThan(3_000_000);
  });
  it('tidies typed or pasted codes', () => {
    expect(normalizeCode('  Squid Juggles Pancakes ')).toBe('squid-juggles-pancakes');
    expect(normalizeCode('https://example.com/game/squid-juggles-pancakes')).toBe('squid-juggles-pancakes');
  });
  it('parses routes', () => {
    expect(parse('/game/friday-night')).toEqual({ page: 'game', id: 'friday-night' });
    expect(parse('/')).toEqual({ page: 'home' });
    expect(parse('/lab')).toEqual({ page: 'lab' });
    expect(parse('/index.html')).toEqual({ page: 'home' });
  });
});

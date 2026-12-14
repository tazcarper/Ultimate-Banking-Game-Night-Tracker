import { useEffect, useState } from 'react';

export type Route = { page: 'home' } | { page: 'game'; id: string } | { page: 'lab' };

// Real paths (/game/friday-night) on the website. Where the page can't change its path
// (e.g. the single-file preview in a sandbox), routes live in the hash instead (#/game/friday-night).
const current = (): string => {
  const h = window.location.hash;
  if (h === '#lab') return '/lab';
  if (h.startsWith('#/')) return h.slice(1);
  return window.location.pathname;
};

export function parse(path: string): Route {
  const m = /^\/game\/([^/?#]+)\/?$/.exec(path);
  if (m) return { page: 'game', id: decodeURIComponent(m[1]) };
  if (path === '/lab' || path === '/lab/') return { page: 'lab' };
  return { page: 'home' };
}

const listeners = new Set<() => void>();

export function navigate(path: string) {
  try {
    if (window.location.hash.startsWith('#/') || window.location.protocol === 'blob:') throw new Error('hash mode');
    window.history.pushState(null, '', path);
  } catch {
    window.location.hash = path;
  }
  listeners.forEach((f) => f());
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const on = () => setPath(current());
    listeners.add(on);
    window.addEventListener('popstate', on);
    window.addEventListener('hashchange', on);
    return () => {
      listeners.delete(on);
      window.removeEventListener('popstate', on);
      window.removeEventListener('hashchange', on);
    };
  }, []);
  return parse(path);
}

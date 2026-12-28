import { useEffect, useRef, useState, type ReactNode } from 'react';
import { paced } from './speed';

/** Each token's colour matches its piece in the board game. All are bright enough to carry dark text. */
export const TOKENS = [
  { id: 'car', name: 'The Car', icon: '🚗', color: '#ff4d4d' },
  { id: 'ship', name: 'The Ship', icon: '🚢', color: '#4d94ff' },
  { id: 'jet', name: 'The Jet', icon: '✈️', color: '#f4f7fb' },
  { id: 'helicopter', name: 'The Helicopter', icon: '🚁', color: '#2fc25b' },
];

/** Looked up by token, not read from the save, so games started with older colours follow along. */
export const tokenColor = (id: string) => TOKENS.find((t) => t.id === id)?.color ?? '#cccccc';

export const tokenIcon = (id: string) => TOKENS.find((t) => t.id === id)?.icon ?? '●';

export const M = 'M'; // the game's currency mark
export const money = (n: number) => `${n < 0 ? '−' : ''}${M}${Math.abs(n).toLocaleString('en-US')}`;

/** Number that rolls to its new value, like a slot reel. */
export function RollingNumber({ value, prefix = M }: { value: number; prefix?: string }) {
  const [shown, setShown] = useState(value);
  const [dir, setDir] = useState<'up' | 'down' | null>(null);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    setDir(value > start ? 'up' : 'down');
    const t0 = performance.now();
    const dur = paced(Math.min(900, 300 + Math.abs(value - start) / 3));
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (value - start) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
      else {
        from.current = value;
        setTimeout(() => setDir(null), 350);
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value]);
  return (
    <span className={`rolling ${dir ?? ''}`}>
      {prefix}
      {shown.toLocaleString('en-US')}
    </span>
  );
}

export function Sheet({
  title,
  onClose,
  children,
  accent,
  wide,
}: {
  title?: ReactNode;
  onClose?: () => void;
  children: ReactNode;
  accent?: string;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className={`sheet ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        {accent && <div className="sheet-accent" style={{ background: accent }} />}
        <div className="sheet-handle" />
        {(title || onClose) && (
          <div className="sheet-head">
            <h2>{title}</h2>
            {onClose && (
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                ✕
              </button>
            )}
          </div>
        )}
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** The little house used wherever a property's house count (its rent level) is shown. */
export function HouseIcon() {
  return (
    <svg viewBox="0 0 10 10" aria-hidden>
      <path d="M5 1 L9.5 5 H8 V9 H2 V5 H0.5 Z" />
    </svg>
  );
}

export function PlayerChip({
  icon,
  name,
  color,
  selected,
  disabled,
  onClick,
  sub,
}: {
  icon: ReactNode;
  name: string;
  color: string;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  sub?: ReactNode;
}) {
  return (
    <button
      className={`chip ${selected ? 'selected' : ''}`}
      style={{ ['--pc' as string]: color }}
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
    >
      <span className="chip-icon">{icon}</span>
      <span className="chip-text">
        <span>{name}</span>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}

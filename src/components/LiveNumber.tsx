/**
 * A number that briefly flashes green or red when a fresh print moves it,
 * so a refresh is visible without reading every digit again.
 */
import { useEffect, useRef, useState } from 'react';

export function LiveNumber({ value, children, className = '' }: { value: number | null; children: React.ReactNode; className?: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before === null || value === null || before === value) return;
    setFlash(value > before ? 'up' : 'down');
    setTick((t) => t + 1); // restart the animation even on two moves in a row
    const t = window.setTimeout(() => setFlash(null), 1400);
    return () => window.clearTimeout(t);
  }, [value]);

  return (
    <span key={tick} className={`live-num${flash ? ` flash-${flash}` : ''} ${className}`}>
      {children}
    </span>
  );
}

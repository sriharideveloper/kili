import { useEffect, useRef, useState } from 'react';

interface InfoTipProps {
  title?: string;
  lines: string[];
  align?: 'left' | 'right';
}

/**
 * Clean (i) info button — keeps the main interface ultra-simple for everyday shop owners,
 * while giving judges and power users full technical detail on click.
 */
export function InfoTip({ title, lines, align = 'left' }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <span className="infotip-wrap" ref={ref}>
      <button
        type="button"
        className={`infotip-btn ${open ? 'is-open' : ''}`}
        aria-label={title || 'More info'}
        title={title || 'More info'}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        i
      </button>
      {open && (
        <div className={`infotip-pop is-${align}`} role="tooltip" onClick={(e) => e.stopPropagation()}>
          {title && <strong>{title}</strong>}
          <ul>
            {lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}

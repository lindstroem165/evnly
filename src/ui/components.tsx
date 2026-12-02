import { ReactNode, useEffect } from 'react';
import { go } from './router';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function Header({
  title,
  back,
  right,
}: {
  title?: string;
  back?: string;
  right?: ReactNode;
}) {
  return (
    <header className="topbar">
      {back !== undefined ? (
        <button className="iconbtn" onClick={() => go(back)} aria-label="Zurück">
          <Icon name="back" />
        </button>
      ) : (
        <span className="topbar-logo">
          <Logo height={30} />
        </span>
      )}
      {title && <h1>{title}</h1>}
      <span className="topbar-right">{right}</span>
    </header>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
        {title && <h2 className="sheet-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  min = 0,
  max = 99,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  suffix?: string;
}) {
  return (
    <div className="stepper">
      <span className="stepper-label">{label}</span>
      <div className="stepper-ctrl">
        <button className="btn" onClick={() => onChange(Math.max(min, value - 1))} aria-label="weniger">
          −
        </button>
        <span className="stepper-value">
          {value}
          {suffix && <small> {suffix}</small>}
        </span>
        <button className="btn" onClick={() => onChange(Math.min(max, value + 1))} aria-label="mehr">
          +
        </button>
      </div>
    </div>
  );
}

export function Seg<T extends string | number | boolean | null>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button
          key={String(o.value)}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

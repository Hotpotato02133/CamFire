import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Tone = 'fire' | 'aim' | 'reload' | 'cover';
type Size = 'xl' | 'lg' | 'md';

interface RoundButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone: Tone;
  size: Size;
  icon: ReactNode;
  label: string;
  /** Lit/engaged state (aiming, in cover, firing). */
  active?: boolean;
  /** Draws a circular progress ring, 0–1 (reload timer). */
  progress?: number;
  /** Gentle pulse to draw the thumb (e.g. empty magazine → reload). */
  attention?: boolean;
}

const SIZE: Record<Size, { box: string; inner: string; label: string; px: number }> = {
  xl: { box: 'h-[88px] w-[88px]', inner: 'h-[66px] w-[66px]', label: 'text-[9px]', px: 88 },
  lg: { box: 'h-[68px] w-[68px]', inner: 'h-[52px] w-[52px]', label: 'text-[8px]', px: 68 },
  md: { box: 'h-[58px] w-[58px]', inner: 'h-[44px] w-[44px]', label: 'text-[7.5px]', px: 58 },
};

// Solid tinted fills only: backdrop blur over a live <video> is a known cause of the
// camera layer flickering or going black on Android WebView when the button state changes.
const TONE: Record<Tone, { ring: string; idle: string; on: string; glow: string; stroke: string }> = {
  fire: {
    ring: 'border-amber-400/85',
    idle: 'bg-[#1a1206]/70 text-amber-200',
    on: 'bg-amber-400 text-neutral-950',
    glow: 'shadow-[0_0_0_4px_rgba(245,158,11,0.16),0_8px_24px_rgba(0,0,0,0.55)]',
    stroke: '#f59e0b',
  },
  aim: {
    ring: 'border-lime-300/80',
    idle: 'bg-[#0f1606]/70 text-lime-200',
    on: 'bg-lime-300 text-neutral-950',
    glow: 'shadow-[0_0_0_3px_rgba(190,242,100,0.14),0_6px_18px_rgba(0,0,0,0.5)]',
    stroke: '#bef264',
  },
  reload: {
    ring: 'border-white/45',
    idle: 'bg-[#0c0d10]/72 text-white',
    on: 'bg-white text-neutral-950',
    glow: 'shadow-[0_6px_18px_rgba(0,0,0,0.5)]',
    stroke: '#f59e0b',
  },
  cover: {
    ring: 'border-sky-300/80',
    idle: 'bg-[#06121a]/70 text-sky-200',
    on: 'bg-sky-400 text-neutral-950',
    glow: 'shadow-[0_0_0_3px_rgba(56,189,248,0.14),0_6px_18px_rgba(0,0,0,0.5)]',
    stroke: '#38bdf8',
  },
};

export function RoundButton({
  tone,
  size,
  icon,
  label,
  active = false,
  progress,
  attention = false,
  className = '',
  ...rest
}: RoundButtonProps) {
  const s = SIZE[size];
  const t = TONE[tone];
  const r = s.px / 2 - 3;
  const circ = 2 * Math.PI * r;
  // Callers may position the button absolutely; otherwise it anchors its own progress ring
  const position = /\b(absolute|fixed)\b/.test(className) ? '' : 'relative';

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      {...rest}
      className={`group ${position} flex shrink-0 cursor-pointer touch-none select-none items-center justify-center rounded-full border-2 transition-transform duration-100 active:scale-[0.92] disabled:cursor-default disabled:opacity-40 ${s.box} ${t.ring} ${t.glow} ${
        active ? t.on : t.idle
      } ${attention ? 'animate-attention' : ''} ${className}`}
    >
      {progress !== undefined && progress > 0 && (
        <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox={`0 0 ${s.px} ${s.px}`}>
          <circle cx={s.px / 2} cy={s.px / 2} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3" />
          <circle
            cx={s.px / 2}
            cy={s.px / 2}
            r={r}
            fill="none"
            stroke={t.stroke}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - progress)}
          />
        </svg>
      )}
      <span
        className={`pointer-events-none flex flex-col items-center justify-center rounded-full border ${s.inner} ${
          active ? 'border-black/15' : 'border-white/10 bg-white/[0.04]'
        }`}
      >
        {icon}
        <span className={`mt-0.5 font-black uppercase leading-none tracking-[0.14em] ${s.label}`}>{label}</span>
      </span>
    </button>
  );
}

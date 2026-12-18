import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentType, CSSProperties, ReactNode } from 'react';
import { Check, Truck, X } from 'lucide-react';
import { R, T } from '../../lib/brand';

type IconType = ComponentType<{
  size?: number;
  color?: string;
  style?: CSSProperties;
  className?: string;
}>;

/* ───────────── Estilos e animações partilhadas ───────────── */

export const FreightUIStyles = () => (
  <style>{`
    @keyframes fuSpin { to { transform: rotate(360deg) } }
    @keyframes fuIn { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
    @keyframes fuReveal { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
    @keyframes fuFill { from { transform: scaleX(0) } to { transform: scaleX(1) } }
    @keyframes fuPop { 0% { transform: scale(0) } 60% { transform: scale(1.25) } 100% { transform: scale(1) } }
    @keyframes fuRing { 0% { box-shadow: 0 0 0 0 rgba(8,128,60,.45) } 70% { box-shadow: 0 0 0 10px rgba(8,128,60,0) } 100% { box-shadow: 0 0 0 0 rgba(8,128,60,0) } }
    @keyframes fuDot { 0%,100% { opacity: 1; transform: scale(1) } 50% { opacity: .4; transform: scale(1.5) } }
    @keyframes fuShimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
    @keyframes fuFade { from { opacity: 0 } to { opacity: 1 } }
    @keyframes fuSheetUp { from { transform: translateY(40px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
    .fu-spin { animation: fuSpin .9s linear infinite; }
    .fu-reveal { animation: fuReveal .3s ease-out both; }
    .fu-fill { transform-origin: left; animation: fuFill .9s cubic-bezier(.2,.7,.2,1) .2s both; }
    .fu-pop { animation: fuPop .45s ease-out both; }
    .fu-ring { animation: fuRing 1.8s ease-out infinite; }
    .fu-dot { animation: fuDot 1.4s ease-in-out infinite; }
    .fu-skel { background: linear-gradient(90deg,#fff 25%,rgba(8,128,60,.08) 50%,#fff 75%); background-size: 200% 100%; animation: fuShimmer 1.4s linear infinite; }
    .fu-card { transition: transform .2s ease, box-shadow .2s ease; }
    .fu-card:hover { transform: translateY(-2px); box-shadow: 0 10px 28px rgba(8,128,60,.10); }
    .fu-press { transition: transform .15s ease, filter .15s ease, background .25s ease, color .25s ease, opacity .2s ease, border-color .2s ease; }
    .fu-press:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(.96); }
    .fu-press:active:not(:disabled) { transform: scale(.97); }
    .fu-sheet-wrap { position: fixed; inset: 0; display: flex; align-items: flex-end; justify-content: center; background: rgba(22,35,28,.5); animation: fuFade .2s ease both; }
    .fu-sheet { width: min(100%, 640px); max-height: 92vh; display: flex; flex-direction: column; background: ${T.white}; border-radius: 24px 24px 0 0; box-shadow: 0 -12px 48px rgba(0,0,0,.2); animation: fuSheetUp .32s cubic-bezier(.2,.8,.2,1) both; outline: none; }
    .fu-sheet-body { overflow-y: auto; padding: 4px 20px 20px; display: flex; flex-direction: column; gap: 14px; -webkit-overflow-scrolling: touch; }
    .fu-sheet-foot { padding: 12px 20px calc(14px + env(safe-area-inset-bottom, 0px)); display: flex; gap: 10px; border-top: 1px solid ${T.rule}; background: ${T.white}; }
    .fu-field { width: 100%; min-height: 48px; border-radius: ${R.md}px; border: 2px solid transparent; padding: 0 14px; font-family: inherit; font-size: 16px; background: ${T.g50}; color: ${T.ink}; box-sizing: border-box; transition: border-color .2s ease, background .2s ease; }
    .fu-field:focus { border-color: ${T.g600}; outline: none; }
    .fu-area { height: auto; min-height: 84px; padding: 12px 14px; resize: vertical; }
    .fu-label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 700; color: ${T.ink}; }
    .fu-hint { font-size: 12.5px; font-weight: 500; color: ${T.mid}; line-height: 1.5; }
    .fu-hide-sm { display: inline; }
    .fu-scroll-x { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .fu-scroll-x::-webkit-scrollbar { display: none; }
    button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, [role="dialog"]:focus-visible { outline: 3px solid #08803C; outline-offset: 2px; }
    @media (min-width: 720px) {
      .fu-sheet-wrap { align-items: center; padding: 24px; }
      .fu-sheet { border-radius: 24px; max-height: 88vh; }
    }
    @media (max-width: 480px) { .fu-hide-sm { display: none; } }
    @media (prefers-reduced-motion: reduce) {
      * { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
      .fu-card:hover, .fu-press:hover:not(:disabled) { transform: none; }
    }
  `}</style>
);

/* ───────────── Botões, etiquetas e avisos ───────────── */

type BtnVariant = 'primary' | 'soft' | 'outline' | 'danger' | 'ghost';

export const Btn = ({
  children,
  onClick,
  disabled,
  loading,
  icon,
  variant = 'primary',
  block,
  type = 'button',
  form,
  label,
}: {
  children?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  variant?: BtnVariant;
  block?: boolean;
  type?: 'button' | 'submit';
  form?: string;
  label?: string;
}) => {
  const palette: Record<BtnVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: T.g600, fg: T.white, border: 'transparent' },
    soft: { bg: T.g50, fg: T.g900, border: 'transparent' },
    outline: { bg: T.white, fg: T.g600, border: T.g600 },
    danger: { bg: T.dangerBg, fg: T.danger, border: 'transparent' },
    ghost: { bg: 'transparent', fg: T.g600, border: 'transparent' },
  };
  const p = palette[variant];
  return (
    <button
      type={type}
      form={form}
      className="fu-press"
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={label}
      aria-busy={loading || undefined}
      style={{
        minHeight: 48,
        padding: '0 18px',
        borderRadius: R.md,
        border: `1.5px solid ${p.border}`,
        background: p.bg,
        color: p.fg,
        fontFamily: 'inherit',
        fontSize: 14.5,
        fontWeight: variant === 'primary' ? 800 : 700,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        width: block ? '100%' : undefined,
        cursor: disabled ? 'not-allowed' : loading ? 'wait' : 'pointer',
        opacity: disabled && !loading ? 0.55 : 1,
      }}
    >
      {loading ? (
        <span
          className="fu-spin"
          aria-hidden="true"
          style={{
            width: 16,
            height: 16,
            borderRadius: '50%',
            border: '2px solid currentColor',
            borderTopColor: 'transparent',
          }}
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
};

export const IconBtn = ({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
  disabled?: boolean;
}) => (
  <button
    type="button"
    className="fu-press"
    aria-label={label}
    onClick={onClick}
    disabled={disabled}
    style={{
      width: 44,
      height: 44,
      borderRadius: R.md,
      border: 0,
      background: T.g50,
      color: T.g900,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: disabled ? 'wait' : 'pointer',
      flexShrink: 0,
    }}
  >
    {children}
  </button>
);

export const Pill = ({
  children,
  tone = 'neutral',
  attention,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'strong' | 'warn' | 'error';
  attention?: boolean;
}) => {
  const palette = {
    neutral: { bg: T.g50, fg: T.g900 },
    strong: { bg: T.g600, fg: T.white },
    warn: { bg: '#FFF6E0', fg: '#7A4A06' },
    error: { bg: '#FDECE8', fg: '#B8341E' },
  }[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        minHeight: 28,
        padding: '0 12px',
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 700,
        background: palette.bg,
        color: palette.fg,
        transition: 'background .3s ease, color .3s ease',
      }}
    >
      {attention && (
        <span
          className="fu-dot"
          aria-hidden="true"
          style={{ width: 8, height: 8, borderRadius: '50%', background: '#E8A317', flexShrink: 0 }}
        />
      )}
      {children}
    </span>
  );
};

export const Chip = ({
  children,
  icon,
  tone = 'neutral',
  active,
  onClick,
}: {
  children: ReactNode;
  icon?: ReactNode;
  tone?: 'neutral' | 'warn';
  active?: boolean;
  onClick?: () => void;
}) => {
  const style: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    padding: '0 12px',
    borderRadius: 999,
    border: 0,
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 700,
    whiteSpace: 'nowrap',
    flexShrink: 0,
    background: active ? T.g600 : tone === 'warn' ? '#FFF6E0' : T.g50,
    color: active ? T.white : tone === 'warn' ? '#7A4A06' : T.g900,
  };
  return onClick ? (
    <button
      type="button"
      className="fu-press"
      aria-pressed={active}
      onClick={onClick}
      style={{ ...style, cursor: 'pointer' }}
    >
      {icon}
      {children}
    </button>
  ) : (
    <span style={style}>
      {icon}
      {children}
    </span>
  );
};

export const Notice = ({
  icon: Icon,
  tone = 'neutral',
  children,
}: {
  icon?: IconType;
  tone?: 'neutral' | 'warn' | 'ok' | 'error';
  children: ReactNode;
}) => {
  const palette = {
    neutral: { bg: T.g50, fg: T.mid, icon: T.g600 },
    ok: { bg: T.g50, fg: T.g900, icon: T.g600 },
    warn: { bg: '#FFF6E0', fg: '#7A4A06', icon: '#7A4A06' },
    error: { bg: '#FDECE8', fg: '#B8341E', icon: '#B8341E' },
  }[tone];
  return (
    <div
      className="fu-reveal"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        padding: '12px 14px',
        borderRadius: R.md,
        background: palette.bg,
        color: palette.fg,
        fontSize: 13.5,
        lineHeight: 1.55,
        fontWeight: tone === 'neutral' ? 500 : 600,
      }}
    >
      {Icon && (
        <Icon
          size={17}
          color={palette.icon}
          className={tone === 'ok' ? 'fu-pop' : undefined}
          style={{ marginTop: 2, flexShrink: 0 }}
        />
      )}
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  );
};

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <label className="fu-label">
    <span>{label}</span>
    {children}
    {hint && <span className="fu-hint">{hint}</span>}
  </label>
);

export const Tile = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: 'warn';
}) => (
  <div
    style={{
      background: tone === 'warn' ? '#FFF6E0' : T.g50,
      borderRadius: R.md,
      padding: '10px 12px',
      minWidth: 0,
    }}
  >
    <p
      style={{
        margin: 0,
        fontSize: 12.5,
        color: tone === 'warn' ? '#7A4A06' : T.mid,
        fontWeight: 600,
      }}
    >
      {label}
    </p>
    <p
      style={{
        margin: '3px 0 0',
        fontSize: 15,
        fontWeight: 800,
        color: tone === 'warn' ? '#7A4A06' : T.ink,
        wordBreak: 'break-word',
      }}
    >
      {value}
    </p>
  </div>
);

export const Skeleton = ({ h, w = '100%' }: { h: number; w?: number | string }) => (
  <div className="fu-skel" style={{ height: h, width: w, borderRadius: R.md }} />
);

/* Número que sobe até ao valor final */
export const CountUp = ({ value }: { value: number }) => {
  const [shown, setShown] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      fromRef.current = value;
      setShown(value);
      return;
    }
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 600);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + (value - from) * eased);
      fromRef.current = current;
      setShown(current);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
};

/* ───────────── Selector em segmentos com indicador deslizante ───────────── */

export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.key === value)
  );
  return (
    <div
      role="tablist"
      aria-label={label}
      style={{
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        background: T.white,
        borderRadius: R.md,
        padding: 4,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 4,
          bottom: 4,
          left: 4,
          width: `calc((100% - 8px) / ${options.length})`,
          borderRadius: R.md - 2,
          background: T.g600,
          transform: `translateX(${index * 100}%)`,
          transition: 'transform .3s cubic-bezier(.3,.8,.3,1)',
        }}
      />
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.key)}
            style={{
              position: 'relative',
              zIndex: 1,
              minHeight: 46,
              border: 0,
              background: 'transparent',
              fontFamily: 'inherit',
              fontSize: 14,
              fontWeight: 800,
              color: active ? T.white : T.ink,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              transition: 'color .25s ease',
            }}
          >
            {option.label}
            {option.count != null && (
              <span
                style={{
                  minWidth: 22,
                  height: 22,
                  padding: '0 6px',
                  borderRadius: 11,
                  fontSize: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: active ? 'rgba(255,255,255,.22)' : T.g50,
                  color: active ? T.white : T.g600,
                }}
              >
                <CountUp value={option.count} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── Percurso: recolha → entrega ───────────── */

export const RouteLine = ({ origin, destination }: { origin: string; destination: string }) => (
  <div style={{ position: 'relative', display: 'grid', gap: 14, paddingLeft: 26 }}>
    <span
      aria-hidden="true"
      style={{
        position: 'absolute',
        left: 7,
        top: 12,
        bottom: 12,
        borderLeft: `2px dashed ${T.g600}55`,
      }}
    />
    <div style={{ position: 'relative', minWidth: 0 }}>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: -26,
          top: 3,
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: T.white,
          border: `4px solid ${T.g600}`,
          boxSizing: 'border-box',
        }}
      />
      <p style={{ margin: 0, fontSize: 12, color: T.mid, fontWeight: 600 }}>Recolha</p>
      <p
        style={{
          margin: '1px 0 0',
          fontSize: 14.5,
          fontWeight: 800,
          color: T.ink,
          overflowWrap: 'anywhere',
        }}
      >
        {origin}
      </p>
    </div>
    <div style={{ position: 'relative', minWidth: 0 }}>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: -26,
          top: 3,
          width: 16,
          height: 16,
          borderRadius: 4,
          background: T.ink,
        }}
      />
      <p style={{ margin: 0, fontSize: 12, color: T.mid, fontWeight: 600 }}>Entrega</p>
      <p
        style={{
          margin: '1px 0 0',
          fontSize: 14.5,
          fontWeight: 800,
          color: T.ink,
          overflowWrap: 'anywhere',
        }}
      >
        {destination}
      </p>
    </div>
  </div>
);

/* ───────────── Progresso da viagem ───────────── */

export const StatusRail = ({ steps, current }: { steps: string[]; current: number }) => {
  const last = steps.length - 1;
  const inset = 100 / steps.length / 2;
  return (
    <ol
      aria-label="Progresso da carga"
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 13,
          left: `${inset}%`,
          right: `${inset}%`,
          height: 4,
          borderRadius: 2,
          background: 'rgba(8,128,60,.14)',
        }}
      />
      <span
        aria-hidden="true"
        className="fu-fill"
        style={{
          position: 'absolute',
          top: 13,
          left: `${inset}%`,
          width: `${(Math.max(current, 0) / last) * (100 - inset * 2)}%`,
          height: 4,
          borderRadius: 2,
          background: T.g600,
        }}
      />
      {steps.map((label, i) => {
        const done = i < current || (i === current && i === last);
        const here = i === current && !done;
        return (
          <li
            key={label}
            aria-current={here ? 'step' : undefined}
            style={{
              position: 'relative',
              zIndex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              className={done ? 'fu-pop' : here ? 'fu-ring' : undefined}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: done || here ? T.g600 : T.white,
                boxShadow: done || here ? 'none' : 'inset 0 0 0 2px rgba(8,128,60,.14)',
                color: T.white,
                animationDelay: done ? `${0.2 + i * 0.1}s` : undefined,
              }}
            >
              {done ? (
                <Check size={15} strokeWidth={3} aria-hidden="true" />
              ) : here ? (
                <Truck size={15} aria-hidden="true" />
              ) : null}
            </span>
            <span
              style={{
                fontSize: 12,
                fontWeight: done || here ? 700 : 500,
                color: done || here ? T.ink : T.mid,
                textAlign: 'center',
              }}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

/* ───────────── Sheet (painel que sobe do fundo) ───────────── */

let sheetLocks = 0;
const sheetStack: string[] = [];

export const Sheet = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  locked,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  locked?: boolean;
}) => {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const startY = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);

  useEffect(() => {
    if (!open) return;
    sheetStack.push(id);
    sheetLocks += 1;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !locked && sheetStack[sheetStack.length - 1] === id)
        closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      sheetStack.splice(sheetStack.indexOf(id), 1);
      sheetLocks -= 1;
      if (sheetLocks <= 0) {
        sheetLocks = 0;
        document.body.style.overflow = '';
      }
    };
  }, [open, locked, id]);

  if (!open) return null;
  return (
    <div
      className="fu-sheet-wrap"
      style={{ zIndex: 80 + sheetStack.indexOf(id) }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !locked) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="fu-sheet"
        style={{
          transform: drag ? `translateY(${drag}px)` : undefined,
          transition: startY.current == null ? 'transform .2s ease' : 'none',
        }}
      >
        <div
          aria-hidden="true"
          onPointerDown={(event) => {
            startY.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (startY.current != null) setDrag(Math.max(0, event.clientY - startY.current));
          }}
          onPointerUp={() => {
            const shouldClose = drag > 110 && !locked;
            startY.current = null;
            setDrag(0);
            if (shouldClose) onClose();
          }}
          style={{
            padding: '10px 0 4px',
            display: 'flex',
            justifyContent: 'center',
            touchAction: 'none',
            cursor: 'grab',
          }}
        >
          <span style={{ width: 44, height: 5, borderRadius: 3, background: T.rule }} />
        </div>
        <div
          style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '6px 20px 10px' }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              id={`${id}-title`}
              style={{
                margin: 0,
                fontSize: 19,
                fontWeight: 800,
                color: T.ink,
                letterSpacing: '-0.02em',
              }}
            >
              {title}
            </h2>
            {subtitle && (
              <p style={{ margin: '4px 0 0', fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>
                {subtitle}
              </p>
            )}
          </div>
          <IconBtn label="Fechar" onClick={onClose} disabled={locked}>
            <X size={18} aria-hidden="true" />
          </IconBtn>
        </div>
        <div className="fu-sheet-body">{children}</div>
        {footer && <div className="fu-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
};

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  MapPin,
  Package,
  RadioTower,
  RefreshCw,
  Search,
  Truck,
  Weight,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { FONT, R, T } from '../lib/brand';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import type { Database } from '../integrations/supabase/types';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import BuyerFreightTracking from '../components/BuyerFreightTracking';
import { FreightDeliveryEvidenceDialog } from '../components/freight/FreightDeliveryEvidenceDialog';
import DriverFreightCalendar from '../components/freight/DriverFreightCalendar';
import { LiveTicket, GpsPanel, MapFrame } from '../components/LiveTicket';
import { toast } from 'sonner';
import { calculateFreightRoute } from '../lib/freightGeo';
import { geocodeAngolaLocation } from '../features/maps/geocodingService';
import { useNavigate } from 'react-router-dom';
import {
  enqueueFreightLocationSample,
  flushFreightLocationQueue,
} from '../lib/freightLocationOutbox';

type IconType = LucideIcon;

/* Constantes fixas da marca (T.gold/TOMATO_TEXT não têm os valores esperados) */
const BTN = 10;
const AMBER = '#F2A030';
const AMBER_TEXT = '#7A4A06';
const AMBER_SOFT = '#FDF0DC';
const TOMATO = '#E5482F';
const TOMATO_TEXT = '#B8341E';
const TOMATO_SOFT = '#FBE9E5';

/* ───────────── Estilos e animações partilhadas ───────────── */

export const FreightUIStyles = () => (
  <style>{`
    @keyframes fuSpin { to { transform: rotate(360deg) } }
    @keyframes fuIn { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
    @keyframes fuReveal { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
    @keyframes fuFill { from { transform: scaleX(0) } to { transform: scaleX(1) } }
    @keyframes fuPop { 0% { transform: scale(0) } 60% { transform: scale(1.25) } 100% { transform: scale(1) } }
    @keyframes fuRing { 0% { outline: 2px solid color-mix(in srgb, ${T.g600} 45%, transparent); outline-offset: 0 } 100% { outline: 2px solid color-mix(in srgb, ${T.g600} 0%, transparent); outline-offset: 9px } }
    @keyframes fuDot { 0%,100% { opacity: 1; transform: scale(1) } 50% { opacity: .4; transform: scale(1.5) } }
    @keyframes fuShimmer { 0%,100% { opacity: 1 } 50% { opacity: .55 } }
    @keyframes fuFade { from { opacity: 0 } to { opacity: 1 } }
    @keyframes fuFadeOut { from { opacity: 1 } to { opacity: 0 } }
    @keyframes fuSheetUp { from { transform: translateY(40px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
    @keyframes fuSheetDown { from { transform: translateY(0); opacity: 1 } to { transform: translateY(100%); opacity: 1 } }
    .fu-spin { animation: fuSpin .9s linear infinite; }
    .fu-reveal { animation: fuReveal .3s ease-out both; }
    .fu-fill { transform-origin: left; animation: fuFill .9s cubic-bezier(.2,.7,.2,1) .2s both; }
    .fu-pop { animation: fuPop .45s ease-out both; }
    .fu-ring { animation: fuRing 1.8s ease-out infinite; }
    .fu-dot { animation: fuDot 1.4s ease-in-out infinite; }
    .fu-live-indicator { color: ${TOMATO}; animation: fuDot 1.1s ease-in-out infinite; }
    .fu-skel { background: ${T.g50}; animation: fuShimmer 1.4s ease-in-out infinite; }
    .fu-card { transition: background .2s ease; }
    .fu-card:hover { background: ${T.g50}; }
    .fu-press { transition: transform .15s ease, filter .15s ease, background .25s ease, color .25s ease, opacity .2s ease; }
    .fu-press:hover:not(:disabled) { filter: brightness(.96); }
    .fu-press:active:not(:disabled) { transform: scale(.97); }
    .fu-sheet-wrap { position: fixed; inset: 0; display: flex; align-items: flex-end; justify-content: center; background: color-mix(in srgb, ${T.ink} 50%, transparent); animation: fuFade .2s ease both; }
    .fu-sheet { width: min(100%, 640px); min-width: 0; min-height: 0; max-height: 92vh; display: flex; flex-direction: column; background: ${T.white}; border-radius: ${R.md}px ${R.md}px 0 0; animation: fuSheetUp .32s cubic-bezier(.2,.8,.2,1) both; outline: none; }
    .fu-sheet-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 20px 20px; display: flex; flex-direction: column; gap: 14px; -webkit-overflow-scrolling: touch; }
    .fu-sheet-foot { padding: 12px 20px calc(14px + env(safe-area-inset-bottom, 0px)); display: flex; gap: 10px; background: ${T.canvas}; }
    .fu-field { width: 100%; min-height: 48px; border-radius: ${BTN}px; border: 0; padding: 0 14px; font-family: ${FONT}; font-size: 16px; background: ${T.g50}; color: ${T.ink}; box-sizing: border-box; transition: background .2s ease; }
    .fu-field:focus { outline: 2px solid ${T.g600}; outline-offset: 0; }
    .fu-area { height: auto; min-height: 84px; padding: 12px 14px; resize: vertical; }
    .fu-label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 700; color: ${T.ink}; }
    .fu-hint { font-size: 12.5px; font-weight: 500; color: ${T.mid}; line-height: 1.5; }
    .fu-hide-sm { display: inline; }
    .fu-scroll-x { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .fu-scroll-x::-webkit-scrollbar { display: none; }
    button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, [role="dialog"]:focus-visible { outline: 2px solid ${T.g600}; outline-offset: 2px; box-shadow: none; }
    @media (min-width: 720px) {
      .fu-sheet-wrap { align-items: center; padding: 24px; }
      .fu-sheet { border-radius: ${R.md}px; max-height: 88vh; }
    }
    .fu-sheet-wrap-bottom { align-items: flex-end; padding: 0; }
    .fu-sheet-wrap-exit { animation: fuFadeOut .22s ease-in both; }
    .fu-sheet-bottom { width: min(100%, 760px); max-height: min(88dvh, 760px); padding-bottom: env(safe-area-inset-bottom, 0px); border-radius: ${R.md}px ${R.md}px 0 0; background: ${T.canvas}; }
    .fu-sheet-wrap-bottom-expanded { background: transparent; }
    .fu-sheet-bottom-expanded { width: 100%; height: 100dvh; max-height: 100dvh; border-radius: 0; }
    .fu-sheet-exit { animation: fuSheetDown .22s cubic-bezier(.4, 0, 1, 1) both; }
    .fu-sheet-body .lt-map, .fu-sheet-body .lt-map-inner, .fu-sheet-body .lt-map-inner > * { min-height: clamp(340px, 58dvh, 560px); }
    .fu-sheet-body .lt-map { flex-shrink: 0; }
    @media (max-width: 480px) { .fu-hide-sm { display: none; } }
    @media (prefers-reduced-motion: reduce) {
      * { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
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
  const palette: Record<BtnVariant, { bg: string; fg: string }> = {
    primary: { bg: T.g600, fg: T.white },
    soft: { bg: T.g50, fg: T.g900 },
    outline: { bg: T.g50, fg: T.g600 },
    danger: { bg: TOMATO_SOFT, fg: TOMATO_TEXT },
    ghost: { bg: 'transparent', fg: T.g600 },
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
        borderRadius: BTN,
        border: 0,
        background: p.bg,
        color: p.fg,
        fontFamily: FONT,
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
      borderRadius: BTN,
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
    warn: { bg: AMBER_SOFT, fg: AMBER_TEXT },
    error: { bg: TOMATO_SOFT, fg: TOMATO_TEXT },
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
          style={{ width: 8, height: 8, borderRadius: '50%', background: AMBER, flexShrink: 0 }}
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
    background: active ? T.g600 : tone === 'warn' ? AMBER_SOFT : T.g50,
    color: active ? T.white : tone === 'warn' ? AMBER_TEXT : T.g900,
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
    warn: { bg: AMBER_SOFT, fg: AMBER_TEXT, icon: AMBER_TEXT },
    error: { bg: TOMATO_SOFT, fg: TOMATO_TEXT, icon: TOMATO_TEXT },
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
      background: tone === 'warn' ? AMBER_SOFT : T.g50,
      borderRadius: R.md,
      padding: '10px 12px',
      minWidth: 0,
    }}
  >
    <p
      style={{
        margin: 0,
        fontSize: 12.5,
        color: tone === 'warn' ? AMBER_TEXT : T.mid,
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
        color: tone === 'warn' ? AMBER_TEXT : T.ink,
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
                  background: active ? `color-mix(in srgb, ${T.white} 22%, transparent)` : T.g50,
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
          background: T.g600,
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
          background: `color-mix(in srgb, ${T.g600} 14%, transparent)`,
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
                background: done || here ? T.g600 : T.g100,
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
  bottom = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  locked?: boolean;
  bottom?: boolean;
}) => {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [renderOpen, setRenderOpen] = useState(open);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const startY = useRef<number | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (open) {
      setRenderOpen(true);
      setClosing(false);
      setExpanded(false);
      return;
    }
    if (!renderOpen) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRenderOpen(false);
      setClosing(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, renderOpen]);

  useEffect(() => {
    if (!renderOpen) return;
    sheetStack.push(id);
    sheetLocks += 1;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !locked &&
        !closingRef.current &&
        sheetStack[sheetStack.length - 1] === id
      )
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
  }, [renderOpen, locked, id]);

  if (!renderOpen) return null;
  const finishDrag = (clientY: number) => {
    if (startY.current == null) return;
    const delta = clientY - startY.current;
    startY.current = null;
    setDrag(0);
    if (!bottom) {
      if (delta > 110 && !locked) onClose();
      return;
    }
    if (delta < -70) setExpanded(true);
    else if (delta > 90) {
      if (expanded) setExpanded(false);
      else if (!locked) onClose();
    }
  };
  return (
    <div
      className={`fu-sheet-wrap${bottom ? ' fu-sheet-wrap-bottom' : ''}${bottom && expanded ? ' fu-sheet-wrap-bottom-expanded' : ''}${closing ? ' fu-sheet-wrap-exit' : ''}`}
      style={{ zIndex: 80 + sheetStack.indexOf(id) }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked && !closing) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className={`fu-sheet${bottom ? ' fu-sheet-bottom' : ''}${bottom && expanded ? ' fu-sheet-bottom-expanded' : ''}${closing ? ' fu-sheet-exit' : ''}`}
        style={{
          transform: drag
            ? `translateY(${bottom ? Math.max(-180, Math.min(180, drag)) : Math.max(0, drag)}px)`
            : undefined,
          transition:
            startY.current == null && !closing
              ? 'transform .2s ease, height .25s ease, max-height .25s ease, width .25s ease, border-radius .25s ease'
              : 'none',
        }}
      >
        <div
          role={bottom ? 'button' : undefined}
          tabIndex={bottom ? 0 : undefined}
          aria-label={bottom ? 'Puxar para expandir ou recolher o acompanhamento' : undefined}
          aria-expanded={bottom ? expanded : undefined}
          onClick={() => {
            if (dragged.current) {
              dragged.current = false;
              return;
            }
            if (bottom) setExpanded((current) => !current);
          }}
          onKeyDown={(event) => {
            if (bottom && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              setExpanded((current) => !current);
            }
          }}
          onPointerDown={(event) => {
            startY.current = event.clientY;
            dragged.current = false;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (startY.current == null) return;
            const delta = event.clientY - startY.current;
            if (Math.abs(delta) > 8) dragged.current = true;
            setDrag(bottom ? Math.max(-180, Math.min(180, delta)) : Math.max(0, delta));
          }}
          onPointerUp={(event) => finishDrag(event.clientY)}
          onPointerCancel={() => {
            startY.current = null;
            setDrag(0);
            dragged.current = false;
          }}
          style={{
            padding: '10px 0 4px',
            display: 'flex',
            justifyContent: 'center',
            touchAction: 'none',
            cursor: 'grab',
          }}
        >
          <span
            aria-hidden="true"
            style={{ width: 44, height: 5, borderRadius: 3, background: T.rule }}
          />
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
                overflowWrap: 'anywhere',
              }}
            >
              {title}
            </h2>
            {subtitle && (
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: 13.5,
                  color: T.mid,
                  lineHeight: 1.5,
                  overflowWrap: 'anywhere',
                }}
              >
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

type FreightLoad = Pick<
  Database['public']['Tables']['freight_loads']['Row'],
  | 'id'
  | 'product_name'
  | 'weight_kg'
  | 'origin_label'
  | 'destination_label'
  | 'pickup_date'
  | 'pickup_window_start'
  | 'pickup_window_end'
  | 'offered_price'
  | 'currency'
  | 'status'
  | 'route_distance_km'
  | 'route_duration_minutes'
  | 'driver_id'
  | 'expected_arrival_at'
  | 'origin_lat'
  | 'origin_lng'
  | 'destination_lat'
  | 'destination_lng'
  | 'supplier_handover_confirmed_at'
  | 'driver_pickup_confirmed_at'
  | 'driver_delivery_confirmed_at'
  | 'buyer_receipt_confirmed_at'
>;

type DriverVehicle = Pick<
  Database['public']['Tables']['driver_vehicles']['Row'],
  | 'id'
  | 'vehicle_type'
  | 'make'
  | 'model'
  | 'plate_number'
  | 'capacity_kg'
  | 'is_active'
  | 'verification_status'
  | 'brakes_ok'
  | 'tires_ok'
  | 'lights_ok'
  | 'body_condition'
  | 'inspection_valid_until'
  | 'insurance_valid_until'
  | 'maintenance_valid_until'
>;

type DriverProposal = {
  id: string;
  freight_load_id: string;
  driver_id: string;
  price: number;
  currency: string;
  status: string;
  product_name: string;
  weight_kg: number;
  origin_label: string;
  destination_label: string;
  route_duration_minutes: number | null;
  pickup_window_start: string | null;
  pickup_window_end: string | null;
};

type LoadTab = 'available' | 'mine';

const loadFields =
  'id,product_name,weight_kg,origin_label,destination_label,pickup_date,pickup_window_start,pickup_window_end,expected_arrival_at,origin_lat,origin_lng,destination_lat,destination_lng,offered_price,currency,status,route_distance_km,route_duration_minutes,driver_id,supplier_handover_confirmed_at,driver_pickup_confirmed_at,driver_delivery_confirmed_at,buyer_receipt_confirmed_at' as const;

const localDateKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Luanda' }).format(new Date());

const toLuandaDateTimeInput = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Luanda',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const part = (name: string) => parts.find((item) => item.type === name)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
};

const fromLuandaDateTimeInput = (value: string) => {
  if (!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(value)) {
    throw new Error('Define uma janela de recolha válida.');
  }
  return new Date(`${value}:00+01:00`).toISOString();
};

const formatLoadDate = (value: string | null) => {
  if (!value) return 'A combinar';
  const date = new Date(value.length === 10 ? `${value}T12:00:00+01:00` : value);
  if (Number.isNaN(date.getTime())) return 'A combinar';
  return new Intl.DateTimeFormat('pt-AO', {
    timeZone: 'Africa/Luanda',
    dateStyle: 'medium',
    timeStyle: value.length === 10 ? undefined : 'short',
  }).format(date);
};

const formatLoadPrice = (amount: number | null, currency: string) =>
  amount == null
    ? 'Valor a confirmar'
    : `${new Intl.NumberFormat('pt-AO', { maximumFractionDigits: 0 }).format(amount)} ${currency || 'Kz'}`;

const loadStatusLabel: Record<string, string> = {
  accepted: 'Motorista atribuído',
  at_pickup: 'No local de recolha',
  in_transit: 'Em trânsito',
  delivered: 'Entregue',
};

const isVehicleEligible = (vehicle: DriverVehicle, load: FreightLoad, today: string) =>
  vehicle.is_active &&
  vehicle.verification_status === 'approved' &&
  vehicle.capacity_kg >= Number(load.weight_kg) &&
  vehicle.brakes_ok &&
  vehicle.tires_ok &&
  vehicle.lights_ok &&
  vehicle.body_condition !== 'needs_attention' &&
  Boolean(vehicle.maintenance_valid_until && vehicle.maintenance_valid_until >= today) &&
  Boolean(vehicle.inspection_valid_until && vehicle.inspection_valid_until >= today) &&
  Boolean(vehicle.insurance_valid_until && vehicle.insurance_valid_until >= today);

function DriverLiveLocation({ load }: { load: FreightLoad }) {
  const canShare =
    load.status === 'in_transit' &&
    Boolean(load.supplier_handover_confirmed_at) &&
    Boolean(load.driver_pickup_confirmed_at) &&
    !load.driver_delivery_confirmed_at;
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [lastSharedAt, setLastSharedAt] = useState<string | null>(null);
  const lastQueuedAt = useRef(0);

  useEffect(() => {
    if (!sharing || !canShare) return;
    if (!navigator.geolocation) {
      setShareError('Este dispositivo não disponibiliza localização GPS.');
      setSharing(false);
      return;
    }

    let active = true;
    const reportError = (cause: unknown) => {
      if (!active) return;
      const message =
        cause instanceof Error ? cause.message : 'Não foi possível sincronizar a posição GPS.';
      console.error('[ProximasCargas] Falha ao partilhar localização:', cause);
      setShareError(message);
    };
    const syncQueuedLocations = async () => {
      const result = await flushFreightLocationQueue(load.id);
      if (!active) return;
      if (result.error) reportError(result.error);
      else setShareError(null);
    };
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastQueuedAt.current < 15000) return;
        lastQueuedAt.current = now;
        const capturedAt = Number.isFinite(position.timestamp)
          ? new Date(position.timestamp).toISOString()
          : new Date().toISOString();
        void enqueueFreightLocationSample(load.id, {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          speed_mps:
            position.coords.speed != null && Number.isFinite(position.coords.speed)
              ? position.coords.speed
              : null,
          heading_deg:
            position.coords.heading != null && Number.isFinite(position.coords.heading)
              ? position.coords.heading
              : null,
          recorded_at: capturedAt,
        })
          .then(async () => {
            if (!active) return;
            if (!navigator.onLine) {
              setShareError(
                'Posição guardada com segurança no dispositivo; aguarda ligação para sincronizar.'
              );
              return;
            }
            const result = await flushFreightLocationQueue(load.id);
            if (!active) return;
            if (result.error) reportError(result.error);
            else {
              setShareError(null);
              setLastSharedAt(capturedAt);
            }
          })
          .catch(reportError);
      },
      (error) => {
        if (!active) return;
        const message =
          error.code === error.PERMISSION_DENIED
            ? 'Permite o acesso à localização para partilhar o GPS desta carga.'
            : error.code === error.TIMEOUT
              ? 'A localização GPS demorou demasiado tempo. Tenta novamente.'
              : 'Não foi possível obter uma posição GPS neste momento.';
        setShareError(message);
        setSharing(false);
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );
    const onOnline = () => void syncQueuedLocations();
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
      window.removeEventListener('online', onOnline);
    };
  }, [canShare, load.id, sharing]);

  return (
    <GpsPanel
      canShare={canShare}
      sharing={sharing}
      onToggle={() => {
        setShareError(null);
        setSharing((current) => !current);
      }}
      error={shareError}
      lastSharedLabel={lastSharedAt ? formatLoadDate(lastSharedAt) : null}
    />
  );
}

export default function ProximasCargas() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [availableLoads, setAvailableLoads] = useState<FreightLoad[]>([]);
  const [myLoads, setMyLoads] = useState<FreightLoad[]>([]);
  const [vehicles, setVehicles] = useState<DriverVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<LoadTab>('available');
  const [query, setQuery] = useState('');
  const [liveTicketLoadId, setLiveTicketLoadId] = useState<string | null>(null);
  const [liveTicketOpen, setLiveTicketOpen] = useState(false);
  const [selectedLoad, setSelectedLoad] = useState<FreightLoad | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [proposedPrice, setProposedPrice] = useState('');
  const [pickupWindowStart, setPickupWindowStart] = useState('');
  const [pickupWindowEnd, setPickupWindowEnd] = useState('');
  const [commitmentConfirmed, setCommitmentConfirmed] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [driverProposals, setDriverProposals] = useState<DriverProposal[]>([]);
  const [transitioningLoadId, setTransitioningLoadId] = useState<string | null>(null);
  const [deliveryEvidenceLoadId, setDeliveryEvidenceLoadId] = useState<string | null>(null);

  const fetchLoads = useCallback(
    async (silent = false) => {
      if (!user?.id) {
        setLoading(false);
        setError('Inicia sessão para consultar as cargas disponíveis.');
        return;
      }

      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [availableResult, mineResult, vehicleResult, proposalResult] = await Promise.all([
          (supabase as any)
            .from('driver_available_freight_loads')
            .select(loadFields)
            .is('driver_id', null)
            .in('status', ['available', 'open', 'agendado'])
            .order('pickup_window_start', { ascending: true, nullsFirst: false })
            .limit(100),
          supabase
            .from('driver_freight_loads')
            .select(loadFields)
            .eq('driver_id', user.id)
            .in('status', ['accepted', 'at_pickup', 'in_transit', 'delivered'])
            .order('pickup_window_start', { ascending: true, nullsFirst: false })
            .limit(100),
          supabase
            .from('driver_vehicles')
            .select(
              'id,vehicle_type,make,model,plate_number,capacity_kg,is_active,verification_status,brakes_ok,tires_ok,lights_ok,body_condition,inspection_valid_until,insurance_valid_until,maintenance_valid_until'
            )
            .eq('driver_id', user.id)
            .order('created_at', { ascending: false }),
          (supabase as any).rpc('get_my_freight_proposals_with_schedule'),
        ]);

        const failures: string[] = [];
        if (availableResult.error) {
          console.error('[ProximasCargas] Falha nas cargas disponíveis:', availableResult.error);
          failures.push(`Cargas disponíveis: ${availableResult.error.message}`);
        } else {
          setAvailableLoads(availableResult.data ?? []);
        }
        if (mineResult.error) {
          console.error('[ProximasCargas] Falha nas cargas atribuídas:', mineResult.error);
          failures.push(`As minhas cargas: ${mineResult.error.message}`);
        } else {
          setMyLoads(mineResult.data ?? []);
        }
        if (vehicleResult.error) {
          console.error('[ProximasCargas] Falha nos veículos do motorista:', vehicleResult.error);
          failures.push(`Veículos: ${vehicleResult.error.message}`);
        } else {
          setVehicles(vehicleResult.data ?? []);
        }
        if (proposalResult.error) {
          console.error('[ProximasCargas] Falha nas propostas do motorista:', proposalResult.error);
          failures.push(`Propostas: ${proposalResult.error.message}`);
        } else {
          setDriverProposals((proposalResult.data ?? []) as DriverProposal[]);
        }
        setError(failures.length ? failures.join(' · ') : null);
        if (failures.length && !silent) toast.error('Alguns dados de cargas não foram carregados.');
      } catch (loadError) {
        console.error('[ProximasCargas] Falha ao carregar cargas:', loadError);
        const message =
          loadError instanceof Error ? loadError.message : 'Erro inesperado ao carregar cargas.';
        setError(message);
        toast.error('Não foi possível carregar as cargas. Tenta novamente.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    void fetchLoads();
    if (!user?.id) return;

    let refreshTimer: number | undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        void fetchLoads(true);
      }, 400);
    };
    const channel = supabase
      .channel(`driver-freight-loads:${user.id}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_loads' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'freight_load_proposals', filter: `driver_id=eq.${user.id}` }, refresh)
      .subscribe();

    return () => {
      window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [fetchLoads, user?.id]);

  const today = localDateKey();
  const eligibleVehicles = useMemo(
    () =>
      selectedLoad
        ? vehicles.filter((vehicle) => isVehicleEligible(vehicle, selectedLoad, today))
        : [],
    [selectedLoad, today, vehicles]
  );
  const selectedCalendarProposals = useMemo(
    () => driverProposals
      .filter((proposal) => ['selected', 'approved', 'legacy_assigned'].includes(proposal.status))
      .map((proposal) => ({
        id: proposal.freight_load_id,
        driver_id: proposal.driver_id,
        product_name: proposal.product_name,
        origin_label: proposal.origin_label,
        destination_label: proposal.destination_label,
        pickup_date: proposal.pickup_window_start
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Luanda' }).format(new Date(proposal.pickup_window_start))
          : null,
        pickup_window_start: proposal.pickup_window_start,
        pickup_window_end: proposal.pickup_window_end,
        route_duration_minutes: proposal.route_duration_minutes,
        status: proposal.status,
        weight_kg: Number(proposal.weight_kg),
      })),
    [driverProposals]
  );

  const visibleLoads = (tab === 'available' ? availableLoads : myLoads).filter((load) => {
    const term = query.trim().toLocaleLowerCase('pt-AO');
    return (
      !term ||
      `${load.product_name} ${load.origin_label} ${load.destination_label}`
        .toLocaleLowerCase('pt-AO')
        .includes(term)
    );
  });

  const openProposal = (load: FreightLoad) => {
    const validVehicles = vehicles.filter((vehicle) => isVehicleEligible(vehicle, load, today));
    setSelectedLoad(load);
    setSelectedVehicleId(validVehicles[0]?.id ?? '');
    setProposedPrice(load.offered_price != null ? String(load.offered_price) : '');
    const earliest = new Date(Date.now() + 60 * 60 * 1000);
    earliest.setMinutes(Math.ceil(earliest.getMinutes() / 15) * 15, 0, 0);
    setPickupWindowStart(toLuandaDateTimeInput(earliest));
    setPickupWindowEnd(toLuandaDateTimeInput(new Date(earliest.getTime() + 2 * 60 * 60 * 1000)));
    setCommitmentConfirmed(false);
  };

  const closeAcceptance = (open: boolean) => {
    if (accepting) return;
    if (!open) {
      setSelectedLoad(null);
      setSelectedVehicleId('');
      setProposedPrice('');
      setPickupWindowStart('');
      setPickupWindowEnd('');
      setCommitmentConfirmed(false);
    }
  };

  const submitProposal = async () => {
    const price = Number(proposedPrice.trim().replace(',', '.'));
    if (
      !selectedLoad || !selectedVehicleId || !commitmentConfirmed ||
      !pickupWindowStart || !pickupWindowEnd ||
      !Number.isFinite(price) || price <= 0 || accepting
    ) return;
    setAccepting(true);
    try {
      const [originGeocode, destinationGeocode] = await Promise.all([
        selectedLoad.origin_lat != null && selectedLoad.origin_lng != null
          ? Promise.resolve({ lat: String(selectedLoad.origin_lat), lon: String(selectedLoad.origin_lng) })
          : geocodeAngolaLocation(selectedLoad.origin_label),
        selectedLoad.destination_lat != null && selectedLoad.destination_lng != null
          ? Promise.resolve({ lat: String(selectedLoad.destination_lat), lon: String(selectedLoad.destination_lng) })
          : geocodeAngolaLocation(selectedLoad.destination_label),
      ]);
      const originLat = Number(originGeocode?.lat);
      const originLng = Number(originGeocode?.lon);
      const destinationLat = Number(destinationGeocode?.lat);
      const destinationLng = Number(destinationGeocode?.lon);
      const validAngolaPoint = (lat: number, lng: number) =>
        Number.isFinite(lat) && Number.isFinite(lng) &&
        lat >= -18.5 && lat <= -4.2 && lng >= 11.4 && lng <= 24.2;
      if (
        !validAngolaPoint(originLat, originLng) ||
        !validAngolaPoint(destinationLat, destinationLng)
      ) {
        throw new Error('Não foi possível confirmar a origem e o destino no mapa de Angola. Actualiza os locais da encomenda ou pede ao comprador para confirmar as coordenadas.');
      }
      const pickupStartIso = fromLuandaDateTimeInput(pickupWindowStart);
      const pickupEndIso = fromLuandaDateTimeInput(pickupWindowEnd);
      if (new Date(pickupStartIso).getTime() < Date.now() + 15 * 60 * 1000) {
        throw new Error('A recolha deve começar pelo menos 15 minutos depois da proposta.');
      }
      if (
        new Date(pickupEndIso).getTime() <= new Date(pickupStartIso).getTime() ||
        new Date(pickupEndIso).getTime() > new Date(pickupStartIso).getTime() + 4 * 60 * 60 * 1000
      ) {
        throw new Error('A janela de recolha deve terminar depois do início e não pode exceder quatro horas.');
      }

      const route = await calculateFreightRoute(
        [originLat, originLng],
        [destinationLat, destinationLng]
      );
      const { data, error: proposalError } = await (supabase as any).rpc('submit_freight_quote', {
        p_freight_load_id: selectedLoad.id,
        p_price_method: 'manual',
        p_manual_price: price,
        p_route_distance_km: route.distanceKm,
        p_route_duration_minutes: route.durationMinutes,
        p_resolved_origin_lat: originLat,
        p_resolved_origin_lng: originLng,
        p_resolved_destination_lat: destinationLat,
        p_resolved_destination_lng: destinationLng,
        p_vehicle_id: selectedVehicleId,
        p_snapped_origin_lat: route.snappedOrigin[0],
        p_snapped_origin_lng: route.snappedOrigin[1],
        p_snapped_destination_lat: route.snappedDestination[0],
        p_snapped_destination_lng: route.snappedDestination[1],
        p_pickup_window_start: pickupStartIso,
        p_pickup_window_end: pickupEndIso,
        p_driver_commitment_confirmed: true,
      });
      if (proposalError) throw proposalError;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.id || row.freight_load_id !== selectedLoad.id || row.status !== 'pending') {
        throw new Error('O servidor não confirmou a criação da proposta de transporte.');
      }
      toast.success('Proposta enviada com rota e janela de recolha validadas. A carga só será atribuída após a escolha do comprador.');
      setSelectedLoad(null);
      setSelectedVehicleId('');
      setProposedPrice('');
      setPickupWindowStart('');
      setPickupWindowEnd('');
      setCommitmentConfirmed(false);
      await fetchLoads(true);
    } catch (proposalError) {
      console.error('[ProximasCargas] Falha ao enviar proposta de transporte:', proposalError);
      const description =
        proposalError instanceof Error ? proposalError.message : 'Não foi possível enviar a proposta de transporte.';
      toast.error(description);
    } finally {
      setAccepting(false);
    }
  };

  const advanceAssignedLoad = async (load: FreightLoad, nextStatus: 'at_pickup') => {
    if (transitioningLoadId) return;
    setTransitioningLoadId(load.id);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc('advance_freight_load_status', {
        p_freight_load_id: load.id,
        p_status: nextStatus,
      });
      if (rpcError) throw rpcError;
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.status !== nextStatus) throw new Error('O servidor não confirmou a chegada ao local de recolha.');
      toast.success('Chegada ao local de recolha registada. Aguarda a nota de entrega do fornecedor.');
      await fetchLoads(true);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Não foi possível registar a chegada.');
    } finally {
      setTransitioningLoadId(null);
    }
  };

  const acknowledgeSupplierHandover = async (load: FreightLoad) => {
    if (transitioningLoadId) return;
    setTransitioningLoadId(load.id);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc('confirm_supplier_handover_receipt', {
        p_freight_load_id: load.id,
      });
      if (rpcError) throw rpcError;
      if (typeof data !== 'string' || !data) throw new Error('A recepção da carga não foi confirmada pelo servidor.');
      toast.success('Recepção da carga confirmada. O transporte foi iniciado.');
      await fetchLoads(true);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Não foi possível confirmar a recepção da carga.');
    } finally {
      setTransitioningLoadId(null);
    }
  };

  const liveTicketLoad = myLoads.find((load) => load.id === liveTicketLoadId) ?? null;

  const renderLoad = (load: FreightLoad) => {
    const isAvailable = tab === 'available';
    const isDelivered = load.status === 'delivered';
    const activeProposal = driverProposals.find(
      (proposal) => proposal.freight_load_id === load.id && proposal.driver_id === user?.id
        && ['pending', 'selected', 'approved', 'legacy_assigned'].includes(proposal.status)
    );
    const pickup = load.pickup_window_start || load.pickup_date;
    return (
      <article
        key={load.id}
        className="fu-card"
        style={{
          display: 'grid',
          gap: 16,
          padding: 18,
          borderRadius: R.md,
          background: T.white,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              aria-hidden="true"
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 42,
                height: 42,
                borderRadius: BTN,
                background: T.g50,
                color: T.g600,
                flexShrink: 0,
              }}
            >
              <Package size={19} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 16,
                  color: T.ink,
                  fontWeight: 800,
                  overflowWrap: 'anywhere',
                }}
              >
                {load.product_name}
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: T.mid }}>
                {isDelivered
                  ? load.buyer_receipt_confirmed_at
                    ? 'Entrega concluída e recebida'
                    : 'Entrega comunicada · a aguardar comprador'
                  : loadStatusLabel[load.status] || 'Carga disponível'}
              </p>
            </div>
          </div>
          {load.offered_price != null && (
            <strong style={{ color: T.g600, fontSize: 15, textAlign: 'right', flexShrink: 0 }}>
              {formatLoadPrice(load.offered_price, load.currency)}
            </strong>
          )}
        </div>

        <RouteLine origin={load.origin_label} destination={load.destination_label} />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Tile
            label="Peso"
            value={`${new Intl.NumberFormat('pt-AO').format(Number(load.weight_kg))} kg`}
          />
          <Tile label="Recolha" value={formatLoadDate(pickup)} />
          {load.route_distance_km != null && (
            <Tile label="Distância" value={`${Math.round(Number(load.route_distance_km))} km`} />
          )}
        </div>

        {isAvailable ? (
          activeProposal ? (
            <Notice tone="neutral" icon={CheckCircle2}>
              {['selected', 'approved', 'legacy_assigned'].includes(activeProposal.status)
                ? 'O comprador escolheu a tua proposta. Aguarda a confirmação do pagamento pela AgriLink antes de iniciar a recolha.'
                : `Proposta enviada: ${formatLoadPrice(activeProposal.price, activeProposal.currency)} · a aguardar decisão do comprador.`}
            </Notice>
          ) : (
            <Button
              type="button"
              className="w-full"
              onClick={() => openProposal(load)}
              aria-label={`Propor preço de transporte para ${load.product_name}`}
            >
              Propor preço de transporte <ArrowRight aria-hidden="true" />
            </Button>
          )
        ) : isDelivered ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              color: T.g600,
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>
              {load.buyer_receipt_confirmed_at
                ? 'Entrega concluída. O comprador confirmou a recepção.'
                : 'Entrega comunicada. A carga aguarda a confirmação de recepção do comprador.'}
            </span>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
            {load.status === 'accepted' && (
              <Button
                type="button"
                className="w-full min-h-12 justify-center gap-2 whitespace-normal rounded-[10px] text-center shadow-none"
                variant="outline"
                disabled={transitioningLoadId === load.id}
                onClick={() => void advanceAssignedLoad(load, 'at_pickup')}
              >
                <MapPin size={17} aria-hidden="true" />
                {transitioningLoadId === load.id ? 'A registar chegada…' : 'Cheguei ao local de recolha'}
              </Button>
            )}
            {load.status === 'at_pickup' && !load.supplier_handover_confirmed_at && (
              <Notice tone="neutral" icon={Clock3}>
                Chegada registada. Aguarda o fornecedor emitir a nota de entrega e registar a assinatura.
              </Notice>
            )}
            {load.status === 'at_pickup' && load.supplier_handover_confirmed_at && (
              <Button
                type="button"
                className="w-full min-h-12 justify-center gap-2 whitespace-normal rounded-[10px] text-center shadow-none"
                disabled={transitioningLoadId === load.id}
                onClick={() => void acknowledgeSupplierHandover(load)}
              >
                <Package size={17} aria-hidden="true" />
                {transitioningLoadId === load.id ? 'A confirmar recepção…' : 'Confirmar carga recebida e iniciar transporte'}
              </Button>
            )}
            {load.status === 'in_transit' && (
              <Button
                type="button"
                className="w-full min-h-12 justify-center gap-2 whitespace-normal rounded-[10px] text-center shadow-none"
                onClick={() => setDeliveryEvidenceLoadId(load.id)}
              >
                <CheckCircle2 size={17} aria-hidden="true" />
                Registar entrega ao comprador
              </Button>
            )}
            {activeProposal && ['approved', 'legacy_assigned'].includes(activeProposal.status) && (
              <Notice tone="ok" icon={CheckCircle2}>
                O comprador escolheu a tua proposta. Aguarda a confirmação do pagamento pela AgriLink antes de iniciar a recolha.
              </Notice>
            )}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: T.g600,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <CheckCircle2 size={17} aria-hidden="true" />A carga está associada à tua conta
            </div>
            <Button
              type="button"
              className="w-full min-h-12 justify-center gap-2 whitespace-normal rounded-[10px] text-center shadow-none"
              variant="default"
              style={{ backgroundColor: T.g900, color: T.white, border: 0, boxShadow: 'none' }}
              aria-label="Acompanhar carga em tempo real"
              aria-expanded={liveTicketLoadId === load.id && liveTicketOpen}
              onClick={() => {
                if (liveTicketLoadId === load.id && liveTicketOpen) {
                  setLiveTicketOpen(false);
                  return;
                }
                setLiveTicketLoadId(load.id);
                setLiveTicketOpen(true);
              }}
            >
              <RadioTower size={18} className="fu-live-indicator shrink-0" aria-hidden="true" />
              Acompanhar em tempo real
            </Button>
          </div>
        )}
      </article>
    );
  };

  return (
    <div style={{ minHeight: '100%', background: T.canvas, fontFamily: FONT }}>
      <FreightUIStyles />
      <main style={{ width: 'min(100% - 32px, 960px)', margin: '0 auto', padding: '28px 0 128px' }}>
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            marginBottom: 22,
          }}
        >
          <div>
            <p
              style={{
                margin: 0,
                color: T.g600,
                fontSize: 12,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '.08em',
              }}
            >
              Transporte
            </p>
            <h1
              style={{
                margin: '4px 0 0',
                color: T.ink,
                fontSize: 26,
                lineHeight: 1.2,
                fontWeight: 800,
              }}
            >
              Próximas cargas
            </h1>
            <p style={{ margin: '6px 0 0', color: T.mid, fontSize: 14 }}>
              Consulta os detalhes e aceita cargas compatíveis com o teu veículo.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="border-0 shadow-none"
            aria-label="Actualizar cargas"
            title="Actualizar"
            onClick={() => void fetchLoads(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw
              size={17}
              className={refreshing ? 'fu-spin' : undefined}
              aria-hidden="true"
            />
          </Button>
        </header>

        <DriverFreightCalendar
          loads={myLoads}
          selectedProposals={selectedCalendarProposals}
          onScheduleUpdated={() => void fetchLoads(true)}
        />

        <section
          style={{
            display: 'grid',
            gap: 14,
            padding: 14,
            borderRadius: R.md,
            background: T.white,
            marginBottom: 16,
          }}
        >
          <Segmented
            label="Filtrar cargas"
            value={tab}
            onChange={setTab}
            options={[
              { key: 'available', label: 'Disponíveis', count: availableLoads.length },
              { key: 'mine', label: 'As minhas cargas', count: myLoads.length },
            ]}
          />
          <label style={{ position: 'relative', display: 'block' }}>
            <Search
              size={17}
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 13,
                top: '50%',
                transform: 'translateY(-50%)',
                color: T.mid,
              }}
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Pesquisar produto ou percurso"
              aria-label="Pesquisar cargas"
              className="pl-10 border-0 shadow-none"
            />
          </label>
        </section>

        {error && (
          <div role="alert">
            <Notice tone="error" icon={X}>
              {error}
            </Notice>
          </div>
        )}

        {loading ? (
          <div style={{ display: 'grid', gap: 12 }}>
            <Skeleton h={220} />
            <Skeleton h={220} />
          </div>
        ) : visibleLoads.length ? (
          <div style={{ display: 'grid', gap: 12 }}>{visibleLoads.map(renderLoad)}</div>
        ) : (
          <div
            style={{
              display: 'grid',
              justifyItems: 'center',
              gap: 10,
              padding: '44px 20px',
              textAlign: 'center',
              borderRadius: R.md,
              background: T.white,
            }}
          >
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 48,
                height: 48,
                borderRadius: BTN,
                background: T.g50,
                color: T.g600,
              }}
            >
              {tab === 'available' ? <Truck size={22} /> : <CheckCircle2 size={22} />}
            </span>
            <h2 style={{ margin: 0, color: T.ink, fontSize: 17, fontWeight: 800 }}>
              {query
                ? 'Nenhuma carga corresponde à pesquisa'
                : tab === 'available'
                  ? 'Não há cargas disponíveis agora'
                  : 'Ainda não tens cargas activas'}
            </h2>
            <p style={{ maxWidth: 440, margin: 0, color: T.mid, fontSize: 14, lineHeight: 1.6 }}>
              {tab === 'available'
                ? 'Volta a consultar mais tarde. As cargas compatíveis aparecerão aqui.'
                : 'Quando aceitares uma carga, poderás acompanhar o seu estado nesta área.'}
            </p>
          </div>
        )}
      </main>

      <Sheet
        open={liveTicketOpen}
        onClose={() => setLiveTicketOpen(false)}
        title="Acompanhamento em directo"
        subtitle={
          liveTicketLoad
            ? `${liveTicketLoad.product_name} · ${liveTicketLoad.origin_label} → ${/^GPS/i.test(liveTicketLoad.destination_label) ? 'Destino confirmado por GPS' : liveTicketLoad.destination_label}`
            : undefined
        }
        bottom
      >
        {liveTicketLoad && (
          <LiveTicket
            key={liveTicketLoad.id}
            load={liveTicketLoad}
            gps={<DriverLiveLocation load={liveTicketLoad} />}
          >
            <MapFrame>
              <BuyerFreightTracking load={liveTicketLoad} />
            </MapFrame>
          </LiveTicket>
        )}
      </Sheet>

      <Dialog open={Boolean(selectedLoad)} onOpenChange={closeAcceptance}>
        <DialogContent className="max-h-[90vh] overflow-y-auto" style={{ fontFamily: FONT }}>
          <div style={{ display: 'grid', gap: 16 }}>
            <div>
              <DialogTitle style={{ color: T.ink, fontSize: 20, fontWeight: 800 }}>
                Propor preço de transporte
              </DialogTitle>
              <DialogDescription style={{ marginTop: 6, color: T.mid, lineHeight: 1.5 }}>
                {selectedLoad?.product_name} · apresenta o teu preço ao comprador
              </DialogDescription>
            </div>

            {selectedLoad && (
              <div style={{ padding: 14, borderRadius: R.md, background: T.g50 }}>
                <RouteLine
                  origin={selectedLoad.origin_label}
                  destination={selectedLoad.destination_label}
                />
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 14,
                    marginTop: 14,
                    color: T.mid,
                    fontSize: 13,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Weight size={15} aria-hidden="true" />{' '}
                    {new Intl.NumberFormat('pt-AO').format(Number(selectedLoad.weight_kg))} kg
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CalendarDays size={15} aria-hidden="true" />{' '}
                    {formatLoadDate(selectedLoad.pickup_window_start || selectedLoad.pickup_date)}
                  </span>
                  {selectedLoad.route_duration_minutes != null && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Clock3 size={15} aria-hidden="true" />{' '}
                      {Math.ceil(Number(selectedLoad.route_duration_minutes) / 60)} h estimadas
                    </span>
                  )}
                  {selectedLoad.route_distance_km != null && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <MapPin size={15} aria-hidden="true" />{' '}
                      {Math.round(Number(selectedLoad.route_distance_km))} km
                    </span>
                  )}
                </div>
              </div>
            )}

            <label className="fu-label">
              O teu preço de transporte ({selectedLoad?.currency || 'Kz'})
              <Input
                type="number"
                inputMode="decimal"
                min="1"
                step="1"
                value={proposedPrice}
                onChange={(event) => setProposedPrice(event.target.value)}
                placeholder="Ex.: 25000"
                aria-label="Preço proposto para o transporte"
                className="fu-field"
              />
              <span className="fu-hint">O comprador poderá comparar esta proposta com as dos outros motoristas e aceitar ou rejeitar.</span>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="fu-label">
                Início da janela de recolha
                <Input
                  type="datetime-local"
                  value={pickupWindowStart}
                  onChange={(event) => setPickupWindowStart(event.target.value)}
                  className="fu-field"
                  aria-label="Início da janela de recolha"
                />
              </label>
              <label className="fu-label">
                Fim da janela de recolha
                <Input
                  type="datetime-local"
                  value={pickupWindowEnd}
                  onChange={(event) => setPickupWindowEnd(event.target.value)}
                  className="fu-field"
                  aria-label="Fim da janela de recolha"
                />
              </label>
            </div>
            <p className="fu-hint">A proposta calcula a rota rodoviária, valida os pontos GPS e reserva a janela no calendário do motorista. A janela não pode exceder quatro horas.</p>

            {eligibleVehicles.length ? (
              <label className="fu-label">
                Veículo aprovado e compatível
                <select
                  value={selectedVehicleId}
                  onChange={(event) => setSelectedVehicleId(event.target.value)}
                  className="fu-field"
                  aria-label="Seleccionar veículo"
                >
                  {eligibleVehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.make} {vehicle.model} · {vehicle.plate_number} ·{' '}
                      {new Intl.NumberFormat('pt-AO').format(vehicle.capacity_kg)} kg
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <Notice tone="warn" icon={Truck}>
                Não tens um veículo aprovado, válido e com capacidade suficiente para esta carga.
                Actualiza os veículos no teu perfil antes de propor o transporte.
                <div style={{ marginTop: 10 }}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-0 shadow-none"
                    onClick={() => navigate('/perfil')}
                  >
                    Gerir veículos
                  </Button>
                </div>
              </Notice>
            )}

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                color: T.ink,
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              <input
                type="checkbox"
                checked={commitmentConfirmed}
                onChange={(event) => setCommitmentConfirmed(event.target.checked)}
                style={{ marginTop: 3, accentColor: T.g600 }}
              />
              Confirmo que estou disponível para cumprir a recolha e a entrega pelo preço que propus.
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button
                type="button"
                variant="outline"
                className="border-0 shadow-none"
                onClick={() => closeAcceptance(false)}
                disabled={accepting}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={() => void submitProposal()}
                disabled={
                  !eligibleVehicles.length ||
                  !selectedVehicleId ||
                  !pickupWindowStart ||
                  !pickupWindowEnd ||
                  !commitmentConfirmed ||
                  !Number.isFinite(Number(proposedPrice.trim().replace(',', '.'))) ||
                  Number(proposedPrice.trim().replace(',', '.')) <= 0 ||
                  accepting
                }
              >
                {accepting ? 'A enviar…' : 'Enviar proposta'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {deliveryEvidenceLoadId && user?.id && (
        <FreightDeliveryEvidenceDialog
          freightLoadId={deliveryEvidenceLoadId}
          driverId={user.id}
          onClose={() => setDeliveryEvidenceLoadId(null)}
          onSuccess={() => {
            setDeliveryEvidenceLoadId(null);
            toast.success('Prova de entrega registada. O comprador já pode confirmar a recepção.');
            void fetchLoads(true);
          }}
        />
      )}
    </div>
  );
}

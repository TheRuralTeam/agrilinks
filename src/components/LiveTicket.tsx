import type { ReactNode } from 'react';
import {
  Check,
  Gauge,
  LocateFixed,
  MapPin,
  Navigation,
  Radio,
  Route,
  TriangleAlert,
} from 'lucide-react';
import { FONT, R, T } from '../lib/brand';

/* Componente autónomo (não importa ProximasCargas, para evitar import circular).
   Marca: sem bordas, sem sombras, sem degradês. Separação por fundo; Verde Campo nas superfícies escuras. */
const VERDE_CAMPO = '#06582C';
const TOMATO = '#E5482F';
const TOMATO_TEXT = '#B8341E';
const TOMATO_SOFT = '#FBE9E5';
const BTN = 10;

export type TicketLoad = {
  product_name: string;
  origin_label: string;
  destination_label: string;
  status: string;
  weight_kg: number | string;
  route_distance_km: number | null;
  expected_arrival_at: string | null;
};

const STEPS = ['Atribuída', 'Recolha', 'Em trânsito', 'Entregue'];
const STATUS_INDEX: Record<string, number> = { accepted: 0, at_pickup: 1, in_transit: 2 };
const STATUS_LABEL: Record<string, string> = {
  accepted: 'Motorista atribuído',
  at_pickup: 'No local de recolha',
  in_transit: 'Em trânsito',
};

const fmtTime = (value: string | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-AO', {
    timeZone: 'Africa/Luanda',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  }).format(d);
};

export const LiveTicketStyles = () => (
  <style>{`
    @keyframes ltPulse { 0% { transform: scale(1); opacity: .55 } 100% { transform: scale(2.6); opacity: 0 } }
    @keyframes ltBlink { 0%, 100% { opacity: 1 } 50% { opacity: .35 } }
    .lt-ticket { position: relative; display: grid; gap: 8px; width: 100%; min-width: 0; font-family: ${FONT}; }
    .lt-head { background: ${VERDE_CAMPO}; color: ${T.white}; border-radius: ${R.md}px; padding: 18px; display: grid; gap: 14px; }
    .lt-body { background: ${T.white}; border-radius: ${R.md}px; padding: 18px; display: grid; gap: 18px; }
    .lt-live { position: relative; width: 10px; height: 10px; border-radius: 50%; background: ${TOMATO}; flex-shrink: 0; }
    .lt-live::after { content: ''; position: absolute; inset: 0; border-radius: 50%; background: ${TOMATO}; animation: ltPulse 1.6s ease-out infinite; }
    .lt-track { height: 6px; border-radius: 3px; background: rgba(255,255,255,.2); overflow: hidden; }
    .lt-track > span { display: block; height: 100%; background: ${T.white}; border-radius: 3px; transition: width .6s cubic-bezier(.3,.8,.3,1); }
    .lt-stat { display: grid; gap: 2px; min-width: 0; }
    .lt-stat b { font-size: 15px; font-weight: 800; overflow-wrap: anywhere; }
    .lt-stat small { font-size: 12px; opacity: .7; font-weight: 600; }
    .lt-map { position: relative; border-radius: ${R.md}px; overflow: hidden; background: ${T.g50}; min-height: 280px; isolation: isolate; }
    .lt-map-inner { position: relative; z-index: 0; width: 100%; height: 100%; min-height: 280px; }
    .lt-map-inner > * { width: 100%; min-height: 280px; }
    .lt-switch { width: 100%; min-height: 56px; border: 0; border-radius: ${BTN}px; font-family: inherit; font-size: 15px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer; transition: background .25s ease, transform .15s ease; }
    .lt-switch:active { transform: scale(.98); }
    .lt-switch[aria-pressed="false"] { background: ${T.g600}; color: ${T.white}; }
    .lt-switch[aria-pressed="false"]:hover { background: ${T.g900}; }
    .lt-switch[aria-pressed="true"] { background: ${T.white}; color: ${T.ink}; }
    .lt-switch:focus-visible { outline: 2px solid ${T.g600}; outline-offset: 2px; }
    .lt-bars { height: 4px; border-radius: 2px; background: ${T.g600}; animation: ltBlink 1.4s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .lt-live::after, .lt-bars { animation: none; } }
  `}</style>
);

/* ───── Cartão principal: cabeçalho escuro + destaque picotado + corpo claro ───── */

export function LiveTicket({
  load,
  gps,
  children,
}: {
  load: TicketLoad;
  gps?: ReactNode;
  children?: ReactNode;
}) {
  const current = STATUS_INDEX[load.status] ?? 0;
  const pct = (current / (STEPS.length - 1)) * 100;
  return (
    <div className="lt-ticket">
      <LiveTicketStyles />

      <header className="lt-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="lt-live" aria-hidden="true" />
          <span style={{ fontSize: 13, fontWeight: 800 }}>
            {STATUS_LABEL[load.status] ?? 'Carga ativa'}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 13, opacity: 0.8, fontWeight: 600 }}>
            {load.product_name}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr auto 1fr',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div className="lt-stat">
            <small>Recolha</small>
            <b>{load.origin_label}</b>
          </div>
          <Navigation
            size={18}
            aria-hidden="true"
            style={{ opacity: 0.8, transform: 'rotate(90deg)' }}
          />
          <div className="lt-stat" style={{ textAlign: 'right' }}>
            <small>Entrega</small>
            <b>{load.destination_label}</b>
          </div>
        </div>

        <div
          className="lt-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label="Progresso da viagem"
        >
          <span style={{ width: `${Math.max(pct, 6)}%` }} />
        </div>
      </header>

      <div className="lt-body">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <Stat
            icon={<Gauge size={15} aria-hidden="true" />}
            label="Peso"
            value={`${new Intl.NumberFormat('pt-AO').format(Number(load.weight_kg))} kg`}
          />
          <Stat
            icon={<Route size={15} aria-hidden="true" />}
            label="Distância"
            value={
              load.route_distance_km != null
                ? `${Math.round(Number(load.route_distance_km))} km`
                : '—'
            }
          />
          <Stat
            icon={<MapPin size={15} aria-hidden="true" />}
            label="Chegada prevista"
            value={fmtTime(load.expected_arrival_at)}
          />
        </div>

        <Steps current={current} />
        {gps}
        {children}
      </div>
    </div>
  );
}

const Stat = ({ icon, label, value }: { icon: ReactNode; label: string; value: string }) => (
  <div style={{ background: T.g50, borderRadius: R.md, padding: '10px 10px 11px', minWidth: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: T.g600 }}>
      {icon}
      <span style={{ fontSize: 12, fontWeight: 700, color: T.mid }}>{label}</span>
    </div>
    <p
      style={{
        margin: '4px 0 0',
        fontSize: 14,
        fontWeight: 800,
        color: T.ink,
        overflowWrap: 'anywhere',
      }}
    >
      {value}
    </p>
  </div>
);

const Steps = ({ current }: { current: number }) => (
  <ol
    aria-label="Etapas da carga"
    style={{
      listStyle: 'none',
      margin: 0,
      padding: 0,
      display: 'grid',
      gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))`,
      gap: 4,
    }}
  >
    {STEPS.map((label, i) => {
      const done = i < current;
      const here = i === current;
      return (
        <li
          key={label}
          aria-current={here ? 'step' : undefined}
          style={{ display: 'grid', justifyItems: 'center', gap: 6, textAlign: 'center' }}
        >
          <span
            style={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              background: done ? T.g600 : here ? VERDE_CAMPO : T.g50,
              color: T.white,
              outline: here ? `4px solid ${T.g50}` : 'none',
            }}
          >
            {done && <Check size={14} strokeWidth={3} aria-hidden="true" />}
          </span>
          <span
            style={{
              fontSize: 12,
              fontWeight: done || here ? 800 : 500,
              color: done || here ? T.ink : T.mid,
            }}
          >
            {label}
          </span>
        </li>
      );
    })}
  </ol>
);

/* ───── Painel de partilha GPS (apenas apresentação; a lógica fica na página) ───── */

export function GpsPanel({
  canShare,
  sharing,
  onToggle,
  error,
  lastSharedLabel,
}: {
  canShare: boolean;
  sharing: boolean;
  onToggle: () => void;
  error: string | null;
  lastSharedLabel: string | null;
}) {
  return (
    <section
      aria-label="Partilha de localização"
      style={{ display: 'grid', gap: 10, padding: 14, borderRadius: R.md, background: T.g50 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span
          style={{
            width: 36,
            height: 36,
            borderRadius: BTN,
            display: 'grid',
            placeItems: 'center',
            background: sharing ? T.g600 : T.white,
            color: sharing ? T.white : T.g600,
            flexShrink: 0,
          }}
        >
          {sharing ? (
            <Radio size={18} aria-hidden="true" />
          ) : (
            <LocateFixed size={18} aria-hidden="true" />
          )}
        </span>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: T.ink }}>
            {sharing ? 'A partilhar a tua posição' : 'Localização GPS'}
          </p>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: T.mid, lineHeight: 1.45 }}>
            {canShare
              ? sharing
                ? 'O comprador vê o camião no mapa. Podes parar quando quiseres.'
                : 'Só começa quando ativares.'
              : 'Fica disponível depois de confirmares a recolha e iniciares o transporte.'}
          </p>
        </div>
      </div>

      {sharing && <div className="lt-bars" aria-hidden="true" />}

      {canShare && (
        <button type="button" className="lt-switch" onClick={onToggle} aria-pressed={sharing}>
          {sharing ? 'Parar partilha' : 'Partilhar localização'}
        </button>
      )}

      {lastSharedLabel && (
        <p style={{ margin: 0, fontSize: 12, color: T.mid }}>
          Última posição enviada: {lastSharedLabel}
        </p>
      )}

      {error && (
        <p
          role="alert"
          style={{
            margin: 0,
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            padding: '10px 12px',
            borderRadius: BTN,
            background: TOMATO_SOFT,
            color: TOMATO_TEXT,
            fontSize: 13,
            lineHeight: 1.5,
            overflowWrap: 'anywhere',
          }}
        >
          <TriangleAlert size={15} aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
          {error}
        </p>
      )}
    </section>
  );
}

/* ───── Moldura do mapa: envolve o <BuyerFreightTracking /> ───── */

export function MapFrame({ children }: { live?: boolean; etaLabel?: string; children: ReactNode }) {
  /* Sem selos sobre o mapa: `live` e `etaLabel` continuam aceites para não quebrar quem usa o componente. */
  return (
    <div className="lt-map">
      <div className="lt-map-inner">{children}</div>
    </div>
  );
}

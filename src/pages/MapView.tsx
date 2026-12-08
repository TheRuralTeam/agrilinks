import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useLocation as useRouterLocation, useNavigate } from 'react-router-dom';
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Circle,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Loader from '../components/ui/Loader';
import {
  MapPin,
  Filter,
  Calendar,
  Package,
  Search,
  X,
  Leaf,
  TrendingUp,
  Phone,
  Mail,
  Star,
  Heart,
  ArrowRight,
  ArrowLeft,
  Navigation,
  ChevronDown,
  CheckCircle,
  AlertCircle,
  User,
  MessageSquare,
  Eye,
  EyeOff,
  Sliders,
  WifiOff,
  LocateFixed,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import SatelliteMonitor from '../components/SatelliteMonitor';
import { supabase } from '../integrations/supabase/client';
import axios from 'axios';
import agrilinkLogoMark from '../assets/LogoAgriLinkOfficiallNoBackground.png';

import { FONT, T as Brand } from '../lib/brand';

const T = { ...Brand, mid: Brand.muted };

/* ─── Fornecedores de mapa: se um falhar, passa ao seguinte ─────────────────── */
const TILE_PROVIDERS = [
  {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
  {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '&copy; OpenStreetMap contributors',
  },
  {
    url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '&copy; OpenStreetMap contributors, HOT',
  },
] as const;
const TILE_MAX_ZOOM = 19;

/* Timeout compatível com navegadores sem AbortSignal.timeout */
function timeoutSignal(ms: number): AbortSignal {
  const anyAbort = AbortSignal as any;
  if (typeof anyAbort.timeout === 'function') return anyAbort.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

const PRODUCTS_CACHE_KEY = 'agrilink:map:products';
const REFRESH_MS = 60_000;

// Fix defensivo do bug clássico de bundlers com os ícones default do Leaflet
// (não usamos ícones default em lado nenhum — todos os markers abaixo levam
// divIcon próprio — mas isto evita o quadrado-partido caso algum marker
// futuro seja adicionado sem icon próprio).
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

/* ─── Types ─────────────────────────────────────────────────────────────────── */
interface Product {
  sale_unit?: string | null;
  id: string;
  product_type: string;
  quantity: number;
  harvest_date: string;
  price: number;
  province_id: string;
  municipality_id: string;
  farmer_name: string;
  farmer_id: string;
  farmer_phone?: string;
  farmer_email?: string;
  farmer_rating?: number;
  images?: string[];
  image_url?: string;
  location_lat: number | null;
  location_lng: number | null;
  status?: string;
  created_at?: string;
}

interface NominatimResult {
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  place_id?: number;
}

interface FilterOptions {
  productType: string;
  priceRange: [number, number];
  radius: number;
}

type RouteInfo = { coords: [number, number][]; km: number; mins: number | null };

/* ─── Retry helper genérico com backoff exponencial ─────────────────────────── */
async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 500
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr;
}

/* ─── Cache de rotas OSRM (evita recalcular a mesma rota várias vezes) ──────── */
const ROUTE_CACHE_TTL = 10 * 60 * 1000; // 10 min
const routeCache = new Map<
  string,
  { coords: [number, number][]; distance: number | null; duration: number | null; ts: number }
>();

function routeCacheKey(from: [number, number], to: [number, number]) {
  const r = (n: number) => n.toFixed(4); // ~11m de precisão — suficiente para cache
  return `${r(from[0])},${r(from[1])}|${r(to[0])},${r(to[1])}`;
}

/* ─── OSRM helper — rota real pelas estradas, com retries + cache ──────────── */
async function fetchRoadRouteFull(
  from: [number, number],
  to: [number, number]
): Promise<{ coords: [number, number][]; distance: number | null; duration: number | null }> {
  const key = routeCacheKey(from, to);
  const cached = routeCache.get(key);
  if (cached && Date.now() - cached.ts < ROUTE_CACHE_TTL) return cached;

  try {
    const result = await retryWithBackoff(
      async () => {
        const url =
          `https://router.project-osrm.org/route/v1/driving/` +
          `${from[1]},${from[0]};${to[1]},${to[0]}` +
          `?overview=full&geometries=geojson`;
        const res = await fetch(url, { signal: timeoutSignal(7000) });
        const data = await res.json();
        const route = data?.routes?.[0];
        if (data.code === 'Ok' && route?.geometry?.coordinates?.length) {
          const coords = route.geometry.coordinates.map(
            ([lng, lat]: [number, number]) => [lat, lng] as [number, number]
          );
          return { coords, distance: route.distance ?? null, duration: route.duration ?? null };
        }
        throw new Error('OSRM: sem rota válida');
      },
      1,
      400
    );
    const withTs = { ...result, ts: Date.now() };
    routeCache.set(key, withTs);
    return result;
  } catch {
    const fallback = { coords: [from, to] as [number, number][], distance: null, duration: null };
    // linha reta provisória; volta a tentar ao fim de 1 minuto
    routeCache.set(key, { ...fallback, ts: Date.now() - ROUTE_CACHE_TTL + 60_000 });
    return fallback;
  }
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds)) return '—';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}min` : `${h}h`;
}

function distanceKm(a: [number, number], b: [number, number]) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)));
}

/* ─── Ícones (divIcon) ──────────────────────────────────────────────────────── */
const productIcon = L.divIcon({
  html: `<div style="
    width:36px;height:36px;cursor:pointer;
    background:${T.g600};
    border:2.5px solid white;border-radius:50% 50% 50% 0;
    transform:rotate(-45deg);display:flex;align-items:center;
    justify-content:center;box-shadow:0 4px 12px rgba(8,128,60,0.35);
  "><span style="width:24px;height:28px;position:relative;display:block;overflow:hidden;transform:rotate(45deg);"><img src="${agrilinkLogoMark}" alt="" style="position:absolute;width:92px;max-width:none;left:-33px;top:-20px;filter:brightness(0) invert(1);" /></span></div>`,
  className: '',
  iconSize: [36, 36],
  iconAnchor: [18, 36],
});

const productIconSelected = L.divIcon({
  html: `<div style="
    width:46px;height:46px;cursor:pointer;
    background:${T.g600};
    border:3px solid white;border-radius:50% 50% 50% 0;
    transform:rotate(-45deg);display:flex;align-items:center;
    justify-content:center;box-shadow:0 6px 16px rgba(8,128,60,0.45);
  "><span style="width:30px;height:34px;position:relative;display:block;overflow:hidden;transform:rotate(45deg);"><img src="${agrilinkLogoMark}" alt="" style="position:absolute;width:112px;max-width:none;left:-40px;top:-24px;filter:brightness(0) invert(1);" /></span></div>`,
  className: '',
  iconSize: [46, 46],
  iconAnchor: [23, 46],
});

const driverIcon = L.divIcon({
  html: `<div class="al-pulse" style="width:22px;height:22px;background:#DB6B1F;border:3px solid white;border-radius:50%;"></div>`,
  className: '',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const userIcon = L.divIcon({
  html: `<div style="width:18px;height:18px;background:${T.g600};border:3px solid white;border-radius:50%;box-shadow:0 0 0 8px rgba(8,128,60,0.16);" class="al-pulse"></div>`,
  className: '',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const destIcon = L.divIcon({
  html: `<div style="width:14px;height:14px;background:${T.g600};border:2.5px solid white;border-radius:50%;box-shadow:0 0 0 5px rgba(8,128,60,0.18);"></div>`,
  className: '',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

const trackDestIcon = L.divIcon({
  html: `<div style="width:16px;height:16px;background:${T.g600};border:3px solid white;border-radius:50%;box-shadow:0 0 0 6px rgba(8,128,60,0.18);"></div>`,
  className: '',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/* ─── Micro components ──────────────────────────────────────────────────────── */
const Label = ({ children }: { children: React.ReactNode }) => (
  <span
    style={{
      fontSize: 12,
      fontWeight: 700,
      color: T.muted,
      fontFamily: FONT,
    }}
  >
    {children}
  </span>
);

/* ─── Controlador do mapa (acede à instância do Leaflet via useMap) ────────── */
const MapController: React.FC<{
  flyToTarget: { lat: number; lng: number; zoom: number } | null;
  onReady: (map: L.Map) => void;
}> = ({ flyToTarget, onReady }) => {
  const map = useMap();
  useEffect(() => {
    onReady(map);
  }, [map, onReady]);
  useEffect(() => {
    if (flyToTarget) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        map.setView([flyToTarget.lat, flyToTarget.lng], flyToTarget.zoom);
      } else {
        map.flyTo([flyToTarget.lat, flyToTarget.lng], flyToTarget.zoom, { duration: 1 });
      }
    }
  }, [flyToTarget, map]);
  return null;
};

/* ─── Product Card (popup) ──────────────────────────────────────────────────── */
interface ProductCardProps {
  product: Product;
  onClose: () => void;
  onContact: (p: Product) => void;
  onFavorite: (id: string) => void;
  onTrack?: (p: Product) => void;
  distanceLabel?: string;
}

const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onClose,
  onContact,
  onFavorite,
  onTrack,
  distanceLabel,
}) => {
  const [isFavorited, setIsFavorited] = useState(false);
  const displayUnit = product.sale_unit || 'kg';

  return (
    <div
      className="al-product-card"
      style={{
        position: 'absolute',
        bottom: 24,
        right: 24,
        zIndex: 40,
        width: 340,
        maxWidth: 'calc(100vw - 24px)',
        fontFamily: FONT,
        animation: 'slideInRight 0.25s cubic-bezier(0.22,1,0.36,1)',
      }}
    >
      <div
        style={{
          background: T.white,
          borderRadius: 12,
          boxShadow: `0 20px 48px ${T.shadowMd}`,
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'relative', padding: '16px 16px 0' }}>
          <button
            type="button"
            aria-label="Fechar detalhes do produto"
            onClick={onClose}
            style={{
              position: 'absolute',
              top: 14,
              right: 14,
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: T.soft,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={13} color={T.mid} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: T.g50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 19,
                flexShrink: 0,
              }}
            >
              🌿
            </div>
            <div style={{ minWidth: 0 }}>
              <h3
                style={{
                  fontFamily: FONT,
                  fontSize: 17,
                  fontWeight: 800,
                  color: T.ink,
                  margin: 0,
                  letterSpacing: '-0.02em',
                }}
              >
                {product.product_type}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <User size={10} color={T.faint} />
                <span style={{ fontSize: 12, color: T.muted, fontWeight: 600, fontFamily: FONT }}>
                  {product.farmer_name}
                </span>
                {product.farmer_rating && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
                    <Star size={12} color={T.goldL} fill={T.goldL} />
                    <span
                      style={{ fontSize: 12, color: T.muted, fontFamily: FONT, fontWeight: 700 }}
                    >
                      {product.farmer_rating.toFixed(1)}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div style={{ padding: '12px 16px 16px' }}>
          <div
            style={{ padding: '12px 14px', borderRadius: 12, background: T.g50, marginBottom: 10 }}
          >
            <div
              style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}
            >
              <div>
                <Label>Preço total</Label>
                <div
                  style={{
                    fontFamily: FONT,
                    fontSize: 21,
                    fontWeight: 800,
                    color: T.g700,
                    letterSpacing: '-0.03em',
                    lineHeight: 1.1,
                  }}
                >
                  {product.price.toLocaleString()}{' '}
                  <span style={{ fontSize: 11, fontWeight: 600, color: T.faint }}>Kz</span>
                </div>
                <div style={{ fontSize: 12, color: T.muted, fontFamily: FONT, marginTop: 2 }}>
                  {product.price.toLocaleString('pt-AO')} Kz/{displayUnit}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <Label>Quantidade</Label>
                <div
                  style={{
                    fontFamily: FONT,
                    fontSize: 21,
                    fontWeight: 800,
                    color: T.ink,
                    letterSpacing: '-0.03em',
                    lineHeight: 1.1,
                  }}
                >
                  {product.quantity}
                </div>
                <div style={{ fontSize: 12, color: T.muted, fontFamily: FONT, marginTop: 2 }}>
                  {product.sale_unit || 'kg'}
                </div>
              </div>
            </div>
          </div>

          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}
          >
            {[
              { icon: <MapPin size={12} />, label: 'Localização', value: product.municipality_id },
              {
                icon: <Calendar size={12} />,
                label: 'Colheita',
                value: new Date(product.harvest_date).toLocaleDateString('pt-AO', {
                  day: '2-digit',
                  month: 'short',
                }),
              },
            ].map((item) => (
              <div
                key={item.label}
                style={{ padding: '9px 11px', borderRadius: 12, background: T.canvas }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                  {React.cloneElement(item.icon, { color: T.g600 })}
                  <Label>{item.label}</Label>
                </div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: T.ink,
                    fontFamily: FONT,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          {(product.farmer_phone || product.farmer_email) && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background: T.canvas,
                marginBottom: 10,
              }}
            >
              <Label>Contacto</Label>
              <div style={{ marginTop: 7, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {product.farmer_phone && (
                  <a
                    href={`tel:${product.farmer_phone}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      minHeight: 44,
                      gap: 7,
                      fontSize: 12,
                      fontWeight: 700,
                      color: T.g700,
                      fontFamily: FONT,
                      textDecoration: 'none',
                    }}
                  >
                    <Phone size={11} color={T.faint} /> {product.farmer_phone}
                  </a>
                )}
                {product.farmer_email && (
                  <a
                    href={`mailto:${product.farmer_email}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      minHeight: 44,
                      gap: 7,
                      fontSize: 12,
                      fontWeight: 700,
                      color: T.g700,
                      fontFamily: FONT,
                      textDecoration: 'none',
                    }}
                  >
                    <Mail size={11} color={T.faint} /> {product.farmer_email}
                  </a>
                )}
              </div>
            </div>
          )}

          {(distanceLabel || onTrack) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              {distanceLabel && (
                <div
                  style={{
                    flex: 1,
                    padding: '8px 11px',
                    borderRadius: 12,
                    background: T.g50,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Navigation size={14} color={T.g600} />
                  <span style={{ fontSize: 12, fontWeight: 700, color: T.g600, fontFamily: FONT }}>
                    {distanceLabel}
                  </span>
                </div>
              )}
              {onTrack && (
                <button
                  type="button"
                  aria-label="Rastrear este produto"
                  onClick={() => onTrack(product)}
                  style={{
                    minHeight: 44,
                    padding: '0 14px',
                    borderRadius: 999,
                    border: 'none',
                    background: T.soft,
                    color: T.g700,
                    cursor: 'pointer',
                    fontSize: 11,
                    fontWeight: 700,
                    fontFamily: FONT,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Navigation size={12} /> Rastrear
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => onContact(product)}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 999,
                border: 'none',
                background: T.g700,
                color: T.white,
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 700,
                fontFamily: FONT,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <MessageSquare size={14} /> Contactar
            </button>
            <button
              type="button"
              aria-label={isFavorited ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
              onClick={() => {
                setIsFavorited(!isFavorited);
                onFavorite(product.id);
              }}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                cursor: 'pointer',
                background: isFavorited ? T.dangerBg : T.soft,
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Heart
                size={15}
                color={isFavorited ? T.danger : T.mid}
                fill={isFavorited ? T.danger : 'none'}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ─── Stats Panel ───────────────────────────────────────────────────────────── */
const StatsPanel: React.FC<{ count: number; avgPrice: number; unitTypes: number }> = ({
  count,
  avgPrice,
  unitTypes,
}) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
    {[
      { label: 'Produtos', value: count, color: T.g700 },
      { label: 'Preço médio', value: `${avgPrice.toLocaleString()}`, color: T.g600 },
      { label: 'Unidades comerciais', value: unitTypes.toLocaleString(), color: T.gold },
    ].map((s) => (
      <div
        key={s.label}
        style={{ padding: '10px 9px', borderRadius: 12, background: T.canvas, textAlign: 'center' }}
      >
        <div
          style={{
            color: T.faint,
            fontWeight: 700,
            fontFamily: FONT,
            marginBottom: 4,
            fontSize: 12,
          }}
        >
          {s.label}
        </div>
        <div
          style={{
            fontSize: 15,
            fontWeight: 800,
            color: s.color,
            fontFamily: FONT,
            letterSpacing: '-0.02em',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {s.value}
        </div>
      </div>
    ))}
  </div>
);

/* ════════════════════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ════════════════════════════════════════════════════════════════════════════ */
const MapView = ({ readOnly = false }: { readOnly?: boolean }) => {
  const routerLocation = useRouterLocation();
  const navigate = useNavigate();
  const mapInstanceRef = useRef<L.Map | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [tileIndex, setTileIndex] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [userAccuracy, setUserAccuracy] = useState<number | null>(null);
  const fittedRef = useRef(false);
  const tileErrorCountRef = useRef(0);

  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showProductsList, setShowProductsList] = useState(true);

  const [filters, setFilters] = useState<FilterOptions>({
    productType: '',
    priceRange: [0, 10000],
    radius: 2000,
  });

  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null); // [lng, lat]
  const [locationError, setLocationError] = useState<string | null>(null);
  const [trackedProduct, setTrackedProduct] = useState<Product | null>(null);

  interface FreightLoad {
    id: string;
    product_id: string | null;
    status: string;
    origin_label: string | null;
    destination_label: string | null;
    route_distance_km: number | null;
    route_duration_minutes: number | null;
    driver_id: string | null;
    in_transit_at: string | null;
    delivered_at: string | null;
  }
  interface FreightLocation {
    freight_load_id: string;
    latitude: number;
    longitude: number;
    recorded_at: string;
  }
  const [freightLoads, setFreightLoads] = useState<FreightLoad[]>([]);
  const [freightLocations, setFreightLocations] = useState<Record<string, FreightLocation>>({});

  // Estado de rede — pausa chamadas externas (rotas, geocoding) quando offline
  // e refaz o fetch de produtos assim que a ligação volta.
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  // Rotas calculadas (substituem os refs imperativos de polyline)
  const [allRoutes, setAllRoutes] = useState<Record<string, RouteInfo>>({});
  const [selectedRoute, setSelectedRoute] = useState<[number, number][] | null>(null);

  const [flyTarget, setFlyTarget] = useState<{ lat: number; lng: number; zoom: number } | null>(
    null
  );

  const { user } = useAuth();

  useEffect(() => {
    const freightLoad = (routerLocation.state as any)?.freightLoad as
      | {
          origin_lat?: number | null;
          origin_lng?: number | null;
          destination_lat?: number | null;
          destination_lng?: number | null;
        }
      | undefined;
    if (!freightLoad) return;

    const origin =
      freightLoad.origin_lat != null && freightLoad.origin_lng != null
        ? { lat: freightLoad.origin_lat, lng: freightLoad.origin_lng }
        : null;
    const destination =
      freightLoad.destination_lat != null && freightLoad.destination_lng != null
        ? { lat: freightLoad.destination_lat, lng: freightLoad.destination_lng }
        : null;
    const target = destination || origin;
    if (target) setFlyTarget({ lat: target.lat, lng: target.lng, zoom: 13 });
  }, [routerLocation.state]);

  /* ── Fetch de produtos com retries + backoff exponencial ─────────────────── */
  const fetchProducts = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await retryWithBackoff(
        async () => {
          const pageSize = 500;
          const products: Product[] = [];
          for (let offset = 0; ; offset += pageSize) {
            const { data: page, error } = await supabase
              .from('products')
              .select('*')
              .eq('status', 'active')
              .order('created_at', { ascending: false })
              .range(offset, offset + pageSize - 1);
            if (error) throw error;
            products.push(
              ...(page || []).map(
                (product) =>
                  ({
                    ...product,
                    farmer_id: product.user_id,
                  }) as Product
              )
            );
            if (!page || page.length < pageSize) break;
          }
          return products;
        },
        1,
        600
      );
      setProducts(data);
      setMapError(null);
      setLastUpdated(new Date());
      try {
        sessionStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(data));
      } catch {
        /* sem cache */
      }
    } catch (err: any) {
      console.warn('[Mapa] Não foi possível carregar os produtos:', err?.message ?? err);
      // O mapa continua visível: usa a última lista guardada, se existir.
      try {
        const cached = JSON.parse(sessionStorage.getItem(PRODUCTS_CACHE_KEY) || 'null');
        if (Array.isArray(cached)) setProducts((current) => (current.length ? current : cached));
      } catch {
        /* sem cache */
      }
      setMapError('Não foi possível atualizar os produtos. O mapa continua disponível.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (readOnly) {
      setLoading(false);
      return;
    }
    fetchProducts();
  }, [fetchProducts, readOnly]);

  /* ── Atualização automática (1 min) e ao voltar ao separador ─────────────── */
  useEffect(() => {
    if (readOnly) return;
    const refresh = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) fetchProducts(true);
    };
    const id = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [fetchProducts, readOnly]);

  /* ── Tracking logístico real ─────────────────────────────────────────────── */
  const fetchFreightTracking = useCallback(async () => {
    try {
      const { data: loads, error } = await supabase
        .from('freight_loads')
        .select(
          'id,product_id,status,origin_label,destination_label,route_distance_km,route_duration_minutes,driver_id,in_transit_at,delivered_at'
        )
        .neq('status', 'cancelled');
      if (error) throw error;
      const activeLoads = (loads || []) as FreightLoad[];
      setFreightLoads(activeLoads);
      if (!activeLoads.length) {
        setFreightLocations({});
        return;
      }
      const ids = activeLoads.map((load) => load.id);
      const { data: locations, error: locationError } = await supabase
        .from('freight_load_locations')
        .select('freight_load_id,latitude,longitude,recorded_at')
        .in('freight_load_id', ids);
      if (locationError) throw locationError;
      const latest: Record<string, FreightLocation> = {};
      for (const item of (locations || []) as FreightLocation[]) {
        const current = latest[item.freight_load_id];
        if (
          !current ||
          new Date(item.recorded_at).getTime() > new Date(current.recorded_at).getTime()
        )
          latest[item.freight_load_id] = item;
      }
      setFreightLocations(latest);
    } catch {
      setFreightLoads([]);
      setFreightLocations({});
    }
  }, []);

  useEffect(() => {
    if (readOnly) return;
    fetchFreightTracking();
    const channel = supabase
      .channel('freight-tracking-map-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'freight_loads' },
        fetchFreightTracking
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'freight_load_locations' },
        fetchFreightTracking
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchFreightTracking, readOnly]);

  /* ── Sincronização em tempo real — INSERT/UPDATE/DELETE refletem no mapa ── */
  useEffect(() => {
    if (readOnly) return;

    const channel = supabase
      .channel('products-map-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, (payload) => {
        setProducts((prev) => {
          if (payload.eventType === 'DELETE') {
            const removed = payload.old as Product;
            return prev.filter((p) => p.id !== removed.id);
          }
          const row = payload.new as any;
          if (!row?.id) return prev;
          const incoming = { ...row, farmer_id: row.user_id } as Product;
          // produtos que deixam de estar ativos saem do mapa
          if (row.status && row.status !== 'active')
            return prev.filter((p) => p.id !== incoming.id);
          return prev.some((p) => p.id === incoming.id)
            ? prev.map((p) => (p.id === incoming.id ? { ...p, ...incoming } : p))
            : [incoming, ...prev];
        });
        setLastUpdated(new Date());
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [readOnly]);

  /* ── Estado de rede — refaz o fetch assim que a ligação volta ────────────── */
  useEffect(() => {
    if (readOnly) return;

    const goOnline = () => {
      setIsOnline(true);
      fetchProducts();
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [fetchProducts, readOnly]);

  /* ── Geolocalização contínua do utilizador (watchPosition), com erro tratado ── */
  useEffect(() => {
    if (readOnly) return;

    if (!navigator.geolocation) {
      setLocationError('Geolocalização não suportada neste dispositivo.');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation([pos.coords.longitude, pos.coords.latitude]);
        setUserAccuracy(pos.coords.accuracy ?? null);
        setLocationError(null);
      },
      (err) => {
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? 'Permissão de localização negada.'
            : 'Não foi possível obter a sua localização.'
        );
      },
      { enableHighAccuracy: false, maximumAge: 30000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [readOnly]);

  const filteredProducts = useMemo(
    () =>
      products.filter((p) => {
        const matchesType =
          !filters.productType ||
          p.product_type.toLowerCase().includes(filters.productType.toLowerCase());
        const matchesPrice = p.price >= filters.priceRange[0] && p.price <= filters.priceRange[1];
        const matchesRadius =
          !userLocation || p.location_lat == null || p.location_lng == null
            ? true
            : distanceKm(userLocation, [p.location_lng, p.location_lat]) <= filters.radius;
        return matchesType && matchesPrice && matchesRadius;
      }),
    [products, filters, userLocation]
  );

  const statsData = useMemo(() => {
    if (!filteredProducts.length) return { count: 0, avgPrice: 0, unitTypes: 0 };
    return {
      count: filteredProducts.length,
      avgPrice: Math.round(
        filteredProducts.reduce((s, p) => s + p.price, 0) / filteredProducts.length
      ),
      unitTypes: new Set(filteredProducts.map((p) => p.sale_unit || 'kg')).size,
    };
  }, [filteredProducts]);

  /* ── Geocoding (Nominatim) — com debounce + cancelamento de pedidos antigos ── */
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSearch = useCallback((value: string) => {
    setSearchText(value);

    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    if (!value.trim()) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    searchDebounceRef.current = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchLoading(true);
      try {
        const r = await axios.get('https://nominatim.openstreetmap.org/search', {
          params: { q: value, format: 'json', limit: 5, countrycodes: 'ao' },
          headers: { 'Accept-Language': 'pt' },
          signal: controller.signal,
        });
        setSearchResults(r.data as NominatimResult[]);
      } catch (e: any) {
        if (e?.code !== 'ERR_CANCELED' && e?.name !== 'CanceledError') {
          setSearchResults([]);
        }
      } finally {
        if (searchAbortRef.current === controller) setSearchLoading(false);
      }
    }, 350);
  }, []);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  const selectSearchResult = useCallback((result: NominatimResult) => {
    setFlyTarget({ lat: parseFloat(result.lat), lng: parseFloat(result.lon), zoom: 12 });
    setSearchText('');
    setSearchResults([]);
  }, []);

  const handleFavorite = useCallback((productId: string) => {
    setFavorites((prev) => {
      const n = new Set(prev);
      n.has(productId) ? n.delete(productId) : n.add(productId);
      return n;
    });
  }, []);

  const handleContact = useCallback((product: Product) => {
    console.log('Contactar:', product.farmer_name);
  }, []);

  /* ── Rotas: utilizador → todos os produtos filtrados (até 8 mais próximos) ── */
  useEffect(() => {
    if (!userLocation || !isOnline) {
      if (!isOnline) return; // mantém as últimas rotas conhecidas em memória
      setAllRoutes({});
      return;
    }
    const userLatLng: [number, number] = [userLocation[1], userLocation[0]];
    const targets = filteredProducts
      .filter((p) => p.location_lat && p.location_lng)
      .map((p) => ({ p, d: distanceKm(userLocation, [p.location_lng!, p.location_lat!]) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);

    let cancelled = false;
    (async () => {
      const acc: Record<string, RouteInfo> = {};
      for (const { p } of targets) {
        if (cancelled) return;
        const { coords, distance, duration } = await fetchRoadRouteFull(userLatLng, [
          p.location_lat!,
          p.location_lng!,
        ]);
        if (cancelled) return;
        const km =
          distance != null
            ? distance / 1000
            : distanceKm(userLocation, [p.location_lng!, p.location_lat!]);
        const mins = duration != null ? Math.max(1, Math.round(duration / 60)) : null;
        acc[p.id] = { coords, km: Math.round(km * 10) / 10, mins };
        setAllRoutes({ ...acc });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [filteredProducts, userLocation, isOnline]);

  /* ── Rota: produto seleccionado → utilizador ─────────────────────────────── */
  useEffect(() => {
    if (
      !selectedProduct ||
      !selectedProduct.location_lat ||
      !selectedProduct.location_lng ||
      !userLocation ||
      !isOnline
    ) {
      if (!isOnline) return;
      setSelectedRoute(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { coords } = await fetchRoadRouteFull(
        [userLocation[1], userLocation[0]],
        [selectedProduct.location_lat!, selectedProduct.location_lng!]
      );
      if (!cancelled) setSelectedRoute(coords);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedProduct, userLocation, isOnline]);

  /* ── Rastreabilidade: mostrar apenas a última posição GPS registada ── */
  useEffect(() => {
    if (!trackedProduct) return;
    const freight = freightLoads.find((load) => load.product_id === trackedProduct.id);
    const liveLocation = freight ? freightLocations[freight.id] : undefined;
    const target = liveLocation
      ? ([liveLocation.latitude, liveLocation.longitude] as [number, number])
      : trackedProduct.location_lat != null && trackedProduct.location_lng != null
        ? ([trackedProduct.location_lat, trackedProduct.location_lng] as [number, number])
        : null;
    if (target && mapInstanceRef.current) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        mapInstanceRef.current.setView(target, 13);
      } else {
        mapInstanceRef.current.flyTo(target, 13, { duration: 0.8 });
      }
    }
  }, [trackedProduct, freightLoads, freightLocations]);

  /* ── Primeira abertura: enquadra os produtos (se não houver destino) ─────── */
  useEffect(() => {
    if (fittedRef.current || !mapInstanceRef.current || flyTarget || userLocation) return;
    const points = products
      .filter((p) => p.location_lat != null && p.location_lng != null)
      .map((p) => [p.location_lat!, p.location_lng!] as [number, number]);
    if (!points.length) return;
    fittedRef.current = true;
    mapInstanceRef.current.fitBounds(L.latLngBounds(points), { padding: [80, 80], maxZoom: 12 });
  }, [products, flyTarget, userLocation]);

  const clickProductInList = useCallback((p: Product) => {
    setSelectedProduct(p);
    if (p.location_lat && p.location_lng) {
      setFlyTarget({ lat: p.location_lat, lng: p.location_lng, zoom: 14 });
    }
  }, []);

  const recenterOnUser = useCallback(() => {
    if (userLocation && mapInstanceRef.current) {
      setFlyTarget({ lat: userLocation[1], lng: userLocation[0], zoom: 13 });
    }
  }, [userLocation]);

  /* ── Render ─────────────────────────────────────────────────────────────── */
  return (
    <div
      className="al-map-root relative w-full h-screen overflow-hidden"
      role="region"
      aria-label="Mapa de produtos agrícolas"
      aria-disabled={readOnly || undefined}
      ref={(element) => element?.toggleAttribute('inert', readOnly)}
      style={{
        background: T.white,
        fontFamily: FONT,
        height: '100dvh',
        minHeight: '100svh',
        pointerEvents: readOnly ? 'none' : undefined,
      }}
    >
      <div className="absolute inset-0 w-full h-full z-0">
        <MapContainer
          center={[-10.5, 15.0]}
          zoom={5}
          minZoom={5}
          zoomControl={false}
          attributionControl={false}
          maxBounds={[
            [-18.1, 11.6],
            [-4.3, 24.1],
          ]}
          maxBoundsViscosity={1}
          style={{ width: '100%', height: '100%' }}
        >
          <MapController
            flyToTarget={flyTarget}
            onReady={(map) => {
              mapInstanceRef.current = map;
              L.control.zoom({ position: 'topright' }).addTo(map);
            }}
          />
          <TileLayer
            key={tileIndex}
            url={TILE_PROVIDERS[tileIndex].url}
            attribution={TILE_PROVIDERS[tileIndex].attribution}
            maxZoom={TILE_MAX_ZOOM}
            subdomains={TILE_PROVIDERS[tileIndex].subdomains}
            crossOrigin="anonymous"
            eventHandlers={{
              tileload: () => {
                tileErrorCountRef.current = 0;
              },
              tileerror: () => {
                tileErrorCountRef.current += 1;
                // várias falhas seguidas: muda para o fornecedor seguinte
                if (tileErrorCountRef.current > 6 && tileIndex < TILE_PROVIDERS.length - 1) {
                  tileErrorCountRef.current = 0;
                  setTileIndex((index) => index + 1);
                }
              },
            }}
          />

          {/* Utilizador */}
          {userLocation && userAccuracy != null && userAccuracy > 25 && (
            <Circle
              center={[userLocation[1], userLocation[0]]}
              radius={Math.min(userAccuracy, 1500)}
              pathOptions={{
                color: T.g600,
                weight: 1,
                opacity: 0.4,
                fillColor: T.g600,
                fillOpacity: 0.08,
              }}
            />
          )}
          {userLocation && <Marker position={[userLocation[1], userLocation[0]]} icon={userIcon} />}

          {/* Motoristas em trânsito (posição real mais recente) */}
          {freightLoads
            .filter((load) => load.status === 'in_transit' && freightLocations[load.id])
            .map((load) => (
              <Marker
                key={`driver-${load.id}`}
                position={[freightLocations[load.id].latitude, freightLocations[load.id].longitude]}
                icon={driverIcon}
                zIndexOffset={500}
              >
                <Tooltip direction="top" offset={[0, -10]}>
                  Em trânsito{load.destination_label ? ` → ${load.destination_label}` : ''}
                </Tooltip>
              </Marker>
            ))}

          {/* Produtos */}
          {filteredProducts.map(
            (p) =>
              p.location_lat != null &&
              p.location_lng != null && (
                <Marker
                  key={p.id}
                  position={[p.location_lat, p.location_lng]}
                  icon={selectedProduct?.id === p.id ? productIconSelected : productIcon}
                  zIndexOffset={selectedProduct?.id === p.id ? 1000 : 0}
                  eventHandlers={{ click: () => setSelectedProduct(p) }}
                >
                  <Tooltip direction="top" offset={[0, -34]}>
                    {p.product_type} · {Number(p.price).toLocaleString('pt-AO')} Kz/
                    {p.sale_unit || 'kg'}
                  </Tooltip>
                </Marker>
              )
          )}

          {/* Linhas utilizador → todos os produtos próximos */}
          {Object.entries(allRoutes).map(([id, route]) => {
            const product = filteredProducts.find((p) => p.id === id);
            return (
              <Polyline
                key={id}
                positions={route.coords}
                pathOptions={{ color: T.g600, weight: 2, opacity: 0.45, dashArray: '4 6' }}
                eventHandlers={{ click: () => product && setSelectedProduct(product) }}
              >
                <Tooltip sticky direction="top" className="al-route-tip">
                  {route.km.toFixed(1)} km · {route.mins ? formatDuration(route.mins * 60) : '—'}
                </Tooltip>
              </Polyline>
            );
          })}

          {/* Rota destacada: produto seleccionado */}
          {selectedRoute && selectedProduct?.location_lat && selectedProduct?.location_lng && (
            <>
              <Polyline
                positions={selectedRoute}
                pathOptions={{ color: T.g600, weight: 8, opacity: 0.1 }}
              />
              <Polyline
                positions={selectedRoute}
                pathOptions={{ color: T.g600, weight: 2.5, opacity: 0.75, dashArray: '7 5' }}
              />
              <Marker
                position={[selectedProduct.location_lat, selectedProduct.location_lng]}
                icon={destIcon}
              />
            </>
          )}

          {/* Rastreabilidade: marcador baseado exclusivamente no último GPS persistido */}
          {trackedProduct &&
            (() => {
              const freight = freightLoads.find((load) => load.product_id === trackedProduct.id);
              const location = freight ? freightLocations[freight.id] : undefined;
              if (!location) return null;
              return (
                <Marker position={[location.latitude, location.longitude]} icon={trackDestIcon}>
                  <Tooltip direction="top">Última posição GPS registada</Tooltip>
                </Marker>
              );
            })()}
        </MapContainer>
      </div>

      {/* ══ OFFLINE BANNER ═══════════════════════════════════════════════════ */}
      {!isOnline && (
        <div
          style={{
            position: 'absolute',
            top: 56,
            left: 0,
            right: 0,
            zIndex: 35,
            background: T.dangerBg,
            borderBottom: `1px solid ${T.danger}33`,
            padding: '6px 16px',
            textAlign: 'center',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              color: T.danger,
              fontFamily: FONT,
            }}
          >
            <WifiOff size={12} /> Sem ligação à internet — a mostrar dados em cache
          </span>
        </div>
      )}

      {/* ══ AVISO DE ERRO (não bloqueia o mapa) ═════════════════════════════ */}
      {mapError && isOnline && (
        <div
          role="status"
          style={{
            position: 'absolute',
            top: 56,
            left: 0,
            right: 0,
            zIndex: 35,
            background: T.dangerBg,
            borderBottom: `1px solid ${T.danger}33`,
            padding: '6px 16px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: T.danger, fontFamily: FONT }}>
            {mapError}
          </span>
          <button
            type="button"
            onClick={() => fetchProducts()}
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: T.g700,
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
              fontFamily: FONT,
            }}
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* ══ HEADER ══════════════════════════════════════════════════════════ */}
      <header
        className="al-header absolute top-0 left-0 right-0 z-30"
        style={{
          background: 'rgba(255,255,255,0.8)',
          backdropFilter: 'saturate(180%) blur(20px)',
          WebkitBackdropFilter: 'saturate(180%) blur(20px)',
          borderBottom: `1px solid ${T.rule}`,
        }}
      >
        <div className="mx-auto px-4" style={{ maxWidth: 1320, height: 56 }}>
          <div className="h-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Voltar"
                onClick={() => navigate('/app')}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  background: T.soft,
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: T.mid,
                  flexShrink: 0,
                }}
              >
                <ArrowLeft size={18} />
              </button>
              <div style={{ minWidth: 0 }}>
                <p
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: T.ink,
                    margin: 0,
                    letterSpacing: '-0.01em',
                    fontFamily: FONT,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Mapa de produtos
                </p>
                <p
                  style={{
                    fontSize: 12,
                    color: T.faint,
                    margin: 0,
                    fontWeight: 600,
                    fontFamily: FONT,
                  }}
                >
                  AgriLink
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {[
                {
                  icon: <LocateFixed size={15} />,
                  onClick: recenterOnUser,
                  title: userLocation ? 'Centrar na minha localização' : 'Localização indisponível',
                  active: false,
                  disabled: !userLocation,
                },
                {
                  icon: showProductsList ? <EyeOff size={15} /> : <Eye size={15} />,
                  onClick: () => setShowProductsList(!showProductsList),
                  title: showProductsList ? 'Ocultar lista' : 'Mostrar lista',
                  active: false,
                  disabled: false,
                },
                {
                  icon: <Sliders size={15} />,
                  onClick: () => setShowFilters(!showFilters),
                  title: 'Filtros',
                  active: showFilters,
                  disabled: false,
                },
              ].map((btn, i) => (
                <button
                  key={i}
                  type="button"
                  title={btn.title}
                  aria-label={btn.title}
                  onClick={btn.onClick}
                  disabled={btn.disabled}
                  className="h-11 w-11 rounded-full flex items-center justify-center"
                  style={{
                    background: btn.active ? T.g700 : T.soft,
                    color: btn.active ? T.white : T.mid,
                    opacity: btn.disabled ? 0.4 : 1,
                    cursor: btn.disabled ? 'not-allowed' : 'pointer',
                  }}
                >
                  {btn.icon}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* ══ SEARCH BAR ═══════════════════════════════════════════════════════ */}
      <div className="al-search absolute left-1/2 transform -translate-x-1/2 z-30 w-[92%] max-w-[560px] top-16">
        <div
          className="bg-white rounded-[12px] shadow-md overflow-hidden"
          style={{ boxShadow: `0 10px 32px ${T.shadowMd}` }}
        >
          <div className="flex items-center gap-2.5 px-3 py-1.5">
            <Search size={15} color={T.faint} className="flex-shrink-0" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => handleSearch(e.target.value)}
              aria-label="Pesquisar localização em Angola"
              placeholder="Pesquisar localização em Angola..."
              className="flex-1 bg-transparent border-none outline-none text-sm"
              style={{ color: T.ink, fontFamily: FONT, fontWeight: 500, padding: '10px 0' }}
            />
            {searchLoading && (
              <div
                style={{
                  width: 15,
                  height: 15,
                  borderRadius: '50%',
                  border: `2px solid ${T.g100}`,
                  borderTopColor: T.g600,
                  animation: 'spin 0.8s linear infinite',
                }}
                className="al-search-spinner flex-shrink-0"
              />
            )}
            {searchText && (
              <button
                type="button"
                aria-label="Limpar pesquisa"
                onClick={() => {
                  setSearchText('');
                  setSearchResults([]);
                }}
                className="min-h-11 min-w-11 rounded-full flex items-center justify-center"
                style={{ background: T.soft }}
              >
                <X size={12} color={T.muted} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 px-3 pb-2 overflow-x-auto hide-scrollbar">
            {['Milho', 'Feijão', 'Banana', 'Mandioca'].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() =>
                  setFilters({ ...filters, productType: filters.productType === item ? '' : item })
                }
                className="min-h-11 px-4 rounded-full whitespace-nowrap font-semibold text-sm"
                style={{
                  background: filters.productType === item ? T.g700 : T.soft,
                  color: filters.productType === item ? T.white : T.mid,
                }}
              >
                {item}
              </button>
            ))}
            {filters.productType &&
              !['Milho', 'Feijão', 'Banana', 'Mandioca'].includes(filters.productType) && (
                <button
                  type="button"
                  onClick={() => setFilters({ ...filters, productType: '' })}
                  className="min-h-11 px-4 rounded-full flex items-center gap-1 font-bold text-sm"
                  style={{ background: T.dangerBg, color: T.danger }}
                >
                  <X size={10} /> Limpar
                </button>
              )}
          </div>
        </div>
        {searchResults.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              marginTop: 8,
              background: T.white,
              borderRadius: 12,
              boxShadow: `0 16px 48px ${T.shadowLg}`,
              overflow: 'hidden',
              zIndex: 50,
            }}
          >
            {searchResults.map((r, i) => (
              <button
                key={r.place_id || i}
                type="button"
                onClick={() => selectSearchResult(r)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderBottom: i < searchResults.length - 1 ? `1px solid ${T.rule}` : 'none',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: T.g50,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MapPin size={13} color={T.g600} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: T.ink,
                      fontFamily: FONT,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.display_name.split(',')[0]}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: T.muted,
                      fontFamily: FONT,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.display_name}
                  </div>
                </div>
                <ArrowRight size={13} color={T.faint} />
              </button>
            ))}
          </div>
        )}
        {locationError && (
          <div
            style={{
              marginTop: 8,
              padding: '7px 12px',
              borderRadius: 12,
              background: T.goldBg,
              display: 'flex',
              alignItems: 'center',
              gap: 7,
            }}
          >
            <AlertCircle size={12} color={T.goldL} />
            <span style={{ fontSize: 12, color: T.ink, fontFamily: FONT, fontWeight: 600 }}>
              {locationError}
            </span>
          </div>
        )}
      </div>

      {/* ══ FILTERS PANEL ════════════════════════════════════════════════════ */}
      {showFilters && (
        <div
          className="al-filters-panel absolute z-40"
          style={{
            top: 68,
            left: 16,
            background: T.white,
            borderRadius: 12,
            boxShadow: `0 20px 48px ${T.shadowLg}`,
            width: 320,
            overflow: 'hidden',
            animation: 'slideInLeft 0.2s cubic-bezier(0.22,1,0.36,1)',
          }}
        >
          <div className="px-4 py-3 flex items-center justify-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <Filter size={15} color={T.g600} />
              <span style={{ fontSize: 14, fontWeight: 700, color: T.ink, fontFamily: FONT }}>
                Filtros
              </span>
            </div>
            <button
              type="button"
              aria-label="Fechar filtros"
              onClick={() => setShowFilters(false)}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: T.soft,
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={12} color={T.mid} />
            </button>
          </div>
          <div className="px-4 pb-4 flex flex-col gap-4">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Leaf size={12} color={T.g600} />
                <Label>Tipo de produto</Label>
              </div>
              <input
                type="text"
                aria-label="Tipo de produto"
                placeholder="Ex: Milho, Feijão..."
                value={filters.productType}
                onChange={(e) => setFilters({ ...filters, productType: e.target.value })}
                className="w-full h-11 rounded-full px-4 text-sm outline-none"
                style={{ background: T.soft, color: T.ink, fontFamily: FONT }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Navigation size={12} color={T.g600} />
                <Label>Raio de busca</Label>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 12, background: T.canvas }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, color: T.faint, fontFamily: FONT, fontWeight: 600 }}>
                    5 km
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: T.g700, fontFamily: FONT }}>
                    {filters.radius} km
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Raio de pesquisa em quilómetros"
                  min="5"
                  max="2000"
                  step="5"
                  value={filters.radius}
                  onChange={(e) => setFilters({ ...filters, radius: parseInt(e.target.value) })}
                  style={{ width: '100%', accentColor: T.g600 }}
                />
                {!userLocation && (
                  <p style={{ fontSize: 12, color: T.faint, fontFamily: FONT, marginTop: 8 }}>
                    Ativa a localização para usar o raio.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowFilters(false)}
              style={{
                width: '100%',
                height: 44,
                borderRadius: 999,
                border: 'none',
                background: T.g700,
                color: T.white,
                cursor: 'pointer',
                fontSize: 14,
                fontWeight: 700,
                fontFamily: FONT,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <CheckCircle size={14} /> Aplicar
            </button>
          </div>
        </div>
      )}

      {/* ══ PRODUCTS LIST ════════════════════════════════════════════════════ */}
      {showProductsList && (
        <div
          className={`al-products-list absolute bottom-4 left-4 z-30 w-[320px] max-h-[400px]${selectedProduct ? ' al-products-list-detail-open' : ''}`}
          style={{ animation: 'slideInBottom 0.25s cubic-bezier(0.22,1,0.36,1)' }}
        >
          <div
            className="bg-white rounded-[12px] overflow-hidden"
            style={{ boxShadow: `0 20px 48px ${T.shadowLg}` }}
          >
            <div
              style={{
                padding: '14px 18px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Package size={15} color={T.g600} />
                <span style={{ fontSize: 14, fontWeight: 700, color: T.ink, fontFamily: FONT }}>
                  Produtos
                </span>
              </div>
              <span style={{ fontSize: 13, fontWeight: 700, color: T.g700, fontFamily: FONT }}>
                {filteredProducts.length}
              </span>
            </div>
            <div style={{ padding: '0 14px 12px' }}>
              <StatsPanel
                count={statsData.count}
                avgPrice={statsData.avgPrice}
                unitTypes={statsData.unitTypes}
              />
            </div>
            <div style={{ maxHeight: 220, overflowY: 'auto', borderTop: `1px solid ${T.rule}` }}>
              {filteredProducts.length === 0 ? (
                <div style={{ padding: '36px 20px', textAlign: 'center' }}>
                  <Package
                    size={26}
                    color={T.faint}
                    style={{ display: 'block', margin: '0 auto 10px' }}
                  />
                  <p
                    style={{
                      fontFamily: FONT,
                      fontSize: 13,
                      fontWeight: 700,
                      color: T.ink,
                      margin: '0 0 4px',
                    }}
                  >
                    Sem resultados
                  </p>
                  <p style={{ fontSize: 12, color: T.faint, fontFamily: FONT }}>
                    Ajusta os filtros e tenta novamente.
                  </p>
                </div>
              ) : (
                filteredProducts.slice(0, 8).map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => clickProductInList(p)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 14px',
                      borderBottom:
                        i < Math.min(filteredProducts.length, 8) - 1
                          ? `1px solid ${T.rule}`
                          : 'none',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 11,
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        overflow: 'hidden',
                        background: T.g50,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt={p.product_type}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontSize: 20 }}>🌾</span>
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: T.ink,
                          fontFamily: FONT,
                          letterSpacing: '-0.01em',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          marginBottom: 3,
                        }}
                      >
                        {p.product_type}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{ fontSize: 12, fontWeight: 700, color: T.g700, fontFamily: FONT }}
                        >
                          {p.price.toLocaleString()} Kz
                        </span>
                        <span style={{ color: T.rule }}>·</span>
                        <span style={{ fontSize: 11, color: T.faint, fontFamily: FONT }}>
                          {p.quantity} kg
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <User size={9} color={T.faint} />
                        <span
                          style={{
                            fontSize: 12,
                            color: T.muted,
                            fontFamily: FONT,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.farmer_name}
                        </span>
                      </div>
                    </div>
                    <ChevronDown
                      size={13}
                      color={T.faint}
                      style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}
                    />
                  </button>
                ))
              )}
            </div>
            {filteredProducts.length > 8 && (
              <div style={{ padding: '10px 14px', background: T.canvas, textAlign: 'center' }}>
                <span style={{ fontSize: 11, color: T.muted, fontFamily: FONT, fontWeight: 600 }}>
                  +{filteredProducts.length - 8} outros produtos
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Product Card popup ───────────────────────────────────────────── */}
      {selectedProduct && (
        <ProductCard
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onContact={handleContact}
          onFavorite={handleFavorite}
          onTrack={(p) => setTrackedProduct(p)}
          distanceLabel={(() => {
            if (!userLocation || !selectedProduct.location_lat || !selectedProduct.location_lng)
              return undefined;
            const r = allRoutes[selectedProduct.id];
            const km =
              r?.km ??
              distanceKm(userLocation, [
                selectedProduct.location_lng,
                selectedProduct.location_lat,
              ]);
            const timeTxt = r?.mins ? ` · ${formatDuration(r.mins * 60)}` : '';
            return `A ${km} km de ti${timeTxt}`;
          })()}
        />
      )}

      {/* ══ TRACEABILITY SIDEBAR ═════════════════════════════════════════════ */}
      {trackedProduct && (
        <aside
          className="al-sidebar-track"
          style={{
            position: 'absolute',
            top: 68,
            right: 16,
            zIndex: 45,
            width: 300,
            maxHeight: 'calc(100vh - 100px)',
            overflowY: 'auto',
            background: T.white,
            borderRadius: 12,
            boxShadow: `0 20px 48px ${T.shadowLg}`,
            animation: 'slideInRight 0.25s cubic-bezier(0.22,1,0.36,1)',
          }}
        >
          <div
            style={{
              padding: '16px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <Navigation size={15} color={T.g600} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.ink, fontFamily: FONT }}>
                  Rastreabilidade
                </div>
                <div style={{ fontSize: 12, color: T.faint, fontFamily: FONT, fontWeight: 600 }}>
                  {trackedProduct.product_type}
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Fechar rastreabilidade"
              onClick={() => setTrackedProduct(null)}
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: T.soft,
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={12} color={T.mid} />
            </button>
          </div>

          <div style={{ padding: '14px 18px' }}>
            {(() => {
              const freight = freightLoads.find((load) => load.product_id === trackedProduct.id);
              const location = freight ? freightLocations[freight.id] : undefined;
              const hasLiveLocation = Boolean(location);
              const isDelivered = freight?.status === 'delivered' || Boolean(freight?.delivered_at);
              const isInTransit = ['in_transit', 'em_transito'].includes(freight?.status || '');
              const eta =
                freight?.route_duration_minutes != null
                  ? formatDuration(freight.route_duration_minutes * 60)
                  : null;
              const steps = [
                {
                  state: 'done',
                  icon: <Leaf size={13} />,
                  color: T.g600,
                  title: 'Colhido',
                  date: new Date(trackedProduct.harvest_date).toLocaleDateString('pt-AO'),
                  sub: `Machamba · ${trackedProduct.farmer_name}`,
                },
                {
                  state: freight ? 'done' : 'pending',
                  icon: <User size={13} />,
                  color: freight ? T.g600 : T.faint,
                  title: 'Recolhido pelo agente',
                  date: freight ? 'Operação registada' : 'Ainda não registado',
                  sub: freight?.origin_label || 'Sem frete associado a este produto',
                },
                {
                  state: isDelivered ? 'done' : isInTransit ? 'active' : 'pending',
                  icon: <Package size={13} />,
                  color: isDelivered || isInTransit ? T.goldL : T.faint,
                  title: 'Em trânsito',
                  date: isInTransit
                    ? eta
                      ? `Duração prevista da rota: ${eta}`
                      : 'Duração da rota indisponível'
                    : isDelivered
                      ? 'Concluído'
                      : 'A aguardar transporte',
                  sub: hasLiveLocation
                    ? 'Localização GPS do motorista recebida'
                    : 'Sem localização GPS registada',
                },
                {
                  state: isDelivered ? 'done' : 'pending',
                  icon: <CheckCircle size={13} />,
                  color: isDelivered ? T.g600 : T.faint,
                  title: 'Entrega',
                  date:
                    isDelivered && freight?.delivered_at
                      ? new Date(freight.delivered_at).toLocaleString('pt-AO')
                      : 'Ainda não concluída',
                  sub: freight?.destination_label || 'Destino não registado',
                },
              ];
              return steps.map((s, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    gap: 12,
                    position: 'relative',
                    paddingBottom: i < steps.length - 1 ? 18 : 0,
                  }}
                >
                  {i < steps.length - 1 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 13,
                        top: 28,
                        bottom: 0,
                        width: 2,
                        background: s.state === 'done' ? T.g400 : T.rule,
                      }}
                    />
                  )}
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background:
                        s.state === 'done' ? T.g50 : s.state === 'active' ? T.goldBg : T.canvas,
                      border: `2px solid ${s.color}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: s.color,
                      flexShrink: 0,
                    }}
                  >
                    {s.icon}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: T.ink, fontFamily: FONT }}>
                      {s.title}
                    </div>
                    <div style={{ fontSize: 12, color: T.muted, fontFamily: FONT, marginTop: 3 }}>
                      {s.date}
                    </div>
                    <div style={{ fontSize: 12, color: T.faint, fontFamily: FONT, marginTop: 2 }}>
                      {s.sub}
                    </div>
                  </div>
                </div>
              ));
            })()}

            {(() => {
              const freight = trackedProduct
                ? freightLoads.find((load) => load.product_id === trackedProduct.id)
                : undefined;
              if (!freight) return null;
              const location = freightLocations[freight.id];
              const hasLiveLocation = Boolean(location);
              const isDelivered = freight.status === 'delivered' || Boolean(freight.delivered_at);
              return (
                <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: T.g50 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 6,
                    }}
                  >
                    <span
                      style={{ fontSize: 12, fontWeight: 700, color: T.g700, fontFamily: FONT }}
                    >
                      Estado da rota
                    </span>
                    <span
                      style={{ fontSize: 12, fontWeight: 700, color: T.g700, fontFamily: FONT }}
                    >
                      {isDelivered ? '100%' : hasLiveLocation ? 'GPS actualizado' : 'Sem GPS'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: T.muted, fontFamily: FONT }}>
                    {freight.route_distance_km != null
                      ? `Rota prevista: ${Number(freight.route_distance_km).toFixed(1)} km`
                      : 'Distância da rota indisponível'}
                    {location
                      ? ` · Última posição: ${new Date(location.recorded_at).toLocaleString('pt-AO')}`
                      : ''}
                  </div>
                </div>
              );
            })()}
          </div>
        </aside>
      )}

      {/* ══ FOOTER STATS ═════════════════════════════════════════════════════ */}
      <div className="al-footer-stats absolute left-1/2 transform -translate-x-1/2 bottom-4 z-25 w-[92%] max-w-[620px]">
        <div
          className="rounded-[12px] p-3 grid grid-cols-4 gap-2.5"
          style={{
            background: 'rgba(255,255,255,0.9)',
            backdropFilter: 'blur(16px)',
            boxShadow: `0 10px 32px ${T.shadowMd}`,
          }}
        >
          {[
            {
              label: 'Produtores',
              value: new Set(filteredProducts.map((p) => p.farmer_id || p.farmer_name)).size,
              color: T.g700,
              icon: <Leaf size={12} />,
            },
            {
              label: 'Produtos',
              value: filteredProducts.length,
              color: T.g600,
              icon: <Package size={12} />,
            },
            {
              label: 'Em trânsito',
              value: freightLoads.filter((load) =>
                ['in_transit', 'em_transito'].includes(load.status)
              ).length,
              color: T.goldL,
              icon: <TrendingUp size={12} />,
            },
            {
              label: 'Mais próximo',
              value: (() => {
                if (!userLocation) return '—';
                const dists = filteredProducts
                  .filter((p) => p.location_lat && p.location_lng)
                  .map((p) => distanceKm(userLocation, [p.location_lng!, p.location_lat!]));
                return dists.length ? `${Math.min(...dists)} km` : '—';
              })(),
              color: T.g600,
              icon: <Navigation size={12} />,
            },
          ].map((s) => (
            <div key={s.label} style={{ textAlign: 'center' }}>
              <div
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 2 }}
              >
                <span style={{ color: s.color }}>{s.icon}</span>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: T.muted,
                    fontFamily: FONT,
                  }}
                >
                  {s.label}
                </span>
              </div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  color: s.color,
                  fontFamily: FONT,
                  letterSpacing: '-0.02em',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {s.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Loading overlay */}
      {loading && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center"
          style={{ background: 'transparent', backdropFilter: 'blur(2px)' }}
        >
          <Loader compact />
        </div>
      )}

      <style>{`
        @keyframes slideInRight  { from { opacity:0; transform:translateX(24px) } to { opacity:1; transform:translateX(0) } }
        @keyframes slideInLeft   { from { opacity:0; transform:translateX(-24px) } to { opacity:1; transform:translateX(0) } }
        @keyframes slideInBottom { from { opacity:0; transform:translateY(16px) } to { opacity:1; transform:translateY(0) } }
        * { box-sizing: border-box; }
        .al-map-root { min-height:100svh; }
        html, body, #root { height: 100%; margin: 0; padding: 0; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: ${T.rule}; border-radius: 12px; }
        .hide-scrollbar::-webkit-scrollbar { display: none; }
        .leaflet-top, .leaflet-bottom { z-index: 20 !important; }
        .leaflet-control-zoom { margin-top: 60px !important; border: none !important; box-shadow: 0 4px 16px rgba(0,0,0,0.12) !important; }
        .leaflet-control-zoom a { width:44px !important; height:44px !important; line-height:44px !important; border-radius:12px !important; }
        .leaflet-container { font-family: ${FONT} !important; }
        .al-map-attribution { position:absolute; right:12px; bottom:8px; z-index:25; padding:4px 8px; border-radius:8px; background:rgba(255,255,255,0.86); line-height:1.35; }
        .al-map-attribution a { color:${T.g700}; }
        @keyframes alPulse { 0% { box-shadow: 0 0 0 0 rgba(8,128,60,0.45) } 70% { box-shadow: 0 0 0 14px rgba(8,128,60,0) } 100% { box-shadow: 0 0 0 0 rgba(8,128,60,0) } }
        .al-pulse { animation: alPulse 2s ease-out infinite; }
        .al-live-dot { animation: alPulse 2s ease-out infinite; }
        .leaflet-marker-icon { transition: transform 0.2s ease; }
        .al-route-tip { background:${T.ink} !important; color:#fff !important; border:none !important; font-weight:700 !important; font-size:11px !important; padding:5px 9px !important; border-radius:12px !important; box-shadow:0 4px 12px rgba(0,0,0,0.2) !important; }
        .al-route-tip::before { border-top-color:${T.ink} !important; }
        .al-search input:focus-visible, .al-filters-panel input:focus-visible { outline:3px solid ${T.g600}; outline-offset:2px; }
        .al-header button:focus-visible, .al-search button:focus-visible, .al-filters-panel button:focus-visible, .al-products-list button:focus-visible, .al-product-card button:focus-visible, .al-sidebar-track button:focus-visible {
          outline:3px solid ${T.g600}; outline-offset:2px;
        }

        @media (max-width: 680px) {
          .al-filters-panel { left: 12px !important; right: 12px !important; width: auto !important; top: auto !important; bottom: 90px !important; max-height: 60vh !important; }
          .al-products-list { left: 12px !important; right: 12px !important; width: auto !important; bottom: calc(12px + env(safe-area-inset-bottom)) !important; max-height: min(400px, 42vh) !important; }
          .al-products-list > div { display:flex; flex-direction:column; max-height:inherit; }
          .al-products-list > div > div:nth-child(3) { min-height:0; max-height:none !important; flex:1; }
          .al-products-list-detail-open { display:none; }
          .al-product-card { left: 12px !important; right: 12px !important; width: auto !important; bottom: calc(12px + env(safe-area-inset-bottom)) !important; max-height: calc(100vh - 88px - env(safe-area-inset-bottom)) !important; overflow-y:auto; }
          .al-sidebar-track { left: 12px !important; right: 12px !important; width: auto !important; top: auto !important; bottom: calc(12px + env(safe-area-inset-bottom)) !important; max-height: 65vh !important; }
          .al-footer-stats { display: none; }
          .al-search { top: 64px !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .al-pulse, .al-live-dot { animation:none !important; }
          .al-products-list, .al-product-card, .al-sidebar-track, .al-filters-panel,
          .leaflet-container, .al-header button, .al-search button, .al-search-spinner {
            animation:none !important; transition:none !important;
          }
        }
      `}</style>
      {lastUpdated && (
        <div
          className="al-live-pill"
          style={{
            position: 'absolute',
            right: 12,
            bottom: 44,
            zIndex: 25,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.9)',
            border: `1px solid ${T.rule}`,
            fontSize: 11,
            fontWeight: 700,
            color: T.mid,
            fontFamily: FONT,
          }}
        >
          <span
            className="al-live-dot"
            style={{ width: 7, height: 7, borderRadius: '50%', background: T.g600 }}
          />
          Atualizado às{' '}
          {lastUpdated.toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
      <div className="al-map-attribution" style={{ fontSize: 12, color: T.faint }}>
        Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>{' '}
        · Tiles ©{' '}
        <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">
          CARTO
        </a>
      </div>
      <SatelliteMonitor />
    </div>
  );
};

export default MapView;

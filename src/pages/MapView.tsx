import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useLocation as useRouterLocation, useNavigate } from 'react-router-dom';
import { MapContainer, Marker, Polyline, Circle, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Loader from '../components/ui/Loader';
import {
  MapPin,
  Calendar,
  Package,
  Search,
  X,
  Leaf,
  Phone,
  Mail,
  Star,
  Heart,
  ArrowLeft,
  Navigation,
  ChevronRight,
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
import MapTileLayer from '../components/MapTileLayer';
import {
  Btn,
  Chip,
  CountUp,
  FreightUIStyles,
  IconBtn,
  Notice,
  Pill,
  Sheet,
  Tile,
} from '../components/freight/FreightUI';
import { supabase } from '../integrations/supabase/client';
import axios from 'axios';
import agrilinkLogoMark from '../assets/LogoAgriLinkOfficiallNoBackground.png';

import { FONT, T as Brand } from '../lib/brand';

const T = { ...Brand, mid: Brand.muted };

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
const QUICK_PRODUCTS = ['Milho', 'Feijão', 'Banana', 'Mandioca'];
const LIST_PAGE = 20;

// Fix defensivo do bug clássico de bundlers com os ícones default do Leaflet.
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
type Snap = 'peek' | 'half' | 'full';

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
      if (attempt < maxRetries)
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

/* ─── Cache de rotas OSRM ───────────────────────────────────────────────────── */
const ROUTE_CACHE_TTL = 10 * 60 * 1000; // 10 min
const routeCache = new Map<
  string,
  { coords: [number, number][]; distance: number | null; duration: number | null; ts: number }
>();

function routeCacheKey(from: [number, number], to: [number, number]) {
  const r = (n: number) => n.toFixed(4);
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
    routeCache.set(key, { ...result, ts: Date.now() });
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
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [userAccuracy, setUserAccuracy] = useState<number | null>(null);
  const fittedRef = useRef(false);

  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showProductsList, setShowProductsList] = useState(true);
  const [snap, setSnap] = useState<Snap>('half');
  const [visibleCount, setVisibleCount] = useState(LIST_PAGE);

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

  // Estado de rede — pausa chamadas externas quando offline e refaz o fetch quando a ligação volta.
  const [isOnline, setIsOnline] = useState(navigator.onLine);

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
                (product) => ({ ...product, farmer_id: product.user_id }) as Product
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

  // Lista ordenada por proximidade quando a localização está disponível.
  const sortedProducts = useMemo(() => {
    if (!userLocation) return filteredProducts;
    const d = (p: Product) =>
      p.location_lat != null && p.location_lng != null
        ? distanceKm(userLocation, [p.location_lng, p.location_lat])
        : Number.POSITIVE_INFINITY;
    return [...filteredProducts].sort((a, b) => d(a) - d(b));
  }, [filteredProducts, userLocation]);

  useEffect(() => {
    setVisibleCount(LIST_PAGE);
  }, [filters.productType, filters.radius]);

  const statsData = useMemo(() => {
    if (!filteredProducts.length) return { count: 0, avgPrice: 0 };
    return {
      count: filteredProducts.length,
      avgPrice: Math.round(
        filteredProducts.reduce((s, p) => s + p.price, 0) / filteredProducts.length
      ),
    };
  }, [filteredProducts]);

  const inTransitCount = freightLoads.filter((load) =>
    ['in_transit', 'em_transito'].includes(load.status)
  ).length;
  const nearestKm = useMemo(() => {
    if (!userLocation) return null;
    const dists = filteredProducts
      .filter((p) => p.location_lat && p.location_lng)
      .map((p) => distanceKm(userLocation, [p.location_lng!, p.location_lat!]));
    return dists.length ? Math.min(...dists) : null;
  }, [filteredProducts, userLocation]);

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
        if (e?.code !== 'ERR_CANCELED' && e?.name !== 'CanceledError') setSearchResults([]);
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

  /* ── Rotas: utilizador → todos os produtos filtrados (até 4 mais próximos) ── */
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

  const selectProduct = useCallback((p: Product) => {
    setSelectedProduct(p);
    setTrackedProduct(null);
    setSnap((current) => (current === 'full' ? 'half' : current === 'peek' ? 'half' : current));
  }, []);

  const clickProductInList = useCallback(
    (p: Product) => {
      selectProduct(p);
      if (p.location_lat && p.location_lng)
        setFlyTarget({ lat: p.location_lat, lng: p.location_lng, zoom: 14 });
    },
    [selectProduct]
  );

  const recenterOnUser = useCallback(() => {
    if (userLocation && mapInstanceRef.current)
      setFlyTarget({ lat: userLocation[1], lng: userLocation[0], zoom: 13 });
  }, [userLocation]);

  const handleMapReady = useCallback((map: L.Map) => {
    if (mapInstanceRef.current === map) return;
    mapInstanceRef.current = map;
    L.control.zoom({ position: 'topright' }).addTo(map);
  }, []);

  /* ── Painel arrastável: toque alterna, arrastar sobe/desce entre estados ── */
  const dragStartY = useRef<number | null>(null);
  const SNAPS: Snap[] = ['peek', 'half', 'full'];
  const moveSnap = (direction: 1 | -1) =>
    setSnap((current) => SNAPS[Math.min(2, Math.max(0, SNAPS.indexOf(current) + direction))]);

  const panelMode: 'track' | 'product' | 'list' = trackedProduct
    ? 'track'
    : selectedProduct
      ? 'product'
      : 'list';
  const panelHidden = panelMode === 'list' && !showProductsList;

  const distanceText = (p: Product): string | null => {
    const route = allRoutes[p.id];
    if (route)
      return `${route.km.toFixed(1)} km${route.mins ? ` · ${formatDuration(route.mins * 60)}` : ''}`;
    if (userLocation && p.location_lat != null && p.location_lng != null)
      return `${distanceKm(userLocation, [p.location_lng, p.location_lat])} km`;
    return null;
  };

  const productImage = (p: Product) => p.images?.[0] || p.image_url;

  /* ── Conteúdo do painel: rastreio ────────────────────────────────────────── */
  const renderTracking = (product: Product) => {
    const freight = freightLoads.find((load) => load.product_id === product.id);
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
        icon: <Leaf size={14} aria-hidden="true" />,
        title: 'Colhido',
        date: new Date(product.harvest_date).toLocaleDateString('pt-AO'),
        sub: `Machamba · ${product.farmer_name}`,
      },
      {
        state: freight ? 'done' : 'pending',
        icon: <User size={14} aria-hidden="true" />,
        title: 'Recolhido pelo agente',
        date: freight ? 'Operação registada' : 'Ainda não registado',
        sub: freight?.origin_label || 'Sem frete associado a este produto',
      },
      {
        state: isDelivered ? 'done' : isInTransit ? 'active' : 'pending',
        icon: <Package size={14} aria-hidden="true" />,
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
        icon: <CheckCircle size={14} aria-hidden="true" />,
        title: 'Entrega',
        date:
          isDelivered && freight?.delivered_at
            ? new Date(freight.delivered_at).toLocaleString('pt-AO')
            : 'Ainda não concluída',
        sub: freight?.destination_label || 'Destino não registado',
      },
    ];
    return (
      <>
        <ol
          aria-label="Etapas da rastreabilidade"
          style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}
        >
          {steps.map((s, i) => {
            const color = s.state === 'pending' ? T.faint : s.state === 'active' ? T.goldL : T.g600;
            return (
              <li
                key={s.title}
                aria-current={s.state === 'active' ? 'step' : undefined}
                style={{
                  display: 'flex',
                  gap: 12,
                  position: 'relative',
                  paddingBottom: i < steps.length - 1 ? 18 : 0,
                }}
              >
                {i < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 15,
                      top: 32,
                      bottom: 0,
                      width: 3,
                      borderRadius: 2,
                      background: s.state === 'done' ? T.g600 : T.rule,
                    }}
                  />
                )}
                <span
                  className={s.state === 'active' ? 'fu-ring' : undefined}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    color: s.state === 'pending' ? color : T.white,
                    background:
                      s.state === 'pending' ? T.canvas : s.state === 'active' ? T.goldL : T.g600,
                    border: s.state === 'pending' ? `2px solid ${T.rule}` : 'none',
                  }}
                >
                  {s.icon}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: T.ink }}>{s.title}</div>
                  <div style={{ fontSize: 13, color: T.mid, marginTop: 2 }}>{s.date}</div>
                  <div style={{ fontSize: 12.5, color: T.faint, marginTop: 1 }}>{s.sub}</div>
                </div>
              </li>
            );
          })}
        </ol>
        {freight && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Tile
              label="Estado da rota"
              value={isDelivered ? '100%' : hasLiveLocation ? 'GPS actualizado' : 'Sem GPS'}
            />
            <Tile
              label="Rota prevista"
              value={
                freight.route_distance_km != null
                  ? `${Number(freight.route_distance_km).toFixed(1)} km`
                  : 'Indisponível'
              }
            />
            {location && (
              <div style={{ gridColumn: '1 / -1' }}>
                <Tile
                  label="Última posição"
                  value={new Date(location.recorded_at).toLocaleString('pt-AO')}
                />
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  /* ── Conteúdo do painel: detalhe do produto ──────────────────────────────── */
  const renderProduct = (p: Product) => {
    const unit = p.sale_unit || 'kg';
    const route = allRoutes[p.id];
    const km =
      route?.km ??
      (userLocation && p.location_lat && p.location_lng
        ? distanceKm(userLocation, [p.location_lng, p.location_lat])
        : null);
    const isFav = favorites.has(p.id);
    const image = productImage(p);
    return (
      <>
        {image && (
          <div
            style={{
              borderRadius: 16,
              overflow: 'hidden',
              height: 150,
              background: T.g50,
              flexShrink: 0,
            }}
          >
            <img
              src={image}
              alt={p.product_type}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <Tile label="Preço" value={`${p.price.toLocaleString('pt-AO')} Kz/${unit}`} />
          <Tile label="Quantidade" value={`${p.quantity} ${unit}`} />
          <Tile
            label="Colheita"
            value={new Date(p.harvest_date).toLocaleDateString('pt-AO', {
              day: '2-digit',
              month: 'short',
            })}
          />
          <Tile label="Localização" value={p.municipality_id || '—'} />
        </div>
        {km != null && (
          <div
            className="fu-reveal"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 14,
              background: T.g50,
              color: T.g700,
              fontWeight: 800,
              fontSize: 14,
            }}
          >
            <Navigation size={17} color={T.g600} aria-hidden="true" />A {km} km de ti
            {route?.mins ? ` · ${formatDuration(route.mins * 60)}` : ''}
          </div>
        )}
        {(p.farmer_phone || p.farmer_email) && (
          <div
            style={{
              display: 'grid',
              gap: 2,
              padding: '4px 14px',
              borderRadius: 14,
              background: T.canvas,
            }}
          >
            {p.farmer_phone && (
              <a
                href={`tel:${p.farmer_phone}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  minHeight: 44,
                  gap: 10,
                  fontSize: 14,
                  fontWeight: 700,
                  color: T.g700,
                  textDecoration: 'none',
                }}
              >
                <Phone size={15} color={T.g600} aria-hidden="true" /> {p.farmer_phone}
              </a>
            )}
            {p.farmer_email && (
              <a
                href={`mailto:${p.farmer_email}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  minHeight: 44,
                  gap: 10,
                  fontSize: 14,
                  fontWeight: 700,
                  color: T.g700,
                  textDecoration: 'none',
                  overflowWrap: 'anywhere',
                }}
              >
                <Mail size={15} color={T.g600} aria-hidden="true" /> {p.farmer_email}
              </a>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn
            block
            onClick={() => handleContact(p)}
            icon={<MessageSquare size={16} aria-hidden="true" />}
          >
            Contactar
          </Btn>
          <IconBtn
            label={isFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            onClick={() => handleFavorite(p.id)}
          >
            <Heart
              size={18}
              color={isFav ? T.danger : T.g900}
              fill={isFav ? T.danger : 'none'}
              aria-hidden="true"
            />
          </IconBtn>
        </div>
        <Btn
          variant="soft"
          block
          onClick={() => setTrackedProduct(p)}
          icon={<Navigation size={16} aria-hidden="true" />}
        >
          Rastrear este produto
        </Btn>
      </>
    );
  };

  /* ── Conteúdo do painel: lista ───────────────────────────────────────────── */
  const renderList = () => (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Tile
          label="Preço médio"
          value={statsData.count ? `${statsData.avgPrice.toLocaleString('pt-AO')} Kz` : '—'}
        />
        <Tile label="Mais próximo" value={nearestKm != null ? `${nearestKm} km` : '—'} />
      </div>
      {sortedProducts.length === 0 ? (
        <div style={{ padding: '28px 12px', textAlign: 'center' }}>
          <Package
            size={28}
            color={T.faint}
            aria-hidden="true"
            style={{ display: 'block', margin: '0 auto 10px' }}
          />
          <p style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800 }}>Sem resultados</p>
          <p style={{ margin: '0 0 12px', fontSize: 13.5, color: T.mid }}>
            Ajusta os filtros e tenta novamente.
          </p>
          {(filters.productType || filters.radius < 2000) && (
            <Btn
              variant="soft"
              onClick={() => setFilters({ ...filters, productType: '', radius: 2000 })}
            >
              Limpar filtros
            </Btn>
          )}
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
          {sortedProducts.slice(0, visibleCount).map((p) => {
            const image = productImage(p);
            const dist = distanceText(p);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="fu-press"
                  onClick={() => clickProductInList(p)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 8px',
                    border: 0,
                    borderRadius: 14,
                    background: 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    fontFamily: FONT,
                    color: T.ink,
                  }}
                >
                  <span
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 14,
                      overflow: 'hidden',
                      background: T.g50,
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {image ? (
                      <img
                        src={image}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Leaf size={22} color={T.g600} aria-hidden="true" />
                    )}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span
                      style={{
                        display: 'block',
                        fontSize: 15,
                        fontWeight: 800,
                        letterSpacing: '-0.01em',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.product_type}
                    </span>
                    <span
                      style={{
                        display: 'block',
                        marginTop: 2,
                        fontSize: 13,
                        color: T.mid,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.farmer_name} · {p.quantity} {p.sale_unit || 'kg'}
                    </span>
                    {dist && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          marginTop: 4,
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: T.g600,
                        }}
                      >
                        <Navigation size={12} aria-hidden="true" /> {dist}
                      </span>
                    )}
                  </span>
                  <span style={{ textAlign: 'right', flexShrink: 0 }}>
                    <span
                      style={{ display: 'block', fontSize: 16, fontWeight: 800, color: T.g700 }}
                    >
                      {p.price.toLocaleString('pt-AO')} Kz
                    </span>
                    <span style={{ display: 'block', fontSize: 12, color: T.faint }}>
                      /{p.sale_unit || 'kg'}
                    </span>
                  </span>
                  <ChevronRight
                    size={16}
                    color={T.faint}
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {sortedProducts.length > visibleCount && (
        <Btn variant="soft" onClick={() => setVisibleCount((count) => count + LIST_PAGE)}>
          Mostrar mais ({sortedProducts.length - visibleCount})
        </Btn>
      )}
    </>
  );

  /* ── Render ─────────────────────────────────────────────────────────────── */
  const panelTitle =
    panelMode === 'track'
      ? 'Rastreabilidade'
      : panelMode === 'product'
        ? selectedProduct!.product_type
        : 'Produtos perto de ti';
  const panelSubtitle =
    panelMode === 'track'
      ? trackedProduct!.product_type
      : panelMode === 'product'
        ? `${selectedProduct!.farmer_name}${selectedProduct!.farmer_rating ? ` · ★ ${selectedProduct!.farmer_rating.toFixed(1)}` : ''}`
        : null;

  return (
    <div
      className="mv-root relative w-full h-screen overflow-hidden"
      role="region"
      aria-label="Mapa de produtos agrícolas"
      aria-disabled={readOnly || undefined}
      ref={(element) => element?.toggleAttribute('inert', readOnly)}
      data-snap={snap}
      data-hidden={panelHidden ? 'true' : 'false'}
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
          <MapController flyToTarget={flyTarget} onReady={handleMapReady} />
          <MapTileLayer />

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
                  eventHandlers={{ click: () => selectProduct(p) }}
                >
                  <Tooltip direction="top" offset={[0, -34]}>
                    {p.product_type} · {Number(p.price).toLocaleString('pt-AO')} Kz/
                    {p.sale_unit || 'kg'}
                  </Tooltip>
                </Marker>
              )
          )}

          {/* Linhas utilizador → produtos próximos */}
          {Object.entries(allRoutes).map(([id, route]) => {
            const product = filteredProducts.find((p) => p.id === id);
            return (
              <Polyline
                key={id}
                positions={route.coords}
                pathOptions={{ color: T.g600, weight: 2, opacity: 0.45, dashArray: '4 6' }}
                eventHandlers={{ click: () => product && selectProduct(product) }}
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

      {/* ══ BARRA SUPERIOR: voltar, pesquisa, filtros, avisos ═══════════════ */}
      <div className="mv-top">
        <div className="mv-bar">
          <IconBtn label="Voltar" onClick={() => navigate('/app')}>
            <ArrowLeft size={19} aria-hidden="true" />
          </IconBtn>
          <div className="mv-search">
            <Search size={17} color={T.faint} aria-hidden="true" style={{ flexShrink: 0 }} />
            <input
              type="text"
              value={searchText}
              onChange={(e) => handleSearch(e.target.value)}
              aria-label="Pesquisar localização em Angola"
              placeholder="Para onde queres ver produtos?"
            />
            {searchLoading && (
              <span
                className="fu-spin"
                aria-hidden="true"
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  border: `2px solid ${T.g100}`,
                  borderTopColor: T.g600,
                  flexShrink: 0,
                }}
              />
            )}
            {searchText && (
              <button
                type="button"
                aria-label="Limpar pesquisa"
                className="mv-clear"
                onClick={() => {
                  setSearchText('');
                  setSearchResults([]);
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            {searchResults.length > 0 && (
              <div
                className="mv-results fu-reveal"
                role="listbox"
                aria-label="Resultados da pesquisa"
              >
                {searchResults.map((r, i) => (
                  <button
                    key={r.place_id || i}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => selectSearchResult(r)}
                  >
                    <span className="mv-pin">
                      <MapPin size={15} color={T.g600} aria-hidden="true" />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 14,
                          fontWeight: 800,
                          color: T.ink,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.display_name.split(',')[0]}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 12.5,
                          color: T.mid,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {r.display_name}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <IconBtn label="Filtros" onClick={() => setShowFilters(true)}>
            <Sliders size={18} aria-hidden="true" />
          </IconBtn>
        </div>

        <div className="mv-chips fu-scroll-x">
          {QUICK_PRODUCTS.map((item) => (
            <Chip
              key={item}
              active={filters.productType === item}
              onClick={() =>
                setFilters({ ...filters, productType: filters.productType === item ? '' : item })
              }
            >
              {item}
            </Chip>
          ))}
          {filters.productType && !QUICK_PRODUCTS.includes(filters.productType) && (
            <Chip
              active
              icon={<X size={12} aria-hidden="true" />}
              onClick={() => setFilters({ ...filters, productType: '' })}
            >
              {filters.productType}
            </Chip>
          )}
        </div>

        <div className="mv-banners">
          {!isOnline && (
            <Notice icon={WifiOff} tone="error">
              Sem ligação à internet — a mostrar dados em cache.
            </Notice>
          )}
          {mapError && isOnline && (
            <div role="status">
              <Notice icon={AlertCircle} tone="error">
                {mapError}{' '}
                <button
                  type="button"
                  onClick={() => fetchProducts()}
                  style={{
                    border: 0,
                    background: 'transparent',
                    color: T.g700,
                    fontWeight: 800,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    fontFamily: FONT,
                    fontSize: 13.5,
                    padding: 0,
                  }}
                >
                  Tentar novamente
                </button>
              </Notice>
            </div>
          )}
          {locationError && (
            <Notice icon={AlertCircle} tone="warn">
              {locationError}
            </Notice>
          )}
        </div>
      </div>

      {/* ══ BOTÕES FLUTUANTES ═══════════════════════════════════════════════ */}
      <div className="mv-fabs">
        <IconBtn
          label={userLocation ? 'Centrar na minha localização' : 'Localização indisponível'}
          onClick={recenterOnUser}
          disabled={!userLocation}
        >
          <LocateFixed size={19} aria-hidden="true" />
        </IconBtn>
        {panelMode === 'list' && (
          <IconBtn
            label={showProductsList ? 'Ocultar lista' : 'Mostrar lista'}
            onClick={() => setShowProductsList((value) => !value)}
          >
            {showProductsList ? (
              <EyeOff size={19} aria-hidden="true" />
            ) : (
              <Eye size={19} aria-hidden="true" />
            )}
          </IconBtn>
        )}
      </div>

      {/* ══ PAINEL: lista, detalhe do produto ou rastreio ═══════════════════ */}
      {!panelHidden && (
        <section className="mv-panel" aria-label={panelTitle}>
          <div
            className="mv-grab"
            role="button"
            tabIndex={0}
            aria-label="Alterar altura do painel"
            onPointerDown={(event) => {
              dragStartY.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={(event) => {
              const start = dragStartY.current;
              dragStartY.current = null;
              if (start == null) return;
              const dy = event.clientY - start;
              if (dy < -36) moveSnap(1);
              else if (dy > 36) moveSnap(-1);
              else
                setSnap((current) =>
                  current === 'peek' ? 'half' : current === 'half' ? 'full' : 'half'
                );
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp') moveSnap(1);
              if (event.key === 'ArrowDown') moveSnap(-1);
              if (event.key === 'Enter' || event.key === ' ')
                setSnap((current) =>
                  current === 'peek' ? 'half' : current === 'half' ? 'full' : 'half'
                );
            }}
          >
            <span />
          </div>

          <div className="mv-head">
            {panelMode !== 'list' && (
              <IconBtn
                label="Voltar à lista"
                onClick={() => {
                  if (panelMode === 'track') setTrackedProduct(null);
                  else setSelectedProduct(null);
                }}
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </IconBtn>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 19,
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {panelTitle}
              </h2>
              {panelSubtitle ? (
                <p style={{ margin: '2px 0 0', fontSize: 13, color: T.mid, fontWeight: 600 }}>
                  {panelSubtitle}
                </p>
              ) : (
                <p
                  style={{
                    margin: '2px 0 0',
                    fontSize: 13,
                    color: T.mid,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span>
                    <CountUp value={statsData.count} /> produtos
                  </span>
                  {inTransitCount > 0 && <Pill attention>{inTransitCount} em trânsito</Pill>}
                </p>
              )}
            </div>
            {panelMode === 'product' && (
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div
                  style={{ fontSize: 20, fontWeight: 800, color: T.g700, letterSpacing: '-0.02em' }}
                >
                  {selectedProduct!.price.toLocaleString('pt-AO')} Kz
                </div>
                <div style={{ fontSize: 12, color: T.faint }}>
                  /{selectedProduct!.sale_unit || 'kg'}
                </div>
              </div>
            )}
            {panelMode !== 'list' && (
              <IconBtn
                label="Fechar"
                onClick={() => {
                  setTrackedProduct(null);
                  setSelectedProduct(null);
                }}
              >
                <X size={18} aria-hidden="true" />
              </IconBtn>
            )}
          </div>

          <div
            className="mv-body"
            key={panelMode + (selectedProduct?.id ?? '') + (trackedProduct?.id ?? '')}
          >
            {panelMode === 'track' && renderTracking(trackedProduct!)}
            {panelMode === 'product' && renderProduct(selectedProduct!)}
            {panelMode === 'list' && renderList()}
          </div>

          {lastUpdated && panelMode === 'list' && (
            <div className="mv-foot">
              <span
                className="fu-dot"
                aria-hidden="true"
                style={{ width: 7, height: 7, borderRadius: '50%', background: T.g600 }}
              />
              Atualizado às{' '}
              {lastUpdated.toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' })}
            </div>
          )}
        </section>
      )}

      {/* ══ FILTROS ═════════════════════════════════════════════════════════ */}
      <Sheet
        open={showFilters}
        onClose={() => setShowFilters(false)}
        title="Filtros"
        subtitle="Refina os produtos mostrados no mapa e na lista."
        footer={
          <>
            <Btn
              variant="soft"
              onClick={() => setFilters({ ...filters, productType: '', radius: 2000 })}
            >
              Limpar
            </Btn>
            <Btn
              block
              onClick={() => setShowFilters(false)}
              icon={<CheckCircle size={16} aria-hidden="true" />}
            >
              Ver {filteredProducts.length} produto{filteredProducts.length === 1 ? '' : 's'}
            </Btn>
          </>
        }
      >
        <label className="fu-label">
          <span>Tipo de produto</span>
          <input
            type="text"
            className="fu-field"
            placeholder="Ex: Milho, Feijão..."
            value={filters.productType}
            onChange={(e) => setFilters({ ...filters, productType: e.target.value })}
          />
        </label>
        <div className="fu-scroll-x">
          {QUICK_PRODUCTS.map((item) => (
            <Chip
              key={item}
              active={filters.productType === item}
              onClick={() =>
                setFilters({ ...filters, productType: filters.productType === item ? '' : item })
              }
            >
              {item}
            </Chip>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <label htmlFor="mv-radius" style={{ fontSize: 14, fontWeight: 700 }}>
              Raio de busca
            </label>
            <strong style={{ fontSize: 18, color: T.g700 }}>{filters.radius} km</strong>
          </div>
          <input
            id="mv-radius"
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
            <p className="fu-hint" style={{ margin: 0 }}>
              Activa a localização para usar o raio.
            </p>
          )}
        </div>
      </Sheet>

      {/* Loading overlay */}
      {loading && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center"
          style={{ background: 'rgba(255,255,255,.4)', backdropFilter: 'blur(2px)' }}
        >
          <Loader compact />
        </div>
      )}

      <div className="mv-attr">
        Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>{' '}
        · Tiles © OpenStreetMap
      </div>

      <FreightUIStyles />
      <style>{`
        * { box-sizing: border-box; }
        html, body, #root { height: 100%; margin: 0; padding: 0; }
        .mv-root { isolation: isolate; background: #eef2ed !important; color: ${T.ink}; --mv-sheet: 0px; }
        .leaflet-top, .leaflet-bottom { z-index: 20 !important; }
        .leaflet-container { font-family: ${FONT} !important; }
        .leaflet-marker-icon { transition: transform .2s ease; }
        .leaflet-control-zoom { margin-top: 132px !important; margin-right: 16px !important; border: none !important; overflow: hidden; border-radius: 14px !important; box-shadow: 0 8px 22px rgba(20,43,28,.14) !important; }
        .leaflet-control-zoom a { width: 44px !important; height: 44px !important; line-height: 44px !important; border-radius: 0 !important; border-bottom: 1px solid #edf1ed !important; }
        @keyframes alPulse { 0% { box-shadow: 0 0 0 0 rgba(8,128,60,.45) } 70% { box-shadow: 0 0 0 14px rgba(8,128,60,0) } 100% { box-shadow: 0 0 0 0 rgba(8,128,60,0) } }
        .al-pulse { animation: alPulse 2s ease-out infinite; }
        .al-route-tip { background: ${T.ink} !important; color: #fff !important; border: none !important; font-weight: 700 !important; font-size: 12px !important; padding: 5px 9px !important; border-radius: 12px !important; box-shadow: 0 4px 12px rgba(0,0,0,.2) !important; }
        .al-route-tip::before { border-top-color: ${T.ink} !important; }

        .mv-top { position: absolute; z-index: 35; top: calc(12px + env(safe-area-inset-top, 0px)); left: 12px; right: 12px; display: flex; flex-direction: column; gap: 8px; pointer-events: none; max-width: 640px; }
        .mv-top > * { pointer-events: auto; }
        .mv-bar { display: flex; align-items: center; gap: 8px; }
        .mv-bar > button { background: ${T.white}; box-shadow: 0 6px 20px rgba(20,43,28,.14); }
        .mv-search { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 14px; border-radius: 999px; background: ${T.white}; box-shadow: 0 6px 20px rgba(20,43,28,.14); }
        .mv-search input { flex: 1; min-width: 0; border: 0; background: transparent; font: inherit; font-size: 16px; font-weight: 600; color: ${T.ink}; min-height: 44px; outline: none; }
        .mv-search:focus-within { box-shadow: 0 0 0 3px ${T.g600}, 0 6px 20px rgba(20,43,28,.14); }
        .mv-clear { width: 28px; height: 28px; border-radius: 50%; border: 0; background: ${T.g50}; color: ${T.g900}; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
        .mv-results { position: absolute; top: calc(100% + 8px); left: 0; right: 0; background: ${T.white}; border-radius: 18px; box-shadow: 0 16px 48px rgba(20,43,28,.2); overflow: hidden; z-index: 5; }
        .mv-results button { width: 100%; min-height: 56px; text-align: left; padding: 8px 14px; border: 0; border-bottom: 1px solid ${T.rule}; background: transparent; cursor: pointer; display: flex; align-items: center; gap: 12px; font-family: inherit; }
        .mv-results button:last-child { border-bottom: 0; }
        .mv-results button:hover { background: ${T.g50}; }
        .mv-pin { width: 32px; height: 32px; border-radius: 50%; background: ${T.g50}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .mv-chips .fu-press, .mv-chips span { box-shadow: 0 4px 12px rgba(20,43,28,.12); }
        .mv-chips button[aria-pressed="false"] { background: ${T.white}; }
        .mv-banners { display: grid; gap: 6px; }

        .mv-fabs { position: absolute; z-index: 31; right: 16px; display: flex; flex-direction: column; gap: 10px; bottom: min(calc(var(--mv-sheet) + 16px), calc(100dvh - 260px)); transition: bottom .35s cubic-bezier(.3,.8,.3,1); }
        .mv-fabs > button { background: ${T.white}; box-shadow: 0 8px 22px rgba(20,43,28,.18); }

        .mv-panel { position: absolute; z-index: 30; display: flex; flex-direction: column; background: ${T.white}; box-shadow: 0 -10px 40px rgba(20,43,28,.18); }
        .mv-grab { display: flex; justify-content: center; padding: 10px 0 6px; cursor: grab; touch-action: none; flex-shrink: 0; }
        .mv-grab span { width: 44px; height: 5px; border-radius: 3px; background: ${T.rule}; }
        .mv-head { display: flex; align-items: center; gap: 10px; padding: 2px 16px 12px; flex-shrink: 0; }
        .mv-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 20px; display: flex; flex-direction: column; gap: 12px; animation: fuReveal .25s ease-out both; -webkit-overflow-scrolling: touch; }
        .mv-foot { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 8px 16px calc(8px + env(safe-area-inset-bottom, 0px)); font-size: 12.5px; font-weight: 700; color: ${T.mid}; border-top: 1px solid ${T.rule}; flex-shrink: 0; }
        .mv-attr { position: absolute; z-index: 29; right: 8px; bottom: 4px; padding: 3px 8px; border-radius: 8px; background: rgba(255,255,255,.88); font-size: 10.5px; color: ${T.faint}; line-height: 1.35; transition: bottom .35s cubic-bezier(.3,.8,.3,1); }
        .mv-attr a { color: ${T.g700}; }

        @media (max-width: 899px) {
          .mv-root[data-snap="peek"] { --mv-sheet: calc(150px + env(safe-area-inset-bottom, 0px)); }
          .mv-root[data-snap="half"] { --mv-sheet: 46dvh; }
          .mv-root[data-snap="full"] { --mv-sheet: calc(100dvh - 150px); }
          .mv-root[data-hidden="true"] { --mv-sheet: 0px; }
          .mv-panel { left: 0; right: 0; bottom: 0; height: var(--mv-sheet); border-radius: 24px 24px 0 0; transition: height .35s cubic-bezier(.3,.8,.3,1); }
          .mv-attr { bottom: calc(var(--mv-sheet) + 4px); right: auto; left: 8px; }
        }
        @media (min-width: 900px) {
          .mv-top { left: 20px; width: 400px; max-width: 400px; }
          .mv-panel { left: 20px; top: 190px; bottom: 20px; width: 400px; border-radius: 22px; box-shadow: 0 18px 50px rgba(20,43,28,.2); }
          .mv-grab { display: none; }
          .mv-head { padding-top: 16px; }
          .mv-fabs { bottom: 28px; right: 20px; }
          .leaflet-control-zoom { margin-top: 20px !important; margin-right: 20px !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .al-pulse { animation: none !important; }
          .mv-panel, .mv-fabs, .mv-attr, .mv-body { transition: none !important; animation: none !important; }
        }
      `}</style>
      <SatelliteMonitor />
    </div>
  );
};

export default MapView;

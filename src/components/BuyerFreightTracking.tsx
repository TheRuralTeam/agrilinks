import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock3, MapPin, RadioTower } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { FreightRouteMap } from './FreightRouteMap';
import { calculateFreightRoute, type FreightRoute } from '../lib/freightGeo';
import { T } from '../lib/brand';

const TOMATO = '#E5482F';
const TOMATO_TEXT = '#B8341E';
const TOMATO_SOFT = '#FBE9E5';

type Load = {
  id: string;
  status: string;
  supplier_handover_confirmed_at?: string | null;
  driver_pickup_confirmed_at?: string | null;
  driver_delivery_confirmed_at?: string | null;
  buyer_receipt_confirmed_at?: string | null;
  origin_label: string | null;
  destination_label: string | null;
  origin_lat: number | null;
  origin_lng: number | null;
  destination_lat: number | null;
  destination_lng: number | null;
  pickup_window_start?: string | null;
  pickup_window_end?: string | null;
  expected_arrival_at?: string | null;
  route_duration_minutes?: number | null;
  route_distance_km?: number | null;
};
type Position = {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  speed_mps: number | null;
  heading_deg: number | null;
  recorded_at: string;
  captured_at?: string | null;
  received_at?: string | null;
};

const statusLabel: Record<string, string> = {
  accepted: 'Motorista atribuído · a preparar recolha',
  at_pickup: 'Motorista no local de recolha',
  in_transit: 'Em transporte',
  delivered: 'Entrega declarada pelo motorista',
  cancelled: 'Transporte cancelado',
};

export default function BuyerFreightTracking({ load }: { load: Load }) {
  const [position, setPosition] = useState<Position | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastCheck, setLastCheck] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [roadRoute, setRoadRoute] = useState<FreightRoute | null>(null);
  const [routeError, setRouteError] = useState(false);
  const lastRouteRequest = useRef<{
    loadId: string;
    origin: [number, number];
    destination: [number, number];
  } | null>(null);
  const routeAbortController = useRef<AbortController | null>(null);
  const positionLatitude = position?.latitude ?? null;
  const positionLongitude = position?.longitude ?? null;
  const liveDriverPoint = useMemo<[number, number] | null>(
    () =>
      positionLatitude != null && positionLongitude != null
        ? [positionLatitude, positionLongitude]
        : null,
    [positionLatitude, positionLongitude]
  );

  useEffect(() => {
    let active = true;
    const liveTrackingAllowed =
      load.status === 'in_transit' &&
      Boolean(load.supplier_handover_confirmed_at) &&
      Boolean(load.driver_pickup_confirmed_at) &&
      !load.driver_delivery_confirmed_at;
    const readFinalPosition =
      load.status === 'delivered' || Boolean(load.driver_delivery_confirmed_at);
    if (!liveTrackingAllowed && !readFinalPosition) {
      setPosition(null);
      setLoading(false);
      setReadError(false);
      return () => {
        active = false;
      };
    }

    const refresh = async () => {
      const { data, error } = await (supabase as any)
        .from('freight_load_locations')
        .select(
          'latitude,longitude,accuracy_m,speed_mps,heading_deg,recorded_at,captured_at,received_at'
        )
        .eq('freight_load_id', load.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setReadError(true);
      } else {
        setReadError(false);
        setPosition(data as Position | null);
      }
      setLastCheck(new Date().toISOString());
      setLoading(false);
    };

    setLoading(true);
    void refresh();
    if (!liveTrackingAllowed) {
      return () => {
        active = false;
      };
    }
    const channel = supabase
      .channel('buyer-freight-location-' + load.id)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'freight_load_locations',
          filter: 'freight_load_id=eq.' + load.id,
        },
        (payload) => {
          if (payload.new && typeof payload.new === 'object' && 'latitude' in payload.new) {
            setPosition(payload.new as Position);
            setReadError(false);
          }
        }
      )
      .subscribe();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [
    load.id,
    load.status,
    load.supplier_handover_confirmed_at,
    load.driver_pickup_confirmed_at,
    load.driver_delivery_confirmed_at,
  ]);

  useEffect(
    () => () => {
      routeAbortController.current?.abort();
    },
    []
  );

  useEffect(() => {
    const plannedOrigin: [number, number] | null =
      load.origin_lat != null && load.origin_lng != null
        ? [load.origin_lat, load.origin_lng]
        : null;
    const destinationPoint: [number, number] | null =
      load.destination_lat != null && load.destination_lng != null
        ? [load.destination_lat, load.destination_lng]
        : null;
    const liveOrigin: [number, number] | null =
      load.status === 'in_transit' && liveDriverPoint ? liveDriverPoint : plannedOrigin;
    if (!liveOrigin || !destinationPoint) {
      routeAbortController.current?.abort();
      routeAbortController.current = null;
      setRoadRoute(null);
      setRouteError(false);
      lastRouteRequest.current = null;
      return;
    }
    const previous = lastRouteRequest.current;
    const distanceKm = (a: [number, number], b: [number, number]) => {
      const rad = (value: number) => (value * Math.PI) / 180;
      const dLat = rad(b[0] - a[0]);
      const dLng = rad(b[1] - a[1]);
      const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    };
    if (
      previous &&
      previous.loadId === load.id &&
      distanceKm(previous.origin, liveOrigin) < 0.75 &&
      distanceKm(previous.destination, destinationPoint) < 0.05
    )
      return;

    lastRouteRequest.current = {
      loadId: load.id,
      origin: liveOrigin,
      destination: destinationPoint,
    };
    routeAbortController.current?.abort();
    const controller = new AbortController();
    routeAbortController.current = controller;
    void calculateFreightRoute(liveOrigin, destinationPoint, controller.signal)
      .then((route) => {
        setRoadRoute(route);
        setRouteError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRouteError(true);
      });
  }, [
    load.id,
    load.status,
    load.origin_lat,
    load.origin_lng,
    load.destination_lat,
    load.destination_lng,
    liveDriverPoint,
  ]);

  const capturedAt = position ? new Date(position.captured_at || position.recorded_at) : null;
  const ageMs = capturedAt ? Math.max(0, Date.now() - capturedAt.getTime()) : null;
  const stale = ageMs != null && ageMs > 120000;
  const driverPoint: [number, number] | null = position
    ? [position.latitude, position.longitude]
    : null;
  const origin: [number, number] | null =
    load.origin_lat != null && load.origin_lng != null ? [load.origin_lat, load.origin_lng] : null;
  const destination: [number, number] | null =
    load.destination_lat != null && load.destination_lng != null
      ? [load.destination_lat, load.destination_lng]
      : null;
  const isLiveTracking =
    load.status === 'in_transit' &&
    Boolean(load.supplier_handover_confirmed_at) &&
    Boolean(load.driver_pickup_confirmed_at) &&
    !load.driver_delivery_confirmed_at;
  const statusText = isLiveTracking
    ? !position
      ? 'A aguardar GPS'
      : stale
        ? 'GPS desactualizado'
        : 'Ao vivo'
    : statusLabel[load.status] || load.status;
  const distanceText = roadRoute
    ? `${roadRoute.distanceKm.toFixed(1)} km`
    : load.route_distance_km != null
      ? `${Math.round(load.route_distance_km)} km`
      : 'A calcular';
  const arrivalText =
    load.status === 'in_transit' && roadRoute
      ? new Date(Date.now() + roadRoute.durationMinutes * 60000).toLocaleTimeString('pt-AO', {
          timeZone: 'Africa/Luanda',
          hour: '2-digit',
          minute: '2-digit',
        })
      : load.expected_arrival_at
        ? new Date(load.expected_arrival_at).toLocaleString('pt-AO', {
            timeZone: 'Africa/Luanda',
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'A calcular';
  const pickupText = load.pickup_window_start
    ? new Date(load.pickup_window_start).toLocaleString('pt-AO', {
        timeZone: 'Africa/Luanda',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'A combinar';
  const gpsUpdateText = position
    ? `${capturedAt?.toLocaleTimeString('pt-AO') ?? 'Hora indisponível'}${stale ? ' · desactualizado' : ''}`
    : lastCheck
      ? `Consulta às ${new Date(lastCheck).toLocaleTimeString('pt-AO')}; sem posição GPS`
      : isLiveTracking
        ? 'À espera da primeira posição'
        : 'GPS após início do transporte';

  const hasMap = Boolean(origin || destination || driverPoint);
  const live = isLiveTracking && Boolean(position) && !stale;
  const note = readError
    ? 'Não foi possível actualizar a posição. O último registo pode estar desactualizado.'
    : routeError
      ? 'Trajecto rodoviário temporariamente indisponível; os pontos GPS continuam visíveis.'
      : loading
        ? 'A actualizar a localização…'
        : load.status === 'in_transit' && roadRoute
          ? 'A rota e a chegada estimada actualizam-se com o avanço do GPS.'
          : null;
  const warn = readError || routeError || stale;

  return (
    <section
      className="min-w-0 w-full"
      aria-label="Acompanhamento do transporte"
      style={{ display: 'grid', gap: 12 }}
    >
      {hasMap ? (
        <>
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              minHeight: 44,
              padding: '0 14px',
              borderRadius: 12,
              background: warn ? TOMATO_SOFT : live ? T.g50 : T.white,
              color: warn ? TOMATO_TEXT : T.ink,
              fontSize: 14,
              fontWeight: 800,
            }}
          >
            {live ? (
              <RadioTower
                size={18}
                className="fu-dot"
                style={{ color: TOMATO, flexShrink: 0 }}
                aria-hidden="true"
              />
            ) : stale ? (
              <AlertTriangle
                size={18}
                style={{ color: TOMATO_TEXT, flexShrink: 0 }}
                aria-hidden="true"
              />
            ) : (
              <Clock3 size={18} style={{ color: T.g600, flexShrink: 0 }} aria-hidden="true" />
            )}
            <span style={{ overflowWrap: 'anywhere' }}>{statusText}</span>
          </div>

          <div
            className="min-w-0 w-full overflow-hidden"
            style={{ background: T.g50, borderRadius: 12 }}
          >
            <FreightRouteMap
              origin={origin}
              destination={destination}
              route={roadRoute}
              driverLocation={driverPoint}
              driverLocationActive={isLiveTracking && !stale}
              animatedMarkers
              height="clamp(360px, 62dvh, 680px)"
            />
          </div>

          <p
            style={{ margin: 0, textAlign: 'right', color: T.faint, fontSize: 12, lineHeight: 1.4 }}
          >
            Map data ©{' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              style={{ color: T.g600, textDecoration: 'none' }}
            >
              OpenStreetMap contributors
            </a>
          </p>

          <div style={{ padding: 14, borderRadius: 12, background: T.white, color: T.ink }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
                alignItems: 'center',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, color: T.mid, fontSize: 12, fontWeight: 700 }}>Origem</p>
                <p
                  style={{
                    margin: '3px 0 0',
                    fontSize: 14,
                    fontWeight: 800,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {load.origin_label}
                </p>
              </div>
              <MapPin size={18} style={{ color: T.g600 }} aria-hidden="true" />
              <div style={{ minWidth: 0, textAlign: 'right' }}>
                <p style={{ margin: 0, color: T.mid, fontSize: 12, fontWeight: 700 }}>Destino</p>
                <p
                  style={{
                    margin: '3px 0 0',
                    fontSize: 14,
                    fontWeight: 800,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {/^GPS/i.test(load.destination_label ?? '')
                    ? 'Confirmado por GPS'
                    : load.destination_label}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MapMetric label="Recolha" value={pickupText} />
              <MapMetric label="Distância" value={distanceText} />
              <MapMetric label="Chegada estimada" value={arrivalText} />
              <MapMetric label="Último GPS" value={gpsUpdateText} />
            </div>

            {note && (
              <p
                style={{
                  margin: '12px 0 0',
                  color: warn ? TOMATO_TEXT : T.mid,
                  fontSize: 12,
                  lineHeight: 1.5,
                  overflowWrap: 'anywhere',
                }}
              >
                {note}
              </p>
            )}
          </div>
        </>
      ) : (
        <div
          style={{
            display: 'grid',
            minHeight: 256,
            placeItems: 'center',
            padding: 16,
            textAlign: 'center',
            borderRadius: 12,
            background: T.white,
            color: T.mid,
            fontSize: 14,
          }}
        >
          <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
            <MapPin size={24} aria-hidden="true" />
            <span>Coordenadas da rota ainda não disponíveis.</span>
          </div>
        </div>
      )}
      {load.status === 'delivered' && (
        <p style={{ margin: 0, color: T.mid, fontSize: 12, lineHeight: 1.5 }}>
          A localização deixou de ser actualizada após a confirmação de entrega. A posição
          apresentada é o último registo recebido.
        </p>
      )}
    </section>
  );
}

function MapMetric({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ minWidth: 0, borderRadius: 10, background: T.g50, padding: '8px 10px' }}>
      <p style={{ margin: 0, color: T.mid, fontSize: 12, fontWeight: 600 }}>{label}</p>
      <p
        style={{
          margin: '3px 0 0',
          fontSize: 13,
          fontWeight: 800,
          lineHeight: 1.35,
          color: T.ink,
          overflowWrap: 'anywhere',
        }}
      >
        {value}
      </p>
    </div>
  );
}

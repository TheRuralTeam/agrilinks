import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock3, MapPin, RadioTower } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { FreightRouteMap } from './FreightRouteMap';
import { calculateFreightRoute, type FreightRoute } from '../lib/freightGeo';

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
  const lastRouteRequest = useRef<{ loadId: string; origin: [number, number]; destination: [number, number] } | null>(null);
  const routeAbortController = useRef<AbortController | null>(null);
  const positionLatitude = position?.latitude ?? null;
  const positionLongitude = position?.longitude ?? null;
  const liveDriverPoint = useMemo<[number, number] | null>(() => positionLatitude != null && positionLongitude != null ? [positionLatitude, positionLongitude] : null, [positionLatitude, positionLongitude]);

  useEffect(() => {
    let active = true;
    const liveTrackingAllowed = load.status === 'in_transit'
      && Boolean(load.supplier_handover_confirmed_at)
      && Boolean(load.driver_pickup_confirmed_at)
      && !load.driver_delivery_confirmed_at;
    const readFinalPosition = load.status === 'delivered' || Boolean(load.driver_delivery_confirmed_at);
    if (!liveTrackingAllowed && !readFinalPosition) {
      setPosition(null);
      setLoading(false);
      setReadError(false);
      return () => { active = false; };
    }

    const refresh = async () => {
      const { data, error } = await (supabase as any).from('freight_load_locations')
        .select('latitude,longitude,accuracy_m,speed_mps,heading_deg,recorded_at,captured_at,received_at')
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
      return () => { active = false; };
    }
    const channel = supabase.channel('buyer-freight-location-' + load.id)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'freight_load_locations',
        filter: 'freight_load_id=eq.' + load.id,
      }, (payload) => {
        if (payload.new && typeof payload.new === 'object' && 'latitude' in payload.new) {
          setPosition(payload.new as Position);
          setReadError(false);
        }
      })
      .subscribe();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [load.id, load.status, load.supplier_handover_confirmed_at, load.driver_pickup_confirmed_at, load.driver_delivery_confirmed_at]);

  useEffect(() => () => { routeAbortController.current?.abort(); }, []);

  useEffect(() => {
    const plannedOrigin: [number, number] | null = load.origin_lat != null && load.origin_lng != null ? [load.origin_lat, load.origin_lng] : null;
    const destinationPoint: [number, number] | null = load.destination_lat != null && load.destination_lng != null ? [load.destination_lat, load.destination_lng] : null;
    const liveOrigin: [number, number] | null = load.status === 'in_transit' && liveDriverPoint
      ? liveDriverPoint
      : plannedOrigin;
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
      const rad = (value: number) => value * Math.PI / 180;
      const dLat = rad(b[0] - a[0]);
      const dLng = rad(b[1] - a[1]);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    };
    if (previous && previous.loadId === load.id &&
      distanceKm(previous.origin, liveOrigin) < 0.75 &&
      distanceKm(previous.destination, destinationPoint) < 0.05) return;

    lastRouteRequest.current = { loadId: load.id, origin: liveOrigin, destination: destinationPoint };
    routeAbortController.current?.abort();
    const controller = new AbortController();
    routeAbortController.current = controller;
    void calculateFreightRoute(liveOrigin, destinationPoint, controller.signal)
      .then(route => { setRoadRoute(route); setRouteError(false); })
      .catch(() => { if (!controller.signal.aborted) setRouteError(true); });
  }, [load.id, load.status, load.origin_lat, load.origin_lng, load.destination_lat, load.destination_lng, liveDriverPoint]);

  const capturedAt = position ? new Date(position.captured_at || position.recorded_at) : null;
  const receivedAt = position ? new Date(position.received_at || position.recorded_at) : null;
  const ageMs = capturedAt ? Math.max(0, Date.now() - capturedAt.getTime()) : null;
  const stale = ageMs != null && ageMs > 120000;
  const driverPoint: [number, number] | null = position ? [position.latitude, position.longitude] : null;
  const origin: [number, number] | null = load.origin_lat != null && load.origin_lng != null ? [load.origin_lat, load.origin_lng] : null;
  const destination: [number, number] | null = load.destination_lat != null && load.destination_lng != null ? [load.destination_lat, load.destination_lng] : null;

  return (
    <section className="mt-4 space-y-3 rounded-xl border p-4" aria-label="Acompanhamento do transporte">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="text-xs font-bold uppercase tracking-wide text-primary">Acompanhamento AgriLink</p><h3 className="mt-1 font-semibold">Localização do motorista</h3></div>
        <span className="rounded-full border px-2.5 py-1 text-xs font-semibold">{statusLabel[load.status] || load.status}</span>
      </div>
      {(load.pickup_window_start || load.expected_arrival_at) && (
        <div className="grid gap-2 rounded-xl border border-emerald-900/10 bg-emerald-50/60 p-3 text-sm sm:grid-cols-2">
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800/70">Janela de recolha</p><p className="mt-1 font-semibold text-emerald-950">{load.pickup_window_start ? new Date(load.pickup_window_start).toLocaleString('pt-AO',{timeZone:'Africa/Luanda',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}) : 'A confirmar'}{load.pickup_window_end ? ' – ' + new Date(load.pickup_window_end).toLocaleTimeString('pt-AO',{timeZone:'Africa/Luanda',hour:'2-digit',minute:'2-digit'}) : ''}</p></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800/70">Chegada estimada</p><p className="mt-1 font-semibold text-emerald-950">{load.expected_arrival_at ? new Date(load.expected_arrival_at).toLocaleString('pt-AO',{timeZone:'Africa/Luanda',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}) : 'A calcular após definição da rota'}</p></div>
        </div>
      )}
      {load.status === 'in_transit' && load.supplier_handover_confirmed_at && load.driver_pickup_confirmed_at && (
        <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
          {stale ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /> : <RadioTower className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
          <div>
            <p className="font-semibold">{!position ? 'A aguardar primeira posição GPS' : stale ? 'Sem atualização recente' : 'Posição recebida recentemente'}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {!position ? 'O mapa será atualizado assim que o dispositivo do motorista enviar uma posição válida.' :
                'Última captura: ' + capturedAt?.toLocaleString('pt-AO') + '. Recebida pelo servidor: ' + receivedAt?.toLocaleString('pt-AO') + '.'}
            </p>
          </div>
        </div>
      )}
      {origin || destination || driverPoint ? (
        <FreightRouteMap origin={origin} destination={destination} route={roadRoute} driverLocation={driverPoint} height={420} />
      ) : (
        <div className="grid min-h-36 place-items-center rounded-lg bg-muted/40 text-center text-sm text-muted-foreground"><MapPin className="mb-2 h-5 w-5" />Coordenadas da rota ainda não disponíveis.</div>
      )}
      {load.status === 'in_transit' && roadRoute && <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3"><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{position ? 'Distância restante' : 'Distância da rota'}</p><p className="mt-1 font-semibold">{roadRoute.distanceKm.toFixed(1)} km</p></div><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Tempo restante estimado</p><p className="mt-1 font-semibold">{Math.floor(roadRoute.durationMinutes / 60) ? Math.floor(roadRoute.durationMinutes / 60) + ' h ' : ''}{roadRoute.durationMinutes % 60} min</p></div><div className="col-span-2 rounded-lg bg-muted/40 p-3 sm:col-span-1"><p className="text-xs text-muted-foreground">Chegada estimada</p><p className="mt-1 font-semibold">{new Date(Date.now() + roadRoute.durationMinutes * 60000).toLocaleTimeString('pt-AO',{timeZone:'Africa/Luanda',hour:'2-digit',minute:'2-digit'})}</p></div></div>}
      {load.status === 'in_transit' && roadRoute && <p className="text-[10px] text-muted-foreground">A rota e o tempo restante são recalculados quando o GPS avança cerca de 750 m. A estimativa usa o perfil rodoviário, sem dados de trânsito em directo.</p>}
      {routeError && <p className="text-xs text-muted-foreground">Não foi possível calcular o trajecto rodoviário agora. O mapa mantém os pontos reais de origem, destino e GPS sem desenhar um percurso estimado.</p>}
      {position && (
        <div className="grid gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Última posição</p><p className="mt-1 font-medium tabular-nums">{position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}</p></div>
          <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Precisão GPS</p><p className="mt-1 font-medium">{position.accuracy_m != null ? '±' + Math.round(position.accuracy_m) + ' m' : 'Não informada'}</p></div>
          <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Velocidade reportada</p><p className="mt-1 font-medium">{position.speed_mps != null ? (position.speed_mps * 3.6).toFixed(0) + ' km/h' : 'Não disponível'}</p></div>
        </div>
      )}
      {readError && <p role="status" className="text-xs text-amber-700">Não foi possível atualizar a posição agora. A última posição apresentada, se existir, não deve ser considerada atual.</p>}
      {loading && <p className="text-xs text-muted-foreground">A consultar posição do motorista…</p>}
      {lastCheck && <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Clock3 size={12} /> Consulta verificada: {new Date(lastCheck).toLocaleTimeString('pt-AO')}</p>}
      {load.status === 'delivered' && <p className="text-xs text-muted-foreground">A localização deixou de ser actualizada após a confirmação de entrega pelo motorista. A posição apresentada é apenas o último registo recebido; a confirmação de recepção pelo comprador continua a ser uma etapa independente.</p>}
    </section>
  );
}

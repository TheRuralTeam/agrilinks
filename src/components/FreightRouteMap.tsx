import { useEffect } from 'react';
import L from 'leaflet';
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Tooltip,
  ZoomControl,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import MapTileLayer from './MapTileLayer';
import type { FreightCoordinate, FreightRoute } from '../lib/freightGeo';

export type FreightPointSelection = 'origin' | 'destination';

interface FreightRouteMapProps {
  origin: FreightCoordinate | null;
  destination: FreightCoordinate | null;
  route?: FreightRoute | null;
  driverLocation?: FreightCoordinate | null;
  activeSelection?: FreightPointSelection | null;
  onSelectPoint?: (coordinate: FreightCoordinate) => void;
  height?: number | string;
  animatedMarkers?: boolean;
  driverLocationActive?: boolean;
}

const luandaCenter: FreightCoordinate = [-8.8383, 13.2344];
const liveMarkerSvg = {
  origin:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  destination:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V4m0 1h14l-2.5 4L19 13H5"/></svg>',
  driver:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h11v10H3zM14 10h4l3 4v3h-7z"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="17.5" cy="18" r="1.5"/></svg>',
};
const makeLiveMarkerIcon = (kind: 'origin' | 'destination' | 'driver' | 'driver-active') =>
  L.divIcon({
    className: 'freight-live-marker-icon',
    html: `<span class="freight-live-marker freight-live-marker--${kind}">${kind === 'driver-active' ? liveMarkerSvg.driver : liveMarkerSvg[kind]}</span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
const liveMarkerIcons = {
  origin: makeLiveMarkerIcon('origin'),
  destination: makeLiveMarkerIcon('destination'),
  driver: makeLiveMarkerIcon('driver'),
  activeDriver: makeLiveMarkerIcon('driver-active'),
};
const liveMarkerStyles = `
  @keyframes freightMarkerEnter { from { transform: scale(.65); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  @keyframes freightDriverPulse { 0% { transform: scale(.8); opacity: .8; } 100% { transform: scale(1.55); opacity: 0; } }
  .freight-live-marker-icon { background: transparent; border: 0; }
  .freight-live-marker { position: relative; display: grid; width: 44px; height: 44px; place-items: center; border: 3px solid #fff; border-radius: 14px; color: #fff; animation: freightMarkerEnter .35s cubic-bezier(.2,.8,.2,1) both; }
  .freight-live-marker svg { width: 20px; height: 20px; }
  .freight-live-marker--origin { background: #2f6f3a; }
  .freight-live-marker--destination { background: #d18b16; }
  .freight-live-marker--driver, .freight-live-marker--driver-active { border-radius: 50%; background: #1769aa; }
  .freight-live-marker--driver-active::after { position: absolute; inset: -7px; border: 2px solid #ef4444; border-radius: 50%; content: ''; animation: freightDriverPulse 1.4s ease-out infinite; }
  @media (prefers-reduced-motion: reduce) { .freight-live-marker, .freight-live-marker--driver-active::after { animation: none; } }
`;
const freightMapStyles = `
  .freight-route-map .leaflet-top, .freight-route-map .leaflet-bottom { z-index: 20 !important; }
  .freight-route-map .leaflet-control-zoom {
    margin: 8px 8px 0 0 !important;
    overflow: hidden;
    border: 0 !important;
    border-radius: 12px !important;
    box-shadow: 0 4px 16px rgba(0,0,0,.12) !important;
  }
  .freight-route-map .leaflet-control-zoom a {
    width: 44px !important;
    height: 44px !important;
    line-height: 44px !important;
    border-radius: 12px !important;
  }
`;

function MapPointSelector({
  activeSelection,
  onSelectPoint,
}: Pick<FreightRouteMapProps, 'activeSelection' | 'onSelectPoint'>) {
  useMapEvents({
    click(event) {
      if (activeSelection) onSelectPoint?.([event.latlng.lat, event.latlng.lng]);
    },
  });

  return null;
}

function FitFreightBounds({
  origin,
  destination,
  route,
  driverLocation,
  activeSelection,
}: Pick<
  FreightRouteMapProps,
  'origin' | 'destination' | 'route' | 'driverLocation' | 'activeSelection'
>) {
  const map = useMap();

  useEffect(() => {
    const points = route?.coordinates.length
      ? route.coordinates
      : [origin, destination, driverLocation].filter(
          (coordinate): coordinate is FreightCoordinate => coordinate !== null
        );

    if (activeSelection && (!origin || !destination)) {
      // Missing endpoints must be easy to set even when the known point is in another province.
      map.setView(luandaCenter, 6);
    } else if (points.length > 1) {
      const bounds = L.latLngBounds(
        points.map(([latitude, longitude]) => L.latLng(latitude, longitude))
      );
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
    } else if (points.length === 1) {
      map.setView(points[0], 13);
    }
  }, [activeSelection, destination, driverLocation, map, origin, route]);

  return null;
}

export function FreightRouteMap({
  origin,
  destination,
  route = null,
  driverLocation = null,
  activeSelection = null,
  onSelectPoint,
  height = 320,
  animatedMarkers = false,
  driverLocationActive = false,
}: FreightRouteMapProps) {
  return (
    <>
      <style>{animatedMarkers ? `${freightMapStyles}${liveMarkerStyles}` : freightMapStyles}</style>
      <MapContainer
        center={origin ?? destination ?? luandaCenter}
        zoom={10}
        minZoom={5}
        zoomControl={false}
        attributionControl={false}
        scrollWheelZoom
        maxBounds={[
          [-18.1, 11.6],
          [-4.3, 24.1],
        ]}
        maxBoundsViscosity={1}
        className="freight-route-map"
        style={{ width: '100%', minWidth: 0, height }}
      >
        <MapTileLayer />
        <ZoomControl position="topright" />
        <MapPointSelector activeSelection={activeSelection} onSelectPoint={onSelectPoint} />
        <FitFreightBounds
          origin={origin}
          destination={destination}
          route={route}
          driverLocation={driverLocation}
          activeSelection={activeSelection}
        />
        {route?.coordinates.length ? (
          <Polyline
            positions={route.coordinates}
            pathOptions={{ color: '#2c863b', weight: 5, opacity: 0.85 }}
          />
        ) : null}
        {origin ? (
          animatedMarkers ? (
            <Marker position={origin} icon={liveMarkerIcons.origin} title="Origem" alt="Origem">
              <Tooltip>Origem</Tooltip>
            </Marker>
          ) : (
            <CircleMarker
              center={origin}
              radius={8}
              pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#2c863b', fillOpacity: 1 }}
            >
              <Tooltip>Origem</Tooltip>
            </CircleMarker>
          )
        ) : null}
        {destination ? (
          animatedMarkers ? (
            <Marker
              position={destination}
              icon={liveMarkerIcons.destination}
              title="Destino"
              alt="Destino"
            >
              <Tooltip>Destino</Tooltip>
            </Marker>
          ) : (
            <CircleMarker
              center={destination}
              radius={8}
              pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#d18b16', fillOpacity: 1 }}
            >
              <Tooltip>Destino</Tooltip>
            </CircleMarker>
          )
        ) : null}
        {driverLocation ? (
          animatedMarkers ? (
            <Marker
              position={driverLocation}
              icon={driverLocationActive ? liveMarkerIcons.activeDriver : liveMarkerIcons.driver}
              title="Motorista · posição mais recente"
              alt="Motorista · posição mais recente"
            >
              <Tooltip>Motorista · posição mais recente</Tooltip>
            </Marker>
          ) : (
            <CircleMarker
              center={driverLocation}
              radius={9}
              pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#1769aa', fillOpacity: 1 }}
            >
              <Tooltip>Motorista · posição mais recente</Tooltip>
            </CircleMarker>
          )
        ) : null}
      </MapContainer>
    </>
  );
}

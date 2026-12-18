import { useRef, useState } from 'react';
import { TileLayer } from 'react-leaflet';
import { MAP_TILE_LAYERS } from '../lib/mapTiles';

const providers = [MAP_TILE_LAYERS.light, MAP_TILE_LAYERS.voyager] as const;

export default function MapTileLayer() {
  const [providerIndex, setProviderIndex] = useState(0);
  const tileErrorCount = useRef(0);
  const provider = providers[providerIndex];

  return (
    <TileLayer
      key={providerIndex}
      url={provider.url}
      attribution={provider.attribution}
      maxZoom={MAP_TILE_LAYERS.maxZoom}
      subdomains={MAP_TILE_LAYERS.subdomains}
      crossOrigin="anonymous"
      eventHandlers={{
        tileload: () => {
          tileErrorCount.current = 0;
        },
        tileerror: () => {
          tileErrorCount.current += 1;
          if (tileErrorCount.current > 6 && providerIndex < providers.length - 1) {
            tileErrorCount.current = 0;
            setProviderIndex((index) => Math.min(index + 1, providers.length - 1));
          }
        },
      }}
    />
  );
}

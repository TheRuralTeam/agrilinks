export const MAP_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/**
 * Public raster tile providers that do not require a browser API key.
 *
 * Keep the standard OSM tile endpoint as the primary source: CARTO's
 * basemaps endpoint currently returns "API KEY REQUIRED" tiles when no
 * CARTO account key is configured. HOT is a fallback if the primary
 * provider has a temporary tile failure.
 */
export const MAP_TILE_LAYERS = {
  light: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  voyager: {
    url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://www.hotosm.org/">Humanitarian OpenStreetMap Team</a>',
  },
  subdomains: 'abc',
  maxZoom: 19,
} as const

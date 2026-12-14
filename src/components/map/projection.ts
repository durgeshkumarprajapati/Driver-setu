/** Web Mercator (EPSG:3857) slippy-map maths. Pure, no DOM. */

export const TILE_SIZE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;
export const MAX_LAT = 85.0511287798;

export interface MapPoint {
  lat: number;
  lng: number;
}

export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z)));
}

export function worldSize(zoom: number): number {
  return TILE_SIZE * 2 ** zoom;
}

/** Longitude/latitude to global pixel coordinates at a zoom level. */
export function project(p: MapPoint, zoom: number): { x: number; y: number } {
  const size = worldSize(zoom);
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, p.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((p.lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Inverse of `project`. */
export function unproject(x: number, y: number, zoom: number): MapPoint {
  const size = worldSize(zoom);
  const lng = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export function buildTileUrl(template: string, z: number, x: number, y: number): string {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

export interface FitResult {
  zoom: number;
  center: MapPoint;
}

/**
 * Highest zoom at which all points fit inside width x height (minus padding). One point (or points
 * that coincide) uses `singleZoom`.
 */
export function fitView(
  points: MapPoint[],
  width: number,
  height: number,
  opts: { padding?: number; maxZoom?: number; singleZoom?: number; fallback: MapPoint } = {
    fallback: { lat: 23.1815, lng: 79.9864 },
  }
): FitResult {
  const padding = opts.padding ?? 40;
  const maxZoom = opts.maxZoom ?? 17;
  const singleZoom = opts.singleZoom ?? 15;
  if (points.length === 0) return { zoom: 12, center: opts.fallback };
  if (points.length === 1) return { zoom: clampZoom(singleZoom), center: points[0]! };

  const minLat = Math.min(...points.map((p) => p.lat));
  const maxLat = Math.max(...points.map((p) => p.lat));
  const minLng = Math.min(...points.map((p) => p.lng));
  const maxLng = Math.max(...points.map((p) => p.lng));
  const center = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
  const availW = Math.max(1, width - padding * 2);
  const availH = Math.max(1, height - padding * 2);

  let best = MIN_ZOOM;
  for (let z = maxZoom; z >= MIN_ZOOM; z--) {
    const a = project({ lat: maxLat, lng: minLng }, z);
    const b = project({ lat: minLat, lng: maxLng }, z);
    if (Math.abs(b.x - a.x) <= availW && Math.abs(b.y - a.y) <= availH) {
      best = z;
      break;
    }
  }
  return { zoom: clampZoom(best), center };
}

export interface TileSpec {
  key: string;
  z: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

/** Tiles covering a viewport whose centre is `center` (global px at `zoom`). X wraps around the globe. */
export function visibleTiles(
  center: { x: number; y: number },
  zoom: number,
  width: number,
  height: number
): TileSpec[] {
  const n = 2 ** zoom;
  const originX = center.x - width / 2;
  const originY = center.y - height / 2;
  const x0 = Math.floor(originX / TILE_SIZE);
  const x1 = Math.floor((originX + width) / TILE_SIZE);
  const y0 = Math.max(0, Math.floor(originY / TILE_SIZE));
  const y1 = Math.min(n - 1, Math.floor((originY + height) / TILE_SIZE));
  const tiles: TileSpec[] = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const wrapped = ((tx % n) + n) % n;
      tiles.push({
        key: `${zoom}/${tx}/${ty}`,
        z: zoom,
        x: wrapped,
        y: ty,
        left: Math.round(tx * TILE_SIZE - originX),
        top: Math.round(ty * TILE_SIZE - originY),
      });
    }
  }
  return tiles;
}

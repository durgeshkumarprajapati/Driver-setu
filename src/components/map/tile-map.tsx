'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Car, MapPin, Minus, Plus } from 'lucide-react';
import {
  buildTileUrl,
  clampZoom,
  DEFAULT_TILE_URL,
  fitView,
  project,
  TILE_SIZE,
  unproject,
  visibleTiles,
  type MapPoint,
} from './projection';

export interface TileMapMarker extends MapPoint {
  id: string;
  kind: 'pickup' | 'driver';
  label: string;
}

export interface TileMapLabels {
  /** aria-label of the whole map region */
  map: string;
  zoomIn: string;
  zoomOut: string;
  /** shown for keyboard users when onPick is set */
  pickHint?: string;
}

const ATTRIBUTION = '© OpenStreetMap contributors';
const PAN_STEP_PX = 64;
const DEFAULT_HEIGHT = 260;

/**
 * Dependency-free OpenStreetMap slippy-tile map. Fits its markers automatically, supports +/- zoom,
 * arrow-key panning and (optionally) click / Enter to drop a pin via `onPick`.
 * The map surface is always LTR (geometry); controls follow the page direction.
 */
export function TileMap({
  markers,
  labels,
  onPick,
  height = DEFAULT_HEIGHT,
  className = '',
}: {
  markers: TileMapMarker[];
  labels: TileMapLabels;
  onPick?: (lat: number, lng: number) => void;
  height?: number;
  className?: string;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [zoomDelta, setZoomDelta] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const template = process.env.NEXT_PUBLIC_MAP_TILE_URL || DEFAULT_TILE_URL;

  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(120, Math.round(el.clientWidth)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const auto = useMemo(
    () =>
      fitView(
        markers.map((m) => ({ lat: m.lat, lng: m.lng })),
        width,
        height,
        { fallback: { lat: 23.1815, lng: 79.9864 } }
      ),
    [markers, width, height]
  );

  const zoom = clampZoom(auto.zoom + zoomDelta);
  const centerPx = useMemo(() => {
    const c = project(auto.center, zoom);
    return { x: c.x + pan.x, y: c.y + pan.y };
  }, [auto.center, zoom, pan]);
  const tiles = useMemo(
    () => visibleTiles(centerPx, zoom, width, height),
    [centerPx, zoom, width, height]
  );

  function toPixel(p: MapPoint) {
    const g = project(p, zoom);
    return { left: g.x - centerPx.x + width / 2, top: g.y - centerPx.y + height / 2 };
  }

  function pickAt(px: number, py: number) {
    if (!onPick) return;
    const p = unproject(centerPx.x - width / 2 + px, centerPx.y - height / 2 + py, zoom);
    onPick(Math.round(p.lat * 1e6) / 1e6, Math.round(p.lng * 1e6) / 1e6);
  }

  function handleClick(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    pickAt(e.clientX - rect.left, e.clientY - rect.top);
  }

  function changeZoom(d: number) {
    const next = clampZoom(zoom + d);
    setZoomDelta((v) => v + (next - zoom));
    // keep the panned centre position roughly stable when zooming
    const scale = 2 ** (next - zoom);
    setPan((p) => ({ x: p.x * scale, y: p.y * scale }));
  }

  function handleKey(e: KeyboardEvent<HTMLDivElement>) {
    switch (e.key) {
      case 'ArrowLeft':
        setPan((p) => ({ ...p, x: p.x - PAN_STEP_PX }));
        break;
      case 'ArrowRight':
        setPan((p) => ({ ...p, x: p.x + PAN_STEP_PX }));
        break;
      case 'ArrowUp':
        setPan((p) => ({ ...p, y: p.y - PAN_STEP_PX }));
        break;
      case 'ArrowDown':
        setPan((p) => ({ ...p, y: p.y + PAN_STEP_PX }));
        break;
      case '+':
      case '=':
        changeZoom(1);
        break;
      case '-':
        changeZoom(-1);
        break;
      case 'Enter':
      case ' ':
        if (!onPick) return;
        pickAt(width / 2, height / 2);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  const btn =
    'flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface-white text-primary shadow-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40';

  return (
    <div
      className={`relative w-full max-w-full overflow-hidden rounded-xl border border-border bg-muted ${className}`}
      style={{ height }}
      data-testid="tile-map"
    >
      <div
        ref={surfaceRef}
        dir="ltr"
        role="application"
        aria-label={labels.map}
        aria-description={onPick ? labels.pickHint : undefined}
        tabIndex={0}
        onKeyDown={handleKey}
        onClick={onPick ? handleClick : undefined}
        className={`absolute inset-0 overflow-hidden outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-primary ${
          onPick ? 'cursor-crosshair' : ''
        }`}
      >
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={t.key}
            src={buildTileUrl(template, t.z, t.x, t.y)}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            width={TILE_SIZE}
            height={TILE_SIZE}
            className="pointer-events-none absolute max-w-none select-none"
            style={{ left: t.left, top: t.top, width: TILE_SIZE, height: TILE_SIZE }}
          />
        ))}
        {markers.map((m) => {
          const pos = toPixel(m);
          const Icon = m.kind === 'driver' ? Car : MapPin;
          return (
            <div
              key={m.id}
              role="img"
              aria-label={m.label}
              title={m.label}
              data-testid={`map-marker-${m.kind}`}
              className="pointer-events-none absolute"
              style={{ left: pos.left, top: pos.top, transform: 'translate(-50%, -100%)' }}
            >
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full border-2 border-white shadow-md ${
                  m.kind === 'driver' ? 'bg-primary text-white' : 'bg-destructive text-white'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          );
        })}
      </div>

      <div className="absolute end-2 top-2 flex flex-col gap-1.5">
        <button
          type="button"
          className={btn}
          onClick={() => changeZoom(1)}
          aria-label={labels.zoomIn}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => changeZoom(-1)}
          aria-label={labels.zoomOut}
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <p
        dir="ltr"
        className="pointer-events-auto absolute bottom-0 end-0 max-w-full rounded-ss bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-700"
      >
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {ATTRIBUTION}
        </a>
      </p>
    </div>
  );
}

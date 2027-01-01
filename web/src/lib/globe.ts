import fontUrl from '@fontsource-variable/geologica/files/geologica-latin-wght-normal.woff2?url';
import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibre } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import worldUrl from 'world-atlas/countries-50m.json?url';
import { travel } from '#shared/geo.ts';
import { HAZARD, MAP, type Theme } from '#shared/look.ts';
import type { HazardEvent, LngLat } from '#shared/types.ts';

maplibregl.setWorkerUrl(workerUrl);

const TILES = 'https://tiles.openfreemap.org/planet';
/** From here in, the street-level tiles take over from the bundled outline of the world. */
const DETAIL = 5;
/** Names come first. */
const PLACES = 3.5;
/** Tornado country, the first thing to see. */
const HOME: LngLat = [-98, 24];
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * The bundled outlines are made for a sphere, where a coast may step from 180 to -180. A flat tiler
 * would draw that step as a line across the world, so carry on past 180 instead.
 */
function unwrap(ring: GeoJSON.Position[]): void {
  for (let i = 1; i < ring.length; i++) {
    const step = ring[i][0] - ring[i - 1][0];
    if (Math.abs(step) > 180) ring[i] = [ring[i][0] - Math.round(step / 360) * 360, ring[i][1]];
  }
  // Antarctica goes all the way round without closing: take it down over the pole and back.
  const [first, last] = [ring[0], ring.at(-1)!];
  if (Math.abs(last[0] - first[0]) > 180) ring.push([last[0], -90], [first[0], -90], first);
}

export interface Layout {
  /** Where the planet sits at rest, in CSS pixels. */
  x: number;
  y: number;
  radius: number;
  /** The part of the screen that content leaves free, for framing an event. */
  free: { top: number; right: number; bottom: number; left: number };
}

export interface GlobeOptions {
  container: HTMLElement;
  theme: Theme;
  layout: Layout;
  onPick: (id: string | null, at: LngLat) => void;
  /** `grown`: how much larger than at rest the planet is. */
  onMove: (x: number, y: number, radius: number, grown: number) => void;
}

export class Globe {
  readonly map: MapLibre;
  #options: GlobeOptions;
  #layout: Layout;
  #theme: Theme;
  #ready: Promise<void>;
  #touchedAt = -Infinity;
  #away = false;
  /** Whether the camera is on something chosen, next to the card about it. */
  #framed = false;
  #credited = false;
  #frame = 0;
  #detailed = false;

  constructor(options: GlobeOptions) {
    this.#options = options;
    this.#layout = options.layout;
    this.#theme = options.theme;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const color = MAP[options.theme];

    this.map = new maplibregl.Map({
      container: options.container,
      style: {
        version: 8,
        projection: { type: 'globe' },
        'font-faces': { Geologica: fontUrl },
        sources: {
          world: { type: 'geojson', data: EMPTY, tolerance: 0.2 },
          quakes: { type: 'geojson', data: EMPTY },
          areas: { type: 'geojson', data: EMPTY },
          tracks: { type: 'geojson', data: EMPTY },
          me: { type: 'geojson', data: EMPTY },
        },
        layers: [
          { id: 'ocean', type: 'background', paint: { 'background-color': color.ocean } },
          { id: 'land', type: 'fill', source: 'world', paint: { 'fill-color': color.land } },
          { id: 'borders', type: 'line', source: 'world', paint: { 'line-color': color.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 5, 1.6] } },
          { id: 'me-area', type: 'fill', source: 'me', paint: { 'fill-color': '#7c4dff', 'fill-opacity': 0.24 } },
          { id: 'me-edge', type: 'line', source: 'me', paint: { 'line-color': '#ffffff', 'line-width': 4 } },
          { id: 'area', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['get', 'strong'], 0.5, 0.3], 7, ['case', ['get', 'strong'], 0.35, 0.04]] } },
          { id: 'area-casing', type: 'line', source: 'areas', filter: ['get', 'strong'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2, 8, 9] } },
          { id: 'area-edge', type: 'line', source: 'areas', filter: ['get', 'strong'], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1, 8, 4] } },
          { id: 'area-dashed', type: 'line', source: 'areas', filter: ['!', ['get', 'strong']], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.2, 8, 4], 'line-dasharray': [0.2, 2] } },
          { id: 'track', type: 'line', source: 'tracks', minzoom: 5, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-dasharray': [0.01, 1.9] } },
          { id: 'quake', type: 'circle', source: 'quakes', layout: { 'circle-sort-key': ['get', 'm'] }, paint: { 'circle-color': HAZARD.earthquake, 'circle-stroke-color': '#ffffff', 'circle-pitch-alignment': 'map' } },
        ],
      },
      center: HOME,
      zoom: 1,
      minZoom: -1,
      maxZoom: 14,
      maxPitch: 0,
      attributionControl: false,
      // Phones go up to 3, which is twice the work of 2 for no visible gain on flat colour.
      pixelRatio: Math.min(devicePixelRatio, 2),
      fadeDuration: still ? 0 : 250,
      canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
    });
    const roomy = options.container.clientWidth >= 900;
    this.map.addControl(new maplibregl.AttributionControl({ compact: !roomy }), roomy ? 'bottom-left' : 'top-right');
    this.map.touchZoomRotate.disableRotation();
    this.map.dragRotate.disable();
    this.map.setPadding(this.#padding());
    this.map.jumpTo({ zoom: this.#homeZoom() - (still ? 0 : 1.1), center: [still ? HOME[0] : HOME[0] - 92, HOME[1]] });

    this.#ready = new Promise((resolve) => this.map.once('style.load', () => resolve()));
    void this.#ready.then(() => {
      this.setTheme(this.#theme);
      this.#loadWorld();
      this.#loadDetail();
    });

    const touched = () => {
      this.#touchedAt = performance.now();
    };
    for (const type of ['mousedown', 'touchstart', 'wheel'] as const) this.map.on(type, touched);
    this.map.on('zoomend', () => {
      this.#away = this.map.getZoom() > this.#homeZoom(this.map.getCenter().lat) + 0.3;
    });
    this.map.on('move', () => this.#report());
    this.map.on('resize', () => this.#report());
    this.map.on('click', (event) => {
      const hit = this.map.queryRenderedFeatures(
        [[event.point.x - 8, event.point.y - 8], [event.point.x + 8, event.point.y + 8]],
        { layers: ['quake', 'area'] },
      )[0];
      options.onPick((hit?.properties.id as string | undefined) ?? null, event.lngLat.wrap().toArray() as LngLat);
    });
    this.map.on('mousemove', 'quake', () => (this.map.getCanvas().style.cursor = 'pointer'));
    this.map.on('mouseleave', 'quake', () => (this.map.getCanvas().style.cursor = ''));
    // A tile that fails to load costs some detail, nothing else.
    this.map.on('error', () => {});

    this.#report();
    if (!still) {
      this.map.easeTo({ zoom: this.#homeZoom(), center: HOME, duration: 2600, easing: (t) => 1 - (1 - t) ** 4 });
      this.#touchedAt = performance.now() + 1500;
      this.#spin();
    }
  }

  setLayout(layout: Layout): void {
    this.#layout = layout;
    this.map.resize();
    this.map.setPadding(this.#padding());
    if (!this.#away) this.map.jumpTo({ zoom: this.#homeZoom(this.map.getCenter().lat) });
    this.#report();
  }

  setTheme(theme: Theme): void {
    this.#theme = theme;
    void this.#ready.then(() => {
      const color = MAP[theme];
      const { map } = this;
      const byZoom = (far: string, near: string): ExpressionSpecification => ['step', ['zoom'], far, DETAIL, near];
      map.setPaintProperty('ocean', 'background-color', this.#detailed ? byZoom(color.ocean, color.land) : color.ocean);
      map.setPaintProperty('land', 'fill-color', color.land);
      map.setPaintProperty('borders', 'line-color', color.border);
      if (!this.#detailed) return;
      map.setPaintProperty('water', 'fill-color', color.ocean);
      map.setPaintProperty('roads', 'line-color', color.road);
      map.setPaintProperty('states', 'line-color', color.border);
      map.setPaintProperty('places', 'text-color', color.label);
      map.setPaintProperty('places', 'text-halo-color', color.halo);
    });
  }

  setEvents(events: HazardEvent[], now: number): void {
    const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
    const areas = events.flatMap((event) =>
      event.area
        ? [{
            type: 'Feature' as const,
            geometry: event.area,
            properties: {
              id: event.id,
              color: HAZARD[event.kind],
              strong: event.level === 'warning' || event.level === 'emergency',
            },
          }]
        : [],
    );
    const tracks = events.flatMap((event) => {
      const motion = event.alert?.motion;
      if (!motion || !event.point) return [];
      const end = travel(event.point, motion.heading, motion.speedKmh / 2);
      return [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [event.point, end] }, properties: {} }];
    });
    const quakes = events.flatMap((event) =>
      event.quake && event.point
        ? [{
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: event.point },
            properties: { id: event.id, m: event.quake.magnitude, age: (now - event.startedAt) / 86_400_000 },
          }]
        : [],
    );
    void this.#ready.then(() => {
      this.#source('areas').setData(collection(areas));
      this.#source('tracks').setData(collection(tracks));
      this.#source('quakes').setData(collection(quakes));
      this.map.setPaintProperty('quake', 'circle-radius', ['interpolate', ['linear'], ['get', 'm'], 0, 2, 2.5, 4, 4.5, 8]);
      this.map.setPaintProperty('quake', 'circle-stroke-width', ['interpolate', ['linear'], ['get', 'm'], 0, 1, 4.5, 2.5]);
      this.map.setPaintProperty('quake', 'circle-opacity', ['interpolate', ['linear'], ['get', 'age'], 0, 1, 1, 0.65]);
    });
  }

  setMe(me: LngLat | null, radiusKm: number): void {
    const ring = me && Array.from({ length: 97 }, (_, i) => travel(me, (i % 96) * 3.75, radiusKm));
    // A ring over the date line would otherwise jump from 180 to -180 and smear across the map.
    const unwrapped = ring?.map(([lng, lat]) => [lng - me![0] > 180 ? lng - 360 : lng - me![0] < -180 ? lng + 360 : lng, lat]);
    void this.#ready.then(() =>
      this.#source('me').setData(
        unwrapped ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [unwrapped] } } : EMPTY,
      ),
    );
  }

  /** Flies to an event and frames it in the free part of the screen. */
  show(event: HazardEvent): void {
    if (event.area) {
      const bounds = new maplibregl.LngLatBounds();
      const rings = event.area.type === 'Polygon' ? event.area.coordinates : event.area.coordinates.flat();
      for (const ring of rings) for (const point of ring) bounds.extend(point as LngLat);
      this.#fly(bounds.getCenter(), this.#fit(bounds, 56));
    } else if (event.point) {
      this.#fly(event.point, 5.2);
    }
  }

  showCircle(centre: LngLat, km: number): void {
    const bounds = new maplibregl.LngLatBounds();
    for (const heading of [0, 90, 180, 270]) bounds.extend(travel(centre, heading, km));
    this.#fly(centre, this.#fit(bounds, 24), 900);
  }

  /** Turns the resting planet so that `point` faces the viewer, unless someone is using the map. */
  face(point: LngLat): void {
    if (this.#away || performance.now() - this.#touchedAt < 8000) return;
    this.#touchedAt = performance.now();
    const lat = Math.max(-50, Math.min(50, point[1]));
    this.map.easeTo({ center: [point[0], lat], zoom: this.#homeZoom(lat), duration: 1800 });
  }

  home(): void {
    this.#away = false;
    this.#touchedAt = performance.now();
    this.#framed = false;
    this.map.flyTo({ center: [this.map.getCenter().lng, HOME[1]], zoom: this.#homeZoom(), duration: 1600, padding: this.#padding() });
  }

  zoom(by: number): void {
    this.#touchedAt = performance.now();
    if (by > 0) this.#away = true;
    this.map.easeTo({ zoom: this.map.getZoom() + by, duration: 400 });
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.map.remove();
  }

  #source = (id: string) => this.map.getSource<GeoJSONSource>(id)!;

  #fly(center: maplibregl.LngLatLike, zoom: number, duration?: number): void {
    this.#away = true;
    this.#framed = true;
    this.#touchedAt = performance.now();
    this.map.flyTo({ center, zoom, padding: this.#padding(), curve: 1.5, ...(duration ? { duration } : { speed: 1.1, maxDuration: 3200 }) });
  }

  /** The closest zoom that shows all of `bounds` in the free part of the screen. */
  #fit(bounds: maplibregl.LngLatBounds, margin: number): number {
    const { free } = this.#layout;
    // `cameraForBounds` adds the map's own padding, which is about to change, to what it is given.
    const own = this.map.getPadding();
    const side = (key: 'top' | 'right' | 'bottom' | 'left') => free[key] - (own[key] ?? 0) + margin;
    const padding = { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') };
    return this.map.cameraForBounds(bounds, { padding, maxZoom: 9 })?.zoom ?? DETAIL;
  }

  /** Moves the middle of the map: to the free part of the screen, or to where the planet rests. */
  #padding() {
    if (this.#framed) return this.#layout.free;
    const { x, y } = this.#layout;
    const { clientWidth: w, clientHeight: h } = this.#options.container;
    return { left: Math.max(0, 2 * x - w), right: Math.max(0, w - 2 * x), top: Math.max(0, 2 * y - h), bottom: Math.max(0, h - 2 * y) };
  }

  /** Distance from the camera to the planet's near side: MapLibre's default field of view. */
  get #focal(): number {
    return 1.5 * this.#options.container.clientHeight;
  }

  /** The zoom at which the planet's visible disc has the layout's radius. A zoom level means a larger globe further north. */
  #homeZoom(lat = HOME[1]): number {
    const r = this.#layout.radius;
    const f = this.#focal;
    const sphere = (r * r + r * Math.hypot(r, f)) / f;
    return Math.log2((2 * Math.PI * sphere * Math.cos((lat * Math.PI) / 180)) / 512);
  }

  #report(): void {
    const lat = (this.map.getCenter().lat * Math.PI) / 180;
    const sphere = (512 * 2 ** this.map.getZoom()) / (2 * Math.PI) / Math.cos(lat);
    const f = this.#focal;
    const padding = this.map.getPadding();
    const { clientWidth: w, clientHeight: h } = this.#options.container;
    const radius = (f * sphere) / Math.sqrt((f + sphere) ** 2 - sphere ** 2);
    // The tiles' credit belongs on the map from where the tiles do.
    const tiles = this.map.getZoom() >= PLACES;
    if (tiles && !this.#credited) {
      this.#credited = true;
      // On a phone it makes way after a moment, and stays one tap away.
      setTimeout(() => this.#options.container.querySelector('.maplibregl-compact')?.classList.remove('maplibregl-compact-show'), 6000);
    }
    this.#options.container.toggleAttribute('data-tiles', tiles);
    this.#options.onMove(
      (w + (padding.left ?? 0) - (padding.right ?? 0)) / 2,
      (h + (padding.top ?? 0) - (padding.bottom ?? 0)) / 2,
      radius,
      radius / this.#layout.radius,
    );
  }

  #spin(): void {
    let before = performance.now();
    const turn = (now: number) => {
      this.#frame = requestAnimationFrame(turn);
      const dt = Math.min(0.1, (now - before) / 1000);
      before = now;
      if (this.#away || document.hidden || now - this.#touchedAt < 6000 || this.map.isMoving()) return;
      const { lng, lat } = this.map.getCenter();
      this.map.jumpTo({ center: [lng + dt * 2.2, lat] });
    };
    this.#frame = requestAnimationFrame(turn);
  }

  async #loadWorld(): Promise<void> {
    const topology = (await (await fetch(worldUrl)).json()) as Topology<{ countries: GeometryCollection }>;
    const world = feature(topology, topology.objects.countries);
    for (const { geometry } of world.features) {
      if (geometry.type === 'Polygon') geometry.coordinates.forEach(unwrap);
      if (geometry.type === 'MultiPolygon') geometry.coordinates.flat().forEach(unwrap);
    }
    this.#source('world').setData(world);
  }

  #loadDetail(): void {
    const { map } = this;
    map.addSource('detail', { type: 'vector', url: TILES });
    const arrived = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId !== 'detail' || event.sourceDataType !== 'metadata') return;
      map.off('sourcedata', arrived);
      this.#detailed = true;
      const base = { source: 'detail', minzoom: DETAIL } as const;
      map.addLayer({ ...base, id: 'water', type: 'fill', 'source-layer': 'water' }, 'me-area');
      map.addLayer({ ...base, id: 'roads', type: 'line', 'source-layer': 'transportation', minzoom: 7, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false], layout: { 'line-cap': 'round' }, paint: { 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 7, 0.8, 14, 9], 'line-opacity': 0.8 } }, 'me-area');
      map.addLayer({ ...base, id: 'states', type: 'line', 'source-layer': 'boundary', minzoom: 3, filter: ['all', ['<=', ['coalesce', ['get', 'admin_level'], 99], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-width': ['case', ['==', ['get', 'admin_level'], 2], 2, 1] } }, 'me-area');
      map.addLayer({
        ...base,
        id: 'places',
        type: 'symbol',
        'source-layer': 'place',
        minzoom: PLACES,
        filter: ['match', ['get', 'class'], ['country', 'city', 'town'], true, false],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Geologica'],
          'text-size': ['match', ['get', 'class'], 'country', 17, 'city', 15, 13],
          'text-max-width': 7,
          'text-padding': 12,
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        },
        paint: { 'text-halo-width': 1.6 },
      });
      map.setLayerZoomRange('land', -1, DETAIL);
      map.setLayerZoomRange('borders', -1, DETAIL);
      this.setTheme(this.#theme);
    };
    map.on('sourcedata', arrived);
  }
}

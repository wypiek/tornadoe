import type { HazardEvent, Quake } from '../../shared/types.ts';

export const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';

interface UsgsFeature {
  id: string;
  geometry: { coordinates: [number, number, number | null] } | null;
  properties: {
    mag: number | null;
    place: string | null;
    time: number;
    updated: number;
    url: string;
    felt: number | null;
    alert: Quake['pager'];
    tsunami: number;
    status: string;
    ids: string | null;
    type: string;
  };
}

export function parseUsgs(body: unknown): HazardEvent[] {
  const { features } = body as { features?: UsgsFeature[] };
  if (!Array.isArray(features)) throw new Error('USGS answered without a feature list');
  return features.flatMap(({ id, geometry, properties: p }) => {
    // The feed also carries quarry blasts, ice quakes and retracted events.
    if (p.type !== 'earthquake' || p.status === 'deleted' || p.mag === null || !geometry) return [];
    const [lng, lat, depth] = geometry.coordinates;
    const magnitude = Math.round(p.mag * 10) / 10;
    return {
      id,
      aliases: (p.ids ?? '').split(',').filter((alias) => alias && alias !== id),
      source: 'usgs',
      kind: 'earthquake',
      level: 'observed',
      title: `Magnitude ${magnitude.toFixed(1)} earthquake`,
      place: p.place?.trim() || `${lat.toFixed(1)}°, ${lng.toFixed(1)}°`,
      startedAt: p.time,
      updatedAt: p.updated,
      expiresAt: null,
      point: [lng, lat],
      area: null,
      url: p.url,
      quake: {
        magnitude,
        depthKm: depth === null ? null : Math.max(0, Math.round(depth)),
        felt: p.felt,
        tsunamiPossible: p.tsunami === 1,
        pager: p.alert,
      },
      alert: null,
    } satisfies HazardEvent;
  });
}

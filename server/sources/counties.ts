import { createRequire } from 'node:module';
import type { MultiPolygon } from 'geojson';
import { merge } from 'topojson-client';
import type { GeometryCollection, Polygon, MultiPolygon as TopoMultiPolygon, Topology } from 'topojson-specification';

type County = (Polygon | TopoMultiPolygon) & { id: string };

export const atlas = createRequire(import.meta.url)('us-atlas/counties-10m.json') as unknown as Topology<{
  counties: GeometryCollection<{ name: string }>;
  states: GeometryCollection<{ name: string }>;
  nation: GeometryCollection;
}>;

const byFips = new Map(
  (atlas.objects.counties.geometries as unknown as County[]).map((county) => [county.id, county]),
);

const cache = new Map<string, MultiPolygon | null>();
const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Watches arrive as a list of counties with no shape. This dissolves those counties into one
 * outline. Codes are SAME codes: a subdivision digit, then the five-digit county FIPS.
 */
export function outline(sameCodes: string[]): MultiPolygon | null {
  const fips = [...new Set(sameCodes.map((code) => code.slice(-5)))].sort();
  const key = fips.join();
  const known = cache.get(key);
  if (known !== undefined) return known;

  const counties = fips.flatMap((code) => byFips.get(code) ?? []);
  const merged = counties.length > 0 ? merge(atlas as unknown as Topology, counties) : null;
  if (merged) {
    merged.coordinates = merged.coordinates.map((polygon) =>
      polygon.map((ring) => ring.map(([lng, lat]) => [round(lng!), round(lat!)])),
    );
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, merged);
  return merged;
}

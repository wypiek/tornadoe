import type { MultiPolygon, Polygon, Position } from 'geojson';
import type { HazardEvent, LngLat } from './types.ts';

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (radians: number) => (radians * 180) / Math.PI;

export function distanceKm([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The point `km` away from `origin` along `heading` (degrees from north). */
export function travel([lng, lat]: LngLat, heading: number, km: number): LngLat {
  const d = km / EARTH_KM;
  const φ = rad(lat);
  const θ = rad(heading);
  const φ2 = Math.asin(Math.sin(φ) * Math.cos(d) + Math.cos(φ) * Math.sin(d) * Math.cos(θ));
  const λ2 =
    rad(lng) +
    Math.atan2(Math.sin(θ) * Math.sin(d) * Math.cos(φ), Math.cos(d) - Math.sin(φ) * Math.sin(φ2));
  return [((deg(λ2) + 540) % 360) - 180, deg(φ2)];
}

const polygons = (area: Polygon | MultiPolygon): Position[][][] =>
  area.type === 'Polygon' ? [area.coordinates] : area.coordinates;

function inRing([x, y]: LngLat, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as LngLat;
    const [xj, yj] = ring[j] as LngLat;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function contains(area: Polygon | MultiPolygon, point: LngLat): boolean {
  return polygons(area).some(
    ([outer, ...holes]) => inRing(point, outer!) && !holes.some((hole) => inRing(point, hole)),
  );
}

/** Area-weighted centroid of the largest ring, which is where a label or marker belongs. */
export function centroid(area: Polygon | MultiPolygon): LngLat {
  let best: { size: number; at: LngLat } = { size: -1, at: [0, 0] };
  for (const [ring] of polygons(area)) {
    // Work relative to the first vertex: the cross products cancel badly far from the origin.
    const [ox, oy] = ring![0] as LngLat;
    let twice = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring!.length - 1; i < ring!.length; j = i++) {
      const [xi, yi] = [ring![i]![0]! - ox, ring![i]![1]! - oy];
      const [xj, yj] = [ring![j]![0]! - ox, ring![j]![1]! - oy];
      const cross = xj * yi - xi * yj;
      twice += cross;
      cx += (xi + xj) * cross;
      cy += (yi + yj) * cross;
    }
    if (Math.abs(twice) > best.size) {
      const at: LngLat = twice === 0 ? [ox, oy] : [ox + cx / (3 * twice), oy + cy / (3 * twice)];
      best = { size: Math.abs(twice), at };
    }
  }
  return best.at;
}

/** Distance to an event: zero inside its area, otherwise to the nearest edge vertex or point. */
export function distanceTo(event: HazardEvent, from: LngLat): number | null {
  if (event.area) {
    if (contains(event.area, from)) return 0;
    let nearest = Infinity;
    for (const [ring] of polygons(event.area)) {
      for (let i = 1; i < ring!.length; i++) {
        nearest = Math.min(nearest, segmentKm(from, ring![i - 1] as LngLat, ring![i] as LngLat));
      }
    }
    return nearest;
  }
  return event.point ? distanceKm(from, event.point) : null;
}

/** Distance to the closest point of a short edge, on a local flat projection. */
function segmentKm(p: LngLat, a: LngLat, b: LngLat): number {
  const scale = Math.cos(rad(p[1]));
  const wrap = (lng: number) => ((lng - p[0] + 540) % 360) - 180;
  const [ax, ay] = [wrap(a[0]) * scale, a[1] - p[1]];
  const [bx, by] = [wrap(b[0]) * scale, b[1] - p[1]];
  const length = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / length));
  const nearest: LngLat = [a[0] + t * (wrap(b[0]) - wrap(a[0])), a[1] + t * (b[1] - a[1])];
  return distanceKm(p, nearest);
}

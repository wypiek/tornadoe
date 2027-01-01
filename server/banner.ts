import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { type Canvas, createCanvas, GlobalFonts, Path2D, type SKRSContext2D } from '@napi-rs/canvas';
import { geoArea, geoCentroid, type GeoContext, geoDistance, geoOrthographic, geoPath, type GeoProjection } from 'd3-geo';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { distanceKm, travel } from '../shared/geo.ts';
import { capital } from '../shared/hazards.ts';
import { FUNNEL, HAZARD, MAP, type Mood, MOODS, PATTERN, WAVE } from '../shared/look.ts';
import { alertsIn, biggestOf, isUrgent, plural, quakesIn, sighting, summarize } from '../shared/summary.ts';
import type { HazardEvent, Kind, LngLat } from '../shared/types.ts';
import { atlas } from './sources/counties.ts';

/** The size link previews are made for, everywhere. */
export const WIDTH = 1200;
export const HEIGHT = 630;

const INK = '#17131f';
const LEFT = 56;
const PLANET = { x: 890, y: 372, r: 334 };
const RIM = 11;
const EARTH_KM = 6371;
/** Tornado country: the same view the site opens with. */
const HOME: LngLat = [-98, 30];

const require = createRequire(import.meta.url);
const fonts = join(dirname(require.resolve('@fontsource-variable/geologica/package.json')), 'files');
GlobalFonts.registerFromPath(join(fonts, 'geologica-latin-full-normal.woff2'), 'Geologica');
GlobalFonts.registerFromPath(join(fonts, 'geologica-latin-ext-full-normal.woff2'), 'Geologica Ext');

type Named = { name: string };
const countries = (() => {
  const topology = require('world-atlas/countries-50m.json') as Topology<{ countries: GeometryCollection<Named> }>;
  return {
    land: feature(topology, topology.objects.countries) as FeatureCollection<Polygon | MultiPolygon, Named>,
    borders: mesh(topology, topology.objects.countries, (a, b) => a !== b),
  };
})();
const nation = feature(atlas, atlas.objects.nation);
const stateLines = mesh(atlas, atlas.objects.states, (a, b) => a !== b);
const countyLines = mesh(atlas, atlas.objects.counties, (a, b) => a !== b);
const names = (collection: GeometryCollection<Named>) =>
  (feature(atlas, collection) as FeatureCollection<Polygon | MultiPolygon, Named>).features.map((area) => ({
    name: area.properties.name, at: geoCentroid(area) as LngLat, size: geoArea(area),
  }));
const counties = names(atlas.objects.counties);
const states = names(atlas.objects.states);

type Box = { x: number; y: number; w: number; h: number };
const touches = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** What one banner says and shows. Two scenes that are equal look the same, so a scene is also its cache key. */
export interface Scene {
  mood: Mood;
  headline: string;
  place: string | null;
  /** One or more short lines. */
  note: string | null;
  rows: { event: HazardEvent; text: string }[];
  simulated: boolean;
  /** The alert feed is down and there is nothing to show, which is not the same as all clear. */
  unsure: boolean;
  centre: LngLat;
  /** How much of the world the planet's disc shows, as a radius. Null for all of it. */
  reachKm: number | null;
  /** The event the picture is about. */
  focus: HazardEvent | null;
  events: HazardEvent[];
}

const utc = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "January 1, 18:45 UTC". A picture is the same for everyone, so it cannot use anyone's own time. */
export const inUtc = (at: number) => `${utc.format(at).replace(' at ', ', ')} UTC`;

export function eventScene(event: HazardEvent): Scene {
  const points = event.area ? event.area.type === 'Polygon' ? event.area.coordinates.flat() : event.area.coordinates.flat(2) : [];
  const middle = points.length > 0 ? middleOf(points as LngLat[]) : event.point;
  const spread = middle ? Math.max(0, ...points.map((point) => distanceKm(middle, point as LngLat))) : 0;
  const reachKm = event.quake ? 4200 : points.length > 0 ? Math.max(55, spread * 1.9) : event.point ? 1500 : null;
  const { quake } = event;
  return {
    mood: quake ? 'quakes' : isUrgent(event) ? 'warning' : 'watch',
    headline: quake ? `Magnitude ${quake.magnitude.toFixed(1)}` : event.title,
    place: capital(event.place),
    note: quake
      ? [inUtc(event.startedAt), quake.depthKm !== null && `${quake.depthKm} km deep`].filter(Boolean).join('\n')
      : [...sighting(event), event.expiresAt && `Until ${inUtc(event.expiresAt)}`].filter(Boolean).join('\n'),
    rows: [],
    simulated: event.source === 'demo',
    unsure: false,
    centre: middle ?? HOME,
    reachKm: reachKm && reachKm < EARTH_KM * 0.95 ? reachKm : null,
    focus: event,
    events: [event],
  };
}

export function worldScene(events: HazardEvent[], blind: boolean): Scene {
  const alerts = alertsIn(events);
  const quakes = quakesIn(events);
  const biggest = biggestOf(quakes);
  const { mood, headline } = summarize(alerts);
  // Silence from a broken feed must never read as an all-clear.
  const unsure = blind && alerts.length === 0;
  const shown = alerts.length > 0 ? alerts : [...quakes].sort((a, b) => b.quake!.magnitude - a.quake!.magnitude);
  const quakeNews = biggest && `${plural(quakes.length, 'earthquake')} in 24 hours.\nThe biggest:`;
  return {
    mood,
    headline: unsure ? "Can't see alerts" : headline,
    place: null,
    note: alerts.length > 0 ? null : unsure ? "The Weather Service feed isn't reaching us right now." : quakeNews,
    rows: unsure ? [] : shown.slice(0, 3).map((event) => ({ event, text: capital(event.place) })),
    simulated: events.some(({ source }) => source === 'demo'),
    unsure,
    centre: (alerts.find(({ point }) => point) ?? biggest)?.point ?? HOME,
    reachKm: null,
    focus: null,
    events: [...quakes, ...alerts.toReversed()],
  };
}

/** The middle of the box around some points, also when the box lies across the date line. */
function middleOf(points: LngLat[]): LngLat {
  const from = points[0]![0];
  const lngs = points.map(([lng]) => from + ((((lng - from + 540) % 360) + 360) % 360) - 180);
  const lats = points.map(([, lat]) => lat);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

export async function paint(scene: Scene): Promise<Buffer> {
  const canvas: Canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  paintSky(ctx, scene.mood);
  paintPlanet(ctx, scene);
  paintWords(ctx, scene);
  return canvas.encode('png');
}

/** The same pattern as the shader behind the site's planet, at its first frame. */
function paintSky(ctx: SKRSContext2D, mood: Mood): void {
  const { bg, band } = MOODS.day[mood];
  const { spiral, strength } = PATTERN[mood];
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = strength;
  ctx.fillStyle = band;
  const { x, y, r } = PLANET;
  if (spiral) {
    for (let arm = 0; arm < 5; arm++) {
      const edge = (side: number, reach: number): [number, number] => {
        const angle = ((arm + side + reach * 1.9) / 5) * 2 * Math.PI;
        const radius = r * Math.exp(reach);
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
      };
      const reaches = Array.from({ length: 60 }, (_, i) => -0.1 + i * 0.03);
      ctx.beginPath();
      for (const reach of reaches) ctx.lineTo(...edge(-0.25, reach));
      for (const reach of reaches.reverse()) ctx.lineTo(...edge(0.25, reach));
      ctx.fill();
    }
  } else {
    for (let ring = 6; ring >= 0; ring--) {
      ctx.beginPath();
      ctx.arc(x, y, r * Math.exp((ring + 0.75) / 3.2), 0, 7);
      ctx.arc(x, y, r * Math.exp((ring + 0.25) / 3.2), 0, 7, true);
      ctx.fill('evenodd');
    }
  }
  ctx.globalAlpha = 1;
}

function paintPlanet(ctx: SKRSContext2D, scene: Scene): void {
  const { x, y, r } = PLANET;
  const colors = MAP.day;
  const { reachKm, focus } = scene;
  const scale = reachKm ? r / Math.sin(reachKm / EARTH_KM) : r;
  const projection = geoOrthographic().translate([x, y]).scale(scale).rotate([-scene.centre[0], -scene.centre[1]]).clipAngle(90);
  if (reachKm) projection.clipExtent([[x - r, y - r], [x + r, y + r]]);
  const path = geoPath(projection, ctx as unknown as GeoContext);
  const line = (shape: Parameters<typeof path>[0], color: string, width: number) => {
    ctx.beginPath();
    path(shape);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const fill = (shape: Parameters<typeof path>[0], color: string) => {
    ctx.beginPath();
    path(shape);
    ctx.fillStyle = color;
    ctx.fill();
  };
  const disc = (radius: number, color: string, down = 0) => {
    ctx.beginPath();
    ctx.arc(x, y + down, radius, 0, 7);
    ctx.fillStyle = color;
    ctx.fill();
  };

  disc(r + RIM, 'rgb(0 0 0 / 0.14)', 12);
  disc(r + RIM, colors.outline);
  ctx.save();
  disc(r, colors.ocean);
  ctx.clip();
  ctx.lineJoin = 'round';
  fill(countries.land, colors.land);
  line(countries.borders, colors.border, reachKm ? 2 : 1.2);
  // Close up, the coarse outline of the world gives way to the counties people know by name.
  const close = reachKm !== null && reachKm < 900 && geoDistance(scene.centre, HOME) < 1.2;
  if (close) {
    fill(nation, colors.land);
    if (reachKm < 450) line(countyLines, colors.border, 1.2);
    line(stateLines, reachKm < 450 ? '#6ba31d' : colors.border, reachKm < 450 ? 4 : 2);
  }

  for (const event of scene.events) {
    if (!event.area) continue;
    const shape: Feature = { type: 'Feature', properties: {}, geometry: facingOut(event.area) };
    const color = HAZARD[event.kind];
    ctx.globalAlpha = reachKm ? (isUrgent(event) ? 0.38 : 0.16) : 0.4;
    fill(shape, color);
    ctx.globalAlpha = 1;
    if (!reachKm) line(shape, color, 1.5);
    else if (isUrgent(event)) {
      line(shape, '#fff', 13);
      line(shape, color, 6);
    } else {
      ctx.setLineDash([1, 11]);
      ctx.lineCap = 'round';
      line(shape, color, 6);
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';
    }
  }

  const taken: Box[] = [];
  const spot = (event: HazardEvent) => (event.point && geoDistance(event.point, scene.centre) < 1.5 ? projection(event.point) : null);
  if (focus?.point && focus.alert?.motion && reachKm) {
    const from = projection(focus.point)!;
    const to = projection(travel(focus.point, focus.alert.motion.heading, Math.min(focus.alert.motion.speedKmh / 2, reachKm * 0.5)))!;
    ctx.setLineDash([1, 17]);
    ctx.lineCap = 'round';
    line({ type: 'LineString', coordinates: [focus.point, projection.invert!(to as [number, number])!] }, '#fff', 9);
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    taken.push({ x: Math.min(from[0], to[0]), y: Math.min(from[1], to[1]), w: Math.abs(to[0] - from[0]), h: Math.abs(to[1] - from[1]) });
  }
  const focusAt = focus && spot(focus);
  if (focusAt) taken.push({ x: focusAt[0] - 50, y: focusAt[1] - 52, w: 100, h: 104 });
  if (focus?.quake && focusAt) {
    for (const [ring, alpha] of [[78, 0.75], [112, 0.45], [150, 0.22]] as const) {
      ctx.beginPath();
      ctx.arc(focusAt[0], focusAt[1], ring, 0, 7);
      ctx.strokeStyle = `rgb(255 255 255 / ${alpha})`;
      ctx.lineWidth = 6;
      ctx.stroke();
    }
  }
  if (close) paintNames(ctx, projection, reachKm < 130 ? counties : states, taken);

  for (const event of scene.events) {
    const at = event.quake && event !== focus && event.quake.magnitude < 4.5 ? spot(event) : null;
    if (!at) continue;
    ctx.beginPath();
    ctx.arc(at[0], at[1], 2 + event.quake!.magnitude * 1.1, 0, 7);
    ctx.fillStyle = HAZARD.earthquake;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  // Stickers may stick out over the rim, as they do on the site.
  for (const event of scene.events) {
    const at = spot(event);
    if (!at || (event.quake && event !== focus && event.quake.magnitude < 4.5)) continue;
    const size = event === focus ? (event.quake ? 104 : 92) : event.quake ? 34 + (event.quake.magnitude - 4.5) * 17 : isUrgent(event) ? 62 : 42;
    sticker(ctx, event, at[0], at[1], size);
  }
}

function paintNames(ctx: SKRSContext2D, projection: GeoProjection, areas: typeof counties, taken: Box[]): void {
  const { x, y, r } = PLANET;
  face(ctx, 650, 25, 0, -0.02);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const { name, at } of areas.toSorted((a, b) => b.size - a.size)) {
    if (geoDistance(at, projection.invert!([x, y])!) > 0.3) continue;
    const [px, middle] = projection(at)!;
    const w = ctx.measureText(name).width + 14;
    const box = (py: number): Box => ({ x: px - w / 2, y: py - 16, w, h: 32 });
    const fits = (py: number) =>
      Math.hypot(Math.abs(px - x) + w / 2, Math.abs(py - y) + 16) < r - 10 &&
      py < HEIGHT - 26 &&
      !taken.some((other) => touches(box(py), other));
    // A state is large enough to move its name out of the sticker's way. A county is not.
    const py = (areas === states ? [0, -84, 84] : [0]).map((by) => middle + by).find(fits);
    if (py === undefined) continue;
    taken.push(box(py));
    ctx.strokeStyle = MAP.day.halo;
    ctx.lineWidth = 6;
    ctx.strokeText(name, px, py);
    ctx.fillStyle = MAP.day.label;
    ctx.fillText(name, px, py);
  }
  ctx.textAlign = 'left';
}

/** GeoJSON and d3 disagree on which side of a ring is its inside. */
function facingOut(area: Polygon | MultiPolygon): MultiPolygon {
  const polygons = area.type === 'Polygon' ? [area.coordinates] : area.coordinates;
  return {
    type: 'MultiPolygon',
    coordinates: polygons.map((rings) => (geoArea({ type: 'Polygon', coordinates: rings }) > 2 * Math.PI ? rings.map((ring) => ring.toReversed()) : rings)),
  };
}

function sticker(ctx: SKRSContext2D, event: HazardEvent, x: number, y: number, size: number): void {
  if (!event.quake) return kindSticker(ctx, event.kind, !isUrgent(event), x, y, size);
  const circle = (radius: number, color: string, down = 0) => {
    ctx.beginPath();
    ctx.arc(x, y + down, radius, 0, 7);
    ctx.fillStyle = color;
    ctx.fill();
  };
  const rim = Math.max(3, size * 0.07);
  circle(size / 2, 'rgb(0 0 0 / 0.16)', Math.max(2, size * 0.04));
  circle(size / 2, '#fff');
  circle(size / 2 - rim, HAZARD.earthquake);
  const weight = Math.round(300 + event.quake.magnitude * 80);
  face(ctx, Math.min(900, weight), size * 0.4, 0, -0.06);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(event.quake.magnitude.toFixed(1), x - size * 0.012, y + size * 0.015);
  ctx.textAlign = 'left';
}

/** The cut-outs from the site. Solid means it is happening; hollow means it may. */
function kindSticker(ctx: SKRSContext2D, kind: Kind, hollow: boolean, x: number, y: number, size: number): void {
  const unit = size / 64;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(unit, unit);
  ctx.lineJoin = 'round';
  const shape = new Path2D(kind === 'tsunami' ? WAVE : '');
  const draw = (extra: number, color: string, down = 0) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.save();
    ctx.translate(0, down);
    if (kind === 'tsunami') {
      ctx.fill(shape);
      if (extra > 0) {
        ctx.lineWidth = extra * 2;
        ctx.stroke(shape);
      }
    } else {
      ctx.beginPath();
      for (const [bx, by, width] of FUNNEL) ctx.roundRect(bx - extra, by - extra, width + extra * 2, 8 + extra * 2, 4 + extra);
      ctx.fill();
    }
    ctx.restore();
  };
  draw(5, 'rgb(0 0 0 / 0.16)', 2.4);
  draw(5, '#fff');
  draw(hollow ? 1.5 : 0, HAZARD[kind]);
  if (hollow && kind === 'tornado') draw(-1.5, '#fff');
  if (kind === 'tsunami') {
    ctx.lineWidth = 3;
    ctx.stroke(shape);
    if (hollow) {
      ctx.fillStyle = '#fff';
      ctx.fill(shape);
    }
  }
  ctx.restore();
}

function face(ctx: SKRSContext2D, weight: number, size: number, sharp: number, tracking: number): void {
  ctx.font = `${weight} ${size}px Geologica, "Geologica Ext"`;
  ctx.fontVariationSettings = `'wght' ${weight}, 'SHRP' ${sharp}`;
  ctx.letterSpacing = `${size * tracking}px`;
}

/** Breaks text into lines at most `width` wide, and shortens what does not fit in `most` of them. */
function wrap(ctx: SKRSContext2D, text: string, width: number, most: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (!lines.at(-1) || ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const kept = lines.slice(0, most);
  const last = kept.length - 1;
  const cut = lines.length > most;
  while (kept[last]!.length > 1 && ctx.measureText(kept[last]! + (cut ? '…' : '')).width > width) kept[last] = kept[last]!.slice(0, -1);
  if (cut) kept[last] = `${kept[last]!.replace(/[\s,.]+$/, '')}…`;
  return kept;
}

function paintWords(ctx: SKRSContext2D, scene: Scene): void {
  ctx.textBaseline = 'alphabetic';
  const pill = (x: number, width: number, height: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, 48 + (58 - height) / 2, width, height, height / 2);
    ctx.fill();
  };
  face(ctx, 900, 28, 0, -0.05);
  const name = ctx.measureText('tornadoe').width;
  ctx.fillStyle = 'rgb(0 0 0 / 0.16)';
  ctx.beginPath();
  ctx.roundRect(LEFT, 51, name + 86, 58, 29);
  ctx.fill();
  pill(LEFT, name + 86, 58, '#fff');
  kindSticker(ctx, 'tornado', false, LEFT + 36, 77, 34);
  ctx.textBaseline = 'alphabetic';
  face(ctx, 900, 28, 0, -0.05);
  ctx.fillStyle = INK;
  ctx.fillText('tornadoe', LEFT + 62, 86);
  if (scene.simulated) {
    face(ctx, 700, 19, 0, -0.01);
    const width = ctx.measureText('Simulated data').width + 36;
    pill(LEFT + name + 102, width, 42, INK);
    ctx.fillStyle = MOODS.day[scene.mood].bg;
    ctx.fillText('Simulated data', LEFT + name + 120, 84);
  }

  const sharp = scene.mood === 'warning' ? 100 : 0;
  const width = 470;
  let size = 112;
  let headline: string[];
  do {
    size -= 4;
    face(ctx, 900, size, sharp, -0.055);
    headline = wrap(ctx, scene.headline, width, 9);
  } while (size > 56 && (headline.length > 3 || (headline.length > 2 && scene.rows.length > 1) || headline.some((line) => ctx.measureText(line).width > width)));

  let y = 142 + size * 0.86;
  ctx.fillStyle = INK;
  for (const line of headline) {
    ctx.fillText(line, LEFT - size * 0.035, y);
    y += size * 0.88;
  }
  y += 4 - size * 0.88 + size * 0.24;

  const paragraph = (text: string, weight: number, font: number, most: number, alpha = 1) => {
    face(ctx, weight, font, 0, weight > 600 ? -0.025 : -0.005);
    ctx.globalAlpha = alpha;
    for (const line of text.split('\n').flatMap((part) => wrap(ctx, part, font > 30 ? 450 : 425, most))) {
      y += font * 1.2;
      ctx.fillText(line, LEFT, y);
    }
    ctx.globalAlpha = 1;
  };
  if (scene.place) paragraph(scene.place, 800, 39, 3);
  y += scene.place ? 12 : 2;
  if (scene.note) paragraph(scene.note, 550, 26, 3, 0.88);

  y += 18;
  for (const { event, text } of scene.rows) {
    if (y + 62 > HEIGHT - 16) break;
    sticker(ctx, event, LEFT + 27, y + 33, 54);
    ctx.textBaseline = 'middle';
    face(ctx, 750, 26, 0, -0.03);
    const lines = wrap(ctx, text, 345, 2);
    ctx.fillStyle = INK;
    lines.forEach((line, i) => ctx.fillText(line, LEFT + 74, y + 34 + (i - (lines.length - 1) / 2) * 28));
    y += 68;
  }
}

const KEPT = 300;
const gallery = new Map<string, Promise<Buffer>>();
/** Versions that are still in line to be painted. */
const waiting = new Set<string>();
let line: Promise<unknown> = Promise.resolve();

/** A short name for what a scene looks like. In an address, it makes other services fetch a changed picture again. */
export const versionOf = (scene: Scene) => createHash('sha1').update(JSON.stringify(scene)).digest('base64url').slice(0, 10);

/**
 * Each picture is painted once. Painting holds up everything else for about a tenth of a second,
 * so pictures wait in line, and other work gets its turn in between. An alert does not wait:
 * `urgent` skips the line.
 */
export function banner(scene: Scene, urgent = false): Promise<Buffer> {
  const version = versionOf(scene);
  const known = gallery.get(version);
  if (known && !(urgent && waiting.has(version))) return known;

  const fresh = urgent ? paint(scene) : inLine(version, scene);
  gallery.set(version, fresh);
  fresh.catch(() => gallery.delete(version));
  if (gallery.size > KEPT) gallery.delete(gallery.keys().next().value!);
  return fresh;
}

function inLine(version: string, scene: Scene): Promise<Buffer> {
  waiting.add(version);
  const turn = line.then(async () => {
    await setImmediate();
    waiting.delete(version);
    return paint(scene);
  });
  line = turn.catch(() => {});
  return turn;
}

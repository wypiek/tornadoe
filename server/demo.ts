import type { Polygon } from 'geojson';
import { travel } from '../shared/geo.ts';
import type { HazardEvent, LngLat } from '../shared/types.ts';
import { outline } from './sources/counties.ts';
import type { Store } from './store.ts';

const MINUTE = 60_000;

/** Places along real plate boundaries, so the simulated globe looks like the real one. */
const FAULTS: [place: string, lng: number, lat: number, depthKm: number][] = [
  ['off the east coast of Honshu, Japan', 142.4, 38.1, 32],
  ['near the coast of Ecuador', -80.3, -0.9, 20],
  ['south of the Fiji Islands', -178.2, -24.1, 520],
  ['Kepulauan Mentawai region, Indonesia', 99.4, -2.6, 25],
  ['central Italy', 13.2, 42.7, 10],
  ['western Türkiye', 28.1, 39.0, 9],
  ['Antofagasta, Chile', -69.1, -22.9, 98],
  ['near Ridgecrest, California', -117.6, 35.7, 8],
  ['Hawaii, near Volcano', -155.3, 19.4, 4],
  ['Andreanof Islands, Alaska', -176.1, 51.6, 44],
  ['Kodiak Island region, Alaska', -152.8, 57.3, 30],
  ['Hindu Kush region, Afghanistan', 70.9, 36.5, 205],
  ['near the coast of Oaxaca, Mexico', -96.4, 15.8, 24],
  ['North Island of New Zealand', 176.9, -38.4, 60],
  ['Mindanao, Philippines', 126.5, 7.1, 70],
  ['southwestern Iceland', -22.3, 63.9, 5],
  ['Mid-Atlantic Ridge', -29.6, 0.9, 10],
  ['Crete, Greece', 25.1, 35.1, 42],
  ['Vanuatu', 167.3, -15.6, 120],
  ['South Sandwich Islands region', -27.2, -58.4, 55],
];

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!;
/** Small quakes vastly outnumber large ones (Gutenberg–Richter). */
const magnitude = (floor: number) => Math.min(7.4, floor - Math.log10(1 - Math.random() * 0.9999) * 0.95);

/** Unique across restarts, so Discord is not told that a new event is an old one. */
const run = Date.now().toString(36);
let serial = 0;

function quake(startedAt: number, floor = 1.6): HazardEvent {
  const [place, lng, lat, depthKm] = pick(FAULTS);
  const m = Math.round(magnitude(floor) * 10) / 10;
  const at = travel([lng, lat], Math.random() * 360, Math.random() * 260);
  return {
    id: `demo-${run}-${++serial}`,
    aliases: [],
    source: 'demo',
    kind: 'earthquake',
    level: 'observed',
    title: `Magnitude ${m.toFixed(1)} earthquake`,
    place,
    startedAt,
    updatedAt: startedAt,
    expiresAt: null,
    point: at,
    area: null,
    url: 'https://earthquake.usgs.gov/',
    quake: {
      magnitude: m,
      depthKm,
      felt: m > 4 ? Math.round(10 ** (m - 3)) : null,
      tsunamiPossible: m >= 7,
      pager: m >= 6.5 ? 'yellow' : m >= 5 ? 'green' : null,
    },
    alert: null,
  };
}

interface Storm {
  place: string;
  at: LngLat;
  heading: number;
  speedKmh: number;
  observed: boolean;
  office: string;
}

const STORMS: Storm[] = [
  { place: 'Cleveland and McClain, Oklahoma', at: [-97.52, 35.18], heading: 55, speedKmh: 56, observed: true, office: 'Norman OK' },
  { place: 'Sedgwick, Kansas', at: [-97.45, 37.62], heading: 40, speedKmh: 64, observed: false, office: 'Wichita KS' },
  { place: 'Cullman and Morgan, Alabama', at: [-86.9, 34.25], heading: 62, speedKmh: 80, observed: false, office: 'Huntsville AL' },
];

/** The familiar warning shape: narrow at the storm, widening the way it is heading. */
function cone({ at, heading, speedKmh }: Storm): Polygon {
  const reach = speedKmh * 0.75;
  const corner = (bearing: number, km: number) => travel(at, heading + bearing, km);
  const ring = [corner(-120, 9), corner(-22, reach), corner(22, reach), corner(120, 9)];
  return { type: 'Polygon', coordinates: [[...ring, ring[0]!]] };
}

function warning(storm: Storm, startedAt: number, lastsMinutes: number): HazardEvent {
  return {
    id: `demo-${run}-${++serial}`,
    aliases: [],
    source: 'demo',
    kind: 'tornado',
    level: 'warning',
    title: 'Tornado warning',
    place: storm.place,
    startedAt,
    updatedAt: startedAt,
    expiresAt: startedAt + lastsMinutes * MINUTE,
    point: storm.at,
    area: cone(storm),
    url: 'https://www.weather.gov/safety/tornado',
    quake: null,
    alert: {
      detection: storm.observed ? 'observed' : 'radar',
      motion: { heading: storm.heading, speedKmh: storm.speedKmh },
      instruction:
        'TAKE COVER NOW! Move to a basement or an interior room on the lowest floor of a sturdy building. Avoid windows. If you are outdoors, in a mobile home, or in a vehicle, move to the closest substantial shelter and protect yourself from flying debris.',
      description: 'This warning is simulated. No storm is happening.',
      sender: `Simulated National Weather Service ${storm.office}`,
    },
  };
}

function watch(startedAt: number): HazardEvent {
  const oklahoma = ['40027', '40087', '40109', '40017', '40051', '40049', '40125', '40081', '40083', '40073', '40015', '40031', '40033', '40137', '40019', '40099', '40123', '40063', '40133', '40107', '40119', '40037', '40047', '40103', '40011', '40149', '40039'];
  return {
    ...warning(STORMS[0]!, startedAt, 300),
    id: `demo-${run}-watch`,
    level: 'watch',
    title: 'Tornado watch',
    place: '27 areas in Oklahoma',
    point: [-97.4, 35.6],
    area: outline(oklahoma),
    alert: {
      detection: null,
      motion: null,
      instruction:
        'A tornado watch means conditions are favorable for tornadoes and severe thunderstorms in and close to the watch area. Be on the lookout for threatening weather and listen for later statements and possible warnings.',
      description: 'This watch is simulated. No storm is happening.',
      sender: 'Simulated Storm Prediction Center',
    },
  };
}

/** Plays a busy day: a full history of quakes, an outbreak in Oklahoma, and news every 20 seconds. */
export function startDemo(store: Store): void {
  const now = Date.now();
  let events: HazardEvent[] = [
    ...Array.from({ length: 190 }, () => quake(now - Math.random() * 23.5 * 60 * MINUTE)),
    { ...quake(now - 9 * 60 * MINUTE, 6.3), id: `demo-${run}-large` },
    watch(now - 50 * MINUTE),
    warning(STORMS[0]!, now - 6 * MINUTE, 40),
  ];
  const publish = () => store.replace('demo', events);
  publish();

  let beat = 0;
  const timer = setInterval(() => {
    beat += 1;
    const at = Date.now();
    events = events.filter((event) => event.quake || event.expiresAt! > at);
    const storm = STORMS[(beat / 3) % STORMS.length];
    if (beat % 3 === 0 && storm && !events.some((event) => event.place === storm.place)) {
      events.push(warning(storm, at, 12));
    } else {
      events.push(quake(at, beat % 4 === 0 ? 5 : 2.4));
    }
    publish();
  }, 20_000);
  timer.unref();
}

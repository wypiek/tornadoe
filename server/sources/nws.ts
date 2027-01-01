import type { MultiPolygon, Polygon } from 'geojson';
import { centroid } from '../../shared/geo.ts';
import { tidyProse } from '../../shared/hazards.ts';
import type { Alert, HazardEvent, Kind, Level, LngLat } from '../../shared/types.ts';
import { outline } from './counties.ts';

const PRODUCTS: Record<string, { kind: Kind; level: Level }> = {
  'Tornado Warning': { kind: 'tornado', level: 'warning' },
  'Tornado Watch': { kind: 'tornado', level: 'watch' },
  'Tsunami Warning': { kind: 'tsunami', level: 'warning' },
  'Tsunami Advisory': { kind: 'tsunami', level: 'advisory' },
  'Tsunami Watch': { kind: 'tsunami', level: 'watch' },
};

export const NWS_URL = `https://api.weather.gov/alerts/active?status=actual&event=${Object.keys(PRODUCTS)
  .map(encodeURIComponent)
  .join(',')}`;

interface NwsFeature {
  geometry: Polygon | MultiPolygon | null;
  properties: {
    id: string;
    areaDesc: string;
    geocode?: { SAME?: string[] };
    references?: { identifier: string }[];
    sent: string;
    effective: string;
    onset: string | null;
    expires: string;
    ends: string | null;
    status: string;
    messageType: string;
    event: string;
    senderName: string;
    description: string | null;
    instruction: string | null;
    parameters?: Record<string, string[] | undefined>;
  };
}

/**
 * Valid Time Event Code. Every statement about one storm shares office, phenomenon, significance
 * and number, while the alert id changes with each update.
 * /O.NEW.KOUN.TO.W.0042.260501T2210Z-260501T2245Z/
 */
function parseVtec(raw: string | undefined) {
  const match = /^\/\w\.(\w{3})\.(\w{4})\.(\w{2})\.(\w)\.(\d{4})\.(\d{6}T\d{4}Z)-(\d{6}T\d{4}Z)\/$/.exec(raw ?? '');
  if (!match) return null;
  const [, action, office, phenomenon, significance, number, begins, ends] = match as unknown as string[];
  return { action, office, phenomenon, significance, number, begins: vtecTime(begins!), ends: vtecTime(ends!) };
}

function vtecTime(raw: string): number | null {
  if (raw.startsWith('000000')) return null;
  const [, yy, mm, dd, h, m] = /^(\d\d)(\d\d)(\d\d)T(\d\d)(\d\d)Z$/.exec(raw) as unknown as string[];
  return Date.UTC(2000 + Number(yy), Number(mm) - 1, Number(dd), Number(h), Number(m));
}

const OVER = new Set(['CAN', 'EXP', 'UPG']);

function eventKey({ properties: p }: NwsFeature, vtec: ReturnType<typeof parseVtec>): string {
  if (!vtec) {
    const first = p.references?.map((reference) => reference.identifier).sort()[0];
    return `nws-${(first ?? p.id).replace(/^urn:oid:/, '')}`;
  }
  // Numbers restart each year. The end time is the one date every statement repeats: updates blank
  // out the start, which would split a warning that runs over New Year into two.
  const year = new Date(vtec.ends ?? Date.parse(p.sent)).getUTCFullYear();
  // Tornado watches are numbered nationally, and each local office repeats the same one.
  const office = vtec.phenomenon === 'TO' && vtec.significance === 'A' ? 'US' : vtec.office;
  return ['nws', office, vtec.phenomenon, vtec.significance, vtec.number, year].join('-');
}

/** "...storm...245DEG...30KT...35.21,-97.44": where the storm comes *from*, and how fast. */
function parseMotion(raw: string | undefined) {
  const match = /\.\.\.(\d+)DEG\.\.\.(\d+)KT\.\.\.(.+)$/.exec(raw ?? '');
  if (!match) return null;
  const points = match[3]!
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(',').map(Number))
    .filter((pair) => pair.length === 2 && pair.every(Number.isFinite));
  if (points.length === 0) return null;
  const [lat, lng] = points[Math.floor(points.length / 2)]!;
  return {
    at: [lng, lat] as LngLat,
    heading: (Number(match[1]) + 180) % 360,
    speedKmh: Math.round(Number(match[2]) * 1.852),
  };
}

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  GU: 'Guam', AS: 'American Samoa', VI: 'U.S. Virgin Islands', MP: 'Northern Mariana Islands',
};

const and = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** "Cleveland, OK; McClain, OK" becomes "Cleveland and McClain, Oklahoma". */
export function describeAreas(descriptions: string[]): string {
  const areas = [...new Set(descriptions.flatMap((text) => text.split(';').map((area) => area.trim())))].filter(Boolean);
  const names = areas.map((area) => area.replace(/, [A-Z]{2}$/, ''));
  const states = [...new Set(areas.flatMap((area) => STATES[/, ([A-Z]{2})$/.exec(area)?.[1] ?? ''] ?? []))];
  const where = states.length > 0 ? and(states) : '';
  if (areas.length > 6) return where ? `${areas.length} areas in ${where}` : `${areas.length} areas`;
  const listed = areas.length > 3 ? and([...names.slice(0, 2), `${areas.length - 2} more`]) : and(names);
  return where ? `${listed}, ${where}` : listed;
}

/** Office home pages drop the leading K or P of the ICAO code; San Juan does not follow suit. */
function officeUrl(office: string | undefined, kind: Kind): string {
  if (kind === 'tsunami') return 'https://www.tsunami.gov/';
  if (!office) return 'https://www.weather.gov/alerts';
  return `https://www.weather.gov/${office === 'TJSJ' ? 'sju' : office.slice(1).toLowerCase()}/`;
}

export function parseNws(body: unknown, now = Date.now()): HazardEvent[] {
  const { features } = body as { features?: NwsFeature[] };
  if (!Array.isArray(features)) throw new Error('The Weather Service answered without a feature list');

  const groups = new Map<string, { feature: NwsFeature; vtec: ReturnType<typeof parseVtec> }[]>();
  for (const feature of features) {
    const p = feature.properties;
    // Tests and exercises use the same channel as the real thing.
    if (!PRODUCTS[p.event] || p.status !== 'Actual' || p.messageType === 'Cancel') continue;
    const vtec = parseVtec(p.parameters?.VTEC?.[0]);
    if (vtec && OVER.has(vtec.action!)) continue;
    if (Date.parse(p.ends ?? p.expires) <= now) continue;
    const key = eventKey(feature, vtec);
    groups.set(key, [...(groups.get(key) ?? []), { feature, vtec }]);
  }

  return [...groups].map(([id, members]) => {
    members.sort((a, b) => Date.parse(b.feature.properties.sent) - Date.parse(a.feature.properties.sent));
    const { feature, vtec } = members[0]!;
    const p = feature.properties;
    const product = PRODUCTS[p.event]!;
    const all = members.map((member) => member.feature);

    const shapes = all.flatMap(({ geometry }) =>
      !geometry ? [] : geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates,
    );
    const area: HazardEvent['area'] =
      shapes.length === 1
        ? { type: 'Polygon', coordinates: shapes[0]! }
        : shapes.length > 1
          ? { type: 'MultiPolygon', coordinates: shapes }
          : outline(all.flatMap(({ properties }) => properties.geocode?.SAME ?? []));

    const motion = parseMotion(p.parameters?.eventMotionDescription?.[0]);
    const catastrophic = p.parameters?.tornadoDamageThreat?.[0] === 'CATASTROPHIC';
    const level: Level = product.level === 'warning' && catastrophic ? 'emergency' : product.level;
    const detection = p.parameters?.tornadoDetection?.[0];

    return {
      id,
      aliases: [],
      source: 'nws',
      kind: product.kind,
      level,
      title: level === 'emergency' ? 'Tornado emergency' : p.event[0] + p.event.slice(1).toLowerCase(),
      place: describeAreas(all.map(({ properties }) => properties.areaDesc)),
      startedAt: vtec?.begins ?? Date.parse(p.onset ?? p.effective),
      updatedAt: Date.parse(p.sent),
      expiresAt: Math.max(...all.map(({ properties }) => Date.parse(properties.ends ?? properties.expires))),
      point: motion?.at ?? (area ? centroid(area) : null),
      area,
      url: officeUrl(id.startsWith('nws-US-') ? undefined : vtec?.office, product.kind),
      quake: null,
      alert: {
        detection: detection === 'OBSERVED' ? 'observed' : detection ? 'radar' : null,
        motion: motion && motion.speedKmh > 0 ? { heading: motion.heading, speedKmh: motion.speedKmh } : null,
        instruction: p.instruction ? tidyProse(p.instruction) : null,
        description: p.description ? tidyProse(p.description) : null,
        sender: p.senderName.replace(/^NWS /, 'National Weather Service '),
      } satisfies Alert,
    } satisfies HazardEvent;
  });
}

import type { HazardEvent } from '#shared/types.ts';

const MINUTE = 60_000;
const imperial = /^en-(US|LR)\b|^my\b/.test(navigator.language);
const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export const count = (value: number) => whole.format(value);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export const distance = (km: number) => (imperial ? `${count(km * 0.621371)} mi` : `${count(km)} km`);
/** The unit distances are chosen in, for controls that should land on round numbers. */
export const unit = imperial ? { name: 'miles', km: 1.609344 } : { name: 'kilometers', km: 1 };
/** USGS measures places in kilometers ("48 km SE of Kastrí, Greece"), whatever the visitor is used to. */
export const placeOf = ({ place }: HazardEvent) =>
  place.replace(/^(\d+) km ([NSEW]+) of /, (_, km: string, way: string) => {
    const far = distance(Number(km));
    return far.startsWith('0 ') ? 'Near ' : `${far} ${way} of `;
  });
export const speed = (kmh: number) => (imperial ? `${count(kmh * 0.621371)} mph` : `${count(kmh)} km/h`);

export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / MINUTE);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
}

export function left(until: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((until - now) / MINUTE));
  if (minutes < 1) return 'Ending now';
  return minutes < 90 ? `${minutes} min left` : `${plural(Math.round(minutes / 60), 'hour')} left`;
}

/** 23:04, or 3:23:04 once it runs past an hour. */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** What to do right now, for someone inside the warned area. The two hazards call for opposite moves. */
export function refuge(event: HazardEvent): { title: string; advice: string } {
  return event.kind === 'tsunami'
    ? { title: 'Move to high ground', advice: 'Get away from the coast, inland or uphill, and stay there until officials say it is safe.' }
    : { title: 'Take shelter now', advice: 'Get to the lowest floor, away from windows.' };
}

/** One short line under an event's place. */
export function meta(event: HazardEvent, now: number): string {
  if (event.quake) {
    const { depthKm } = event.quake;
    return depthKm === null ? ago(event.startedAt, now) : `${ago(event.startedAt, now)}, ${distance(depthKm)} deep`;
  }
  return event.expiresAt === null ? event.title : `${event.title}, ${left(event.expiresAt, now).toLowerCase()}`;
}

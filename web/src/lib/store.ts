import { useSyncExternalStore } from 'react';
import { distanceTo } from '#shared/geo.ts';
import { urgency } from '#shared/hazards.ts';
import type { Mood } from '#shared/look.ts';
import { alertsIn, quakesIn } from '#shared/summary.ts';
import type { HazardEvent, LngLat, Status, StreamMessages } from '#shared/types.ts';
import { unit } from './format.ts';

export type Tab = 'alerts' | 'quakes' | 'near';

export interface State {
  events: HazardEvent[];
  status: Status | null;
  link: 'connecting' | 'live' | 'lost';
  /** Server time, ticking once a second. */
  now: number;
  tab: Tab;
  selectedId: string | null;
  me: LngLat | null;
  radiusKm: number;
  notify: boolean;
  picking: boolean;
  /** Someone followed a link to an event that has since ended. */
  gone: boolean;
  /** The planet fills the page, so there is no flat colour left to write on. */
  exploring: boolean;
}

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem('tornadoe') ?? '{}') as Partial<Pick<State, 'me' | 'radiusKm' | 'notify'>>;
  } catch {
    return {};
  }
})();

let state: State = {
  events: [],
  status: null,
  link: 'connecting',
  now: Date.now(),
  tab: 'alerts',
  selectedId: /^\/e\/(.+)/.test(location.pathname) ? decodeURIComponent(location.pathname.slice(3)) : null,
  me: saved.me ?? null,
  radiusKm: saved.radiusKm ?? 200 * unit.km,
  notify: saved.notify ?? false,
  picking: false,
  gone: false,
  exploring: false,
};

const listeners = new Set<() => void>();
const arrivals = new Set<(event: HazardEvent) => void>();

export const getState = () => state;

export function setState(patch: Partial<State>): void {
  state = { ...state, ...patch };
  if ('me' in patch || 'radiusKm' in patch || 'notify' in patch) {
    const { me, radiusKm, notify } = state;
    localStorage.setItem('tornadoe', JSON.stringify({ me, radiusKm, notify }));
  }
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called for each event that starts while the page is open. */
export function onArrival(listener: (event: HazardEvent) => void): () => void {
  arrivals.add(listener);
  return () => arrivals.delete(listener);
}

export function useStore<T>(select: (state: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

export function select(id: string | null): void {
  const event = state.events.find((candidate) => candidate.id === id);
  history.replaceState(null, '', id ? `/e/${encodeURIComponent(id)}` : '/');
  setState({ selectedId: id, gone: false, ...(event && state.tab !== 'near' && { tab: event.quake ? 'quakes' : 'alerts' }) });
}

export function connect(): void {
  const source = new EventSource('/api/stream');
  let skew = 0;
  let first = true;
  /** Every id ever received, so that a renamed or repeated event is not news. */
  const seen = new Set<string>();
  const announce = (events: HazardEvent[], quietly = false) => {
    for (const event of events) {
      const isNews = ![event.id, ...event.aliases].some((id) => seen.has(id));
      seen.add(event.id);
      if (isNews && !quietly) for (const listener of arrivals) listener(event);
    }
  };
  const on = <T extends keyof StreamMessages>(type: T, handle: (data: StreamMessages[T]) => void) =>
    source.addEventListener(type, (message) => handle(JSON.parse(message.data) as StreamMessages[T]));

  on('snapshot', ({ now, events, status }) => {
    skew = now - Date.now();
    setState({ events, status, now, link: 'live' });
    // After a reconnection, what came in meanwhile still has to be announced.
    announce(events, first);
    first = false;
    if (state.selectedId) {
      const gone = !events.some(({ id }) => id === state.selectedId);
      select(gone ? null : state.selectedId);
      setState({ gone });
    }
  });
  on('upsert', (incoming) => {
    const updated = new Map(state.events.map((event) => [event.id, event]));
    for (const event of incoming) updated.set(event.id, event);
    setState({ events: [...updated.values()] });
    announce(incoming);
  });
  on('remove', (ids) => setState({ events: state.events.filter((event) => !ids.includes(event.id)) }));
  on('status', (status) => setState({ status }));
  source.addEventListener('error', () => setState({ link: 'lost' }));
  setInterval(() => setState({ now: Date.now() + skew }), 1000);
}

// ── Views of the data. Each is cached on its inputs, so React sees a stable value. ──

function memo<A extends unknown[], R>(compute: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | undefined;
  return (...args) => {
    if (!last || args.some((arg, i) => arg !== last!.args[i])) last = { args, result: compute(...args) };
    return last.result;
  };
}

const alertsOf = memo(alertsIn);
const quakesOf = memo(quakesIn);
const nearOf = memo((events: HazardEvent[], me: LngLat | null, radiusKm: number) =>
  !me
    ? []
    : events
        .map((event) => ({ event, km: distanceTo(event, me) ?? Infinity }))
        .filter(({ km }) => km <= radiusKm)
        .sort((a, b) => a.km - b.km || urgency(b.event) - urgency(a.event)),
);

export const selectAlerts = (s: State) => alertsOf(s.events);
export const selectQuakes = (s: State) => quakesOf(s.events);
export const selectNear = (s: State) => nearOf(s.events, s.me, s.radiusKm);
export const selectSelected = (s: State) => s.events.find((event) => event.id === s.selectedId) ?? null;

/** The warning the visitor is standing in, if any. Nothing else on the page matters more. */
const insideOf = memo((events: HazardEvent[], me: LngLat | null) =>
  me
    ? (alertsOf(events).find(
        (event) => (event.level === 'warning' || event.level === 'emergency') && distanceTo(event, me) === 0,
      ) ?? null)
    : null,
);
export const selectInside = (s: State) => insideOf(s.events, s.me);

export const isStale = (s: State, feed: 'nws' | 'usgs') =>
  s.link === 'lost' || (s.status?.feeds.some(({ id, stale }) => id === feed && stale) ?? false);

export function selectMood(s: State): Mood {
  if (selectInside(s)) return 'warning';
  const selected = selectSelected(s);
  if (selected?.quake || (!selected && s.tab === 'quakes')) return 'quakes';
  if (!selected && s.tab === 'near') return 'near';
  const levels = (selected ? [selected] : selectAlerts(s)).map((event) => event.level);
  if (levels.includes('warning') || levels.includes('emergency')) return 'warning';
  return levels.length > 0 ? 'watch' : 'calm';
}

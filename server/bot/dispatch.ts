import { urgency } from '../../shared/hazards.ts';
import type { HazardEvent } from '../../shared/types.ts';
import type { GuildSettings } from '../db.ts';

/** A quake older than this is history, not an alert. Warnings count for as long as they run. */
const QUAKE_NEWS = 60 * 60_000;

/**
 * Names under which an event is remembered as delivered. An escalation to a tornado emergency
 * is its own piece of news, so it gets its own key.
 */
export function deliveryKeys(event: HazardEvent): string[] {
  const suffix = event.level === 'emergency' ? '#emergency' : '';
  return [event.id, ...event.aliases].map((id) => id + suffix);
}

export interface Recipient {
  joinedAt: number;
  settings: GuildSettings;
  wasDelivered: (keys: string[]) => boolean;
}

/** The alerts one server should hear about now, most urgent first. */
export function dueFor(
  { joinedAt, settings, wasDelivered }: Recipient,
  events: HazardEvent[],
  defaultMinMagnitude: number,
  now = Date.now(),
): HazardEvent[] {
  return events
    .filter((event) => {
      if (settings.muted.includes(event.kind)) return false;
      if (event.quake) {
        if (event.quake.magnitude < (settings.minMagnitude ?? defaultMinMagnitude)) return false;
        if (event.startedAt < Math.max(joinedAt, now - QUAKE_NEWS)) return false;
      } else if (event.expiresAt !== null && event.expiresAt <= now) {
        return false;
      }
      return !wasDelivered(deliveryKeys(event));
    })
    .sort((a, b) => urgency(b, now) - urgency(a, now));
}

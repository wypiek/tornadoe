import { EventEmitter } from 'node:events';
import type { HazardEvent } from '../shared/types.ts';

const QUAKE_LIFETIME = 24 * 3_600_000;

const isOver = (event: HazardEvent, now: number) =>
  event.quake ? event.startedAt < now - QUAKE_LIFETIME : event.expiresAt !== null && event.expiresAt <= now;

/** What is happening right now. Everything in it can be fetched again, so it lives in memory. */
export class Store extends EventEmitter<{ upsert: [HazardEvent[]]; remove: [string[]] }> {
  #events = new Map<string, HazardEvent>();

  all(): HazardEvent[] {
    return [...this.#events.values()];
  }

  /** Takes a source's complete current list and works out what changed. */
  replace(source: HazardEvent['source'], incoming: HazardEvent[], now = Date.now()): void {
    const changed: HazardEvent[] = [];
    const gone = new Set(this.all().flatMap((event) => (event.source === source ? [event.id] : [])));

    for (const event of incoming) {
      if (isOver(event, now)) continue;
      const before = this.#events.get(event.id);
      // An update to a warning may restate its start; the first one we heard is the real one.
      const next = before ? { ...event, startedAt: Math.min(event.startedAt, before.startedAt) } : event;
      gone.delete(event.id);
      if (before && JSON.stringify(before) === JSON.stringify(next)) continue;
      this.#events.set(event.id, next);
      changed.push(next);
    }

    this.#drop([...gone]);
    if (changed.length > 0) this.emit('upsert', changed);
  }

  /** Warnings must lapse on time even when the feed that would say so is down. */
  sweep(now = Date.now()): void {
    this.#drop(this.all().flatMap((event) => (isOver(event, now) ? [event.id] : [])));
  }

  #drop(ids: string[]): void {
    if (ids.length === 0) return;
    for (const id of ids) this.#events.delete(id);
    this.emit('remove', ids);
  }
}

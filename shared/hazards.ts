import type { HazardEvent } from './types.ts';

const HOUR = 3_600_000;

/** Higher is more urgent. Orders lists, and decides which alert gets the spotlight. */
export function urgency(event: HazardEvent, now = Date.now()): number {
  if (event.quake) {
    const freshness = Math.max(0, 1 - (now - event.startedAt) / (3 * HOUR));
    return freshness * Math.max(0, (event.quake.magnitude - 4) * 20);
  }
  const base = { emergency: 100, warning: 80, watch: 45, advisory: 40, observed: 0 }[event.level];
  return base + (event.kind === 'tsunami' ? 5 : 0) + (event.alert?.detection === 'observed' ? 8 : 0);
}

const COMPASS = [
  'north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest',
] as const;

export function compass(degrees: number): string {
  return COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]!;
}

/** NWS prose is hard-wrapped and shouts; keep the words, drop the line breaks. */
export function tidyProse(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

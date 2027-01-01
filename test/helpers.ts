import { readFileSync } from 'node:fs';
import type { HazardEvent } from '../shared/types.ts';

export const fixture = (name: string): { features: any[] } =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

const base = { aliases: [], point: null, area: null, updatedAt: 0, url: 'https://example.com/' } as const;

export const quake = (id: string, magnitude: number, startedAt = Date.now(), aliases: string[] = []): HazardEvent => ({
  ...base, id, aliases, startedAt, source: 'usgs', kind: 'earthquake', level: 'observed', expiresAt: null, alert: null,
  title: `Magnitude ${magnitude.toFixed(1)} earthquake`, place: 'Somewhere',
  quake: { magnitude, depthKm: 10, felt: null, tsunamiPossible: false, pager: null },
});

export const warning = (id: string, more: Partial<HazardEvent> = {}): HazardEvent => ({
  ...base, id, aliases: [], startedAt: Date.now() - 60_000, source: 'nws', kind: 'tornado', level: 'warning',
  expiresAt: Date.now() + 30 * 60_000, title: 'Tornado warning', place: 'Cleveland, Oklahoma', quake: null,
  alert: { detection: 'radar', motion: null, instruction: 'TAKE COVER NOW!', description: null, sender: 'National Weather Service Norman OK' },
  ...more,
});

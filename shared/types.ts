import type { MultiPolygon, Polygon } from 'geojson';

export type Kind = 'tornado' | 'earthquake' | 'tsunami';

/** `observed` is something that happened (a quake); the rest are official alert levels. */
export type Level = 'emergency' | 'warning' | 'watch' | 'advisory' | 'observed';

export type LngLat = [lng: number, lat: number];

export interface Quake {
  magnitude: number;
  depthKm: number | null;
  felt: number | null;
  /** USGS flag: the quake was large enough, and placed so, that a tsunami is possible. */
  tsunamiPossible: boolean;
  /** USGS PAGER impact estimate. */
  pager: 'green' | 'yellow' | 'orange' | 'red' | null;
}

export interface Alert {
  /** Tornado warnings only: seen on the ground, or inferred from radar rotation. */
  detection: 'observed' | 'radar' | null;
  /** Direction of travel in degrees clockwise from north, and speed. */
  motion: { heading: number; speedKmh: number } | null;
  instruction: string | null;
  description: string | null;
  sender: string;
}

export interface HazardEvent {
  id: string;
  /** Other ids the source has used for the same event, so it is never announced twice. */
  aliases: string[];
  source: 'nws' | 'usgs' | 'demo';
  kind: Kind;
  level: Level;
  title: string;
  place: string;
  startedAt: number;
  updatedAt: number;
  expiresAt: number | null;
  point: LngLat | null;
  area: Polygon | MultiPolygon | null;
  url: string;
  quake: Quake | null;
  alert: Alert | null;
}

export interface FeedStatus {
  id: 'nws' | 'usgs' | 'demo';
  name: string;
  lastOkAt: number | null;
  /** True once the feed has gone too long without a good answer to be trusted. */
  stale: boolean;
}

export interface BotStatus {
  state: 'off' | 'connecting' | 'online' | 'error';
  servers: number;
  inviteUrl: string | null;
}

export interface Status {
  demo: boolean;
  feeds: FeedStatus[];
  bot: BotStatus;
}

/** Messages sent over `/api/stream`, keyed by SSE event name. */
export interface StreamMessages {
  snapshot: { now: number; events: HazardEvent[]; status: Status };
  upsert: HazardEvent[];
  remove: string[];
  status: Status;
}

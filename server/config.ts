import { resolve } from 'node:path';

const env = process.env;

function number(name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function publicUrl(): string | null {
  const raw = env.PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (!raw) return null;
  const { hostname } = new URL(raw);
  // Nobody reading Discord can open the host's own localhost.
  return hostname === 'localhost' || hostname === '127.0.0.1' ? null : raw;
}

export const config = {
  port: number('PORT', 3000),
  host: env.HOST?.trim() || '0.0.0.0',
  dataDir: resolve(env.DATA_DIR?.trim() || './data'),
  webDir: resolve(import.meta.dirname, '../web/dist'),
  publicUrl: publicUrl(),
  discordToken: env.DISCORD_TOKEN?.trim() || null,
  discordMinMagnitude: number('DISCORD_MIN_MAGNITUDE', 5),
  /** The Weather Service asks for a way to reach whoever runs a client. */
  nwsContact: env.NWS_CONTACT?.trim() || null,
  demo: /^(1|true|yes)$/i.test(env.DEMO?.trim() ?? ''),
};

export type Config = typeof config;

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Kind } from '../shared/types.ts';

export interface GuildSettings {
  channelId: string | null;
  minMagnitude: number | null;
  muted: Kind[];
}

const DEFAULTS: GuildSettings = { channelId: null, minMagnitude: null, muted: [] };

/** What has to survive a restart: each server's choices, and what it has already been told. */
export class Database {
  #db: DatabaseSync;

  constructor(dir: string) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'tornadoe.db'));
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS guilds (
        id TEXT PRIMARY KEY,
        settings TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS deliveries (
        guild_id TEXT NOT NULL,
        event_key TEXT NOT NULL,
        sent_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, event_key)
      ) STRICT, WITHOUT ROWID;
    `);
  }

  settings(guildId: string): GuildSettings {
    const row = this.#db.prepare('SELECT settings FROM guilds WHERE id = ?').get(guildId);
    return row ? { ...DEFAULTS, ...(JSON.parse(row.settings as string) as Partial<GuildSettings>) } : { ...DEFAULTS };
  }

  saveSettings(guildId: string, settings: GuildSettings): void {
    this.#db
      .prepare('INSERT INTO guilds VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET settings = excluded.settings')
      .run(guildId, JSON.stringify(settings));
  }

  forget(guildId: string): void {
    this.#db.prepare('DELETE FROM guilds WHERE id = ?').run(guildId);
    this.#db.prepare('DELETE FROM deliveries WHERE guild_id = ?').run(guildId);
  }

  wasDelivered(guildId: string, keys: string[]): boolean {
    const query = this.#db.prepare('SELECT 1 FROM deliveries WHERE guild_id = ? AND event_key = ?');
    return keys.some((key) => query.get(guildId, key) !== undefined);
  }

  recordDelivery(guildId: string, keys: string[], now = Date.now()): void {
    const insert = this.#db.prepare('INSERT OR IGNORE INTO deliveries VALUES (?, ?, ?)');
    for (const key of keys) insert.run(guildId, key, now);
  }

  prune(now = Date.now()): void {
    this.#db.prepare('DELETE FROM deliveries WHERE sent_at < ?').run(now - 7 * 86_400_000);
  }

  close(): void {
    this.#db.close();
  }
}

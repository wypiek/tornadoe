import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type WebSocket, WebSocketServer } from 'ws';

const BOT = { id: '900', username: 'tornadoe', discriminator: '0', avatar: null, bot: true };
const ALLOW = String(0x400 | 0x800 | 0x4000 | 0x8000); // View Channel, Send Messages, Embed Links, Attach Files
const FILES = String(0x8000);

export interface FakeGuild {
  id: string;
  systemChannel?: string;
  /** Ids in the order Discord lists them. `closed` ones deny the bot everything. */
  channels: { id: string; closed?: boolean; noFiles?: boolean }[];
}

/** Enough of Discord's gateway and REST API for a bot to log in, join servers and post. */
export class FakeDiscord {
  readonly posts: { channel: string; body: any; file?: Buffer }[] = [];
  readonly attempts = new Map<string, number>();
  readonly commands: any[] = [];
  /** Channels whose posts Discord refuses, whatever the permissions say. */
  readonly broken = new Set<string>();
  #guilds: FakeGuild[];
  #socket: WebSocket | null = null;
  #sequence = 0;
  #answers = new Map<string, (body: any) => void>();
  #http = createServer(async (request, response) => {
    const { body, file } = await read(request);
    const path = request.url!.replace(/^\/api\/v\d+/, '');
    const answer = (status: number, value: unknown) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));

    if (path === '/gateway/bot') {
      const limit = { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 };
      return answer(200, { url: this.url.replace('http', 'ws'), shards: 1, session_start_limit: limit });
    }
    if (path.endsWith('/commands')) {
      this.commands.push(...body);
      return answer(200, []);
    }
    const callback = /^\/interactions\/(\d+)\//.exec(path)?.[1];
    if (callback) {
      this.#answers.get(callback)?.(body);
      return response.writeHead(204).end();
    }
    const channel = /^\/channels\/(\d+)\/messages$/.exec(path)?.[1];
    if (!channel) return answer(404, { code: 0, message: `Nothing at ${path}` });
    this.attempts.set(channel, (this.attempts.get(channel) ?? 0) + 1);
    if (this.broken.has(channel)) return answer(403, { code: 50013, message: 'Missing Permissions' });
    const length = (body.embeds ?? []).flatMap((embed: any) => [
      embed.title, embed.description, embed.footer?.text, ...(embed.fields ?? []).flatMap((field: any) => [field.name, field.value]),
    ]).join('').length;
    if (length > 6000) return answer(400, { code: 50035, message: 'Embed size exceeds maximum size of 6000' });
    this.posts.push({ channel, body, ...(file && { file }) });
    const sent = { id: String(5000 + this.posts.length), channel_id: channel, author: BOT, timestamp: new Date().toISOString() };
    return answer(200, { ...sent, content: '', embeds: [], attachments: [], mentions: [], mention_roles: [], type: 0 });
  });

  constructor(guilds: FakeGuild[]) {
    this.#guilds = guilds;
    new WebSocketServer({ server: this.#http }).on('connection', (socket) => {
      this.#socket = socket;
      socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 45_000 } }));
      socket.on('message', (raw) => {
        const { op } = JSON.parse(String(raw));
        if (op === 1) socket.send(JSON.stringify({ op: 11 }));
        if (op !== 2) return;
        this.#dispatch('READY', {
          v: 10, user: BOT, session_id: 's', resume_gateway_url: this.url.replace('http', 'ws'), shard: [0, 1],
          application: { id: BOT.id, flags: 0 }, guilds: this.#guilds.map(({ id }) => ({ id, unavailable: true })),
        });
        for (const guild of this.#guilds) this.join(guild);
      });
    });
  }

  async listen(): Promise<this> {
    await new Promise<void>((done) => this.#http.listen(0, '127.0.0.1', done));
    return this;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.#http.address() as AddressInfo).port}`;
  }

  /** Adds the bot to a server, as an admin using the invite link would. */
  join(guild: FakeGuild): void {
    this.#dispatch('GUILD_CREATE', {
      id: guild.id, name: `Server ${guild.id}`, owner_id: '1', joined_at: '2020-01-01T00:00:00Z', member_count: 2,
      system_channel_id: guild.systemChannel ?? null, unavailable: false,
      roles: [{ id: guild.id, name: '@everyone', permissions: ALLOW, position: 0 }],
      members: [{ user: BOT, roles: [], joined_at: '2020-01-01T00:00:00Z' }],
      channels: guild.channels.map(({ id, closed, noFiles }, position) => ({
        id, type: 0, name: `channel-${id}`, position,
        permission_overwrites: closed || noFiles ? [{ id: guild.id, type: 0, allow: '0', deny: closed ? ALLOW : FILES }] : [],
      })),
      threads: [], presences: [], voice_states: [], emojis: [], stickers: [], features: [], stage_instances: [],
      guild_scheduled_events: [], soundboard_sounds: [],
    });
  }

  /** Uses a slash command, and resolves with what the bot answers. */
  command(guildId: string, name: string, options: unknown[] = []): Promise<any> {
    const id = String(7000 + this.#sequence);
    return new Promise((resolve) => {
      this.#answers.set(id, resolve);
      this.#dispatch('INTERACTION_CREATE', {
        id, type: 2, token: 't', version: 1, application_id: BOT.id, guild_id: guildId, channel_id: '1', locale: 'en-US',
        entitlements: [], authorizing_integration_owners: {}, context: 0, attachment_size_limit: 1, app_permissions: ALLOW,
        member: { user: { ...BOT, id: '77', bot: false }, roles: [], permissions: '32', joined_at: '2020-01-01T00:00:00Z' },
        data: { id: '1', type: 1, name, options, resolved: { channels: {} } },
      });
    });
  }

  close(): void {
    this.#socket?.terminate();
    this.#http.closeAllConnections();
    this.#http.close();
  }

  #dispatch(t: string, d: unknown): void {
    this.#sequence += 1;
    this.#socket!.send(JSON.stringify({ op: 0, t, s: this.#sequence, d }));
  }
}

async function read(request: IncomingMessage): Promise<{ body: any; file?: Buffer }> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks);
  const type = request.headers['content-type'] ?? '';
  if (!type.startsWith('multipart/')) return { body: raw.length > 0 ? JSON.parse(raw.toString()) : undefined };
  const form = await new Response(raw, { headers: { 'content-type': type } }).formData();
  const file = form.get('files[0]') as File;
  return { body: JSON.parse(form.get('payload_json') as string), file: Buffer.from(await file.arrayBuffer()) };
}

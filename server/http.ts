import { existsSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import type { HazardEvent, Status, StreamMessages } from '../shared/types.ts';
import { banner, eventScene, worldScene } from './banner.ts';
import { log } from './log.ts';
import { preview, withPreview } from './preview.ts';

const TILES = 'https://tiles.openfreemap.org';

const HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    `connect-src 'self' ${TILES}`,
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join('; '),
  'permissions-policy': 'geolocation=(self)',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
};

/** A reader this far behind is not coming back; EventSource reconnects and gets a fresh snapshot. */
const MAX_BACKLOG = 4 * 1024 * 1024;

export interface HttpOptions {
  webDir: string;
  /** The address people know the site by. Null: whatever address they used. */
  publicUrl: string | null;
  events: () => HazardEvent[];
  /** Whether the Weather Service feed is silent, so that no alerts means nothing. */
  blind: () => boolean;
  status: () => Status;
}

export function createHttp({ webDir, publicUrl, events, blind, status }: HttpOptions) {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  const clients = new Set<ServerResponse>();

  app.addHook('onSend', async (_request, reply) => void reply.headers(HEADERS));

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/status', async () => status());
  app.get('/api/events', async () => events());

  const find = (id: string) => events().find((event) => event.id === id) ?? null;
  const sendBanner = async (reply: FastifyReply, event: HazardEvent | null) =>
    reply
      .type('image/png')
      .header('cache-control', 'public, max-age=60')
      .send(await banner(event ? eventScene(event) : worldScene(events(), blind())));

  app.get('/banner.png', (_request, reply) => sendBanner(reply, null));
  // A link outlives its event. By then the picture shows the world as it is.
  app.get<{ Params: { file: string } }>('/banner/:file', (request, reply) => sendBanner(reply, find(request.params.file.replace(/\.png$/, ''))));

  const frame = <T extends keyof StreamMessages>(type: T, data: StreamMessages[T]) =>
    `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

  app.get('/api/stream', (request, reply) => {
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      ...HEADERS,
      'content-type': 'text/event-stream',
      // no-transform keeps proxies from buffering the stream to compress it.
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    response.write(`retry: 3000\n${frame('snapshot', { now: Date.now(), events: events(), status: status() })}`);
    clients.add(response);
    request.raw.on('close', () => clients.delete(response));
  });

  const write = (text: string) => {
    for (const client of clients) {
      if (client.writableLength > MAX_BACKLOG) client.destroy();
      else client.write(text);
    }
  };
  const heartbeat = setInterval(() => write(': still here\n\n'), 20_000);
  app.addHook('onClose', async () => clearInterval(heartbeat));

  if (existsSync(webDir)) {
    const html = readFileSync(join(webDir, 'index.html'), 'utf8');
    const page = (request: FastifyRequest, reply: FastifyReply, event: HazardEvent | null) => {
      const origin = publicUrl ?? `${request.protocol}://${request.host}`;
      const scene = event ? eventScene(event) : worldScene(events(), blind());
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(withPreview(html, preview(origin, event, scene)));
    };
    app.get('/', (request, reply) => page(request, reply, null));
    app.get<{ Params: { id: string } }>('/e/:id', (request, reply) => page(request, reply, find(request.params.id)));
    app.register(fastifyStatic, {
      root: webDir,
      index: false,
      cacheControl: false,
      setHeaders: (response, path) => {
        // Vite puts a content hash in everything under assets/.
        const forever = /[\\/]assets[\\/]/.test(path);
        response.header('cache-control', forever ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  } else {
    log.warn(`No website at ${webDir}. Run "npm run build" first, or use "npm run dev:web"`);
  }

  return {
    app,
    broadcast: <T extends keyof StreamMessages>(type: T, data: StreamMessages[T]) => write(frame(type, data)),
  };
}

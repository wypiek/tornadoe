import type { Status } from '../shared/types.ts';
import { banner, eventScene } from './banner.ts';
import { Bot } from './bot/index.ts';
import { config } from './config.ts';
import { Database } from './db.ts';
import { startDemo } from './demo.ts';
import { Feed } from './feed.ts';
import { createHttp } from './http.ts';
import { log } from './log.ts';
import { NWS_URL, parseNws } from './sources/nws.ts';
import { parseUsgs, USGS_URL } from './sources/usgs.ts';
import { Store } from './store.ts';

const TICK = 15_000;
const AGENT = 'Tornadoe/1.0';

const store = new Store();
const db = new Database(config.dataDir);
const feeds: Feed[] = [];
/** Also true until the first answer: links shared right after a restart must not say that all is well. */
const blind = () => feeds.some(({ status }) => status.id === 'nws' && (status.stale || status.lastOkAt === null));

const status = (): Status => ({
  demo: config.demo,
  feeds: config.demo
    ? [{ id: 'demo', name: 'Simulation', lastOkAt: Date.now(), stale: false }]
    : feeds.map((feed) => feed.status),
  bot: bot?.status ?? { state: 'off', servers: 0, inviteUrl: null },
});

let lastStatus = '';
function publishStatus(): void {
  const next = status();
  // lastOkAt moves on every poll; only tell browsers when something they would act on changes.
  const essence = JSON.stringify([next.feeds.map((feed) => [feed.stale, feed.lastOkAt !== null]), next.bot]);
  if (essence === lastStatus) return;
  lastStatus = essence;
  http.broadcast('status', next);
}

const bot = config.discordToken
  ? new Bot({
      token: config.discordToken,
      db,
      events: () => store.all(),
      blind,
      banner: (event) => banner(eventScene(event), true),
      publicUrl: config.publicUrl,
      minMagnitude: config.discordMinMagnitude,
      onStatus: publishStatus,
    })
  : null;

const http = createHttp({ webDir: config.webDir, publicUrl: config.publicUrl, blind, events: () => store.all(), status });

store.on('upsert', (events) => {
  http.broadcast('upsert', events);
  void bot?.deliver();
});
store.on('remove', (ids) => http.broadcast('remove', ids));

if (config.demo) {
  startDemo(store);
  log.info('DEMO is on: every event is simulated and no real feed is read');
} else {
  feeds.push(
    new Feed({
      id: 'nws',
      name: 'National Weather Service',
      url: NWS_URL,
      everyMs: 30_000,
      headers: { 'user-agent': config.nwsContact ? `${AGENT} (${config.nwsContact})` : AGENT },
      parse: parseNws,
      onEvents: (events) => store.replace('nws', events),
      onStatus: publishStatus,
    }),
    new Feed({
      id: 'usgs',
      name: 'U.S. Geological Survey',
      url: USGS_URL,
      everyMs: 60_000,
      headers: { 'user-agent': AGENT },
      parse: parseUsgs,
      onEvents: (events) => store.replace('usgs', events),
      onStatus: publishStatus,
    }),
  );
  for (const feed of feeds) feed.start();
}

await http.app.listen({ port: config.port, host: config.host });
log.info(`Listening on http://${config.host}:${config.port}`);

if (bot) void bot.start();
else log.info('DISCORD_TOKEN is not set, so the bot is off');

const tick = setInterval(() => {
  store.sweep();
  db.prune();
  publishStatus();
  void bot?.deliver();
}, TICK);

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  clearInterval(tick);
  for (const feed of feeds) feed.stop();
  await Promise.allSettled([http.app.close(), bot?.stop()]);
  db.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

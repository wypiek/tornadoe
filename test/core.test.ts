import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { distanceKm, distanceTo } from '../shared/geo.ts';
import type { HazardEvent } from '../shared/types.ts';
import { dueFor } from '../server/bot/dispatch.ts';
import { Database } from '../server/db.ts';
import { Feed } from '../server/feed.ts';
import { createHttp } from '../server/http.ts';
import { Store } from '../server/store.ts';
import { quake, warning } from './helpers.ts';

const MINUTE = 60_000;

test('the store reports what changed, and nothing else', () => {
  const store = new Store();
  const log: string[] = [];
  store.on('upsert', (events) => log.push(`+${events.map(({ id }) => id)}`));
  store.on('remove', (ids) => log.push(`-${ids}`));
  const [a, b, q] = [warning('a'), warning('b'), quake('q', 5)];
  store.replace('nws', [a, b]);
  store.replace('usgs', [q]);
  store.replace('nws', [a, b]);
  store.replace('nws', [{ ...a, place: 'Tulsa, Oklahoma' }]);
  assert.deepEqual(log, ['+a,b', '+q', '-b', '+a']);
  assert.equal(store.all().length, 2, 'one source does not touch the other');
});

test('a warning lapses on time even if its feed has gone silent', () => {
  const store = new Store();
  store.replace('nws', [warning('a', { expiresAt: Date.now() + MINUTE })]);
  store.sweep(Date.now() + 2 * MINUTE);
  assert.deepEqual(store.all(), []);
});

test('servers hear the most urgent first, and no old or renamed news', () => {
  const db = new Database(':memory:');
  const now = Date.now();
  const due = (events: HazardEvent[], joinedAt = 0) =>
    dueFor({ joinedAt, settings: db.settings('1'), wasDelivered: (keys) => db.wasDelivered('1', keys) }, events, 5, now).map(({ id }) => id);

  const emergency = warning('e', { level: 'emergency' });
  assert.deepEqual(due([quake('q', 5.5, now), warning('w'), emergency]), ['e', 'w', 'q']);
  assert.deepEqual(due([quake('old', 7, now - 61 * MINUTE)]), [], 'an hour-old quake');
  assert.deepEqual(due([quake('before', 7, now - 5 * MINUTE)], now - MINUTE), [], 'a quake from before the bot joined');
  assert.deepEqual(due([warning('over', { expiresAt: now - 1 })]), []);

  db.recordDelivery('1', ['us1']);
  assert.deepEqual(due([quake('ci2', 6, now, ['us1'])]), [], 'the same quake under a new id');
  db.recordDelivery('1', ['e']);
  assert.deepEqual(due([emergency]), ['e'], 'a warning that became an emergency is news again');
});

test('a feed goes stale when it stops answering, and recovers', async () => {
  let respond: () => Response = () => Response.json({ ok: 1 }, { headers: { etag: '"1"' } });
  const asked: Record<string, string>[] = [];
  const got: HazardEvent[][] = [];
  const feed = new Feed({
    id: 'nws', name: 'Test', url: 'https://example.com/', everyMs: 1000, onStatus: () => {},
    parse: () => [], onEvents: (events) => got.push(events),
    fetch: (async (_url: string, init: RequestInit) => {
      asked.push(init.headers as Record<string, string>);
      return respond();
    }) as unknown as typeof fetch,
  });
  respond = () => new Response('down', { status: 503 });
  await feed.poll();
  assert.equal(feed.status.stale, true, 'never answered');
  assert.equal(got.length, 0, 'a failure is not an empty list of alerts');
  respond = () => Response.json({}, { headers: { etag: '"1"' } });
  await feed.poll();
  assert.equal(feed.status.stale, false);
  respond = () => new Response(null, { status: 304 });
  await feed.poll();
  assert.equal(asked.at(-1)!['if-none-match'], '"1"');
  assert.equal(got.length, 1);
  assert.equal(feed.status.stale, false, 'not modified is a good answer');
});

test('browsers get a snapshot, then live changes', async () => {
  const events = [warning('a')];
  const status = { demo: false, feeds: [], bot: { state: 'off', servers: 0, inviteUrl: null } } as const;
  const { app, broadcast } = createHttp({ webDir: '/nowhere', publicUrl: null, blind: () => false, events: () => events, status: () => ({ ...status, feeds: [] }) });
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true });
    const response = await fetch(`${url}/api/stream`);
    assert.match(response.headers.get('content-type')!, /event-stream/);
    assert.match(response.headers.get('content-security-policy')!, /default-src 'self'/);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    assert.match((await reader.read()).value!, /event: snapshot\ndata: .*"id":"a"/);
    broadcast('remove', ['a']);
    assert.equal((await reader.read()).value, 'event: remove\ndata: ["a"]\n\n');
    await reader.cancel();
  } finally {
    await app.close();
  }
});

test('distance is zero inside an area, and works across the date line', () => {
  const square = warning('a', { area: { type: 'Polygon', coordinates: [[[-98, 35], [-97, 35], [-97, 36], [-98, 36], [-98, 35]]] } });
  assert.equal(distanceTo(square, [-97.5, 35.5]), 0);
  assert.ok(Math.abs(distanceTo(square, [-97.5, 34])! - 111) < 2);
  assert.ok(Math.abs(distanceKm([179.5, 0], [-179.5, 0]) - 111) < 2);
  assert.equal(distanceTo(warning('b'), [0, 0]), null);
});

test('the server only uses packages that the Docker image keeps', () => {
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
  const files = ['server', 'shared'].flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts')).map((file) => `${dir}/${file}`));
  for (const file of files) {
    const code = readFileSync(file, 'utf8').replace(/import type [^;]+;/g, '');
    for (const [, name] of code.matchAll(/(?:from |import |require\(|resolve\(|\)\()'((?:@[\w-]+\/)?[a-z][\w.-]*)(?:\/[^']*)?'/g)) {
      assert.ok(name! in dependencies, `${file} uses ${name}`);
    }
  }
});

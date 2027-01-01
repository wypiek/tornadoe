import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { HazardEvent, Status } from '../shared/types.ts';
import { banner, eventScene, HEIGHT, versionOf, WIDTH, worldScene } from '../server/banner.ts';
import { createHttp } from '../server/http.ts';
import { quake, warning } from './helpers.ts';

const webDir = mkdtempSync(join(tmpdir(), 'tornadoe-'));
writeFileSync(join(webDir, 'index.html'), '<head>\n    <!-- preview: x -->\n    <meta name="description" content="old" />\n    <!-- /preview -->\n</head><div id="root"></div>');

const AREA: HazardEvent['area'] = { type: 'Polygon', coordinates: [[[-97.6, 35.1], [-97.2, 35.1], [-97.2, 35.4], [-97.6, 35.4], [-97.6, 35.1]]] };
const storm = warning('nws-2.49.0.1', { area: AREA, point: [-97.5, 35.2], startedAt: 0, expiresAt: Date.UTC(2099, 0, 1, 18, 45) });
const shock = quake('us1', 6.1, Date.UTC(2099, 0, 1, 3, 12));

let events: HazardEvent[] = [];
let blind = false;
const { app } = createHttp({
  webDir, publicUrl: 'https://tornadoe.example', events: () => events, blind: () => blind,
  status: (): Status => ({ demo: false, feeds: [], bot: { state: 'off', servers: 0, inviteUrl: null } }),
});
after(() => app.close());

/** The page's tags, as the service that reads them would see them. */
async function tags(url: string): Promise<Record<string, string>> {
  const { body, statusCode } = await app.inject(url);
  assert.equal(statusCode, 200);
  assert.ok(body.includes('<div id="root">'), 'people get the site');
  return Object.fromEntries([...body.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)].map(([, key, value]) => [key, value]));
}

test('a link to an event says what happened, with a picture of it', async () => {
  events = [storm, shock];
  const page = await tags('/e/nws-2.49.0.1');
  assert.equal(page['og:title'], 'Tornado warning: Cleveland, Oklahoma');
  assert.match(page['og:description']!, /^Until January 1, 18:45 UTC\. Rotation seen on radar\. TAKE COVER NOW!/);
  assert.equal(page['og:url'], 'https://tornadoe.example/e/nws-2.49.0.1');
  assert.equal(page['twitter:card'], 'summary_large_image');
  assert.equal(page['twitter:data1'], 'January 1, 18:45 UTC');
  assert.equal(page['theme-color'], '#ff6a55');
  assert.match(page['og:image']!, /^https:\/\/tornadoe\.example\/banner\/nws-2\.49\.0\.1\.png\?v=.{10}$/);

  const image = await app.inject(new URL(page['og:image']!).pathname);
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal(image.rawPayload.readUInt32BE(16), WIDTH);
  assert.equal(image.rawPayload.readUInt32BE(20), HEIGHT);
  assert.ok(image.rawPayload.length < 300_000, 'WhatsApp leaves out larger pictures');
});

test('a link to the site says what is going on now', async () => {
  events = [storm, shock];
  const busy = await tags('/');
  assert.equal(busy['og:title'], '1 tornado warning right now');
  events = [shock];
  const calm = await tags('/');
  assert.equal(calm['og:title'], 'No tornado alerts right now');
  assert.match(calm['og:description']!, /1 earthquake in the last 24 hours\. The biggest was 6\.1/);
  assert.notEqual(calm['og:image'], busy['og:image'], 'a new address, so that services fetch the new picture');
  // A dead feed must not read as an all-clear.
  blind = true;
  assert.equal((await tags('/'))['og:title'], 'Can&#39;t see alerts right now');
  blind = false;
});

test('a link to an event that is over still works', async () => {
  events = [shock];
  const page = await tags('/e/long-gone');
  assert.equal(page['og:url'], 'https://tornadoe.example/');
  assert.equal((await app.inject('/banner/long-gone.png')).statusCode, 200);
});

test('simulated events never pass for real ones', async () => {
  events = [{ ...storm, source: 'demo' }];
  assert.match((await tags('/e/nws-2.49.0.1'))['og:title']!, /^\[Simulated\] /);
  assert.match((await tags('/'))['og:title']!, /^\[Simulated\] /);
  assert.equal(eventScene(events[0]!).simulated && worldScene(events, false).simulated, true);
});

test('nothing in an event can break out of a tag', async () => {
  events = [{ ...storm, place: '"><script>alert(1)</script> $& $1' }];
  const { body } = await app.inject('/e/nws-2.49.0.1');
  assert.ok(!body.includes('<script>'));
  assert.ok(body.includes('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $1'));
});

test('a banner keeps its address while nothing changes, and gets a new one when something does', () => {
  assert.equal(versionOf(eventScene(storm)), versionOf(eventScene(structuredClone(storm))));
  assert.notEqual(versionOf(eventScene(storm)), versionOf(eventScene({ ...storm, level: 'emergency', title: 'Tornado emergency' })));
});

test('an area across the date line is framed, not the whole way round', () => {
  const across: HazardEvent['area'] = { type: 'Polygon', coordinates: [[[179, 51], [179, 52], [-179, 52], [-179, 51], [179, 51]]] };
  const scene = eventScene(warning('t', { area: across, point: [180, 51.5] }));
  assert.ok(Math.abs(Math.abs(scene.centre[0]) - 180) < 0.01);
  assert.ok(scene.reachKm! < 400);
});

test('a rush of banners does not hold up an alert', async () => {
  const done: string[] = [];
  const rush = Array.from({ length: 10 }, (_, i) => eventScene(quake(`rush-${i}`, 5 + i / 10, 0)));
  const all = rush.map((scene) => banner(scene).then(() => done.push('rush')));
  // The first was not in line, and the second was.
  for (const scene of [eventScene(storm), rush[9]!]) await banner(scene, true).then(() => done.push('alert'));
  assert.ok(done.filter((what) => what === 'rush').length <= 4, `${done}`);
  await Promise.all(all);
});

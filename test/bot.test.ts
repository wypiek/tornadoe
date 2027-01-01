import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { HazardEvent } from '../shared/types.ts';
import { Bot } from '../server/bot/index.ts';
import { Database } from '../server/db.ts';
import { FakeDiscord, type FakeGuild } from './fake-discord.ts';
import { quake, warning } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}

async function online(guilds: FakeGuild[], events: HazardEvent[], options: { db?: Database; blind?: boolean; banner?: () => Promise<Buffer> } = {}) {
  const discord = await new FakeDiscord(guilds).listen();
  cleanup.push(() => discord.close());
  const db = options.db ?? new Database(':memory:');
  const bot = new Bot({
    token: 'fake', db, events: () => events, blind: () => options.blind ?? false,
    banner: options.banner ?? (async () => Buffer.from('a picture')), publicUrl: 'https://tornadoe.example',
    minMagnitude: 5, onStatus: () => {}, rest: { api: `${discord.url}/api`, retries: 0 },
  });
  cleanup.push(() => bot.stop());
  await bot.start();
  await until(() => bot.status.state === 'online' && bot.status.servers === guilds.length, 'the bot to come online');
  return { discord, bot, db };
}

const channels = (discord: FakeDiscord) => discord.posts.map(({ channel }) => channel).sort();
/** What a channel was told: the first line of each message, and the titles of its cards. */
const told = (discord: FakeDiscord, channel: string) =>
  discord.posts
    .filter((post) => post.channel === channel)
    .flatMap(({ body }) => [body.content, ...(body.embeds ?? []).flatMap((embed: any) => embed.title ?? [])]);

const GUILDS: FakeGuild[] = [
  { id: '100', systemChannel: '101', channels: [{ id: '102' }, { id: '101' }] },
  { id: '200', channels: [{ id: '201', closed: true }, { id: '202' }, { id: '203' }] },
  { id: '300', systemChannel: '301', channels: [{ id: '301', closed: true }, { id: '302' }] },
];

test('a warning reaches every server the bot is in, once', async () => {
  const events = [warning('a')];
  const { discord, bot } = await online(GUILDS, events);
  await until(() => discord.posts.length === 3, 'three messages');
  // The system channel, or the topmost channel that is open to the bot.
  assert.deepEqual(channels(discord), ['101', '202', '302']);
  assert.deepEqual(told(discord, '202'), ['**Tornado warning** for Cleveland, Oklahoma']);

  await bot.deliver();
  await Promise.all([bot.deliver(), bot.deliver()]);
  assert.equal(discord.posts.length, 3, 'nothing is sent twice');

  events.push(quake('b', 6.1), quake('small', 4.9));
  await bot.deliver();
  assert.equal(discord.posts.length, 6);
  assert.deepEqual(told(discord, '101'), ['**Tornado warning** for Cleveland, Oklahoma', '**Magnitude 6.1 earthquake** Somewhere']);
});

test('an alert carries its picture, its facts and where to read more', async () => {
  const motion = { heading: 45, speedKmh: 56 };
  const event = warning('a b', { alert: { ...warning('x').alert!, detection: 'observed', motion } });
  const { discord } = await online(GUILDS.slice(0, 1), [event]);
  await until(() => discord.posts.length === 1, 'the message');
  const { body, file } = discord.posts[0]!;
  const [embed] = body.embeds;
  assert.equal(file!.toString(), 'a picture');
  assert.equal(embed.image.url, 'attachment://banner.png');
  assert.match(body.attachments[0].description, /Tornado warning: Cleveland, Oklahoma/);
  assert.deepEqual(embed.fields.slice(1).map(({ name, value }: any) => `${name}: ${value}`), ['Heading: Northeast at 56 km/h (35 mph)', 'Seen: **On the ground**']);
  assert.match(embed.fields[0].value, /^<t:\d+:t>, <t:\d+:R>$/);
  assert.match(embed.description, /^> TAKE COVER NOW!/);
  assert.deepEqual(body.components[0].components.map(({ label, url }: any) => [label, url]), [
    ['Open the map', 'https://tornadoe.example/e/a%20b'],
    ['Official source', 'https://example.com/'],
  ]);
});

test('an alert arrives even when it cannot have a picture', async () => {
  const guilds = [{ id: '100', channels: [{ id: '101', noFiles: true }] }];
  const noFiles = await online(guilds, [warning('a')]);
  await until(() => noFiles.discord.posts.length === 1, 'the message');
  const broken = await online(GUILDS.slice(0, 1), [warning('a')], { banner: () => Promise.reject(new Error('out of paint')) });
  await until(() => broken.discord.posts.length === 1, 'the message');
  for (const { posts } of [noFiles.discord, broken.discord]) {
    assert.equal(posts[0]!.file, undefined);
    assert.equal(posts[0]!.body.embeds[0].image, undefined);
    assert.equal(posts[0]!.body.content, '**Tornado warning** for Cleveland, Oklahoma');
  }
});

test('a whole outbreak fits within what Discord accepts', async () => {
  const long = 'TAKE COVER NOW! *Move* to a basement or an interior room on the lowest floor of a sturdy building. '.repeat(9);
  const storms = Array.from({ length: 23 }, (_, i) =>
    warning(`storm-${i}`, {
      place: 'A very long list of places with very long names '.repeat(6),
      url: `https://www.weather.gov/${'x'.repeat(60)}/`,
      alert: { detection: 'observed', motion: { heading: 45, speedKmh: 100 }, instruction: long, description: null, sender: 'National Weather Service '.repeat(5) },
    }));
  const { discord, bot } = await online(GUILDS.slice(0, 1), storms);
  await bot.deliver();
  assert.deepEqual(discord.posts.map(({ body }) => body.embeds.length), [10, 10, 3]);
  assert.equal(discord.posts.filter(({ file }) => file).length, 3);
});

test('more servers than one batch all get the warning', async () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ id: String(1000 + i), channels: [{ id: String(2000 + i) }] }));
  const { discord, bot } = await online(many, [warning('a')]);
  await bot.deliver();
  assert.equal(new Set(channels(discord)).size, 60);
  assert.equal(discord.posts.length, 60);
});

test('a server that refuses the message does not hold up the others, and is not hammered', async () => {
  const events: HazardEvent[] = [];
  const { discord, bot } = await online(GUILDS, events);
  discord.broken.add('101');
  events.push(warning('a'));
  for (let i = 0; i < 4; i++) await bot.deliver();
  assert.deepEqual(channels(discord), ['202', '302']);
  assert.equal(discord.attempts.get('101'), 1);
});

test('a restart does not repeat what servers were already told', async () => {
  const db = new Database(':memory:');
  const first = await online(GUILDS, [warning('a')], { db });
  await until(() => first.discord.posts.length === 3, 'three messages');
  await first.bot.stop();
  const second = await online(GUILDS, [warning('a'), warning('b', { place: 'McClain, Oklahoma' })], { db });
  await second.bot.deliver();
  assert.deepEqual(told(second.discord, '202'), ['**Tornado warning** for McClain, Oklahoma']);
});

test('a server the bot joins later is greeted and told what is going on', async () => {
  const { discord } = await online(GUILDS.slice(0, 1), [warning('a')]);
  await until(() => discord.posts.length === 1, 'the first server');
  discord.join(GUILDS[1]!);
  await until(() => discord.posts.length === 3, 'a greeting and the warning');
  const [greeting, alert] = discord.posts.slice(1);
  assert.equal(greeting!.channel, '202');
  assert.match(greeting!.body.content, /\/alerts set/);
  assert.equal(alert!.body.embeds.length, 1);
});

test('servers choose their channel, and what they hear about', async () => {
  const events: HazardEvent[] = [];
  const { discord, bot, db } = await online(GUILDS, events);
  db.saveSettings('200', { channelId: '203', minMagnitude: 6.5, muted: ['tornado'] });
  db.saveSettings('300', { channelId: '301', minMagnitude: null, muted: [] });
  events.push(warning('a'), quake('b', 6.1), quake('c', 7));
  await bot.deliver();
  assert.deepEqual(told(discord, '203'), ['**Magnitude 7.0 earthquake** Somewhere']);
  assert.deepEqual(told(discord, '101'), [
    '**Tornado warning** for Cleveland, Oklahoma, and 2 more alerts',
    'Tornado warning: Cleveland, Oklahoma', 'Magnitude 7.0 earthquake: Somewhere', 'Magnitude 6.1 earthquake: Somewhere',
  ]);
  // The admins' channel is closed to the bot. It must not pick another one behind their back.
  assert.equal(discord.posts.some(({ channel }) => channel.startsWith('30')), false);
});

test('slash commands are registered and answered', async () => {
  const { discord } = await online(GUILDS, [], { blind: true });
  await until(() => discord.commands.length === 2, 'the commands');
  assert.deepEqual(discord.commands.map(({ name }) => name), ['alerts', 'active']);

  const show = await discord.command('200', 'alerts', [{ type: 1, name: 'show' }]);
  assert.match(show.data.content, /Alerts go to <#202>/);
  const set = await discord.command('200', 'alerts', [
    { type: 1, name: 'set', options: [{ type: 10, name: 'min_magnitude', value: 6 }, { type: 5, name: 'tsunami', value: false }] },
  ]);
  assert.match(set.data.content, /Earthquakes: magnitude 6 and up\nTsunamis: off/);
  // No alerts from a dead feed must not read as an all-clear.
  const active = await discord.command('100', 'active');
  assert.match(active.data.content, /isn't reaching me/);
});

test('nothing in an alert can ping anyone', async () => {
  const { discord } = await online(GUILDS.slice(0, 1), [warning('a', { place: '@everyone **now** [click](https://evil.example)' })]);
  await until(() => discord.posts.length === 1, 'the message');
  assert.deepEqual(discord.posts[0]!.body.allowed_mentions, { parse: [] });
  assert.ok(discord.posts[0]!.body.content.includes('\\*\\*now\\*\\*'), 'and nothing in it is formatting');
});

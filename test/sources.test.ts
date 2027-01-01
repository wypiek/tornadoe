import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeAreas, parseNws } from '../server/sources/nws.ts';
import { parseUsgs } from '../server/sources/usgs.ts';
import { fixture } from './helpers.ts';

// Real answers from api.weather.gov and earthquake.usgs.gov, saved on New Year's Day 2027.
const at = (iso: string) => Date.parse(iso);

test('a real tornado warning is read in full', () => {
  const [event, ...rest] = parseNws({ features: fixture('nws').features.slice(2, 3) }, at('2026-12-31T23:50:00Z'));
  assert.equal(rest.length, 0);
  assert.equal(event!.title, 'Tornado warning');
  assert.equal(event!.place, 'Shasta and Tehama, California');
  assert.equal(event!.startedAt, at('2026-12-31T23:46:00Z'));
  assert.equal(event!.expiresAt, at('2027-01-01T00:15:00Z'));
  assert.deepEqual(event!.point, [-122.34, 40.27]);
  assert.equal(event!.area!.type, 'Polygon');
  // Reported as coming from 222 degrees at 15 knots.
  assert.deepEqual(event!.alert!.motion, { heading: 42, speedKmh: 28 });
  assert.equal(event!.alert!.detection, 'radar');
  assert.equal(event!.alert!.sender, 'National Weather Service Sacramento CA');
});

test('an update is the same event, even across New Year', () => {
  const [, update, original] = fixture('nws').features;
  const before = parseNws({ features: [original] }, at('2026-12-31T23:50:00Z'));
  const after = parseNws({ features: [update] }, at('2027-01-01T00:05:00Z'));
  assert.equal(before[0]!.id, after[0]!.id);
  // While both are listed, the newest statement wins and there is still one event.
  const both = parseNws({ features: [original, update] }, at('2027-01-01T00:05:00Z'));
  assert.equal(both.length, 1);
  assert.deepEqual(both[0]!.point, [-122.33, 40.28]);
});

test('warnings that are over, cancelled, or only tests are left out', () => {
  const { features } = fixture('nws');
  assert.deepEqual(parseNws({ features }, at('2027-01-01T00:20:00Z')), []);
  const live = at('2026-12-26T20:02:00Z');
  assert.deepEqual(parseNws({ features: [features[3]] }, live), [], 'a cancellation');
  const drill = structuredClone(features[4]);
  assert.equal(parseNws({ features: [drill] }, live).length, 1);
  drill.properties.status = 'Test';
  assert.deepEqual(parseNws({ features: [drill] }, live), []);
});

test('a catastrophic threat makes it a tornado emergency', () => {
  const feature = structuredClone(fixture('nws').features[4]);
  feature.properties.parameters.tornadoDamageThreat = ['CATASTROPHIC'];
  const [event] = parseNws({ features: [feature] }, at('2026-12-26T20:02:00Z'));
  assert.equal(event!.level, 'emergency');
  assert.equal(event!.title, 'Tornado emergency');
});

test('offices repeating one tornado watch add up to one event, drawn from its counties', () => {
  const part = (office: string, areaDesc: string, same: string[]) => {
    const feature = structuredClone(fixture('nws').features[4]);
    Object.assign(feature, { geometry: null });
    Object.assign(feature.properties, { event: 'Tornado Watch', areaDesc, geocode: { SAME: same } });
    feature.properties.parameters = { VTEC: [`/O.NEW.${office}.TO.A.0123.261226T1948Z-261226T2030Z/`] };
    return feature;
  };
  const features = [part('KOUN', 'Cleveland, OK', ['040027']), part('KTSA', 'Tulsa, OK', ['040143'])];
  const events = parseNws({ features }, at('2026-12-26T20:02:00Z'));
  assert.equal(events.length, 1);
  assert.equal(events[0]!.level, 'watch');
  assert.equal(events[0]!.place, 'Cleveland and Tulsa, Oklahoma');
  assert.equal(events[0]!.area!.type, 'MultiPolygon');
});

test('places read like a person wrote them', () => {
  assert.equal(describeAreas(['Cook, IL; Lake, IN']), 'Cook and Lake, Illinois and Indiana');
  assert.equal(describeAreas(['A, OK; B, OK; C, OK; D, OK']), 'A, B and 2 more, Oklahoma');
  assert.equal(describeAreas(['A, OK; B, OK; C, OK; D, OK; E, OK; F, OK; G, OK']), '7 areas in Oklahoma');
});

test('real quakes are read, and blasts and ice quakes are not', () => {
  const events = parseUsgs(fixture('usgs'));
  assert.deepEqual(events.map(({ title, place }) => `${title}, ${place}`), [
    'Magnitude 6.0 earthquake, 144 km S of Boyolangu, Indonesia',
    'Magnitude 2.4 earthquake, 137 km W of Adak, Alaska',
  ]);
  assert.deepEqual(events[0]!.point, [111.8264, -9.4194]);
  assert.equal(events[0]!.quake!.depthKm, 67);
  assert.deepEqual(events[1]!.aliases, ['av94572948']);
});

test('an answer that is not a feed is an error, not an empty list', () => {
  for (const parse of [parseNws, parseUsgs]) assert.throws(() => parse({ title: 'Service unavailable' }));
});

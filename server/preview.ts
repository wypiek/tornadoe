import { truncate } from '../shared/hazards.ts';
import { MOODS } from '../shared/look.ts';
import { alertsIn, biggestOf, plural, quakesIn, sighting, summarize } from '../shared/summary.ts';
import type { HazardEvent } from '../shared/types.ts';
import { HEIGHT, inUtc, type Scene, versionOf, WIDTH } from './banner.ts';

export interface Preview {
  title: string;
  text: string;
  url: string;
  image: string;
  alt: string;
  color: string;
  /** Two short facts. Slack prints them under the text, and the others leave them out. */
  facts: [label: string, value: string][];
}

/** What another service says about a link to the site: an event, or the world as it is now. */
export function preview(origin: string, event: HazardEvent | null, scene: Scene): Preview {
  const path = event ? `/${encodeURIComponent(event.id)}` : '';
  const simulated = scene.simulated ? '[Simulated] ' : '';
  return {
    url: event ? `${origin}/e${path}` : `${origin}/`,
    // Services keep a picture for as long as its address stays the same.
    image: `${origin}/banner${path}.png?v=${versionOf(scene)}`,
    color: MOODS.day[scene.mood].bg,
    ...(event ? aboutEvent(event, simulated) : aboutWorld(scene, simulated)),
  };
}

function aboutEvent(event: HazardEvent, simulated: string): Pick<Preview, 'title' | 'text' | 'alt' | 'facts'> {
  const title = `${simulated}${event.title}: ${event.place}`;
  const alt = `${event.title}: ${event.place}, on a map`;
  if (event.quake) {
    const { depthKm, felt, tsunamiPossible } = event.quake;
    const depth = depthKm === null ? null : `${depthKm} km (${Math.round(depthKm * 0.621371)} mi)`;
    const text = [
      `${inUtc(event.startedAt)}${depth ? `, ${depth} deep` : ''}.`,
      tsunamiPossible && 'A tsunami is possible. If you are on the coast, check tsunami.gov.',
      felt && `${plural(felt, 'person has', 'people have')} reported feeling it.`,
    ];
    return { title, alt, text: text.filter(Boolean).join(' '), facts: [['Struck', inUtc(event.startedAt)], ...(depth ? [['Depth', depth] as [string, string]] : [])] };
  }
  const ends = event.expiresAt && inUtc(event.expiresAt);
  const text = [ends && `Until ${ends}.`, ...sighting(event), event.alert!.instruction?.replace(/\s+/g, ' ')].filter(Boolean).join(' ');
  return { title, alt, text: truncate(text, 240), facts: [...(ends ? [['Ends', ends] as [string, string]] : []), ['From', event.alert!.sender]] };
}

function aboutWorld(scene: Scene, simulated: string): Pick<Preview, 'title' | 'text' | 'alt' | 'facts'> {
  const quakes = quakesIn(scene.events);
  const biggest = biggestOf(quakes);
  const shaking = biggest ? `${plural(quakes.length, 'earthquake')} in the last 24 hours. The biggest was ${biggest.quake!.magnitude.toFixed(1)}, ${biggest.place}.` : '';
  const sub = scene.unsure ? scene.note! : summarize(alertsIn(scene.events)).sub;
  return {
    title: `${simulated}${scene.headline} right now`,
    text: `${sub} ${shaking}`.trim(),
    alt: `${scene.headline}, next to a globe with today's alerts and earthquakes`,
    facts: [],
  };
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Open Graph for nearly everyone, plus the few tags that X and Slack want in their own words. */
export function withPreview(html: string, { title, text, url, image, alt, color, facts }: Preview): string {
  const tags: [attribute: 'name' | 'property', key: string, value: string][] = [
    ['name', 'description', text],
    ['name', 'theme-color', color],
    ['property', 'og:site_name', 'Tornadoe'],
    ['property', 'og:type', 'website'],
    ['property', 'og:title', title],
    ['property', 'og:description', text],
    ['property', 'og:url', url],
    ['property', 'og:image', image],
    ['property', 'og:image:type', 'image/png'],
    ['property', 'og:image:width', String(WIDTH)],
    ['property', 'og:image:height', String(HEIGHT)],
    ['property', 'og:image:alt', alt],
    ['name', 'twitter:card', 'summary_large_image'],
    ...facts.flatMap(([label, value], i): typeof tags => [
      ['name', `twitter:label${i + 1}`, label],
      ['name', `twitter:data${i + 1}`, value],
    ]),
  ];
  const block = tags.map(([attribute, key, value]) => `    <meta ${attribute}="${key}" content="${escape(value)}" />`).join('\n');
  const link = `    <link rel="canonical" href="${escape(url)}" />`;
  // A function, because "$&" in a place name would otherwise mean something to `replace`.
  return html.replace(/ *<!-- preview[\s\S]*?\/preview -->/, () => `${block}\n${link}`);
}

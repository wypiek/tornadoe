import { compass, urgency } from './hazards.ts';
import type { Mood } from './look.ts';
import type { HazardEvent } from './types.ts';

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export const count = (value: number) => whole.format(value);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export const isUrgent = ({ level }: HazardEvent) => level === 'warning' || level === 'emergency';

export const alertsIn = (events: HazardEvent[]) =>
  events.filter((event) => event.alert).sort((a, b) => urgency(b) - urgency(a));

export const quakesIn = (events: HazardEvent[]) =>
  events.filter((event) => event.quake).sort((a, b) => b.startedAt - a.startedAt);

export const biggestOf = (quakes: HazardEvent[]) =>
  quakes.reduce<HazardEvent | null>((a, b) => (a && a.quake!.magnitude >= b.quake!.magnitude ? a : b), null);

export const COVERAGE = 'These alerts cover the United States and its territories.';

/** What the official alerts add up to, in the words the site, its banner and its link previews share. */
export function summarize(alerts: HazardEvent[]): { mood: Mood; headline: string; sub: string } {
  const number = (kind: HazardEvent['kind'], ...levels: HazardEvent['level'][]) =>
    alerts.filter((event) => event.kind === kind && levels.includes(event.level)).length;
  const warnings = number('tornado', 'warning', 'emergency');
  const watches = number('tornado', 'watch');
  const waves = number('tsunami', 'warning', 'advisory', 'watch');
  const watching = plural(watches, 'tornado watch', 'tornado watches');

  const mood = alerts.some(isUrgent) ? 'warning' : alerts.length > 0 ? 'watch' : 'calm';
  if (warnings > 0) {
    const also = [waves > 0 && plural(waves, 'tsunami alert'), watches > 0 && watching].filter(Boolean).join(' and ');
    return { mood, headline: plural(warnings, 'tornado warning'), sub: also ? `And ${also}. ${COVERAGE}` : COVERAGE };
  }
  if (waves > 0) return { mood, headline: plural(waves, 'tsunami alert'), sub: watches > 0 ? `And ${watching}. ${COVERAGE}` : COVERAGE };
  if (watches > 0) return { mood, headline: watching, sub: 'Conditions are right for tornadoes. No warnings yet.' };
  return { mood, headline: 'No tornado alerts', sub: `No tsunami alerts either. ${COVERAGE}` };
}

/** What is known about a storm, in short sentences. */
export function sighting({ kind, level, alert }: HazardEvent): string[] {
  const { detection, motion } = alert!;
  const warned = kind === 'tornado' && (level === 'warning' || level === 'emergency');
  return [
    ...(warned && detection === 'observed' ? ['Tornado confirmed.'] : []),
    ...(warned && detection === 'radar' ? ['Rotation seen on radar.'] : []),
    ...(motion ? [`Heading ${compass(motion.heading)}.`] : []),
  ];
}

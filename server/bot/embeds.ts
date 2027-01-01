import { EmbedBuilder, TimestampStyles, time } from 'discord.js';
import { compass, truncate } from '../../shared/hazards.ts';
import type { HazardEvent, Kind } from '../../shared/types.ts';

/** One message can carry this many alerts. Discord also caps the message at 6000 characters. */
export const EMBEDS_PER_MESSAGE = 10;

const COLORS: Record<Kind, number> = { tornado: 0xf0506a, earthquake: 0xc9940f, tsunami: 0x3f93e6 };

const relative = (at: number) => time(Math.round(at / 1000), TimestampStyles.RelativeTime);
const miles = (km: number) => Math.round(km * 0.621371);

export function alertEmbed(event: HazardEvent, publicUrl: string | null): EmbedBuilder {
  const facts: string[] = [];

  if (event.quake) {
    const { depthKm, tsunamiPossible } = event.quake;
    const depth = depthKm === null ? '' : `, ${depthKm} km (${miles(depthKm)} mi) deep`;
    facts.push(`Struck ${relative(event.startedAt)}${depth}.`);
    if (tsunamiPossible) facts.push('A tsunami is possible. If you are on the coast, check tsunami.gov.');
  }

  if (event.alert) {
    const { detection, motion } = event.alert;
    const isWarning = event.kind === 'tornado' && event.level !== 'watch';
    if (isWarning && detection === 'observed') facts.push('**Tornado confirmed.**');
    if (isWarning && detection === 'radar') facts.push('Rotation seen on radar.');
    if (motion) {
      const { heading, speedKmh } = motion;
      facts.push(`Moving ${compass(heading)} at ${speedKmh} km/h (${miles(speedKmh)} mph).`);
    }
    if (event.expiresAt) facts.push(`Expires ${relative(event.expiresAt)}.`);
  }

  const instruction = event.alert?.instruction;
  const page = publicUrl ? `${publicUrl}/#${encodeURIComponent(event.id)}` : event.url;
  const simulated = event.source === 'demo' ? '[Simulated] ' : '';
  return new EmbedBuilder()
    .setColor(COLORS[event.kind])
    .setTitle(truncate(`${simulated}${event.title}: ${event.place}`, 140))
    .setURL(page)
    .setDescription(
      [facts.join(' '), instruction && truncate(instruction, 220), `[Official source](${event.url})`]
        .filter(Boolean)
        .join('\n\n'),
    )
    .setFooter({ text: truncate(event.alert?.sender ?? 'U.S. Geological Survey', 60) })
    .setTimestamp(event.startedAt);
}

import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, type MessageCreateOptions,
  time, TimestampStyles,
} from 'discord.js';
import { capital, compass, truncate } from '../../shared/hazards.ts';
import { MOODS } from '../../shared/look.ts';
import { isUrgent, plural } from '../../shared/summary.ts';
import type { HazardEvent } from '../../shared/types.ts';
import { log } from '../log.ts';

/** One message can carry this many alerts. Discord also turns down messages with over 6000 characters in them. */
export const EMBEDS_PER_MESSAGE = 10;

const relative = (at: number) => time(Math.round(at / 1000), TimestampStyles.RelativeTime);
const clock = (at: number) => time(Math.round(at / 1000), TimestampStyles.ShortTime);
const both = (km: number, unit = ['km', 'mi']) => `${km} ${unit[0]} (${Math.round(km * 0.621371)} ${unit[1]})`;

/** The stripe has the colour the site and the banner take on for the same news. */
const colorOf = (event: HazardEvent) =>
  Number.parseInt(MOODS.day[event.quake ? 'quakes' : isUrgent(event) ? 'warning' : 'watch'].bg.slice(1), 16);

const simulated = (event: HazardEvent) => (event.source === 'demo' ? '[Simulated] ' : '');
const pageOf = (event: HazardEvent, publicUrl: string | null) => publicUrl && `${publicUrl}/e/${encodeURIComponent(event.id)}`;

function factsOf(event: HazardEvent): { name: string; value: string }[] {
  if (event.quake) {
    const { depthKm, felt } = event.quake;
    return [
      { name: 'Struck', value: relative(event.startedAt) },
      ...(depthKm === null ? [] : [{ name: 'Depth', value: both(depthKm) }]),
      ...(felt ? [{ name: 'Felt by', value: plural(felt, 'person', 'people') }] : []),
    ];
  }
  const { detection, motion } = event.alert!;
  return [
    ...(event.expiresAt ? [{ name: 'Ends', value: `${clock(event.expiresAt)}, ${relative(event.expiresAt)}` }] : []),
    ...(motion ? [{ name: 'Heading', value: `${capital(compass(motion.heading))} at ${both(motion.speedKmh, ['km/h', 'mph'])}` }] : []),
    ...(event.kind === 'tornado' && isUrgent(event) && detection
      ? [{ name: 'Seen', value: detection === 'observed' ? '**On the ground**' : 'Rotation on radar' }]
      : []),
  ];
}

/**
 * One alert as a card. `named` cards say what they are; the others sit under a message that does.
 * `advice` is how much of the official instructions to include, in characters.
 */
export function alertEmbed(event: HazardEvent, publicUrl: string | null, { named = true, advice = 200 } = {}): EmbedBuilder {
  const { alert, quake } = event;
  const text = [
    alert?.instruction && advice > 0 && `> ${escapeMarkdown(truncate(alert.instruction.replace(/\s+/g, ' '), advice))}`,
    quake?.tsunamiPossible && '**A tsunami is possible.** If you are on the coast, check [tsunami.gov](https://www.tsunami.gov).',
    named && `[Official source](${event.url})`,
  ].filter(Boolean);
  const embed = new EmbedBuilder()
    .setColor(colorOf(event))
    .setFields(factsOf(event).map((fact) => ({ ...fact, inline: true })))
    .setFooter({ text: truncate(alert?.sender ?? 'U.S. Geological Survey', 60) })
    .setTimestamp(event.startedAt);
  if (text.length > 0) embed.setDescription(text.join('\n\n'));
  if (named) embed.setTitle(truncate(`${simulated(event)}${event.title}: ${event.place}`, 140)).setURL(pageOf(event, publicUrl) ?? event.url);
  return embed;
}

export interface Look {
  publicUrl: string | null;
  /** Paints the picture for an event. */
  banner: (event: HazardEvent) => Promise<Buffer>;
  /** Whether this channel takes files from the bot. */
  canAttach: boolean;
}

/**
 * The message for one or more alerts, most urgent first. The first line is plain text, as that is
 * what a phone shows on its lock screen.
 */
export async function alertMessage(events: HazardEvent[], { publicUrl, banner, canAttach }: Look): Promise<MessageCreateOptions> {
  const [first] = events as [HazardEvent];
  const alone = events.length === 1;
  const headline = `**${simulated(first)}${first.title}** ${first.quake ? '' : 'for '}${escapeMarkdown(truncate(first.place, 120))}`;
  const embeds = events.map((event, i) => alertEmbed(event, publicUrl, { named: !alone, advice: i === 0 ? 300 : 0 }));

  // Only the most urgent one gets the picture: a wall of them would push the other alerts off the screen.
  // And an alert never waits for its picture to work.
  const picture = canAttach
    ? await banner(first).catch((error) => void log.warn('Could not paint a banner, sending the alert without', error))
    : undefined;
  if (picture) embeds[0]!.setImage('attachment://banner.png');

  const page = pageOf(first, publicUrl);
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...(page ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open the map').setURL(page)] : []),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Official source').setURL(first.url),
  );
  return {
    content: alone ? headline : `${headline}, and ${plural(events.length - 1, 'more alert')}`,
    embeds,
    ...(alone && { components: [buttons] }),
    ...(picture && {
      files: [new AttachmentBuilder(picture, { name: 'banner.png', description: `${first.title}: ${first.place}, on a map` })],
    }),
  };
}

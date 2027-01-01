import {
  ChannelType,
  type ChatInputCommandInteraction,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { urgency } from '../../shared/hazards.ts';
import type { HazardEvent, Kind } from '../../shared/types.ts';
import type { Database } from '../db.ts';
import { canAttach, channelFor } from './channels.ts';
import { alertEmbed, alertMessage } from './embeds.ts';

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'tornado', label: 'Tornadoes' },
  { kind: 'earthquake', label: 'Earthquakes' },
  { kind: 'tsunami', label: 'Tsunamis' },
];

const alerts = new SlashCommandBuilder()
  .setName('alerts')
  .setDescription('Choose where and when this server gets alerts')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((set) => {
    set
      .setName('set')
      .setDescription('Change the alert settings. Leave out anything you want to keep')
      .addChannelOption((option) =>
        option
          .setName('channel')
          .setDescription('Where alerts are posted')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addNumberOption((option) =>
        option
          .setName('min_magnitude')
          .setDescription('Smallest earthquake worth a message')
          .setMinValue(2.5)
          .setMaxValue(9),
      );
    for (const { kind, label } of KINDS) {
      set.addBooleanOption((option) => option.setName(kind).setDescription(`${label} on or off`));
    }
    return set;
  })
  .addSubcommand((show) => show.setName('show').setDescription('Show the alert settings'))
  .addSubcommand((test) => test.setName('test').setDescription('Post a sample alert in the alert channel'));

const active = new SlashCommandBuilder()
  .setName('active')
  .setDescription('List the tornado and tsunami alerts active right now')
  .setContexts(InteractionContextType.Guild);

export const commands = [alerts.toJSON(), active.toJSON()];

export interface CommandContext {
  db: Database;
  events: () => HazardEvent[];
  /** Whether the Weather Service feed is down, so that no alerts means nothing. */
  blind: () => boolean;
  banner: (event: HazardEvent) => Promise<Buffer>;
  publicUrl: string | null;
  defaultMinMagnitude: number;
}

function sample(): HazardEvent {
  const now = Date.now();
  return {
    id: 'test',
    aliases: [],
    source: 'nws',
    kind: 'tornado',
    level: 'warning',
    title: 'Test alert',
    place: 'your server',
    startedAt: now,
    updatedAt: now,
    expiresAt: null,
    point: null,
    area: null,
    url: 'https://www.weather.gov/safety/tornado',
    quake: null,
    alert: {
      detection: null,
      motion: null,
      instruction: 'This is a test. Real alerts will arrive in this channel and look like this one.',
      description: null,
      sender: 'Tornadoe',
    },
  };
}

const noChannel = (channelId: string | null) =>
  channelId
    ? `I can't post in <#${channelId}>. Give me View Channel, Send Messages and Embed Links there, or pick another channel with \`/alerts set\`.`
    : "There's no channel I can post in. Give me View Channel, Send Messages and Embed Links in one, then pick it with `/alerts set`.";

export async function handleCommand(interaction: ChatInputCommandInteraction<'cached'>, context: CommandContext) {
  const { db, events, blind, banner, publicUrl, defaultMinMagnitude } = context;
  const { guild } = interaction;
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

  if (interaction.commandName === 'active') {
    const current = events()
      .filter((event) => event.alert)
      .sort((a, b) => urgency(b) - urgency(a));
    const warning = "The National Weather Service feed isn't reaching me right now, so I may be missing alerts. Check https://www.weather.gov/alerts.";
    if (current.length === 0) return reply(blind() ? warning : 'No tornado or tsunami alerts are active in the United States right now.');
    const shown = current.slice(0, 5);
    const more = current.length - shown.length;
    return interaction.reply({
      content: [more > 0 && `The 5 most urgent alerts, out of ${current.length} active.`, blind() && warning].filter(Boolean).join('\n'),
      embeds: shown.map((event) => alertEmbed(event, publicUrl)),
      flags: MessageFlags.Ephemeral,
    });
  }

  const settings = db.settings(guild.id);
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === 'set') {
    settings.channelId = interaction.options.getChannel('channel')?.id ?? settings.channelId;
    settings.minMagnitude = interaction.options.getNumber('min_magnitude') ?? settings.minMagnitude;
    for (const { kind } of KINDS) {
      const wanted = interaction.options.getBoolean(kind);
      if (wanted === null) continue;
      settings.muted = settings.muted.filter((muted) => muted !== kind);
      if (!wanted) settings.muted.push(kind);
    }
    db.saveSettings(guild.id, settings);
  }

  const channel = channelFor(guild, settings.channelId);

  if (subcommand === 'test') {
    if (!channel) return reply(noChannel(settings.channelId));
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const pictured = canAttach(channel);
    await channel.send(await alertMessage([sample()], { publicUrl: null, banner, canAttach: pictured }));
    return interaction.editReply(`Sent a test alert to ${channel}.${pictured ? '' : ' To see a picture with each alert, give me Attach Files there.'}`);
  }

  const list = KINDS.map(({ kind, label }) => {
    if (settings.muted.includes(kind)) return `${label}: off`;
    return kind === 'earthquake'
      ? `${label}: magnitude ${settings.minMagnitude ?? defaultMinMagnitude} and up`
      : `${label}: on`;
  });
  return reply([channel ? `Alerts go to ${channel}.` : noChannel(settings.channelId), ...list].join('\n'));
}

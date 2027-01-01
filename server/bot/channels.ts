import { ChannelType, type Guild, type NewsChannel, PermissionFlagsBits, type TextChannel } from 'discord.js';

export const NEEDED = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

/** What the invite link asks for. Without Attach Files, alerts still arrive, only without their picture. */
export const WANTED = [...NEEDED, PermissionFlagsBits.AttachFiles];

export const canAttach = (channel: AlertChannel) =>
  channel.permissionsFor(channel.guild.members.me!).has(PermissionFlagsBits.AttachFiles);

export type AlertChannel = TextChannel | NewsChannel;

/**
 * Where a server's alerts go: the channel its admins picked, or, until they pick one, the system
 * channel, or the topmost text channel the bot may post in. If the picked channel is closed to the
 * bot this returns null instead of posting somewhere the admins did not choose.
 */
export function channelFor(guild: Guild, chosenId: string | null): AlertChannel | null {
  const me = guild.members.me;
  const usable = (channel: unknown): channel is AlertChannel => {
    const candidate = channel as AlertChannel | null | undefined;
    if (!candidate || !me) return false;
    if (candidate.type !== ChannelType.GuildText && candidate.type !== ChannelType.GuildAnnouncement) return false;
    return candidate.permissionsFor(me).has(NEEDED);
  };

  const chosen = chosenId ? guild.channels.cache.get(chosenId) : undefined;
  if (chosen) return usable(chosen) ? chosen : null;
  if (usable(guild.systemChannel)) return guild.systemChannel;
  const open = [...guild.channels.cache.values()].filter(usable);
  return open.sort((a, b) => a.rawPosition - b.rawPosition)[0] ?? null;
}

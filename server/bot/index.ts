import {
  Client,
  DiscordAPIError,
  Events,
  GatewayIntentBits,
  type Guild,
  MessageFlags,
  OAuth2Scopes,
  type RESTOptions,
} from 'discord.js';
import type { BotStatus, HazardEvent } from '../../shared/types.ts';
import type { Database } from '../db.ts';
import { log } from '../log.ts';
import { canAttach, channelFor, WANTED } from './channels.ts';
import { commands, handleCommand } from './commands.ts';
import { deliveryKeys, dueFor } from './dispatch.ts';
import { alertMessage, EMBEDS_PER_MESSAGE } from './embeds.ts';

export interface BotOptions {
  token: string;
  db: Database;
  events: () => HazardEvent[];
  blind: () => boolean;
  banner: (event: HazardEvent) => Promise<Buffer>;
  publicUrl: string | null;
  minMagnitude: number;
  onStatus: () => void;
  /** Points the client at another API host. Used by the tests. */
  rest?: Partial<RESTOptions>;
}

const AT_ONCE = 25;
const COOL_OFF = 5 * 60_000;

export class Bot {
  #options: BotOptions;
  #client: Client;
  #state: BotStatus['state'] = 'connecting';
  #inviteUrl: string | null = null;
  #busy: Promise<void> | null = null;
  #again = false;
  #stopped = false;
  #retryTimer: NodeJS.Timeout | undefined;
  /** Servers whose last send was refused, and when to try them again. */
  #resting = new Map<string, number>();

  constructor(options: BotOptions) {
    this.#options = options;
    this.#client = new Client({
      intents: [GatewayIntentBits.Guilds],
      // Alert text comes from outside, so nothing in it may ping anyone.
      allowedMentions: { parse: [] },
      ...(options.rest && { rest: options.rest }),
    });
    this.#client
      .on(Events.ClientReady, (client) => {
        log.info(`Discord bot is online as ${client.user.tag} in ${client.guilds.cache.size} server(s)`);
        this.#inviteUrl = client.generateInvite({
          scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
          permissions: WANTED,
        });
        this.#setState('online');
        client.application.commands.set(commands).catch((error) => log.error('Could not register commands', error));
        void this.deliver();
      })
      .on(Events.GuildCreate, (guild) => {
        log.info(`Joined a server, now in ${this.#client.guilds.cache.size}`);
        options.onStatus();
        void this.#greet(guild).then(() => this.deliver());
      })
      .on(Events.GuildDelete, (guild) => {
        options.db.forget(guild.id);
        options.onStatus();
      })
      .on(Events.InteractionCreate, async (interaction) => {
        if (!interaction.isChatInputCommand() || !interaction.inCachedGuild()) return;
        try {
          await handleCommand(interaction, {
            db: options.db,
            events: options.events,
            blind: options.blind,
            banner: options.banner,
            publicUrl: options.publicUrl,
            defaultMinMagnitude: options.minMagnitude,
          });
        } catch (error) {
          log.error(`/${interaction.commandName} failed`, error);
          const content = "That didn't work. Check that I can post in the alert channel, then try again.";
          const answer = interaction.deferred
            ? interaction.editReply(content)
            : interaction.reply({ content, flags: MessageFlags.Ephemeral });
          await answer.catch(() => {});
        }
      })
      .on(Events.Error, (error) => log.warn('Discord connection error', error))
      .on(Events.ShardDisconnect, () => this.#setState('connecting'))
      .on(Events.ShardReconnecting, () => this.#setState('connecting'))
      .on(Events.ShardResume, () => this.#setState('online'))
      .on(Events.ShardReady, () => this.#setState('online'))
      .on(Events.Invalidated, () => this.#setState('error'));
  }

  get status(): BotStatus {
    return { state: this.#state, servers: this.#client.guilds.cache.size, inviteUrl: this.#inviteUrl };
  }

  async start(attempt = 0): Promise<void> {
    try {
      await this.#client.login(this.#options.token);
    } catch (error) {
      if (this.#stopped) return;
      this.#setState('error');
      if (error instanceof Error && 'code' in error && error.code === 'TokenInvalid') {
        log.error('Discord refused DISCORD_TOKEN. The website keeps running without the bot');
        return;
      }
      const delay = Math.min(300, 5 * 2 ** attempt);
      log.warn(`Could not reach Discord, trying again in ${delay} s`, error);
      this.#retryTimer = setTimeout(() => void this.start(attempt + 1), delay * 1000);
    }
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#retryTimer);
    await this.#busy;
    await this.#client.destroy();
  }

  /**
   * Sends every server the alerts it has not had yet. Safe to call as often as you like:
   * overlapping calls collapse into one more pass, and the next call picks up whatever failed.
   */
  deliver(): Promise<void> {
    this.#again = true;
    this.#busy ??= this.#deliverAll().finally(() => {
      this.#busy = null;
    });
    return this.#busy;
  }

  async #deliverAll(): Promise<void> {
    while (this.#again && this.#client.isReady() && !this.#stopped) {
      this.#again = false;
      const guilds = [...this.#client.guilds.cache.values()].filter((guild) => guild.available);
      for (let i = 0; i < guilds.length; i += AT_ONCE) {
        await Promise.all(guilds.slice(i, i + AT_ONCE).map((guild) => this.#deliverTo(guild)));
      }
    }
  }

  async #deliverTo(guild: Guild): Promise<void> {
    const { db, events, publicUrl, minMagnitude, banner } = this.#options;
    if ((this.#resting.get(guild.id) ?? 0) > Date.now()) return;
    try {
      const settings = db.settings(guild.id);
      const due = dueFor(
        { joinedAt: guild.joinedTimestamp, settings, wasDelivered: (keys) => db.wasDelivered(guild.id, keys) },
        events(),
        minMagnitude,
      );
      const channel = due.length > 0 ? channelFor(guild, settings.channelId) : null;
      if (!channel) return;

      for (let i = 0; i < due.length; i += EMBEDS_PER_MESSAGE) {
        const batch = due.slice(i, i + EMBEDS_PER_MESSAGE);
        await channel.send(await alertMessage(batch, { publicUrl, banner, canAttach: canAttach(channel) }));
        db.recordDelivery(guild.id, batch.flatMap(deliveryKeys));
      }
      this.#resting.delete(guild.id);
      log.info(`Sent ${due.length} alert(s) to server ${guild.id}`);
    } catch (error) {
      // Discord bans clients that keep repeating requests it has refused.
      if (error instanceof DiscordAPIError) this.#resting.set(guild.id, Date.now() + COOL_OFF);
      log.warn(`Could not alert server ${guild.id}, will retry`, error);
    }
  }

  async #greet(guild: Guild): Promise<void> {
    await channelFor(guild, null)
      ?.send(
        "Tornado, earthquake and tsunami alerts will be posted in this channel. To change the channel or what's included, use `/alerts set`.",
      )
      .catch((error) => log.warn(`Could not greet server ${guild.id}`, error));
  }

  #setState(state: BotStatus['state']): void {
    this.#state = state;
    this.#options.onStatus();
  }
}

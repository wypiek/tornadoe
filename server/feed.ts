import type { FeedStatus, HazardEvent } from '../shared/types.ts';
import { log } from './log.ts';

export interface FeedOptions {
  id: FeedStatus['id'];
  name: string;
  url: string;
  everyMs: number;
  headers?: Record<string, string>;
  parse: (body: unknown) => HazardEvent[];
  onEvents: (events: HazardEvent[]) => void;
  onStatus: () => void;
  fetch?: typeof fetch;
}

const TRUSTED_FOR = 5 * 60_000;

/** Polls one public feed, politely: conditional requests, one at a time. */
export class Feed {
  #options: FeedOptions;
  #validators: Record<string, string> = {};
  #lastOkAt: number | null = null;
  #failing = false;
  #startedAt = Date.now();
  #timer: NodeJS.Timeout | undefined;
  #stopped = false;

  constructor(options: FeedOptions) {
    this.#options = options;
  }

  get status(): FeedStatus {
    const since = this.#lastOkAt ?? this.#startedAt;
    return {
      id: this.#options.id,
      name: this.#options.name,
      lastOkAt: this.#lastOkAt,
      stale: (this.#lastOkAt === null && this.#failing) || Date.now() - since > TRUSTED_FOR,
    };
  }

  start(): void {
    const loop = async () => {
      await this.poll();
      if (!this.#stopped) this.#timer = setTimeout(loop, this.#options.everyMs);
    };
    void loop();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  async poll(): Promise<void> {
    const { url, headers, parse, onEvents, onStatus, name } = this.#options;
    try {
      const response = await (this.#options.fetch ?? fetch)(url, {
        headers: { accept: 'application/geo+json', ...headers, ...this.#validators },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status !== 304) {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        // Parse before remembering validators, so a body we could not read is asked for again.
        const events = parse(await response.json());
        const etag = response.headers.get('etag');
        const modified = response.headers.get('last-modified');
        this.#validators = {
          ...(etag && { 'if-none-match': etag }),
          ...(modified && { 'if-modified-since': modified }),
        };
        onEvents(events);
      }
      if (this.#failing) log.info(`${name} feed recovered`);
      this.#failing = false;
      this.#lastOkAt = Date.now();
    } catch (error) {
      if (!this.#failing) log.warn(`${name} feed is not answering, retrying`, error);
      this.#failing = true;
    }
    onStatus();
  }
}

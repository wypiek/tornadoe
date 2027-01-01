import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import type { HazardEvent } from '#shared/types.ts';
import { distance, meta, placeOf, plural, refuge } from '../lib/format.ts';
import {
  isStale, select, selectAlerts, selectInside, selectMood, selectQuakes, useStore,
} from '../lib/store.ts';
import { DayStrip } from './DayStrip.tsx';
import { Locate } from './NearMe.tsx';
import { Sticker } from './stickers.tsx';

const LISTED_MAGNITUDE = 2.5;

/** The giant line that answers the only question people come with, and what backs it up. */
export function Stage() {
  const tab = useStore((state) => state.tab);
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.section
        key={tab}
        className="stage"
        initial={{ opacity: 0, x: -60 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -60, transition: { duration: 0.16 } }}
        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
      >
        {tab === 'alerts' && <Alerts />}
        {tab === 'quakes' && <Quakes />}
        {tab === 'near' && <Locate />}
      </motion.section>
    </AnimatePresence>
  );
}

/** Words drop in one after another, and again whenever the news changes. */
export function Headline({ children, sub }: { children: string; sub: ReactNode }) {
  const sharp = useStore((state) => selectMood(state) === 'warning');
  return (
    <header>
      <h1 key={children} data-sharp={sharp || undefined} aria-live="polite">
        {children.split(' ').map((word, i) => (
          <motion.span
            key={i}
            initial={{ opacity: 0, y: '0.5em', rotate: 5, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 19, delay: i * 0.055 }}
          >
            {word}{' '}
          </motion.span>
        ))}
      </h1>
      <p className="sub">{sub}</p>
    </header>
  );
}

export function Deck({ items }: { items: { event: HazardEvent; km?: number }[] }) {
  const now = useStore((state) => state.now);
  return (
    <ul className="deck">
      <AnimatePresence initial={false}>
        {items.map(({ event, km }) => (
          <motion.li
            key={event.id}
            layout="position"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
          >
            <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={() => select(event.id)}>
              <Sticker event={event} size={52} />
              <span>
                <b>{placeOf(event)}</b>
                <small>{km === undefined ? meta(event, now) : km === 0 ? `You're inside it. ${meta(event, now)}` : `${distance(km)} away. ${meta(event, now)}`}</small>
              </span>
            </motion.button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function Alerts() {
  const alerts = useStore(selectAlerts);
  const inside = useStore(selectInside);
  const link = useStore((state) => state.link);
  const stale = useStore((state) => isStale(state, 'nws'));
  const count = (kind: HazardEvent['kind'], ...levels: HazardEvent['level'][]) =>
    alerts.filter((event) => event.kind === kind && levels.includes(event.level)).length;

  const warnings = count('tornado', 'warning', 'emergency');
  const watches = count('tornado', 'watch');
  const waves = count('tsunami', 'warning', 'advisory', 'watch');
  const coverage = 'These alerts cover the United States and its territories.';

  let headline = 'No tornado alerts';
  let sub: ReactNode = `No tsunami alerts either. ${coverage}`;
  if (link === 'connecting') {
    headline = 'Looking up';
    sub = 'Getting the latest alerts.';
  } else if (stale) {
    // Silence from a broken feed must never read as an all-clear.
    headline = "Can't see alerts";
    sub = (
      <>
        The National Weather Service feed isn't reaching us right now. Check{' '}
        <a href="https://www.weather.gov/alerts" target="_blank" rel="noreferrer">weather.gov</a> until it's back.
      </>
    );
  } else if (inside) {
    const { title, advice } = refuge(inside);
    headline = title;
    sub = `You're inside a ${inside.title.toLowerCase()} for ${inside.place}. ${advice}`;
  } else if (warnings > 0) {
    headline = plural(warnings, 'tornado warning');
    sub = watches > 0 ? `And ${plural(watches, 'tornado watch', 'tornado watches')}. ${coverage}` : coverage;
  } else if (waves > 0) {
    headline = plural(waves, 'tsunami alert');
    sub = coverage;
  } else if (watches > 0) {
    headline = plural(watches, 'tornado watch', 'tornado watches');
    sub = 'Conditions are right for tornadoes. No warnings yet.';
  }

  return (
    <>
      <Headline sub={sub}>{headline}</Headline>
      <Deck items={alerts.map((event) => ({ event }))} />
    </>
  );
}

function Quakes() {
  const quakes = useStore(selectQuakes);
  const stale = useStore((state) => isStale(state, 'usgs'));
  const now = useStore((state) => state.now);
  const felt = quakes.filter((event) => event.quake!.magnitude >= LISTED_MAGNITUDE);
  const biggest = felt.reduce<HazardEvent | null>((a, b) => (a && a.quake!.magnitude >= b.quake!.magnitude ? a : b), null);

  return (
    <>
      <Headline
        sub={
          stale
            ? `The U.S. Geological Survey feed isn't reaching us right now${quakes.length > 0 ? ', so this may be out of date' : ''}.`
            : biggest
              ? `In the last 24 hours, worldwide. The biggest was ${biggest.quake!.magnitude.toFixed(1)}.`
              : 'In the last 24 hours, worldwide.'
        }
      >
        {quakes.length > 0 ? plural(quakes.length, 'quake') : stale ? "Can't see quakes" : 'Listening'}
      </Headline>
      {felt.length > 0 && <DayStrip quakes={felt} now={now} />}
      <Deck items={felt.map((event) => ({ event }))} />
    </>
  );
}

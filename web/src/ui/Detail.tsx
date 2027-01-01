import { compass } from '#shared/hazards.ts';
import { count } from '#shared/summary.ts';
import type { HazardEvent } from '#shared/types.ts';
import { ago, clock, distance, placeOf, speed } from '../lib/format.ts';
import { select, useStore } from '../lib/store.ts';
import { Card } from './Card.tsx';
import { Countdown, MagnitudeGauge } from './Instrument.tsx';
import { Sticker } from './stickers.tsx';

export function Detail({ event }: { event: HazardEvent }) {
  const now = useStore((state) => state.now);
  const picture = event.quake
    ? <MagnitudeGauge magnitude={event.quake.magnitude} />
    : event.expiresAt ? <Countdown event={event} now={now} /> : <Sticker event={event} size={96} />;
  const title = event.quake ? `Magnitude ${event.quake.magnitude.toFixed(1)}` : event.title;
  const note = event.quake ? ago(event.startedAt, now) : event.expiresAt ? `Ends in ${clock(event.expiresAt - now)}` : undefined;
  return (
    <Card label={event.title} picture={picture} title={title} note={note} onClose={() => select(null)}>
      <div className="reading">
        <p className="label">{placeOf(event)}</p>
        {event.quake ? <QuakeFacts event={event} /> : <AlertFacts event={event} />}
      </div>
      <a className="button" href={event.url} target="_blank" rel="noreferrer">{event.quake ? 'Open the USGS report' : 'Open the official source'}</a>
    </Card>
  );
}

function QuakeFacts({ event }: { event: HazardEvent }) {
  const { depthKm, felt, tsunamiPossible } = event.quake!;
  return (
    <>
      <p>
        {depthKm !== null && `${distance(depthKm)} below the surface. `}
        {felt ? `${count(felt)} ${felt === 1 ? 'person has' : 'people have'} reported feeling it.` : ''}
      </p>
      {tsunamiPossible && <p><b>A tsunami is possible.</b> If you're on the coast, check <a href="https://www.tsunami.gov" target="_blank" rel="noreferrer">tsunami.gov</a>.</p>}
    </>
  );
}

function AlertFacts({ event }: { event: HazardEvent }) {
  const { detection, motion, instruction, sender } = event.alert!;
  return (
    <>
      {(detection || motion) && (
        <p>
          {detection === 'observed' && <b>Tornado confirmed. </b>}
          {detection === 'radar' && 'Rotation seen on radar. '}
          {motion && `Heading ${compass(motion.heading)} at ${speed(motion.speedKmh)}.`}
        </p>
      )}
      {instruction && <p className="instruction">{instruction}</p>}
      <p className="small">{sender}</p>
    </>
  );
}

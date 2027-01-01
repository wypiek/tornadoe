import { compass } from '#shared/hazards.ts';
import { count } from '#shared/summary.ts';
import type { HazardEvent } from '#shared/types.ts';
import { GlassButton } from '@/components/liquid-glass';
import { LCDDisplay } from '@/vendor/analog/registry/components/analog/LCDDisplay';
import { NeedleGauge } from '@/vendor/analog/registry/components/analog/NeedleGauge';
import { ago, clock, distance, placeOf, speed } from '../lib/format.ts';
import { select, useStore } from '../lib/store.ts';
import { Card } from './Card.tsx';
import { KindSticker } from './stickers.tsx';

const MARKS = Array.from({ length: 10 }, (_, i) => ({ value: i, label: String(i) }));

export function Detail({ event }: { event: HazardEvent }) {
  return (
    <Card label={event.title} onClose={() => select(null)}>
        {event.quake ? <QuakeFacts event={event} /> : <AlertFacts event={event} />}
        <GlassButton asChild size="lg" material="tinted" className="bg-ink text-bg">
          <a href={event.url} target="_blank" rel="noreferrer">{event.quake ? 'Open the USGS report' : 'Open the official source'}</a>
        </GlassButton>
    </Card>
  );
}

function QuakeFacts({ event }: { event: HazardEvent }) {
  const now = useStore((state) => state.now);
  const { magnitude, depthKm, felt, tsunamiPossible } = event.quake!;
  return (
    <>
      <div className="quake-head">
      <NeedleGauge
        className="gauge"
        variant="chrome"
        needleTone="destructive"
        min={0}
        max={9}
        value={magnitude}
        marks={MARKS}
        minorTickCount={4}
        zones={[]}
        label=""
        showValue={false}
        aria-label={`Magnitude ${magnitude.toFixed(1)}`}
      />
      <h2>{magnitude.toFixed(1)}</h2>
      </div>
      <p className="where">{placeOf(event)}</p>
      <p className="facts">
        {ago(event.startedAt, now)}
        {depthKm !== null && `, ${distance(depthKm)} below the surface`}.{' '}
        {felt ? `${count(felt)} ${felt === 1 ? 'person has' : 'people have'} reported feeling it.` : ''}
      </p>
      {tsunamiPossible && <p className="facts"><b>A tsunami is possible.</b> If you're on the coast, check <a href="https://www.tsunami.gov" target="_blank" rel="noreferrer">tsunami.gov</a>.</p>}
    </>
  );
}

function AlertFacts({ event }: { event: HazardEvent }) {
  const now = useStore((state) => state.now);
  const { detection, motion: heading, instruction, sender } = event.alert!;
  const strong = event.level === 'warning' || event.level === 'emergency';
  return (
    <>
      <div className="alert-head">
      <div className="lead">
        <KindSticker kind={event.kind} hollow={!strong} size={84} />
        {event.expiresAt && (
          <LCDDisplay size="md" tone="destructive" value={clock(event.expiresAt - now)} label="Ends in" aria-label="Time until this alert ends" />
        )}
      </div>
      <h2 className="words">{event.title}</h2>
      </div>
      <p className="where">{placeOf(event)}</p>
      <p className="facts">
        {detection === 'observed' && <b>Tornado confirmed. </b>}
        {detection === 'radar' && 'Rotation seen on radar. '}
        {heading && `Heading ${compass(heading.heading)} at ${speed(heading.speedKmh)}.`}
      </p>
      {instruction && <p className="instruction">{instruction}</p>}
      <p className="sender">{sender}</p>
    </>
  );
}

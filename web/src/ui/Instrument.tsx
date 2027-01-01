import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { HAZARD } from '#shared/look.ts';
import type { HazardEvent } from '#shared/types.ts';
import { Dial } from '@/vendor/analog/registry/components/analog/Dial';
import { NeedleGauge } from '@/vendor/analog/registry/components/analog/NeedleGauge';
import { clock, unit } from '../lib/format.ts';

// Every instrument is the same round sticker: a scale that runs from seven o'clock to five, a mark
// on it, and the reading in the middle. Only what moves the mark differs.
const SWEEP = 270;
const START = -SWEEP / 2;
const RADIUS = 39;
const ROUND = 2 * Math.PI * RADIUS;

const still = matchMedia('(prefers-reduced-motion: reduce)');

/** `turn` is how far along the scale the mark is, from 0 to 1. */
function Face({ turn, large, children }: { turn: number; large?: boolean; children: ReactNode }) {
  const scale = { cx: 48, cy: 48, r: RADIUS, fill: 'none', stroke: 'currentColor', strokeWidth: 6, strokeLinecap: 'round', transform: `rotate(${START - 90} 48 48)` } as const;
  const along = Math.min(1, Math.max(0, turn)) * (SWEEP / 360) * ROUND;
  return (
    <span className="face" data-large={large || undefined}>
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <circle {...scale} opacity={0.25} strokeDasharray={`${(SWEEP / 360) * ROUND} ${ROUND}`} />
        <circle {...scale} strokeDasharray={`${along} ${ROUND}`} />
        <circle cx="48" cy={48 - RADIUS} r="7" fill="currentColor" transform={`rotate(${START + turn * SWEEP} 48 48)`} />
      </svg>
      <b>{children}</b>
    </span>
  );
}

const paint = (kind: HazardEvent['kind']) => ({ '--face': HAZARD[kind], '--reading': kind === 'earthquake' ? '#17131f' : '#fff' }) as CSSProperties;

/** The time an alert has left, out of the time it was given. */
export function Countdown({ event, now }: { event: HazardEvent; now: number }) {
  const ends = event.expiresAt!;
  return (
    <div className="instrument" style={paint(event.kind)} role="timer" aria-label={`Ends in ${clock(ends - now)}`}>
      <Face turn={(ends - now) / (ends - event.startedAt)}>{clock(ends - now)}</Face>
    </div>
  );
}

export function MagnitudeGauge({ magnitude }: { magnitude: number }) {
  // From zero, so that the needle swings up when the card opens.
  const [value, setValue] = useState(0);
  useEffect(() => setValue(magnitude), [magnitude]);
  return (
    <NeedleGauge
      className="instrument"
      style={paint('earthquake')}
      min={0}
      max={9}
      value={value}
      startAngle={START + 270}
      sweepAngle={SWEEP}
      label=""
      animationDuration={still.matches ? 0 : undefined}
      aria-label={`Magnitude ${magnitude.toFixed(1)}`}
      renderNeedle={({ displayNeedleRotation }) => <Face large turn={(displayNeedleRotation - START) / SWEEP}>{magnitude.toFixed(1)}</Face>}
      renderScale={() => null}
      renderHub={() => null}
      renderReadout={() => null}
      renderLens={() => null}
    />
  );
}

/** Turn it to look further. `value` and what comes back are in the visitor's own unit. */
export function DistanceDial({ value, onChange, children }: { value: number; onChange: (value: number) => void; children: ReactNode }) {
  return (
    <Dial
      className="instrument"
      mode="knob"
      aria-label={`How far around you to watch, in ${unit.name}`}
      min={25}
      max={600}
      step={5}
      fineStep={5}
      coarseStep={50}
      startAngle={START + 360}
      sweepAngle={SWEEP}
      value={value}
      onValueChange={onChange}
      renderPointer={() => null}
      renderSurface={({ ratio }) => <Face turn={ratio}>{children}</Face>}
    />
  );
}

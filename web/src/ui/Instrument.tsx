import { type ReactNode, useEffect, useState } from 'react';
import { HAZARD } from '#shared/look.ts';
import type { HazardEvent } from '#shared/types.ts';
import { Dial } from '@/vendor/analog/registry/components/analog/Dial';
import { NeedleGauge } from '@/vendor/analog/registry/components/analog/NeedleGauge';
import glassOfMeter from '../assets/meter-glass.webp';
import meter from '../assets/meter.webp';
import cap from '../assets/knob-cap.webp';
import plate from '../assets/knob.webp';
import glassOfTimer from '../assets/timer-glass.webp';
import tornadoHours from '../assets/timer-tornado-hours.webp';
import tornadoMinutes from '../assets/timer-tornado-minutes.webp';
import tsunamiHours from '../assets/timer-tsunami-hours.webp';
import tsunamiMinutes from '../assets/timer-tsunami-minutes.webp';
import { clock, unit } from '../lib/format.ts';

// Real objects, photographed in Blender (see art/instruments.py) and cut out like the other stickers.
// Only what moves is drawn here, flat on the object and seen from where the camera stood.
const VIEW = 2.9;
const TILT = (24 * Math.PI) / 180;
const INK = '#1b1720';
// Where the pictures of the knob's grip go, as art/finish.py reports it.
const CAP = { x: -0.7384, y: -0.725, size: 1.4634 };
// Left off around each of them, or a line of the next one shows.
const SEAM = 0.01;
const FRAME = { x: -VIEW / 2, y: -VIEW / 2, width: VIEW, height: VIEW } as const;
const TIMERS = { tornado: { minutes: tornadoMinutes, hours: tornadoHours }, tsunami: { minutes: tsunamiMinutes, hours: tsunamiHours } } as const;

const still = matchMedia('(prefers-reduced-motion: reduce)');

// Fetched ahead, so that a card never opens around an empty space.
setTimeout(() => {
  for (const src of [meter, glassOfMeter, plate, cap, glassOfTimer, tornadoMinutes, tornadoHours, tsunamiMinutes, tsunamiHours]) new Image().src = src;
}, 2000);

/** Lays what it holds flat on the object, `height` above the table. `lift` is how far up the camera looked. */
const flat = (height: number, lift: number) => `translate(0 ${lift - height * Math.sin(TILT)}) scale(1 ${Math.cos(TILT)})`;

function Photo({ src, glass, children }: { src: string; glass?: string; children: ReactNode }) {
  return (
    <svg className="photo" viewBox={`${FRAME.x} ${FRAME.y} ${VIEW} ${VIEW}`} aria-hidden="true">
      <image href={src} {...FRAME} />
      {children}
      {glass && <image href={glass} {...FRAME} />}
    </svg>
  );
}

/** A hand that points up before it is turned, with the shadow it throws on the paper below. */
function Hand({ turn, length, tail = 0, height, lift, y = 0 }: { turn: number; length: number; tail?: number; height: number; lift: number; y?: number }) {
  const shape = `M-.022 ${tail}L-.01 ${-length}L.01 ${-length}L.022 ${tail}Z`;
  return (
    <>
      <path d={shape} transform={`translate(.035 .055) ${flat(height, lift)} translate(0 ${y}) rotate(${turn})`} opacity={0.22} stroke="#000" strokeWidth={0.02} strokeLinejoin="round" />
      <path d={shape} transform={`${flat(height, lift)} translate(0 ${y}) rotate(${turn})`} fill={INK} stroke={INK} strokeWidth={0.016} strokeLinejoin="round" />
    </>
  );
}

/** Runs back to zero, like a kitchen timer: in minutes for the last hour, in hours before that. */
export function Countdown({ event, now }: { event: HazardEvent; now: number }) {
  const left = Math.max(0, event.expiresAt! - now) / 60_000;
  const face = left > 60 ? 'hours' : 'minutes';
  const turn = Math.min(0.9999, left / (face === 'hours' ? 720 : 60)) * 360;
  const kind = event.kind === 'tsunami' ? 'tsunami' : 'tornado';
  const end = (-turn * Math.PI) / 180;
  return (
    <div className="instrument" role="timer" aria-label={`Ends in ${clock(event.expiresAt! - now)}`}>
      <Photo src={TIMERS[kind][face]} glass={glassOfTimer}>
        <path
          d={`M0 0V-.5A.5 .5 0 ${turn > 180 ? 1 : 0} 0 ${0.5 * Math.sin(end)} ${-0.5 * Math.cos(end)}Z`}
          transform={flat(0.31, 0.2)}
          fill={HAZARD[kind]}
        />
        <Hand turn={-turn} length={0.7} tail={0.14} height={0.33} lift={0.2} />
        <g transform={flat(0.34, 0.2)}>
          <circle r={0.085} fill={INK} />
          <circle r={0.045} cx={-0.014} cy={-0.016} fill="#fff" opacity={0.28} />
        </g>
      </Photo>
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
      min={0}
      max={9}
      value={value}
      startAngle={220}
      sweepAngle={100}
      label=""
      animationDuration={still.matches ? 0 : undefined}
      spring={{ stiffness: 120, damping: 14 }}
      aria-label={`Magnitude ${magnitude.toFixed(1)}`}
      renderNeedle={({ displayNeedleRotation }) => (
        <Photo src={meter} glass={glassOfMeter}>
          <clipPath id="window"><rect x={-1.01} y={-0.75} width={2.02} height={1.14} rx={0.27} transform={flat(0.54, 0.1)} /></clipPath>
          <g clipPath="url(#window)"><Hand turn={displayNeedleRotation} length={0.99} height={0.33} lift={0.1} y={0.62} /></g>
        </Photo>
      )}
      renderScale={() => null}
      renderHub={() => null}
      renderReadout={() => null}
      renderLens={() => null}
    />
  );
}

/** Turn it to look further. `value` and what comes back are in the visitor's own unit. */
export function DistanceDial({ value, onChange }: { value: number; onChange: (value: number) => void }) {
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
      startAngle={225}
      sweepAngle={270}
      value={value}
      onValueChange={onChange}
      renderPointer={() => null}
      renderSurface={({ ratio }) => {
        // The grip repeats every 15 degrees, so 15 pictures of it are enough for a full turn.
        const turn = Math.round(-135 + ratio * 270);
        const step = ((turn % 15) + 15) % 15;
        return (
          <Photo src={plate}>
            <svg x={CAP.x + CAP.size * SEAM} y={CAP.y + CAP.size * SEAM} width={CAP.size * (1 - 2 * SEAM)} height={CAP.size * (1 - 2 * SEAM)} viewBox={`${SEAM} ${step + SEAM} ${1 - 2 * SEAM} ${1 - 2 * SEAM}`}>
              <image href={cap} width={1} height={15} preserveAspectRatio="none" />
            </svg>
            <g transform={`${flat(0.535, 0.06)} rotate(${turn})`}>
              <rect x={-0.035} y={-0.45} width={0.07} height={0.28} rx={0.035} fill="#fffaf2" />
            </g>
          </Photo>
        );
      }}
    />
  );
}

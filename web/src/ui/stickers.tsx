import type { CSSProperties } from 'react';
import type { HazardEvent, Kind } from '#shared/types.ts';
import { HAZARD } from '../lib/palette.ts';

/** x, y, width of each band of the funnel, top to bottom, in a 64-unit box. */
const BANDS = [[8, 9, 48], [14, 20.5, 37], [17, 32, 25], [25, 43.5, 15], [29, 55, 8]] as const;

function Funnel({ hollow }: { hollow: boolean }) {
  const bands = (extra: number, fill: string) =>
    BANDS.map(([x, y, width], i) => (
      <rect key={y} className="band" style={{ '--i': i } as CSSProperties} x={x - extra} y={y - extra} width={width + extra * 2} height={8 + extra * 2} rx={4 + extra} fill={fill} />
    ));
  return (
    <>
      {bands(5, '#fff')}
      {bands(hollow ? 1.5 : 0, HAZARD.tornado)}
      {hollow && bands(-1.5, '#fff')}
    </>
  );
}

const WAVE = 'M5 50V37C9 20 23 8 41 11c11 2 17 9 18 17-5-5-12-6-17-3-6 4-5 12 1 15 4 2 10 2 16 0v10z';

function Wave({ hollow }: { hollow: boolean }) {
  return (
    <g className="wave" strokeLinejoin="round">
      <path d={WAVE} fill="#fff" stroke="#fff" strokeWidth="10" />
      <path d={WAVE} fill={hollow ? '#fff' : HAZARD.tsunami} stroke={HAZARD.tsunami} strokeWidth="3" />
    </g>
  );
}

/** A cut-out sticker for an event. Solid means it is happening; hollow means it may. */
export function Sticker({ event, size }: { event: HazardEvent; size: number }) {
  if (event.quake) {
    return (
      <span className="magnitude" style={{ '--size': `${size}px`, '--weight': Math.round(300 + event.quake.magnitude * 80) } as CSSProperties}>
        {event.quake.magnitude.toFixed(1)}
      </span>
    );
  }
  const hollow = event.level !== 'warning' && event.level !== 'emergency';
  return <KindSticker kind={event.kind} hollow={hollow} size={size} />;
}

export function KindSticker({ kind, hollow = false, size }: { kind: Exclude<Kind, 'earthquake'> | Kind; hollow?: boolean; size: number }) {
  return (
    <svg className="sticker" viewBox="0 0 64 68" width={size} height={size} aria-hidden="true">
      {kind === 'tsunami' ? <Wave hollow={hollow} /> : <Funnel hollow={hollow} />}
    </svg>
  );
}

// Tab icons, drawn in the same rounded bars as the stickers.
const icon = { viewBox: '0 0 28 28', fill: 'none', stroke: 'currentColor', strokeWidth: 3.4, strokeLinecap: 'round' } as const;

export const TornadoIcon = () => (
  <svg {...icon}><path d="M4 6h20M7.5 11.5h14M9 17h8M13 22.5h2" /></svg>
);
export const QuakeIcon = () => (
  <svg {...icon} strokeLinejoin="round"><path d="M2.5 14h4L10 6l6 17 4-9h5.5" /></svg>
);
export const NearIcon = () => (
  <svg {...icon} strokeLinejoin="round"><path d="M24 4 4 12.5l8.5 3L15.500 24z" fill="currentColor" /></svg>
);
export const DiscordIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.6 5.3A17 17 0 0 0 15.4 4l-.5 1a15.500 15.500 0 0 0-5.800 0L8.600 4a17 17 0 0 0-4.200 1.300C1.700 9.200 1 13 1.300 16.800A17 17 0 0 0 6.500 19.400l1.100-1.800c-.6-.2-1.200-.5-1.700-.8l.4-.3a12.200 12.200 0 0 0 11.400 0l.4.3c-.5.300-1.100.600-1.700.800l1.100 1.800a17 17 0 0 0 5.200-2.600c.400-4.400-.700-8.200-3.100-11.500ZM8.500 14.500c-1 0-1.900-.9-1.900-2.100s.8-2.100 1.900-2.100 1.900.9 1.900 2.100-.8 2.100-1.900 2.100Zm7 0c-1 0-1.900-.9-1.900-2.100s.8-2.100 1.900-2.100 1.900.9 1.900 2.100-.8 2.100-1.900 2.100Z" /></svg>
);
export const PlusIcon = () => <svg {...icon}><path d="M14 5v18M5 14h18" /></svg>;
export const MinusIcon = () => <svg {...icon}><path d="M5 14h18" /></svg>;
export const GlobeIcon = () => (
  <svg {...icon} strokeWidth={2.8}><circle cx="14" cy="14" r="10.500" /><path d="M3.500 14h21M14 3.500c-7 6-7 15 0 21 7-6 7-15 0-21Z" /></svg>
);
export const CloseIcon = () => <svg {...icon}><path d="M7 7l14 14M21 7 7 21" /></svg>;

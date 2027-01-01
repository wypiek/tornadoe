import { motion } from 'motion/react';
import { useState } from 'react';
import type { HazardEvent } from '#shared/types.ts';
import { ago, placeOf } from '../lib/format.ts';
import { select } from '../lib/store.ts';

const DAY = 86_400_000;
const WIDTH = 400;
const HEIGHT = 92;

/** The last 24 hours as a seismograph: one stroke per quake, as tall as it was strong. */
export function DayStrip({ quakes, now }: { quakes: HazardEvent[]; now: number }) {
  const [hovered, setHovered] = useState<HazardEvent | null>(null);
  const x = (at: number) => 5 + (1 - (now - at) / DAY) * (WIDTH - 10);
  // Energy grows about 32-fold per step, so a linear height would flatten everything but the giants.
  const height = (magnitude: number) => 5 + Math.max(0, (magnitude - 1) / 7) * (HEIGHT - 8);

  const nearest = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * WIDTH;
    let best: HazardEvent | null = null;
    for (const quake of quakes) {
      const gap = Math.abs(x(quake.startedAt) - at);
      if (gap < 12 && gap - quake.quake!.magnitude * 2 < (best ? Math.abs(x(best.startedAt) - at) - best.quake!.magnitude * 2 : Infinity)) best = quake;
    }
    setHovered(best);
  };

  return (
    <figure className="strip" aria-label="Earthquakes over the last 24 hours. The list below has the same ones.">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        onPointerMove={nearest}
        onPointerLeave={() => setHovered(null)}
        onClick={() => hovered && select(hovered.id)}
        style={{ cursor: hovered ? 'pointer' : 'default' }}
        aria-hidden="true"
      >
        {quakes.map((event, i) => {
          const h = height(event.quake!.magnitude);
          return (
            <motion.rect
              key={event.id}
              x={x(event.startedAt) - 2}
              width={4}
              rx={2}
              fill="currentColor"
              initial={{ height: 0, y: HEIGHT / 2 }}
              animate={{ height: h, y: (HEIGHT - h) / 2, opacity: hovered && hovered !== event ? 0.28 : 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 18, delay: hovered ? 0 : Math.min(i * 0.006, 0.6), opacity: { duration: 0.15, delay: 0 } }}
            />
          );
        })}
      </svg>
      <figcaption className="small">
        {hovered ? (
          <span>
            <b>{hovered.quake!.magnitude.toFixed(1)}</b> {placeOf(hovered)}, {ago(hovered.startedAt, now).toLowerCase()}
          </span>
        ) : (
          <>
            <span>24 hours ago</span>
            <span>Now</span>
          </>
        )}
      </figcaption>
    </figure>
  );
}

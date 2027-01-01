import { Marker } from 'maplibre-gl';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HazardEvent, LngLat } from '#shared/types.ts';
import { placeOf } from '../lib/format.ts';
import type { Globe } from '../lib/globe.ts';
import { select, selectAlerts, selectQuakes, useStore } from '../lib/store.ts';
import { Sticker } from './stickers.tsx';

/** Only quakes people could feel from afar get a sticker. The rest are dots on the map. */
const STICKER_MAGNITUDE = 4.5;

const isWatch = (event: HazardEvent) => event.level === 'watch' || event.level === 'advisory';
const sizeOf = (event: HazardEvent) =>
  event.quake ? 30 + Math.max(0, event.quake.magnitude - STICKER_MAGNITUDE) * 17 : isWatch(event) ? 40 : 58;

/** Warnings appear in the middle of watches, so a watch is pinned to its northern edge. */
function spotOf(event: HazardEvent): LngLat {
  if (!event.area || !isWatch(event)) return event.point!;
  const points = event.area.type === 'Polygon' ? event.area.coordinates.flat() : event.area.coordinates.flat(2);
  return points.reduce((top, point) => (point[1]! > top[1]! ? point : top)) as LngLat;
}

export function Pins({ globe }: { globe: Globe }) {
  const alerts = useStore(selectAlerts);
  const quakes = useStore(selectQuakes);
  const selectedId = useStore((state) => state.selectedId);
  const pinned = useMemo(
    () =>
      [
        ...quakes.filter((event) => event.quake!.magnitude >= STICKER_MAGNITUDE || event.id === selectedId),
        ...alerts,
      ].filter((event) => event.point),
    [alerts, quakes, selectedId],
  );
  return pinned.map((event, i) => <Pin key={event.id} event={event} globe={globe} order={i} />);
}

function Pin({ event, globe, order }: { event: HazardEvent; globe: Globe; order: number }) {
  const [host] = useState(() => document.createElement('div'));
  const selected = useStore((state) => state.selectedId === event.id);
  const [lng, lat] = useMemo(() => spotOf(event), [event]);
  const fresh = Date.now() - event.startedAt < 15 * 60_000;

  useEffect(() => {
    const marker = new Marker({ element: host, opacityWhenCovered: '0' }).setLngLat([lng, lat]).addTo(globe.map);
    return () => void marker.remove();
  }, [host, globe, lng, lat]);

  useEffect(() => {
    host.style.zIndex = String(selected ? 1000 : event.quake ? Math.round(event.quake.magnitude * 10) : 500);
  }, [host, selected, event]);

  return createPortal(
    <motion.button
      type="button"
      className="pin"
      data-fresh={fresh || undefined}
      data-kind={event.kind}
      aria-label={`${event.title}, ${placeOf(event)}`}
      tabIndex={-1}
      initial={{ scale: 0, rotate: -25 }}
      animate={{ scale: selected ? 1.35 : 1, rotate: 0 }}
      whileHover={{ scale: selected ? 1.4 : 1.18, rotate: event.quake ? 0 : -6 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: 'spring', stiffness: 420, damping: 16, delay: selected ? 0 : Math.min(order * 0.03, 1) }}
      onClick={(click) => {
        click.stopPropagation();
        select(event.id);
      }}
    >
      <Sticker event={event} size={sizeOf(event)} />
    </motion.button>,
    host,
  );
}

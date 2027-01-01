import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { distanceTo } from '#shared/geo.ts';
import { MAP, MOODS, type Theme } from '#shared/look.ts';
import type { HazardEvent } from '#shared/types.ts';
import { GlassTabBar } from '@/components/liquid-glass/glass-tab-bar';
import { GlassToast, GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { createBackdrop } from './lib/backdrop.ts';
import { placeOf, refuge } from './lib/format.ts';
import { Globe, type Layout } from './lib/globe.ts';
import {
  connect, getState, onArrival, select, selectInside, selectMood, selectSelected, setState, type Tab, useStore,
} from './lib/store.ts';
import { Detail } from './ui/Detail.tsx';
import { CLEAR, Glass, MILK } from './ui/Glass.tsx';
import { Radar } from './ui/NearMe.tsx';
import { Pins } from './ui/Pins.tsx';
import { Stage } from './ui/Stage.tsx';
import {
  DiscordIcon, GlobeIcon, KindSticker, MinusIcon, NearIcon, PlusIcon, QuakeIcon, Sticker, TornadoIcon,
} from './ui/stickers.tsx';

const TABS = [
  { value: 'alerts', label: 'Alerts', icon: <TornadoIcon /> },
  { value: 'quakes', label: 'Quakes', icon: <QuakeIcon /> },
  { value: 'near', label: 'Near me', icon: <NearIcon /> },
] as const;

const night = matchMedia('(prefers-color-scheme: dark)');

function layoutOf(w: number, h: number): Layout {
  if (w >= 900) {
    const radius = Math.min(h * 0.54, w * 0.36);
    return { x: w * 0.69, y: h * 0.58, radius, free: { top: 40, right: 110, bottom: 120, left: 460 } };
  }
  const radius = Math.min(w * 0.57, h * 0.27);
  return { x: w * 0.5, y: h - 96 - radius * 0.82, radius, free: { top: 72, right: 16, bottom: 100 + Math.min(h * 0.56, 460), left: 16 } };
}

export function App() {
  const mapRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<HTMLCanvasElement>(null);
  const [globe, setGlobe] = useState<Globe | null>(null);
  const [theme, setTheme] = useState<Theme>(night.matches ? 'night' : 'day');
  const backdrop = useRef<ReturnType<typeof createBackdrop>>(null);

  const mood = useStore(selectMood);
  const tab = useStore((state) => state.tab);
  const events = useStore((state) => state.events);
  const selected = useStore(selectSelected);
  const me = useStore((state) => state.me);
  const radiusKm = useStore((state) => state.radiusKm);
  const inside = useStore(selectInside);
  const exploring = useStore((state) => state.exploring);
  const picking = useStore((state) => state.picking);
  const gone = useStore((state) => state.gone);
  const demo = useStore((state) => state.status?.demo ?? false);
  const invite = useStore((state) => state.status?.bot.inviteUrl ?? null);

  useEffect(() => {
    const sky = createBackdrop(skyRef.current!);
    backdrop.current = sky;
    const planet = new Globe({
      container: mapRef.current!,
      theme: night.matches ? 'night' : 'day',
      layout: layoutOf(innerWidth, innerHeight),
      onPick: (id, at) => {
        if (getState().picking) setState({ me: at, picking: false });
        else if (id) select(id);
      },
      onMove: (x, y, radius, grown) => {
        sky?.planet(x, y, radius);
        const exploring = grown > 1.2;
        if (exploring !== getState().exploring) setState({ exploring });
      },
    });
    setGlobe(planet);
    connect();
    const resize = () => planet.setLayout(layoutOf(innerWidth, innerHeight));
    const retheme = () => setTheme(night.matches ? 'night' : 'day');
    addEventListener('resize', resize);
    night.addEventListener('change', retheme);
    return () => {
      removeEventListener('resize', resize);
      night.removeEventListener('change', retheme);
      planet.destroy();
      sky?.destroy();
    };
  }, []);

  useEffect(() => globe?.setTheme(theme), [globe, theme]);
  useEffect(() => globe?.setEvents(events, getState().now), [globe, events]);
  useEffect(() => globe?.setMe(tab === 'near' ? me : null, radiusKm), [globe, tab, me, radiusKm]);

  useEffect(() => {
    backdrop.current?.mood(mood, theme, MAP[theme].outline);
    const { bg, band } = MOODS[theme][mood];
    document.documentElement.style.setProperty('--bg', bg);
    document.documentElement.style.setProperty('--band', band);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg);
  }, [mood, theme, globe]);

  // The camera follows what the visitor is looking at.
  const selectedId = selected?.id ?? null;
  const moved = useRef(false);
  useEffect(() => {
    if (!globe) return;
    if (selected) globe.show(selected);
    else if (tab === 'near' && me) globe.showCircle(me, radiusKm);
    else if (moved.current) globe.home();
    moved.current = true;
    // Only a new choice moves the camera: not each update to the chosen event.
  }, [globe, selectedId, tab, me, radiusKm]);

  useEffect(
    () =>
      onArrival((event) => {
        const state = getState();
        // Agencies add quakes hours late, and a long disconnection brings a pile of them at once.
        if (event.quake && event.startedAt < state.now - 3_600_000) return;
        const km = state.me ? distanceTo(event, state.me) : null;
        const isNear = km !== null && km <= state.radiusKm;
        if (!event.alert && event.quake!.magnitude < 4.5 && !isNear) return;
        if (event.point) globe?.face(event.point);
        const urgent = event.level === 'warning' || event.level === 'emergency';
        toast(event.title, {
          id: event.id,
          description: placeOf(event),
          duration: urgent ? 20_000 : 8_000,
          priority: urgent ? 'assertive' : 'polite',
          action: { label: 'Show', onAction: () => select(event.id) },
          data: event,
        });
        if (isNear && state.notify && Notification.permission === 'granted') {
          new Notification(event.title, { body: placeOf(event), tag: event.id, icon: '/icon.svg' }).onclick = () => {
            window.focus();
            select(event.id);
          };
        }
      }),
    [globe],
  );

  return (
    <>
      <canvas ref={skyRef} className="sky" aria-hidden="true" />
      <div ref={mapRef} className="globe" />
      {globe && <Pins globe={globe} />}

      <div className="top">
        <a href="/" className="wordmark">
          <KindSticker kind="tornado" size={26} />
          tornadoe
        </a>
        {demo && <span className="note">Simulated data</span>}
        {gone && <span className="note">That event is over</span>}
        {picking && exploring && <span className="note">Tap the place you want to watch</span>}
        {inside && exploring && !selected && !(tab === 'near' && me) && (
          <button type="button" className="note" onClick={() => select(inside.id)}>{refuge(inside).title}</button>
        )}
        {invite && (
          <Glass as="a" className="button invite" aria-label="Add to Discord" href={invite} target="_blank" rel="noreferrer">
            <DiscordIcon />
            <span>Add to Discord</span>
          </Glass>
        )}
      </div>

      <main>
        <AnimatePresence mode="popLayout" initial={false}>
          {selected ? (
            <Detail key={selected.id} event={selected} />
          ) : tab === 'near' && me ? (
            <Radar key="radar" />
          ) : (
            !exploring && <Stage key="stage" />
          )}
        </AnimatePresence>
      </main>

      <motion.div className="zoom" data-exploring={(exploring && !selected && !(tab === 'near' && me)) || undefined} initial={{ x: 90 }} animate={{ x: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 20, delay: 1.5 }}>
        <Glass role="group" aria-label="Globe">
          <button type="button" aria-label="Zoom in" onClick={() => globe?.zoom(1)}><PlusIcon /></button>
          <button type="button" aria-label="Zoom out" onClick={() => globe?.zoom(-1)}><MinusIcon /></button>
          <button type="button" aria-label="Show the whole globe" onClick={() => { select(null); globe?.home(); }}><GlobeIcon /></button>
        </Glass>
      </motion.div>

      <GlassTabBar
        aria-label="Sections"
        items={TABS}
        value={tab}
        onValueChange={(value: Tab) => {
          select(null);
          setState({ tab: value, picking: false });
        }}
        live
        surface="liquid"
        {...CLEAR}
        className="tabs"
      />
      <GlassToaster side="top" align="center" gather={false} {...MILK}>
        {({ data }) => <GlassToast className="toast" icon={<Sticker event={data as HazardEvent} size={48} />} />}
      </GlassToaster>
    </>
  );
}

import { useState } from 'react';
import { count } from '#shared/summary.ts';
import { GlassButton } from '@/components/liquid-glass';
import { Dial } from '@/vendor/analog/registry/components/analog/Dial';
import { Switch } from '@/vendor/analog/registry/components/analog/Switch';
import { distance, placeOf, refuge, unit } from '../lib/format.ts';
import { isStale, selectInside, selectNear, setState, useStore } from '../lib/store.ts';
import { Card } from './Card.tsx';
import { Deck, Headline } from './Stage.tsx';

export function Locate() {
  const picking = useStore((state) => state.picking);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const locate = () => {
    setBusy(true);
    setProblem(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setState({ me: [coords.longitude, coords.latitude], picking: false }),
      (error) => {
        setBusy(false);
        setProblem(
          error.code === error.PERMISSION_DENIED
            ? 'Your browser is blocking location for this site. Pick a place on the globe, or allow location in the address bar.'
            : "Your device couldn't find its location. Pick a place on the globe.",
        );
      },
      { timeout: 15_000, maximumAge: 600_000 },
    );
  };

  return (
    <>
      <Headline sub={problem ?? (picking ? 'Zoom in and tap the place you want to watch.' : 'See every alert and quake around you. Your location stays in this browser.')}>
        {picking ? 'Tap the globe' : "What's near you?"}
      </Headline>
      <div className="actions">
        <GlassButton size="lg" material="tinted" className="bg-ink text-bg" onClick={locate} disabled={busy}>
          {busy ? 'Finding you' : 'Use my location'}
        </GlassButton>
        <GlassButton size="lg" onClick={() => setState({ picking: !picking })}>
          {picking ? 'Cancel' : 'Pick on the globe'}
        </GlassButton>
      </div>
    </>
  );
}

export function Radar() {
  const near = useStore(selectNear);
  const inside = useStore(selectInside);
  const radiusKm = useStore((state) => state.radiusKm);
  const notify = useStore((state) => state.notify);
  const blind = useStore((state) => state.link !== 'live' || isStale(state, 'nws') || isStale(state, 'usgs'));
  const [blocked, setBlocked] = useState(false);

  const toggle = async (on: boolean) => {
    const allowed = on && 'Notification' in window && (await Notification.requestPermission()) === 'granted';
    setBlocked(on && !allowed);
    setState({ notify: allowed });
  };

  return (
    <Card label="Near you">
      <Headline
        sub={
          inside
            ? `You're inside a ${inside.title.toLowerCase()}. ${refuge(inside).advice}`
            : blind
              ? "Some of our sources aren't reaching us right now, so this may not be everything."
              : near.length > 0
                ? `The closest is ${placeOf(near[0].event)}.`
                : 'No quakes in the last 24 hours, and no alerts. Tornado and tsunami alerts cover the United States only.'
        }
      >
        {inside ? refuge(inside).title : near.length > 0 ? `${count(near.length)} near you` : blind ? "Can't see it all" : 'All quiet here'}
      </Headline>
      <div className="radar">
        <Dial
          mode="knob"
          variant="chrome"
          aria-label={`How far around you to watch, in ${unit.name}`}
          min={25}
          max={600}
          step={5}
          fineStep={5}
          coarseStep={50}
          value={Math.round(radiusKm / unit.km)}
          onValueChange={(value) => setState({ radiusKm: value * unit.km })}
        />
        <div>
          <output>{distance(radiusKm)}</output>
          <p>around you</p>
          <button type="button" className="quiet" onClick={() => setState({ me: null, notify: false })}>Forget my location</button>
        </div>
      </div>
      <label className="notify">
        <Switch variant="chrome" checked={notify} onCheckedChange={toggle} aria-label="Notify me about new events in this area" />
        <span>{blocked ? 'Notifications are blocked in your browser' : 'Notify me while this page is open'}</span>
      </label>
      {near.length > 0 && <Deck items={near} />}
    </Card>
  );
}

import type { Mood } from './store.ts';

export type Theme = 'day' | 'night';

/** The page is one flat colour, and the colour is the news. `band` is the pattern drawn over it. */
export const MOODS: Record<Theme, Record<Mood, { bg: string; band: string }>> = {
  day: {
    calm: { bg: '#8fdcff', band: '#a5e4ff' },
    watch: { bg: '#ffd23f', band: '#ffdd66' },
    warning: { bg: '#ff6a55', band: '#ff806d' },
    quakes: { bg: '#ffae45', band: '#ffbd66' },
    near: { bg: '#c3adff', band: '#d0beff' },
  },
  night: {
    calm: { bg: '#0f2a55', band: '#153463' },
    watch: { bg: '#564600', band: '#665507' },
    warning: { bg: '#7a1420', band: '#8c1d2a' },
    quakes: { bg: '#3d1149', band: '#4b1b59' },
    near: { bg: '#0b4348', band: '#115156' },
  },
};

export const MAP: Record<Theme, Record<'ocean' | 'land' | 'border' | 'road' | 'label' | 'halo' | 'outline', string>> = {
  day: {
    ocean: '#2f8cff', land: '#c8f169', border: '#8ec63a', road: '#ffffff', label: '#16231c', halo: '#e4f9b4', outline: '#ffffff',
  },
  night: {
    ocean: '#1746a8', land: '#2f9468', border: '#1f7350', road: '#58b88c', label: '#f2fff8', halo: '#1c6b49', outline: '#f4f1ff',
  },
};

export const HAZARD = { tornado: '#e5204b', earthquake: '#ff7a1a', tsunami: '#4330e0' } as const;

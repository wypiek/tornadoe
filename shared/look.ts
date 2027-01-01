/** The state of the world as one word. It picks the page's colour. */
export type Mood = 'calm' | 'watch' | 'warning' | 'quakes' | 'near';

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

/** The pattern over the colour: rings while the ground shakes, a spiral while tornadoes are about. */
export const PATTERN: Record<Mood, { spiral: number; strength: number }> = {
  calm: { spiral: 0, strength: 0 },
  watch: { spiral: 1, strength: 0.7 },
  warning: { spiral: 1, strength: 1 },
  quakes: { spiral: 0, strength: 1 },
  near: { spiral: 0, strength: 1 },
};

// The stickers, in a box of 64 by 68.

/** x, y and width of each band of the funnel, top to bottom. Each is 8 tall. */
export const FUNNEL = [[8, 9, 48], [14, 20.5, 37], [17, 32, 25], [25, 43.5, 15], [29, 55, 8]] as const;
export const WAVE = 'M5 50V37C9 20 23 8 41 11c11 2 17 9 18 17-5-5-12-6-17-3-6 4-5 12 1 15 4 2 10 2 16 0v10z';

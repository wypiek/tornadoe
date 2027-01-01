// Prints the paper faces of the instruments: node art/faces.ts
// One unit on a model is 1000 pixels here. Angles start at twelve o'clock and run clockwise.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { HAZARD } from '../shared/look.ts';

const SIZE = 2400;
const INK = '#1b1720';
const PAPER = '#f5e3c3';
const fonts = join(dirname(createRequire(import.meta.url).resolve('@fontsource-variable/geologica/package.json')), 'files');
GlobalFonts.registerFromPath(join(fonts, 'geologica-latin-wght-normal.woff2'), 'Geologica');

type Point = [x: number, y: number];

function face(name: string, draw: (pen: ReturnType<typeof tools>) => void): void {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.setTransform(1000, 0, 0, 1000, SIZE / 2, SIZE / 2);
  draw(tools(ctx));
  writeFileSync(join(import.meta.dirname, 'faces', `${name}.png`), canvas.toBuffer('image/png'));
}

function tools(ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>) {
  const at = (radius: number, angle: number, [x, y]: Point = [0, 0]): Point =>
    [x + radius * Math.sin((angle * Math.PI) / 180), y - radius * Math.cos((angle * Math.PI) / 180)];
  return {
    at,
    line(from: Point, to: Point, width: number, color = INK, cap: 'butt' | 'round' = 'butt') {
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.lineTo(...to);
      Object.assign(ctx, { strokeStyle: color, lineWidth: width, lineCap: cap });
      ctx.stroke();
    },
    arc([x, y]: Point, radius: number, from: number, to: number, width: number, color = INK) {
      ctx.beginPath();
      ctx.arc(x, y, radius, ((from - 90) * Math.PI) / 180, ((to - 90) * Math.PI) / 180);
      Object.assign(ctx, { strokeStyle: color, lineWidth: width, lineCap: 'butt' });
      ctx.stroke();
    },
    // Type is set in pixels, because small sizes get rounded.
    text([x, y]: Point, words: string | number, size: number, weight = 700, spacing = -0.03) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(0.001, 0.001);
      ctx.font = `${weight} ${size * 1000}px Geologica`;
      ctx.letterSpacing = `${size * 1000 * spacing}px`;
      ctx.textAlign = 'center';
      ctx.fillStyle = INK;
      ctx.fillText(String(words), 0, size * 360);
      ctx.restore();
    },
  };
}

mkdirSync(join(import.meta.dirname, 'faces'), { recursive: true });

face('meter', ({ at, line, arc, text }) => {
  const pivot: Point = [0, 0.62];
  const turn = (magnitude: number) => -50 + (magnitude / 9) * 100;
  arc(pivot, 0.9, turn(6), turn(9), 0.085, HAZARD.earthquake);
  arc(pivot, 0.952, turn(0) - 0.5, turn(9) + 0.5, 0.018);
  for (let half = 0; half <= 18; half++) {
    line(at(0.952, turn(half / 2), pivot), at(half % 2 ? 1 : 1.04, turn(half / 2), pivot), half % 2 ? 0.014 : 0.028);
  }
  for (let whole = 0; whole <= 9; whole++) text(at(1.145, turn(whole), pivot), whole, 0.165);
  [1, 0.78, 0.56, 0.34].forEach((width, i) =>
    line([-width * 0.075, -0.06 + i * 0.0405], [width * 0.075, -0.06 + i * 0.0405], 0.0225, HAZARD.tornado, 'round'));
  text([0, 0.2], 'MAGNITUDE', 0.07, 500, 0.08);
});

// A timer runs back to zero, so its numbers go round the other way.
for (const [name, step, marks] of [['minutes', 5, 60], ['hours', 1, 48]] as const) {
  face(name, ({ at, line, text }) => {
    for (let i = 0; i < marks; i++) {
      const long = i % (marks / 12) === 0;
      line(at(0.8, (-i * 360) / marks), at(long ? 0.715 : 0.755, (-i * 360) / marks), long ? 0.03 : 0.013);
    }
    for (let i = 0; i < 12; i++) text(at(0.6, -i * 30), i * step, 0.145);
  });
}

face('plate', ({ at, line }) => {
  for (let miles = 25; miles <= 600; miles += 25) {
    const turn = -135 + ((miles - 25) / 575) * 270;
    const long = miles === 25 || miles % 100 === 0;
    line(at(0.745, turn), at(long ? 0.84 : 0.8, turn), long ? 0.034 : 0.016);
  }
});

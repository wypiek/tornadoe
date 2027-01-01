import type { Theme } from './palette.ts';
import { MOODS } from './palette.ts';
import type { Mood } from './store.ts';

/**
 * The flat colour behind the planet, with one pattern that says what is going on: rings run
 * outwards while the ground shakes, and wind up into a turning spiral while tornadoes are about.
 */
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize, uCentre;
uniform float uRadius, uTime, uSpiral, uStrength, uLine;
uniform vec3 uBg, uBand, uRim;
out vec4 color;

float stripe(float x, float soft) {
  float d = abs(fract(x) - .5);
  return smoothstep(.25 - soft, .25 + soft, d);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) - uCentre;
  float r = max(length(p), 1.);
  float turn = atan(p.y, p.x) / 6.2831853;
  float reach = log(r / uRadius);
  float rings = stripe(reach * 3.2 - uTime * .22, 3.2 / r);
  float spiral = stripe(turn * 5. - reach * 1.9 + uTime * .16, 2.4 / r);
  vec3 c = mix(uBg, uBand, mix(rings, spiral, uSpiral) * uStrength);

  float edge = r - uRadius;
  // A cut-out's shadow: hard, and a little below.
  c *= 1. - .13 * smoothstep(1., -1., length(p - vec2(0., uLine * 1.7)) - uRadius - uLine);
  c = mix(uRim, c, smoothstep(uLine - 1., uLine + .5, edge));
  color = vec4(c, 1.);
}`;

const VERTEX = `#version 300 es
in vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }`;

const LOOK: Record<Mood, { spiral: number; strength: number }> = {
  calm: { spiral: 0, strength: 0 },
  watch: { spiral: 1, strength: 0.7 },
  warning: { spiral: 1, strength: 1 },
  quakes: { spiral: 0, strength: 1 },
  near: { spiral: 0, strength: 1 },
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export interface Backdrop {
  /** Where the planet is on screen, in CSS pixels. */
  planet: (x: number, y: number, radius: number) => void;
  mood: (mood: Mood, theme: Theme, rim: string) => void;
  destroy: () => void;
}

export function createBackdrop(canvas: HTMLCanvasElement): Backdrop | null {
  // The glass reads this canvas between frames, so its picture has to last.
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'at');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    size: at('uSize'), centre: at('uCentre'), radius: at('uRadius'), time: at('uTime'), spiral: at('uSpiral'),
    strength: at('uStrength'), line: at('uLine'), bg: at('uBg'), band: at('uBand'), rim: at('uRim'),
  };

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let planet = { x: innerWidth / 2, y: innerHeight / 2, radius: 1 };
  let target = { spiral: 0, strength: 0, bg: [0, 0, 0], band: [0, 0, 0], rim: [1, 1, 1] };
  let shown: typeof target | null = null;
  let time = 0;
  let before = performance.now();
  let frame = 0;

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - before) / 1000);
    before = now;
    if (!shown) return;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt * 3.2);
    const towards = (from: number, to: number) => from + (to - from) * ease;
    shown = {
      spiral: towards(shown.spiral, target.spiral),
      strength: towards(shown.strength, target.strength),
      bg: shown.bg.map((value, i) => towards(value, target.bg[i])),
      band: shown.band.map((value, i) => towards(value, target.band[i])),
      rim: shown.rim.map((value, i) => towards(value, target.rim[i])),
    };
    if (!still.matches) time += dt;

    const dpr = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uniforms.size, w, h);
    gl.uniform2f(uniforms.centre, planet.x * dpr, planet.y * dpr);
    gl.uniform1f(uniforms.radius, planet.radius * dpr);
    gl.uniform1f(uniforms.line, 7 * dpr);
    gl.uniform1f(uniforms.time, time);
    gl.uniform1f(uniforms.spiral, shown.spiral);
    gl.uniform1f(uniforms.strength, shown.strength);
    gl.uniform3fv(uniforms.bg, shown.bg);
    gl.uniform3fv(uniforms.band, shown.band);
    gl.uniform3fv(uniforms.rim, shown.rim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  frame = requestAnimationFrame(draw);

  return {
    planet: (x, y, radius) => {
      planet = { x, y, radius };
    },
    mood: (mood, theme, rim) => {
      const { bg, band } = MOODS[theme][mood];
      target = { ...LOOK[mood], bg: rgb(bg), band: rgb(band), rim: rgb(rim) };
      shown ??= target;
    },
    destroy: () => cancelAnimationFrame(frame),
  };
}

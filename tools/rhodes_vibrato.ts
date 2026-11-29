/**
 * Round 6 probe: is the Rhodes vibrato a constant-power pan?
 *
 * Renders the same note twice through the real EngineHost — once with the
 * panel depth at 0 (the Stage piano, no LFO) and once at the requested depth —
 * and compares them window by window. Dividing out the depth-0 render removes
 * the note's decay, the analog drift and the rail sag, all of which are
 * identical in both renders, so what is left is the pan law itself:
 *
 *   * (L^2 + R^2) / (L^2 + R^2)_dry  must stay flat: the note never loses
 *     power while the image moves (dB spread over the sweep);
 *   * L/R must swing by the depth, and the swing must grow with it.
 *
 *   bun tools/rhodes_vibrato.ts
 */
import { EngineHost } from '../src/audio/engines/host';
import { PRESETS } from '../src/state/presets';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

function render(depth: number, note: number, seconds: number) {
  const params = defaultParams();
  params['rhodes.tremolo_depth'] = depth;
  const host = new EngineHost(SR);
  host.setInstrument('rhodes');
  host.setParams(params, {
    clavPickupMode: 'A+B',
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: false, phaserOn: false, compOn: false },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
  });
  const preL = new Float32Array(BLOCK);
  const preR = new Float32Array(BLOCK);
  for (let i = 0; i < 8; i++) host.render(preL, preR, BLOCK);
  host.noteOn(note, 95);
  const total = Math.round(SR * seconds);
  const l = new Float32Array(total);
  const r = new Float32Array(total);
  for (let pos = 0; pos < total; pos += BLOCK) {
    const n = Math.min(BLOCK, total - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }
  return { l, r };
}

/** RMS in sliding 20 ms windows, 5 ms hop. */
function windows(l: Float32Array, r: Float32Array) {
  const win = Math.round(0.02 * SR);
  const hop = Math.round(0.005 * SR);
  const out: { t: number; ls: number; rs: number; sum: number }[] = [];
  for (let i = 0; i + win < l.length; i += hop) {
    let sl = 0;
    let sr = 0;
    for (let k = 0; k < win; k++) {
      sl += l[i + k] * l[i + k];
      sr += r[i + k] * r[i + k];
    }
    out.push({ t: i / SR, ls: sl / win, rs: sr / win, sum: (sl + sr) / win });
  }
  return out;
}

const db = (x: number) => 10 * Math.log10(Math.max(1e-20, x));

const NOTE = 60;
const SECONDS = 2.5;
const dry = render(0, NOTE, SECONDS);
const dryWin = windows(dry.l, dry.r);

console.log(`Rhodes vibrato pan law — note ${NOTE}, ${SECONDS} s, 20 ms windows\n`);
console.log('| depth | (L²+R²) vs dry (dB) min / max / spread | L/R (dB) min / max / swing | plateau |');
console.log('|---|---|---|---|');

for (const depth of [0, 25, 48, 75, 100]) {
  const v = render(depth, NOTE, SECONDS);
  const w = windows(v.l, v.r);
  let lo = Infinity;
  let hi = -Infinity;
  let lrLo = Infinity;
  let lrHi = -Infinity;
  const ratios: number[] = [];
  for (let i = 0; i < w.length; i++) {
    // Skip the first 100 ms: the attack is not a steady pan sweep yet.
    if (w[i].t < 0.1) continue;
    const norm = db(w[i].sum / Math.max(1e-20, dryWin[i].sum));
    lo = Math.min(lo, norm);
    hi = Math.max(hi, norm);
    const ratio = db(w[i].ls / Math.max(1e-20, w[i].rs));
    lrLo = Math.min(lrLo, ratio);
    lrHi = Math.max(lrHi, ratio);
    ratios.push(ratio);
  }
  // Fraction of the sweep spent within 3 dB of either extreme: a trapezoid
  // dwells there, a sine only passes through.
  const atExtreme = ratios.filter((x) => x > lrHi - 3 || x < lrLo + 3).length / ratios.length;
  console.log(
    `| ${depth} | ${lo.toFixed(2)} / ${hi.toFixed(2)} / ${(hi - lo).toFixed(2)} | ` +
      `${lrLo.toFixed(2)} / ${lrHi.toFixed(2)} / ${(lrHi - lrLo).toFixed(2)} | ` +
      `${(100 * atExtreme).toFixed(0)}% |`
  );
}

// LFO shape: the L/R trajectory of the 100% case, 20 ms grid over one period.
const fast = render(100, NOTE, SECONDS);
const fw = windows(fast.l, fast.r);
const depthRate = (() => {
  // Rate is mapped in the engine; re-derive it here for the printout only.
  const p = defaultParams();
  const norm = (p['rhodes.tremolo_rate'] - 0.5) / (12 - 0.5);
  return 0.4 + norm * 8.6;
})();
console.log(`\nL/R trajectory at depth 100, rate control ${defaultParams()['rhodes.tremolo_rate']} Hz -> ${depthRate.toFixed(2)} Hz physical:`);
const period = 1 / depthRate;
const start = 0.5;
const line: string[] = [];
for (let k = 0; k < 16; k++) {
  const t = start + (k / 16) * period;
  const idx = fw.findIndex((x) => x.t >= t);
  if (idx < 0) break;
  line.push(db(fw[idx].ls / Math.max(1e-20, fw[idx].rs)).toFixed(1));
}
console.log(`ratio dB: ${line.join(' ')}`);

// The two preset-level modes: Stage must be mono (L == R), Suitcase must pan.
const presetByName = new Map(PRESETS.map((p) => [p.id, p]));
for (const id of ['rhodes-stage-73', 'rhodes-73-suitcase']) {
  const preset = presetByName.get(id);
  if (!preset) continue;
  const params = { ...defaultParams(), ...preset.params };
  const host = new EngineHost(SR);
  host.setInstrument('rhodes');
  host.setParams(params, {});
  host.noteOn(NOTE, 95);
  const n = Math.round(SR * 1.2);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let pos = 0; pos < n; pos += BLOCK) host.render(l.subarray(pos, pos + BLOCK), r.subarray(pos, pos + BLOCK), BLOCK);
  let maxDiff = 0;
  let lo = Infinity;
  let hi = -Infinity;
  const w = windows(l, r);
  for (let i = 0; i < l.length; i++) maxDiff = Math.max(maxDiff, Math.abs(l[i] - r[i]));
  for (const x of w) {
    if (x.t < 0.1 || x.ls < 1e-9 || x.rs < 1e-9) continue;
    const ratio = db(x.ls / x.rs);
    lo = Math.min(lo, ratio);
    hi = Math.max(hi, ratio);
  }
  console.log(
    `preset ${id}: depth ${preset.params['rhodes.tremolo_depth']}, max|L-R| ${maxDiff.toExponential(2)}, ` +
      `L/R swing ${(hi - lo).toFixed(2)} dB`
  );
}

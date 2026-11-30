/**
 * Offline single-note renderer for the reference-match study.
 *
 * Renders one note per file through the real EngineHost (the same code the
 * AudioWorklet runs) at a fixed length, so it can be compared like-for-like
 * with a reference recording built by tools/build_refs.py.
 *
 *   bun tools/render_note.ts --engine piano --note 60 --velocity 95 \
 *       --seconds 4 --out tools/out/synth/piano_n60_v95.wav
 *   bun tools/render_note.ts --all --out-dir tools/out/synth
 *
 * Method notes:
 *   * the key is held for the whole file (no noteOff): the reference samples
 *     are a struck-and-held note, and a damper release would truncate the
 *     decay we are trying to measure;
 *   * tremolo depth is forced to 0. The Rhodes/Wurlitzer references are direct
 *     recordings with no LFO; a 4-6 Hz amplitude modulation would corrupt every
 *     per-partial T60. Everything else stays at the preset defaults.
 *   * output is 32-bit float: the engine hiss sits around -100 dBFS and a
 *     16-bit write would quantise it away.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EngineHost } from '../src/audio/engines/host';
import { InstrumentId } from '../src/bridge/types';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;
const ROOT = process.cwd();

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  // Measurement conditions, not sound design: no LFO on the decay measurements.
  out['rhodes.tremolo_depth'] = 0;
  out['wurli.tremolo_depth'] = 0;
  return out;
}

function writeWavFloat32(path: string, l: Float32Array, r: Float32Array) {
  const frames = l.length;
  const buffer = Buffer.alloc(44 + frames * 8);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20); // IEEE float
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * 8, 28);
  buffer.writeUInt16LE(8, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 8, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    buffer.writeFloatLE(l[i], o);
    buffer.writeFloatLE(r[i], o + 4);
    o += 8;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
}

function renderNote(
  engine: InstrumentId,
  note: number,
  velocity: number,
  seconds: number,
  params: Record<string, number>,
  pickupMode: 'A' | 'B' | 'A+B' | 'A-B' = 'A+B',
  dry = false,
) {
  const host = new EngineHost(SR);
  host.setInstrument(engine);
  host.setParams(params, {
    clavPickupMode: pickupMode,
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: false, phaserOn: false, compOn: false },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
    measurementMode: dry,
  });
  host.setMeasurementMode(dry);
  // Settle the control-rate state before the strike.
  const pre = new Float32Array(BLOCK);
  const pre2 = new Float32Array(BLOCK);
  for (let i = 0; i < 8; i++) host.render(pre, pre2, BLOCK);

  host.noteOn(note, velocity);
  const total = Math.round(SR * seconds);
  const l = new Float32Array(total);
  const r = new Float32Array(total);
  for (let pos = 0; pos < total; pos += BLOCK) {
    const n = Math.min(BLOCK, total - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }
  return { l, r };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const ENGINE_IDS: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];
const STUDY_ENGINES: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer'];
const STUDY_NOTES = [48, 55, 60, 67];
const STUDY_VELOCITIES = [45, 95];
const PLAN_NOTES = [48, 55, 60, 67, 72];
const PLAN_VELOCITIES = [32, 64, 96, 127];

const params = defaultParams();
// Optional overrides for experiments: --set piano.hammer_hardness=70
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] !== '--set') continue;
  const [k, v] = (process.argv[i + 1] ?? '').split('=');
  if (k) params[k] = Number(v);
}

const seconds = Number(arg('seconds') ?? 4.0);
const dry = process.argv.includes('--dry') || process.argv.includes('--measurement');
const pickupMode = (arg('pickup-mode') ?? 'A+B') as 'A' | 'B' | 'A+B' | 'A-B';

function parseNumList(name: string, fallback: number[]): number[] {
  const raw = arg(name);
  if (!raw) return fallback;
  return raw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
}

if (process.argv.includes('--all') || process.argv.includes('--matrix')) {
  const outDir = arg('out-dir') ?? join(ROOT, 'tools', 'out', 'synth');
  const only = arg('engines');
  const engines = only
    ? (only.split(',').map((s) => s.trim()) as InstrumentId[])
    : (process.argv.includes('--matrix') ? ['piano', 'rhodes', 'wurlitzer', 'clavinet'] as InstrumentId[] : STUDY_ENGINES);
  const notes = parseNumList('notes', process.argv.includes('--matrix') ? PLAN_NOTES : STUDY_NOTES);
  const velocities = parseNumList('vels', process.argv.includes('--matrix') ? PLAN_VELOCITIES : STUDY_VELOCITIES);
  const manifest: Array<Record<string, unknown>> = [];
  for (const engine of engines) {
    if (!ENGINE_IDS.includes(engine)) throw new Error(`unknown engine ${engine}`);
    for (const note of notes) {
      for (const velocity of velocities) {
        const { l, r } = renderNote(engine, note, velocity, seconds, params, pickupMode, dry);
        const file = join(outDir, `${engine}_n${note}_v${velocity}.wav`);
        writeWavFloat32(file, l, r);
        let peak = 0;
        let nan = 0;
        for (let i = 0; i < l.length; i++) {
          const a = Math.abs(l[i]);
          const b = Math.abs(r[i]);
          if (!Number.isFinite(a) || !Number.isFinite(b)) nan++;
          if (a > peak) peak = a;
          if (b > peak) peak = b;
        }
        const row = { engine, note, velocity, seconds, dry, pickupMode, file, peak, nan };
        manifest.push(row);
        console.log(`${file}  peak ${peak.toFixed(3)}${nan ? ` nan ${nan}` : ''}`);
      }
    }
  }
  const manifestPath = arg('manifest') ?? join(outDir, 'manifest.json');
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify({ sr: SR, seconds, dry, pickupMode, rows: manifest }, null, 2));
  console.log(`wrote ${manifestPath}`);
} else {
  const engine = (arg('engine') ?? 'piano') as InstrumentId;
  if (!ENGINE_IDS.includes(engine)) throw new Error(`unknown engine ${engine}`);
  const note = Number(arg('note') ?? 60);
  const velocity = Number(arg('velocity') ?? 95);
  const { l, r } = renderNote(engine, note, velocity, seconds, params, pickupMode, dry);
  const out = arg('out') ?? join(ROOT, 'tools', 'out', `${engine}-n${note}-v${velocity}.wav`);
  writeWavFloat32(out, l, r);
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  console.log(`${out}  peak ${peak.toFixed(3)}${dry ? ' dry' : ''}`);
}

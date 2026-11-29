/**
 * Round 6 follow-up probe: which single tone tab should be the default?
 *
 * The researched tone stack maps Medium to a 2nd-order low-pass at 1.1 kHz.
 * Stacking it with Treble and Brilliant was the round-6 default, and it left
 * the instrument dull (attack/body centroid ~455-535 Hz against a reference of
 * 1318-1736 / 1140-1518). The D6 has four rockers and no "all off" position;
 * players use one. This renders the reference cells for the old stack and for
 * each bright tab alone, so `tools/clav_tone_switch.py` can pick one on
 * measure.py alone.
 *
 *   bun tools/clav_tone_switch.ts
 *   python tools/clav_tone_switch.py
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EngineHost } from '../src/audio/engines/host';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;
const OUT = join(process.cwd(), 'tools', 'out', 'tone');
const NOTES = [48, 60, 67];
const VELOCITY = 45;

type Switches = { soft: boolean; medium: boolean; treble: boolean; brilliant: boolean };

const STATES: Array<{ name: string; switches: Switches }> = [
  { name: 'stack', switches: { soft: false, medium: true, treble: true, brilliant: true } },
  { name: 'brilliant', switches: { soft: false, medium: false, treble: false, brilliant: true } },
  { name: 'treble', switches: { soft: false, medium: false, treble: true, brilliant: false } },
  { name: 'soft', switches: { soft: true, medium: false, treble: false, brilliant: false } },
];

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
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
  buffer.writeUInt16LE(3, 20);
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
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path, buffer);
}

for (const state of STATES) {
  for (const note of NOTES) {
    const host = new EngineHost(SR);
    host.setInstrument('clavinet');
    host.setParams(defaultParams(), {
      clavPickupMode: 'A+B',
      clavToneSwitches: state.switches,
      clavPedals: { wahOn: false, phaserOn: false, compOn: false },
      bellFamily: 'church',
      bellMallet: 'iron_clapper',
      tierceMode: 'minor',
    });
    host.noteOn(note, VELOCITY);
    const frames = Math.round(SR * 4);
    const l = new Float32Array(frames);
    const r = new Float32Array(frames);
    for (let pos = 0; pos < frames; pos += BLOCK) {
      const n = Math.min(BLOCK, frames - pos);
      host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
    }
    writeWavFloat32(join(OUT, `clavinet_n${note}_v${VELOCITY}_${state.name}.wav`), l, r);
  }
}
console.log(`wrote ${STATES.length * NOTES.length} files to ${OUT}`);

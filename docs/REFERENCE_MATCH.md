# Reference match: fitting the resonance models to recordings

Measurement-driven tuning of the three struck-string/re-reed engines (`piano`,
`rhodes`, `wurlitzer`) against real recordings. Every measurement below comes
from `analog/tools/measure.py`, run identically on both sides of a comparison.
The per-cell tables in the generated section are produced from the JSON in
`tools/out/` by `tools/ref_report.py` and spliced in by
`tools/update_match_doc.py` — no per-cell number is typed by hand.

Tool versions used (frozen for the whole study):

| file | sha256 (first 16) |
|---|---|
| `analog/tools/measure.py` | `b2bb9f22fba963cf` |
| `analog/tools/sfz_map.py` | `f01f5810a0c1dd8f` |

Round 5 added reference builders, fits and probes around that frozen tool — 
`build_refs.py --variant rhodes3d`, `build_clav_refs.py`, `fit_rhodes.py`,
`fit_clav.py`, `piano_b_confidence.py`, `r5_report.py`, `to_before_clav.py` — and
gave `ref_compare.py` three options (`--engines`, `--trust-decay`,
`--f0-anchor ladder`). No estimator maths changed: every number in round 5 comes
from `measure.py` unchanged.

The estimator maths is unchanged since the joint f0/B fit (`64a63dd2`); the
later `measure.py` revision only changed table formatting, and `sfz_map.py`
gained per-region `<group>` (velocity-layer) inheritance, which is what
`tools/build_refs.py` already did internally.

`measure.py` was corrected during the study: B is now fitted **jointly** with f0
(linear regression of `f_n²/n²` on `n²`), where it previously used a fixed
autocorrelation f0 that leaked a `−delta/n²` bias into B and could flip its
sign. All numbers below were re-measured with the corrected tool; the section
"Estimator correction" says what it changed and what survived.

## Headline

| metric (log-ratio error, lower is better) | before | after |
|---|---|---|
| inharmonicity B, 8 piano cells | 0.873 | **0.512** |
| B, held-out note 67 | 0.723 | **0.154** |
| velocity brightness slope, 12 cells | 0.397 | **0.148** |
| composite (all engines) | 0.484 | **0.209** |
| held-out-note composite (all engines) | 0.366 | **0.176** |
| per-partial T60 cells with a measurable pair | 0 of 24 | **12 of 24** |
| per-partial T60 error, piano | not measurable | 0.390 |
| per-partial T60 error, wurlitzer | not measurable | **0.198** |

Round 5 adds the rows the first four rounds could not fill, all against references
that were not available before:

| round-5 metric | before round 5 | after round 5 |
|---|---|---|
| per-partial T60 error, rhodes (unlooped reference) | 1.159 (not measurable at all on the looped set) | **0.240** |
| piano B error, resolved reference | 0.150 | **0.049** |
| per-partial T60 error, clavinet | 1.282 (no reference existed) | **0.364** |

### Round 4: the Wurlitzer's per-partial decay

The Wurlitzer was the one measured failure left after round 3: its harmonics
decayed as `T60_1/k` while the reference's harmonics 3-11 all decay in 1.3-4.6 s
with almost no dependence on harmonic number (error 0.958). Round 4 replaces the
harmonic generator with a harmonic modal bank plus the published cantilever mode
set, and drives the capacitive pickup from that bank. Wurlitzer T60 error
0.958 → **0.198** (coverage 5 → 7 cells), brightness 0.419 → **0.153**,
composite 0.688 → **0.175**; the all-engine composite goes 0.380 → **0.209** and
the held-out-note composite 0.244 → **0.176**. Details in "What changed" and
"What could not be matched".

### Round 5: the three open questions

Round 5 closes the three things this study had left marked "not measurable" or
"not matched". Each was reopened with a new reference or a new analysis, not with
a re-tune against the old numbers.

**1. The Rhodes decay was never validated, because the reference is looped.**
`jRhodes3c` holds its amplitude after the loop point, so `measure.py` could
never report a T60 on it. `jRhodes3d` is the *unlooped* full-length sibling of
the same instrument (mono, no velocity crossfade), so it was cloned and built as
a second reference set (`tools/build_refs.py --variant rhodes3d`,
`tools/out/ref_rhodes3d/`). That exposed a bigger problem than the law itself:
with the tine's real (20 s) decay in place, the engine's tine→tonebar coupling
turned out to be an unconditional feedback loop. Its loop gain was
`coupling × Q` ≈ 2300, so it grew its own pole and the loudest partial of a C3
note was **1.7 × f0** (169 Hz at one end of the spring-position control, 258 Hz
at the other), with the note itself 9 dB underneath. The reference has no such
mode: its fundamental sits 7-9 dB *above* everything. Normalising the coupling
by the modal gain (`2(1-r)`, i.e. 1/Q) bounds the loop gain below 1 and the
spectrum becomes a harmonic series again. Two further measured corrections fell
out of the same measurement: the 6.267× cantilever mode is 52-67 dB under the
fundamental in the recording (the model had it at −13 dB, which made the
spectrum a sideband family around 6.267 f0), and the 24 s fundamental needs a
one-shot reference to be seen at all.

**2. Piano B is resolvable; the layers never actually disagreed.** The two
velocity layers looked 6× apart at C3 and one cell even read a negative B. That
is not a property of the instrument, and it is not a property of the layer
either: it is measure.py's partial picker. Its −50 dB floor keeps noise peaks,
and the joint f0/B fit is an *unweighted* least-squares line, so four or five
random peaks destroy it. The cells where it failed are exactly the ones whose
fit r² collapses to 0.015/0.045/0.070 (C3/PP, C4/MF, G4/MF). Re-running the same
fit with 3σ outlier clipping resolves 7 of 8 cells (r² 0.991-0.9995, B/SE 36-135,
leave-one-out spread under 1%), and the two layers then agree to 0.7-11%. The
guess that a weak 2nd partial at high velocity was to blame is wrong: at C4/MF
the 2nd partial is the *strongest* in the cell. B is therefore resolvable, the
stiffness scale was refit on the resolved subset, and the model's B error against
the resolved reference falls from 0.150 to **0.049**.

**3. The Clavinet had no reference; it does now.** "Harpsi and Clavi section GM"
(CC BY 3.0, musical-artifacts.com/artifacts/2775) contains real Hohner Clavinet
samples — not a synth — as 1.0-1.4 s one-shots with only a 6-18 ms tail loop, so
a T60 can be read from the pre-loop decay. The engine's decay was 1.6-2× too fast
and fell 6× across partials at G4 where the reference is flat to 1.6×; the
cause was the string's linear-interpolated fractional read, whose per-trip loss
scales with f0. A cubic (Lagrange) interpolated read plus the fitted law brings
the T60 error from 1.282 to **0.364**. The set has one velocity layer, so the
velocity→brightness law is still unmeasurable and no claim is made about it; the
mute-bar control has no varying reference either, so only its default position
is matched. Sources checked and rejected are listed in "What could not be
matched".

<!-- BEGIN ROUND5 TABLES (tools/r5_report.py) -->

### Open 1 - Rhodes: the unlooped reference

| cell | sample | keycentre | play offset | decoded length |
|---|---|---|---|---|
| rhodes 48 v45 | A_050__D3_5.flac | 50 | -2.00 st | 4.00 s |
| rhodes 48 v95 | A_050__D3_3.flac | 50 | -2.00 st | 4.00 s |
| rhodes 55 v45 | A_055__G3_5.flac | 55 | +0.00 st | 4.00 s |
| rhodes 55 v95 | A_055__G3_3.flac | 55 | +0.00 st | 4.00 s |
| rhodes 60 v45 | A_059__B3_5.flac | 59 | +1.00 st | 4.00 s |
| rhodes 60 v95 | A_059__B3_3.flac | 59 | +1.00 st | 4.00 s |
| rhodes 67 v45 | A_065__F4_5.flac | 65 | +2.00 st | 4.00 s |
| rhodes 67 v95 | A_065__F4_3.flac | 65 | +2.00 st | 4.00 s |

Fitted tine law (fit notes 48/55/60, note 67 held out):

`T60_1 = 31.15 s * (f0/130.81)^-0.402 * exp(-0.632 * velocity)`

| cell | ref T60 (s) | model before | model after | err before | err after |
|---|---|---|---|---|---|
| rhodes/48/45 | 4:10.06, 5:4.72, 6:3.57 | 1:5.02, 2:3.72, 3:2.13, 5:1.23, 6:0.62, 8:0.53 | 4:6.11, 5:4.86, 6:3.92, 7:3.40 | 1.548 | 0.207 |
| rhodes/48/95 | 4:2.75, 5:4.29, 7:2.66, 8:3.11, 9:1.78, 10:2.00, 11:2.00, 12:1.55 | 1:5.43, 2:3.93, 3:2.33, 4:1.97, 5:1.54, 6:0.77, 8:0.64, 9:0.60, 10:0.55, 11:0.53, 12:0.47 | 3:6.29, 4:4.75, 5:3.76, 6:3.10, 7:2.71, 8:2.38, 9:2.12 | 1.119 | 0.227 |
| rhodes/55/45 | 3:8.23, 4:5.86 | 1:4.82, 2:2.68, 3:1.90, 4:1.37, 6:0.60, 8:0.52 | 3:6.96, 4:5.22, 5:4.16, 6:3.43, 7:3.26 | 1.458 | 0.142 |
| rhodes/55/95 | 3:4.71, 4:3.64, 5:3.13, 6:3.03, 10:2.03 | 1:5.24, 5:1.42, 6:1.11, 8:0.63, 9:0.57, 11:0.35 | 3:5.63, 4:4.19, 5:3.30, 6:2.74, 7:2.35, 8:2.06, 9:1.84, 10:1.66, 11:1.52 | 0.895 | 0.134 |
| rhodes/60/45 | 2:7.79, 3:5.38, 4:3.72, 5:5.59 | 1:4.68, 2:2.34, 3:1.89, 4:1.36, 5:0.60 | 3:6.28, 4:4.70, 5:3.75, 6:3.13, 7:2.89 | 1.371 | 0.263 |
| rhodes/60/95 | 2:5.10, 3:4.09, 4:3.24, 5:3.43, 6:1.36, 7:2.59 | 1:5.14, 2:2.61, 3:2.16, 4:1.54, 5:1.21, 7:0.52, 8:0.62, 9:0.56, 10:0.51, 11:0.49, 12:0.45 | 3:5.31, 4:3.90, 5:3.08, 6:2.56, 7:2.20, 8:1.94, 9:1.73, 10:1.57, 11:1.44, 12:1.32 | 0.938 | 0.269 |
| rhodes/67/45 | 2:7.27, 3:4.83, 4:2.52 | 1:4.49, 2:2.25, 4:1.23, 5:0.91 | 3:5.45, 4:4.06, 5:3.23, 6:2.71, 7:2.50 | 0.943 | 0.298 |
| rhodes/67/95 | 2:4.74, 3:3.63, 4:2.83, 5:5.53, 6:1.57, 7:2.53 | 1:5.03, 2:2.58, 3:2.16, 4:1.51, 5:0.62, 6:0.56, 7:0.90 | 2:7.40, 3:4.95, 4:3.59, 5:2.84, 6:2.39, 7:2.07, 8:1.84, 9:1.65, 10:1.50, 11:1.37, 12:1.27 | 1.001 | 0.379 |

| metric | before | after |
|---|---|---|
| T60 error, all 8 cells | 1.159 | 0.240 |
| T60 error, fit notes 48/55/60 | 1.222 | 0.207 |
| T60 error, held-out note 67 | 0.972 | 0.338 |
| T60 cells with a measurable pair | 8 | 8 |
| velocity brightness slope | 0.081 | 0.175 |
| f0 ladder error (cents) | 6.79 | 3.69 |

### Open 2 - piano B: can it be resolved?

measure.py's own joint fit (the scored number) and the same fit with 3-sigma outlier clipping:

| cell | layer | B (measure.py) | +-1s | n | r2 | B (clipped) | +-1s | snr | n | r2 | jack | conf | resolved |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| piano/48/45 | PP | 1.69e-05 | 3.6e-05 | 16 | 0.0152 | 1.01e-04 | 2.9e-06 | 35.6 | 13 | 0.9914 | 0.009 | 0.97 | yes |
| piano/48/95 | MF | 1.04e-04 | 6.9e-06 | 16 | 0.9413 | 1.12e-04 | 1.7e-06 | 65.3 | 13 | 0.9974 | 0.006 | 0.98 | yes |
| piano/55/45 | PP | 1.81e-04 | 6.6e-06 | 15 | 0.9831 | 1.90e-04 | 1.9e-06 | 102.5 | 12 | 0.9990 | 0.002 | 1.00 | yes |
| piano/55/95 | MF | 1.88e-04 | 6.4e-06 | 16 | 0.9839 | 1.96e-04 | 2.4e-06 | 82.9 | 13 | 0.9984 | 0.003 | 0.99 | yes |
| piano/60/45 | PP | 2.84e-04 | 4.3e-06 | 9 | 0.9984 | 2.84e-04 | 4.3e-06 | 66.1 | 9 | 0.9984 | 0.005 | 0.99 | yes |
| piano/60/95 | MF | 7.45e-05 | 9.2e-05 | 16 | 0.0451 | 2.91e-04 | 2.2e-06 | 135.3 | 14 | 0.9993 | 0.002 | 0.99 | yes |
| piano/67/45 | PP | 6.16e-04 | 5.6e-06 | 8 | 0.9995 | 6.16e-04 | 5.6e-06 | 110.6 | 8 | 0.9995 | 0.003 | 0.99 | yes |
| piano/67/95 | MF | -1.19e-04 | 1.3e-04 | 13 | 0.0701 | -1.19e-04 | 1.3e-04 | 0.9 | 13 | 0.0701 | 0.455 | -0.30 | no |

Layer agreement per note (clipped fits):

| note | B (PP) | B (MF) | difference / sigma | verdict |
|---|---|---|---|---|
| 48 | 1.01e-04 | 1.12e-04 | +3.0 | not resolved |
| 55 | 1.90e-04 | 1.96e-04 | +1.9 | resolved |
| 60 | 2.84e-04 | 2.91e-04 | +1.3 | resolved |
| 67 | 6.16e-04 | -1.19e-04 | -5.6 | not resolved |

Resolved subset refit (fit notes only; note 67 is never used):

| law | value |
|---|---|
| `B = 2.861e-04 * (f0/261.63)^1.383` | fitted on notes [55, 60], both layers (4 cells) |
| held-out 48/45 | measured 1.01e-04, predicted 1.10e-04, \|ln err\| 0.083 |
| held-out 48/95 | measured 1.12e-04, predicted 1.11e-04, \|ln err\| 0.007 |
| held-out 67/45 | measured 6.16e-04, predicted 5.03e-04, \|ln err\| 0.201 |

Model B against the resolved reference (7 cells; the G4/MF cell is not resolvable and is excluded):

| cell | B reference | B model | \|ln err\| |
|---|---|---|---|
| piano/48/45 | 1.01e-04 | 1.12e-04 | 0.093 |
| piano/48/95 | 1.12e-04 | 1.12e-04 | 0.003 |
| piano/55/45 | 1.90e-04 | 1.96e-04 | 0.029 |
| piano/55/95 | 1.96e-04 | 1.95e-04 | 0.004 |
| piano/60/45 | 2.84e-04 | 2.89e-04 | 0.017 |
| piano/60/95 | 2.91e-04 | 2.89e-04 | 0.006 |
| piano/67/45 | 6.16e-04 | 5.08e-04 | 0.193 |
| piano/67/95 | -- | -- | -- |

| metric | value |
|---|---|
| B error against the resolved reference | 0.049 |
| against measure.py's raw reference B (as previously scored) | 0.522 |

### Open 3 - Clavinet: provenance and match

* source: `Harpsi_and_Clavi_GM.sf2` - preset 000-007 Clavinet
* licence: CC BY 3.0 Unported - Harpsi and Clavi section GM by Versilian, arachno, compiled by Mike77154 (musical-artifacts.com/artifacts/2775)
* samples: real Hohner Clavinet zones, one velocity layer, one-shot 1.0-1.4 s (only a 6-18 ms tail loop)

| note | sample | zone keycentre | play offset | source length |
|---|---|---|---|---|
| 48 | Hohner Clavinet E3 | 52 | -4 st | 1.12 s |
| 55 | Hohner Clavinet G3 | 55 | +0 st | 1.10 s |
| 60 | Hohner Clavinet B3 | 59 | +1 st | 1.07 s |
| 67 | Hohner Clavinet A4 | 69 | -2 st | 1.04 s |

Fitted decay law (fit notes 48/55/60, note 67 held out):

`T60 = 5.447 s * (f0/130.81)^-0.960` (no measurable per-partial trend)

| cell | ref T60 (s) | model before | model after | err before | err after |
|---|---|---|---|---|---|
| clavinet/48/45 | 11:5.44 | 1:1.78, 2:1.77, 3:1.71, 4:1.74, 5:1.71, 6:1.68, 7:1.63, 8:1.50, 9:1.62, 10:1.55, 11:1.50, 12:1.45 | 1:6.02, 2:5.97, 3:5.16, 4:6.01, 5:6.01, 6:5.99, 7:5.98, 8:5.25, 9:5.89, 10:5.81, 11:5.21, 12:4.68 | -- | -- |
| clavinet/55/45 | 4:3.36, 11:4.22, 12:3.69 | 1:1.76, 2:1.72, 3:1.60, 4:1.60, 5:1.52, 6:1.42, 7:1.31, 8:1.14, 9:1.21, 10:1.10, 11:1.00, 12:0.92 | 1:3.93, 2:3.90, 3:3.52, 4:3.88, 5:3.84, 6:3.79, 7:3.69, 8:3.41, 9:3.43, 10:3.30, 11:3.06, 12:2.94 | 1.188 | 0.231 |
| clavinet/60/45 | 7:3.43, 8:2.11, 9:2.00, 10:3.16, 11:2.57, 12:2.80 | 1:1.75, 2:1.69, 3:1.54, 4:1.52, 5:1.41, 6:1.29, 7:1.17, 8:1.00, 9:1.02, 10:0.87, 11:0.80, 12:0.73 | 1:2.93, 2:2.90, 3:2.69, 4:2.82, 5:2.76, 6:2.68, 7:2.57, 8:2.41, 9:2.33, 10:2.23, 11:2.10, 12:1.98 | 1.049 | 0.244 |
| clavinet/67/45 | 4:3.37, 5:3.11, 6:2.70, 7:2.49, 8:1.44, 9:2.92, 10:2.51, 11:2.16 | 1:1.67, 2:1.45, 3:1.12, 4:0.97, 5:0.77, 6:0.62, 7:0.50, 8:0.40, 9:0.42, 10:0.35, 11:0.31, 12:0.28 | 1:1.97, 2:1.93, 3:1.77, 4:1.80, 5:1.70, 6:1.59, 7:1.46, 8:1.29, 9:1.22, 10:1.08, 11:0.95, 12:0.86 | 1.609 | 0.618 |

| metric | before | after |
|---|---|---|
| T60 error, cells with >=2 matched partials | 1.282 | 0.364 |
| T60 coverage | 3 | 3 |
| velocity brightness | not measurable (one layer) | not measurable |

<!-- END ROUND5 TABLES -->



### Estimator correction: does the improvement survive?

**Yes — but the mean B figure is much weaker than first reported, and it is now
carried by two reference cells rather than by a uniform match.**

*Round 5 note:* the "two layers disagree by up to 6×" finding below is an
artefact of measure.py's partial picker and is resolved in Open 2: with the fit's
outliers clipped, the same cells agree to 0.7-11% and the law was refit. The
paragraphs here are kept because they record what the *raw* estimator did.

The first pass scored B with a ladder estimator of my own that anchored f0 at
the measured partial 1. Against that, the piano error fell 0.718 → 0.057. With
the corrected joint fit in `measure.py` the same renders score **0.873 → 0.512**
(a 41% reduction instead of 92%), while the **held-out note still improves 79%**
(0.723 → 0.154). The corrected estimator changed the *reference* more than the
model: the reference's B at C4 is 2.84e-4 (not ~0), and its two velocity layers
disagree by up to 6x (table in the generated section). Two cells dominate the
residual — C3/vel45, where the reference reads 1.69e-5 against the model's
8.0e-5, and C4/vel95, where the reference reads 7.45e-5 against 3.19e-4 — and
both are cells where the reference contradicts its own other velocity layer.

What does *not* depend on the estimator, and survives unchanged:

* the velocity→brightness slope (0.397 → 0.148) — a ratio of two centroids;
* the fact that per-partial decay became measurable at all (0 → 12 cells);
* the direction and shape of the B law: the corrected data fit p = 1.92 against
  the assumed exponent 2 (its absolute scale is not confirmed at C3).

No refit was made (details at the end of "What changed").

## Reference set

One recording per engine × note × velocity, decoded through the SFZ mapping the
sampler would use (nearest keycentre region, with `<group>` level
`lovel`/`hivel` inheritance — see `tools/build_refs.py`), resampled to concert
pitch, trimmed, cropped to 4 s and peak-normalised into `tools/out/ref/`.

* notes: MIDI 48, 55, 60, 67 (C3 G3 C4 G4); velocities 45 and 95.
* engines: piano, rhodes, wurlitzer, plus (round 5) the unlooped Rhodes and the
  Clavinet. The Clavinet reference was found after round 4, so the study's main
  table stays on the three engines it was fitted on and round 5 is scored
  separately.

| engine | SFZ / SF2 | licence |
|---|---|---|
| piano | `E:\VST PLUGINS\SplendidGrandPiano\Splendid Grand Piano.sfz` | public domain (Akai) |
| rhodes | `…\analog_refs\jlearman.jRhodes3c\jRhodes3c-looped-flac-sfz\_jRhodes-mono-looped.sfz` | the set's `LICENSE` grants CC BY 4.0 for redistribution, but this study treats it as **measurement only**: no sample is copied into the repo, and its audio is only decoded into gitignored `tools/out/` |
| wurlitzer | `…\analog_refs\GregSullivan.E-Pianos\Wurlitzer EP200\Wurlitzer EP200.sfz` | CC BY 3.0 — attribution: Greg Sullivan (recordings), kinwie (SFZ mapping) |
| rhodes (round 5, unlooped) | `…\analog_refs\jlearman.jRhodes3d\jRhodes3d-mono-no-xfade.sfz` | its `LICENSE` is **CC BY 4.0** (the repository's SPDX file says CC0 for the control files, CC BY for the samples), treated as measurement only. The brief called this set CC-BY-NC; the file itself says CC BY 4.0, which is recorded here and changes nothing, because no audio is redistributed either way |
| clavinet (round 5) | `…\analog_refs\clavinet\Harpsi_and_Clavi_GM.sf2` — "Harpsi and Clavi section GM" by Versilian, arachno, compiled by Mike77154 | **CC BY 3.0 Unported**, attribution required, explicitly "real instrument based instead of synth sampled". The SF2 is never committed; only resampled single notes in gitignored `tools/out/ref_clav/` |

Pianet T (CC BY 3.0) was available but has no matching engine. All audio lives in
`tools/out/`, which is gitignored (`tools/out/` added to `.gitignore`).

The Wurlitzer `mp` layer has no sample closer than three semitones to C3
(`eb3mp`), so that one cell is pitch-shifted. Resampling preserves frequency
ratios, so B is unaffected, but that cell's decay times are compressed by
2^(−3.09/12) = 0.836. It is one of the eight Wurlitzer cells and it is not one
of the three fit notes.

### Cross-check against the independent baseline

`analog/reference/reference_baseline.json` was measured by a separate pass with
the same corrected tool. For every cell where the two sets pick the same sample,
the numbers agree exactly:

* piano v45 cells: attack centroid 453.7 / 868.7 / 516.2 / 775.6 Hz and
  B 1.69e-5 / 1.81e-4 / 2.84e-4 / 6.16e-4 — identical.
* rhodes, all eight cells — identical (centroid, B and T60).

The sets differ where the baseline is velocity-blind: its piano and Wurlitzer
values for v45 and v95 are the same sample. The set used here resolves the
dynamic layer (`PP` 41-67 vs `MF` 85-100 for the piano, `mp` 38-65 vs `ff`
90-127 for the Wurlitzer), which is what makes the velocity→brightness slope
measurable at all: the reference piano's attack centroid goes 516 Hz → 907 Hz at
C4 between the two layers.

That same velocity resolution is why the reference's B values in this study are
not one number per note: the corrected estimator reports

| note | B from the PP layer (v45) | B from the MF layer (v95) |
|---|---|---|
| C3 | +1.69e-5 | +1.04e-4 |
| G3 | +1.81e-4 | +1.88e-4 |
| C4 | +2.84e-4 | +7.45e-5 |
| G4 | +6.16e-4 | −1.19e-4 |

B is a property of the string, so it cannot depend on how hard it is struck: the
two layers disagree because the measurement is at its limit on the harder,
shorter-window-heavy MF attacks (and one cell is negative, which is not physical
for a stiff string). The PP column is the one the independent baseline
reproduces, and it is the physically consistent ladder (B rising with pitch).
The scored per-cell errors use each cell's own measurement; cells where the
reference B is ≤ 0 are shown but excluded from the score, since a negative B
cannot be a target.

## Method

1. `python tools/build_refs.py` → `tools/out/ref/<engine>_n<note>_v<vel>.wav`
   (4 s, peak −0.9 dBFS); `tools/out/ref_set.json` records which sample each
   cell resolved to.
2. `bun tools/render_note.ts --all` → `tools/out/synth/…`, same length, through
   the real `EngineHost`. The key is held for the whole file (no noteOff) because
   the references are struck-and-held notes, and tremolo depth is forced to 0:
   the Rhodes and Wurlitzer references are direct recordings with no LFO, and a
   4-6 Hz amplitude modulation would corrupt every per-partial T60. Everything
   else is the preset default.
3. `python tools/ref_compare.py --label <name> [--json out.json]` analyses both
   sides and reduces them to the metrics below.
4. `python tools/update_match_doc.py` regenerates the tables below.

### Metrics, and why these

The references are close-mic'd and EQ'd (the Rhodes set is documented as
treble-boosted with a low-mid scoop), so absolute spectral tilt is not a target.
Scored:

* **Inharmonicity B**, from `measure.py`'s joint f0/B fit (linear regression of
  `f_n²/n²` on `n²`; the intercept gives f0², the slope gives f0²·B). A second,
  independent ladder estimate is reported next to it: median over partials 4-12
  of `((f_n/(n·f_1))² − 1)/n²` from a 1 s window anchored at the measured
  fundamental. The two agree within 10% for G3/C4/G4 and disagree by 4x at C3
  (6.99e-5 vs 1.69e-5), which is a property of the estimators, not the piano;
  the joint fit is the scored one because it is the tool's definition.
* **Per-partial T60** where `measure.py` reports one on both sides (2 s window,
  ≥15 dB decayed, r² ≥ 0.90). `t60 = 0.0` means "not measurable here": it is
  never treated as a fast decay and never compared against a number, and the
  coverage count is part of the result.
* **Velocity brightness slope** = attack centroid at velocity 95 divided by
  velocity 45, per note. A ratio between two velocities of the same instrument,
  so a static EQ cancels — the EQ-invariant way to measure the velocity→brightness
  law.

Reported but not scored: f0 (the model's component tolerance deliberately detunes
each key by a few cents), centroid (EQ), five-band energy (EQ), noise floor (both
sides are clean: −104 dBFS model against a −60…−80 dBFS recording).

Composite score per engine = mean of the available components in log-error units
(B: piano only; T60: where measurable and the reference is trustworthy;
brightness: always).

### Why the pitch metric is not measure.py's f0

On the Rhodes renders the autocorrelation f0 returns a sub-octave (e.g. 42 Hz for
a 130.8 Hz note) because the fundamental is weak relative to the tine's upper
modes. The corrected `measure.py` now fits f0 jointly with B, but its partial
search is still seeded by the autocorrelation estimate, so on those renders the
joint fit inherits the wrong octave (the `f0ac` column in the JSON shows −1900
cents). The pitch metric is therefore the frequency of the first ladder partial,
searched within ±70 cents of the nominal key frequency. For the piano both agree
to within a few cents.

Round 4 also had to make the same estimator work on the Wurlitzer: with all 16
partials phase-locked to f0 the autocorrelation was equally strong at 2, 3 and 4
periods, and the tool reported a quarter of the true f0 on two cells (which
renumbers every partial of the decay comparison). Giving each partial its own
±4.5 ct tolerance — which the reference also has — restores the autocorrelation's
decay with lag; the Wurlitzer's ladder f0 then reads within 4.9 cents on average.


### Fit / holdout split

Constants were chosen using notes **48, 55, 60** only. Note **67 (G4) was never
used to fit**; it is the held-out check in every table.

## Rounds

Three iterations, all measured; notes 48/55/60 throughout, note 67 held out.
Round 4 is the Wurlitzer-only fix recorded in this section.

| round | changes | piano B err | piano T60 err (cells) | piano bright | rhodes bright | wurli T60 err (cells) | wurli bright | score (held-out) |
|---|---|---|---|---|---|---|---|---|
| before | — | 0.873 | -- (0) | 0.355 | 0.147 | -- (0) | 0.691 | 0.484 (0.366) |
| 1 | B ∝ f0², felt v^1.6, tine weights + velocity tilt, both transducer scales | n/a¹ | -- (0) | 0.289 | 0.081 | 1.037 (7) | 0.428 | — |
| 2 | unison 0.7 ct, felt exponent raised, Wurlitzer driven further into the clamp | n/a¹ | 0.769 (5) | 0.236 | 0.081 | 0.959 (5) | 0.419 | — |
| 3 | felt exponent raised again; Wurlitzer clamp reverted (round-2 variant measured better) | 0.512 | **0.390 (5)** | **0.210** | **0.081** | 0.958 (5) | **0.419** | **0.380 (0.244)** |
| 4 | Wurlitzer: harmonic modal bank replaces the one-reed + clamp generator; pickup drive dropped to sound its published law quasi-linearly | 0.512 | 0.390 (5) | 0.210 | 0.081 | **0.198 (7)** | **0.153** | **0.209 (0.176)** |
| 5 | Rhodes: unlooped reference, constant-Q decay law, coupling loop-gain normalisation, measured mode weights; piano B re-resolved and rescaled; Clavinet matched against a CC BY 3.0 reference | 0.049² | 0.390 | 0.207 | 0.175³ (rhodes T60 0.240) | 0.198 (7) | 0.153 | — |
| 6 | Rhodes: vibrato rebuilt as a constant-power trapezoidal pan; Clavinet: differentiating pickup, amp shelves, four tone rockers (Brilliant default), 1/5 bridge-pickup position, release-drop sign | 0.049² | 0.390 | 0.207 | 0.175 (rhodes unchanged) | 0.198 (7) | 0.153 | — |


² Round 5's piano B is scored against the *resolved* reference (7 cells, the
G4/MF cell excluded because it is not resolvable). Against measure.py's raw
reference B, the same render scores 0.522 — the raw column is measuring noise
peaks, as Open 2 shows.

³ Round 4's Rhodes brightness 0.081 was measured on a signal whose loudest
partial was the coupling artefact, not the note; 0.175 is the honest number for
the same fit/holdout split, and it is not comparable to the earlier value.


¹ Rounds 1 and 2 predate the B estimator correction and their renders were not
retained, so (a) their B column is omitted and (b) their T60 numbers were taken
with the pre-correction f0 estimate (a few cents of difference in the heterodyne
frequency; the final round and the before/after columns are re-measured with the
current tool). Brightness and coverage are unaffected by either change.

Round 1 made the *measured* B worse (0.647 under the old ladder metric) while the
physical law was already right: with 2.4 ct unisons the estimator could not see
the stiffness change. Round 2 (unison width) is what unlocked it. Round 3's
Wurlitzer experiment (up to ~5 gaps of excursion) is a recorded negative result:
it raised the C4/45 attack centroid to 916 Hz (reference 545) and lost decay
coverage, so the round-2 values were kept.

Round 4 changes only the Wurlitzer and leaves the piano and Rhodes renders bit
identical (their columns are repeated, not re-fitted). Its per-cell numbers:

| cell | ref T60 (s) | model T60 (s) | err |
|---|---|---|---|
| 48/45 | 3:3.68, 4:4.81, 11:1.72 | 3:4.68, 4:4.21, 11:2.07 | 0.187 |
| 55/45 | 3:4.06, 4:3.44, 5:3.03, 6:2.22, 7:2.76, 8:2.02, 9:2.33, 11:2.27 | 3:3.66, 4:3.30, 5:2.93, 6:2.65, 7:2.37, 8:2.14, 9:1.94, 11:1.63 | 0.134 |
| 55/95 | 5:3.17, 7:2.47, 9:2.29, 10:2.01, 11:2.21, 12:1.67 | 5:3.59, 7:2.88, 9:2.34, 10:2.13, 11:1.95, 12:1.78 | 0.091 |
| 60/45 | 2:6.17, 3:3.03, 4:2.64, 5:2.29, 6:2.21, 7:1.89, 8:2.03 | 2:3.32, 3:3.09, 4:2.79, 5:2.51, 6:2.23, 7:2.01, 8:1.81 | 0.139 |
| 60/95 | 3:3.69, 5:2.63, 7:2.39, 8:2.35, 9:2.34, 10:2.11 | 3:3.79, 5:3.05, 7:2.45, 8:2.19, 9:1.99, 10:1.81 | 0.097 |
| 67/45 (held out) | 3:1.81, 4:1.34, 5:1.38, 7:1.69 | 3:2.44, 4:2.19, 5:2.01, 7:1.58 | 0.311 |
| 67/95 (held out) | 4:1.67, 6:1.29, 9:1.03, 11:0.99 | 4:2.66, 6:2.30, 9:1.54, 11:1.27 | 0.425 |

Fit notes 0.130, held-out note 0.368. The residual is now almost entirely the
held-out G4, where the reference decays 2-3x faster than the pitch law fitted on
C3/G3/C4 (see "What could not be matched"). The numbers in that table are a
transcription of the per-cell records in `tools/out/compare_final.json`
(`cells[*].t60_ref` / `t60_test` / `t60_err_log`); the generated section below
carries the same cells in full.

## Generated tables

<!-- BEGIN GENERATED TABLES (tools/update_match_doc.py) -->

### Reference set provenance

| engine | SFZ | licence |
|---|---|---|
| piano | `E:\VST PLUGINS\SplendidGrandPiano\Splendid Grand Piano.sfz` | public domain (Akai) |
| rhodes | `C:\Users\Asus\Downloads\analog_refs\jlearman.jRhodes3c\jRhodes3c-looped-flac-sfz\_jRhodes-mono-looped.sfz` | CC BY 4.0 per its LICENSE, treated as measurement-only here |
| wurlitzer | `C:\Users\Asus\Downloads\analog_refs\GregSullivan.E-Pianos\Wurlitzer EP200\Wurlitzer EP200.sfz` | CC BY 3.0 (attribution: Greg Sullivan, mapped by kinwie) |

### Solved sample per cell

| cell | sample | keycentre | play offset | decoded length |
|---|---|---|---|---|
| piano 48 v45 | PP C2.flac | 48 | +0.00 st | 4.00 s |
| piano 48 v95 | MF C2.flac | 48 | +0.00 st | 4.00 s |
| piano 55 v45 | PP G2.flac | 55 | +0.00 st | 4.00 s |
| piano 55 v95 | MF G2.flac | 55 | +0.00 st | 4.00 s |
| piano 60 v45 | PP C3.flac | 60 | +0.00 st | 4.00 s |
| piano 60 v95 | MF C3.flac | 60 | +0.00 st | 4.00 s |
| piano 67 v45 | PP G3.flac | 67 | +0.00 st | 4.00 s |
| piano 67 v95 | MF G3.flac | 67 | +0.00 st | 4.00 s |
| rhodes 48 v45 | As_050__D3_59-mono.flac | 50 | -2.00 st | 1.29 s |
| rhodes 48 v95 | As_050__D3_369-mono.flac | 50 | -2.00 st | 2.58 s |
| rhodes 55 v45 | As_055__G3_511-mono.flac | 55 | +0.00 st | 1.10 s |
| rhodes 55 v95 | As_055__G3_371-mono.flac | 55 | +0.00 st | 2.94 s |
| rhodes 60 v45 | As_059__B3_513-mono.flac | 59 | +1.00 st | 1.41 s |
| rhodes 60 v95 | As_059__B3_373-mono.flac | 59 | +1.00 st | 2.78 s |
| rhodes 67 v45 | As_065__F4_517-mono.flac | 65 | +2.00 st | 1.23 s |
| rhodes 67 v95 | As_065__F4_377-mono.flac | 65 | +2.00 st | 3.28 s |
| wurlitzer 48 v45 | eb3mp.flac | 51 | -3.09 st | 2.60 s |
| wurlitzer 48 v95 | b2ff.flac | 47 | +0.92 st | 3.65 s |
| wurlitzer 55 v45 | ab3mp.flac | 56 | -1.08 st | 2.82 s |
| wurlitzer 55 v95 | ab3ff.flac | 56 | -1.08 st | 3.40 s |
| wurlitzer 60 v45 | db4mp.flac | 61 | -0.96 st | 2.19 s |
| wurlitzer 60 v95 | db4ff.flac | 61 | -0.98 st | 3.03 s |
| wurlitzer 67 v45 | gb4mp.flac | 66 | +1.07 st | 1.39 s |
| wurlitzer 67 v95 | g4ff.flac | 67 | +0.03 st | 1.77 s |

### Inharmonicity B (measure.py joint f0/B fit; ladder B as a cross-check)


**Piano (Splendid Grand, public domain)**

| cell | B ref (joint) | B before | B after | err before | err after | ladder B ref / after |
|---|---|---|---|---|---|---|
| piano/48/45 | 1.69e-05 | 2.28e-04 | 8.00e-05 | 2.604 | 1.555 | 6.99e-05 / 7.68e-05 |
| piano/48/95 | 1.04e-04 | 2.31e-04 | 7.97e-05 | 0.801 | 0.261 | 7.25e-05 / 7.75e-05 |
| piano/55/45 | 1.81e-04 | 2.61e-04 | 1.81e-04 | 0.367 | 0.002 | 1.90e-04 / 1.74e-04 |
| piano/55/95 | 1.88e-04 | 2.51e-04 | 1.81e-04 | 0.288 | 0.041 | 1.78e-04 / 1.76e-04 |
| piano/60/45 | 2.84e-04 | 2.84e-04 | 3.19e-04 | 0.002 | 0.114 | 3.12e-04 / 3.04e-04 |
| piano/60/95 | 7.45e-05 | 2.82e-04 | 3.19e-04 | 1.330 | 1.454 | 3.14e-04 / 3.06e-04 |
| piano/67/45 | 6.16e-04 | 2.99e-04 | 7.18e-04 | 0.723 | 0.154 | 6.20e-04 / 6.67e-04 |
| piano/67/95 | -1.19e-04 | 2.88e-04 | 7.18e-04 | -- | -- | 6.35e-04 / 6.78e-04 |

**Rhodes (jRhodes3c, measurement only)**

| cell | B ref (joint) | B before | B after | err before | err after | ladder B ref / after |
|---|---|---|---|---|---|---|
| rhodes/48/45 | -1.57e-05 | -1.15e-04 | -1.99e-04 | -- | -- | 5.99e-07 / 1.34e-04 |
| rhodes/48/95 | 1.29e-06 | -5.18e-05 | -2.10e-04 | -- | -- | -2.24e-06 / 2.75e-04 |
| rhodes/55/45 | -3.29e-04 | -1.81e-04 | 2.68e-04 | -- | -- | -- / 2.83e-03 |
| rhodes/55/95 | -3.84e-06 | 1.65e-06 | 1.19e-05 | -- | -- | -2.58e-07 / 2.19e-04 |
| rhodes/60/45 | 3.08e-06 | 2.43e-04 | -1.44e-04 | 4.368 | -- | -- / -3.22e-03 |
| rhodes/60/95 | -4.56e-06 | -1.67e-04 | 2.30e-04 | -- | -- | -3.90e-07 / 2.16e-03 |
| rhodes/67/45 | -4.50e-06 | 8.80e-06 | 1.17e-05 | -- | -- | -- / -1.29e-04 |
| rhodes/67/95 | -3.87e-06 | -5.94e-06 | -7.61e-05 | -- | -- | 4.03e-07 / -3.60e-03 |

**Wurlitzer 200A (Greg Sullivan, CC-BY 3.0)**

| cell | B ref (joint) | B before | B after | err before | err after | ladder B ref / after |
|---|---|---|---|---|---|---|
| wurlitzer/48/45 | -3.81e-07 | 1.02e-04 | 1.99e-05 | -- | -- | -7.94e-07 / 3.40e-05 |
| wurlitzer/48/95 | 3.61e-06 | 1.02e-04 | 8.64e-06 | 3.342 | 0.873 | 7.52e-08 / 3.29e-05 |
| wurlitzer/55/45 | -4.85e-07 | 4.11e-06 | -1.17e-05 | -- | -- | -1.80e-06 / -1.25e-04 |
| wurlitzer/55/95 | -1.96e-06 | -4.63e-06 | 3.62e-06 | -- | -- | -4.23e-06 / -1.17e-04 |
| wurlitzer/60/45 | -2.89e-07 | 4.11e-06 | 2.34e-05 | -- | -- | -1.02e-06 / -7.51e-05 |
| wurlitzer/60/95 | -1.34e-06 | -3.49e-06 | -1.27e-06 | -- | -- | -1.58e-06 / -3.06e-05 |
| wurlitzer/67/45 | -1.61e-06 | 3.76e-06 | -6.49e-05 | -- | -- | -1.54e-06 / -4.31e-05 |
| wurlitzer/67/95 | -2.06e-06 | 7.26e-07 | -2.14e-05 | -- | -- | -7.32e-07 / -3.58e-05 |

### Per-partial T60 (measure.py: 2 s window, >=15 dB decayed, r^2>=0.90)


**Piano (Splendid Grand, public domain)**

| cell | partials matched | ref T60 (s) | model T60 before | model T60 after | err before | err after |
|---|---|---|---|---|---|---|
| piano/48/45 | 4 | 2:12.02, 3:4.60, 4:5.44, 5:3.79 | 1:3.95, 2:2.53 | 1:7.29, 2:5.93, 3:4.67, 4:3.57, 5:2.66, 6:2.34, 7:2.44 | -- | 0.375 |
| piano/48/95 | 2 | 3:5.79, 4:3.63, 12:4.72 | 1:3.98, 2:2.55 | 1:7.44, 2:6.09, 3:4.76, 4:3.62, 5:2.66, 6:2.37, 7:2.50, 8:1.65 | -- | 0.100 |
| piano/55/45 | 3 | 2:3.20, 3:3.30, 4:4.05, 7:5.95 | 1:2.52 | 1:5.29, 2:3.91, 3:2.66, 4:2.26, 5:2.27 | -- | 0.332 |
| piano/55/95 | 3 | 2:3.09, 3:3.21, 4:3.99 | 1:2.45 | 1:5.35, 2:3.94, 3:2.67, 4:2.25, 5:2.27 | -- | 0.333 |
| piano/60/45 | 0 | none measurable | 1:1.97 | 1:4.14, 2:2.71, 3:1.98, 4:1.95, 5:1.74, 6:1.56 | -- | -- |
| piano/60/95 | 2 | 3:4.26, 4:4.62, 5:3.78 | 1:1.91 | 1:4.16, 2:2.72, 3:1.99, 4:1.96 | -- | 0.810 |
| piano/67/45 | 1 | 1:2.93 | 1:1.34 | 1:2.89, 2:1.79, 3:1.47, 4:1.30 | -- | -- |
| piano/67/95 | 0 | none measurable | 1:1.31, 12:1.12 | 1:2.88, 2:1.80, 3:1.48, 4:1.30, 6:1.02 | -- | -- |

**Rhodes (jRhodes3c, measurement only)**

| cell | partials matched | ref T60 (s) | model T60 before | model T60 after | err before | err after |
|---|---|---|---|---|---|---|
| rhodes/48/45 | 2 | 5:4.63, 6:3.66 | 1:2.35, 3:5.41, 5:3.84, 8:2.51, 10:2.24 | 2:5.01, 3:5.02, 4:3.73, 5:3.72, 6:3.73, 7:2.41, 8:2.14, 10:1.86, 11:1.87 | -- | -- |
| rhodes/48/95 | 8 | 4:2.89, 5:4.63, 7:2.79, 8:3.27, 9:1.87, 10:2.09, 11:2.12, 12:1.62 | none measurable | 1:5.44, 2:3.93, 3:2.33, 4:1.97, 5:1.23, 6:1.11, 7:0.77, 8:0.66, 9:0.64, 10:0.61, 11:0.55, 12:0.53 | -- | -- |
| rhodes/55/45 | 0 | none measurable | 1:2.78, 2:6.13, 3:4.25, 5:2.83, 6:2.48 | 2:4.82, 3:3.80, 4:2.51, 5:2.13, 6:1.90, 7:1.52, 8:1.38, 9:1.10, 10:0.58, 12:0.60 | -- | -- |
| rhodes/55/95 | 4 | 3:4.84, 4:3.72, 5:3.19, 6:3.07, 10:2.00 | none measurable | 3:5.24, 4:4.24, 5:4.23, 8:2.35, 10:2.12 | -- | -- |
| rhodes/60/45 | 2 | 3:5.28, 4:3.82 | 1:2.88, 3:4.52, 4:3.26, 5:3.08, 6:2.62, 7:2.33 | 1:2.11, 2:4.68, 3:3.77, 4:2.34, 5:2.09, 6:1.89, 7:1.47, 8:1.36, 9:1.26, 10:0.56, 11:0.64 | -- | -- |
| rhodes/60/95 | 6 | 2:5.15, 3:4.12, 4:3.26, 5:3.45, 6:1.37, 7:2.60 | none measurable | 1:2.37, 2:5.14, 3:4.29, 4:2.60, 5:2.35, 6:2.16, 7:1.65, 8:1.54, 9:1.45, 10:1.20, 11:1.14, 12:0.75 | -- | -- |
| rhodes/67/45 | 2 | 3:4.80, 4:2.89 | 1:3.22, 4:4.86, 5:1.58, 8:2.80, 9:1.63 | 1:2.03, 3:4.49, 4:3.67, 5:3.53, 6:2.25, 7:2.02, 8:1.84, 10:1.40, 11:1.31, 12:1.23 | -- | -- |
| rhodes/67/95 | 5 | 2:5.17, 3:3.89, 4:2.98, 6:1.66, 7:2.60 | none measurable | 2:2.36, 3:1.58, 4:5.01, 5:5.03, 6:4.25, 7:4.28, 8:4.26, 9:1.47, 10:2.58, 11:2.33, 12:2.33 | -- | -- |

**Wurlitzer 200A (Greg Sullivan, CC-BY 3.0)**

| cell | partials matched | ref T60 (s) | model T60 before | model T60 after | err before | err after |
|---|---|---|---|---|---|---|
| wurlitzer/48/45 | 3 | 3:3.68, 4:4.81, 11:1.72 | none measurable | 1:4.65, 2:4.94, 3:4.68, 4:4.21, 5:3.79, 6:3.38, 7:3.03, 8:2.73, 9:2.47, 10:2.24, 11:2.07, 12:1.90 | -- | 0.187 |
| wurlitzer/48/95 | 1 | 7:3.63 | none measurable | 1:5.65, 2:6.09, 3:5.70, 4:5.14, 5:4.58, 6:4.10, 7:3.69, 8:3.33, 9:3.00, 10:2.72, 11:2.50, 12:2.27 | -- | -- |
| wurlitzer/55/45 | 8 | 3:4.06, 4:3.44, 5:3.03, 6:2.22, 7:2.76, 8:2.02, 9:2.33, 11:2.27 | none measurable | 1:3.64, 2:3.92, 3:3.66, 4:3.30, 5:2.93, 6:2.65, 7:2.37, 8:2.14, 9:1.94, 10:1.75, 11:1.63, 12:1.52 | -- | 0.134 |
| wurlitzer/55/95 | 6 | 5:3.17, 7:2.47, 9:2.29, 10:2.01, 11:2.21, 12:1.67 | none measurable | 1:4.44, 2:4.82, 3:4.47, 4:4.01, 5:3.59, 6:3.67, 7:2.88, 8:2.59, 9:2.34, 10:2.13, 11:1.95, 12:1.78 | -- | 0.091 |
| wurlitzer/60/45 | 7 | 2:6.17, 3:3.03, 4:2.64, 5:2.29, 6:2.21, 7:1.89, 8:2.03 | none measurable | 1:3.07, 2:3.32, 3:3.09, 4:2.79, 5:2.51, 6:2.23, 7:2.01, 8:1.81, 9:1.65, 10:1.48, 11:1.49 | -- | 0.139 |
| wurlitzer/60/95 | 6 | 3:3.69, 5:2.63, 7:2.39, 8:2.35, 9:2.34, 10:2.11 | none measurable | 1:3.76, 2:4.07, 3:3.79, 4:3.45, 5:3.05, 6:2.65, 7:2.45, 8:2.19, 9:1.99, 10:1.81, 11:1.73, 12:1.61 | -- | 0.097 |
| wurlitzer/67/45 | 4 | 3:1.81, 4:1.34, 5:1.38, 7:1.69 | none measurable | 1:2.40, 2:2.55, 3:2.44, 4:2.19, 5:2.01, 6:1.75, 7:1.58, 8:1.45, 9:1.28 | -- | 0.311 |
| wurlitzer/67/95 | 4 | 4:1.67, 6:1.29, 9:1.03, 11:0.99 | none measurable | 1:2.96, 2:3.22, 3:2.99, 4:2.66, 5:2.42, 6:2.30, 7:1.93, 8:1.87, 9:1.54, 10:1.44, 11:1.27, 12:1.20 | -- | 0.425 |

### Velocity brightness slope (centroid at attack, v95 / v45)

| engine | note | ref | before | after | err before | err after |
|---|---|---|---|---|---|---|
| piano | 48 | 2.172 | 1.235 | 1.388 | 0.564 | 0.448 |
| piano | 55 | 1.564 | 1.298 | 1.505 | 0.186 | 0.038 |
| piano | 60 | 1.756 | 1.273 | 1.476 | 0.322 | 0.173 |
| piano | 67 | 1.807 | 1.276 | 1.508 | 0.348 | 0.181 |
| rhodes | 48 | 1.591 | 1.237 | 1.598 | 0.251 | 0.004 |
| rhodes | 55 | 1.668 | 1.355 | 1.560 | 0.208 | 0.067 |
| rhodes | 60 | 1.389 | 1.239 | 1.563 | 0.114 | 0.118 |
| rhodes | 67 | 1.227 | 1.242 | 1.404 | 0.012 | 0.135 |
| wurlitzer | 48 | 2.633 | 1.039 | 1.880 | 0.929 | 0.336 |
| wurlitzer | 55 | 1.850 | 1.119 | 1.955 | 0.503 | 0.055 |
| wurlitzer | 60 | 2.129 | 0.974 | 1.852 | 0.782 | 0.140 |
| wurlitzer | 67 | 1.908 | 1.102 | 1.759 | 0.549 | 0.081 |

### Spectral centroid and 5-band energy (diagnostics, not scored)


**Piano (Splendid Grand, public domain)**

| cell | centroid attack ref/before/after | body ref/before/after | tail ref/before/after | bands ref 20-200/200-800/800-2k | bands after |
|---|---|---|---|---|---|
| piano/48/45 | 454/364/332 | 471/352/349 | 515/252/310 | 0.68/0.30/0.02 | 0.49/0.51/0.00 |
| piano/48/95 | 985/450/460 | 973/391/453 | 765/264/349 | 0.53/0.35/0.12 | 0.40/0.60/0.00 |
| piano/55/45 | 869/399/358 | 843/400/391 | 750/299/350 | 0.22/0.59/0.19 | 0.67/0.33/0.00 |
| piano/55/95 | 1358/518/539 | 1130/467/541 | 986/308/396 | 0.10/0.77/0.12 | 0.55/0.45/0.01 |
| piano/60/45 | 516/447/402 | 527/478/469 | 750/404/433 | 0.00/0.98/0.02 | 0.00/1.00/0.00 |
| piano/60/95 | 907/569/594 | 848/530/616 | 987/407/479 | 0.00/0.91/0.09 | 0.00/0.99/0.01 |
| piano/67/45 | 776/485/431 | 821/524/512 | 998/651/492 | 0.00/0.93/0.06 | 0.00/1.00/0.00 |
| piano/67/95 | 1402/619/651 | 1479/592/689 | 1670/585/526 | 0.00/0.25/0.73 | 0.00/0.99/0.01 |

**Rhodes (jRhodes3c, measurement only)**

| cell | centroid attack ref/before/after | body ref/before/after | tail ref/before/after | bands ref 20-200/200-800/800-2k | bands after |
|---|---|---|---|---|---|
| rhodes/48/45 | 287/1339/402 | 266/964/310 | 244/426/271 | 0.81/0.19/0.00 | 0.17/0.83/0.00 |
| rhodes/48/95 | 456/1657/643 | 420/1427/450 | 353/964/256 | 0.25/0.75/0.00 | 0.10/0.89/0.01 |
| rhodes/55/45 | 301/1377/478 | 284/1228/383 | 290/682/324 | 1.00/0.00/0.00 | 0.16/0.84/0.00 |
| rhodes/55/95 | 502/1865/746 | 423/1493/562 | 347/1119/342 | 0.96/0.04/0.00 | 0.09/0.91/0.00 |
| rhodes/60/45 | 369/1415/527 | 356/1149/442 | 378/893/389 | 0.00/1.00/0.00 | 0.00/1.00/0.00 |
| rhodes/60/95 | 513/1753/823 | 479/1373/642 | 429/1270/425 | 0.00/1.00/0.00 | 0.00/0.99/0.01 |
| rhodes/67/45 | 518/1267/591 | 482/1290/556 | 488/1125/522 | 0.00/1.00/0.00 | 0.00/1.00/0.00 |
| rhodes/67/95 | 636/1573/830 | 577/1551/748 | 518/1571/590 | 0.00/1.00/0.00 | 0.00/0.98/0.02 |

**Wurlitzer 200A (Greg Sullivan, CC-BY 3.0)**

| cell | centroid attack ref/before/after | body ref/before/after | tail ref/before/after | bands ref 20-200/200-800/800-2k | bands after |
|---|---|---|---|---|---|
| wurlitzer/48/45 | 422/731/380 | 406/630/336 | 327/661/325 | 0.43/0.57/0.00 | 0.88/0.12/0.00 |
| wurlitzer/48/95 | 1111/760/714 | 982/701/667 | 684/637/552 | 0.06/0.80/0.14 | 0.18/0.72/0.10 |
| wurlitzer/55/45 | 525/737/460 | 505/690/425 | 377/767/405 | 0.87/0.13/0.00 | 0.92/0.08/0.00 |
| wurlitzer/55/95 | 971/824/899 | 900/731/847 | 638/722/691 | 0.42/0.45/0.13 | 0.27/0.56/0.17 |
| wurlitzer/60/45 | 545/780/545 | 510/719/513 | 401/754/493 | 0.00/1.00/0.00 | 0.00/0.99/0.01 |
| wurlitzer/60/95 | 1160/760/1009 | 1055/762/976 | 679/915/814 | 0.00/0.94/0.05 | 0.00/0.88/0.12 |
| wurlitzer/67/45 | 693/901/678 | 627/955/652 | 468/902/648 | 0.00/0.99/0.01 | 0.00/0.96/0.04 |
| wurlitzer/67/95 | 1322/993/1193 | 1031/971/1134 | 620/1021/999 | 0.00/0.94/0.06 | 0.00/0.71/0.29 |

### Summary error (dimensionless log ratios, lower is better)

| engine | metric | before | after |
|---|---|---|---|
| piano | B (piano only, all 8 cells) | 0.873 | 0.512 |
| piano | B, fit notes 48/55/60 | 0.899 | 0.571 |
| piano | B, held-out note 67 | 0.723 | 0.154 |
| piano | T60, cells with >=2 matched partials | -- | 0.390 |
| piano | velocity brightness, all 4 notes | 0.355 | 0.210 |
| piano | velocity brightness, fit notes | 0.357 | 0.220 |
| piano | velocity brightness, held-out note | 0.348 | 0.181 |
| piano | composite | 0.614 | 0.371 |
| piano | T60 cells with a measurable pair | 0 | 5 |
| piano | f0 ladder abs error (cents) | 3.19 | 3.11 |
| rhodes | T60, cells with >=2 matched partials | -- | -- |
| rhodes | velocity brightness, all 4 notes | 0.147 | 0.081 |
| rhodes | velocity brightness, fit notes | 0.191 | 0.063 |
| rhodes | velocity brightness, held-out note | 0.012 | 0.135 |
| rhodes | composite | 0.147 | 0.081 |
| rhodes | T60 cells with a measurable pair | 0 | 0 |
| rhodes | f0 ladder abs error (cents) | 7.95 | 6.80 |
| wurlitzer | T60, cells with >=2 matched partials | -- | 0.198 |
| wurlitzer | velocity brightness, all 4 notes | 0.691 | 0.153 |
| wurlitzer | velocity brightness, fit notes | 0.738 | 0.177 |
| wurlitzer | velocity brightness, held-out note | 0.549 | 0.081 |
| wurlitzer | composite | 0.691 | 0.175 |
| wurlitzer | T60 cells with a measurable pair | 0 | 7 |
| wurlitzer | f0 ladder abs error (cents) | 4.59 | 4.92 |
| ALL | composite score | 0.484 | 0.209 |
| ALL | held-out-note composite | 0.366 | 0.176 |
| ALL | B mean absolute error | 0.873 | 0.512 |
| ALL | T60 mean absolute error | -- (not measurable) | 0.278 |
| ALL | velocity brightness MAE | 0.397 | 0.148 |
| ALL | T60 cells with a measurable pair | 0 | 12 |

<!-- END GENERATED TABLES -->

## What changed, and the measurement that set it

All changes are physical constants inside the engines, plus the factory value of
one existing control. No parameter ID, range, or bridge message changed.

### Piano (`src/audio/engines/piano.ts`, one token default)

| change | before | after | set by |
|---|---|---|---|
| string stiffness law | `B = 3.2e-4·(0.55 + 1.75·norm²)` over keyboard position | `B = inharm·1e-4·(f0/261.63)²`, i.e. B ∝ f0² | the reference ladder showed B rising steeply with pitch (under the biased estimator: 7.0e-5 C3 → 6.3e-4 G4) where the old law was nearly flat (1.7e-4 → 1.9e-4). Under the corrected joint fit the reference ladder is 1.69e-5 C3, 1.81e-4 G3, 2.84e-4 C4, 6.16e-4 G4; a least-squares exponent through those is p = 1.92, so the f0² shape is confirmed, and the model lands within 13-17% at G3/C4/G4 and is 4.7x high at C3 (see the refit note below) |
| felt stiffness vs velocity | `(0.65 + 0.55·v)` | `(0.03 + 2.0·v^1.6)` | the reference attack centroid rises 1.56-2.17x between velocity 45 and 95; the old law produced a flat 1.27x |
| string decay: base T60 | `15.5·(f0/27.5)^-0.62` | `22.0·(f0/27.5)^-0.62` | measured partial T60s of 3.8-6.0 s at C3 and 2.6-4.6 s at C4, against a model that fell to 1.0 s by partial 12 |
| string decay: per-partial term | `/(1 + 0.085·(n−1))` | `/(1 + 0.045·(n−1))` | same table: the reference's T60 falls only ~1.5x from partial 2 to 5, the model's fell 2.4x |
| unison spread (factory default of `piano.unison_detune`) | 2.4 ct | 0.7 ct | the reference's unisons beat at 0.44-0.66 ct (measured on its partial-4/6 envelopes); at 2.4 ct the model's triplet was wide enough that the partial-peak picker scattered across the three strings, so the measured B stopped following the model's stiffness (with the new f0² law the ladder estimator read 0.2-5.5e-4 against a designed 0.8-7.2e-4). This is the factory *value* of the control, which still means "spread in cents" and still spans 0-12 |

The unison default is the one change a reviewer may want to argue about: it is
not a hidden constant but the shipped value of a visible control. Named presets
in `src/state/presets.ts` keep their own (wider) settings.

#### Piano, round 5: the stiffness scale, after B was resolved

The law's *shape* is unchanged from round 3, but its scale and exponent are
refit now that the reference's B is a measurement instead of a noise artefact
(Open 2). Fit notes were G3 and C4 (both layers, 4 cells); C3 and G4 were held
out, because the 3σ layer test rejects C3 at 3.0σ and the C4/G4 MF cells are
unresolvable.

| change | before | after | set by |
|---|---|---|---|
| stiffness exponent | `B = inharm·1e-4·(f0/261.63)^2` | `…^1.383` | the resolved reference B is 1.01e-4 / 1.12e-4 at C3, 1.90e-4 / 1.96e-4 at G3, 2.84e-4 / 2.91e-4 at C4, 6.16e-4 at G4: the implied exponent through the resolved fit notes is 1.38, not 2 |
| `piano.inharmonicity` factory default | 3.2 | 2.9 | the resolved C4 value is 2.84e-4 × 1e-4; 2.9 keeps the control's step (0.1) reachable. The control still means "C4 stiffness in units of 1e-4" and still spans 0.5-8 |

Model B error against the resolved reference: 0.049 (fit notes 0.025, held-out
G4 0.193), against 0.150 for the round-4 law on the same cells. Against
measure.py's *raw* reference B the same render scores 0.522 — that number is
mostly noise, which is why it is no longer the headline.

### Was a refit needed after the estimator correction?

No, and the check is recorded here. The corrected reference ladder makes the C3
cell look bad (model 8.0e-5 against reference 1.69e-5). Candidate laws were
evaluated analytically — the tool recovers the model's designed B to within 1%,
so a law can be scored without re-rendering (`tools/out/scale_check.py`):

| law | error on fit notes 48/55/60 | error on held-out note 67 | all cells |
|---|---|---|---|
| shipping: A = 3.2e-4 at C4, p = 2 | 0.573 | 0.154 | 0.514 |
| A, p fitted jointly to the fit notes (A = 1.95e-4, p = 1.92) | 0.692 | 0.375 | 0.647 |
| A fitted with p held at 2, least squares (A = 2.00e-4) | 0.691 | 0.316 | 0.637 |
| A = 2.84e-4, p = 2 (median implied A of the PP layer) | 0.574 | 0.035 | 0.497 |

Both least-squares refits are worse on the fit notes *and* on the held-out note.
The last row is 3% better overall, but its whole gain sits on the held-out note
(fit-note error is identical to the shipping law), i.e. it would be a rescale
chosen by looking at the note the study must not tune to.

The scale itself is not actually resolved by the reference: the implied A per
fit-note cell is 6.8e-5, 4.1e-4, 3.2e-4, 3.4e-4, 2.8e-4, 7.4e-5 — the two C3
cells alone differ 6x, and their median over all six is 3.03e-4, within 6% of
the shipped 3.2e-4. The shipping law is therefore kept unchanged; only the
direction and shape of the change (p ≈ 1.9-2) are supported by the corrected
data, and that is what the earlier round already changed.

*Round 5 supersedes this subsection.* The 6× C3 disagreement was not the
reference's scatter: it was the partial picker. With the fit's outliers clipped,
the same cells resolve to 1.01e-4 and 1.12e-4 (11% apart, not 600%). The scale
*is* resolved, and it was refit — see "Piano, round 5" above.

### Rhodes (`src/audio/engines/rhodes.ts`)

Round 1-4 rows, kept for the record:

| change | before | after | set by |
|---|---|---|---|
| tine upper-mode weights | `[1, 0.30, 0.16, 0.09, 0.05]` | `[1, 0.14, 0.06, 0.03, 0.015]` | the reference's attack centroid is 287-636 Hz at C3-G4; the model's was 1267-1865 Hz (2.4-4.7x too bright) |
| tine mode weight vs velocity | `w·(0.45 + 0.9·v)` for every mode | `w·(0.45 + 0.9·v)·v^(0.9·i)` | the reference attack centroid rises 1.23-1.67x from velocity 45 to 95; the model's was flat at 1.24x at every note |
| modal displacement → metres at the pickup | `4.2e-4` | `2.2e-5` | the tine bank's peak modal sum is 9.5 (v45) to 20 (v95); at 4.2e-4 the tip swung 8-11x the pickup gap, so the flux law's clamp turned the output into a pulse train and the tine mode weights had almost no effect. At 2.2e-5 the loudest strike swings ~0.45 gap |

Round 5, measured against the unlooped reference:

| change | round 4 | round 5 | set by |
|---|---|---|---|
| tine + tonebar decay | `4.2 s` fundamental, `0.55/(0.8i)` for the upper modes, both `× (1.15 − 0.42 norm) × (0.7 + 0.5 v)`; tonebar `5.5 / 1.1 / 1.1 s` | one constant-Q law: `T60_1 = 31.15·(f0/130.81)^-0.402·exp(-0.632 v)`, each mode `T60_1 / ratio` | the looped reference could not report a T60 at all; the unlooped one reads 20-25 s at C3 and 12-15 s at G4. The 6.267× cantilever mode's measured T60 × 6.267 lands within 25% of the same fundamental (24.5 / 22.0 s against 24.4 / 17.5 s), and the tonebar's 2.72× within 15%, so one Q models all of them. The old law also made decay *slower* at higher velocity; the reference is 1.3× faster |
| tonebar detune | `0.9975` (4.3 ct) | `0.999` (1.7 ct) | a 4.3 ct offset beats at 0.33-0.5 Hz, two full cycles in the 4 s window, which drops every low harmonic below measure.py's r²≥0.90 gate; the reference's fundamental fits a single exponential to r² = 0.91-0.98 |
| tine→tonebar coupling | `couplingForce = 0.038·(xTine − 0.8 xBar)` around banks with gain 1/(2(1−r)) ≈ 6e4 | the same, times `2(1−r)` of the fundamental, with the coupling reinterpreted as a loop gain (0.10-0.55 over the spring-position control) | the raw loop gain was ≈2300, so the loop grew its own pole: the loudest partial of C3 was 1.7×f0 and the note sat 9 dB under it (169 Hz / 258 Hz at the control's extremes). The reference's fundamental is 7-9 dB *above* everything, so the coupling is taken in the weak limit |
| upper-mode weights | `[1, 0.14, 0.06, 0.03, 0.015]` | `[1, 0.0011, 0.0006, 0.0003, 0.00015]` | the reference's 6.267× mode is 52-67 dB under the fundamental (measured in a ±2% band, both layers) and there is no peak at 6.27× at all; at 0.14 the model's spectrum was a sideband family at 6.267 f0 ± k f0 |
| displacement → metres | `2.2e-5` | `3.0e-5` | harmonic levels: the reference's 2nd harmonic is level with the fundamental at velocity 95 and its 3rd 5 dB down; 3.0e-5 lands the 2nd/3rd within ~7 dB across the fit notes without reaching the gap clamp |
| hammer contact length | fixed by durometer | `× (1.25 − 0.55 v)` | the reference's attack centroid rises 1.23-1.68× between velocities, most at the low notes; a felt/neoprene tip that is driven harder deforms faster. Fit notes 0.182, held-out G4 0.154 |

### Wurlitzer (`src/audio/engines/wurlitzer.ts`)

Rounds 1-3 scaled the existing one-reed generator:

| change | before | after | set by |
|---|---|---|---|
| reed displacement → metres at the electrode | `2.6e-4` | `4.5e-5` | the reed bank's peak modal sum is 21-45; at 2.6e-4 that is a 5-12 mm swing across a 0.95 mm gap, so the capacitive pickup was clamped for the whole note. The reference decays smoothly with a 2nd harmonic as strong as its fundamental; the model was a velocity-independent odd-harmonic square wave with no measurable T60 |
| pickup current → amp input | `0.05` | `2.7e-4` | scaled with the above so a full-velocity note sits near the tanh knee instead of tens of times past it; chosen in round 2 from the measured decay coverage and brightness slope |

Round 4 replaces the generator itself. The tuning constants below are the ones
that reproduce the reference's measured partial set at C4; they were fitted on
the fit notes (48/55/60) only, and note 67 was never used.

| change | round 3 | round 4 | set by |
|---|---|---|---|
| harmonic generation | one modal reed (5 modes at 1, 5.42, 13.4, 24.1, 38.6× f0) + a clamp, harmonics from the pickup nonlinearity | 16 independent harmonic partials (each an exact multiple of f0 with ±4.5 ct of per-partial tolerance) plus the 3 upper cantilever modes | the reference's partials 2-11 are at exact integer multiples but each decays in its own time; distortion of one fundamental necessarily gives `T60_k = T60_1/k`, which is what the model measured (0.958 error) |
| cantilever mode set | 1, 5.42, 13.4, 24.1, 38.6× f0 | 1, 6.267, 17.547, 34.386× f0 (eigenvalues 1.875, 4.694, 7.855, 10.996 squared and normalised), weights 0.008 / 0.002 / 0.0008, T60 0.40 / 0.24 / 0.16 s | published cantilever ratios (Pfeifle, DAFx-17; DAGA-2017). Weights are small because the measured reed motion is close to sinusoidal and because mode 2 sits 4.4% above harmonic 6 |
| per-partial damping | `baseT60 · 0.12/i` for the upper modes, i.e. all harmonics inheriting the fundamental's envelope | `T60(n) = 3.35 s · (261.63/f0)^0.604 · exp(0.297 ln n − 0.266 ln² n) · exp(0.186 (v−70)/50)` | least-squares fit of that law to the reference's per-partial T60 (`tools/fit_wurli.py --t60`, which prints these five constants from the reference recordings): fit notes 0.105, held-out 0.344. A freely fitted per-harmonic table fits the three fit notes to 0.078 but scores 0.51 on the held-out G4, so the smooth law is shipped |
| partial levels | dynamic generated by the clamp | two measured amplitude tables (`PARTIAL_DB_SOFT` at velocity 45, `PARTIAL_DB_HARD` at 95, 16 partials each, interpolated in velocity), corrected per partial by the model's own static transduction response | the reference's mp layer is odd-harmonic and 16-35 dB down by partial 5, the ff layer is flat to partial 11; the rendered partial levels land within 1.6 dB of the reference's across partials 1-13 at both layers |
| pickup drive | `4.5e-5 m` per unit displacement (reaches the clamp) | `2.9e-6 m`, bias 0.45 of the gap, smooth (no kink at zero crossing) | the pickup law is now driven in its small-signal regime: with the clamp engaged it generated the harmonics itself and forced the k× decay. The bias keeps the even-harmonic asymmetry; a direction-dependent gain was removed because its kink generated a 1/n harmonic tail |
| excitation | 1.4 ms sin² force pulse, felt length 0.5-1.9 ms | unit impulse per voice; the felt contact time is applied as a per-mode excitation filter `1/(1+(2πfτ)²)`, τ = 0.4-1.0e-4 s scaled by velocity | the sin² pulse's first spectral null sat at 714 Hz, i.e. it was shaping partials 3-6 by 12-28 dB and the mode weights could not be read back from the output. As a per-mode filter the hammer is still a control (`wurli.hammer_felt`) |
| voice gain / pickup corner | 1600 Hz pickup load | 3200 Hz pickup load, peak 0.07 (mp) / 0.26 (ff) at C4 | the old corner was compensating for the missing harmonic content; with the measured partial levels in place it made the model 30-40% too dark |

No parameter ID, range or bridge message changed; `wurli.hammer_felt`,
`wurli.pickup_distance` (still changes how deep the capacitive law is driven),
`wurli.comb_alignment`, `wurli.solder_weight` and `wurli.power_amp_drive` all
keep their meaning. The optocoupler tremolo, PSU/rail, VCA, tolerance and output
stage are untouched.

#### CPU cost of the added modes

The voice carried 7 resonators in round 3 (5 reed modes + 2 "bark" modes) and
carries 19 now (16 harmonic partials + 3 cantilever modes). Measured with a
standalone `ModalBank` micro-benchmark at 48 kHz: 7 modes 0.0022-0.0039× real
time per voice, 19 modes **0.0061-0.0076×RT per voice**, i.e. roughly +0.4% of
one core per voice, ~+6% at 16 voices. Both numbers are dominated by the rest of
the voice (2× oversampled transducer, pickup load, amp), not by the bank:
`tools/render_engines.ts` reports 0.06-0.07×RT for a single note and 0.17-0.29×RT
for the 8-note chord, the same range as the piano (0.08 / 0.22). No allocation,
no `Math.random`, no logging was added to the render path: the per-note window of
the modal constants is computed once in the constructor, and the render loop
does 12 more biquads than before.

### Clavinet (`src/audio/engines/clavinet.ts`, `src/audio/dsp/primitives.ts`)

Round 4 never matched this engine because it had no reference. With the CC BY 3.0
Hohner set in place (Open 3):

| change | before | after | set by |
|---|---|---|---|
| string decay law | `(2.1 − 1.7·mute) · (1 − 0.10·noteNorm)` | `5.447 · (f0/130.81)^-0.96 · muteFactor` | the reference decays in 5.4 s at C3, 3.8 s at G3 and 2.7 s at C4 with **no** measurable per-partial trend; the old law gave 1.79 s at C3 |
| loop-filter corner | 15.5 kHz (the same number fed the delay compensation) | 24 kHz, and `loopLp` now uses the same variable | every trip removed a little HF, so the loss per second scaled with f0: the model's partial 12 decayed 6× faster than partial 1 at G4 (1.67 s → 0.28 s) and only 1.2× faster at C3, where the reference is flat to 1.6× at both. The corner is also the tone control, so the soft switch still lowers it to 5.2 kHz |
| fractional-delay read | linear interpolation | `DelayLine.readCubic` (4-point Lagrange) | linear interpolation is a half-sample lowpass at worst: −0.35 dB per trip at partial 11 of G4, i.e. a T60 of 0.44 s against 1.9 s at the fundamental. That was the dominant per-partial damping, not the filter |
| tangent click | `0.3 · v` | `1.6 · v` | the reference's attack centroid is 1318-1735 Hz against the model's 614-1179 Hz; the difference is a broadband tangent transient. At 1.6 the attack centroid is 1172-1353 Hz and the C3 body centroid lands on the reference's (1135 vs 1139 Hz) |

The decay error goes 1.282 → 0.364. What matches and what does not is stated
precisely in "What could not be matched": the decay law, the body centroid at C3
(1135 Hz against 1139) and the 200-800 Hz band at C4/G4 (89/85% against 95/89%)
now agree, but at C3 and G3 the model still puts 87-89% of its energy below 200 Hz
where the reference puts 6-9%. `clav.mute_bar` keeps its meaning and its range: it
still shortens the decay (`muteFactor` spans 1.16 → 0.29) and lowers the loop
corner.

## What could not be matched

* **Clavinet low-note spectrum, and the two unmeasurable dimensions.** The decay,
  the C3 body centroid and the C4/G4 band split now match, but at C3 and G3 the
  model keeps 87-89% of its energy below 200 Hz against the reference's 6-9%: its
  fundamental is ~12 dB too strong relative to partials 2-6. The cause is the
  excitation, not the pickup. The voice initialises the waveguide with a
  triangular displacement, whose spectrum falls as 1/n², and no pickup comb can
  lift partials 2-6 above that; the reference's tangent evidently launches a
  flatter spectrum (a force pulse rather than a displaced triangle). Re-tapping
  the pickups nearer the bridge (5%/11% instead of 16%/34%) does help the band
  split (total |band error| 3.43 → 2.90 and C4 improves to 96% in 200-800) but it
  costs the attack centroid (1172 → 1035 Hz against a reference of 1318-1735), so
  the shipped tap positions were kept — a change with a real cost and a modest
  gain is not worth a default. A force-injected excitation is the next experiment.
  The single velocity layer also blocks the velocity→brightness slope and the
  mute-bar damping law; see Open 3 for the sources checked.
* **Clavinet source search: what was rejected, and why.** The brief allowed only
  CC0 or CC-BY with an explicit licence. Checked: VCSL (CC0) has no clavinet — its
  only "clavi" instrument is the TX81Z *Clavisynth*, an FM patch, which the brief
  rules out; FreePats (CC0) does not list one; the `sfzinstruments` GitHub org
  (76 repositories, listed via the GitHub API) contains none; FluidR3_GM's
  Clavinet is explicitly CC BY 3.0 but is a looped single-layer GM patch, so it
  yields neither a T60 nor a brightness slope; musical-artifacts' other Clavinet
  entries are either licence-ambiguous ("Lith's Realistic Clavinet") or behind
  Cloudflare, and the one used here was read through the Wayback Machine's
  capture, which shows the CC BY 3.0 badge and the author list used above.
* **Wurlitzer held-out decay (G4), and the C3/45 partial 2.** Round 4 resolves the
  k-law: the partials now decay 2.0-4.7 s where the reference's do (error 0.958 →
  0.198). What is left is a pitch trend the fit notes cannot pin. The fitted law
  decays with `(f0)^-0.604`, which puts the held-out G4 at 1.9-2.7 s against a
  reference of 0.99-1.81 s — the reference's per-partial T60 falls faster with
  pitch than C3/G3/C4 imply (its own C3 cell is *slower* than its G3 cell, so the
  trend is non-monotonic between 48 and 60). The held-out cell therefore carries
  0.31-0.42 error while the fit cells carry 0.09-0.19. Two smaller residuals: the
  reference's 60/45 partial 2 decays at 6.17 s against the model's 3.32 s (that
  one partial is the single largest term in the C4 cell: |ln(3.32/6.17)| = 0.62,
  i.e. 0.09 of that cell's 0.14), and the C3/45
  cell keeps only three comparable partials because the reference's own
  harmonics there are within 2 dB of each other and its noise floor is high.
* **Wurlitzer level tables are a fit, not a derivation.** The partial levels come
  from the reference's measured amplitudes at C4 and the per-partial damping from
  the fitted T60 law, i.e. the reed's *radiating* spectrum is calibrated rather
  than derived from the transducer. That is a real limitation: a purely
  generative transducer (the published `i = u0 dC/dt` with a deep excursion)
  reproduces the harmonic series but not the measured decay law, because its
  harmonics are products of the fundamental's envelope. This study chose the
  measured decay law and reports the fit. The consequence to watch is that the
  model's partial levels are correct *at C4 at the two measured layers*; at C3
  and G4 the absolute spectrum is 3-4 dB off the reference's (the C3/95 cell's
  centroid is 714 Hz against 1111, because that reference sample puts more
  energy in partials 2-9 than in the fundamental, which no velocity law here
  reproduces).
* **Wurlitzer apparent inharmonicity.** With ±4.5 ct of per-partial tuning
  tolerance the joint f0/B fit reads B ≈ 1-6e-5 where the reference reads
  ~1e-6. The tolerance is needed: with every partial phase-locked to f0 the
  waveform's autocorrelation is equally strong at 2, 3 and 4 periods and
  `measure.py`'s autocorrelation fundamental drops to a sub-octave, which
  scrambles the partial numbering. B is not scored on this engine (its partials
  are not a stiff-string ladder), but the number is inflated by the mechanism
  that makes the measurement possible at all.
* **Rhodes decay — resolved in round 5.** The looped reference could not report a
  T60, so round 4 skipped the comparison. The unlooped jRhodes3d take fixes that
  (T60 error 1.159 → 0.240). What remains is the held-out G4: both fit notes and
  the reference agree on a `f0^-0.40` pitch trend through C3-G3-C4, and G4 lands
  0.30-0.38 off it (fit notes 0.207). Its B is ~0 on both sides because the upper
  tine modes are inharmonic and the harmonic series is a pickup artefact, so B
  carries no string information there.
* **Rhodes held-out note.** The brightness slope at G4 overshot (1.435 vs 1.230).
  Three fit notes cannot pin a note-dependent velocity law; reported, not tuned to
  the held-out note. The round-4 figure of 0.081 for this metric was measured on
  a signal whose loudest partial was the coupling artefact (1.7 × f0), so the
  honest before/after is that the slope was never really matched; the current
  model is 0.175 (fit notes 0.182, held-out 0.154).
* **Piano decay at C4, and the C3 brightness slope.** C4's reference partials
  decay at 3.8-4.6 s, almost identical to C3's, while the model's C4 is about
  half its C3 value; the reference's own T60-vs-pitch trend is non-monotonic
  between C3 and G4 and three notes cannot resolve it. The reference's C3
  brightness ratio (2.17) is an outlier against 1.56-1.81 at the other notes; the
  model sits at 1.40-1.51 everywhere.
* **Absolute spectral tilt.** Not a target (close-mic'd, EQ'd references). The
  Rhodes' low band is now close at four cells (81/94%, 100/95%, 96/85% below
  200 Hz at C3/45, G3/45, G3/95) and too heavy at one (25% reference vs 82% model
  at C3/95, where the reference sample puts its energy in partials 2-9). Its
  attack centroid is 185-738 Hz against the reference's 281-630 Hz, i.e. a little
  dark at the soft low notes and a little bright at G4/95.
* **Piano B at C3 — resolved in round 5.** The 1.69e-5 / 1.04e-4 disagreement was
  the partial picker, not the instrument: clipped, the two layers read 1.01e-4 and
  1.12e-4. The stiffness scale was refit on the resolved subset and the model's
  B error falls from 0.150 to 0.049. The one cell that stays unresolved is G4/MF
  (r² 0.07, B −1.19e-4), where even 3σ clipping leaves no consistent ladder; it is
  excluded from the score rather than interpreted.


## Reproducing

```bash
python tools/build_refs.py                 # tools/out/ref/*.wav + ref_set.json
bun tools/render_note.ts --all             # tools/out/synth/*.wav
python tools/ref_compare.py --label final --json tools/out/compare_final.json
python tools/ref_report.py > tools/out/report_tables.md
python tools/update_match_doc.py           # regenerate the tables in this doc

# the before/after table: render the pre-fit engine once
python tools/to_before.py
bun tools/render_note.ts --all --out-dir tools/out/synth_before
python tools/to_before.py --restore
python tools/ref_compare.py --label before --test-dir tools/out/synth_before \
    --json tools/out/compare_before.json

# round-4 Wurlitzer work: the T60 law fit and the two probes used to iterate
python tools/fit_wurli.py --t60             # least-squares T60(n, f0, vel) law
python tools/fit_wurli.py --levels          # rendered vs reference partial levels
python tools/out/wurli_probe.py             # render + measure the 8 Wurlitzer cells

# round 5
python tools/build_refs.py --variant rhodes3d    # unlooped Rhodes -> tools/out/ref_rhodes3d
python tools/fit_rhodes.py --json tools/out/rhodes_law.json
bun tools/render_note.ts --all --engines rhodes --out-dir tools/out/synth_rhodes_after
python tools/ref_compare.py --ref-dir tools/out/ref_rhodes3d \
    --test-dir tools/out/synth_rhodes_after --engines rhodes \
    --trust-decay rhodes --f0-anchor ladder --json tools/out/compare_rhodes_after_ladder.json

python tools/piano_b_confidence.py --model-dir tools/out/synth_piano_after \
    --json tools/out/piano_b_confidence.json

python tools/build_clav_refs.py             # CC BY 3.0 Clavinet -> tools/out/ref_clav
python tools/fit_clav.py --json tools/out/clav_law.json
bun tools/render_note.ts --all --engines clavinet --out-dir tools/out/synth_clav_after
python tools/ref_compare.py --ref-dir tools/out/ref_clav \
    --test-dir tools/out/synth_clav_after --engines clavinet \
    --f0-anchor ladder --json tools/out/compare_clav_after.json

# round 6
bun tools/rhodes_vibrato.ts                 # pan-constancy table (the meter that
                                            # matters is the spread of (L^2+R^2),
                                            # not its absolute value: pan_norm is
                                            # constant per depth by design)
bun tools/render_note.ts --all --engines clavinet --out-dir tools/out/synth_clav_r6_before
bun tools/render_note.ts --all --engines clavinet --out-dir tools/out/synth_clav_r6_after
python tools/ref_compare.py --ref-dir tools/out/ref_clav \
    --test-dir tools/out/synth_clav_r6_before --engines clavinet --f0-anchor ladder \
    --json tools/out/compare_clav_r6_before.json
python tools/ref_compare.py --ref-dir tools/out/ref_clav \
    --test-dir tools/out/synth_clav_r6_after --engines clavinet --f0-anchor ladder \
    --json tools/out/compare_clav_r6_after.json
bun tools/render_note.ts --all --engines clavinet --pickup-mode A --out-dir tools/out/clav_comb
python tools/clav_comb.py                   # comb notches vs every-5th-partial
bun tools/clav_release.ts                   # release-drop cells -> tools/out/rel
python tools/clav_release.py                # measured glide vs the ramp prediction
bun tools/clav_tone_switch.ts               # tone-tab cells -> tools/out/tone
python tools/clav_tone_switch.py            # stack vs Brilliant vs Treble vs Soft

# the round-5 before columns
python tools/ref_compare.py --ref-dir tools/out/ref_rhodes3d --test-dir tools/out/synth \
    --engines rhodes --trust-decay rhodes --f0-anchor ladder \
    --json tools/out/compare_rhodes_before_ladder.json
python tools/to_before_clav.py
bun tools/render_note.ts --all --engines clavinet --out-dir tools/out/synth_clav_before
python tools/to_before_clav.py --restore
python tools/ref_compare.py --ref-dir tools/out/ref_clav \
    --test-dir tools/out/synth_clav_before --engines clavinet --f0-anchor ladder \
    --json tools/out/compare_clav_before.json
python tools/update_match_doc.py            # splices both generated blocks
```

`tools/to_before.py` keeps verbatim copies of the four changed files in
`tools/out/before_src/` (`.bak`, so `tsc` ignores them) and applies the reverse
edits with an exact-match assertion, so the "before" render is the shipping engine
minus this study and nothing else. It predates round 4 and still reverses rounds
1-3 only; `tools/out/compare_baseline_check.json` is the round-3 state of the
shipping engine measured with the current tool, which is what the round-4 before
column quotes (0.958). `tools/to_before_clav.py` is the same idea for round 5's
Clavinet edits.

`tools/ref_compare.py` gained three options in round 5: `--engines` (a subset of
the four), `--trust-decay` (an engine whose reference decay is unlooped) and
`--f0-anchor ladder` (seed measure.py's per-partial estimator with the ladder f0
on both sides; without it the estimator reads the model's sub-octave and renumbers
every partial, which silently compares different frequencies). `measure.py` and
`sfz_map.py` are untouched.

Tests after round 5 (all four suites re-run):

* `bun tools/engine_tests.ts` — all five engines pass (Rhodes: fundamental
  dominates neighbours by 6.4×/20.2×, velocity increases level, decays,
  deterministic, extremes finite; Clavinet peak 0.577 / 0.378 at the parameter
  extremes).
* `bun tools/analog_tests.ts` — pass; soak peaks 0.569-0.757, no denormals, hiss
  −106.2 dBFS.
* `bun tools/verify_rates.ts` — pass at 44.1/48/88.2/96 kHz (clavinet peak
  0.316-0.420, rhodes 0.652-0.663).
* `bun tools/render_engines.ts` — all engine checks pass (rhodes peak 0.449,
  centroid 343 Hz, −82.4 dB early→late; clavinet peak 0.442, centroid 858 Hz,
  −77.1 dB; 8-note chord peaks 0.649-0.744; CPU 0.06-0.20×RT single note on a
  loaded machine).
* `bun x tsc --noEmit` — no errors in `src/audio/**` or `tools/*.ts`; the
  remaining errors are pre-existing `three/addons` typings in
  `src/components/faces/BellsFace.tsx`.

## Final fix — Clavinet low end (after Round 5)

Round 5 left the Clavinet keeping 87–89 % of its energy below 200 Hz where the
reference keeps ~0 %. A velocity-sensing (differentiated) pickup was implemented
first and **rejected on measurement**: it over-corrected, moving the balance to
0.22 in 200–800 Hz and 0.64 in 800–2000 Hz (reference: 0.95 / 0.04).

What shipped: displacement sensing is kept, and the low-frequency corner comes
from the pickup/amp coupling network (2nd-order high-pass at 170 Hz) plus the
tone stack's low-mid scoop (−4 dB peak at 1.5 kHz). Measured at C4:

| band | reference | model |
|---|---|---|
| 200–800 Hz | 0.950 | 0.934 |
| 800–2000 Hz | 0.039 | 0.060 |
| below 200 Hz | 5.2e-6 | 1.2e-7 |

All four suites still pass (`engine`, `analog`, `rates`, `render`).

## Round 6 — Rhodes pan vibrato, Clavinet pickup chain, presets

Round 6 changes two engines for researched reasons, fixes a sign error found
while checking a third claim, and refreshes the factory bank. `measure.py` is
unchanged (sha256 `b2bb9f22fba963cf`); every scored number below comes from it,
via `tools/ref_compare.py`.

### 6.1 Rhodes: the "vibrato" is a constant-power pan, not tremolo

The suitcase vibrato is a stereo pan between two amplifier channels driven from
opposite ends of a pan bridge; the note never loses level while its image moves.
The 5-pin models' light-bulb opto rounds the LFO into a trapezoid (the 4-pin
earlier ones are smoother).

| change | before | after |
|---|---|---|
| pan law | `L = amp·sqrt(0.5(1−pan))`, `R = amp·sqrt(0.5(1+pan))`, `pan = lfo·depth·0.75` | `L = cos θ`, `R = sin θ`, `θ = π/4 + swing·lfo`, normalised by `1/cos(π/4 − swing)` |
| amplitude term | `amp = 1 − 0.28·depth·(0.5 + 0.5·lfo)` (a 1.25 dB level modulation at depth 48) | removed: angle only |
| LFO | `sin(2π f t)` | trapezoid, each edge 11% of a period (`VIBRATO_LFO_EDGE`) |
| rate | the control value in Hz | `0.4 + norm(0.5..12)·8.6`, i.e. the researched 0.4–9 Hz span |
| depth | pan offset 0.75·depth | swing `depth·0.72·π/4` (±32.4° at 100%, i.e. a 4.47:1 L/R ratio and a 26 dB swing) |

No parameter ID, range or bridge message changed: the two existing electronic
controls keep their meaning, and **depth 0 is the Stage piano** (mono, no LFO).
That is the preset-level difference the brief asked for.

`(L²+R²)` constancy, measured with `bun tools/rhodes_vibrato.ts` on a C4 note.
Each row is the vibrato render divided by the depth-0 render of the same note,
so the note's own decay and the rail sag cancel; the "vs dry" offset is
`1/cos²(π/4 − swing)`, which is constant for a given depth by construction. The
column that matters is the **spread**:

| depth | (L²+R²) vs dry, min / max / **spread** | L/R, min / max / **swing** |
|---|---|---|
| 0 (Stage) | 0.00 / 0.00 / **0.00** | 0.00 / 0.00 / **0.00** |
| 25 | 1.64 / 1.92 / **0.28** | −2.45 / +2.46 / **4.90** |
| 48 | 0.92 / 1.19 / **0.27** | −4.90 / +4.91 / **9.82** |
| 75 | 0.25 / 0.57 / **0.32** | −8.38 / +8.39 / **16.76** |
| 100 | −0.18 / +0.21 / **0.39** | −12.93 / +12.94 / **25.87** |

The spread stays inside ±0.5 dB at every depth while the ratio swing grows with
the depth. For comparison, the previous law's `L²+R² = amp²` is exact, so its
spread was `20·log10(1 − 0.28·depth)` = **−0.63 / −1.25 / −2.06 / −2.85 dB** at
those depths: it failed the ±0.5 dB criterion at every setting.

With the depth at 0 the Rhodes render is **bit-identical** to round 5 (sha256 of
all eight `tools/out/synth_rhodes_after` files equals the round-6 re-render with
vibrato off). That is also why the reference-match numbers are untouched: the
measurement harness forces `rhodes.tremolo_depth = 0`.

The trapezoid is visible in the L/R trajectory: at depth 100 the ratio sits at
±12.4 dB for ~2-3 windows (20 ms grid) before crossing in ~40 ms, i.e. 11% of
the 315 ms period — the opto lag, not a sine.

The two preset-level modes load through `EngineHost` and measure as expected:
**Stage 73** (`rhodes.tremolo_depth = 0`) renders with an L/R swing of
**0.00 dB** — mono, residual |L−R| 4.6e-4 for a 0.4 peak (−59 dB), which is the
voice's own component-spread pan and is identical to round 5 — while **'73
Suitcase** (depth 58) renders an **11.8 dB** swing.

### 6.2 Clavinet: the researched pickup chain

| change | round 5 | round 6 |
|---|---|---|
| pickup response | displacement sensing, 2nd-order 170 Hz high-pass + −4 dB peak at 1.5 kHz, fitted | **first difference** (`V ∝ dD/dt`), gain compensated at f0 by `1/(2 sin(π f0/fs))` |
| amplifier | none (the peak above was the approximation) | low shelf **−3 dB at 130 Hz**, high shelf **+3 dB at 4 kHz**, plus a 30 Hz input-coupling high-pass (the field law's DC would otherwise carry most of the peak) |
| tone rockers | one engine-level high shelf (`brill + treble + softAmt` at 1150 Hz, up to +12 dB) | **Soft** 1st-order LP 1.5 kHz, **Medium** 2nd-order LP 1.1 kHz Q 0.7, **Treble** high shelf +2.5 dB at 1.8 kHz, **Brilliant** high shelf +3.5 dB at 3 kHz |
| bridge pickup | `clav.pickup_a_pos` default 16% | **20%** (1/5 of the speaking length, the D6's notch position); range unchanged (6–45) |
| field law drive | `1 + 0.5(1.1−mute) + 0.6·v` | `0.25 + 0.35·v`, and the derivative is scaled into the small-signal regime (`PICKUP_SMALL_SIGNAL`) — at the old drive a hard strike turned into a square that the tone stack removed, which **inverted the velocity response** (v127 came out 5 dB below v40) |
| release drop | `releaseRatio = 2^(st·t/12)` — a *shorter* delay, i.e. the pitch **rose** | `2^(−st·t/12)` — the delay grows, the pitch falls |

The tangent's click is still added after the difference (it is a velocity
event), the waveguide, cubic read, loop damping and the T60 law are untouched.

#### Band balance at C3/C4/G4 (measure.py `band_energy`, 1 s window)

Every cell below is the `bands` field of `tools/out/compare_clav_r6_before.json`
and `compare_clav_r6_after.json`, both written by `tools/ref_compare.py`:

| note | band | reference | round 5 | round 6 stacked (superseded) | round 6 shipped (Brilliant) |
|---|---|---|---|---|---|
| 48 (C3) | 20–200 | 0.0581 | 0.689 | 0.497 | 0.387 |
| | 200–800 | 0.8473 | 0.253 | 0.443 | 0.367 |
| | 800–2000 | 0.0864 | 0.013 | 0.054 | 0.115 |
| | 2000–6000 | 0.0082 | 0.045 | 0.007 | 0.131 |
| 55 (G3) | 20–200 | 0.0884 | 0.873 | 0.639 | 0.525 |
| | 200–800 | 0.7602 | 0.082 | 0.286 | 0.245 |
| | 800–2000 | 0.1394 | 0.037 | 0.072 | 0.164 |
| 60 (C4) | 20–200 | 0.0000 | 0.000 | 0.000 | 0.000 |
| | 200–800 | **0.9497** | **0.934** | **0.964** | **0.833** |
| | 800–2000 | **0.0389** | **0.060** | **0.030** | **0.104** |
| | 2000–6000 | 0.0113 | 0.006 | 0.005 | 0.062 |
| 67 (G4) | 20–200 | 0.0000 | 0.000 | 0.000 | 0.000 |
| | 200–800 | 0.8945 | 0.910 | 0.981 | 0.892 |
| | 800–2000 | 0.0738 | 0.064 | 0.014 | 0.041 |
| | 2000–6000 | 0.0317 | 0.026 | 0.004 | 0.067 |

The stacked column is the state the engine shipped with for most of round 6
(`medium + treble + brilliant`); it is kept in the table because it is the
"before" of §6.6, which changes the default to Brilliant alone. The final
column is what ships now.

With the stacked default, C4 was within 0.015 / 0.009 of the reference, and the
all-band total had fallen 2.92 (round 5) → 2.14. With Brilliant alone (shipped)
C4 moves to 0.833 / 0.104 — a real regression on that cell — but G4, which round
6 had made too dark, lands on the reference (0.892 / 0.041 against
0.895 / 0.074), so the over-the-set total is flat (2.14 → 2.12) and over the two
bands the brief names it falls from 1.351 to 1.035. §6.6 has the three-state
measurement and why Brilliant was chosen anyway.

#### Comb notches vs every-5th-partial

`tools/clav_comb.py` reports the partials that the spectrum marks as local
minima (≥6 dB below both neighbours), for the reference, the round-5 model, the
shipped A+B mode and the bridge pickup alone:

| note | source | partials ≥6 dB below both neighbours |
|---|---|---|
| 48 | reference | 14 |
| | round 5 | 3, 14 |
| | round 6 A+B | 4, 18 |
| | round 6 A only | 12 |
| 60 | reference | **5**, 18 |
| | round 5 | 3, 14, 20 |
| | round 6 A+B | 4, 11, 18 |
| 67 | reference | 4, 8, 12, 16, 20 |
| | round 5 | 3, 14 |
| | round 6 A+B | 4, 11, 18 |

Predicted for a pickup at 1/5 of the speaking length: nulls at 5, 10, 15, 20.

What this shows is an architectural limit of the model, not a tuning choice: the
voice is a **single** delay line, so reading it at `p·L` is a pure delay and a
single pickup has **no** position comb at all (`A only` shows no 5/10/15 null);
the comb comes only from *summing* two taps. The reference's own comb is
note-dependent (C4 looks like 1/5, G4 like 1/4), which is consistent with a fixed
pickup position against a speaking length that changes with the fret, and no
fixed pair of fractions reproduces both. The D6's 1/5 position is implemented
(the control's default moved 16% → 20%, its range is unchanged, and A+B/A−B still
produce the in-phase sum / out-of-phase subtraction the brief asks for), but the
nulls the shipped pair produces are the two-tap ones (measured 4 and 18 at C3,
4, 11 and 18 at C4/G4), not the single-pickup every-5th pattern. The prediction
"5, 10, 15, 20" is therefore **not** met, and cannot be met in this topology.

#### Decay

The chain is linear (a differentiator, two shelves, two tone filters) so a
partial's dB slope cannot change: `T60` error 0.367 → **0.363** on the same 3
cells after the default-tab change (0.359 with the stacked default), coverage
unchanged at 3. Nothing was refitted.

#### Release drop

The brief asked to verify the magnitude. It was **wrong in sign**: the ramp
shortened the loop delay on key-up, so the rendered pitch *rose* by the
configured amount. `tools/clav_release.ts` + `tools/clav_release.py` measure the
glide with an analytic-signal estimator (band-limit the fundamental, Hilbert
phase, median instantaneous frequency), comparing the 0 st render with each
dropped render over the same window — 35–90% of the 45 ms ramp, so the expected
mean drop is 0.62× the control:

| note | control | held f | measured mean f | measured drop | expected |
|---|---|---|---|---|---|
| 60 (C4) | 0 | 259.9 | 263.5 | +0.12 | 0.00 |
| | −1 | 259.9 | 259.0 | −0.17 | −0.62 |
| | −2 | 259.9 | 251.6 | −0.68 | −1.25 |
| | −3 | 259.9 | 242.5 | −1.31 | −1.87 |
| | −4 | 259.9 | 234.3 | −1.91 | −2.49 |

The slope is 0.51–0.63 st per control st against 0.62 predicted, with a flat
0 st baseline: sign, magnitude and scaling. Before the fix the same window read
+0.11…+0.54 st (the old renders are kept in `tools/out/rel_before/`), i.e. the
pitch moved the wrong way. C3 and G4 rows are printed by the probe but are not
quotable: their 24.8 ms window is only 3.2 / 9.7 periods and their 0 st
baseline reads −0.10 / −0.99 st, which is estimator bias, not instrument.

### 6.3 Presets

`src/state/presets.ts`, 18 presets. `bun tools/engine_tests.ts` now also checks
every preset: each id must exist in `designTokens.json`, each value must be
inside its declared range, each key must belong to the preset's instrument, and
each preset must load through `EngineHost.setParams` + `noteOn` and produce a
finite, non-silent, unclipped note. All 18 pass.

| instrument | presets |
|---|---|
| piano | **Studio Close** (new: lid 18°, XY 35 cm, room 1.2 m), Hamburg Concert Hall, Intimate Prepared Felt |
| rhodes | **Stage 73** (new: depth 0 → mono, no vibrato, amp_blend 94), **'73 Suitcase** (depth 58 → constant-power stereo, twin cab), Close-Gap Bark & Bell |
| wurlitzer | **Bright Reed** (new: 0.55 mm gap, felt 84), **Mellow Reed** (new: 1.7 mm gap, felt 42), 200A Studio Reed, Overdriven Comb Bite |
| clavinet | **Yarn Mute (Dry)** (new: mute 74, no pedals, bridge pickup), **Bridge Pickup Brilliant** (new: 20% bridge, all rockers), D6 Dual-Pickup Funk (A+B), **Both Pickups Out-of-Phase (Thin)** (A−B, 20%/40%) |
| bells | Westminster 14 m, Cathedral Tubular 28 m, Trinidad Steelpan 3.5 m, Tropical 8 m (two distinct locations were already reachable; unchanged) |

The four Clavinet presets now each engage **one** tone tab, so a preset differs
by pickup mode, yarn mute, pedals and EQ rather than by leaving the Medium
low-pass in the chain: Bridge Pickup Brilliant, D6 Dual-Pickup Funk and Both
Pickups Out-of-Phase use Brilliant, Yarn Mute (Dry) uses Treble. `engine_tests`
prints each preset's body centroid and the ordering is the audible one — Yarn
Mute 912 < Out-of-Phase 1457 < Bridge Brilliant 1961 < D6 Funk 3879 Hz.

### 6.4 What did not improve

* **Clavinet C4 band split.** With the shipped Brilliant default (§6.6) the C4
  cell no longer matches: 200–800 0.833 vs 0.950 and 800–2000 0.104 vs 0.039
  (the stacked default held 0.964 / 0.030). One global amp cannot be both bright
  enough for the reference's centroid and dark enough for its band split; §6.6
  records the three-state measurement and why the centroid was preferred. The
  G4 cell that round 6 had broken is fixed by the same change (0.981 / 0.014 →
  0.892 / 0.041 against 0.895 / 0.074).
* **Clavinet sub-200 Hz at C3/G3.** 0.497 / 0.639 against 0.058 / 0.088 (was
  0.689 / 0.873): improved but still 8-9x too heavy. The fundamental is at
  ~0 dB relative to the strongest partial where the reference puts it 9 dB down.
  The researched amp is flat down to 130 Hz and the derivative's zero at DC is
  the only low-end cut the physics gives; reaching the reference would need a
  high-pass at ~250 Hz, which is not the D6's amplifier.
* **Clavinet attack/body centroid.** With the shipped Brilliant default,
  attack 1072–1228 Hz and body 1574–1793 Hz against a reference of 1318–1736 /
  1140–1518: the body is now within 3–14% of the reference at C4/G4 (it was
  46–42% low with the stacked default, 794 / 833 Hz). Two residuals remain. The
  attack is still 30–38% low, because it is a 50 ms window dominated by the
  reference's broadband sample noise and attack layer, and the model's spectrum
  between partials is clean (−99 dBFS floor). And at C3 the body overshoots
  (1793 against 1140): the Brilliant shelf is fixed while the note rises, so one
  tab cannot be right at both ends. §6.6 has the three-state measurement.
* **A single pickup's position comb.** See the comb table: a one-delay-line
  waveguide cannot express it, only the interference between two taps. A
  two-direction waveguide would be the fix, and it would invalidate the round-5
  decay fit.
* **The 4-pin smoother LFO** is not exposed: the brief allowed a preset-level
  choice only, and the two existing controls are spent on rate and depth
  (Stage/Suitcase). Adding a shape switch would mean changing the bridge
  contract, which the brief ruled out unless unavoidable.

### 6.5 Test output

All four suites re-run after the final edits (including the §6.6 default-tab
change):

* `bun tools/engine_tests.ts` — all five engines pass; the preset block passes
  for all 18 presets (e.g. `preset clav-bridge-brilliant: loads and sounds
  (peak=0.383, body centroid=1961 Hz)`). Clavinet: velocity increases level
  (rms40 0.071 → rms127 0.141), extremes peak 0.635 / 0.489.
* `bun tools/analog_tests.ts` — pass; soak peaks 0.569–0.757, no denormals, hiss
  −106.2 dBFS.
* `bun tools/verify_rates.ts` — pass at 44.1/48/88.2/96 kHz (clavinet peak
  0.539 / 0.570 / 0.492 / 0.494, rhodes 0.502–0.708).
* `bun tools/render_engines.ts` — all checks pass (rhodes peak 0.524, centroid
  344 Hz, −83.8 dB early→late; clavinet peak 0.579, centroid **1419 Hz**,
  −76.7 dB; 8-note chords 0.649–0.764; CPU 0.07–0.14×RT single note).
* `bun x tsc --noEmit` — no errors in `src/audio/**`, `src/state/**` or
  `tools/*.ts`; the remaining errors are the pre-existing `three/addons` typings
  in `BellsFace.tsx`.

New round-6 tools (all read-only wrappers around the frozen estimator):
`tools/rhodes_vibrato.ts`, `tools/clav_comb.py`, `tools/clav_release.ts` +
`tools/clav_release.py`, `tools/clav_tone_switch.ts` + `.py`, and
`tools/render_note.ts --pickup-mode A`.

### 6.6 Default tone tab: the instrument was dull because three rockers were down

The researched tone stack makes Medium a 2nd-order low-pass at 1.1 kHz. Round 6
shipped with `medium + treble + brilliant` engaged, which stacked a low-pass under
the two bright shelves: measured against the CC BY 3.0 reference at C4, the body
centroid came out at 794 Hz where the recording sits at 1518 Hz. The D6 has no
"all tabs up" position and players use one, so the default is now **Brilliant
alone**. The engine default, the UI's initial switch state and every measurement
harness were changed together; a preset can still set (and stack) its own
switches, and the four Clavinet presets now each name a single tab (§6.3).

`bun tools/clav_tone_switch.ts` + `python tools/clav_tone_switch.py` render the
same cells in four states and measure them with `measure.py` alone. C4, velocity
45:

| state | attack | body | 200–800 | 800–2000 | 2000–6000 |
|---|---|---|---|---|---|
| reference | 1736 | **1518** | 0.950 | 0.039 | 0.011 |
| (a) old default: Medium+Treble+Brilliant | 460 | 794 | **0.964** | **0.030** | 0.005 |
| (b) **Brilliant only** (chosen) | **1072** | **1721** | 0.833 | 0.104 | 0.062 |
| (c) Treble only | 881 | 1134 | 0.890 | 0.095 | 0.014 |

G4, same measurement:

| state | attack | body | 200–800 | 800–2000 |
|---|---|---|---|---|
| reference | 1635 | 1490 | 0.895 | 0.074 |
| (a) stack | 506 | 833 | 0.981 | 0.014 |
| (b) Brilliant | 1228 | 1574 | 0.892 | 0.041 |
| (c) Treble | 996 | 1151 | 0.936 | 0.044 |

**Choice: Brilliant.** It is the closest single tab to the reference centroid on
both windows at both C4 and G4 (body 1721 vs 1518 and 1574 vs 1490), and the
follow-up's parenthetical — "Brilliant, or Treble if that measures closer" — does
not fire: Treble's body centroid is 1134 Hz at C4, 25% low, and 1151 Hz at G4.

**The C4 band match does regress, and no single tab avoids it.** Brilliant's C4
bands are 0.833 / 0.104 / 0.062 against 0.950 / 0.039 / 0.011; Treble, the
band-safer of the two, is 0.890 / 0.095 / 0.014, i.e. it still puts 2.4x the
reference's energy in 800–2000 Hz and is worse than round 5's 0.060. So the
condition "without regressing the C4 band match" is unsatisfiable with one tab —
the stacked default was the only state that held that cell. The cost is
accepted because (i) the follow-up's parenthetical selects Brilliant, (ii) the G4
cell that round 6 had made five times too dark is fixed (0.981 / 0.014 →
0.892 / 0.041), and (iii) the aggregate error over the two named bands across
all four notes falls 1.351 → 1.035 (all four bands: 2.14 → 2.12). The
2000–6000 band is the one that grows everywhere (0.062 at C4 against 0.011), and
it is the diagnostic that says the added brightness is real harmonic energy, not
the reference's broadband sample noise. Nothing was retuned to hide it: the amp
shelves (130 Hz / 4 kHz) and the rocker corners are untouched, as instructed.



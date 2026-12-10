//! Compares the DSP grid analysis with *Beat This!* `small0` / `final0`
//! (plan S14). Synthetic grooves have exact ground truth; real files (never
//! committed) are compared against each other.
//!
//! Usage:
//! `cargo run -p lwh-core --release --features ml --example ml_benchmark -- \
//!     --models <dir-with-onnx> [--only dsp|small0|final0] [audio files…]`

// Developer benchmark (not shipped): panicking on broken inputs is fine.
#![allow(clippy::unwrap_used, clippy::print_stdout, clippy::print_stderr)]

use std::f64::consts::TAU;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use lwh_core::analysis::beat_this::onnx::analyze_grid_onnx;
use lwh_core::analysis::{AnalysisMethod, GridAnalysis, MlModelVariant, analyze_grid};
use lwh_core::audio::{ANALYSIS_SAMPLE_RATE, decode_file, prepare_analysis_buffer};
use lwh_core::project::Grid;

const SR: u32 = ANALYSIS_SAMPLE_RATE;

/// Deterministic PRNG (mulberry32).
struct Rng(u32);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let mut z = self.0;
        z = (z ^ (z >> 15)).wrapping_mul(z | 1);
        z ^= z >> 7;
        z = z.wrapping_mul(z | 61);
        f64::from(z ^ (z >> 14)) / f64::from(u32::MAX) * 2.0 - 1.0
    }
}

struct Case {
    name: String,
    samples: Vec<f32>,
    truth: Grid,
    /// True beat times (s) and whether each is a downbeat.
    beats: Vec<(f64, bool)>,
}

/// Tempo map piece: `bars` bars at `bpm`.
#[derive(Clone, Copy)]
struct Part {
    bpm: f64,
    bars: usize,
}

const CHORDS: [[f64; 3]; 4] = [
    [220.0, 261.63, 329.63], // Am
    [174.61, 220.0, 261.63], // F
    [261.63, 329.63, 392.0], // C
    [196.0, 246.94, 293.66], // G
];

#[allow(clippy::too_many_arguments)]
fn groove(
    name: &str,
    parts: &[Part],
    per_bar: usize,
    offset: f64,
    swing: bool,
    noise: f64,
    drums_from_bar: usize,
    seed: u32,
) -> Case {
    let total: f64 = offset
        + parts
            .iter()
            .map(|p| p.bars as f64 * per_bar as f64 * 60.0 / p.bpm)
            .sum::<f64>()
        + 1.5;
    let n = (total * f64::from(SR)) as usize;
    let mut out = vec![0.0f64; n];
    let mut rng = Rng(seed);
    for s in out.iter_mut() {
        *s += rng.next() * noise;
    }
    let add = |out: &mut Vec<f64>, at: f64, len: f64, f: &mut dyn FnMut(f64) -> f64| {
        let start = (at * f64::from(SR)).round() as usize;
        let count = (len * f64::from(SR)) as usize;
        for i in 0..count {
            let Some(slot) = out.get_mut(start + i) else {
                break;
            };
            *slot += f(i as f64 / f64::from(SR));
        }
    };
    let mut beats = Vec::new();
    let mut segments = Vec::new();
    let mut t = offset;
    let mut bar_index = 0usize;
    for part in parts {
        let beat = 60.0 / part.bpm;
        segments.push(lwh_core::project::TempoSegment {
            start_bar: bar_index as u32,
            bpm: part.bpm,
            start_sec: t,
        });
        for _ in 0..part.bars {
            let chord = CHORDS[bar_index % 4];
            let bar_len = beat * per_bar as f64;
            // Pad + bass across the bar (harmonic change on each downbeat).
            add(&mut out, t, bar_len, &mut |x| {
                let env = (x / 0.02).min(1.0) * (1.0 - x / bar_len).max(0.0).sqrt();
                let pad: f64 = chord.iter().map(|f| (TAU * f * x).sin()).sum::<f64>() * 0.05;
                let bass = (TAU * chord[0] / 2.0 * x).sin() * 0.18 * (-x * 1.5).exp();
                (pad + bass) * env
            });
            let drums = bar_index >= drums_from_bar;
            for b in 0..per_bar {
                let bt = t + b as f64 * beat;
                beats.push((bt, b == 0));
                if !drums {
                    continue;
                }
                let kick = if per_bar == 3 {
                    b == 0
                } else {
                    b == 0 || b == 2
                };
                if kick {
                    add(&mut out, bt, 0.3, &mut |x| {
                        let f = 50.0 + 70.0 * (-x * 30.0).exp();
                        (TAU * f * x).sin() * (-x * 12.0).exp() * 0.9
                    });
                }
                let snare = if per_bar == 3 {
                    b != 0
                } else {
                    b == 1 || b == 3
                };
                if snare {
                    let mut r = Rng(seed ^ (bar_index as u32 * 31 + b as u32));
                    add(&mut out, bt, 0.18, &mut |x| {
                        ((TAU * 190.0 * x).sin() * 0.3 + r.next() * 0.5) * (-x * 22.0).exp()
                    });
                }
                // Hats on eighths (swung: second eighth late).
                for (k, frac) in [0.0, if swing { 0.66 } else { 0.5 }].iter().enumerate() {
                    let mut r = Rng(seed ^ (bar_index as u32 * 97 + b as u32 * 7 + k as u32));
                    let mut prev = 0.0;
                    add(&mut out, bt + frac * beat, 0.05, &mut |x| {
                        let w = r.next();
                        let hp = w - prev;
                        prev = w;
                        hp * 0.12 * (-x * 80.0).exp()
                    });
                }
            }
            t += bar_len;
            bar_index += 1;
        }
    }
    let peak = out.iter().fold(0.0f64, |m, v| m.max(v.abs())).max(1e-9);
    let samples = out.iter().map(|v| (v / peak * 0.8) as f32).collect();
    let first = parts[0];
    let truth = Grid {
        bpm: first.bpm,
        beats_per_bar: per_bar as u32,
        beat_unit: 4,
        first_downbeat_sec: offset,
        source: lwh_core::project::GridSource::Analysis,
        locked: false,
        tempo_segments: if parts.len() > 1 {
            segments
        } else {
            Vec::new()
        },
    };
    Case {
        name: name.to_owned(),
        samples,
        truth,
        beats,
    }
}

fn synthetic_set() -> Vec<Case> {
    let p = |bpm, bars| Part { bpm, bars };
    vec![
        groove("4/4 70 BPM", &[p(70.0, 12)], 4, 0.42, false, 0.01, 0, 1),
        groove(
            "4/4 86 BPM swing",
            &[p(86.0, 14)],
            4,
            0.18,
            true,
            0.01,
            0,
            2,
        ),
        groove("4/4 92 BPM", &[p(92.0, 14)], 4, 0.0, false, 0.02, 0, 3),
        groove(
            "4/4 100 BPM noisy",
            &[p(100.0, 16)],
            4,
            0.61,
            false,
            0.08,
            0,
            4,
        ),
        groove("4/4 120 BPM", &[p(120.0, 16)], 4, 0.25, false, 0.01, 0, 5),
        groove(
            "4/4 128 BPM pad intro",
            &[p(128.0, 18)],
            4,
            0.33,
            false,
            0.01,
            2,
            6,
        ),
        groove("4/4 140 BPM", &[p(140.0, 18)], 4, 0.05, false, 0.01, 0, 7),
        groove("4/4 174 BPM", &[p(174.0, 20)], 4, 0.12, false, 0.01, 0, 8),
        groove("3/4 96 BPM", &[p(96.0, 16)], 3, 0.3, false, 0.01, 0, 9),
        groove("3/4 150 BPM", &[p(150.0, 20)], 3, 0.0, false, 0.01, 0, 10),
        groove(
            "tempo 102→86",
            &[p(102.0, 4), p(86.0, 14)],
            4,
            0.65,
            false,
            0.01,
            0,
            11,
        ),
        groove(
            "tempo 85→101",
            &[p(85.0, 5), p(101.0, 14)],
            4,
            0.84,
            false,
            0.01,
            0,
            12,
        ),
    ]
}

/// Beat times and downbeat flags implied by a grid.
fn grid_beats(grid: &Grid, duration: f64) -> Vec<(f64, bool)> {
    let mut out = Vec::new();
    let per_bar = i64::from(grid.beats_per_bar.max(1));
    let mut i: i64 = 0;
    loop {
        let t = grid.beat_time_sec(i);
        if t > duration || i > 100_000 {
            break;
        }
        out.push((t, i.rem_euclid(per_bar) == 0));
        i += 1;
    }
    out
}

/// F-measure with ±70 ms tolerance (MIREX beat evaluation).
fn f_measure(estimated: &[f64], reference: &[f64]) -> f64 {
    if estimated.is_empty() || reference.is_empty() {
        return 0.0;
    }
    let mut used = vec![false; estimated.len()];
    let mut hits = 0usize;
    for r in reference {
        if let Some((j, _)) = estimated
            .iter()
            .enumerate()
            .filter(|(j, e)| !used[*j] && (*e - r).abs() <= 0.07)
            .min_by(|a, b| (a.1 - r).abs().partial_cmp(&(b.1 - r).abs()).unwrap())
        {
            used[j] = true;
            hits += 1;
        }
    }
    let p = hits as f64 / estimated.len() as f64;
    let rc = hits as f64 / reference.len() as f64;
    if p + rc == 0.0 {
        0.0
    } else {
        2.0 * p * rc / (p + rc)
    }
}

/// Mean |error| of matched beats in ms.
fn mean_offset_ms(estimated: &[f64], reference: &[f64]) -> f64 {
    let errs: Vec<f64> = reference
        .iter()
        .filter_map(|r| {
            estimated
                .iter()
                .map(|e| (e - r).abs())
                .filter(|d| *d <= 0.07)
                .min_by(|a, b| a.partial_cmp(b).unwrap())
        })
        .collect();
    if errs.is_empty() {
        f64::NAN
    } else {
        errs.iter().sum::<f64>() / errs.len() as f64 * 1000.0
    }
}

fn run(
    method: AnalysisMethod,
    samples: &[f32],
    models: &Path,
) -> (Result<GridAnalysis, String>, f64) {
    let cancel = AtomicBool::new(false);
    let started = Instant::now();
    let result = match method {
        AnalysisMethod::Dsp => analyze_grid(samples, SR, &cancel, &mut |_| {}),
        AnalysisMethod::Small0 | AnalysisMethod::Final0 => {
            let variant = if method == AnalysisMethod::Small0 {
                MlModelVariant::Small0
            } else {
                MlModelVariant::Final0
            };
            analyze_grid_onnx(
                samples,
                SR,
                &models.join(variant.info().file_name),
                method,
                &cancel,
                &mut |_| {},
            )
        }
    };
    (
        result.map_err(|e| e.to_string()),
        started.elapsed().as_secs_f64() * 1000.0,
    )
}

fn describe(g: &GridAnalysis) -> String {
    let mut s = format!(
        "{:.2} BPM {}/{} first {:.3}s conf {:.2}",
        g.bpm, g.beats_per_bar, g.beat_unit, g.first_downbeat_sec, g.confidence
    );
    if g.tempo_segments.len() > 1 {
        let segs: Vec<String> = g
            .tempo_segments
            .iter()
            .map(|t| {
                format!(
                    "bar {} {:.2} BPM @{:.3}s",
                    t.start_bar + 1,
                    t.bpm,
                    t.start_sec
                )
            })
            .collect();
        s.push_str(&format!(" segments [{}]", segs.join(", ")));
    }
    s
}

#[allow(clippy::print_stdout, clippy::print_stderr)]
fn main() {
    let mut args = std::env::args().skip(1);
    let mut models = PathBuf::from("models");
    let mut only: Option<AnalysisMethod> = None;
    let mut files = Vec::new();
    let mut synthetic = true;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--models" => models = PathBuf::from(args.next().unwrap_or_default()),
            "--only" => {
                only = match args.next().as_deref() {
                    Some("dsp") => Some(AnalysisMethod::Dsp),
                    Some("small0") => Some(AnalysisMethod::Small0),
                    Some("final0") => Some(AnalysisMethod::Final0),
                    _ => None,
                }
            }
            "--no-synthetic" => synthetic = false,
            _ => files.push(PathBuf::from(arg)),
        }
    }
    let methods: Vec<AnalysisMethod> = match only {
        Some(m) => vec![m],
        None => vec![
            AnalysisMethod::Dsp,
            AnalysisMethod::Small0,
            AnalysisMethod::Final0,
        ],
    };

    if std::env::var_os("LWH_ML_PROFILE").is_some() {
        use lwh_core::analysis::beat_this::onnx::BeatThisSession;
        use lwh_core::analysis::beat_this::{LogMelFrontend, N_MELS};
        for v in MlModelVariant::ALL {
            let t = Instant::now();
            let mut s = BeatThisSession::load(&models.join(v.info().file_name)).unwrap();
            let load = t.elapsed().as_secs_f64() * 1000.0;
            let cancel = AtomicBool::new(false);
            let audio: Vec<f32> = (0..30 * SR as usize)
                .map(|i| ((i as f32) * 0.01).sin())
                .collect();
            let t = Instant::now();
            let spect = LogMelFrontend::new().compute(&audio, &cancel).unwrap();
            let fe = t.elapsed().as_secs_f64() * 1000.0;
            let opts = ort::session::RunOptions::new().unwrap();
            let rows = 1500.min(spect.len() / N_MELS);
            for _ in 0..3 {
                let t = Instant::now();
                s.run_chunk(&spect[..rows * N_MELS], rows, &opts).unwrap();
                println!(
                    "{v:?}: load {load:.0} ms, frontend(30s) {fe:.0} ms, chunk {:.0} ms",
                    t.elapsed().as_secs_f64() * 1000.0
                );
            }
        }
        return;
    }
    if synthetic {
        println!("== synthetic set (ground truth) ==");
        let cases = synthetic_set();
        for method in &methods {
            let (mut f_sum, mut df_sum, mut ms, mut bpm_ok, mut meter_ok, mut db_ok, mut seg_ok) =
                (0.0, 0.0, 0.0, 0, 0, 0, 0);
            let mut off_sum = 0.0;
            let mut off_n = 0usize;
            for case in &cases {
                let duration = case.samples.len() as f64 / f64::from(SR);
                let (result, elapsed) = run(*method, &case.samples, &models);
                ms += elapsed;
                let Ok(g) = result else {
                    println!(
                        "  {:?} {:<24} FAILED {}",
                        method,
                        case.name,
                        result.unwrap_err()
                    );
                    continue;
                };
                let grid = g.clone().into_grid();
                let est = grid_beats(&grid, duration);
                let est_beats: Vec<f64> = est.iter().map(|b| b.0).collect();
                let est_down: Vec<f64> = est.iter().filter(|b| b.1).map(|b| b.0).collect();
                let ref_beats: Vec<f64> = case.beats.iter().map(|b| b.0).collect();
                let ref_down: Vec<f64> = case.beats.iter().filter(|b| b.1).map(|b| b.0).collect();
                let f = f_measure(&est_beats, &ref_beats);
                let df = f_measure(&est_down, &ref_down);
                let off = mean_offset_ms(&est_beats, &ref_beats);
                if off.is_finite() {
                    off_sum += off;
                    off_n += 1;
                }
                f_sum += f;
                df_sum += df;
                if (g.bpm - case.truth.bpm).abs() <= 0.5 {
                    bpm_ok += 1;
                }
                if g.beats_per_bar == case.truth.beats_per_bar {
                    meter_ok += 1;
                }
                if (g.first_downbeat_sec - case.truth.first_downbeat_sec).abs() <= 0.015 {
                    db_ok += 1;
                }
                let segs_expected = case.truth.tempo_segments.len().max(1);
                if g.tempo_segments.len().max(1) == segs_expected {
                    seg_ok += 1;
                }
                println!(
                    "  {:?} {:<24} F {:.3} downbeat-F {:.3} offset {:>5.1} ms  {} ({:.0} ms)",
                    method,
                    case.name,
                    f,
                    df,
                    off,
                    describe(&g),
                    elapsed
                );
            }
            let n = cases.len() as f64;
            println!(
                "SUMMARY {:?}: beat-F {:.3} · downbeat-F {:.3} · mean offset {:.1} ms · BPM ±0.5 {}/{} · meter {}/{} · first downbeat ±15 ms {}/{} · segments {}/{} · total {:.0} ms",
                method,
                f_sum / n,
                df_sum / n,
                off_sum / off_n.max(1) as f64,
                bpm_ok,
                cases.len(),
                meter_ok,
                cases.len(),
                db_ok,
                cases.len(),
                seg_ok,
                cases.len(),
                ms
            );
        }
    }

    for file in &files {
        println!("== {} ==", file.display());
        let decoded = match decode_file(file) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("decode failed: {e}");
                continue;
            }
        };
        let Ok(mono) =
            prepare_analysis_buffer(&decoded.samples, decoded.channels, decoded.sample_rate)
        else {
            eprintln!("resample failed");
            continue;
        };
        let duration = mono.len() as f64 / f64::from(SR);
        let mut grids: Vec<(AnalysisMethod, Grid)> = Vec::new();
        for method in &methods {
            let (result, elapsed) = run(*method, &mono, &models);
            match result {
                Ok(g) => {
                    println!(
                        "  {:?}: {} ({:.0} ms for {:.1} s)",
                        method,
                        describe(&g),
                        elapsed,
                        duration
                    );
                    grids.push((*method, g.into_grid()));
                }
                Err(e) => println!("  {method:?}: FAILED {e}"),
            }
        }
        // Structure under each grid: section boundaries in seconds (S06).
        let mut bounds: Vec<Vec<f64>> = Vec::new();
        for (method, grid) in &grids {
            let cancel = AtomicBool::new(false);
            let t = Instant::now();
            match lwh_core::analysis::structure::analyze_structure(
                &mono,
                SR,
                grid,
                &cancel,
                &mut |_| {},
            ) {
                Ok(st) => {
                    let b: Vec<f64> = st
                        .sections
                        .iter()
                        .map(|sec| grid.bar_start_sec(i64::from(sec.start_bar)))
                        .collect();
                    let labels: Vec<String> = st
                        .sections
                        .iter()
                        .map(|sec| format!("{:?}@{}", sec.kind, sec.start_bar + 1))
                        .collect();
                    println!(
                        "  structure {method:?} ({:.0} ms): {}",
                        t.elapsed().as_secs_f64() * 1000.0,
                        labels.join(" ")
                    );
                    bounds.push(b);
                }
                Err(e) => {
                    println!("  structure {method:?}: FAILED {e}");
                    bounds.push(Vec::new());
                }
            }
        }
        for i in 0..bounds.len() {
            for j in i + 1..bounds.len() {
                let hits = bounds[i]
                    .iter()
                    .filter(|a| bounds[j].iter().any(|b| (*a - b).abs() <= 0.5))
                    .count();
                println!(
                    "  structure boundaries {:?}↔{:?}: {hits} of {}/{} within ±0.5 s",
                    grids[i].0,
                    grids[j].0,
                    bounds[i].len(),
                    bounds[j].len()
                );
            }
        }
        for i in 0..grids.len() {
            for j in i + 1..grids.len() {
                let a: Vec<f64> = grid_beats(&grids[i].1, duration)
                    .iter()
                    .map(|b| b.0)
                    .collect();
                let b: Vec<f64> = grid_beats(&grids[j].1, duration)
                    .iter()
                    .map(|b| b.0)
                    .collect();
                let ad: Vec<f64> = grid_beats(&grids[i].1, duration)
                    .iter()
                    .filter(|b| b.1)
                    .map(|b| b.0)
                    .collect();
                let bd: Vec<f64> = grid_beats(&grids[j].1, duration)
                    .iter()
                    .filter(|b| b.1)
                    .map(|b| b.0)
                    .collect();
                println!(
                    "  agreement {:?}↔{:?}: beat-F {:.3} · downbeat-F {:.3}",
                    grids[i].0,
                    grids[j].0,
                    f_measure(&a, &b),
                    f_measure(&ad, &bd)
                );
            }
        }
    }
}

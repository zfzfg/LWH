//! ONNX Runtime integration of the precise analysis (plan S14, feature `ml`).
//!
//! The models are never committed. Set `LWH_ML_MODELS` to a folder with
//! `beat_this_small0.onnx` / `beat_this_final0.onnx` to run the end-to-end
//! checks; without it only the error paths run.
#![cfg(feature = "ml")]
#![allow(clippy::unwrap_used)]

use std::f64::consts::TAU;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use lwh_core::analysis::beat_this::onnx::{BeatThisSession, analyze_grid_onnx};
use lwh_core::analysis::{AnalysisMethod, MlModelVariant};
use lwh_core::{Error, ErrorCode};

const SR: u32 = 22_050;

fn models_dir() -> Option<PathBuf> {
    std::env::var_os("LWH_ML_MODELS").map(PathBuf::from)
}

/// 20 bars of a 4/4 groove at `bpm` (kick 1+3, snare 2+4, eighth hats, a
/// chord change per bar) starting at `offset`.
fn groove(bpm: f64, offset: f64) -> Vec<f32> {
    let beat = 60.0 / bpm;
    let total = offset + 80.0 * beat + 1.0;
    let mut out = vec![0.0f64; (total * f64::from(SR)) as usize];
    let mut add = |at: f64, len: f64, f: &dyn Fn(f64) -> f64| {
        let start = (at * f64::from(SR)) as usize;
        for i in 0..(len * f64::from(SR)) as usize {
            if let Some(s) = out.get_mut(start + i) {
                *s += f(i as f64 / f64::from(SR));
            }
        }
    };
    let roots = [110.0, 87.3, 130.8, 98.0];
    for bar in 0..20 {
        let t0 = offset + bar as f64 * 4.0 * beat;
        let root = roots[bar % 4];
        add(t0, 4.0 * beat, &|x| {
            (TAU * root * x).sin() * 0.12 * (-x * 1.2).exp()
        });
        for b in 0..4 {
            let t = t0 + b as f64 * beat;
            if b % 2 == 0 {
                add(t, 0.3, &|x| {
                    (TAU * (50.0 + 70.0 * (-x * 30.0).exp()) * x).sin() * (-x * 12.0).exp()
                });
            } else {
                add(t, 0.15, &|x| {
                    ((x * 12_345.678).sin() * 43_758.545).fract() * 0.5 * (-x * 25.0).exp()
                });
            }
            for e in [0.0, 0.5] {
                add(t + e * beat, 0.04, &|x| {
                    ((x * 98_765.4).sin() * 12_345.6).fract() * 0.1 * (-x * 90.0).exp()
                });
            }
        }
    }
    out.iter().map(|v| (v * 0.4) as f32).collect()
}

#[test]
fn loading_a_non_onnx_file_is_an_inference_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("broken.onnx");
    std::fs::write(&path, b"definitely not a protobuf").unwrap();
    let err = BeatThisSession::load(&path).unwrap_err();
    assert_eq!(err.code(), ErrorCode::MlInference);
    assert!(matches!(
        BeatThisSession::load(&dir.path().join("missing.onnx")),
        Err(Error::NotFound(_))
    ));
}

#[test]
fn models_track_a_groove_end_to_end() {
    let Some(dir) = models_dir() else {
        return;
    };
    let samples = groove(96.0, 0.37);
    for variant in MlModelVariant::ALL {
        let path = dir.join(variant.info().file_name);
        if !path.is_file() {
            continue;
        }
        let cancel = AtomicBool::new(false);
        let mut stages = Vec::new();
        let g = analyze_grid_onnx(
            &samples,
            SR,
            &path,
            AnalysisMethod::from(variant),
            &cancel,
            &mut |p| stages.push(p.percent),
        )
        .unwrap();
        assert_eq!(g.method, AnalysisMethod::from(variant));
        assert!((g.bpm - 96.0).abs() < 0.5, "{variant:?}: {}", g.bpm);
        assert_eq!(g.beats_per_bar, 4);
        assert!(
            (g.first_downbeat_sec - 0.37).abs() < 0.02,
            "{variant:?}: {}",
            g.first_downbeat_sec
        );
        assert_eq!(stages.last(), Some(&100));
    }
}

#[test]
fn cancelling_stops_the_ml_analysis() {
    let Some(dir) = models_dir() else {
        return;
    };
    let path = dir.join(MlModelVariant::Small0.info().file_name);
    if !path.is_file() {
        return;
    }
    let samples = groove(120.0, 0.0);
    let cancel = AtomicBool::new(false);
    let result = analyze_grid_onnx(
        &samples,
        SR,
        &path,
        AnalysisMethod::Small0,
        &cancel,
        &mut |p| {
            if p.percent >= 10 {
                cancel.store(true, Ordering::Relaxed);
            }
        },
    );
    assert!(matches!(result, Err(Error::Cancelled)), "{result:?}");
}

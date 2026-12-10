//! ONNX Runtime session for *Beat This!* (Cargo feature `ml`, plan S14).
//!
//! ONNX Runtime is linked statically from the `ort` crate's prebuilt binaries,
//! so an `ml` build needs no extra DLL next to the executable. The model file
//! itself is never bundled; the app downloads it on request (D55).

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use ort::session::{RunOptions, Session, builder::GraphOptimizationLevel};
use ort::value::TensorRef;

use super::{AnalysisMethod, N_MELS, analyze_grid_with_model};
use crate::analysis::{AnalysisProgress, GridAnalysis};
use crate::{Error, Result};

fn inference_error(context: &str, err: impl std::fmt::Display) -> Error {
    Error::Inference(format!("{context}: {err}"))
}

fn environment() -> Result<&'static ort::environment::Environment> {
    static ENV: OnceLock<std::result::Result<ort::environment::Environment, String>> =
        OnceLock::new();
    ENV.get_or_init(|| {
        ort::init()
            .with_name("lwh")
            .with_telemetry(false)
            .build()
            .map_err(|e| e.to_string())
    })
    .as_ref()
    .map_err(|e| inference_error("onnx runtime init", e))
}

/// A loaded *Beat This!* model.
pub struct BeatThisSession {
    session: Session,
}

impl std::fmt::Debug for BeatThisSession {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BeatThisSession").finish_non_exhaustive()
    }
}

impl BeatThisSession {
    /// Loads an ONNX file (input `[batch, frames, 128]`, outputs beat and
    /// downbeat logits `[batch, frames]`).
    pub fn load(path: &Path) -> Result<Self> {
        if !path.is_file() {
            return Err(Error::NotFound(path.to_path_buf()));
        }
        // Measured on a 20-thread CPU: 6 intra-op threads are fastest (more
        // threads only add synchronisation), and half the logical cores keep
        // the UI and audio responsive on smaller machines.
        let threads = (std::thread::available_parallelism().map_or(4, std::num::NonZero::get) / 2)
            .clamp(1, 6);
        let builder = Session::builder(environment()?)
            .map_err(|e| inference_error("session builder", e))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| inference_error("session options", e))?
            .with_intra_threads(threads)
            .map_err(|e| inference_error("session options", e))?
            // Memory pattern planning off: measured peak 1.42 → 0.79 GB
            // (small0) at unchanged speed; disabling the arena as well saves
            // another ~0.1 GB but costs ~90 % runtime. The session (and its
            // arena) is dropped right after each analysis.
            .with_memory_pattern(false)
            .map_err(|e| inference_error("session options", e))?;
        let mut builder = builder;
        let session = builder
            .commit_from_file(path)
            .map_err(|e| inference_error("load model", e))?;
        if session.inputs().len() != 1 || session.outputs().len() < 2 {
            return Err(Error::Inference(format!(
                "unexpected model signature: {} inputs, {} outputs",
                session.inputs().len(),
                session.outputs().len()
            )));
        }
        Ok(Self { session })
    }

    /// Runs one chunk (`rows × 128`, row-major); returns beat and downbeat
    /// logits. `options` lets another thread terminate the run.
    pub fn run_chunk(
        &mut self,
        chunk: &[f32],
        rows: usize,
        options: &RunOptions,
    ) -> Result<(Vec<f32>, Vec<f32>)> {
        if chunk.len() != rows * N_MELS {
            return Err(Error::InvalidArgument("chunk size mismatch".into()));
        }
        let input = TensorRef::from_array_view(([1usize, rows, N_MELS], chunk))
            .map_err(|e| inference_error("input tensor", e))?;
        let outputs = self
            .session
            .run_with_options(ort::inputs![input], options)
            .map_err(|e| inference_error("run", e))?;
        let extract = |index: usize| -> Result<Vec<f32>> {
            let (_, data) = outputs[index]
                .try_extract_tensor::<f32>()
                .map_err(|e| inference_error("output tensor", e))?;
            Ok(data.to_vec())
        };
        Ok((extract(0)?, extract(1)?))
    }
}

/// Analyses a 22 050 Hz mono buffer with the model at `model_path`.
pub fn analyze_grid_onnx(
    samples: &[f32],
    sample_rate: u32,
    model_path: &Path,
    method: AnalysisMethod,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<GridAnalysis> {
    let mut session = BeatThisSession::load(model_path)?;
    let options = Arc::new(RunOptions::new().map_err(|e| inference_error("run options", e))?);
    // A watcher terminates the running ONNX call when `cancel` flips, so a
    // cancelled analysis stops inside a 30-s chunk instead of after it.
    let stop = AtomicBool::new(false);
    let result = std::thread::scope(|scope| {
        let watcher = scope.spawn(|| {
            while !stop.load(Ordering::Relaxed) {
                if cancel.load(Ordering::Relaxed) {
                    let _ = options.terminate();
                    break;
                }
                std::thread::sleep(Duration::from_millis(40));
            }
        });
        let mut model = |chunk: &[f32], rows: usize| session.run_chunk(chunk, rows, &options);
        let result = analyze_grid_with_model(
            samples,
            sample_rate,
            method,
            &mut model,
            cancel,
            on_progress,
        );
        stop.store(true, Ordering::Relaxed);
        let _ = watcher.join();
        result
    });
    match result {
        Err(Error::Inference(_)) if cancel.load(Ordering::Relaxed) => Err(Error::Cancelled),
        other => other,
    }
}

//! Optional precise analysis with *Beat This!* (plan S14, D55): model
//! catalogue status, verified downloads into `<data>/models/` and the choice
//! of the analyser for `analysis_grid`.
//!
//! The IPC surface is identical with and without the Cargo feature `ml`
//! (bindings never drift); without it [`ML_SUPPORTED`] is `false`, installs
//! are refused with `mlUnavailable` and the grid analysis always uses DSP.

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use lwh_core::analysis::{AnalysisMethod, MlModelVariant};
use serde::Serialize;
use sha2::{Digest, Sha256};
use specta::Type;

use crate::error::CommandError;
use crate::storage::settings::Settings;

/// Whether this build can run the ML analysis (Cargo feature `ml`).
pub const ML_SUPPORTED: bool = cfg!(feature = "ml");

/// Error code: the build has no ML support.
pub const ML_UNAVAILABLE: &str = "mlUnavailable";
/// Error code: the download failed (network, HTTP status, size).
pub const ML_DOWNLOAD_FAILED: &str = "mlDownloadFailed";
/// Error code: the downloaded file does not match the pinned SHA-256.
pub const ML_CHECKSUM_MISMATCH: &str = "mlChecksumMismatch";

fn ml_error(code: &str, message: impl Into<String>) -> CommandError {
    CommandError {
        code: code.to_owned(),
        message: message.into(),
        details: None,
    }
}

/// Install state of one model variant.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MlModelStatus {
    /// Variant described.
    pub variant: MlModelVariant,
    /// Model file present with the expected size.
    pub installed: bool,
    /// Download size in bytes.
    pub bytes: u32,
    /// A download of this variant is running.
    pub downloading: bool,
}

/// State of the precise analysis feature.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MlStatus {
    /// The build contains ONNX Runtime (feature `ml`).
    pub supported: bool,
    /// Where models are stored (portable: below `data/`).
    pub models_dir: String,
    /// Both variants, smallest first.
    pub models: Vec<MlModelStatus>,
}

/// Download progress of a model file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MlDownloadProgress {
    /// Variant being downloaded.
    pub variant: MlModelVariant,
    /// Bytes received so far.
    pub received_bytes: u32,
    /// Expected total size in bytes.
    pub total_bytes: u32,
}

/// Running downloads (one cancellation token per variant).
#[derive(Debug, Default)]
pub struct MlStore {
    downloads: Mutex<HashMap<MlModelVariant, Arc<AtomicBool>>>,
}

impl MlStore {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<MlModelVariant, Arc<AtomicBool>>> {
        self.downloads
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Registers a download; `None` if one is already running for `variant`.
    pub fn begin(&self, variant: MlModelVariant) -> Option<Arc<AtomicBool>> {
        let mut guard = self.lock();
        if guard.contains_key(&variant) {
            return None;
        }
        let token = Arc::new(AtomicBool::new(false));
        guard.insert(variant, Arc::clone(&token));
        Some(token)
    }

    /// Ends the download of `variant` (success, failure or cancel).
    pub fn finish(&self, variant: MlModelVariant) {
        self.lock().remove(&variant);
    }

    /// Requests cancellation of a running download.
    pub fn cancel(&self, variant: MlModelVariant) {
        if let Some(token) = self.lock().get(&variant) {
            token.store(true, Ordering::Relaxed);
        }
    }

    /// Whether a download of `variant` is running.
    pub fn is_downloading(&self, variant: MlModelVariant) -> bool {
        self.lock().contains_key(&variant)
    }
}

/// Path of a variant's model file below `models_dir`.
pub fn model_path(models_dir: &Path, variant: MlModelVariant) -> PathBuf {
    models_dir.join(variant.info().file_name)
}

/// Whether the model file exists with its pinned size (the SHA-256 was
/// verified before the atomic rename that created it).
pub fn is_installed(models_dir: &Path, variant: MlModelVariant) -> bool {
    std::fs::metadata(model_path(models_dir, variant))
        .is_ok_and(|m| m.is_file() && m.len() == variant.info().bytes)
}

/// Current feature state for the settings UI.
pub fn status(models_dir: &Path, store: &MlStore) -> MlStatus {
    MlStatus {
        supported: ML_SUPPORTED,
        models_dir: models_dir.display().to_string(),
        models: MlModelVariant::ALL
            .iter()
            .map(|&variant| MlModelStatus {
                variant,
                installed: is_installed(models_dir, variant),
                bytes: u32::try_from(variant.info().bytes).unwrap_or(u32::MAX),
                downloading: store.is_downloading(variant),
            })
            .collect(),
    }
}

/// The analyser `analysis_grid` should use: the selected ML variant when the
/// build supports it, the user enabled it and the model is installed;
/// otherwise DSP (unchanged S05 behaviour).
pub fn selected_method(
    models_dir: &Path,
    settings: &Settings,
) -> (AnalysisMethod, Option<PathBuf>) {
    if !ML_SUPPORTED || !settings.ml_analysis_enabled {
        return (AnalysisMethod::Dsp, None);
    }
    let variant = settings.ml_model_variant;
    if !is_installed(models_dir, variant) {
        return (AnalysisMethod::Dsp, None);
    }
    (
        AnalysisMethod::from(variant),
        Some(model_path(models_dir, variant)),
    )
}

/// Removes an installed model (and any partial download).
pub fn remove(models_dir: &Path, variant: MlModelVariant) -> Result<(), CommandError> {
    let path = model_path(models_dir, variant);
    for target in [path.clone(), part_path(&path)] {
        match std::fs::remove_file(&target) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(CommandError::from(lwh_core::Error::io(&target, err))),
        }
    }
    Ok(())
}

fn part_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    path.with_file_name(name)
}

/// Expected properties of a download.
#[derive(Debug, Clone)]
pub struct DownloadSpec {
    /// Source URL (HTTPS; plain HTTP only for loopback tests).
    pub url: String,
    /// Expected lower-case SHA-256.
    pub sha256: String,
    /// Expected size in bytes.
    pub bytes: u64,
}

impl DownloadSpec {
    /// The pinned spec of a catalogue variant.
    pub fn for_variant(variant: MlModelVariant) -> Self {
        let info = variant.info();
        Self {
            url: info.url.to_owned(),
            sha256: info.sha256.to_owned(),
            bytes: info.bytes,
        }
    }
}

/// HTTP client for model downloads (no overall timeout – 83 MB on a slow
/// line takes a while –, but connect and per-read timeouts).
pub fn download_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .user_agent("LWH")
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

/// Streams `spec.url` into `<dest>.part`, hashing on the fly; renames to
/// `dest` only when size and SHA-256 match. Any failure or cancellation
/// removes the partial file. `on_progress` gets `(received, total)`.
pub async fn download_verified(
    client: &reqwest::Client,
    spec: &DownloadSpec,
    dest: &Path,
    cancel: &AtomicBool,
    on_progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(), CommandError> {
    let is_loopback =
        spec.url.starts_with("http://127.0.0.1") || spec.url.starts_with("http://localhost");
    if !spec.url.starts_with("https://") && !is_loopback {
        return Err(ml_error(
            ML_DOWNLOAD_FAILED,
            "model downloads require https",
        ));
    }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| CommandError::from(lwh_core::Error::io(parent, e)))?;
    }
    let part = part_path(dest);
    let result = download_inner(client, spec, &part, cancel, on_progress).await;
    match result {
        Ok(()) => std::fs::rename(&part, dest).map_err(|e| {
            let _ = std::fs::remove_file(&part);
            CommandError::from(lwh_core::Error::io(dest, e))
        }),
        Err(err) => {
            let _ = std::fs::remove_file(&part);
            Err(err)
        }
    }
}

async fn download_inner(
    client: &reqwest::Client,
    spec: &DownloadSpec,
    part: &Path,
    cancel: &AtomicBool,
    on_progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(), CommandError> {
    let response = client.get(&spec.url).send().await.map_err(|e| {
        ml_error(
            ML_DOWNLOAD_FAILED,
            format!("request failed: {}", e.without_url()),
        )
    })?;
    if !response.status().is_success() {
        return Err(ml_error(
            ML_DOWNLOAD_FAILED,
            format!("server answered {}", response.status()),
        ));
    }
    let mut file = std::fs::File::create(part)
        .map_err(|e| CommandError::from(lwh_core::Error::io(part, e)))?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_report = Instant::now();
    on_progress(0, spec.bytes);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(CommandError::from(lwh_core::Error::Cancelled));
        }
        let chunk = chunk.map_err(|e| {
            ml_error(
                ML_DOWNLOAD_FAILED,
                format!("download interrupted: {}", e.without_url()),
            )
        })?;
        received += chunk.len() as u64;
        if received > spec.bytes {
            return Err(ml_error(
                ML_CHECKSUM_MISMATCH,
                "file is larger than expected",
            ));
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| CommandError::from(lwh_core::Error::io(part, e)))?;
        if last_report.elapsed() >= Duration::from_millis(100) {
            last_report = Instant::now();
            on_progress(received, spec.bytes);
        }
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(CommandError::from(lwh_core::Error::Cancelled));
    }
    file.sync_all()
        .map_err(|e| CommandError::from(lwh_core::Error::io(part, e)))?;
    drop(file);
    on_progress(received, spec.bytes);
    if received != spec.bytes {
        return Err(ml_error(
            ML_DOWNLOAD_FAILED,
            format!("download ended after {received} of {} bytes", spec.bytes),
        ));
    }
    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    if hex != spec.sha256 {
        return Err(ml_error(ML_CHECKSUM_MISMATCH, "sha-256 does not match"));
    }
    Ok(())
}

/// Runs the ML grid analysis (feature `ml`).
#[cfg(feature = "ml")]
pub fn analyze_ml(
    samples: &[f32],
    sample_rate: u32,
    model: &Path,
    method: AnalysisMethod,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(lwh_core::analysis::AnalysisProgress),
) -> lwh_core::Result<lwh_core::analysis::GridAnalysis> {
    lwh_core::analysis::beat_this::onnx::analyze_grid_onnx(
        samples,
        sample_rate,
        model,
        method,
        cancel,
        on_progress,
    )
}

/// Without feature `ml` the analysis is never selected ([`selected_method`]).
#[cfg(not(feature = "ml"))]
pub fn analyze_ml(
    _samples: &[f32],
    _sample_rate: u32,
    _model: &Path,
    _method: AnalysisMethod,
    _cancel: &AtomicBool,
    _on_progress: &mut dyn FnMut(lwh_core::analysis::AnalysisProgress),
) -> lwh_core::Result<lwh_core::analysis::GridAnalysis> {
    Err(lwh_core::Error::Inference(
        "this build has no ml support".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    /// Serves `body` once per connection on a loopback port (HTTP/1.1).
    fn serve(body: Vec<u8>, connections: usize) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(connections) {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                    line.clear();
                }
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                for chunk in body.chunks(8192) {
                    if stream.write_all(chunk).is_err() {
                        break;
                    }
                }
            }
        });
        format!("http://127.0.0.1:{}/model.onnx", addr.port())
    }

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
    }

    #[test]
    fn verified_download_lands_atomically_with_progress() {
        let body: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let url = serve(body.clone(), 1);
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("models").join("m.onnx");
        let spec = DownloadSpec {
            url,
            sha256: sha(&body),
            bytes: body.len() as u64,
        };
        let cancel = AtomicBool::new(false);
        let mut last = (0u64, 0u64);
        runtime()
            .block_on(download_verified(
                &download_client(),
                &spec,
                &dest,
                &cancel,
                &mut |r, t| last = (r, t),
            ))
            .unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert_eq!(last, (body.len() as u64, body.len() as u64));
        assert!(!part_path(&dest).exists());
    }

    #[test]
    fn checksum_mismatch_leaves_no_file() {
        let body = vec![7u8; 50_000];
        let url = serve(body.clone(), 1);
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("m.onnx");
        let spec = DownloadSpec {
            url,
            sha256: "0".repeat(64),
            bytes: body.len() as u64,
        };
        let cancel = AtomicBool::new(false);
        let err = runtime()
            .block_on(download_verified(
                &download_client(),
                &spec,
                &dest,
                &cancel,
                &mut |_, _| {},
            ))
            .unwrap_err();
        assert_eq!(err.code, ML_CHECKSUM_MISMATCH);
        assert!(!dest.exists());
        assert!(!part_path(&dest).exists());
    }

    #[test]
    fn wrong_size_cancel_and_plain_http_are_rejected() {
        let body = vec![1u8; 30_000];
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("m.onnx");
        // Shorter than announced in the catalogue.
        let spec = DownloadSpec {
            url: serve(body.clone(), 1),
            sha256: sha(&body),
            bytes: body.len() as u64 + 10,
        };
        let cancel = AtomicBool::new(false);
        let err = runtime()
            .block_on(download_verified(
                &download_client(),
                &spec,
                &dest,
                &cancel,
                &mut |_, _| {},
            ))
            .unwrap_err();
        assert_eq!(err.code, ML_DOWNLOAD_FAILED);
        assert!(!dest.exists() && !part_path(&dest).exists());
        // Cancelled before the first chunk.
        let spec = DownloadSpec {
            url: serve(body.clone(), 1),
            sha256: sha(&body),
            bytes: body.len() as u64,
        };
        cancel.store(true, Ordering::Relaxed);
        let err = runtime()
            .block_on(download_verified(
                &download_client(),
                &spec,
                &dest,
                &cancel,
                &mut |_, _| {},
            ))
            .unwrap_err();
        assert_eq!(err.code, "cancelled");
        assert!(!dest.exists() && !part_path(&dest).exists());
        // Remote plain HTTP is refused before any request.
        let spec = DownloadSpec {
            url: "http://example.com/m.onnx".into(),
            sha256: sha(&body),
            bytes: 1,
        };
        let err = runtime()
            .block_on(download_verified(
                &download_client(),
                &spec,
                &dest,
                &cancel,
                &mut |_, _| {},
            ))
            .unwrap_err();
        assert_eq!(err.code, ML_DOWNLOAD_FAILED);
    }

    #[test]
    fn status_install_check_selection_and_remove() {
        let dir = tempfile::tempdir().unwrap();
        let models = dir.path();
        let store = MlStore::default();
        let st = status(models, &store);
        assert_eq!(st.supported, ML_SUPPORTED);
        assert_eq!(st.models.len(), 2);
        assert!(st.models.iter().all(|m| !m.installed && !m.downloading));

        // A file with the wrong size is not "installed".
        let path = model_path(models, MlModelVariant::Small0);
        std::fs::write(&path, b"truncated").unwrap();
        assert!(!is_installed(models, MlModelVariant::Small0));
        // Right size → installed (sparse file is enough for the check).
        let f = std::fs::File::create(&path).unwrap();
        f.set_len(MlModelVariant::Small0.info().bytes).unwrap();
        drop(f);
        assert!(is_installed(models, MlModelVariant::Small0));

        let mut settings = Settings::default();
        assert_eq!(selected_method(models, &settings).0, AnalysisMethod::Dsp);
        settings.ml_analysis_enabled = true;
        let (method, model) = selected_method(models, &settings);
        if ML_SUPPORTED {
            assert_eq!(method, AnalysisMethod::Small0);
            assert_eq!(model.as_deref(), Some(path.as_path()));
        } else {
            assert_eq!(method, AnalysisMethod::Dsp);
        }
        // Selected variant not installed → DSP.
        settings.ml_model_variant = MlModelVariant::Final0;
        assert_eq!(selected_method(models, &settings).0, AnalysisMethod::Dsp);

        assert!(store.begin(MlModelVariant::Final0).is_some());
        assert!(store.begin(MlModelVariant::Final0).is_none());
        assert!(status(models, &store).models[1].downloading);
        store.finish(MlModelVariant::Final0);
        assert!(!store.is_downloading(MlModelVariant::Final0));

        remove(models, MlModelVariant::Small0).unwrap();
        assert!(!path.exists());
        // Removing a missing model is fine.
        remove(models, MlModelVariant::Final0).unwrap();
    }
}

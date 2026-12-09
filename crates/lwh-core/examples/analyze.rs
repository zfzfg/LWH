//! Analyses an audio file and prints the detected grid (plan S05).
//!
//! Usage: `cargo run -p lwh-core --release --example analyze -- <file>`

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use lwh_core::analysis::{analyze_grid, format_meter_label};
use lwh_core::audio::{decode_file, prepare_analysis_buffer};

#[allow(clippy::print_stdout, clippy::print_stderr)]
fn main() {
    let Some(path) = std::env::args().nth(1) else {
        eprintln!("usage: analyze <audio-file>");
        std::process::exit(2);
    };
    let path = Path::new(&path);
    let started = Instant::now();
    let decoded = match decode_file(path) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("decode failed: {e}");
            std::process::exit(1);
        }
    };
    let decode_ms = started.elapsed().as_secs_f64() * 1000.0;
    let mono =
        match prepare_analysis_buffer(&decoded.samples, decoded.channels, decoded.sample_rate) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("resample failed: {e}");
                std::process::exit(1);
            }
        };
    let cancel = AtomicBool::new(false);
    let analysis_started = Instant::now();
    let result = analyze_grid(
        &mono,
        lwh_core::audio::ANALYSIS_SAMPLE_RATE,
        &cancel,
        &mut |p| {
            eprintln!("  [{:>3}%] {:?}", p.percent, p.stage);
        },
    );
    let analysis_ms = analysis_started.elapsed().as_secs_f64() * 1000.0;
    match result {
        Ok(g) => {
            println!("file:            {}", path.display());
            println!("duration:        {:.2} s", decoded.metadata.duration_sec);
            println!("decode:          {decode_ms:.0} ms");
            println!("grid analysis:   {analysis_ms:.0} ms");
            println!(
                "bpm:             {:.2} ({})",
                g.bpm,
                format_meter_label(g.beats_per_bar, g.beat_unit)
            );
            println!("first downbeat:  {:.3} s", g.first_downbeat_sec);
            println!("confidence:      {:.2}", g.confidence);
            println!("tempo stability: {:.2}", g.tempo_stability);
            println!("candidates:");
            for c in &g.bpm_candidates {
                println!("  {:.2} BPM (score {:.3})", c.bpm, c.score);
            }
        }
        Err(e) => {
            eprintln!("analysis failed: {e}");
            std::process::exit(1);
        }
    }
}

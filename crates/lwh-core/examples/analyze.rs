//! Analyses an audio file and prints the detected grid (plan S05).
//!
//! Usage: `cargo run -p lwh-core --release --example analyze -- <file>`

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use lwh_core::analysis::structure::{KeyMode, analyze_structure};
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
            if g.tempo_segments.len() > 1 {
                println!("tempo segments:");
                for (i, s) in g.tempo_segments.iter().enumerate() {
                    let end = g
                        .tempo_segments
                        .get(i + 1)
                        .map_or(decoded.metadata.duration_sec, |n| n.start_sec);
                    println!(
                        "  bars {}+  {:.2} BPM  from {:.3} s to {:.3} s",
                        s.start_bar + 1,
                        s.bpm,
                        s.start_sec,
                        end
                    );
                }
            } else {
                println!("tempo segments: (constant)");
            }
            // Structure under the detected grid (plan S06).
            let grid = g.clone().into_grid();
            let structure_started = Instant::now();
            let structure = analyze_structure(
                &mono,
                lwh_core::audio::ANALYSIS_SAMPLE_RATE,
                &grid,
                &cancel,
                &mut |_| {},
            );
            let structure_ms = structure_started.elapsed().as_secs_f64() * 1000.0;
            match structure {
                Ok(s) => {
                    println!(
                        "structure analysis: {structure_ms:.0} ms ({} bars)",
                        s.total_bars
                    );
                    for section in &s.sections {
                        println!(
                            "  {:?} bars {}..{} confidence {:.2} cluster {:?}",
                            section.kind,
                            section.start_bar + 1,
                            section.start_bar + section.bar_count,
                            section.confidence,
                            section.cluster_id
                        );
                    }
                    if !s.vocal_space.is_empty() {
                        let mean = s.vocal_space.iter().sum::<f64>() / s.vocal_space.len() as f64;
                        println!(
                            "vocal space (mean): {mean:.2} over {} beats",
                            s.vocal_space.len()
                        );
                    }
                    match &s.key {
                        Some(key) => {
                            const NAMES: [&str; 12] = [
                                "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
                            ];
                            let mode = match key.mode {
                                KeyMode::Major => "major",
                                KeyMode::Minor => "minor",
                            };
                            println!(
                                "key:             {} {} (confidence {:.2})",
                                NAMES[key.root as usize], mode, key.confidence
                            );
                        }
                        None => println!("key:             (none)"),
                    }
                }
                Err(e) => {
                    eprintln!("structure analysis failed: {e}");
                    std::process::exit(1);
                }
            }
        }
        Err(e) => {
            eprintln!("analysis failed: {e}");
            std::process::exit(1);
        }
    }
}

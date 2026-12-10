//! Parity of `lwh_core::timing` with the frontend karaoke timing engine
//! (S13b): both compute `fixtures/timing/parity_input.json` and must match
//! `parity_expected.json` (TS: `src/lib/timing/timing-parity.test.ts`).

use std::collections::BTreeMap;
use std::path::Path;

use lwh_core::project::{Grid, Section};
use lwh_core::timing::build_timing_map;
use serde::Deserialize;

#[derive(Deserialize)]
struct Input {
    grids: BTreeMap<String, Grid>,
    sections: Vec<Section>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExpectedLine {
    section_index: usize,
    line: usize,
    start_sec: f64,
    end_sec: f64,
    rest: bool,
    #[serde(rename = "override")]
    override_active: bool,
}

fn read(name: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/timing")
        .join(name);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

#[test]
fn rust_timing_matches_the_frontend_engine() {
    let input: Input = serde_json::from_str(&read("parity_input.json")).expect("input");
    let expected: BTreeMap<String, Vec<ExpectedLine>> =
        serde_json::from_str(&read("parity_expected.json")).expect("expected");
    for (name, grid) in &input.grids {
        let lines = build_timing_map(grid, &input.sections);
        let want = &expected[name];
        assert_eq!(lines.len(), want.len(), "{name}: line count");
        for (got, want) in lines.iter().zip(want) {
            let at = format!("{name} section {} line {}", want.section_index, want.line);
            assert_eq!(got.section_index, want.section_index, "{at}");
            assert_eq!(got.line, want.line, "{at}");
            assert_eq!(got.rest, want.rest, "{at}: rest");
            assert_eq!(got.override_active, want.override_active, "{at}: override");
            assert!(
                (got.start_sec - want.start_sec).abs() < 1e-8,
                "{at}: start {} vs {}",
                got.start_sec,
                want.start_sec
            );
            assert!(
                (got.end_sec - want.end_sec).abs() < 1e-8,
                "{at}: end {} vs {}",
                got.end_sec,
                want.end_sec
            );
        }
    }
}

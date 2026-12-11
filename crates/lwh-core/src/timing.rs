//! Piecewise bar/second timing for lyrics lines and words (plan D09, S06b, S08, S09).
//!
//! Mirrors the frontend timing engine (`src/lib/timing/timing-engine.ts`) so
//! LRC / Enhanced-LRC exports in Rust agree with the karaoke preview and stage
//! window down to the millisecond.

use std::collections::HashMap;

use crate::phonetics::{PhoneticBackend, engine};
use crate::project::{Grid, Section, SongLanguage};

/// One timed lyric line (or rest bar) of a song.
#[derive(Debug, Clone, PartialEq)]
pub struct TimedLine {
    /// Identifier of the owning section.
    pub section_id: String,
    /// 0-based index of the owning section.
    pub section_index: usize,
    /// 0-based line index inside the section.
    pub line: usize,
    /// Raw line text (empty or whitespace when `rest` is `true`).
    pub text: String,
    /// Start time in seconds.
    pub start_sec: f64,
    /// End time in seconds (`>= start_sec`).
    pub end_sec: f64,
    /// Whether this line represents a rest bar (empty/whitespace).
    pub rest: bool,
    /// Bars covered by this line (`section.bars_per_line`).
    pub bars: f64,
    /// Whether `start_sec` came from a manual timing override.
    pub override_active: bool,
}

/// Word span inside a line paired with its computed start/end times.
#[derive(Debug, Clone, PartialEq)]
pub struct TimedWord {
    /// Word text slice.
    pub text: String,
    /// Start time in seconds.
    pub start_sec: f64,
    /// End time in seconds.
    pub end_sec: f64,
    /// Syllable weight (`>= 1`).
    pub syllables: u32,
}

/// Time in seconds of a fractional 0-based bar position (piecewise over `grid`).
pub fn bar_position_sec(grid: &Grid, bar: f64) -> f64 {
    #[allow(clippy::cast_possible_truncation)]
    let whole = bar.floor() as i64;
    let start = grid.bar_start_sec(whole);
    let fraction = bar - whole as f64;
    if fraction <= 0.0 {
        return start;
    }
    // Saturating: an infinite `bar` casts to i64::MAX, whose following bar
    // is itself; the zero span then returns the saturated start.
    let span = grid.bar_start_sec(whole.saturating_add(1)) - start;
    if span <= 0.0 {
        return start;
    }
    start + fraction * span
}

/// Fractional 0-based bar position of `sec` (inverse of [`bar_position_sec`]).
pub fn bar_position_at(grid: &Grid, sec: f64) -> f64 {
    let bar = grid.bar_index_at_sec(sec);
    let start = grid.bar_start_sec(bar);
    let span = grid.bar_start_sec(bar.saturating_add(1)) - start;
    if span > 0.0 {
        bar as f64 + (sec - start) / span
    } else {
        bar as f64
    }
}

/// Start and end time in seconds of a section on `grid`.
pub fn section_span_sec(grid: &Grid, section: &Section) -> (f64, f64) {
    let start = grid.bar_start_sec(i64::from(section.start_bar));
    let end_bar = i64::from(section.start_bar) + i64::from(section.bar_count);
    let end = grid.bar_start_sec(end_bar);
    (start, end)
}

/// Clamps `sec` inside the section span (`[start_sec, max(start_sec, end_sec - 0.001)]`).
pub fn clamp_into_section(grid: &Grid, section: &Section, sec: f64) -> f64 {
    let (start_sec, end_sec) = section_span_sec(grid, section);
    sec.max(start_sec).min(start_sec.max(end_sec - 0.001))
}

/// Timed lines of a single section in song order (monotonically non-decreasing).
pub fn section_timed_lines(grid: &Grid, section: &Section, section_index: usize) -> Vec<TimedLine> {
    if section.lyrics.is_empty() || !grid.bpm.is_finite() || grid.bpm <= 0.0 {
        return Vec::new();
    }
    let (section_start, section_end) = section_span_sec(grid, section);
    let overrides: HashMap<u32, f64> = section
        .timing
        .iter()
        .map(|t| (t.line, t.start_sec))
        .collect();
    let texts: Vec<&str> = section.lyrics.split('\n').collect();
    let mut result: Vec<TimedLine> = Vec::with_capacity(texts.len());
    let mut previous = section_start;

    for (line, text) in texts.into_iter().enumerate() {
        let line_u32 = u32::try_from(line).unwrap_or(u32::MAX);
        let override_sec = overrides.get(&line_u32).copied();
        let inside = (line as f64) * section.bars_per_line < f64::from(section.bar_count) - 1e-9;
        if override_sec.is_none() && !inside {
            continue;
        }
        let raw = match override_sec {
            Some(sec) => clamp_into_section(grid, section, sec),
            None => bar_position_sec(
                grid,
                f64::from(section.start_bar) + (line as f64) * section.bars_per_line,
            ),
        };
        let start_sec = raw.max(previous).min(section_end);
        previous = start_sec;
        result.push(TimedLine {
            section_id: section.id.clone(),
            section_index,
            line,
            text: text.to_owned(),
            start_sec,
            end_sec: section_end,
            rest: text.trim().is_empty(),
            bars: section.bars_per_line,
            override_active: override_sec.is_some(),
        });
    }

    let len = result.len();
    for i in 0..len {
        let own_end = bar_position_sec(
            grid,
            bar_position_at(grid, result[i].start_sec) + result[i].bars,
        );
        let next_start = result.get(i + 1).map_or(section_end, |n| n.start_sec);
        let start = result[i].start_sec;
        result[i].end_sec = start.max(own_end.min(next_start).min(section_end));
    }

    result
}

/// Builds the full song timing map across all `sections`.
pub fn build_timing_map(grid: &Grid, sections: &[Section]) -> Vec<TimedLine> {
    if !grid.bpm.is_finite() || grid.bpm <= 0.0 {
        return Vec::new();
    }
    sections
        .iter()
        .enumerate()
        .flat_map(|(idx, section)| section_timed_lines(grid, section, idx))
        .collect()
}

/// Splits `line` into timed words proportional to each word's syllable count
/// using the phonetics engine (S10; same counts as the editor gutter).
pub fn timed_words_for_line(line: &TimedLine, language: SongLanguage) -> Vec<TimedWord> {
    if line.text.trim().is_empty() {
        return Vec::new();
    }
    let backend = engine();
    let phonetics = backend.analyze_line(language, &line.text);
    if phonetics.words.is_empty() {
        return Vec::new();
    }

    let utf16: Vec<u16> = line.text.encode_utf16().collect();
    let weights: Vec<u32> = phonetics.words.iter().map(|w| w.syllables.max(1)).collect();
    let total: u32 = weights.iter().sum();
    let duration = (line.end_sec - line.start_sec).max(0.0);
    let mut acc = 0u32;
    let count = phonetics.words.len();

    phonetics
        .words
        .iter()
        .enumerate()
        .filter_map(|(idx, word)| {
            let start = word.start as usize;
            let end = word.end as usize;
            if start >= end || end > utf16.len() {
                return None;
            }
            let text = String::from_utf16(&utf16[start..end]).ok()?;
            let start_sec = line.start_sec + (duration * f64::from(acc)) / f64::from(total);
            acc += weights[idx];
            let end_sec = if idx + 1 == count {
                line.end_sec
            } else {
                line.start_sec + (duration * f64::from(acc)) / f64::from(total)
            };
            Some(TimedWord {
                text,
                start_sec,
                end_sec,
                syllables: weights[idx],
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{GridSource, LineTiming, SectionKind, TempoSegment};

    fn test_grid() -> Grid {
        // 120 BPM in 4/4 -> 2.0 s per bar, starting at 0.5 s.
        Grid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.5,
            source: GridSource::Manual,
            locked: false,
            tempo_segments: Vec::new(),
        }
    }

    fn test_section(bars: u32, bars_per_line: f64, lyrics: &str) -> Section {
        Section {
            id: "s1".into(),
            kind: SectionKind::Verse,
            name: "Verse 1".into(),
            start_bar: 0,
            bar_count: bars,
            bars_per_line,
            lyrics: lyrics.into(),
            timing: Vec::new(),
        }
    }

    #[test]
    fn times_half_one_and_two_bars_per_line_with_overflow_ignored() {
        let grid = test_grid();
        let half = section_timed_lines(&grid, &test_section(2, 0.5, "a\nb\nc\nd\noverflow"), 0);
        assert_eq!(half.len(), 4);
        assert!((half[0].start_sec - 0.5).abs() < 1e-9);
        assert!((half[1].start_sec - 1.5).abs() < 1e-9);
        assert!((half[3].end_sec - 4.5).abs() < 1e-9);

        let two = section_timed_lines(&grid, &test_section(4, 2.0, "first\nsecond\nextra"), 0);
        assert_eq!(two.len(), 2);
        assert!((two[0].start_sec - 0.5).abs() < 1e-9);
        assert!((two[1].start_sec - 4.5).abs() < 1e-9);
    }

    #[test]
    fn overrides_stay_monotonic_and_inside_section() {
        let grid = test_grid();
        let mut sec = test_section(4, 1.0, "one\ntwo\nthree");
        sec.timing = vec![
            LineTiming {
                line: 0,
                start_sec: 3.0,
            },
            LineTiming {
                line: 1,
                start_sec: 2.0, // earlier than line 0 -> clamped to 3.0
            },
        ];
        let lines = section_timed_lines(&grid, &sec, 0);
        assert!((lines[0].start_sec - 3.0).abs() < 1e-9);
        assert!((lines[1].start_sec - 3.0).abs() < 1e-9);
        assert!((lines[0].end_sec - 3.0).abs() < 1e-9);
        assert!((lines[2].start_sec - 4.5).abs() < 1e-9);
    }

    #[test]
    fn piecewise_tempo_map_drives_line_times() {
        let mut grid = test_grid();
        grid.tempo_segments = vec![
            TempoSegment {
                start_bar: 0,
                bpm: 120.0,
                start_sec: 0.5,
            },
            TempoSegment {
                start_bar: 2,
                bpm: 60.0,
                start_sec: 4.5,
            },
        ];
        let sec = test_section(4, 1.0, "b1\nb2\nb3\nb4");
        let lines = section_timed_lines(&grid, &sec, 0);
        assert!((lines[2].start_sec - 4.5).abs() < 1e-9);
        assert!((lines[3].start_sec - 8.5).abs() < 1e-9);
    }

    #[test]
    fn section_span_sec_does_not_overflow_u32_near_max() {
        // Out-of-contract bars near u32::MAX: widening to i64 before the add
        // keeps the end bar (start + count) reachable without panicking.
        let grid = test_grid();
        let mut sec = test_section(4, 1.0, "a");
        sec.start_bar = u32::MAX - 1;
        let (start, end) = section_span_sec(&grid, &sec);
        assert_eq!(start, grid.bar_start_sec(i64::from(u32::MAX - 1)));
        assert!(end > start);
        // 4 bars at 2.0 s per bar (120 BPM in 4/4).
        assert!((end - start - 8.0).abs() < 1e-3, "span was {}", end - start);
    }

    #[test]
    fn section_span_sec_beyond_u32_max_uses_last_segment_tempo() {
        // The section end bar passes u32::MAX; it must extrapolate the
        // last segment (60 BPM, 4 s per bar) instead of truncating to an
        // early segment's tempo.
        let mut grid = test_grid();
        grid.tempo_segments = vec![
            TempoSegment {
                start_bar: 0,
                bpm: 120.0,
                start_sec: 0.5,
            },
            TempoSegment {
                start_bar: 8,
                bpm: 60.0,
                start_sec: 16.5,
            },
        ];
        let mut sec = test_section(4, 1.0, "a");
        sec.start_bar = u32::MAX - 1;
        let (start, end) = section_span_sec(&grid, &sec);
        assert!(end > start, "span must stay positive: {start}..{end}");
        assert!(
            (end - start - 16.0).abs() < 1e-3,
            "span was {}",
            end - start
        );
    }

    #[test]
    fn bar_position_sec_saturates_on_infinite_input() {
        // Out-of-contract input: `bar.floor() as i64` saturates to
        // i64::MAX, so the following bar must saturate instead of
        // overflowing, and the degenerate zero span returns the start.
        let grid = test_grid();
        assert_eq!(
            bar_position_sec(&grid, f64::INFINITY),
            grid.bar_start_sec(i64::MAX)
        );
        assert_eq!(
            bar_position_sec(&grid, f64::NEG_INFINITY),
            grid.bar_start_sec(i64::MIN)
        );
    }

    #[test]
    fn bar_position_at_saturates_on_infinite_input() {
        let grid = test_grid();
        assert_eq!(bar_position_at(&grid, f64::INFINITY), i64::MAX as f64);
        // At i64::MIN the following bar line rounds to the same f64 start,
        // so the zero span returns the saturated bar itself.
        assert_eq!(bar_position_at(&grid, f64::NEG_INFINITY), i64::MIN as f64);
    }

    #[test]
    fn timed_words_partition_the_line_duration_by_syllables() {
        let grid = test_grid();
        let sec = test_section(1, 1.0, "Hello melody");
        let lines = section_timed_lines(&grid, &sec, 0);
        let words = timed_words_for_line(&lines[0], SongLanguage::En);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "Hello");
        assert_eq!(words[1].text, "melody");
        assert!((words[0].start_sec - lines[0].start_sec).abs() < 1e-9);
        assert!((words[1].end_sec - lines[0].end_sec).abs() < 1e-9);
        assert!((words[0].end_sec - words[1].start_sec).abs() < 1e-9);
    }
}

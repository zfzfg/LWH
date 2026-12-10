//! Versioned prompt templates (plan S12).
//!
//! The rules are fixed for every task: invent original lines, never reproduce
//! existing song lyrics or imitate a named artist, keep the song language and
//! answer with JSON only. Since version 3 (S15) the prompt also carries the
//! context analysis of `craft.rs` (bars, syllables, stress, rhyme scheme,
//! devices, images) and a flexible syllable range. [`PROMPT_VERSION`] pins the template text so prompt
//! snapshots in tests detect accidental changes.

use super::craft::{self, RhymePlan};
use super::{AiRunRequest, AiTask};
use lwh_core::project::SongLanguage;

/// Version of the prompt templates below; bump on any wording change.
pub const PROMPT_VERSION: u32 = 3;

/// Default number of alternatives when the request does not say otherwise.
pub const DEFAULT_COUNT: u32 = 5;
/// Hard upper bound accepted by `ai_run`.
pub const MAX_COUNT: u32 = 10;

fn language_name(language: SongLanguage) -> &'static str {
    match language {
        SongLanguage::De => "German",
        SongLanguage::En => "English",
    }
}

fn section_kind_label(request: &AiRunRequest) -> Option<String> {
    let name = request.section_name.as_deref().unwrap_or_default().trim();
    let kind = request.section_kind.map(|kind| match kind {
        lwh_core::project::SectionKind::Intro => "intro",
        lwh_core::project::SectionKind::Verse => "verse",
        lwh_core::project::SectionKind::PreChorus => "pre-chorus",
        lwh_core::project::SectionKind::Hook => "hook",
        lwh_core::project::SectionKind::Bridge => "bridge",
        lwh_core::project::SectionKind::Drop => "drop",
        lwh_core::project::SectionKind::Outro => "outro",
    });
    match (kind, name) {
        (Some(kind), "") => Some(kind.to_owned()),
        (Some(kind), name) => Some(format!("{kind} “{name}”")),
        (None, name) if !name.is_empty() => Some(format!("“{name}”")),
        (None, _) => None,
    }
}

/// Builds the `(system, user)` messages for one request.
pub fn build_messages(request: &AiRunRequest) -> (String, String) {
    let count = request.count.unwrap_or(DEFAULT_COUNT).clamp(1, MAX_COUNT);
    let language = language_name(request.language);
    let mut system = format!(
        "You are a songwriting assistant inside LWH, a lyrics editor. \
         Always write original lines yourself. Never reproduce existing songs, \
         lyrics or other copyrighted text, and never imitate a named artist's style or voice. \
         Write every suggestion in {language} only. \
         Reply with JSON only, no commentary, no markdown fences, no explanations \
         before or after the JSON, in exactly this shape: \
         {{\"suggestions\": [\"...\", ...]}} with exactly {count} item(s). \
         Example shape (do not copy the example texts): \
         {{\"suggestions\": [\"first line\", \"second line\"]}}.",
    );
    let analysis = craft::analyze(request);
    if let Some(target) = &analysis.target {
        system.push_str(&format!(
            " Aim for about {} syllables per line ({}–{} is fine) so the line fits \
             the flow of the lines before; follow the writer's rhythm rather than counting rigidly.",
            target.value,
            target.min(),
            target.max()
        ));
    }
    if let Some(word) = analysis.rhyme_target(request) {
        system.push_str(&format!(" Lines should rhyme with “{word}”."));
    } else if analysis.rhyme == RhymePlan::NewRhyme
        && !matches!(request.task, AiTask::RhymesInContext)
    {
        system.push_str(" The rhyme scheme opens a new rhyme sound with this line.");
    }
    if !matches!(request.task, AiTask::RhymesInContext) && !analysis.lines.is_empty() {
        system.push_str(
            " Match the rhythm of the lines before (stress pattern, syllables per beat) and \
             continue their imagery, perspective, tense and stylistic devices, \
             without repeating a line verbatim.",
        );
    }
    if matches!(request.task, AiTask::RhymesInContext) {
        system.push_str(
            " Each suggestion must be exactly one of the provided rhyme candidates, \
             chosen and ranked by how well it fits the context.",
        );
    }

    let mut user = String::new();
    let mut context = Vec::new();
    if let Some(title) = request
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        let artist = request.artist.as_deref().unwrap_or_default().trim();
        context.push(if artist.is_empty() {
            format!("Song title: {title}")
        } else {
            format!("Song title: {title} (artist: {artist})")
        });
    }
    if let Some(mood) = request
        .mood
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        context.push(format!("Mood: {mood}"));
    }
    if let Some(theme) = request
        .theme
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        context.push(format!("Theme: {theme}"));
    }
    if !request.keywords.is_empty() {
        context.push(format!("Keywords: {}", request.keywords.join(", ")));
    }
    if let Some(section) = section_kind_label(request) {
        context.push(format!("Section: {section}"));
    }
    if let Some(scheme) = request
        .rhyme_scheme
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        context.push(format!("Rhyme scheme of the section lines: {scheme}"));
    }
    if !context.is_empty() {
        user.push_str(&context.join("\n"));
        user.push_str("\n\n");
    }
    if !request.previous_section_lines.is_empty() {
        let name = request
            .previous_section_name
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map_or_else(String::new, |n| format!(" (“{n}”)"));
        user.push_str(&format!("The previous section{name} ended with:\n"));
        for line in &request.previous_section_lines {
            user.push_str(&format!("- {line}\n"));
        }
        user.push('\n');
    }
    user.push_str(&craft::render(&analysis));
    match request.task {
        AiTask::NextLine => {
            user.push_str(&format!(
                "Write the next line of the song after the text above ({count} alternatives)."
            ));
        }
        AiTask::CompleteLine => {
            let current = request.current_line.as_deref().unwrap_or_default().trim();
            user.push_str(&format!(
                "Complete this partially written line ({count} alternatives):\n{current}"
            ));
        }
        AiTask::RewriteLine => {
            let current = request.current_line.as_deref().unwrap_or_default().trim();
            user.push_str(&format!(
                "Rewrite this line differently, keeping its meaning ({count} alternatives):\n{current}"
            ));
        }
        AiTask::RhymesInContext => {
            let word = request.target_word.as_deref().unwrap_or_default().trim();
            user.push_str(&format!(
                "For the word “{word}”, choose the candidates that fit the context best \
                 ({count} alternatives, best first). Candidates:\n{}",
                request.rhyme_candidates.join(", ")
            ));
        }
        AiTask::Custom => {
            let prompt = request.custom_prompt.as_deref().unwrap_or_default().trim();
            user.push_str(&format!(
                "{prompt}\n({count} alternative(s), JSON only as instructed.)"
            ));
        }
    }
    (system, user)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::AiProviderConfig;

    fn request(task: AiTask) -> AiRunRequest {
        AiRunRequest {
            task,
            language: SongLanguage::De,
            current_line: Some("Ich lauf allein durch die".into()),
            rhyme_target: Some("gern".into()),
            target_syllables: Some(12),
            context_lines: vec!["Die Nacht ist kalt und fern".into()],
            section_name: Some("Strophe 1".into()),
            title: Some("Nachtlicht".into()),
            mood: Some("nachdenklich".into()),
            rhyme_candidates: vec!["fern".into(), "gern".into()],
            ..AiRunRequest::default()
        }
    }

    #[test]
    fn system_prompt_carries_fixed_rules() {
        let (system, _user) = build_messages(&request(AiTask::NextLine));
        assert!(system.contains("German"), "{system}");
        assert!(system.contains("Never reproduce"), "{system}");
        assert!(system.contains("imitate a named artist"), "{system}");
        assert!(system.contains("JSON only"), "{system}");
        assert!(system.contains("syllables per line"), "{system}");
        assert!(system.contains("rhyme with “gern”"), "{system}");
    }

    #[test]
    fn tasks_shape_the_user_prompt() {
        let (_, next) = build_messages(&request(AiTask::NextLine));
        assert!(next.contains("Die Nacht ist kalt und fern"), "{next}");
        assert!(next.contains("Strophe 1"), "{next}");
        let (_, complete) = build_messages(&request(AiTask::CompleteLine));
        assert!(complete.contains("Ich lauf allein durch die"), "{complete}");
        let (_, rhymes) = build_messages(&request(AiTask::RhymesInContext));
        assert!(rhymes.contains("fern, gern"), "{rhymes}");
        let mut custom = request(AiTask::Custom);
        custom.custom_prompt = Some("Reime auf Licht".into());
        let (_, free) = build_messages(&custom);
        assert!(free.contains("Reime auf Licht"), "{free}");
    }

    #[test]
    fn context_analysis_reaches_the_prompt() {
        let mut req = request(AiTask::NextLine);
        req.context_lines = vec![
            "Die Nacht ist kalt und fern".into(),
            "ich laufe durch die leere Stadt".into(),
            "doch hab ich dich so gern".into(),
        ];
        req.section_start_bar = Some(8);
        req.bars_per_line = Some(1.0);
        req.beats_per_bar = Some(4);
        req.context_start_line = Some(0);
        req.previous_section_lines = vec!["Ein Licht geht an".into()];
        req.previous_section_name = Some("Intro".into());
        let (system, user) = build_messages(&req);
        // Fixed rules stay.
        assert!(system.contains("Never reproduce"), "{system}");
        assert!(system.contains("imitate a named artist"), "{system}");
        // The scheme decides the partner: ABAB → rhyme with line 2, not "gern".
        assert!(system.contains("rhyme with “Stadt”"), "{system}");
        assert!(system.contains("is fine"), "{system}");
        assert!(system.contains("imagery"), "{system}");
        assert!(user.contains("[bar 9 · "), "{user}");
        assert!(user.contains("ABAB"), "{user}");
        assert!(user.contains("previous section (“Intro”)"), "{user}");
        assert!(user.contains("Ein Licht geht an"), "{user}");
    }

    #[test]
    fn count_is_clamped() {
        let mut req = request(AiTask::NextLine);
        req.count = Some(99);
        let (system, _) = build_messages(&req);
        assert!(system.contains("exactly 10 item"), "{system}");
        assert_eq!(AiProviderConfig::default().temperature, 0.7);
    }
}

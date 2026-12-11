# LWH – User Guide

LWH helps you write lyrics on top of a beat: tempo, bar grid and song
structure are detected automatically, you write line by line in time, see
rhymes and syllables, preview everything in karaoke mode and record your
voice as a reference take. This guide walks through every area.

## Getting Started

1. **Import Beat…** – Click “Import Beat…” on the welcome screen or drag an
   audio file into the window. MP3, WAV, FLAC, AAC/M4A, OGG and Opus are
   supported, among others. Your original file is never modified.
2. LWH analyzes the beat (tempo, meter, song structure) and then shows the
   workspace: waveform on top, structure on the left, your lyric sheet in the
   middle, inspector on the right.
3. **Write into the sections.** In the editor, one line is one bar by
   default. Start in the first verse or jump to a hook.

Tip: LWH needs no internet connection. Tempo and structure detection,
rhymes, syllables and export all run entirely on your machine.

## Correcting Tempo and Bar Grid

Detection can be off sometimes (for example double or half BPM). Here is how
to correct the grid:

- **Double/halve the BPM:** Open the grid chip in the toolbar (“92 BPM ·
  4/4”) and choose ×2 or ÷2, or tap the tempo with **Tap Tempo** (key **T**)
  along to the beat.
- **Shift the phase:** In the grid popover you can nudge the first beat
  forward or back until the bar lines sit on the beats.
- **Change the meter:** Pick 2/4, 3/4, 4/4, 6/8 and so on in the same popover.
- **Tempo changes (tempo map):** If the song changes tempo along the way,
  LWH detects segments with their own BPM. Click a segment to edit it.
- **Lock:** The lock in the grid popover protects a good grid from being
  overwritten by accident.
- **Analyze again:** “Analyze Again…” re-detects grid and structure – only
  after confirmation, so nothing is lost.

Everything can be undone (Ctrl+Z). The metronome (key **K**) and the count-in
help you check: enable them in the transport bar and listen whether click and
beat line up.

## Song Structure

The left sidebar shows the sections (Intro, Verse, Pre-Chorus, Hook, Bridge,
Drop, Outro) as a gapless sequence. The timeline above colors the same
ranges.

- **Rename:** Double-click a section or press **F2** in the sidebar or the
  editor header. Enter confirms, Esc cancels.
- **Split / Merge / Insert / Delete:** Right-click a section or use the
  section actions in the “Structure” menu. Deleted text moves to the
  orphaned lyrics below the sidebar – from there you can move it back or
  discard it.
- **Previous/Next Section:** Ctrl+Alt+Arrow Up/Down (macOS: Cmd+Option+Arrow).
- **Customize section types:** In Settings → Editor you can change name,
  color and bars per line for each type (for example “Chorus” instead of
  “Hook”). This applies to new sections; existing projects keep their names.

Structure detection can be run again at any time (“Analyze Again…” in the
Structure menu). Detection is a suggestion – adjust it by hand.

## Writing: Editor, Syllables, Flow and Rhymes

The editor is a lyric sheet: one line is one bar (½, 1 or 2 bars per line is
set per section in the section menu). An empty line is a rest bar – just
press Enter and breathe.

- **Syllables and flow:** Next to every line you see the syllable count and a
  flow bar. Lines with too many syllables per second are marked. The flow
  target (for example “Normal ≈ 3/beat”) is chosen above the editor bar; it
  is orientation, not a rule.
- **Find & Replace:** Ctrl+F (Replace: Ctrl+H). Arrow Up/Down at a section
  edge moves to the neighbouring section.
- **Rhymes as highlighters:** End and internal rhymes glow in color, with
  scheme letters (A, B, C …) at the line edge. Above the editor you switch:
  Off, end rhymes only, all rhymes, vowels only. **Ctrl+Shift+R** cycles the
  mode.
- **Rhymes tab:** Shows groups of your lines and suggests matching words
  (offline, German and English). Click a word to take it into the line.
  Pinned lines stay visible at the top.
- **Word details:** F2 on a word shows pronunciation (IPA), hyphenation and
  the rhyme key. Your own pronunciations live in the dictionary in Settings –
  they take precedence over all rules.
- **Song info:** Title, artist, mood, themes and keywords behind the project
  title in the toolbar. They help you (and the AI) while writing, but they
  are not part of the exported text.
- **Notes:** The notes field in the sidebar is your idea pad. Lines starting
  with `[` at the beginning of a line are not counted.

The **song language** (German or English) is set in the song info popover.
It drives syllables, rhymes and synonyms – independent of the UI language.

## Karaoke Preview and Stage Window

- **Preview tab:** Shows the text large over the running beat, with a word
  wipe (the sung word fills up). Ideal for singing along and checking flow.
  A progress bar shows the position within the song; clicking a line jumps
  to that line.
- **Stage window:** Shift+Ctrl+K (macOS: Shift+Cmd+K) opens an always-dark
  window for the second screen in the booth. It follows playback and shows
  the count-in and large lines. Its toolbar has “Back to Song Start” (also
  the **Home** key), “Previous Line” and “Next Line” (also **←** / **→**) –
  so the display can be driven from the stage window itself.
- **Export karaoke video:** The video button in the preview renders the
  whole song as MP4 (H.264 picture, sound as AAC at up to 320 kbit/s –
  under Windows the system encoder caps at 192 kbit/s, which the dialog
  shows). You pick the resolution (360p–1080p) and frame rate (24–60 fps)
  in the dialog; the destination folder defaults to the standard folder
  stored in Settings – or the project file's folder when none is set –
  and can be changed for every export (the choice becomes the new
  default). The beat must be loaded; on systems without an H.264 encoder
  (WebCodecs) the dialog explains that.
- **Record timing:** Enable “Record Timing” and tap **J** at the start of
  every line. LWH sets the line start – then you can check in karaoke mode
  and nudge by hand.
- **Tap-to-Sync:** In the preview tab you can also shift line starts by
  hand. Times stay monotonic: a line cannot slide before the previous one.

## Recording Your Voice (Scratch Takes)

In the “Recordings” tab you record your voice over the beat (key **R**,
outside text fields):

1. Choose the microphone and wait until the meter moves.
2. Start the take – it can run in a loop. The take is saved as WAV next to
   your project (`<project>.takes/`), never inside the `.lwh`.
3. In the mixer you set volume, mute and solo; takes can be renamed and
   deleted. The timeline shows one lane per take with its waveform.

LWH compensates input latency automatically. Check the alignment of the
first take against the beat – a few milliseconds off is normal; from about
10 ms it is worth a look at the system microphone settings.

## AI Assistant (Optional, Your Own Key)

The AI tab suggests next lines, completions, rewrites and rhymes in context.
It is **off by default** and only active with your own API key. LWH is fully
usable without AI.

**Setup:**

1. Open Settings → AI, enable AI and add a provider (templates for OpenAI,
   Anthropic, Google Gemini, Z.ai, Experiential Labs, Muse (Meta), local
   Ollama, or another OpenAI-compatible service).
2. Enter your **API key** and test the connection. The key lives in the
   operating system's keychain – the UI never sees it. In the portable
   version you can instead store it unencrypted next to LWH (warning in
   Settings); it then travels with the folder.
3. Pick a model from the list or type one, and choose the default provider.

**Privacy:** Generating sends only song context and your request to the
chosen provider (preceding lines, rhyme scheme, syllable and bar data).
There is no telemetry and no other network traffic for AI. The AI tab says
so (“Sent: …”). Without your action (click or Ctrl+J) nothing leaves the
machine; suggestions are never inserted automatically – you take them into
the text with a click or Enter.

Suggestions know the context: bars, syllables, stress and rhyme scheme of
the preceding lines – the rhyme partner of a line is recognized, and the
syllable target is a range with tolerance, not a rigid count. The badge on
every suggestion shows whether the syllable target was met.

## Precise Analysis (Optional)

The built-in DSP analysis is good – for some beats the optional _Beat This!_
model (a neural network) gives more accurate beats. In Settings → Audio you
can enable it and download a model (checksum is verified, internet required,
only on click). Models live under `data/user/models` and can be removed at
any time. Without a model, or on any error, LWH automatically falls back to
the built-in analysis – nothing is lost. The small model (small0) is faster,
the large one (final0) more accurate.

## Exporting

Via “Export…” (Shift+Ctrl+E) in the toolbar:

- **TXT / Markdown:** the plain text, sections with headings.
- **LRC:** synchronized lines with timestamps – playable directly in many
  players. For LRC you need a grid and set line times (record timing or
  check in the karaoke preview).
- **PDF:** a cleanly typeset lyric sheet (generated locally, embedded font).
- **Export as Package…:** a `.lwhz` file with audio and takes for sharing.
  The `.lwh` alone is plain text (JSON) and carries text plus grid.

Saving is Ctrl+S; LWH autosaves drafts and offers recovery after a crash
instead of overwriting silently.

## Saving and Opening Projects

- **Save / Save As…** (Ctrl+S / Shift+Ctrl+S) writes the `.lwh` file;
  “Recent Projects” is on the welcome screen.
- If the audio file is missing (for example after moving it), LWH asks
  whether to locate it elsewhere – your text is preserved.
- **New Project** (Ctrl+N) starts with an empty sheet and no beat.

## Portable Use (No Installation)

The portable ZIP contains LWH without an installer. Unzip it into any folder
(for example on a USB stick) and start `lwh.exe`. With a `portable.flag`
next to the executable, LWH stores everything (settings, cache, models,
recovery) in `data/` in the same folder – otherwise in the usual system
folders. Important: if you enabled portable AI key storage, the file
`data/user/ai-keys.json` lies **unencrypted** in the folder. Do not hand the
folder around lightly.

## Updates

After starting (a few seconds in), LWH quietly checks whether a new version
exists – switchable in Settings → Updates. When an update is available, a
notice appears below the toolbar:

- **View Changes** – everything new since your version.
- **Update Now** – downloads the update (with progress), verifies the
  signature and installs it after your work is saved. Nothing is installed
  without a matching signature. LWH then restarts.
- **Later** – dismisses the notice for this version.

In the portable version, the new ZIP is downloaded instead (the link opens
in your browser). You can check manually at any time via “Check for
Updates…” in the Help menu or in Settings → Updates. “About LWH” (app menu
or Help) shows version, storage mode and all third-party licenses.

## Keyboard Shortcuts (Overview)

The complete searchable list is in the app under Help → Keyboard Shortcuts
(Ctrl+/; macOS: Cmd+/). The most important ones:

| Action                    | Windows/Linux       | macOS              |
| ------------------------- | ------------------- | ------------------ |
| Import Beat               | Ctrl+Shift+I        | Shift+Cmd+I        |
| Save                      | Ctrl+S              | Cmd+S              |
| Export                    | Ctrl+Shift+E        | Shift+Cmd+E        |
| Settings                  | Ctrl+,              | Cmd+,              |
| Play/Pause                | Space or Ctrl+Enter | Space or Cmd+Enter |
| Loop                      | Ctrl+L              | Cmd+L              |
| Metronome                 | K                   | K                  |
| Tap Tempo                 | T                   | T                  |
| Record                    | R                   | R                  |
| Stage Window              | Ctrl+Shift+K        | Shift+Cmd+K        |
| Next Line (AI)            | Ctrl+J              | Cmd+J              |
| Word Details              | F2                  | F2                 |
| Record Timing: line start | J                   | J                  |

Also: arrow keys on the timeline (±1 s, with Shift ±5 s), Page Up/Down
(±10 s), Home/End, I/O set loop start/end, Alt+Arrow Left/Right for previous
/next bar.

## Accessibility

LWH is fully operable by keyboard; focus is always visible. Progress and
status are announced via live regions (import, analyses, AI status, model
download, update notice). UI scale is set in Settings → General (100–200 %) –
everything stays operable. Appearance follows the system (light/dark);
system “reduce motion” and “increased contrast” are respected. Lyric text
size is set in Settings → Editor (14–32 px).

## Troubleshooting

- **No sound / wrong device:** Settings → Audio, choose output and input
  device. On device loss playback pauses with a notice.
- **Microphone blocked:** Check the OS permission for LWH; the Recordings
  tab shows the message with a fix.
- **Analysis off:** Correct the grid by hand (above) or enable precise
  analysis.
- **AI failing:** Connection test in Settings → AI. Common causes: invalid
  key, unknown model, no network. The message names the reason; the app
  remains fully usable without AI.
- **Logs:** Help → “Open Log Folder”.

Happy writing – and remember: the best line is the one you sang out loud.

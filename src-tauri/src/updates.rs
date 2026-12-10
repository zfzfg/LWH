//! Signed in-app updates and release notes (plan S15, concept 4.2).
//!
//! Everything network-related runs in Rust (plan §2.6): the update check and
//! download go through `tauri-plugin-updater` (minisign signature checked
//! against the public key in `tauri.conf.json`), the release notes of all
//! versions since the installed one come from the GitHub Releases API.
//!
//! The GitHub repository is derived from the single updater endpoint in the
//! configuration (`https://github.com/<owner>/<repo>/releases/latest/download/latest.json`).
//! The checked-in configuration points at `zfzfg/LWH`; the release workflow
//! re-writes it from `GITHUB_REPOSITORY` before building
//! (`scripts/release-config.mjs`), so forks and renames publish to their own
//! repository. A config with the placeholder owner `OWNER` reports
//! [`UpdateStatus::NotConfigured`] instead of failing; a non-GitHub endpoint
//! (local test) updates, but has no changelog API or ZIP link.
//!
//! Portable builds never install: they get a link to the new portable ZIP.

use std::sync::Mutex;

use semver::Version;
use serde::{Deserialize, Serialize};
use specta::Type;

/// Event emitted to all windows when a check found a newer version.
pub const UPDATE_AVAILABLE_EVENT: &str = "update://available";

/// Owner placeholder of the checked-in updater endpoint.
pub const PLACEHOLDER_OWNER: &str = "OWNER";

/// Error code: the update check or download failed (network, server, manifest).
pub const UPDATE_FAILED_CODE: &str = "updateFailed";
/// Error code: the downloaded package did not match the signature.
pub const UPDATE_SIGNATURE_CODE: &str = "updateSignature";
/// Error code: install requested in portable mode (portable builds update by ZIP).
pub const UPDATE_PORTABLE_CODE: &str = "updatePortable";
/// Error code: install requested without a pending update.
pub const UPDATE_NONE_CODE: &str = "updateNone";
/// Error code: this build has no update source (placeholder endpoint).
pub const UPDATE_NOT_CONFIGURED_CODE: &str = "updateNotConfigured";

/// Most release notes returned by `releases_changelog`.
pub const MAX_CHANGELOG_ENTRIES: usize = 30;
/// Longest accepted release-notes body in characters (defensive bound).
pub const MAX_NOTES_CHARS: usize = 20_000;

/// GitHub repository the release artifacts live in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseRepo {
    /// Account or organization.
    pub owner: String,
    /// Repository name.
    pub repo: String,
}

impl ReleaseRepo {
    /// `https://github.com/<owner>/<repo>/releases/tag/v<version>`.
    pub fn release_page(&self, version: &str) -> String {
        format!(
            "https://github.com/{}/{}/releases/tag/v{version}",
            self.owner, self.repo
        )
    }

    /// Download URL of the Windows portable ZIP the release workflow uploads
    /// (`LWH_<version>_windows_x64-portable.zip`, see `scripts/portable-zip.mjs`).
    pub fn portable_zip(&self, version: &str) -> String {
        format!(
            "https://github.com/{}/{}/releases/download/v{version}/{}",
            self.owner,
            self.repo,
            portable_zip_name(version)
        )
    }

    /// GitHub Releases API listing.
    pub fn api_releases(&self) -> String {
        format!(
            "https://api.github.com/repos/{}/{}/releases?per_page=50",
            self.owner, self.repo
        )
    }
}

/// File name of the Windows portable ZIP for `version` (shared with the
/// release workflow and `scripts/portable-zip.mjs`).
pub fn portable_zip_name(version: &str) -> String {
    format!("LWH_{version}_windows_x64-portable.zip")
}

fn valid_segment(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 100
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// Derives the GitHub repository from an updater endpoint. `None` for the
/// placeholder owner, non-GitHub hosts and anything that is not HTTPS.
pub fn repo_from_endpoint(endpoint: &str) -> Option<ReleaseRepo> {
    let rest = endpoint.trim().strip_prefix("https://github.com/")?;
    let mut parts = rest.split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    if parts.next() != Some("releases") {
        return None;
    }
    if !valid_segment(owner) || !valid_segment(repo) || owner == PLACEHOLDER_OWNER {
        return None;
    }
    Some(ReleaseRepo {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
    })
}

/// Whether an updater endpoint is a real update source: any URL except the
/// `OWNER` placeholder. Non-GitHub sources (e.g. the local `latest.json` of
/// the updater test in docs/RELEASING.md) still update; only the changelog
/// and the portable ZIP link need a GitHub repository.
pub fn endpoint_is_configured(endpoint: &str) -> bool {
    let endpoint = endpoint.trim();
    !endpoint.is_empty()
        && !endpoint.contains(&format!("/{PLACEHOLDER_OWNER}/"))
        && (endpoint.starts_with("https://") || endpoint.starts_with("http://"))
}

/// First updater endpoint from the plugin configuration (`plugins.updater`).
pub fn configured_endpoint(plugins: &serde_json::Value) -> Option<String> {
    plugins
        .get("updater")?
        .get("endpoints")?
        .as_array()?
        .first()?
        .as_str()
        .map(ToOwned::to_owned)
}

/// Outcome of an update check.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum UpdateStatus {
    /// A newer version is available (`update` is set).
    Available,
    /// The installed version is the newest.
    UpToDate,
    /// This build has no update source (local/dev build).
    NotConfigured,
}

/// A newer version announced by the release manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// New version (semver, without `v`).
    pub version: String,
    /// Installed version.
    pub current_version: String,
    /// Release notes of the new version (Markdown, rendered without raw HTML).
    pub notes: String,
    /// Publication date (RFC 3339), if the manifest has one.
    pub date: Option<String>,
    /// Portable build: no in-place install, the new ZIP is downloaded instead.
    pub portable: bool,
}

/// Result of `update_check`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// What the check found.
    pub status: UpdateStatus,
    /// Installed version.
    pub current_version: String,
    /// The newer version (only with [`UpdateStatus::Available`]).
    pub update: Option<UpdateInfo>,
}

/// Progress of `update_install`, streamed over a channel.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase", tag = "phase")]
pub enum UpdateProgress {
    /// Downloading the signed package.
    Download {
        /// Bytes received so far.
        downloaded: f64,
        /// Total size if the server sent one.
        total: Option<f64>,
    },
    /// Signature verified; the installer runs and the app restarts.
    Installing,
}

/// Release notes of one published version (`releases_changelog`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotes {
    /// Version without `v`.
    pub version: String,
    /// Release title.
    pub name: String,
    /// Publication date (RFC 3339), if published.
    pub date: Option<String>,
    /// Release notes (Markdown).
    pub notes: String,
}

/// What the GitHub Releases API returns (only the fields LWH reads).
#[derive(Debug, Clone, Deserialize)]
pub struct GithubRelease {
    /// Tag, e.g. `v0.2.0`.
    #[serde(default)]
    pub tag_name: String,
    /// Title.
    #[serde(default)]
    pub name: Option<String>,
    /// Markdown body.
    #[serde(default)]
    pub body: Option<String>,
    /// Draft releases are not public.
    #[serde(default)]
    pub draft: bool,
    /// Pre-releases are skipped.
    #[serde(default)]
    pub prerelease: bool,
    /// Publication date.
    #[serde(default)]
    pub published_at: Option<String>,
}

/// Parses `v1.2.3` / `1.2.3` leniently.
pub fn parse_version(text: &str) -> Option<Version> {
    Version::parse(text.trim().trim_start_matches(['v', 'V'])).ok()
}

fn capped(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

/// Release notes of every published, non-pre-release version newer than
/// `since` (newest first, at most [`MAX_CHANGELOG_ENTRIES`]). An unparsable
/// `since` returns the newest entries.
pub fn changelog_since(releases: &[GithubRelease], since: &str) -> Vec<ReleaseNotes> {
    let since = parse_version(since);
    let mut picked: Vec<(Version, &GithubRelease)> = releases
        .iter()
        .filter(|release| !release.draft && !release.prerelease)
        .filter_map(|release| parse_version(&release.tag_name).map(|v| (v, release)))
        .filter(|(version, _)| version.pre.is_empty())
        .filter(|(version, _)| since.as_ref().is_none_or(|since| version > since))
        .collect();
    picked.sort_by(|a, b| b.0.cmp(&a.0));
    picked.dedup_by(|a, b| a.0 == b.0);
    picked
        .into_iter()
        .take(MAX_CHANGELOG_ENTRIES)
        .map(|(version, release)| ReleaseNotes {
            version: version.to_string(),
            name: capped(
                release
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .unwrap_or(release.tag_name.as_str()),
                200,
            ),
            date: release.published_at.clone(),
            notes: capped(release.body.as_deref().unwrap_or_default(), MAX_NOTES_CHARS),
        })
        .collect()
}

/// The update found by the last check, kept for `update_install`.
#[derive(Default)]
pub struct UpdateStore {
    pending: Mutex<Option<tauri_plugin_updater::Update>>,
}

impl UpdateStore {
    /// Remembers (or clears) the pending update.
    pub fn set(&self, update: Option<tauri_plugin_updater::Update>) {
        *self
            .pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = update;
    }

    /// The pending update, if any.
    pub fn get(&self) -> Option<tauri_plugin_updater::Update> {
        self.pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, body: &str) -> GithubRelease {
        GithubRelease {
            tag_name: tag.into(),
            name: Some(format!("LWH {tag}")),
            body: Some(body.into()),
            draft: false,
            prerelease: false,
            published_at: Some("2026-12-10T12:00:00Z".into()),
        }
    }

    #[test]
    fn repo_comes_from_github_endpoint() {
        let repo =
            repo_from_endpoint("https://github.com/acme/LWH/releases/latest/download/latest.json")
                .unwrap();
        assert_eq!(repo.owner, "acme");
        assert_eq!(repo.repo, "LWH");
        assert_eq!(
            repo.portable_zip("1.2.0"),
            "https://github.com/acme/LWH/releases/download/v1.2.0/LWH_1.2.0_windows_x64-portable.zip"
        );
        assert_eq!(
            repo.release_page("1.2.0"),
            "https://github.com/acme/LWH/releases/tag/v1.2.0"
        );
        assert_eq!(
            repo.api_releases(),
            "https://api.github.com/repos/acme/LWH/releases?per_page=50"
        );
    }

    #[test]
    fn placeholder_foreign_and_insecure_endpoints_are_not_configured() {
        for endpoint in [
            "https://github.com/OWNER/LWH/releases/latest/download/latest.json",
            "http://github.com/acme/LWH/releases/latest/download/latest.json",
            "https://example.com/acme/LWH/releases/latest/download/latest.json",
            "https://github.com/acme/LWH/archive/main.zip",
            "https://github.com/ac me/LWH/releases/latest/download/latest.json",
            "",
        ] {
            assert_eq!(repo_from_endpoint(endpoint), None, "{endpoint}");
        }
    }

    #[test]
    fn local_and_github_endpoints_are_configured_but_the_placeholder_is_not() {
        assert!(endpoint_is_configured(
            "https://github.com/acme/LWH/releases/latest/download/latest.json"
        ));
        assert!(endpoint_is_configured("http://127.0.0.1:8765/latest.json"));
        assert!(!endpoint_is_configured(
            "https://github.com/OWNER/LWH/releases/latest/download/latest.json"
        ));
        assert!(!endpoint_is_configured(""));
        assert!(!endpoint_is_configured("file:///tmp/latest.json"));
    }

    #[test]
    fn endpoint_is_read_from_plugin_config() {
        let plugins = serde_json::json!({
            "updater": { "pubkey": "x", "endpoints": ["https://github.com/a/b/releases/latest/download/latest.json"] }
        });
        assert_eq!(
            configured_endpoint(&plugins).as_deref(),
            Some("https://github.com/a/b/releases/latest/download/latest.json")
        );
        assert_eq!(configured_endpoint(&serde_json::json!({})), None);
    }

    #[test]
    fn checked_in_config_points_at_the_release_repo_with_a_public_key() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let plugins = &config["plugins"];
        let endpoint = configured_endpoint(plugins).unwrap();
        let repo = repo_from_endpoint(&endpoint).expect("updater endpoint is a GitHub release URL");
        assert_eq!(repo.repo, "LWH");
        assert!(endpoint.ends_with("/releases/latest/download/latest.json"));
        let pubkey = plugins["updater"]["pubkey"].as_str().unwrap();
        assert!(pubkey.len() > 40, "updater public key missing");
        assert_eq!(config["bundle"]["createUpdaterArtifacts"], true);
    }

    #[test]
    fn changelog_lists_newer_published_versions_newest_first() {
        let mut draft = release("v0.4.0", "draft");
        draft.draft = true;
        let mut pre = release("v0.3.1", "pre");
        pre.prerelease = true;
        let releases = vec![
            release("v0.1.0", "first"),
            release("v0.3.0", "third"),
            release("0.2.0", "second"),
            draft,
            pre,
            release("v0.3.0-beta.1", "beta"),
            release("nightly", "ignored"),
        ];
        let notes = changelog_since(&releases, "0.1.0");
        let versions: Vec<&str> = notes.iter().map(|n| n.version.as_str()).collect();
        assert_eq!(versions, vec!["0.3.0", "0.2.0"]);
        assert_eq!(notes[0].notes, "third");
        assert_eq!(notes[0].name, "LWH v0.3.0");
        assert_eq!(changelog_since(&releases, "garbage").len(), 3);
        assert!(changelog_since(&releases, "v0.3.0").is_empty());
    }

    #[test]
    fn changelog_caps_long_bodies_and_falls_back_to_tag_names() {
        let mut long = release("v1.0.0", &"x".repeat(MAX_NOTES_CHARS + 50));
        long.name = Some("  ".into());
        let notes = changelog_since(&[long], "0.9.0");
        assert_eq!(notes[0].notes.chars().count(), MAX_NOTES_CHARS);
        assert_eq!(notes[0].name, "v1.0.0");
    }

    /// One version source (S15): `package.json`; `tauri.conf.json` points at
    /// it and the Cargo workspace version is kept in sync by
    /// `pnpm release:version`.
    #[test]
    fn versions_come_from_one_source() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).unwrap();
        assert_eq!(package["version"].as_str(), Some(env!("CARGO_PKG_VERSION")));
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["version"], "../package.json");
    }

    #[test]
    fn progress_serializes_with_phase_tag() {
        let json = serde_json::to_value(UpdateProgress::Download {
            downloaded: 10.0,
            total: Some(20.0),
        })
        .unwrap();
        assert_eq!(json["phase"], "download");
        assert_eq!(json["downloaded"], 10.0);
        let json = serde_json::to_value(UpdateProgress::Installing).unwrap();
        assert_eq!(json["phase"], "installing");
    }
}

//! API-key storage (plan S12, D16): OS keyring by default, an opt-in plain
//! JSON file for portable mode. The webview only ever learns "key set: yes".
//!
//! A composite store reads from the primary backend first and falls back to
//! the other one, so flipping the portable-keys option never loses a key that
//! was saved before; writes go to the primary and clear the fallback copy.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Service name of the OS keyring entries (`keyring` account = provider id).
pub const KEYRING_SERVICE: &str = "LWH";

/// A place API keys can be read from and written to.
pub trait KeyStore: Send + Sync {
    /// The stored key of `provider_id`, if any.
    fn get(&self, provider_id: &str) -> Option<String>;
    /// Stores `key` for `provider_id` (replacing any previous value).
    fn set(&self, provider_id: &str, key: &str) -> Result<(), String>;
    /// Removes the key of `provider_id` (no error when absent).
    fn delete(&self, provider_id: &str) -> Result<(), String>;
}

/// OS keyring (`keyring` crate: Windows Credential Manager, macOS Keychain,
/// Linux secret service).
#[derive(Debug, Default)]
pub struct SystemKeyStore;

fn entry(provider_id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, provider_id)
        .map_err(|err| format!("keyring unavailable: {err}"))
}

impl KeyStore for SystemKeyStore {
    fn get(&self, provider_id: &str) -> Option<String> {
        let entry = entry(provider_id).ok()?;
        match entry.get_password() {
            Ok(key) => Some(key),
            Err(keyring::Error::NoEntry) => None,
            Err(err) => {
                // Never log key material; the error kind is enough.
                log::warn!("keyring read failed for provider {provider_id}: {err}");
                None
            }
        }
    }

    fn set(&self, provider_id: &str, key: &str) -> Result<(), String> {
        entry(provider_id)?
            .set_password(key)
            .map_err(|err| format!("keyring write failed: {err}"))
    }

    fn delete(&self, provider_id: &str) -> Result<(), String> {
        match entry(provider_id)?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(format!("keyring delete failed: {err}")),
        }
    }
}

/// Plain JSON file (`data/ai-keys.json`) – portable mode opt-in only, the UI
/// warns about the missing encryption (plan S12).
#[derive(Debug, Clone)]
pub struct FileKeyStore {
    path: PathBuf,
}

impl FileKeyStore {
    /// Creates a store backed by the JSON file at `path`.
    pub fn new(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
        }
    }

    fn load(&self) -> BTreeMap<String, String> {
        match std::fs::read_to_string(&self.path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => BTreeMap::new(),
        }
    }

    fn save(&self, map: &BTreeMap<String, String>) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(map)
            .map_err(|err| format!("key file serialize failed: {err}"))?;
        lwh_core::io::write_atomic(&self.path, &json)
            .map_err(|err| format!("key file write failed: {err}"))
    }
}

impl KeyStore for FileKeyStore {
    fn get(&self, provider_id: &str) -> Option<String> {
        self.load().get(provider_id).cloned()
    }

    fn set(&self, provider_id: &str, key: &str) -> Result<(), String> {
        let mut map = self.load();
        map.insert(provider_id.to_owned(), key.to_owned());
        self.save(&map)
    }

    fn delete(&self, provider_id: &str) -> Result<(), String> {
        let mut map = self.load();
        if map.remove(provider_id).is_some() {
            self.save(&map)?;
        }
        Ok(())
    }
}

/// In-memory store for tests.
#[derive(Debug, Default)]
pub struct MemoryKeyStore {
    map: Mutex<BTreeMap<String, String>>,
}

impl KeyStore for MemoryKeyStore {
    fn get(&self, provider_id: &str) -> Option<String> {
        self.map
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(provider_id)
            .cloned()
    }

    fn set(&self, provider_id: &str, key: &str) -> Result<(), String> {
        self.map
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(provider_id.to_owned(), key.to_owned());
        Ok(())
    }

    fn delete(&self, provider_id: &str) -> Result<(), String> {
        self.map
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(provider_id);
        Ok(())
    }
}

/// Primary store for writes, fallback for reads (see module docs).
pub struct CompositeKeyStore {
    primary: Box<dyn KeyStore>,
    fallback: Box<dyn KeyStore>,
}

impl CompositeKeyStore {
    /// Creates a composite from a primary and a fallback store.
    pub fn new(primary: Box<dyn KeyStore>, fallback: Box<dyn KeyStore>) -> Self {
        Self { primary, fallback }
    }
}

impl KeyStore for CompositeKeyStore {
    fn get(&self, provider_id: &str) -> Option<String> {
        self.primary
            .get(provider_id)
            .filter(|key| !key.trim().is_empty())
            .or_else(|| self.fallback.get(provider_id))
            .filter(|key| !key.trim().is_empty())
    }

    fn set(&self, provider_id: &str, key: &str) -> Result<(), String> {
        self.primary.set(provider_id, key)?;
        let _ = self.fallback.delete(provider_id);
        Ok(())
    }

    fn delete(&self, provider_id: &str) -> Result<(), String> {
        let primary_result = self.primary.delete(provider_id);
        let _ = self.fallback.delete(provider_id);
        primary_result
    }
}

/// The store selected by the `aiPortableKeys` setting: file-backed when the
/// user opted in, keyring otherwise; the other backend stays readable.
pub fn resolve_key_store(portable_keys: bool, file_path: &Path) -> CompositeKeyStore {
    let file: Box<dyn KeyStore> = Box::new(FileKeyStore::new(file_path));
    let system: Box<dyn KeyStore> = Box::new(SystemKeyStore);
    if portable_keys {
        CompositeKeyStore::new(file, system)
    } else {
        CompositeKeyStore::new(system, file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Regression (S14e): without the platform features `keyring` 3 uses its
    /// in-memory mock, where a second `Entry` never sees the first one's
    /// secret – keys were lost on every restart. Real Credential Manager only.
    #[cfg(windows)]
    #[test]
    fn system_store_persists_across_entries() {
        let provider = format!("lwh-test-{}", std::process::id());
        let store = SystemKeyStore;
        store.set(&provider, "not-a-real-key").unwrap();
        // A fresh store/entry must read what the first one wrote.
        let read = SystemKeyStore.get(&provider);
        store.delete(&provider).unwrap();
        assert_eq!(read.as_deref(), Some("not-a-real-key"));
        assert_eq!(SystemKeyStore.get(&provider), None);
    }

    #[test]
    fn memory_store_round_trip() {
        let store = MemoryKeyStore::default();
        assert_eq!(store.get("p1"), None);
        store.set("p1", "secret").unwrap();
        assert_eq!(store.get("p1").as_deref(), Some("secret"));
        store.delete("p1").unwrap();
        assert_eq!(store.get("p1"), None);
        store.delete("p1").unwrap();
    }

    #[test]
    fn file_store_persists_and_composite_falls_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai-keys.json");
        let file = FileKeyStore::new(&path);
        file.set("a", "key-a").unwrap();
        assert_eq!(FileKeyStore::new(&path).get("a").as_deref(), Some("key-a"));

        let primary = MemoryKeyStore::default();
        let composite =
            CompositeKeyStore::new(Box::new(primary), Box::new(FileKeyStore::new(&path)));
        // Read falls back to the file store.
        assert_eq!(composite.get("a").as_deref(), Some("key-a"));
        composite.set("a", "key-new").unwrap();
        assert_eq!(composite.get("a").as_deref(), Some("key-new"));
        // The stale fallback copy is cleared on write.
        assert_eq!(file.get("a"), None);
        composite.delete("a").unwrap();
        assert_eq!(composite.get("a"), None);
    }
}

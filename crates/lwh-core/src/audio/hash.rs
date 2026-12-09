//! Streaming BLAKE3 content hashing for imported audio files.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use crate::{Error, Result};

const HASH_CHUNK_BYTES: usize = 64 * 1024;

/// Computes the BLAKE3 hash of `path` as `"blake3:<hex>"`, streaming in 64 KiB
/// chunks to keep memory constant regardless of file size.
pub fn hash_file(path: &Path) -> Result<String> {
    let mut file = File::open(path).map_err(|err| Error::io(path, err))?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; HASH_CHUNK_BYTES];
    loop {
        let read = file.read(&mut buf).map_err(|err| Error::io(path, err))?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    Ok(format!("blake3:{}", hasher.finalize().to_hex()))
}

/// Computes the BLAKE3 hash of an in-memory byte slice as `"blake3:<hex>"`.
pub fn hash_bytes(bytes: &[u8]) -> String {
    format!("blake3:{}", blake3::hash(bytes).to_hex())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_consistently_and_detects_changes() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.bin");
        let b = dir.path().join("b.bin");
        let payload = vec![0x42u8; 200_000];
        std::fs::write(&a, &payload).unwrap();
        std::fs::write(&b, &payload).unwrap();

        let ha = hash_file(&a).unwrap();
        let hb = hash_file(&b).unwrap();
        assert_eq!(ha, hb);
        assert!(ha.starts_with("blake3:"));
        assert_eq!(ha, hash_bytes(&payload));

        let mut modified = payload;
        modified[150_000] = 0x43;
        std::fs::write(&b, &modified).unwrap();
        assert_ne!(ha, hash_file(&b).unwrap());
    }

    #[test]
    fn missing_file_returns_not_found() {
        let err = hash_file(Path::new("does_not_exist_12345.wav")).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::NotFound);
    }
}

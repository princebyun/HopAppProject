use super::FileFingerprint;
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

const FNV1A32_OFFSET_BASIS: u32 = 0x811C9DC5;
const FNV1A32_PRIME: u32 = 0x01000193;

pub(super) fn file_fingerprint(path: &Path) -> std::io::Result<FileFingerprint> {
    let metadata = std::fs::metadata(path)?;
    let mut file = std::fs::File::open(path)?;
    file_fingerprint_from_metadata(metadata, hash_reader(&mut file)?)
}

pub(super) fn file_fingerprint_from_bytes(
    path: &Path,
    bytes: &[u8],
) -> std::io::Result<FileFingerprint> {
    let metadata = std::fs::metadata(path)?;
    file_fingerprint_from_metadata(metadata, hash_bytes(bytes))
}

fn file_fingerprint_from_metadata(
    metadata: std::fs::Metadata,
    content_hash: u32,
) -> std::io::Result<FileFingerprint> {
    let modified = metadata.modified()?;
    let modified_millis = modified
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    Ok(FileFingerprint {
        len: metadata.len(),
        modified_millis,
        content_hash,
    })
}

fn hash_reader(reader: &mut impl Read) -> std::io::Result<u32> {
    let mut hash = fnv1a32_init();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            return Ok(hash);
        }
        hash = fnv1a32_update(hash, &buffer[..read]);
    }
}

fn hash_bytes(bytes: &[u8]) -> u32 {
    fnv1a32_update(fnv1a32_init(), bytes)
}

fn fnv1a32_init() -> u32 {
    FNV1A32_OFFSET_BASIS
}

fn fnv1a32_update(mut hash: u32, bytes: &[u8]) -> u32 {
    for byte in bytes {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(FNV1A32_PRIME);
    }
    hash
}

pub(super) fn same_path(left: &Path, right: &Path) -> bool {
    if left == right {
        return true;
    }
    match (std::fs::canonicalize(left), std::fs::canonicalize(right)) {
        (Ok(left), Ok(right)) => left == right,
        _ => false,
    }
}

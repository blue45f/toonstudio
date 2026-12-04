//! GLB envelope parser pilot. JSON, digest, model/resource budgets and renderer
//! admission remain the TypeScript validator's responsibility.

#![no_std]
#![forbid(unsafe_code)]

use core::ops::Range;

const HEADER_BYTES: usize = 12;
const CHUNK_HEADER_BYTES: usize = 8;
const GLB_MAGIC: u32 = 0x4654_6c67;
const GLB_VERSION: u32 = 2;
const JSON_CHUNK: u32 = 0x4e4f_534a;
const BIN_CHUNK: u32 = 0x004e_4942;
pub const MAX_JSON_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub struct GlbEnvelope {
    pub json: Range<usize>,
    pub bin: Option<Range<usize>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnvelopeError {
    TruncatedHeader,
    InvalidMagic,
    UnsupportedVersion,
    DeclaredLengthMismatch,
    InvalidChunkAlignment,
    InvalidChunkBounds,
    MissingJsonChunk,
    DuplicateJsonChunk,
    DuplicateBinChunk,
    JsonChunkTooLarge,
    UnsupportedChunkType,
}

impl EnvelopeError {
    pub const fn code(self) -> &'static str {
        match self {
            Self::TruncatedHeader => "truncated-header",
            Self::InvalidMagic => "invalid-magic",
            Self::UnsupportedVersion => "unsupported-version",
            Self::DeclaredLengthMismatch => "declared-length-mismatch",
            Self::InvalidChunkAlignment => "invalid-chunk-alignment",
            Self::InvalidChunkBounds => "invalid-chunk-bounds",
            Self::MissingJsonChunk => "missing-json-chunk",
            Self::DuplicateJsonChunk => "duplicate-json-chunk",
            Self::DuplicateBinChunk => "duplicate-bin-chunk",
            Self::JsonChunkTooLarge => "json-chunk-too-large",
            Self::UnsupportedChunkType => "unsupported-chunk-type",
        }
    }
}

fn read_word(bytes: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let word = bytes.get(offset..end)?.try_into().ok()?;
    Some(u32::from_le_bytes(word))
}

/// Returns half-open, payload-only byte ranges. The configured JSON limit must
/// already have passed caller validation and is clamped to the hard ceiling.
pub fn inspect_glb_envelope(
    bytes: &[u8],
    max_json_bytes: usize,
) -> Result<GlbEnvelope, EnvelopeError> {
    use EnvelopeError::*;

    if bytes.len() < HEADER_BYTES + CHUNK_HEADER_BYTES {
        return Err(TruncatedHeader);
    }
    if read_word(bytes, 0) != Some(GLB_MAGIC) {
        return Err(InvalidMagic);
    }
    if read_word(bytes, 4) != Some(GLB_VERSION) {
        return Err(UnsupportedVersion);
    }
    if read_word(bytes, 8).and_then(|length| usize::try_from(length).ok()) != Some(bytes.len()) {
        return Err(DeclaredLengthMismatch);
    }

    let mut offset = HEADER_BYTES;
    let mut json = None;
    let mut bin = None;
    while offset < bytes.len() {
        if offset % 4 != 0 {
            return Err(InvalidChunkAlignment);
        }
        let content = offset
            .checked_add(CHUNK_HEADER_BYTES)
            .ok_or(InvalidChunkBounds)?;
        if content > bytes.len() {
            return Err(InvalidChunkBounds);
        }
        let length = usize::try_from(read_word(bytes, offset).ok_or(InvalidChunkBounds)?)
            .map_err(|_| InvalidChunkBounds)?;
        let kind = read_word(bytes, content - 4).ok_or(InvalidChunkBounds)?;
        if length % 4 != 0 {
            return Err(InvalidChunkAlignment);
        }
        let end = content
            .checked_add(length)
            .filter(|end| *end <= bytes.len())
            .ok_or(InvalidChunkBounds)?;
        if offset == HEADER_BYTES && kind != JSON_CHUNK {
            return Err(MissingJsonChunk);
        }
        match kind {
            JSON_CHUNK if json.is_some() => return Err(DuplicateJsonChunk),
            JSON_CHUNK if length > max_json_bytes.min(MAX_JSON_BYTES) => {
                return Err(JsonChunkTooLarge)
            }
            JSON_CHUNK => json = Some(content..end),
            BIN_CHUNK if bin.is_some() => return Err(DuplicateBinChunk),
            BIN_CHUNK => bin = Some(content..end),
            _ => return Err(UnsupportedChunkType),
        }
        offset = end;
    }
    Ok(GlbEnvelope {
        json: json.ok_or(MissingJsonChunk)?,
        bin,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_payload_only_ranges_and_keeps_empty_bin_present() {
        let bytes = b"glTF\x02\0\0\0\x20\0\0\0\x04\0\0\0JSON{}  \0\0\0\0BIN\0";
        assert_eq!(
            inspect_glb_envelope(bytes, MAX_JSON_BYTES),
            Ok(GlbEnvelope {
                json: 20..24,
                bin: Some(32..32)
            }),
        );
        assert_eq!(
            inspect_glb_envelope(bytes, 3),
            Err(EnvelopeError::JsonChunkTooLarge)
        );
        assert_eq!(
            inspect_glb_envelope(&bytes[..19], 3),
            Err(EnvelopeError::TruncatedHeader)
        );
    }
}

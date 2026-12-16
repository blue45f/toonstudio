//! 고정 `16 KiB` 청크 링 버퍼 기반 TTS 바이너리 오디오 스트리머 (`Gemini` WAV · `Deepgram` Aura-2 MP3).
//!
//! - 기존 `creator-intelligence-core.ts`의 `synthesizeVoice`가 최대 `5.46 MiB` Base64 JSON 문자열과
//!   전체 `Uint8Array` 복사본을 V8 힙에 동시에 올리던 메모리 스파이크를 제거한다.
//! - 첫 12바이트 헤더(`RIFF....WAVE` 또는 `ID3`/MPEG Sync)만 즉시 검증한 뒤 `16 KiB` 고정 조각으로
//!   클라이언트에 무복사(`bytes::Bytes`) 중계하고, `4 MiB` 상한 초과 시 스트림을 즉시 차단한다.

use bytes::{Bytes, BytesMut};
use serde::{Deserialize, Serialize};

pub const TTS_STREAM_CHUNK_BYTES: usize = 16 * 1024;
pub const TTS_MAX_AUDIO_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TtsVoiceProvider {
    Gemini,
    Deepgram,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TtsStreamError {
    EmptyOrOversizedText {
        len: usize,
    },
    ControlCharRejected,
    NonEnglishOnDeepgramAura,
    InvalidAudioMagicHeader,
    AudioSizeBudgetExceeded {
        max_bytes: usize,
        actual_bytes: usize,
    },
}

fn contains_cjk_or_hangul(text: &str) -> bool {
    text.chars().any(|ch| {
        ('\u{AC00}'..='\u{D7A3}').contains(&ch)
            || ('\u{3131}'..='\u{318E}').contains(&ch)
            || ('\u{3040}'..='\u{30FF}').contains(&ch)
            || ('\u{4E00}'..='\u{9FFF}').contains(&ch)
    })
}

/// 업스트림 네트워크 호출 전 대사 입력 및 Deepgram 영문 전용 제약을 확정 검증한다.
pub fn validate_tts_synthesis_input(
    provider: TtsVoiceProvider,
    text: &str,
    language_tag: Option<&str>,
) -> Result<String, TtsStreamError> {
    let trimmed = text.trim();
    let char_count = trimmed.chars().count();
    if char_count == 0 || char_count > 1_500 {
        return Err(TtsStreamError::EmptyOrOversizedText { len: char_count });
    }
    if trimmed
        .chars()
        .any(|c| (c as u32) <= 31 || (c as u32) == 127)
    {
        return Err(TtsStreamError::ControlCharRejected);
    }
    if provider == TtsVoiceProvider::Deepgram {
        let lang_ok = language_tag
            .map(|l| {
                let lower = l.to_ascii_lowercase();
                lower == "en" || lower.starts_with("en-")
            })
            .unwrap_or(false);
        if !lang_ok || contains_cjk_or_hangul(trimmed) {
            return Err(TtsStreamError::NonEnglishOnDeepgramAura);
        }
    }
    Ok(trimmed.to_string())
}

/// 고정 16 KiB 청크 분할 + 매직 헤더 검증 + 4 MiB 예산 상한을 강제하는 오디오 스트림 파이프.
#[derive(Debug)]
pub struct TtsChunkFramer {
    provider: TtsVoiceProvider,
    buffer: BytesMut,
    header_verified: bool,
    total_emitted_bytes: usize,
}

impl TtsChunkFramer {
    pub fn new(provider: TtsVoiceProvider) -> Self {
        Self {
            provider,
            buffer: BytesMut::with_capacity(TTS_STREAM_CHUNK_BYTES * 2),
            header_verified: false,
            total_emitted_bytes: 0,
        }
    }

    pub fn total_bytes(&self) -> usize {
        self.total_emitted_bytes + self.buffer.len()
    }

    pub fn push_audio_bytes(&mut self, incoming: &[u8]) -> Result<Vec<Bytes>, TtsStreamError> {
        let projected = self
            .total_emitted_bytes
            .saturating_add(self.buffer.len())
            .saturating_add(incoming.len());
        if projected > TTS_MAX_AUDIO_BYTES {
            return Err(TtsStreamError::AudioSizeBudgetExceeded {
                max_bytes: TTS_MAX_AUDIO_BYTES,
                actual_bytes: projected,
            });
        }

        self.buffer.extend_from_slice(incoming);

        if !self.header_verified && self.buffer.len() >= 12 {
            self.verify_header()?;
            self.header_verified = true;
        }

        let mut chunks = Vec::new();
        if self.header_verified {
            while self.buffer.len() >= TTS_STREAM_CHUNK_BYTES {
                let piece = self.buffer.split_to(TTS_STREAM_CHUNK_BYTES).freeze();
                self.total_emitted_bytes += piece.len();
                chunks.push(piece);
            }
        }
        Ok(chunks)
    }

    pub fn finish(&mut self) -> Result<Option<Bytes>, TtsStreamError> {
        if !self.header_verified {
            self.verify_header()?;
            self.header_verified = true;
        }
        if self.buffer.is_empty() {
            return Ok(None);
        }
        let tail = self.buffer.split().freeze();
        self.total_emitted_bytes += tail.len();
        Ok(Some(tail))
    }

    fn verify_header(&self) -> Result<(), TtsStreamError> {
        match self.provider {
            TtsVoiceProvider::Gemini => {
                if self.buffer.len() < 12
                    || &self.buffer[0..4] != b"RIFF"
                    || &self.buffer[8..12] != b"WAVE"
                {
                    return Err(TtsStreamError::InvalidAudioMagicHeader);
                }
            }
            TtsVoiceProvider::Deepgram => {
                let is_id3 = self.buffer.len() >= 3 && &self.buffer[0..3] == b"ID3";
                let is_mpeg_sync = self.buffer.len() >= 2
                    && self.buffer[0] == 0xFF
                    && (self.buffer[1] & 0xE0) == 0xE0;
                if !is_id3 && !is_mpeg_sync {
                    return Err(TtsStreamError::InvalidAudioMagicHeader);
                }
            }
        }
        Ok(())
    }
}

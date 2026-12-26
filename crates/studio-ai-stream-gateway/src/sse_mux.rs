//! 제로포즈(Zero-Pause) SSE(`text/event-stream`) 증분 파서 및 통합 스트림 멀티플렉서.
//!
//! - 기존 Node.js(`studio-ai-gateway-transmission.ts`의 `stream: false`)가 45~120초 동안 전체 JSON을
//!   V8 힙에 버퍼링하던 병목을 제거한다.
//! - Anthropic Messages SSE와 OpenAI 호환 Chat Completions SSE 바이트 청크를 라인 단위로 즉시 해석해
//!   단일 정규화 이벤트(`meta` -> `delta` -> `usage` -> `done`)로 중계한다.

use crate::provider_router::AiProviderId;
use serde::de::{IgnoredAny, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use std::borrow::Cow;
use std::fmt;

const MAX_SSE_LINE_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StreamTokenUsage {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum NormalizedSseFrame {
    Meta {
        provider: String,
        model: String,
        failover_from: Option<String>,
    },
    Delta {
        text: String,
    },
    Usage {
        usage: StreamTokenUsage,
    },
    Done {
        stop_reason: String,
    },
}

impl NormalizedSseFrame {
    /// 재사용 버퍼에 표준 `text/event-stream` 와이어 바이트를 직접 기록한다.
    pub fn write_sse_wire_into(&self, out: &mut Vec<u8>) -> Result<(), serde_json::Error> {
        let event_name = match self {
            Self::Meta { .. } => "meta",
            Self::Delta { .. } => "delta",
            Self::Usage { .. } => "usage",
            Self::Done { .. } => "done",
        };
        out.extend_from_slice(b"event: ");
        out.extend_from_slice(event_name.as_bytes());
        out.extend_from_slice(b"\ndata: ");
        serde_json::to_writer(&mut *out, self)?;
        out.extend_from_slice(b"\n\n");
        Ok(())
    }

    /// 표준 `text/event-stream` 와이어 포맷 직렬화.
    pub fn to_sse_wire(&self) -> String {
        let mut buf = Vec::with_capacity(128);
        if self.write_sse_wire_into(&mut buf).is_err() {
            let event_name = match self {
                Self::Meta { .. } => "meta",
                Self::Delta { .. } => "delta",
                Self::Usage { .. } => "usage",
                Self::Done { .. } => "done",
            };
            return format!("event: {event_name}\ndata: {{}}\n\n");
        }
        String::from_utf8(buf).unwrap_or_else(|_| "event: done\ndata: {}\n\n".to_string())
    }
}

#[derive(Deserialize)]
struct AnthropicUsage {
    #[serde(default)]
    input_tokens: Option<u64>,
    #[serde(default)]
    output_tokens: Option<u64>,
}

#[derive(Deserialize)]
struct AnthropicMessage {
    #[serde(default)]
    usage: Option<AnthropicUsage>,
}

#[derive(Deserialize)]
struct AnthropicDelta<'a> {
    #[serde(default, borrow)]
    text: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    stop_reason: Option<Cow<'a, str>>,
}

#[derive(Deserialize)]
struct AnthropicEvent<'a> {
    #[serde(rename = "type", default, borrow)]
    event_type: Option<Cow<'a, str>>,
    #[serde(default)]
    message: Option<AnthropicMessage>,
    #[serde(default, borrow)]
    delta: Option<AnthropicDelta<'a>>,
    #[serde(default)]
    usage: Option<AnthropicUsage>,
}

#[derive(Deserialize)]
struct OpenAiUsage {
    #[serde(default)]
    prompt_tokens: Option<u64>,
    #[serde(default)]
    completion_tokens: Option<u64>,
    #[serde(default)]
    total_tokens: Option<u64>,
}

#[derive(Deserialize)]
struct OpenAiDelta<'a> {
    #[serde(default, borrow)]
    content: Option<Cow<'a, str>>,
}

#[derive(Deserialize)]
struct OpenAiChoice<'a> {
    #[serde(default, borrow)]
    delta: Option<OpenAiDelta<'a>>,
}

struct FirstChoiceOpt<'a>(Option<OpenAiChoice<'a>>);

impl<'de: 'a, 'a> Deserialize<'de> for FirstChoiceOpt<'a> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct FirstChoiceVisitor<'b>(std::marker::PhantomData<&'b ()>);

        impl<'de: 'b, 'b> Visitor<'de> for FirstChoiceVisitor<'b> {
            type Value = FirstChoiceOpt<'b>;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a sequence of chat completion choices")
            }

            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                let first = seq.next_element::<OpenAiChoice<'b>>()?;
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(FirstChoiceOpt(first))
            }
        }

        deserializer.deserialize_seq(FirstChoiceVisitor(std::marker::PhantomData))
    }
}

#[derive(Deserialize)]
struct OpenAiEvent<'a> {
    #[serde(default)]
    usage: Option<OpenAiUsage>,
    #[serde(default, borrow)]
    choices: Option<FirstChoiceOpt<'a>>,
}

/// TCP/TLS 소켓에서 임의 경계로 분할 도착하는 바이트 조각을 무복사 슬라이스로 소비하는 증분 SSE 트랜스코더.
#[derive(Debug, Clone)]
pub struct IncrementalSseTranscoder {
    provider: AiProviderId,
    line_buffer: Vec<u8>,
    discarding_oversized_line: bool,
    accumulated_usage: StreamTokenUsage,
    emitted_tokens_flag: bool,
    finished: bool,
}

impl IncrementalSseTranscoder {
    pub fn new(provider: AiProviderId) -> Self {
        Self {
            provider,
            line_buffer: Vec::with_capacity(1024),
            discarding_oversized_line: false,
            accumulated_usage: StreamTokenUsage::default(),
            emitted_tokens_flag: false,
            finished: false,
        }
    }

    #[inline]
    pub fn first_token_emitted(&self) -> bool {
        self.emitted_tokens_flag
    }

    #[inline]
    pub fn usage(&self) -> StreamTokenUsage {
        self.accumulated_usage
    }

    /// 업스트림 바이트 청크를 밀어 넣고 완성된 정규화 SSE 프레임들을 즉시 반환한다.
    pub fn push_chunk(&mut self, bytes: &[u8]) -> Vec<NormalizedSseFrame> {
        let mut frames = Vec::new();
        let mut cursor = 0usize;
        while cursor < bytes.len() {
            let remaining = &bytes[cursor..];
            let Some(rel_nl) = remaining.iter().position(|&b| b == b'\n') else {
                if self.discarding_oversized_line {
                    break;
                }
                if self.line_buffer.len().saturating_add(remaining.len()) > MAX_SSE_LINE_BYTES {
                    // 상한을 넘은 라인은 잘린 접두사를 파싱하지 않고 다음 '\n'까지 통째로 버린다.
                    self.line_buffer.clear();
                    self.discarding_oversized_line = true;
                    break;
                }
                self.line_buffer.extend_from_slice(remaining);
                break;
            };
            let segment = &remaining[..rel_nl];
            cursor += rel_nl + 1;
            if self.discarding_oversized_line {
                self.discarding_oversized_line = false;
                self.line_buffer.clear();
                continue;
            }
            if self.line_buffer.is_empty() {
                if segment.len() > MAX_SSE_LINE_BYTES {
                    continue;
                }
                let trimmed_bytes = segment.strip_suffix(b"\r").unwrap_or(segment);
                if !trimmed_bytes.is_empty() {
                    if let Ok(line) = std::str::from_utf8(trimmed_bytes) {
                        self.parse_data_line(line.trim(), &mut frames);
                    }
                }
            } else {
                if self.line_buffer.len().saturating_add(segment.len()) > MAX_SSE_LINE_BYTES {
                    self.line_buffer.clear();
                    continue;
                }
                self.line_buffer.extend_from_slice(segment);
                if self.line_buffer.last() == Some(&b'\r') {
                    self.line_buffer.pop();
                }
                if !self.line_buffer.is_empty() {
                    let mut raw_line = std::mem::take(&mut self.line_buffer);
                    if let Ok(line) = std::str::from_utf8(&raw_line) {
                        self.parse_data_line(line.trim(), &mut frames);
                    }
                    raw_line.clear();
                    self.line_buffer = raw_line;
                }
            }
        }
        frames
    }

    fn parse_data_line(&mut self, line: &str, out: &mut Vec<NormalizedSseFrame>) {
        let Some(raw_data) = line.strip_prefix("data:") else {
            return;
        };
        let payload_str = raw_data.trim();
        if payload_str.is_empty() {
            return;
        }
        if payload_str == "[DONE]" {
            if !self.finished {
                self.finished = true;
                if self.accumulated_usage.total_tokens > 0 {
                    out.push(NormalizedSseFrame::Usage {
                        usage: self.accumulated_usage,
                    });
                }
                out.push(NormalizedSseFrame::Done {
                    stop_reason: "stop".to_string(),
                });
            }
            return;
        }

        if self.provider == AiProviderId::Anthropic {
            if let Ok(ev) = serde_json::from_str::<AnthropicEvent<'_>>(payload_str) {
                self.parse_anthropic_event(ev, out);
            }
        } else if let Ok(ev) = serde_json::from_str::<OpenAiEvent<'_>>(payload_str) {
            self.parse_openai_compat_event(ev, out);
        }
    }

    fn parse_anthropic_event(&mut self, ev: AnthropicEvent<'_>, out: &mut Vec<NormalizedSseFrame>) {
        let Some(event_type) = ev.event_type.as_deref() else {
            return;
        };
        match event_type {
            "message_start" => {
                if let Some(in_tok) = ev
                    .message
                    .and_then(|m| m.usage)
                    .and_then(|u| u.input_tokens)
                {
                    self.accumulated_usage.prompt_tokens = in_tok as u32;
                    self.accumulated_usage.total_tokens = self.accumulated_usage.prompt_tokens
                        + self.accumulated_usage.completion_tokens;
                }
            }
            "content_block_delta" => {
                if let Some(text) = ev.delta.and_then(|d| d.text) {
                    if !text.is_empty() {
                        self.emitted_tokens_flag = true;
                        out.push(NormalizedSseFrame::Delta {
                            text: text.into_owned(),
                        });
                    }
                }
            }
            "message_delta" => {
                if let Some(out_tok) = ev.usage.and_then(|u| u.output_tokens) {
                    self.accumulated_usage.completion_tokens = out_tok as u32;
                    self.accumulated_usage.total_tokens = self.accumulated_usage.prompt_tokens
                        + self.accumulated_usage.completion_tokens;
                }
                if let Some(reason) = ev.delta.and_then(|d| d.stop_reason) {
                    self.finished = true;
                    out.push(NormalizedSseFrame::Usage {
                        usage: self.accumulated_usage,
                    });
                    out.push(NormalizedSseFrame::Done {
                        stop_reason: reason.into_owned(),
                    });
                }
            }
            _ => {}
        }
    }

    fn parse_openai_compat_event(
        &mut self,
        ev: OpenAiEvent<'_>,
        out: &mut Vec<NormalizedSseFrame>,
    ) {
        if let Some(usage_obj) = ev.usage {
            let p = usage_obj.prompt_tokens.unwrap_or(0) as u32;
            let c = usage_obj.completion_tokens.unwrap_or(0) as u32;
            let t = usage_obj.total_tokens.unwrap_or(u64::from(p + c)) as u32;
            if t > 0 || p > 0 || c > 0 {
                self.accumulated_usage = StreamTokenUsage {
                    prompt_tokens: p,
                    completion_tokens: c,
                    total_tokens: t,
                };
            }
        }

        if let Some(content) = ev
            .choices
            .and_then(|c| c.0)
            .and_then(|ch| ch.delta)
            .and_then(|d| d.content)
        {
            if !content.is_empty() {
                self.emitted_tokens_flag = true;
                out.push(NormalizedSseFrame::Delta {
                    text: content.into_owned(),
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oversized_sse_line_is_discarded_through_newline_without_parsing_prefix() {
        let mut transcoder = IncrementalSseTranscoder::new(AiProviderId::Groq);
        // Valid-looking JSON prefix padded past MAX_SSE_LINE_BYTES across multiple chunks.
        let mut chunk1 = b"data: {\"choices\":[{\"delta\":{\"content\":\"leak\"}}]}".to_vec();
        chunk1.resize(MAX_SSE_LINE_BYTES + 16, b' ');
        assert!(transcoder.push_chunk(&chunk1).is_empty());
        assert!(transcoder.discarding_oversized_line);
        assert!(!transcoder.first_token_emitted());

        // Tail of the oversized line containing a valid-looking data payload must still be dropped.
        let chunk2 = b"data: {\"choices\":[{\"delta\":{\"content\":\"tail\"}}]}\n";
        assert!(transcoder.push_chunk(chunk2).is_empty());
        assert!(!transcoder.discarding_oversized_line);
        assert!(!transcoder.first_token_emitted());

        // Following normal SSE line parses cleanly.
        let chunk3 = b"data: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n";
        let frames = transcoder.push_chunk(chunk3);
        assert_eq!(frames, vec![NormalizedSseFrame::Delta { text: "ok".into() }]);

        // Single-chunk oversized complete line is also dropped cleanly.
        let mut single = b"data: {\"choices\":[{\"delta\":{\"content\":\"huge\"}}]}".to_vec();
        single.resize(MAX_SSE_LINE_BYTES + 32, b' ');
        single.push(b'\n');
        assert!(transcoder.push_chunk(&single).is_empty());
    }
}

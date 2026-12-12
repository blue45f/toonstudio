//! 제로포즈(Zero-Pause) SSE(`text/event-stream`) 증분 파서 및 통합 스트림 멀티플렉서.
//!
//! - 기존 Node.js(`studio-ai-gateway-transmission.ts`의 `stream: false`)가 45~120초 동안 전체 JSON을
//!   V8 힙에 버퍼링하던 병목을 제거한다.
//! - Anthropic Messages SSE와 OpenAI 호환 Chat Completions SSE 바이트 청크를 라인 단위로 즉시 해석해
//!   단일 정규화 이벤트(`meta` -> `delta` -> `usage` -> `done`)로 중계한다.

use crate::provider_router::AiProviderId;
use serde::{Deserialize, Serialize};
use serde_json::Value;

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
    /// 표준 `text/event-stream` 와이어 포맷 직렬화.
    pub fn to_sse_wire(&self) -> String {
        let event_name = match self {
            Self::Meta { .. } => "meta",
            Self::Delta { .. } => "delta",
            Self::Usage { .. } => "usage",
            Self::Done { .. } => "done",
        };
        let json = serde_json::to_string(self).unwrap_or_else(|_| "{}".to_string());
        format!("event: {event_name}\ndata: {json}\n\n")
    }
}

/// TCP/TLS 소켓에서 임의 경계로 분할 도착하는 바이트 조각을 재조립 없이 한 줄씩 소비하는 증분 SSE 트랜스코더.
#[derive(Debug, Clone)]
pub struct IncrementalSseTranscoder {
    provider: AiProviderId,
    line_buffer: Vec<u8>,
    accumulated_usage: StreamTokenUsage,
    emitted_tokens_flag: bool,
    finished: bool,
}

impl IncrementalSseTranscoder {
    pub fn new(provider: AiProviderId) -> Self {
        Self {
            provider,
            line_buffer: Vec::with_capacity(1024),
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
        for &b in bytes {
            if b == b'\n' {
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
            } else if self.line_buffer.len() < 256 * 1024 {
                self.line_buffer.push(b);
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

        let Ok(val) = serde_json::from_str::<Value>(payload_str) else {
            return;
        };

        if self.provider == AiProviderId::Anthropic {
            self.parse_anthropic_event(&val, out);
        } else {
            self.parse_openai_compat_event(&val, out);
        }
    }

    fn parse_anthropic_event(&mut self, val: &Value, out: &mut Vec<NormalizedSseFrame>) {
        let event_type = val.get("type").and_then(Value::as_str).unwrap_or("");
        match event_type {
            "message_start" => {
                if let Some(in_tok) = val
                    .pointer("/message/usage/input_tokens")
                    .and_then(Value::as_u64)
                {
                    self.accumulated_usage.prompt_tokens = in_tok as u32;
                    self.accumulated_usage.total_tokens =
                        self.accumulated_usage.prompt_tokens + self.accumulated_usage.completion_tokens;
                }
            }
            "content_block_delta" => {
                if let Some(text) = val.pointer("/delta/text").and_then(Value::as_str) {
                    if !text.is_empty() {
                        self.emitted_tokens_flag = true;
                        out.push(NormalizedSseFrame::Delta {
                            text: text.to_string(),
                        });
                    }
                }
            }
            "message_delta" => {
                if let Some(out_tok) = val.pointer("/usage/output_tokens").and_then(Value::as_u64) {
                    self.accumulated_usage.completion_tokens = out_tok as u32;
                    self.accumulated_usage.total_tokens =
                        self.accumulated_usage.prompt_tokens + self.accumulated_usage.completion_tokens;
                }
                if let Some(reason) = val.pointer("/delta/stop_reason").and_then(Value::as_str) {
                    self.finished = true;
                    out.push(NormalizedSseFrame::Usage {
                        usage: self.accumulated_usage,
                    });
                    out.push(NormalizedSseFrame::Done {
                        stop_reason: reason.to_string(),
                    });
                }
            }
            _ => {}
        }
    }

    fn parse_openai_compat_event(&mut self, val: &Value, out: &mut Vec<NormalizedSseFrame>) {
        if let Some(usage_obj) = val.get("usage") {
            let p = usage_obj
                .get("prompt_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32;
            let c = usage_obj
                .get("completion_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32;
            let t = usage_obj
                .get("total_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(u64::from(p + c)) as u32;
            if t > 0 || p > 0 || c > 0 {
                self.accumulated_usage = StreamTokenUsage {
                    prompt_tokens: p,
                    completion_tokens: c,
                    total_tokens: t,
                };
            }
        }

        if let Some(content) = val
            .pointer("/choices/0/delta/content")
            .and_then(Value::as_str)
        {
            if !content.is_empty() {
                self.emitted_tokens_flag = true;
                out.push(NormalizedSseFrame::Delta {
                    text: content.to_string(),
                });
            }
        }
    }
}

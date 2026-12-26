//! `studio-music` 모듈 순수 Rust 핸들러 (`GET /api/studio-music/status`, `POST /api/studio-music/generate`).

use serde_json::{json, Value};

use super::music_composition::{build_composition_plan, build_prompt, parse_brief};
use crate::crypto::{format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use crate::security_middleware::{ApiError, RequestContext};

const MUSIC_OUTPUT_FORMAT_REQUEST: &str = "auto";
const MUSIC_OUTPUT_FORMAT: &str = "mp3_48000_192";
const MUSIC_TERMS_URL: &str = "https://elevenlabs.io/eleven-music-model-specific-terms";
const MUSIC_MAX_BYTES: usize = 2_500_000;

const MUSIC_ADMISSION_LUA: &str = "
local receipt = redis.call('GET', KEYS[1])
if receipt then
  if receipt == ARGV[1] then return 'duplicate' else return 'conflict' end
end
local seconds = tonumber(ARGV[2])
local userUsed = tonumber(redis.call('GET', KEYS[2]) or '0')
local totalUsed = tonumber(redis.call('GET', KEYS[3]) or '0')
if userUsed + seconds > tonumber(ARGV[3]) then return 'user-limit' end
if totalUsed + seconds > tonumber(ARGV[4]) then return 'global-limit' end
redis.call('SET', KEYS[1], ARGV[1], 'EX', 172800)
redis.call('INCRBY', KEYS[2], seconds)
redis.call('EXPIRE', KEYS[2], 172800)
redis.call('INCRBY', KEYS[3], seconds)
redis.call('EXPIRE', KEYS[3], 172800)
return 'accepted'
";

fn is_valid_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (idx, &ch) in b.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if ch != b'-' {
                return false;
            }
            continue;
        }
        if !ch.is_ascii_hexdigit() {
            return false;
        }
    }
    matches!(b[14], b'1'..=b'8') && matches!(b[19].to_ascii_lowercase(), b'8' | b'9' | b'a' | b'b')
}

fn valid_upstash_origin(raw: &str) -> Option<String> {
    let rest = raw.trim().strip_prefix("https://")?;
    let host = rest.strip_suffix('/').unwrap_or(rest);
    if host.is_empty() || host.contains(['/', '?', '#', '@', ':']) || !host.ends_with(".upstash.io")
    {
        return None;
    }
    Some(format!("https://{host}"))
}

pub fn music_status(env: &dyn Fn(&str) -> Option<String>) -> Value {
    let has_key = env("ELEVENLABS_API_KEY").is_some_and(|s| !s.trim().is_empty());
    let has_redis_token = env("UPSTASH_REDIS_REST_TOKEN").is_some_and(|s| !s.trim().is_empty());
    let has_redis_url = env("UPSTASH_REDIS_REST_URL")
        .as_deref()
        .and_then(valid_upstash_origin)
        .is_some();
    let license_ok = env("STUDIO_MUSIC_LICENSE_ACKNOWLEDGED").as_deref() == Some("true");
    let flag_on = env("STUDIO_MUSIC_ENABLED").as_deref() == Some("true");
    let enabled = flag_on && has_key && has_redis_token && has_redis_url && license_ok;
    let reason = if enabled {
        "ready"
    } else if !flag_on {
        "disabled"
    } else {
        "configuration-required"
    };
    json!({
        "enabled": enabled,
        "reason": reason,
        "provider": "elevenlabs",
        "maxSeconds": 60,
    })
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_env(req, ctx, outbound, &|k| std::env::var(k).ok())
}

pub fn handle_with_env(
    req: &HttpRequest,
    ctx: &RequestContext,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/studio-music/status") => {
            let mut res = HttpResponse::json(200, &music_status(env));
            res.set_header(
                "Cache-Control",
                if ctx.auth_user.is_none() {
                    "public, max-age=15, s-maxage=30, stale-while-revalidate=120"
                } else {
                    "private, no-store, max-age=0"
                },
            );
            Ok(Some(res))
        }
        (HttpMethod::Post, "/api/studio-music/generate") => {
            let mut res = generate_music(req, ctx, outbound, env)?;
            res.set_header("Cache-Control", "no-store, max-age=0");
            Ok(Some(res))
        }
        _ => Ok(None),
    }
}

fn limit_val(raw: Option<String>, fallback: u64, max: u64) -> Result<u64, ApiError> {
    let Some(s) = raw.filter(|v| !v.trim().is_empty()) else {
        return Ok(fallback);
    };
    s.trim()
        .parse::<u64>()
        .ok()
        .filter(|&v| v >= 15 && v <= max)
        .ok_or_else(|| music_err(503, "음악 생성 사용량 설정을 확인해야 해요."))
}

fn music_err(status: u16, msg: &str) -> ApiError {
    ApiError::new(status, json!({ "statusCode": status, "message": msg }))
}

fn generate_music(
    req: &HttpRequest,
    ctx: &RequestContext,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<HttpResponse, ApiError> {
    let user = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| music_err(401, "음악을 생성하려면 로그인이 필요해요."))?;
    let status_val = music_status(env);
    if status_val.get("enabled").and_then(Value::as_bool) != Some(true) {
        return Err(music_err(
            503,
            "음악 생성은 아직 활성화되지 않았어요. 운영자가 API·이용 조건·사용량 제한 설정을 확인해야 해요.",
        ));
    }
    let key = req
        .single_header("idempotency-key")
        .filter(|k| is_valid_uuid(k))
        .ok_or_else(|| music_err(400, "올바른 생성 요청 ID가 필요해요."))?;
    let brief = parse_brief(&req.body)?;

    let user_cap = limit_val(env("STUDIO_MUSIC_USER_DAILY_SECONDS"), 180, 3600)?;
    let global_cap = limit_val(env("STUDIO_MUSIC_GLOBAL_DAILY_SECONDS"), 1200, 86400)?;
    let redis_origin = env("UPSTASH_REDIS_REST_URL")
        .as_deref()
        .and_then(valid_upstash_origin)
        .ok_or_else(|| {
            music_err(
                503,
                "사용량 제한 서버에 연결할 수 없어 유료 생성을 시작하지 않았어요.",
            )
        })?;
    let redis_token = env("UPSTASH_REDIS_REST_TOKEN")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            music_err(
                503,
                "사용량 제한 서버에 연결할 수 없어 유료 생성을 시작하지 않았어요.",
            )
        })?;
    let eleven_key = env("ELEVENLABS_API_KEY")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| music_err(503, "음악 공급자 API 권한·요금제 설정을 확인해야 해요."))?;

    let now_ms = unix_timestamp_ms();
    let day: String = format_iso8601_utc(now_ms).chars().take(10).collect();
    let user_key = sha256_hex(user.as_bytes());
    let brief_hash = sha256_hex(serde_json::to_string(&brief).unwrap_or_default().as_bytes());
    let key_lower = key.to_ascii_lowercase();
    let command = json!([
        "EVAL",
        MUSIC_ADMISSION_LUA,
        3,
        format!("{{studio-music}}:request:{user_key}:{key_lower}"),
        format!("{{studio-music}}:user:{day}:{user_key}"),
        format!("{{studio-music}}:total:{day}"),
        brief_hash,
        brief.seconds,
        user_cap,
        global_cap,
    ]);
    let redis_res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: redis_origin,
            headers: vec![
                ("Authorization".into(), format!("Bearer {redis_token}")),
                ("Content-Type".into(), "application/json".into()),
            ],
            body: Some(serde_json::to_vec(&command).unwrap_or_default().into()),
            timeout_ms: 4_000,
            max_response_bytes: 64 * 1024,
        })
        .map_err(|_| {
            music_err(
                503,
                "사용량 제한 서버에 연결할 수 없어 유료 생성을 시작하지 않았어요.",
            )
        })?;
    if redis_res.status < 200 || redis_res.status >= 300 {
        return Err(music_err(
            503,
            "사용량 제한 서버에 연결할 수 없어 유료 생성을 시작하지 않았어요.",
        ));
    }
    let redis_json: Value = serde_json::from_slice(&redis_res.body)
        .map_err(|_| music_err(503, "사용량 확인에 실패해 유료 생성을 시작하지 않았어요."))?;
    if redis_json.get("error").is_some_and(|e| !e.is_null()) {
        return Err(music_err(
            503,
            "사용량 확인에 실패해 유료 생성을 시작하지 않았어요.",
        ));
    }
    match redis_json.get("result").and_then(Value::as_str) {
        Some("accepted") => {}
        Some("duplicate" | "conflict") => {
            return Err(music_err(409, "이미 접수된 생성 요청이에요. 자동으로 다시 과금하지 않아요. 새 생성은 별도 요청이에요."));
        }
        Some("user-limit" | "global-limit") => {
            return Err(music_err(
                429,
                "오늘의 음악 생성 한도에 도달했어요. 한도는 한국 시각 오전 9시에 초기화돼요.",
            ));
        }
        _ => {
            return Err(music_err(
                503,
                "사용량 확인에 실패해 유료 생성을 시작하지 않았어요.",
            ))
        }
    }

    let provider_body = if brief.vocals {
        json!({
            "composition_plan": build_composition_plan(&brief),
            "model_id": "music_v2_5",
            "store_for_inpainting": true,
            "sign_with_c2pa": true,
        })
    } else {
        json!({
            "prompt": build_prompt(&brief),
            "music_length_ms": brief.seconds * 1_000,
            "model_id": "music_v2_5",
            "force_instrumental": true,
            "store_for_inpainting": true,
            "sign_with_c2pa": true,
        })
    };
    let eleven_res = outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: format!(
                "https://api.elevenlabs.io/v1/music?output_format={MUSIC_OUTPUT_FORMAT_REQUEST}"
            ),
            headers: vec![
                ("xi-api-key".into(), eleven_key),
                ("Content-Type".into(), "application/json".into()),
                ("Accept".into(), "audio/mpeg".into()),
            ],
            body: Some(
                serde_json::to_vec(&provider_body)
                    .unwrap_or_default()
                    .into(),
            ),
            timeout_ms: 48_000,
            max_response_bytes: MUSIC_MAX_BYTES,
        })
        .map_err(|err| match err {
            OutboundError::Timeout => music_err(
                504,
                "생성 응답 시간이 초과됐어요. 이미 처리 중일 수 있어 자동 재시도하지 않아요.",
            ),
            OutboundError::TooLarge => music_err(502, "생성 음원이 안전한 전송 크기를 초과했어요."),
            _ => music_err(
                502,
                "음악 응답을 받지 못했어요. 이미 처리 중일 수 있어 자동 재시도하지 않아요.",
            ),
        })?;
    if eleven_res.status < 200 || eleven_res.status >= 300 {
        return Err(match eleven_res.status {
            400 | 422 => music_err(400, "장면 또는 가사를 공급자가 처리하지 못했어요. 권리 침해 가능 표현이나 요청 내용을 확인해 주세요."),
            429 => music_err(429, "음악 공급자의 사용량 또는 동시 생성 한도에 도달했어요. 자동 재시도하지 않아요."),
            401 | 403 => music_err(503, "음악 공급자 API 권한·요금제 설정을 확인해야 해요."),
            _ => music_err(502, "음악 공급자 연결에 실패했어요. 자동 재시도하지 않아요."),
        });
    }
    let ct_base = eleven_res
        .header("content-type")
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !matches!(
        ct_base.as_str(),
        "audio/mpeg" | "audio/mp3" | "application/octet-stream"
    ) {
        return Err(music_err(
            502,
            "음악 공급자가 올바른 MP3 음원을 반환하지 않았어요.",
        ));
    }
    if !is_mp3(&eleven_res.body) {
        return Err(music_err(502, "생성된 음원을 확인할 수 없어요."));
    }
    let song_id = eleven_res
        .header("song-id")
        .map(str::trim)
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 160
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        })
        .map(str::to_string);

    let mut metadata = json!({
        "id": key_lower,
        "createdAt": format_iso8601_utc(unix_timestamp_ms()),
        "provider": "elevenlabs",
        "model": "music_v2_5",
        "format": MUSIC_OUTPUT_FORMAT,
        "c2paRequested": true,
        "storeForInpainting": true,
        "brief": brief,
        "termsUrl": MUSIC_TERMS_URL,
    });
    if let (Some(sid), Some(map)) = (song_id, metadata.as_object_mut()) {
        map.insert("songId".into(), json!(sid));
    }
    Ok(HttpResponse::json(
        200,
        &json!({
            "audioBase64": base64_encode(&eleven_res.body),
            "metadata": metadata,
        }),
    ))
}

fn is_mp3(bytes: &[u8]) -> bool {
    bytes.len() > 10
        && ((bytes[0] == 0x49 && bytes[1] == 0x44 && bytes[2] == 0x33)
            || (bytes[0] == 0xff && (bytes[1] & 0xe0) == 0xe0))
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 {
            u32::from(chunk[1])
        } else {
            0
        };
        let b2 = if chunk.len() > 2 {
            u32::from(chunk[2])
        } else {
            0
        };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::outbound_http::OutboundResponse;

    struct MockMusicOutbound;
    impl OutboundHttpClient for MockMusicOutbound {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            if req.url.contains("upstash.io") {
                return Ok(OutboundResponse {
                    status: 200,
                    headers: vec![("content-type".into(), "application/json".into())],
                    body: br#"{"result":"accepted"}"#.to_vec().into(),
                });
            }
            assert!(req.url.starts_with("https://api.elevenlabs.io/v1/music"));
            Ok(OutboundResponse {
                status: 200,
                headers: vec![
                    ("content-type".into(), "audio/mpeg".into()),
                    ("song-id".into(), "song_abc123".into()),
                ],
                body: b"ID3\x04\x00\x00\x00\x00\x00\x00testmp3payload"
                    .to_vec()
                    .into(),
            })
        }
    }

    #[test]
    fn status_and_generate_enforce_auth_admission_and_return_audio_json() {
        let env = |k: &str| match k {
            "STUDIO_MUSIC_ENABLED" => Some("true".into()),
            "STUDIO_MUSIC_LICENSE_ACKNOWLEDGED" => Some("true".into()),
            "ELEVENLABS_API_KEY" => Some("el-secret".into()),
            "UPSTASH_REDIS_REST_URL" => Some("https://demo-1.upstash.io".into()),
            "UPSTASH_REDIS_REST_TOKEN" => Some("redis-secret".into()),
            _ => None,
        };
        assert_eq!(music_status(&env)["enabled"], json!(true));
        let client = MockMusicOutbound;
        let ctx = RequestContext {
            request_id: "req1".into(),
            auth_user: Some(VerifiedSession {
                user_id: "user_1".into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        };
        let body = serde_json::to_vec(&json!({
            "title": "첫 만남", "scene": "빗속 우산 아래 두 사람", "mood": "romance", "purpose": "bgm",
            "seconds": 30, "bpm": 78, "instruments": ["piano", "strings"], "vocals": false,
            "lyrics": "", "loop": false, "workId": "work_1", "rightsConfirmed": true
        })).unwrap();
        let req = HttpRequest {
            method: HttpMethod::Post,
            raw_target: "/api/studio-music/generate".into(),
            path: "/api/studio-music/generate".into(),
            normalized_lower_path: "/api/studio-music/generate".into(),
            raw_query: String::new(),
            query: Default::default(),
            headers: vec![(
                "idempotency-key".into(),
                "11111111-2222-4333-8444-555555555555".into(),
            )],
            body: body.into(),
        };
        let res = handle_with_env(&req, &ctx, &client, &env).unwrap().unwrap();
        assert_eq!(res.status, 200);
        let crate::http_types::ResponseBody::Bytes(raw) = res.body else {
            panic!("bytes");
        };
        let v: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(v["metadata"]["provider"], json!("elevenlabs"));
        assert_eq!(v["metadata"]["songId"], json!("song_abc123"));
        assert!(!String::from_utf8_lossy(&raw).contains("el-secret"));

        let status_req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/studio-music/status".into(),
            path: "/api/studio-music/status".into(),
            normalized_lower_path: "/api/studio-music/status".into(),
            raw_query: String::new(),
            query: Default::default(),
            headers: vec![],
            body: Vec::new().into(),
        };
        let anon = RequestContext { request_id: "r0".into(), auth_user: None, auth_source: None };
        fn cc(r: &HttpResponse) -> Option<&str> { r.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_ref()) }
        let anon_res = handle_with_env(&status_req, &anon, &client, &env).unwrap().unwrap();
        assert_eq!(cc(&anon_res), Some("public, max-age=15, s-maxage=30, stale-while-revalidate=120"));
        let authed_res = handle_with_env(&status_req, &ctx, &client, &env).unwrap().unwrap();
        assert_eq!(cc(&authed_res), Some("private, no-store, max-age=0"));
    }
}

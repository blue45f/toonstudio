#![forbid(unsafe_code)]
//! PixVerse 공개 OpenAPI 20종 모션 요청 계약·검증 및 업로드 매직바이트 디코더.

use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

pub(super) const MOTION_UPLOAD_LIMIT: usize = 8 * 1024 * 1024;
pub(super) const MOTION_ARTIFACT_LIMIT: usize = 64 * 1024 * 1024;
const MAX_PAYLOAD_BYTES: usize = 65_536;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum MotionResultKind {
    Video,
    Image,
    Mask,
    Verification,
}

impl MotionResultKind {
    pub(super) const fn as_str(self) -> &'static str {
        match self {
            Self::Video => "video",
            Self::Image => "image",
            Self::Mask => "mask",
            Self::Verification => "verification",
        }
    }
}

pub(super) struct MotionContractEntry {
    pub operation: &'static str,
    pub path: &'static str,
    pub result_kind: MotionResultKind,
}

pub(super) const MOTION_OPERATION_CONTRACTS: &[MotionContractEntry] = &[
    MotionContractEntry { operation: "text-to-video", path: "/openapi/v2/video/text/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "image-to-video", path: "/openapi/v2/video/img/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "video-template", path: "/openapi/v2/video/img/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "transition", path: "/openapi/v2/video/transition/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "reference-to-video", path: "/openapi/v2/video/fusion/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "multi-transition", path: "/openapi/v2/video/multi_transition/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "extend", path: "/openapi/v2/video/extend/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "expand", path: "/openapi/v2/video/expand/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "image-template", path: "/openapi/v2/image/template/generate", result_kind: MotionResultKind::Image },
    MotionContractEntry { operation: "upscale", path: "/openapi/v2/video/upscale/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "restyle", path: "/openapi/v2/video/restyle/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "lip-sync", path: "/openapi/v2/video/lip_sync/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "avatar", path: "/openapi/v2/video/avatar/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "sound-effect", path: "/openapi/v2/video/sound_effect/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "swap", path: "/openapi/v2/video/swap/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "motion-control", path: "/openapi/v2/video/mimic/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "select-mask", path: "/openapi/v2/video/mask/selection", result_kind: MotionResultKind::Mask },
    MotionContractEntry { operation: "verify-audio", path: "/openapi/v2/audio/verification", result_kind: MotionResultKind::Verification },
    MotionContractEntry { operation: "vibe-mv", path: "/openapi/v2/video/music_mv_agent/generate", result_kind: MotionResultKind::Video },
    MotionContractEntry { operation: "real-estate-agent", path: "/openapi/v2/video/agent/generate", result_kind: MotionResultKind::Video },
];

const CORE_MODELS: &[&str] = &["v6-max", "c1", "v6", "v5.6", "v5"];
const REFERENCE_MODELS: &[&str] = &["c1", "v6", "v5.6", "v5"];
const QUALITIES: &[&str] = &["360p", "540p", "720p", "1080p"];
const BASIC_RATIOS: &[&str] = &["16:9", "9:16", "4:3", "3:4", "1:1"];
const MODERN_RATIOS: &[&str] = &["16:9", "9:16", "4:3", "3:4", "1:1", "2:3", "3:2", "21:9"];
const SOURCE_FIELDS: &[&str] = &["source_video_id", "video_media_id"];
const GENERATION_FIELDS: &[&str] = &["model", "prompt", "duration", "quality", "seed", "webhook_id"];
const AUDIO_FIELDS: &[&str] = &["audio_media_id", "lip_sync_tts_speaker_id", "lip_sync_tts_content"];
const MUSIC_GENRES: &[&str] = &[
    "Pop", "Rock", "Hip Hop", "R&B", "Jazz", "Reggae", "Country", "Folk", "Electronic",
    "Classical", "Soul", "Funk", "Metal", "Ambient", "Others",
];
const MUSIC_VIDEO_STYLES: &[&str] = &[
    "Custom", "Cinematic", "Lo-fi", "Dreamscape", "Woolen Felt", "Candy", "Golden Age", "Voxel",
    "Retro Game", "Claymation", "Woodland Tale", "Impressionism", "Decadence", "Futuristic",
    "Chromatic Clash", "Holiday",
];

pub(super) struct ValidatedMotionRequest {
    pub operation: &'static str,
    pub path: &'static str,
    pub result_kind: MotionResultKind,
    pub payload: Map<String, Value>,
}

pub(super) fn capabilities_json() -> Value {
    let mut ops = Map::new();
    for entry in MOTION_OPERATION_CONTRACTS {
        ops.insert(
            entry.operation.to_string(),
            json!({ "path": entry.path, "resultKind": entry.result_kind.as_str() }),
        );
    }
    json!({
        "userFunded": true,
        "operatorFunded": false,
        "requiresUserKey": true,
        "operations": Value::Object(ops),
        "unavailable": {
            "modify": "공개 문서에 Modify의 완전한 요청 스키마가 없어 계약 확인이 필요해요.",
            "clone-voice": "공개 요청 스키마에 음성 입력 대신 응답 필드가 있어 계약 확인이 필요해요.",
        },
        "uploadLimitBytes": MOTION_UPLOAD_LIMIT,
        "artifactLimitBytes": MOTION_ARTIFACT_LIMIT,
        "cancellationSupported": false,
    })
}

pub(super) fn validate_motion_resource_id(value: &Value) -> Result<String, &'static str> {
    let candidate = match value {
        Value::String(s) => s.clone(),
        Value::Number(n) => {
            let u = n.as_u64().ok_or("invalid-id")?;
            if u == 0 || u > MAX_SAFE_INTEGER {
                return Err("invalid-id");
            }
            u.to_string()
        }
        _ => return Err("invalid-id"),
    };
    validate_motion_resource_id_str(&candidate)
}

pub(super) fn validate_motion_resource_id_str(candidate: &str) -> Result<String, &'static str> {
    let b = candidate.as_bytes();
    if b.is_empty() || b.len() > 20 || !(b'1'..=b'9').contains(&b[0]) || !b.iter().all(u8::is_ascii_digit) {
        return Err("invalid-id");
    }
    let _parsed: u64 = candidate.parse().map_err(|_| "invalid-id")?;
    Ok(candidate.to_string())
}

fn numeric_id(value: Option<&Value>) -> Result<u64, &'static str> {
    let id = validate_motion_resource_id(value.ok_or("missing-id")?)?;
    let parsed: u64 = id.parse().map_err(|_| "invalid-id")?;
    if parsed == 0 || parsed > MAX_SAFE_INTEGER {
        return Err("invalid-id");
    }
    Ok(parsed)
}

fn check_fields<'a>(
    value: &'a Value,
    allowed: &[&str],
    required: &[&str],
) -> Result<&'a Map<String, Value>, &'static str> {
    let obj = value.as_object().ok_or("expected-object")?;
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err("unsupported-field");
    }
    for &req in required {
        if !obj.contains_key(req) {
            return Err("missing-required");
        }
    }
    Ok(obj)
}

fn check_text(value: Option<&Value>, max_chars: usize, allow_empty: bool) -> Result<String, &'static str> {
    let s = value.and_then(Value::as_str).ok_or("expected-string")?;
    if s.chars().count() > max_chars || (!allow_empty && s.trim().is_empty()) || s.contains('\0') {
        return Err("invalid-text");
    }
    Ok(s.to_string())
}

fn check_int(value: Option<&Value>, min: u64, max: u64) -> Result<u64, &'static str> {
    let n = value.and_then(Value::as_u64).ok_or("expected-int")?;
    if n < min || n > max {
        return Err("int-out-of-range");
    }
    Ok(n)
}

fn check_opaque_id(value: Option<&Value>) -> Result<String, &'static str> {
    let s = check_text(value, 128, false)?;
    if !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("invalid-opaque-id");
    }
    Ok(s)
}

fn check_enum<'a>(value: Option<&Value>, choices: &[&'a str]) -> Result<&'a str, &'static str> {
    let s = value.and_then(Value::as_str).ok_or("expected-enum")?;
    choices.iter().copied().find(|&c| c == s).ok_or("unsupported-enum")
}

fn opt_bool(p: &Map<String, Value>, out: &mut Map<String, Value>, key: &str) -> Result<(), &'static str> {
    if let Some(v) = p.get(key) {
        let b = v.as_bool().ok_or("expected-bool")?;
        out.insert(key.to_string(), Value::Bool(b));
    }
    Ok(())
}

fn opt_seed_webhook(p: &Map<String, Value>, out: &mut Map<String, Value>) -> Result<(), &'static str> {
    if let Some(v) = p.get("seed") {
        out.insert("seed".into(), json!(check_int(Some(v), 0, 2_147_483_647)?));
    }
    if let Some(v) = p.get("webhook_id") {
        out.insert("webhook_id".into(), Value::String(check_opaque_id(Some(v))?));
    }
    Ok(())
}

fn check_source(p: &Map<String, Value>) -> Result<Map<String, Value>, &'static str> {
    let present: Vec<&str> = SOURCE_FIELDS.iter().copied().filter(|k| p.contains_key(*k)).collect();
    if present.len() != 1 {
        return Err("source-count");
    }
    let key = present[0];
    let mut out = Map::new();
    out.insert(key.to_string(), json!(numeric_id(p.get(key))?));
    Ok(out)
}

fn check_generation(
    p: &Map<String, Value>,
    models: &[&str],
    prompt_max: usize,
    allow_zero_duration: bool,
    template: bool,
) -> Result<Map<String, Value>, &'static str> {
    let model = check_enum(p.get("model"), models)?;
    let duration = check_int(p.get("duration"), if allow_zero_duration { 0 } else { 1 }, 15)?;
    let quality = check_enum(p.get("quality"), QUALITIES)?;
    if !template && model == "v5.6" && !matches!(duration, 5 | 8 | 10) {
        return Err("invalid-duration");
    }
    if !template && model == "v5" && !matches!(duration, 5 | 8) {
        return Err("invalid-duration");
    }
    if !template && model == "v5.6" && duration == 10 && quality == "1080p" {
        return Err("invalid-quality-combo");
    }
    let mut out = Map::new();
    out.insert("model".into(), Value::String(model.to_string()));
    out.insert("prompt".into(), Value::String(check_text(p.get("prompt"), prompt_max, template)?));
    out.insert("duration".into(), json!(duration));
    out.insert("quality".into(), Value::String(quality.to_string()));
    opt_seed_webhook(p, &mut out)?;
    Ok(out)
}

fn check_ratio(p: &Map<String, Value>, model: &str, allow_auto: bool) -> Result<String, &'static str> {
    let val = p.get("aspect_ratio").and_then(Value::as_str).ok_or("expected-ratio")?;
    let base = if matches!(model, "v6-max" | "v6" | "c1") { MODERN_RATIOS } else { BASIC_RATIOS };
    if base.contains(&val) || (allow_auto && model == "v6" && val == "auto") {
        Ok(val.to_string())
    } else {
        Err("unsupported-ratio")
    }
}

fn check_gen_audio(p: &Map<String, Value>, out: &mut Map<String, Value>) -> Result<(), &'static str> {
    opt_bool(p, out, "generate_audio_switch")?;
    if out.get("generate_audio_switch").and_then(Value::as_bool) == Some(true)
        && out.get("model").and_then(Value::as_str) == Some("v5")
    {
        return Err("audio-unsupported-v5");
    }
    Ok(())
}

fn check_array(value: Option<&Value>, min: usize, max: usize) -> Result<&[Value], &'static str> {
    let arr = value.and_then(Value::as_array).ok_or("expected-array")?;
    if arr.len() < min || arr.len() > max {
        return Err("array-len");
    }
    Ok(arr.as_slice())
}

fn check_speech(p: &Map<String, Value>, avatar: bool) -> Result<Map<String, Value>, &'static str> {
    let mut out = Map::new();
    if p.contains_key("audio_media_id") {
        if p.contains_key("lip_sync_tts_speaker_id") || p.contains_key("lip_sync_tts_content") {
            return Err("audio-and-tts-conflict");
        }
        out.insert("audio_media_id".into(), json!(numeric_id(p.get("audio_media_id"))?));
        return Ok(out);
    }
    let content = check_text(p.get("lip_sync_tts_content"), if avatar { 200 } else { 5_000 }, false)?;
    if avatar && content.trim().chars().count() < 30 {
        return Err("avatar-speech-short");
    }
    out.insert("lip_sync_tts_speaker_id".into(), Value::String(check_opaque_id(p.get("lip_sync_tts_speaker_id"))?));
    out.insert("lip_sync_tts_content".into(), Value::String(content));
    Ok(out)
}

fn check_ref_name(p: &Map<String, Value>, seen: &mut BTreeSet<String>, out: &mut Map<String, Value>) -> Result<(), &'static str> {
    let Some(val) = p.get("ref_name") else { return Ok(()); };
    let name = check_text(Some(val), 64, false)?;
    if name.chars().any(|c| c.is_whitespace() || c == '@') || !seen.insert(name.clone()) {
        return Err("invalid-ref-name");
    }
    out.insert("ref_name".into(), Value::String(name));
    Ok(())
}

fn check_lyric_timestamps(value: &Value) -> Result<Value, &'static str> {
    let obj = check_fields(value, &["words"], &["words"])?;
    let raw_words = check_array(obj.get("words"), 1, 5_000)?;
    let mut prev_end = 0.0_f64;
    let mut total_chars = 0usize;
    let mut out_words = Vec::with_capacity(raw_words.len());
    for entry in raw_words {
        let item = check_fields(entry, &["word", "start", "end"], &["word", "start", "end"])?;
        let start = item.get("start").and_then(Value::as_f64).ok_or("bad-start")?;
        let end = item.get("end").and_then(Value::as_f64).ok_or("bad-end")?;
        if !start.is_finite() || !end.is_finite() || start < prev_end || start >= end || end > 360.0 {
            return Err("bad-interval");
        }
        prev_end = end;
        let content = check_text(item.get("word"), 4_999, false)?;
        total_chars += content.chars().count();
        if total_chars >= 5_000 {
            return Err("lyrics-too-long");
        }
        out_words.push(json!({ "word": content, "start": item["start"], "end": item["end"] }));
    }
    Ok(json!({ "words": out_words }))
}

fn validate_vibe_mv(value: &Value) -> Result<Map<String, Value>, &'static str> {
    const ALLOWED: &[&str] = &[
        "mv_agent_type", "audio_media_id", "image_references", "style_img_references",
        "music_style", "mv_style", "aspect_ratio", "quality", "lyric_text",
        "caption_switch", "lip_sync_switch", "lyric_timestamp",
    ];
    let p = check_fields(value, ALLOWED, &["audio_media_id"])?;
    if p.contains_key("mv_agent_type") {
        check_enum(p.get("mv_agent_type"), &["vibe_mv_v3_custom"])?;
    }
    let mut out = Map::new();
    out.insert("mv_agent_type".into(), Value::String("vibe_mv_v3_custom".into()));
    out.insert("audio_media_id".into(), json!(numeric_id(p.get("audio_media_id"))?));
    for (field, choices) in [("music_style", MUSIC_GENRES), ("mv_style", MUSIC_VIDEO_STYLES)] {
        if let Some(raw) = p.get(field) {
            let trimmed = check_text(Some(raw), 64, true)?;
            let lower = trimmed.trim().to_ascii_lowercase();
            if lower.is_empty() {
                continue;
            }
            let matched = choices
                .iter()
                .copied()
                .find(|c| c.to_ascii_lowercase() == lower)
                .ok_or("unsupported-mv-option")?;
            out.insert(field.into(), Value::String(matched.to_string()));
        }
    }
    let is_custom = out.get("mv_style").and_then(Value::as_str) == Some("Custom");
    if is_custom && !p.contains_key("image_references") && !p.contains_key("style_img_references") {
        return Err("custom-needs-ref");
    }
    if !is_custom && p.contains_key("style_img_references") {
        return Err("style-ref-needs-custom");
    }
    for field in ["image_references", "style_img_references"] {
        if let Some(raw) = p.get(field) {
            let arr = check_array(Some(raw), 1, 1)?;
            let item = check_fields(&arr[0], &["img_id", "ref_name"], &["img_id"])?;
            let mut ref_obj = Map::new();
            ref_obj.insert("img_id".into(), json!(numeric_id(item.get("img_id"))?));
            if let Some(rn) = item.get("ref_name") {
                ref_obj.insert("ref_name".into(), Value::String(check_text(Some(rn), 64, false)?));
            }
            out.insert(field.into(), Value::Array(vec![Value::Object(ref_obj)]));
        }
    }
    if p.contains_key("aspect_ratio") {
        out.insert("aspect_ratio".into(), Value::String(check_enum(p.get("aspect_ratio"), BASIC_RATIOS)?.into()));
    }
    if p.contains_key("quality") {
        out.insert("quality".into(), Value::String(check_enum(p.get("quality"), &["720p", "1080p"])?.into()));
    }
    if p.contains_key("lyric_text") {
        out.insert("lyric_text".into(), Value::String(check_text(p.get("lyric_text"), 5_000, false)?));
    }
    if let Some(ts) = p.get("lyric_timestamp") {
        out.insert("lyric_timestamp".into(), check_lyric_timestamps(ts)?);
    }
    opt_bool(p, &mut out, "caption_switch")?;
    opt_bool(p, &mut out, "lip_sync_switch")?;
    Ok(out)
}

fn contains_listing_url(prompt: &str) -> bool {
    let lower = prompt.to_ascii_lowercase();
    if lower.contains("http://") || lower.contains("https://") {
        return true;
    }
    let bytes = lower.as_bytes();
    for (i, w) in bytes.windows(4).enumerate() {
        if w == b"www." && (i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_')) {
            return true;
        }
    }
    false
}

fn validate_property_tour(value: &Value) -> Result<Map<String, Value>, &'static str> {
    const KEYS: &[&str] = &["prompt", "img_references", "lip_sync_tts_speaker_id"];
    let p = check_fields(value, KEYS, KEYS)?;
    let prompt = check_text(p.get("prompt"), 2_048, false)?;
    if contains_listing_url(&prompt) {
        return Err("listing-url-forbidden");
    }
    let refs_raw = check_array(p.get("img_references"), 5, 5)?;
    let mut refs = Vec::with_capacity(5);
    for entry in refs_raw {
        let img = check_fields(entry, &["img_id"], &["img_id"])?;
        refs.push(json!({ "img_id": numeric_id(img.get("img_id"))? }));
    }
    let speaker = check_opaque_id(p.get("lip_sync_tts_speaker_id"))?;
    let obj = json!({
        "agent_id": 419_629_433_597_950_u64,
        "model": "pro",
        "mode": "property_tour",
        "prompt": prompt,
        "img_references": refs,
        "language_code": "en-US",
        "avatar_presence_level": "high",
        "avatar": "Auto",
        "lip_sync_switch": true,
        "lip_sync_tts_speaker_id": speaker,
        "aspect_ratio": "9:16",
        "quality": "720p",
        "bgm_switch": true,
        "caption_switch": true,
    });
    Ok(obj.as_object().cloned().unwrap_or_default())
}

pub(super) fn validate_motion_request(operation: &str, value: &Value) -> Result<ValidatedMotionRequest, &'static str> {
    let contract = MOTION_OPERATION_CONTRACTS
        .iter()
        .find(|c| c.operation == operation)
        .ok_or("unsupported-operation")?;
    let encoded = serde_json::to_vec(value).map_err(|_| "unserializable")?;
    if encoded.len() > MAX_PAYLOAD_BYTES {
        return Err("payload-too-large");
    }
    let out = match contract.operation {
        "text-to-video" | "image-to-video" | "video-template" => {
            let template = contract.operation == "video-template";
            let mut allowed = GENERATION_FIELDS.to_vec();
            if contract.operation == "text-to-video" {
                allowed.push("aspect_ratio");
            } else {
                allowed.push("img_id");
            }
            if template {
                allowed.extend(["template_id", "img_ids"]);
            }
            allowed.extend(["generate_audio_switch", "generate_multi_clip_switch"]);
            let p = check_fields(value, &allowed, &[])?;
            let mut out = check_generation(
                p,
                if template { REFERENCE_MODELS } else { CORE_MODELS },
                if contract.operation == "text-to-video" { 5_000 } else { 2_048 },
                false,
                template,
            )?;
            let model = out["model"].as_str().unwrap_or("").to_string();
            if contract.operation == "text-to-video" {
                out.insert("aspect_ratio".into(), Value::String(check_ratio(p, &model, false)?));
            } else if template {
                out.insert("template_id".into(), json!(numeric_id(p.get("template_id"))?));
                if p.contains_key("img_id") == p.contains_key("img_ids") {
                    return Err("template-image-xor");
                }
                if p.contains_key("img_id") {
                    out.insert("img_id".into(), json!(numeric_id(p.get("img_id"))?));
                } else {
                    let ids = check_array(p.get("img_ids"), 1, 16)?
                        .iter()
                        .map(|v| Ok(json!(numeric_id(Some(v))?)))
                        .collect::<Result<Vec<_>, &'static str>>()?;
                    out.insert("img_ids".into(), Value::Array(ids));
                }
            } else {
                out.insert("img_id".into(), json!(numeric_id(p.get("img_id"))?));
            }
            check_gen_audio(p, &mut out)?;
            opt_bool(p, &mut out, "generate_multi_clip_switch")?;
            if out.get("generate_multi_clip_switch").and_then(Value::as_bool) == Some(true) {
                let ok_model = if contract.operation == "text-to-video" {
                    matches!(model.as_str(), "v6" | "v6-max")
                } else {
                    model == "v6"
                };
                if template || !ok_model {
                    return Err("multi-clip-unsupported");
                }
            }
            out
        }
        "transition" => {
            let mut allowed = GENERATION_FIELDS.to_vec();
            allowed.extend(["first_frame_img", "last_frame_img", "generate_audio_switch"]);
            let p = check_fields(value, &allowed, &[])?;
            let mut out = check_generation(p, REFERENCE_MODELS, 5_000, false, false)?;
            out.insert("first_frame_img".into(), json!(numeric_id(p.get("first_frame_img"))?));
            out.insert("last_frame_img".into(), json!(numeric_id(p.get("last_frame_img"))?));
            check_gen_audio(p, &mut out)?;
            out
        }
        "reference-to-video" => {
            let mut allowed = GENERATION_FIELDS.to_vec();
            allowed.extend(["aspect_ratio", "image_references", "video_references", "reference_mode", "generate_audio_switch"]);
            let p = check_fields(value, &allowed, &[])?;
            let videos = if p.contains_key("video_references") { check_array(p.get("video_references"), 1, 2)? } else { &[] };
            let images = if p.contains_key("image_references") { check_array(p.get("image_references"), 1, 10)? } else { &[] };
            if videos.is_empty() && images.is_empty() {
                return Err("missing-references");
            }
            let mut out = check_generation(p, REFERENCE_MODELS, 5_000, !videos.is_empty(), false)?;
            let model = out["model"].as_str().unwrap_or("").to_string();
            let duration = out["duration"].as_u64().unwrap_or(1);
            if !videos.is_empty() && (model != "v6" || duration != 0 || p.get("reference_mode").and_then(Value::as_str) != Some("omni")) {
                return Err("video-ref-requires-v6-omni");
            }
            if p.contains_key("reference_mode") {
                if model != "v6" {
                    return Err("omni-requires-v6");
                }
                out.insert("reference_mode".into(), Value::String(check_enum(p.get("reference_mode"), &["omni"])?.into()));
            }
            let mut seen = BTreeSet::new();
            if !images.is_empty() {
                let mut img_out = Vec::with_capacity(images.len());
                for item in images {
                    let obj = check_fields(item, &["img_id", "type", "ref_name"], &["img_id"])?;
                    let mut entry = Map::new();
                    entry.insert("img_id".into(), json!(numeric_id(obj.get("img_id"))?));
                    check_ref_name(obj, &mut seen, &mut entry)?;
                    if obj.contains_key("type") {
                        entry.insert("type".into(), Value::String(check_enum(obj.get("type"), &["subject", "background"])?.into()));
                    }
                    img_out.push(Value::Object(entry));
                }
                out.insert("image_references".into(), Value::Array(img_out));
            }
            if !videos.is_empty() {
                let mut vid_out = Vec::with_capacity(videos.len());
                for item in videos {
                    let obj = check_fields(item, &["source_video_id", "video_media_id", "ref_name"], &[])?;
                    let mut entry = check_source(obj)?;
                    check_ref_name(obj, &mut seen, &mut entry)?;
                    vid_out.push(Value::Object(entry));
                }
                out.insert("video_references".into(), Value::Array(vid_out));
            }
            out.insert("aspect_ratio".into(), Value::String(check_ratio(p, &model, true)?));
            check_gen_audio(p, &mut out)?;
            out
        }
        "multi-transition" => {
            let p = check_fields(value, &["model", "quality", "multi_transition", "motion_mode"], &[])?;
            let frames = check_array(p.get("multi_transition"), 2, 16)?;
            let mut total = 0u64;
            let mut transitions = Vec::with_capacity(frames.len());
            for (idx, frame) in frames.iter().enumerate() {
                let item = check_fields(frame, &["img_id", "duration", "prompt"], &["img_id"])?;
                let last = idx + 1 == frames.len();
                let dur = if last && !item.contains_key("duration") {
                    0
                } else {
                    check_int(item.get("duration"), if last { 0 } else { 1 }, if last { 0 } else { 15 })?
                };
                total = total.saturating_add(dur);
                let mut entry = Map::new();
                entry.insert("img_id".into(), json!(numeric_id(item.get("img_id"))?));
                entry.insert("duration".into(), json!(dur));
                if item.contains_key("prompt") {
                    entry.insert("prompt".into(), Value::String(check_text(item.get("prompt"), 2_048, last)?));
                }
                transitions.push(Value::Object(entry));
            }
            if total > 120 {
                return Err("multi-transition-too-long");
            }
            let mut out = Map::new();
            out.insert("model".into(), Value::String(check_enum(p.get("model"), &["v5"])?.into()));
            out.insert("quality".into(), Value::String(check_enum(p.get("quality"), QUALITIES)?.into()));
            out.insert("multi_transition".into(), Value::Array(transitions));
            if p.contains_key("motion_mode") {
                out.insert("motion_mode".into(), Value::String(check_enum(p.get("motion_mode"), &["normal", "fast"])?.into()));
            }
            out
        }
        "extend" => {
            let mut allowed = SOURCE_FIELDS.to_vec();
            allowed.extend(GENERATION_FIELDS);
            let p = check_fields(value, &allowed, &[])?;
            let mut out = check_source(p)?;
            out.extend(check_generation(p, &["v6"], 5_000, false, false)?);
            out
        }
        "expand" => {
            let p = check_fields(value, &["source_video_id", "video_media_id", "aspect_ratio", "quality"], &[])?;
            let mut out = check_source(p)?;
            let expand_ratios = &["16:9", "9:16", "4:3", "3:4", "1:1", "21:9"];
            out.insert("aspect_ratio".into(), Value::String(check_enum(p.get("aspect_ratio"), expand_ratios)?.into()));
            out.insert("quality".into(), Value::String(check_enum(p.get("quality"), &["720p", "1080p"])?.into()));
            out
        }
        "image-template" => {
            let p = check_fields(value, &["img_ids", "template_id"], &[])?;
            let mut out = Map::new();
            out.insert("template_id".into(), json!(numeric_id(p.get("template_id"))?));
            let ids = check_array(p.get("img_ids"), 1, 16)?
                .iter()
                .map(|v| Ok(Value::String(validate_motion_resource_id(v)?)))
                .collect::<Result<Vec<_>, &'static str>>()?;
            out.insert("img_ids".into(), Value::Array(ids));
            out
        }
        "upscale" => check_source(check_fields(value, SOURCE_FIELDS, &[])?)?,
        "restyle" => {
            let p = check_fields(value, &["source_video_id", "video_media_id", "restyle_id", "restyle_prompt", "seed", "webhook_id"], &[])?;
            if p.contains_key("restyle_id") == p.contains_key("restyle_prompt") {
                return Err("restyle-xor");
            }
            let mut out = check_source(p)?;
            if p.contains_key("restyle_id") {
                out.insert("restyle_id".into(), json!(numeric_id(p.get("restyle_id"))?));
            } else {
                out.insert("restyle_prompt".into(), Value::String(check_text(p.get("restyle_prompt"), 5_000, false)?));
            }
            opt_seed_webhook(p, &mut out)?;
            out
        }
        "lip-sync" => {
            let mut allowed = SOURCE_FIELDS.to_vec();
            allowed.extend(AUDIO_FIELDS);
            allowed.push("webhook_id");
            let p = check_fields(value, &allowed, &[])?;
            let mut out = check_source(p)?;
            out.extend(check_speech(p, false)?);
            opt_seed_webhook(p, &mut out)?;
            out
        }
        "avatar" => {
            let mut allowed = vec!["img_id", "quality", "prompt", "webhook_id"];
            allowed.extend(AUDIO_FIELDS);
            let p = check_fields(value, &allowed, &[])?;
            let mut out = Map::new();
            out.insert("img_id".into(), json!(numeric_id(p.get("img_id"))?));
            out.insert("quality".into(), Value::String(check_enum(p.get("quality"), QUALITIES)?.into()));
            out.extend(check_speech(p, true)?);
            if p.contains_key("prompt") {
                out.insert("prompt".into(), Value::String(check_text(p.get("prompt"), 5_000, false)?));
            }
            opt_seed_webhook(p, &mut out)?;
            out
        }
        "sound-effect" => {
            let p = check_fields(value, &["source_video_id", "video_media_id", "sound_effect_content", "original_sound_switch"], &[])?;
            let mut out = check_source(p)?;
            if p.contains_key("sound_effect_content") {
                out.insert("sound_effect_content".into(), Value::String(check_text(p.get("sound_effect_content"), 2_048, true)?));
            }
            opt_bool(p, &mut out, "original_sound_switch")?;
            out
        }
        "select-mask" => {
            let p = check_fields(value, &["source_video_id", "video_media_id", "keyframe_id"], &[])?;
            let mut out = check_source(p)?;
            if p.contains_key("keyframe_id") {
                out.insert("keyframe_id".into(), json!(check_int(p.get("keyframe_id"), 0, MAX_SAFE_INTEGER)?));
            }
            out
        }
        "swap" | "motion-control" => {
            let allowed: &[&str] = if contract.operation == "swap" {
                &["source_video_id", "video_media_id", "img_id", "quality", "keyframe_id", "mask_id"]
            } else {
                &["source_video_id", "video_media_id", "img_id", "quality"]
            };
            let p = check_fields(value, allowed, &[])?;
            let mut out = check_source(p)?;
            out.insert("img_id".into(), json!(numeric_id(p.get("img_id"))?));
            out.insert("quality".into(), Value::String(check_enum(p.get("quality"), &["360p", "540p", "720p"])?.into()));
            if contract.operation == "swap" {
                out.insert("keyframe_id".into(), json!(check_int(p.get("keyframe_id"), 0, MAX_SAFE_INTEGER)?));
                out.insert("mask_id".into(), Value::String(check_opaque_id(p.get("mask_id"))?));
            }
            out
        }
        "verify-audio" => {
            let p = check_fields(value, &["audio_media_id"], &["audio_media_id"])?;
            let mut out = Map::new();
            out.insert("audio_media_id".into(), json!(numeric_id(p.get("audio_media_id"))?));
            out
        }
        "vibe-mv" => validate_vibe_mv(value)?,
        "real-estate-agent" => validate_property_tour(value)?,
        _ => return Err("unsupported-operation"),
    };
    Ok(ValidatedMotionRequest {
        operation: contract.operation,
        path: contract.path,
        result_kind: contract.result_kind,
        payload: out,
    })
}

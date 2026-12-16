//! `me` 모듈 입력 검증·정규화 (`creatorRoleProfile`, `regionSettings`, 컬렉션, 병합 등).

use serde_json::{json, Value};
use std::collections::HashSet;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms};
use crate::security_middleware::ApiError;
use crate::storage_domain_types::{
    CollectionMutationCommand, MeMergeCollectionInput, MeMergeInput, MeReviewInput,
    UserProfilePatch,
};

pub const MAX_PROFILE_IMAGE_BYTES: usize = 400 * 1024;
pub const MAX_COLLECTION_ID_LENGTH: usize = 120;
pub const MAX_COLLECTION_NAME_LENGTH: usize = 80;
pub const MAX_COLLECTION_EMOJI_LENGTH: usize = 16;
pub const MAX_ME_TITLE_ID_LENGTH: usize = 160;
pub const MAX_ME_REVIEW_TEXT_LENGTH: usize = 2000;
pub const MAX_ME_REVIEW_TAGS: usize = 5;
pub const MAX_ME_REVIEW_TAG_LENGTH: usize = 32;

const VALID_READ_STATES: [&str; 6] = ["want", "reading", "paused", "hiatus", "done", "dropped"];

pub fn empty_creator_role_profile() -> Value {
    json!({
        "version": 1,
        "primaryRole": null,
        "secondaryRoles": [],
        "specialties": [],
        "creatorStage": null,
        "experienceLevel": null,
        "collaborationStatus": null,
        "roleVisibility": true,
        "visibility": {
            "roles": false,
            "specialties": false,            "experienceLevel": false,
            "collaborationStatus": false
        },
        "activeRole": null,
        "usagePurposes": [],
        "roleAliases": [],
        "workCapacity": {
            "weeklyHours": null,
            "maxConcurrentTasks": null,
            "availabilityNote": ""
        },
        "defaultNotificationLevel": "standard",
        "onboarding": {
            "status": "not-started",
            "step": 1,
            "completedAt": null,
            "updatedAt": null
        },
        "projectRolePreferences": []
    })
}

pub fn is_valid_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return false;
            }
        } else if !b.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}
pub fn is_valid_uuid_v4(raw: &str) -> bool {
    if !is_valid_uuid(raw) {
        return false;
    }
    let bytes = raw.as_bytes();
    bytes[14] == b'4' && matches!(bytes[19] | 0x20, b'8' | b'9' | b'a' | b'b')
}

pub fn has_control_chars(s: &str) -> bool {
    s.chars().any(|ch| {
        let cp = ch as u32;
        cp <= 31 || (127..=159).contains(&cp)
    })
}

pub fn normalize_collection_name(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(MAX_COLLECTION_NAME_LENGTH)
        .collect()
}

pub fn normalize_collection_emoji(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("").trim();
    if trimmed.is_empty() {
        return "📚".to_string();
    }
    trimmed.chars().take(MAX_COLLECTION_EMOJI_LENGTH).collect()
}

pub fn parse_title_id(raw: Option<&Value>) -> Result<String, ApiError> {
    let Some(val) = raw else {
        return Err(ApiError::bad_request("titleId 필요"));
    };
    if val.is_null() {
        return Err(ApiError::bad_request("titleId 필요"));
    }
    let Some(s) = val.as_str() else {
        return Err(ApiError::bad_request("titleId는 문자열이어야 해요."));
    };
    let tid = s.trim();
    if tid.is_empty() {
        return Err(ApiError::bad_request("titleId 필요"));
    }
    if tid.chars().count() > MAX_ME_TITLE_ID_LENGTH {
        return Err(ApiError::bad_request(
            "titleId는 160자 이하로 입력해 주세요.",
        ));
    }
    Ok(tid.to_string())
}

pub fn parse_review_text(raw: Option<&Value>) -> Result<String, ApiError> {
    match raw {
        None | Some(Value::Null) => Ok(String::new()),
        Some(Value::String(s)) => {
            if s.chars().count() > MAX_ME_REVIEW_TEXT_LENGTH {
                return Err(ApiError::bad_request(
                    "리뷰 본문은 2000자 이하로 입력해 주세요.",
                ));
            }
            Ok(s.clone())
        }
        _ => Err(ApiError::bad_request("리뷰 본문은 문자열이어야 해요.")),
    }
}

pub fn parse_review_tags(raw: Option<&Value>) -> Result<Vec<String>, ApiError> {
    let Some(val) = raw else {
        return Ok(Vec::new());
    };
    if val.is_null() {
        return Ok(Vec::new());
    }
    let Some(arr) = val.as_array() else {
        return Err(ApiError::bad_request("태그는 배열이어야 해요."));
    };
    if arr.len() > MAX_ME_REVIEW_TAGS {
        return Err(ApiError::bad_request(
            "태그는 최대 5개까지 입력할 수 있어요.",
        ));
    }
    let mut tags = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(s) = item.as_str() else {
            return Err(ApiError::bad_request("태그 항목은 문자열이어야 해요."));
        };
        let trimmed = s.trim();
        if trimmed.chars().count() > MAX_ME_REVIEW_TAG_LENGTH {
            return Err(ApiError::bad_request(
                "태그 항목은 32자 이하로 입력해 주세요.",
            ));
        }
        if !trimmed.is_empty() {
            tags.push(trimmed.to_string());
        }
    }
    Ok(tags)
}

pub fn parse_spoiler(raw: Option<&Value>) -> bool {
    match raw {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1) || n.as_f64() == Some(1.0),
        Some(Value::String(s)) => {
            matches!(
                s.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "on" | "yes" | "y"
            )
        }
        _ => false,
    }
}

pub fn parse_rating_x10(raw: Option<&Value>) -> Result<i32, ApiError> {
    let val = raw.and_then(Value::as_f64).unwrap_or(f64::NAN);
    if !val.is_finite() || !(0.5..=5.0).contains(&val) {
        return Err(ApiError::bad_request("rating은 0.5~5 사이여야 해요."));
    }
    Ok((val * 10.0).round() as i32)
}

pub fn parse_profile_patch(body: &Value) -> Result<UserProfilePatch, ApiError> {
    let Some(obj) = body.as_object() else {
        return Err(ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."));
    };
    let mut patch = UserProfilePatch::default();
    if let Some(Value::String(raw_name)) = obj.get("name") {
        let name: String = raw_name.trim().chars().take(60).collect();
        if name.is_empty() {
            return Err(ApiError::bad_request("이름을 입력해 주세요."));
        }
        patch.name = Some(name);
    }
    if let Some(Value::String(raw_bio)) = obj.get("bio") {
        let bio: String = raw_bio.trim().chars().take(280).collect();
        patch.bio = Some(if bio.is_empty() { None } else { Some(bio) });
    }
    if let Some(img_val) = obj.get("image") {
        patch.image = Some(validate_profile_image(img_val)?);
    }
    if let Some(role_val) = obj.get("creatorRoleProfile") {
        patch.creator_role_profile = Some(parse_creator_role_profile_input(role_val)?);
    }
    if let Some(reg_val) = obj.get("regionSettings") {
        patch.region_settings = Some(parse_region_settings(reg_val, true)?);
    }
    if patch.name.is_none()
        && patch.bio.is_none()
        && patch.image.is_none()
        && patch.creator_role_profile.is_none()
        && patch.region_settings.is_none()
    {
        return Err(ApiError::bad_request("변경할 내용이 없어요."));
    }
    Ok(patch)
}

fn validate_profile_image(val: &Value) -> Result<Option<String>, ApiError> {
    if val.is_null() {
        return Ok(None);
    }
    let Some(s) = val.as_str() else {
        return Err(ApiError::bad_request("지원하지 않는 이미지 형식이에요."));
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > MAX_PROFILE_IMAGE_BYTES {
        return Err(ApiError::bad_request("이미지가 너무 커요. (최대 400KB)"));
    }
    if !is_valid_profile_image_data_url(trimmed) {
        return Err(ApiError::bad_request("지원하지 않는 이미지 형식이에요."));
    }
    Ok(Some(trimmed.to_string()))
}
fn is_valid_profile_image_data_url(raw: &str) -> bool {
    let lower_prefix_end = raw.find(";base64,").unwrap_or(0);
    if lower_prefix_end == 0 {
        return false;
    }
    let prefix = raw[..lower_prefix_end].to_ascii_lowercase();
    if !matches!(
        prefix.as_str(),
        "data:image/png" | "data:image/jpeg" | "data:image/webp"
    ) {
        return false;
    }
    let b64 = &raw[lower_prefix_end + ";base64,".len()..];
    is_valid_base64(b64)
}

pub fn is_valid_base64(b64: &str) -> bool {
    if b64.is_empty() {
        return false;
    }
    let bytes = b64.as_bytes();
    let mut eq_seen = 0_usize;
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'=' {
            eq_seen += 1;
            if eq_seen > 2
                || idx + (2 - eq_seen) < bytes.len() && bytes[idx..].iter().any(|&c| c != b'=')
            {
                return false;
            }
        } else if eq_seen > 0 || !(b.is_ascii_alphanumeric() || b == b'+' || b == b'/') {
            return false;
        }
    }
    true
}

pub fn parse_region_settings(raw: &Value, stamp_now: bool) -> Result<Value, ApiError> {
    let Some(obj) = raw.as_object() else {
        return Err(ApiError::bad_request("Invalid regional preference."));
    };
    if obj.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(ApiError::bad_request("Invalid regional preference."));
    }
    let country = obj
        .get("country")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let language = obj
        .get("language")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let currency = obj
        .get("currency")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let timezone = obj
        .get("timezone")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let updated_raw = obj.get("updatedAt").and_then(Value::as_str).unwrap_or("");
    let updated_ms = parse_iso8601_ms(updated_raw).and_then(|v| u64::try_from(v).ok());
    if country.len() != 2
        || !country.bytes().all(|b| b.is_ascii_uppercase())
        || currency.len() != 3
        || !currency.bytes().all(|b| b.is_ascii_uppercase())
        || !is_valid_language_tag(&language)
        || !is_valid_timezone(timezone)
        || updated_ms.is_none()
    {
        return Err(ApiError::bad_request("Invalid regional preference."));
    }
    let final_ts = if stamp_now {
        format_iso8601_utc(unix_timestamp_ms())
    } else {
        format_iso8601_utc(updated_ms.unwrap_or(0))
    };
    Ok(json!({
        "version": 1,
        "country": country,
        "language": language,
        "currency": currency,
        "timezone": timezone,
        "updatedAt": final_ts,
    }))
}
fn is_valid_language_tag(lang: &str) -> bool {
    if lang.is_empty() || lang.len() > 35 {
        return false;
    }
    let parts: Vec<&str> = lang.split('-').collect();
    let Some(first) = parts.first() else {
        return false;
    };
    if !(2..=3).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    parts[1..].iter().all(|seg| {
        !seg.is_empty() && seg.len() <= 8 && seg.bytes().all(|b| b.is_ascii_alphanumeric())
    })
}

fn is_valid_timezone(tz: &str) -> bool {
    if tz == "UTC" {
        return true;
    }
    if tz.len() < 3 || tz.len() > 64 || !tz.contains('/') {
        return false;
    }
    tz.split('/').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'+'))
    })
}

pub fn parse_creator_role_profile_input(raw: &Value) -> Result<Value, ApiError> {
    let Some(obj) = raw.as_object() else {
        return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
    };
    const ALLOWED_KEYS: [&str; 17] = [
        "version",
        "primaryRole",
        "secondaryRoles",
        "specialties",
        "creatorStage",
        "experienceLevel",
        "collaborationStatus",
        "roleVisibility",
        "visibility",
        "activeRole",
        "usagePurposes",
        "roleAliases",
        "workCapacity",
        "defaultNotificationLevel",
        "onboarding",
        "projectRolePreferences",
        "updatedAt",
    ];
    if obj.keys().any(|k| !ALLOWED_KEYS.contains(&k.as_str())) {
        return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
    }
    if let Some(v) = obj.get("version") {
        if v.as_i64() != Some(1) {
            return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
        }
    }
    let primary = parse_optional_enum(obj.get("primaryRole"), &VALID_ROLE_IDS)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let secondaries = parse_enum_array(obj.get("secondaryRoles"), &VALID_ROLE_IDS, 5)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let specialties = parse_enum_array(obj.get("specialties"), &VALID_SPECIALTY_IDS, 12)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let stage = parse_optional_enum(obj.get("creatorStage"), &VALID_STAGE_IDS)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let exp = parse_optional_enum(obj.get("experienceLevel"), &VALID_EXPERIENCE_IDS)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let collab = parse_optional_enum(obj.get("collaborationStatus"), &VALID_COLLAB_IDS)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    let active_req = parse_optional_enum(obj.get("activeRole"), &VALID_ROLE_IDS)
        .ok_or_else(|| ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."))?;
    if let Some(rv) = obj.get("roleVisibility") {
        if !rv.is_boolean() {
            return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
        }
    }
    let mut clean_secondaries = Vec::new();
    for s in secondaries {
        if primary.as_deref() != Some(s.as_str()) && !clean_secondaries.contains(&s) {
            clean_secondaries.push(s);
        }
    }
    if primary.is_none() && !clean_secondaries.is_empty() {
        return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
    }
    let mut selected: HashSet<&str> = HashSet::new();
    if let Some(p) = &primary {
        selected.insert(p.as_str());
    }
    for s in &clean_secondaries {
        selected.insert(s.as_str());
    }
    if let Some(ar) = &active_req {
        if !selected.contains(ar.as_str()) {
            return Err(ApiError::bad_request("직무 프로필 형식이 올바르지 않아요."));
        }
    }
    let mut out = empty_creator_role_profile();
    let map = out.as_object_mut().expect("object");
    map.insert(
        "primaryRole".into(),
        primary.clone().map(Value::String).unwrap_or(Value::Null),
    );
    map.insert("secondaryRoles".into(), json!(clean_secondaries));
    map.insert("specialties".into(), json!(specialties));
    map.insert(
        "creatorStage".into(),
        stage.map(Value::String).unwrap_or(Value::Null),
    );
    map.insert(
        "experienceLevel".into(),
        exp.map(Value::String).unwrap_or(Value::Null),
    );
    map.insert(
        "collaborationStatus".into(),
        collab.map(Value::String).unwrap_or(Value::Null),
    );
    map.insert(
        "activeRole".into(),
        active_req
            .or(primary)
            .map(Value::String)
            .unwrap_or(Value::Null),
    );
    if let Some(vis) = obj.get("visibility").and_then(Value::as_object) {
        map.insert("visibility".into(), json!({
            "roles": vis.get("roles").and_then(Value::as_bool).unwrap_or(false),
            "specialties": vis.get("specialties").and_then(Value::as_bool).unwrap_or(false),
            "experienceLevel": vis.get("experienceLevel").and_then(Value::as_bool).unwrap_or(false),
            "collaborationStatus": vis.get("collaborationStatus").and_then(Value::as_bool).unwrap_or(false),
        }));
    }
    if let Some(rv) = obj.get("roleVisibility").and_then(Value::as_bool) {
        map.insert("roleVisibility".into(), Value::Bool(rv));
    }
    Ok(out)
}
const VALID_ROLE_IDS: [&str; 25] = [
    "creator",
    "story",
    "adaptation",
    "associate-writer",
    "planner",
    "storyboard",
    "associate-artist",
    "line-art",
    "background",
    "color",
    "lettering",
    "character",
    "three-d",
    "educator",
    "assistant",
    "line-assistant",
    "flat-color-assistant",
    "shading-assistant",
    "background-assistant",
    "effect-assistant",
    "lettering-assistant",
    "editor",
    "producer",
    "localization",
    "reviewer",
];
const VALID_SPECIALTY_IDS: [&str; 28] = [
    "world-building",
    "plot",
    "dialogue",
    "adaptation",
    "episode-planning",
    "storyboard",
    "scroll-direction",
    "composition",
    "character-design",
    "line-art",
    "inking",
    "background-2d",
    "background-3d",
    "prop-design",
    "flat-color",
    "rendering",
    "effects",
    "retouching",
    "lettering",
    "balloon",
    "sound-effects",
    "production-schedule",
    "budget",
    "quality-control",
    "editing",
    "proofing",
    "localization",
    "file-cleanup",
];
const VALID_STAGE_IDS: [&str; 7] = [
    "student",
    "hobbyist",
    "aspiring",
    "professional",
    "studio",
    "educator",
    "other",
];
const VALID_EXPERIENCE_IDS: [&str; 3] = ["beginner", "experienced", "professional"];
const VALID_COLLAB_IDS: [&str; 3] = ["available", "limited", "unavailable"];

fn parse_optional_enum(val: Option<&Value>, allowed: &[&str]) -> Option<Option<String>> {
    match val {
        None | Some(Value::Null) => Some(None),
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => Some(Some(s.clone())),
        _ => None,
    }
}

fn parse_enum_array(val: Option<&Value>, allowed: &[&str], max: usize) -> Option<Vec<String>> {
    let Some(v) = val else {
        return Some(Vec::new());
    };
    let arr = v.as_array()?;
    if arr.len() > max {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str()?;
        if !allowed.contains(&s) {
            return None;
        }
        out.push(s.to_string());
    }
    Some(out)
}

pub fn parse_collection_mutation(body: &Value) -> Result<CollectionMutationCommand, ApiError> {
    let Some(obj) = body.as_object() else {
        return Err(ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."));
    };
    let action = obj.get("action").and_then(Value::as_str).unwrap_or("");
    match action {
        "create" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "action" | "id" | "name" | "emoji"))
            {
                return Err(ApiError::bad_request("컬렉션 요청 형식을 확인해 주세요."));
            }
            let client_id = match obj.get("id") {
                None => None,
                Some(Value::String(s)) if is_valid_uuid_v4(s) => Some(s.to_ascii_lowercase()),
                _ => {
                    return Err(ApiError::bad_request(
                        "컬렉션 id가 올바른 UUID v4가 아니에요.",
                    ))
                }
            };
            let raw_name = obj.get("name").and_then(Value::as_str).unwrap_or("");
            let name = normalize_collection_name(raw_name);
            if name.is_empty() {
                return Err(ApiError::bad_request("컬렉션 이름이 필요해요."));
            }
            let emoji = normalize_collection_emoji(obj.get("emoji").and_then(Value::as_str));
            Ok(CollectionMutationCommand::Create {
                client_id,
                name,
                emoji,
            })
        }
        "rename" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "action" | "id" | "name"))
            {
                return Err(ApiError::bad_request("컬렉션 요청 형식을 확인해 주세요."));
            }
            let id = parse_opaque_col_id(obj.get("id"))?;
            let raw_name = obj.get("name").and_then(Value::as_str).unwrap_or("");
            let name = normalize_collection_name(raw_name);
            if name.is_empty() {
                return Err(ApiError::bad_request("컬렉션 이름이 필요해요."));
            }
            Ok(CollectionMutationCommand::Rename { id, name })
        }
        "delete" => {
            if obj.keys().any(|k| !matches!(k.as_str(), "action" | "id")) {
                return Err(ApiError::bad_request("컬렉션 요청 형식을 확인해 주세요."));
            }
            Ok(CollectionMutationCommand::Delete {
                id: parse_opaque_col_id(obj.get("id"))?,
            })
        }
        "set-item" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "action" | "id" | "titleId" | "included"))
            {
                return Err(ApiError::bad_request("컬렉션 요청 형식을 확인해 주세요."));
            }
            let id = parse_opaque_col_id(obj.get("id"))?;
            let title_id = parse_col_title_id(obj.get("titleId"))?;
            let Some(included) = obj.get("included").and_then(Value::as_bool) else {
                return Err(ApiError::bad_request("included 값이 필요해요."));
            };
            Ok(CollectionMutationCommand::SetItem {
                id,
                title_id,
                included,
            })
        }
        "toggle" => {
            if obj
                .keys()
                .any(|k| !matches!(k.as_str(), "action" | "id" | "titleId"))
            {
                return Err(ApiError::bad_request("컬렉션 요청 형식을 확인해 주세요."));
            }
            Ok(CollectionMutationCommand::Toggle {
                id: parse_opaque_col_id(obj.get("id"))?,
                title_id: parse_col_title_id(obj.get("titleId"))?,
            })
        }
        _ => Err(ApiError::bad_request("알 수 없는 action")),
    }
}

fn parse_opaque_col_id(val: Option<&Value>) -> Result<String, ApiError> {
    let s = val.and_then(Value::as_str).map(str::trim).unwrap_or("");
    if s.is_empty() {
        return Err(ApiError::bad_request("컬렉션 id가 필요해요."));
    }
    if s.chars().count() > MAX_COLLECTION_ID_LENGTH {
        return Err(ApiError::bad_request("컬렉션 id가 너무 길어요."));
    }
    if has_control_chars(s) {
        return Err(ApiError::bad_request(
            "컬렉션 id에 제어 문자를 사용할 수 없어요.",
        ));
    }
    Ok(s.to_string())
}

fn parse_col_title_id(val: Option<&Value>) -> Result<String, ApiError> {
    let s = val.and_then(Value::as_str).map(str::trim).unwrap_or("");
    if s.is_empty() {
        return Err(ApiError::bad_request("titleId가 필요해요."));
    }
    if s.chars().count() > MAX_COLLECTION_ID_LENGTH {
        return Err(ApiError::bad_request("titleId가 너무 길어요."));
    }
    Ok(s.to_string())
}

pub fn parse_merge_input(body: &Value) -> MeMergeInput {
    let Some(obj) = body.as_object() else {
        return MeMergeInput::default();
    };
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let mut out = MeMergeInput::default();
    if let Some(map) = obj.get("ratings").and_then(Value::as_object) {
        for (raw_id, val) in map.iter().take(500) {
            let tid: String = raw_id.trim().chars().take(120).collect();
            if let Some(n) = val.as_f64().filter(|n| n.is_finite()) {
                if !tid.is_empty() {
                    let clamped = n.clamp(0.5, 5.0);
                    out.ratings.push((tid, (clamped * 10.0).round() as i32));
                }
            }
        }
    }
    if let Some(map) = obj.get("reads").and_then(Value::as_object) {
        for (raw_id, val) in map.iter().take(500) {
            let tid: String = raw_id.trim().chars().take(120).collect();
            let st = val.as_str().map(str::trim).unwrap_or("");
            if !tid.is_empty() && VALID_READ_STATES.contains(&st) {
                out.reads.push((tid, st.to_string()));
            }
        }
    }
    if let Some(map) = obj.get("subscriptions").and_then(Value::as_object) {
        for (raw_id, enabled) in map.iter().take(500) {
            let tid: String = raw_id.trim().chars().take(120).collect();
            if !tid.is_empty() && is_truthy_json(enabled) {
                out.subscriptions.push(tid);
            }
        }
    }
    if let Some(map) = obj.get("reviews").and_then(Value::as_object) {
        for (raw_id, val) in map.iter().take(500) {
            let tid: String = raw_id.trim().chars().take(120).collect();
            let Some(rv) = val.as_object() else {
                continue;
            };
            if tid.is_empty() {
                continue;
            }
            let rating = rv
                .get("rating")
                .and_then(Value::as_f64)
                .filter(|n| n.is_finite())
                .map(|n| n.clamp(0.5, 5.0))
                .unwrap_or(0.5);
            let text: String = rv
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .chars()
                .take(2000)
                .collect();
            let tags = normalize_merge_tags(rv.get("tags"));
            let spoiler = rv.get("spoiler").map(is_truthy_json).unwrap_or(false);
            out.reviews.push(MeReviewInput {
                title_id: tid,
                rating_x10: (rating * 10.0).round() as i32,
                text,
                tags,
                spoiler,
                created_at: now_iso.clone(),
            });
        }
    }
    if let Some(map) = obj.get("likedReviews").and_then(Value::as_object) {
        for (raw_id, enabled) in map.iter().take(500) {
            let rid: String = raw_id.trim().chars().take(120).collect();
            if !rid.is_empty() && is_truthy_json(enabled) {
                out.liked_reviews.push(rid);
            }
        }
    }
    if let Some(arr) = obj.get("collections").and_then(Value::as_array) {
        for item in arr.iter().take(50) {
            let Some(col) = item.as_object() else {
                continue;
            };
            let name =
                normalize_collection_name(col.get("name").and_then(Value::as_str).unwrap_or(""));
            if name.is_empty() {
                continue;
            }
            let client_id = col
                .get("id")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| is_valid_uuid_v4(s))
                .map(|s| s.to_ascii_lowercase());
            let emoji = normalize_collection_emoji(col.get("emoji").and_then(Value::as_str));
            let mut seen = HashSet::new();
            let mut tids = Vec::new();
            if let Some(raw_tids) = col.get("titleIds").and_then(Value::as_array) {
                for t in raw_tids {
                    let tid: String = t.as_str().unwrap_or("").trim().chars().take(120).collect();
                    if !tid.is_empty() && seen.insert(tid.clone()) {
                        tids.push(tid);
                        if tids.len() >= 200 {
                            break;
                        }
                    }
                }
            }
            out.collections.push(MeMergeCollectionInput {
                client_id,
                name,
                emoji,
                title_ids: tids,
            });
        }
    }
    out
}

fn is_truthy_json(v: &Value) -> bool {
    match v {
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        Value::Null => false,
        _ => true,
    }
}

fn normalize_merge_tags(raw: Option<&Value>) -> Vec<String> {
    let Some(arr) = raw.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut tags = Vec::new();
    for item in arr {
        let tag: String = item
            .as_str()
            .unwrap_or("")
            .trim()
            .chars()
            .take(32)
            .collect();
        if !tag.is_empty() {
            tags.push(tag);
        }
        if tags.len() >= 5 {
            break;
        }
    }
    tags
}

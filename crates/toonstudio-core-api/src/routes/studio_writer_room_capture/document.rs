#![forbid(unsafe_code)]
//! Writer Room 고정 문서(`StudioWriterRoomDocumentSchema`) 및 제작 프로젝트 애그리게이트 검증기.

use std::collections::HashSet;

use serde_json::{Map, Value};

use crate::crypto::parse_iso8601_ms;

pub const MAX_SERIALIZED_BYTES: usize = 2_000_000;
const MAX_ID_LEN: usize = 120;
const MAX_SHORT_TEXT: usize = 500;
const MAX_LONG_TEXT: usize = 12_000;
const MAX_DIALOGUE: usize = 4_000;
const MAX_SFX_TEXT: usize = 160;
const MAX_RATIONALE: usize = 4_000;
const MAX_PROVENANCE_REF: usize = 240;
const MAX_DECISION_BATCH: usize = 100;
const MAX_ORDER: u64 = 1_000_000;

fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn has_exact_keys_with_optional(obj: &Map<String, Value>, required: &[&str], optional: &[&str]) -> bool {
    if !required.iter().all(|k| obj.contains_key(*k)) {
        return false;
    }
    obj.keys()
        .all(|k| required.contains(&k.as_str()) || optional.contains(&k.as_str()))
}

fn is_safe_id(val: Option<&Value>) -> Option<&str> {
    let s = val?.as_str()?;
    let b = s.as_bytes();
    if b.is_empty() || b.len() > MAX_ID_LEN {
        return None;
    }
    if !b[0].is_ascii_alphanumeric() {
        return None;
    }
    if !b[1..]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    {
        return None;
    }
    Some(s)
}

fn is_character_id(val: Option<&Value>) -> bool {
    val.and_then(Value::as_str)
        .is_some_and(|s| (1..=MAX_ID_LEN).contains(&utf16_len(s)))
}

fn is_character_ids(val: Option<&Value>) -> bool {
    val.and_then(Value::as_array)
        .is_some_and(|arr| arr.iter().all(|item| is_character_id(Some(item))))
}

fn is_reference_ids(val: Option<&Value>) -> bool {
    val.and_then(Value::as_array)
        .is_some_and(|arr| arr.iter().all(|item| is_safe_id(Some(item)).is_some()))
}

fn is_bounded_str(val: Option<&Value>, max_utf16: usize) -> bool {
    val.and_then(Value::as_str)
        .is_some_and(|s| utf16_len(s) <= max_utf16)
}

fn is_order(val: Option<&Value>) -> bool {
    val.and_then(Value::as_u64).is_some_and(|n| n <= MAX_ORDER)
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => 0,
    }
}

fn is_strict_iso_datetime(val: Option<&Value>) -> bool {
    let Some(s) = val.and_then(Value::as_str) else {
        return false;
    };
    if !s.ends_with('Z') || parse_iso8601_ms(s).is_none() {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        s[0..4].parse::<i64>(),
        s[5..7].parse::<u32>(),
        s[8..10].parse::<u32>(),
    ) else {
        return false;
    };
    let dim = days_in_month(year, month);
    dim > 0 && (1..=dim).contains(&day)
}

fn is_suggestion_value(val: Option<&Value>) -> bool {
    match val {
        Some(Value::String(s)) => utf16_len(s) <= MAX_LONG_TEXT,
        Some(Value::Number(n)) => n.as_u64().is_some_and(|v| v <= MAX_ORDER),
        Some(Value::Bool(_)) | Some(Value::Null) => true,
        Some(Value::Array(arr)) => arr.iter().all(|item| is_character_id(Some(item))),
        _ => false,
    }
}

fn is_suggestion_status(val: Option<&Value>) -> bool {
    matches!(
        val.and_then(Value::as_str),
        Some("pending" | "accepted" | "rejected")
    )
}

fn validate_text_stage(val: Option<&Value>) -> bool {
    let Some(obj) = val.and_then(Value::as_object) else {
        return false;
    };
    has_exact_keys_with_optional(obj, &["text", "characterIds"], &[])
        && is_bounded_str(obj.get("text"), MAX_LONG_TEXT)
        && is_character_ids(obj.get("characterIds"))
}

fn validate_beats(val: Option<&Value>) -> bool {
    let Some(obj) = val.and_then(Value::as_object) else {
        return false;
    };
    if !has_exact_keys_with_optional(obj, &["items"], &[]) {
        return false;
    }
    let Some(items) = obj.get("items").and_then(Value::as_array) else {
        return false;
    };
    let mut seen = HashSet::with_capacity(items.len());
    for item in items {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(o, &["id", "order", "title", "summary", "characterIds"], &[]) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        if !seen.insert(id)
            || !is_order(o.get("order"))
            || !is_bounded_str(o.get("title"), MAX_SHORT_TEXT)
            || !is_bounded_str(o.get("summary"), MAX_LONG_TEXT)
            || !is_character_ids(o.get("characterIds"))
        {
            return false;
        }
    }
    true
}

fn validate_scenes(val: Option<&Value>) -> bool {
    let Some(obj) = val.and_then(Value::as_object) else {
        return false;
    };
    if !has_exact_keys_with_optional(obj, &["items"], &[]) {
        return false;
    }
    let Some(items) = obj.get("items").and_then(Value::as_array) else {
        return false;
    };
    let mut seen = HashSet::with_capacity(items.len());
    for item in items {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(
            o,
            &["id", "order", "beatIds", "heading", "summary", "location", "time", "characterIds"],
            &[],
        ) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        if !seen.insert(id)
            || !is_order(o.get("order"))
            || !is_reference_ids(o.get("beatIds"))
            || !is_bounded_str(o.get("heading"), MAX_SHORT_TEXT)
            || !is_bounded_str(o.get("summary"), MAX_LONG_TEXT)
            || !is_bounded_str(o.get("location"), MAX_SHORT_TEXT)
            || !is_bounded_str(o.get("time"), MAX_SHORT_TEXT)
            || !is_character_ids(o.get("characterIds"))
        {
            return false;
        }
    }
    true
}

fn validate_panels(val: Option<&Value>) -> bool {
    let Some(obj) = val.and_then(Value::as_object) else {
        return false;
    };
    if !has_exact_keys_with_optional(obj, &["items"], &[]) {
        return false;
    }
    let Some(items) = obj.get("items").and_then(Value::as_array) else {
        return false;
    };
    let mut seen = HashSet::with_capacity(items.len());
    for item in items {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(
            o,
            &["id", "order", "sceneId", "shot", "action", "characterIds"],
            &[],
        ) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        if !seen.insert(id)
            || !is_order(o.get("order"))
            || !is_bounded_str(o.get("sceneId"), MAX_ID_LEN)
            || !is_bounded_str(o.get("shot"), MAX_SHORT_TEXT)
            || !is_bounded_str(o.get("action"), MAX_LONG_TEXT)
            || !is_character_ids(o.get("characterIds"))
        {
            return false;
        }
    }
    true
}

fn validate_dialogue_sfx(val: Option<&Value>) -> bool {
    let Some(obj) = val.and_then(Value::as_object) else {
        return false;
    };
    if !has_exact_keys_with_optional(obj, &["dialogue", "sfx"], &[]) {
        return false;
    }
    let Some(dialogue) = obj.get("dialogue").and_then(Value::as_array) else {
        return false;
    };
    let mut seen_d = HashSet::with_capacity(dialogue.len());
    for item in dialogue {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(o, &["id", "order", "panelId", "characterId", "text"], &[]) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        let char_ok = match o.get("characterId") {
            Some(Value::Null) => true,
            other => is_character_id(other),
        };
        if !seen_d.insert(id)
            || !is_order(o.get("order"))
            || !is_bounded_str(o.get("panelId"), MAX_ID_LEN)
            || !char_ok
            || !is_bounded_str(o.get("text"), MAX_DIALOGUE)
        {
            return false;
        }
    }
    let Some(sfx) = obj.get("sfx").and_then(Value::as_array) else {
        return false;
    };
    let mut seen_s = HashSet::with_capacity(sfx.len());
    for item in sfx {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(
            o,
            &["id", "order", "panelId", "presetId", "customText", "style"],
            &[],
        ) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        let preset_ok = match o.get("presetId") {
            Some(Value::Null) => true,
            other => is_bounded_str(other, MAX_ID_LEN),
        };
        let Some(style) = o.get("style").and_then(Value::as_object) else {
            return false;
        };
        if !seen_s.insert(id)
            || !is_order(o.get("order"))
            || !is_bounded_str(o.get("panelId"), MAX_ID_LEN)
            || !preset_ok
            || !is_bounded_str(o.get("customText"), MAX_SFX_TEXT)
            || !has_exact_keys_with_optional(style, &["emphasis", "scale"], &[])
            || !matches!(
                style.get("emphasis").and_then(Value::as_str),
                Some("quiet" | "normal" | "strong")
            )
            || !matches!(
                style.get("scale").and_then(Value::as_str),
                Some("small" | "medium" | "large")
            )
        {
            return false;
        }
    }
    true
}

fn validate_suggestions(val: Option<&Value>) -> bool {
    let Some(arr) = val.and_then(Value::as_array) else {
        return false;
    };
    let mut seen = HashSet::with_capacity(arr.len());
    for item in arr {
        let Some(o) = item.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(
            o,
            &["id", "targetPath", "currentValue", "proposedValue", "rationale", "status", "createdAt"],
            &["provenanceRef", "resolvedAt"],
        ) {
            return false;
        }
        let Some(id) = is_safe_id(o.get("id")) else {
            return false;
        };
        let target_ok = o
            .get("targetPath")
            .and_then(Value::as_str)
            .is_some_and(|s| (1..=MAX_SHORT_TEXT).contains(&utf16_len(s)));
        let prov_ok = o
            .get("provenanceRef")
            .is_none_or(|v| is_bounded_str(Some(v), MAX_PROVENANCE_REF));
        let resolved_ok = o
            .get("resolvedAt")
            .is_none_or(|v| is_strict_iso_datetime(Some(v)));
        if !seen.insert(id)
            || !target_ok
            || !is_suggestion_value(o.get("currentValue"))
            || !is_suggestion_value(o.get("proposedValue"))
            || !is_bounded_str(o.get("rationale"), MAX_RATIONALE)
            || !is_suggestion_status(o.get("status"))
            || !prov_ok
            || !is_strict_iso_datetime(o.get("createdAt"))
            || !resolved_ok
        {
            return false;
        }
    }
    true
}

fn validate_last_decision(val: &Value) -> bool {
    let Some(o) = val.as_object() else {
        return false;
    };
    if !has_exact_keys_with_optional(
        o,
        &["kind", "suggestionStates", "targetValues", "decidedAt"],
        &[],
    ) {
        return false;
    }
    if !matches!(o.get("kind").and_then(Value::as_str), Some("accept" | "reject"))
        || !is_strict_iso_datetime(o.get("decidedAt"))
    {
        return false;
    }
    let Some(states) = o.get("suggestionStates").and_then(Value::as_array) else {
        return false;
    };
    let Some(values) = o.get("targetValues").and_then(Value::as_array) else {
        return false;
    };
    if states.len() > MAX_DECISION_BATCH || values.len() > MAX_DECISION_BATCH {
        return false;
    }
    for s in states {
        let Some(so) = s.as_object() else {
            return false;
        };
        if !has_exact_keys_with_optional(so, &["id", "status"], &["resolvedAt"])
            || is_safe_id(so.get("id")).is_none()
            || !is_suggestion_status(so.get("status"))
            || !so
                .get("resolvedAt")
                .is_none_or(|v| is_strict_iso_datetime(Some(v)))
        {
            return false;
        }
    }
    for v in values {
        let Some(vo) = v.as_object() else {
            return false;
        };
        let target_ok = vo
            .get("targetPath")
            .and_then(Value::as_str)
            .is_some_and(|s| (1..=MAX_SHORT_TEXT).contains(&utf16_len(s)));
        if !has_exact_keys_with_optional(vo, &["targetPath", "value"], &[])
            || !target_ok
            || !is_suggestion_value(vo.get("value"))
        {
            return false;
        }
    }
    true
}

pub fn validate_writer_room_document(value: &Value) -> Result<(), &'static str> {
    let serialized = serde_json::to_vec(value).map_err(|_| "invalid-document")?;
    if serialized.len() > MAX_SERIALIZED_BYTES {
        return Err("byte-budget-exceeded");
    }
    let Some(obj) = value.as_object() else {
        return Err("invalid-document");
    };
    if !has_exact_keys_with_optional(
        obj,
        &["version", "stages", "completion", "suggestions"],
        &["lastDecision"],
    ) {
        return Err("invalid-document");
    }
    if obj.get("version").and_then(Value::as_u64) != Some(1) {
        return Err("invalid-document");
    }
    let Some(stages) = obj.get("stages").and_then(Value::as_object) else {
        return Err("invalid-document");
    };
    let stage_keys = [
        "premise",
        "synopsis",
        "episode-outline",
        "beats",
        "scenes",
        "panel-plan",
        "dialogue-sfx",
    ];
    if !has_exact_keys_with_optional(stages, &stage_keys, &[]) {
        return Err("invalid-document");
    }
    let outline_ok = stages
        .get("episode-outline")
        .and_then(Value::as_object)
        .is_some_and(|eo| {
            has_exact_keys_with_optional(eo, &["title", "summary", "characterIds"], &[])
                && is_bounded_str(eo.get("title"), MAX_SHORT_TEXT)
                && is_bounded_str(eo.get("summary"), MAX_LONG_TEXT)
                && is_character_ids(eo.get("characterIds"))
        });
    if !validate_text_stage(stages.get("premise"))
        || !validate_text_stage(stages.get("synopsis"))
        || !outline_ok
        || !validate_beats(stages.get("beats"))
        || !validate_scenes(stages.get("scenes"))
        || !validate_panels(stages.get("panel-plan"))
        || !validate_dialogue_sfx(stages.get("dialogue-sfx"))
    {
        return Err("invalid-document");
    }
    let Some(completion) = obj.get("completion").and_then(Value::as_object) else {
        return Err("invalid-document");
    };
    if !has_exact_keys_with_optional(completion, &stage_keys, &[])
        || !stage_keys
            .iter()
            .all(|k| completion.get(*k).and_then(Value::as_bool).is_some())
    {
        return Err("invalid-document");
    }
    if !validate_suggestions(obj.get("suggestions")) {
        return Err("invalid-document");
    }
    if let Some(decision) = obj.get("lastDecision") {
        if !validate_last_decision(decision) {
            return Err("invalid-document");
        }
    }
    Ok(())
}

/// `migrateProductionProjectAggregate` + `loadStudioScopedProduction` 핵심 불변식 검증.
pub fn validate_production_aggregate<'a>(
    raw: &'a Value,
    expected_project_id: &str,
    expected_work_id: &str,
    expected_revision: i64,
) -> Option<&'a Map<String, Value>> {
    let obj = raw.as_object()?;
    let model_version = match obj.get("modelVersion") {
        None => 1i64,
        Some(v) => v.as_i64()?,
    };
    if !matches!(model_version, 1 | 2) {
        return None;
    }
    let project_id = obj.get("projectId").and_then(Value::as_str)?;
    let work_id = obj.get("workId").and_then(Value::as_str)?;
    let revision = obj.get("revision").and_then(Value::as_i64)?;
    if project_id.is_empty()
        || work_id.is_empty()
        || project_id != expected_project_id
        || work_id != expected_work_id
        || revision != expected_revision
    {
        return None;
    }
    Some(obj)
}

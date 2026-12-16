use super::*;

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

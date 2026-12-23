#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 출시 manifest 스키마·출처·항목 해시 검증기.

use std::collections::HashSet;

use serde_json::{Map, Value};

use super::semver_and_canon::{
    builtin_prefix_for_kind, canonicalize_json, inspect_kind_definition, inspect_portable_payload,
    is_valid_https_url, is_valid_resource_key, is_valid_semver, is_valid_stable_id,
    media_type_for_kind, runtime_for_kind,
};
use super::types::{
    bad_request_code, is_hex64_lower, MAX_ENTRIES, MAX_ENTRY_BYTES, MAX_MANIFEST_BYTES,
    PROVENANCE_ORIGINS, RESOURCE_ENGINES, RESOURCE_KINDS, RESOURCE_LICENSES,
};
use crate::crypto::sha256_hex;
use crate::security_middleware::ApiError;

pub struct ValidatedManifest {
    pub package_id: String,
    pub name: String,
    pub description: String,
    pub kind: String,
    pub resource_version: String,
    pub minimum_studio_version: String,
    pub tags: Vec<String>,
    pub license: String,
    pub contains_ai: bool,
    pub engines: Vec<String>,
    pub provenance_origin: String,
    pub manifest: Value,
    pub manifest_hash: String,
    pub manifest_byte_size: usize,
}

fn manifest_err(msg: &str) -> ApiError {
    bad_request_code("creator_marketplace_manifest_invalid", msg)
}

pub fn validate_publish_manifest(raw: &Map<String, Value>) -> Result<ValidatedManifest, ApiError> {
    let allowed_top = [
        "schemaVersion",
        "packageId",
        "name",
        "description",
        "releaseNotes",
        "kind",
        "resourceVersion",
        "minimumStudioVersion",
        "tags",
        "license",
        "attributionText",
        "containsAi",
        "rightsConfirmed",
        "provenance",
        "compatibility",
        "previewRef",
        "entries",
    ];
    if raw.keys().any(|k| !allowed_top.contains(&k.as_str())) {
        return Err(manifest_err("공유 리소스 manifest가 올바르지 않아요."));
    }
    if raw.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(manifest_err("schemaVersion은 1이어야 해요."));
    }
    let package_id = raw
        .get("packageId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_resource_key(s))
        .ok_or_else(|| manifest_err("리소스 식별자 형식이 올바르지 않아요."))?
        .to_string();
    let name = raw
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 80)
        .ok_or_else(|| manifest_err("리소스 이름이 올바르지 않아요."))?
        .to_string();
    let description = match raw.get("description") {
        None => String::new(),
        Some(Value::String(s)) if s.trim().chars().count() <= 1_000 => s.trim().to_string(),
        _ => return Err(manifest_err("리소스 설명이 올바르지 않아요.")),
    };
    let release_notes = match raw.get("releaseNotes") {
        None => None,
        Some(Value::String(s))
            if !s.trim().is_empty() && s.trim().chars().count() <= 2_000 =>
        {
            Some(s.trim().to_string())
        }
        _ => return Err(manifest_err("릴리스 노트가 올바르지 않아요.")),
    };
    let kind = raw
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| RESOURCE_KINDS.contains(k))
        .ok_or_else(|| manifest_err("지원하지 않는 리소스 종류예요."))?
        .to_string();
    let resource_version = raw
        .get("resourceVersion")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_semver(s))
        .ok_or_else(|| manifest_err("버전은 엄격한 SemVer 2.0 형식이어야 해요."))?
        .to_string();
    let minimum_studio_version = raw
        .get("minimumStudioVersion")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_semver(s))
        .ok_or_else(|| manifest_err("최소 Studio 버전은 SemVer 2.0 형식이어야 해요."))?
        .to_string();

    let mut tags = Vec::new();
    if let Some(tag_val) = raw.get("tags") {
        let Some(arr) = tag_val.as_array() else {
            return Err(manifest_err("태그는 배열이어야 해요."));
        };
        if arr.len() > 8 {
            return Err(manifest_err("태그는 최대 8개까지 지정할 수 있어요."));
        }
        for item in arr {
            let t = item
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 24)
                .ok_or_else(|| manifest_err("태그 형식이 올바르지 않아요."))?;
            tags.push(t.to_string());
        }
    }

    let license = raw
        .get("license")
        .and_then(Value::as_str)
        .filter(|l| RESOURCE_LICENSES.contains(l))
        .ok_or_else(|| manifest_err("지원하지 않는 라이선스예요."))?
        .to_string();
    let attribution_text = match raw.get("attributionText") {
        None => String::new(),
        Some(Value::String(s)) if s.trim().chars().count() <= 240 => s.trim().to_string(),
        _ => return Err(manifest_err("출처 표시 문구가 올바르지 않아요.")),
    };
    if matches!(license.as_str(), "cc-by-4.0" | "cc-by-nc-4.0") && attribution_text.is_empty() {
        return Err(manifest_err("CC BY 계열 리소스에는 출처 표시 문구가 필요해요."));
    }
    let contains_ai = match raw.get("containsAi") {
        None => false,
        Some(Value::Bool(b)) => *b,
        _ => return Err(manifest_err("containsAi는 불리언이어야 해요.")),
    };
    if raw.get("rightsConfirmed").and_then(Value::as_bool) != Some(true) {
        return Err(manifest_err("권리 확인(rightsConfirmed: true)이 필요해요."));
    }

    let (provenance_origin, provenance_val) = validate_provenance(raw.get("provenance"))?;
    if provenance_origin == "permissive"
        && matches!(
            license.as_str(),
            "toonstudio-standard" | "toonspectrum-standard"
        )
    {
        return Err(manifest_err(
            "외부 허용 리소스를 ToonStudio 표준 사용권으로 재라이선스할 수 없어요.",
        ));
    }

    let engines = validate_engines(raw.get("compatibility"))?;
    let preview_ref = match raw.get("previewRef") {
        None => None,
        Some(Value::String(s)) if is_valid_resource_key(s.trim()) => Some(s.trim().to_string()),
        _ => return Err(manifest_err("previewRef 형식이 올바르지 않아요.")),
    };
    let entries_val = validate_entries(raw.get("entries"), &kind)?;

    let mut normalized = Map::new();
    normalized.insert("schemaVersion".into(), Value::Number(1.into()));
    normalized.insert("packageId".into(), Value::String(package_id.clone()));
    normalized.insert("name".into(), Value::String(name.clone()));
    normalized.insert("description".into(), Value::String(description.clone()));
    if let Some(notes) = release_notes {
        normalized.insert("releaseNotes".into(), Value::String(notes));
    }
    normalized.insert("kind".into(), Value::String(kind.clone()));
    normalized.insert(
        "resourceVersion".into(),
        Value::String(resource_version.clone()),
    );
    normalized.insert(
        "minimumStudioVersion".into(),
        Value::String(minimum_studio_version.clone()),
    );
    normalized.insert(
        "tags".into(),
        Value::Array(tags.iter().cloned().map(Value::String).collect()),
    );
    normalized.insert("license".into(), Value::String(license.clone()));
    normalized.insert("attributionText".into(), Value::String(attribution_text));
    normalized.insert("containsAi".into(), Value::Bool(contains_ai));
    normalized.insert("rightsConfirmed".into(), Value::Bool(true));
    normalized.insert("provenance".into(), provenance_val);
    let mut compat_map = Map::new();
    compat_map.insert(
        "engines".into(),
        Value::Array(engines.iter().cloned().map(Value::String).collect()),
    );
    normalized.insert("compatibility".into(), Value::Object(compat_map));
    if let Some(pref) = preview_ref {
        normalized.insert("previewRef".into(), Value::String(pref));
    }
    normalized.insert("entries".into(), Value::Array(entries_val));

    let manifest = Value::Object(normalized);
    let canonical = canonicalize_json(&manifest)
        .map_err(|_| manifest_err("공유 manifest를 정규화할 수 없어요."))?;
    let manifest_byte_size = canonical.len();
    if manifest_byte_size > MAX_MANIFEST_BYTES {
        return Err(manifest_err("공유 manifest가 허용된 크기를 초과했어요."));
    }
    let manifest_hash = sha256_hex(canonical.as_bytes());
    Ok(ValidatedManifest {
        package_id,
        name,
        description,
        kind,
        resource_version,
        minimum_studio_version,
        tags,
        license,
        contains_ai,
        engines,
        provenance_origin,
        manifest,
        manifest_hash,
        manifest_byte_size,
    })
}

fn validate_provenance(val: Option<&Value>) -> Result<(String, Value), ApiError> {
    let Some(obj) = val.and_then(Value::as_object) else {
        return Err(manifest_err("provenance 정보가 필요해요."));
    };
    let origin = obj
        .get("origin")
        .and_then(Value::as_str)
        .filter(|o| PROVENANCE_ORIGINS.contains(o))
        .ok_or_else(|| manifest_err("provenance.origin이 올바르지 않아요."))?;
    let mut out = Map::new();
    out.insert("origin".into(), Value::String(origin.to_string()));
    if origin == "original" {
        if obj.len() != 2 || obj.get("authoredByPublisher").and_then(Value::as_bool) != Some(true) {
            return Err(manifest_err("original 출처 정보가 올바르지 않아요."));
        }
        out.insert("authoredByPublisher".into(), Value::Bool(true));
    } else {
        let allowed = [
            "origin",
            "authoredByPublisher",
            "sourceName",
            "sourceUrl",
            "sourceLicenseUrl",
        ];
        if obj.len() != 5
            || obj.keys().any(|k| !allowed.contains(&k.as_str()))
            || obj.get("authoredByPublisher").and_then(Value::as_bool) != Some(false)
        {
            return Err(manifest_err("permissive 출처 정보가 올바르지 않아요."));
        }
        let sname = obj
            .get("sourceName")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 120)
            .ok_or_else(|| manifest_err("sourceName이 올바르지 않아요."))?;
        let surl = obj
            .get("sourceUrl")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| is_valid_https_url(s))
            .ok_or_else(|| manifest_err("sourceUrl은 HTTPS 주소여야 해요."))?;
        let lurl = obj
            .get("sourceLicenseUrl")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| is_valid_https_url(s))
            .ok_or_else(|| manifest_err("sourceLicenseUrl은 HTTPS 주소여야 해요."))?;
        out.insert("authoredByPublisher".into(), Value::Bool(false));
        out.insert("sourceName".into(), Value::String(sname.to_string()));
        out.insert("sourceUrl".into(), Value::String(surl.to_string()));
        out.insert("sourceLicenseUrl".into(), Value::String(lurl.to_string()));
    }
    Ok((origin.to_string(), Value::Object(out)))
}

fn validate_engines(val: Option<&Value>) -> Result<Vec<String>, ApiError> {
    let Some(obj) = val.and_then(Value::as_object) else {
        return Err(manifest_err("compatibility 정보가 필요해요."));
    };
    if obj.len() != 1 {
        return Err(manifest_err("compatibility 형식이 올바르지 않아요."));
    }
    let Some(arr) = obj.get("engines").and_then(Value::as_array) else {
        return Err(manifest_err("compatibility.engines가 필요해요."));
    };
    if arr.is_empty() || arr.len() > 4 {
        return Err(manifest_err("호환 엔진은 1~4개여야 해요."));
    }
    let mut engines = Vec::with_capacity(arr.len());
    for item in arr {
        let e = item
            .as_str()
            .filter(|s| RESOURCE_ENGINES.contains(s))
            .ok_or_else(|| manifest_err("지원하지 않는 호환 엔진이에요."))?;
        engines.push(e.to_string());
    }
    Ok(engines)
}

fn validate_entries(val: Option<&Value>, manifest_kind: &str) -> Result<Vec<Value>, ApiError> {
    let Some(arr) = val.and_then(Value::as_array) else {
        return Err(manifest_err("entries 배열이 필요해요."));
    };
    if arr.is_empty() || arr.len() > MAX_ENTRIES {
        return Err(manifest_err("entries는 1~32개여야 해요."));
    }
    let mut seen_ids = HashSet::new();
    let mut normalized_entries = Vec::with_capacity(arr.len());
    for (idx, item) in arr.iter().enumerate() {
        let Some(obj) = item.as_object() else {
            return Err(manifest_err("항목 형식이 올바르지 않아요."));
        };
        if obj.len() != 4
            || obj
                .keys()
                .any(|k| !matches!(k.as_str(), "id" | "kind" | "name" | "delivery"))
        {
            return Err(manifest_err("항목 필드가 올바르지 않아요."));
        }
        let eid = obj
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| is_valid_resource_key(s))
            .ok_or_else(|| manifest_err("항목 id가 올바르지 않아요."))?;
        if !seen_ids.insert(eid.to_ascii_lowercase()) {
            return Err(manifest_err("패키지 안에서 리소스 식별자는 중복될 수 없어요."));
        }
        let ekind = obj
            .get("kind")
            .and_then(Value::as_str)
            .filter(|k| *k == manifest_kind)
            .ok_or_else(|| manifest_err("패키지 종류와 항목 종류가 일치해야 해요."))?;
        let ename = obj
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 80)
            .ok_or_else(|| manifest_err("항목 이름이 올바르지 않아요."))?;
        let delivery = validate_entry_delivery(obj.get("delivery"), ekind, idx)?;
        let mut eobj = Map::new();
        eobj.insert("id".into(), Value::String(eid.to_string()));
        eobj.insert("kind".into(), Value::String(ekind.to_string()));
        eobj.insert("name".into(), Value::String(ename.to_string()));
        eobj.insert("delivery".into(), delivery);
        normalized_entries.push(Value::Object(eobj));
    }
    Ok(normalized_entries)
}

fn validate_entry_delivery(
    val: Option<&Value>,
    kind: &str,
    index: usize,
) -> Result<Value, ApiError> {
    let Some(obj) = val.and_then(Value::as_object) else {
        return Err(manifest_err("항목 delivery 정보가 필요해요."));
    };
    let mode = obj
        .get("mode")
        .and_then(Value::as_str)
        .ok_or_else(|| manifest_err("항목 delivery.mode가 필요해요."))?;
    if mode == "builtin-ref" {
        if obj.len() != 4
            || obj
                .keys()
                .any(|k| !matches!(k.as_str(), "mode" | "runtimeRef" | "byteSize" | "sha256"))
        {
            return Err(manifest_err("builtin-ref delivery 형식이 올바르지 않아요."));
        }
        let runtime_ref = obj
            .get("runtimeRef")
            .and_then(Value::as_str)
            .map(str::trim)
            .ok_or_else(|| manifest_err("runtimeRef가 필요해요."))?;
        let expected_prefix = builtin_prefix_for_kind(kind).ok_or_else(|| {
            manifest_err("리소스 종류에 등록된 안정적인 built-in 참조만 공유할 수 있어요.")
        })?;
        let suffix = runtime_ref.strip_prefix(expected_prefix).ok_or_else(|| {
            manifest_err("리소스 종류에 등록된 안정적인 built-in 참조만 공유할 수 있어요.")
        })?;
        if suffix.is_empty() || suffix.len() > 121 || !is_valid_stable_id(suffix) {
            return Err(manifest_err(
                "리소스 종류에 등록된 안정적인 built-in 참조만 공유할 수 있어요.",
            ));
        }
        if obj.get("byteSize").and_then(Value::as_u64) != Some(0) {
            return Err(manifest_err("builtin-ref byteSize는 0이어야 해요."));
        }
        let declared_hash = obj
            .get("sha256")
            .and_then(Value::as_str)
            .filter(|s| is_hex64_lower(s))
            .ok_or_else(|| manifest_err("sha256 형식이 올바르지 않아요."))?;
        let mut hash_obj = Map::new();
        hash_obj.insert("mode".into(), Value::String("builtin-ref".into()));
        hash_obj.insert("runtimeRef".into(), Value::String(runtime_ref.to_string()));
        let canon = canonicalize_json(&Value::Object(hash_obj))
            .map_err(|_| manifest_err("정규화 실패"))?;
        if sha256_hex(canon.as_bytes()) != declared_hash {
            return Err(bad_request_code(
                "creator_marketplace_entry_hash_mismatch",
                &format!("{}번째 리소스의 콘텐츠 해시가 일치하지 않아요.", index + 1),
            ));
        }
        let mut out = Map::new();
        out.insert("mode".into(), Value::String("builtin-ref".into()));
        out.insert("runtimeRef".into(), Value::String(runtime_ref.to_string()));
        out.insert("byteSize".into(), Value::Number(0.into()));
        out.insert("sha256".into(), Value::String(declared_hash.to_string()));
        return Ok(Value::Object(out));
    }

    if !matches!(mode, "portable-json" | "procedural-recipe") {
        return Err(manifest_err("지원하지 않는 delivery.mode예요."));
    }
    let is_procedural_kind = matches!(kind, "asset" | "3d-preset" | "3d-asset");
    if is_procedural_kind && mode != "procedural-recipe" {
        return Err(manifest_err(
            "2D/3D 리소스는 절차형 recipe만 portable 콘텐츠로 공유할 수 있어요.",
        ));
    }
    if !is_procedural_kind && mode != "portable-json" {
        return Err(manifest_err(
            "브러시·필터·팔레트·템플릿은 적용 가능한 portable JSON으로 공유해야 해요.",
        ));
    }
    if obj.len() != 5
        || obj.keys().any(|k| {
            !matches!(
                k.as_str(),
                "mode" | "mediaType" | "payload" | "byteSize" | "sha256"
            )
        })
    {
        return Err(manifest_err("portable delivery 형식이 올바르지 않아요."));
    }
    let media_type = obj
        .get("mediaType")
        .and_then(Value::as_str)
        .filter(|mt| Some(*mt) == media_type_for_kind(kind))
        .ok_or_else(|| manifest_err("리소스 종류와 portable JSON 미디어 타입이 일치해야 해요."))?;
    let payload = obj
        .get("payload")
        .ok_or_else(|| manifest_err("payload가 필요해요."))?;
    let Some(pobj) = payload.as_object() else {
        return Err(manifest_err("payload는 객체여야 해요."));
    };
    if pobj.len() != 4
        || pobj.keys().any(|k| {
            !matches!(
                k.as_str(),
                "schemaVersion" | "resourceKind" | "runtime" | "definition"
            )
        })
        || pobj.get("schemaVersion").and_then(Value::as_u64) != Some(1)
        || pobj.get("resourceKind").and_then(Value::as_str) != Some(kind)
        || pobj.get("runtime").and_then(Value::as_str) != runtime_for_kind(kind)
    {
        return Err(manifest_err(
            "리소스 종류와 portable runtime 식별자가 일치해야 해요.",
        ));
    }
    let Some(def) = pobj.get("definition").and_then(Value::as_object) else {
        return Err(manifest_err(
            "portable JSON definition은 비어 있지 않은 일반 객체여야 해요.",
        ));
    };
    inspect_portable_payload(payload).map_err(manifest_err)?;
    inspect_kind_definition(kind, def).map_err(manifest_err)?;
    let canon = canonicalize_json(payload).map_err(|_| manifest_err("payload 정규화 실패"))?;
    let actual_size = canon.len();
    let declared_size = obj
        .get("byteSize")
        .and_then(Value::as_u64)
        .and_then(|v| usize::try_from(v).ok())
        .ok_or_else(|| manifest_err("byteSize가 올바르지 않아요."))?;
    if !(2..=MAX_ENTRY_BYTES).contains(&declared_size) || declared_size != actual_size {
        return Err(manifest_err(
            "선언한 항목 크기와 실제 JSON 크기가 일치하지 않아요.",
        ));
    }
    let declared_hash = obj
        .get("sha256")
        .and_then(Value::as_str)
        .filter(|s| is_hex64_lower(s))
        .ok_or_else(|| manifest_err("sha256 형식이 올바르지 않아요."))?;
    if sha256_hex(canon.as_bytes()) != declared_hash {
        return Err(bad_request_code(
            "creator_marketplace_entry_hash_mismatch",
            &format!("{}번째 리소스의 콘텐츠 해시가 일치하지 않아요.", index + 1),
        ));
    }
    let mut out = Map::new();
    out.insert("mode".into(), Value::String(mode.to_string()));
    out.insert("mediaType".into(), Value::String(media_type.to_string()));
    out.insert("payload".into(), payload.clone());
    out.insert("byteSize".into(), Value::Number(declared_size.into()));
    out.insert("sha256".into(), Value::String(declared_hash.to_string()));
    Ok(Value::Object(out))
}

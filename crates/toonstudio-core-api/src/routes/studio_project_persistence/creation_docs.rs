#![forbid(unsafe_code)]
//! 생성 2종 문서(`candidate-decisions`, `identity-anchor-bible`) 검증 및 단계 파이프라인 결정 위생 검사.

use serde_json::{json, Map, Value};
use std::collections::HashSet;

use super::documents::{
    check_strict_keys, invalid_doc, require_raw_str, require_trimmed_str, DocumentKind,
    DOCUMENT_VERSION, STAGE_IDS,
};
use crate::security_middleware::ApiError;

pub(super) fn validate_candidate_decisions(raw: &Value) -> Result<Value, ApiError> {
    let kind = DocumentKind::CandidateDecisions;
    let obj = raw
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "document", "객체가 필요해요."))?;
    check_strict_keys(obj, &["version", "groups"], kind, "document")?;
    if obj.get("version").and_then(Value::as_i64) != Some(DOCUMENT_VERSION) {
        return Err(invalid_doc(
            kind,
            "document.version",
            "버전이 1이어야 해요.",
        ));
    }
    let groups = obj
        .get("groups")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 500)
        .ok_or_else(|| invalid_doc(kind, "document.groups", "후보 묶음 배열을 확인해 주세요."))?;
    let mut group_ids = HashSet::with_capacity(groups.len());
    let mut norm_groups = Vec::with_capacity(groups.len());
    for g in groups {
        let g_obj = g
            .as_object()
            .ok_or_else(|| invalid_doc(kind, "document.groups", "묶음 객체가 필요해요."))?;
        check_strict_keys(g_obj, &["groupId", "decisions"], kind, "document.groups")?;
        let gid = require_trimmed_str(
            g_obj.get("groupId"),
            1,
            160,
            kind,
            "document.groups.groupId",
        )?;
        if !group_ids.insert(gid.clone()) {
            return Err(invalid_doc(
                kind,
                "document.groups",
                "후보 묶음 식별자가 중복됐어요.",
            ));
        }
        let dec_obj = g_obj
            .get("decisions")
            .and_then(Value::as_object)
            .filter(|m| m.len() <= 200)
            .ok_or_else(|| {
                invalid_doc(
                    kind,
                    "document.groups.decisions",
                    "후보 결정 맵을 확인해 주세요.",
                )
            })?;
        let mut adopted = 0usize;
        let mut norm_dec = Map::new();
        for (k, v) in dec_obj {
            let trimmed_k = k.trim();
            if trimmed_k.is_empty() || trimmed_k.chars().count() > 160 {
                return Err(invalid_doc(
                    kind,
                    "document.groups.decisions",
                    "후보 식별자를 확인해 주세요.",
                ));
            }
            let dv = v.as_str().unwrap_or("");
            if !matches!(dv, "adopt" | "hold" | "regenerate") {
                return Err(invalid_doc(
                    kind,
                    "document.groups.decisions",
                    "결정 값을 확인해 주세요.",
                ));
            }
            if dv == "adopt" {
                adopted += 1;
            }
            norm_dec.insert(trimmed_k.to_string(), Value::String(dv.to_string()));
        }
        if adopted > 1 {
            return Err(invalid_doc(
                kind,
                "document.groups.decisions",
                "후보 묶음마다 채택안은 하나만 남길 수 있어요.",
            ));
        }
        norm_groups.push(json!({ "groupId": gid, "decisions": norm_dec }));
    }
    Ok(json!({ "version": DOCUMENT_VERSION, "groups": norm_groups }))
}

fn is_valid_handle(h: &str) -> bool {
    let bytes = h.as_bytes();
    if bytes.len() < 2 || bytes.len() > 80 || bytes[0] != b'@' {
        return false;
    }
    (bytes[1].is_ascii_lowercase() || bytes[1].is_ascii_digit())
        && bytes[2..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-'))
}

fn is_valid_palette_code(c: &str) -> bool {
    if c.len() > 80 {
        return false;
    }
    let bytes = c.as_bytes();
    if bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit) {
        return true;
    }
    let lower = c.to_ascii_lowercase();
    lower
        .strip_prefix("oklch(")
        .and_then(|s| s.strip_suffix(')'))
        .is_some_and(|inner| !inner.is_empty() && !inner.contains('(') && !inner.contains(')'))
}

fn validate_trait_list(
    val: Option<&Value>,
    max_item_chars: usize,
    kind: DocumentKind,
    path: &str,
) -> Result<Vec<String>, ApiError> {
    let arr = val
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 32)
        .ok_or_else(|| invalid_doc(kind, path, "목록 형식을 확인해 주세요."))?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        out.push(require_trimmed_str(
            Some(item),
            1,
            max_item_chars,
            kind,
            path,
        )?);
    }
    Ok(out)
}

pub(super) fn validate_identity_anchor_bible(raw: &Value) -> Result<Value, ApiError> {
    let kind = DocumentKind::IdentityAnchorBible;
    let obj = raw
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "document", "객체가 필요해요."))?;
    check_strict_keys(obj, &["version", "anchors"], kind, "document")?;
    if obj.get("version").and_then(Value::as_i64) != Some(DOCUMENT_VERSION) {
        return Err(invalid_doc(
            kind,
            "document.version",
            "버전이 1이어야 해요.",
        ));
    }
    let anchors = obj
        .get("anchors")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 500)
        .ok_or_else(|| invalid_doc(kind, "document.anchors", "앵커 목록을 확인해 주세요."))?;
    let mut char_ids = HashSet::with_capacity(anchors.len());
    let mut handles = HashSet::with_capacity(anchors.len());
    let mut norm_anchors = Vec::with_capacity(anchors.len());
    for a in anchors {
        let a_obj = a
            .as_object()
            .ok_or_else(|| invalid_doc(kind, "document.anchors", "앵커 객체가 필요해요."))?;
        check_strict_keys(
            a_obj,
            &["characterId", "name", "handle", "fixed", "outfitVersions"],
            kind,
            "document.anchors",
        )?;
        let character_id = require_trimmed_str(
            a_obj.get("characterId"),
            1,
            160,
            kind,
            "document.anchors.characterId",
        )?;
        if !char_ids.insert(character_id.clone()) {
            return Err(invalid_doc(
                kind,
                "document.anchors",
                "정체성 앵커 캐릭터 식별자가 중복됐어요.",
            ));
        }
        let name = require_trimmed_str(a_obj.get("name"), 1, 120, kind, "document.anchors.name")?;
        let handle =
            require_trimmed_str(a_obj.get("handle"), 2, 80, kind, "document.anchors.handle")?;
        if !is_valid_handle(&handle) {
            return Err(invalid_doc(
                kind,
                "document.anchors.handle",
                "호출명은 @로 시작하는 영문·숫자 이름이어야 해요.",
            ));
        }
        if !handles.insert(handle.clone()) {
            return Err(invalid_doc(
                kind,
                "document.anchors",
                "정체성 앵커 호출명이 중복됐어요.",
            ));
        }
        let fixed = a_obj
            .get("fixed")
            .and_then(Value::as_object)
            .ok_or_else(|| {
                invalid_doc(kind, "document.anchors.fixed", "고정 특성 객체가 필요해요.")
            })?;
        check_strict_keys(
            fixed,
            &[
                "hairStyle",
                "hairColor",
                "eyes",
                "marks",
                "outfitCore",
                "palette",
                "build",
                "extra",
                "prohibitions",
            ],
            kind,
            "document.anchors.fixed",
        )?;
        let palette_arr = fixed
            .get("palette")
            .and_then(Value::as_array)
            .filter(|p| p.len() <= 32)
            .ok_or_else(|| {
                invalid_doc(
                    kind,
                    "document.anchors.fixed.palette",
                    "팔레트를 확인해 주세요.",
                )
            })?;
        let mut parts = HashSet::with_capacity(palette_arr.len());
        let mut norm_palette = Vec::with_capacity(palette_arr.len());
        for p in palette_arr {
            let p_obj = p.as_object().ok_or_else(|| {
                invalid_doc(
                    kind,
                    "document.anchors.fixed.palette",
                    "색상 항목이 필요해요.",
                )
            })?;
            check_strict_keys(
                p_obj,
                &["part", "code"],
                kind,
                "document.anchors.fixed.palette",
            )?;
            let part = require_trimmed_str(
                p_obj.get("part"),
                1,
                60,
                kind,
                "document.anchors.fixed.palette.part",
            )?;
            if !parts.insert(part.clone()) {
                return Err(invalid_doc(
                    kind,
                    "document.anchors.fixed.palette",
                    "색 팔레트 부위가 중복됐어요.",
                ));
            }
            let code = require_trimmed_str(
                p_obj.get("code"),
                1,
                80,
                kind,
                "document.anchors.fixed.palette.code",
            )?;
            if !is_valid_palette_code(&code) {
                return Err(invalid_doc(
                    kind,
                    "document.anchors.fixed.palette.code",
                    "색상 코드는 #RRGGBB 또는 oklch(...) 형식이어야 해요.",
                ));
            }
            norm_palette.push(json!({ "part": part, "code": code }));
        }
        norm_anchors.push(json!({
            "characterId": character_id,
            "name": name,
            "handle": handle,
            "fixed": {
                "hairStyle": require_raw_str(fixed.get("hairStyle"), 500, kind, "document.anchors.fixed.hairStyle")?,
                "hairColor": require_raw_str(fixed.get("hairColor"), 500, kind, "document.anchors.fixed.hairColor")?,
                "eyes": require_raw_str(fixed.get("eyes"), 500, kind, "document.anchors.fixed.eyes")?,
                "marks": validate_trait_list(fixed.get("marks"), 200, kind, "document.anchors.fixed.marks")?,
                "outfitCore": require_raw_str(fixed.get("outfitCore"), 500, kind, "document.anchors.fixed.outfitCore")?,
                "palette": norm_palette,
                "build": require_raw_str(fixed.get("build"), 500, kind, "document.anchors.fixed.build")?,
                "extra": validate_trait_list(fixed.get("extra"), 200, kind, "document.anchors.fixed.extra")?,
                "prohibitions": validate_trait_list(fixed.get("prohibitions"), 200, kind, "document.anchors.fixed.prohibitions")?,
            },
            "outfitVersions": validate_trait_list(a_obj.get("outfitVersions"), 120, kind, "document.anchors.outfitVersions")?,
        }));
    }
    Ok(json!({ "version": DOCUMENT_VERSION, "anchors": norm_anchors }))
}

fn doc_forbidden(msg: &str) -> ApiError {
    ApiError::new(
        403,
        json!({
            "statusCode": 403,
            "error": "Forbidden",
            "code": "project_document_forbidden",
            "message": msg,
        }),
    )
}

fn same_decision(a: &Value, b: &Value) -> bool {
    a.get("kind") == b.get("kind")
        && a.get("decidedBy") == b.get("decidedBy")
        && a.get("decidedAt") == b.get("decidedAt")
        && a.get("note") == b.get("note")
}

pub(super) fn sanitize_stage_pipeline_save(
    current: &Value,
    next: &Value,
    actor_id: &str,
    can_write_documents: bool,
    can_decide_review: bool,
    now_ms: u64,
) -> Result<Value, ApiError> {
    let mut sanitized = next.clone();
    let cur_stages = current
        .get("stages")
        .and_then(Value::as_object)
        .ok_or_else(|| doc_forbidden("단계 파이프라인 상태를 확인할 수 없어요."))?;
    let next_stages = sanitized
        .get_mut("stages")
        .and_then(Value::as_object_mut)
        .ok_or_else(|| doc_forbidden("단계 파이프라인 상태를 확인할 수 없어요."))?;

    for stage_id in STAGE_IDS {
        let cur = cur_stages
            .get(stage_id)
            .ok_or_else(|| doc_forbidden("단계 파이프라인 상태를 확인할 수 없어요."))?;
        let nxt = next_stages
            .get_mut(stage_id)
            .ok_or_else(|| doc_forbidden("단계 파이프라인 상태를 확인할 수 없어요."))?;
        let cur_dec = cur
            .get("decisions")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let nxt_dec = nxt
            .get("decisions")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let prefix_ok = nxt_dec.len() >= cur_dec.len()
            && cur_dec
                .iter()
                .zip(nxt_dec.iter())
                .all(|(a, b)| same_decision(a, b));
        if !prefix_ok {
            return Err(doc_forbidden("단계 결정 기록은 지우거나 고칠 수 없어요."));
        }
        let added = &nxt_dec[cur_dec.len()..];
        if added.len() > 1 {
            return Err(doc_forbidden("단계 결정은 한 번에 한 건만 남길 수 있어요."));
        }
        if added.len() == 1 && !can_decide_review {
            return Err(doc_forbidden(
                "승인·수정 요청 결정은 검토 권한이 있어야 해요.",
            ));
        }
        let cur_status = cur.get("status").and_then(Value::as_str).unwrap_or("");
        let nxt_status = nxt.get("status").and_then(Value::as_str).unwrap_or("");
        let decision = added.first();
        if let Some(d) = decision {
            if d.get("kind").and_then(Value::as_str) != Some(nxt_status) {
                return Err(doc_forbidden("단계 상태가 결정 내용과 달라요."));
            }
        }
        if matches!(nxt_status, "approved" | "changes-requested")
            && cur_status != nxt_status
            && decision.is_none()
        {
            return Err(doc_forbidden(
                "승인·수정 요청 상태는 결정 기록과 함께만 바꿀 수 있어요.",
            ));
        }
        let text_changed = nxt.get("text") != cur.get("text");
        if !can_write_documents {
            if text_changed
                || nxt.get("revision") != cur.get("revision")
                || nxt.get("stale") != cur.get("stale")
            {
                return Err(doc_forbidden("검토 역할은 단계 본문을 고칠 수 없어요."));
            }
            if decision.is_none() && nxt_status != cur_status {
                return Err(doc_forbidden(
                    "검토 역할은 결정 없이 단계 상태를 바꿀 수 없어요.",
                ));
            }
        } else if text_changed
            && matches!(nxt_status, "approved" | "changes-requested")
            && decision.is_none()
        {
            return Err(doc_forbidden(
                "본문을 고치면 승인 상태를 유지할 수 없어요. 초안으로 되돌려 주세요.",
            ));
        }
        if let Some(d) = decision.cloned() {
            let mut stamped = d;
            if let Some(obj) = stamped.as_object_mut() {
                obj.insert("decidedBy".into(), json!(actor_id));
                obj.insert("decidedAt".into(), json!(now_ms));
            }
            let mut merged = cur_dec.to_vec();
            merged.push(stamped);
            if let Some(nxt_obj) = nxt.as_object_mut() {
                nxt_obj.insert("decisions".into(), Value::Array(merged));
            }
        }
    }
    Ok(sanitized)
}

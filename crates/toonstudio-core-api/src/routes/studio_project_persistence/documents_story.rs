#![forbid(unsafe_code)]
//! 스토리 구조·장면 카드·단계 파이프라인 문서 검증.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

use super::documents::{
    check_strict_keys, invalid_doc, require_bool, require_int_range, require_raw_str,
    require_trimmed_str, DocumentKind, DOCUMENT_VERSION, STAGE_IDS,
};
use crate::security_middleware::ApiError;

pub(super) fn validate_story_structure_map(raw: &Value) -> Result<Value, ApiError> {
    let kind = DocumentKind::StoryStructureMap;
    let obj = raw
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "document", "객체가 필요해요."))?;
    check_strict_keys(obj, &["version", "nodes", "relations"], kind, "document")?;
    if obj.get("version").and_then(Value::as_i64) != Some(DOCUMENT_VERSION) {
        return Err(invalid_doc(
            kind,
            "document.version",
            "버전이 1이어야 해요.",
        ));
    }
    let nodes = obj
        .get("nodes")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 2_000)
        .ok_or_else(|| invalid_doc(kind, "document.nodes", "노드 배열을 확인해 주세요."))?;
    let relations = obj
        .get("relations")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 4_000)
        .ok_or_else(|| invalid_doc(kind, "document.relations", "연결 배열을 확인해 주세요."))?;

    let mut parent_of: HashMap<String, Option<String>> = HashMap::with_capacity(nodes.len());
    let mut norm_nodes = Vec::with_capacity(nodes.len());
    for node in nodes {
        let n = node
            .as_object()
            .ok_or_else(|| invalid_doc(kind, "document.nodes", "노드 객체가 필요해요."))?;
        check_strict_keys(
            n,
            &[
                "id",
                "parentId",
                "kind",
                "title",
                "memo",
                "status",
                "color",
                "x",
                "y",
                "collapsed",
            ],
            kind,
            "document.nodes",
        )?;
        let id = require_trimmed_str(n.get("id"), 1, 120, kind, "document.nodes.id")?;
        if parent_of.contains_key(&id) {
            return Err(invalid_doc(
                kind,
                "document.nodes",
                "구조 지도 노드 식별자가 중복됐어요.",
            ));
        }
        let parent_id = match n.get("parentId") {
            Some(Value::Null) => None,
            other => Some(require_trimmed_str(
                other,
                1,
                120,
                kind,
                "document.nodes.parentId",
            )?),
        };
        let n_kind = n.get("kind").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            n_kind,
            "work" | "episode" | "scene" | "character" | "place" | "memo"
        ) {
            return Err(invalid_doc(
                kind,
                "document.nodes.kind",
                "노드 종류를 확인해 주세요.",
            ));
        }
        let status = n.get("status").and_then(Value::as_str).unwrap_or("");
        if !matches!(status, "idea" | "draft" | "fixed") {
            return Err(invalid_doc(
                kind,
                "document.nodes.status",
                "노드 상태를 확인해 주세요.",
            ));
        }
        let color = n.get("color").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            color,
            "slate" | "rose" | "amber" | "emerald" | "sky" | "violet"
        ) {
            return Err(invalid_doc(
                kind,
                "document.nodes.color",
                "노드 색상을 확인해 주세요.",
            ));
        }
        let x = match n.get("x") {
            Some(Value::Null) => None,
            other => Some(require_int_range(
                other,
                -1_000_000,
                1_000_000,
                kind,
                "document.nodes.x",
            )?),
        };
        let y = match n.get("y") {
            Some(Value::Null) => None,
            other => Some(require_int_range(
                other,
                -1_000_000,
                1_000_000,
                kind,
                "document.nodes.y",
            )?),
        };
        parent_of.insert(id.clone(), parent_id.clone());
        norm_nodes.push(json!({
            "id": id,
            "parentId": parent_id,
            "kind": n_kind,
            "title": require_raw_str(n.get("title"), 120, kind, "document.nodes.title")?,
            "memo": require_raw_str(n.get("memo"), 2_000, kind, "document.nodes.memo")?,
            "status": status,
            "color": color,
            "x": x,
            "y": y,
            "collapsed": require_bool(n.get("collapsed"), kind, "document.nodes.collapsed")?,
        }));
    }
    for (id, parent_opt) in &parent_of {
        let Some(mut cursor) = parent_opt.as_deref() else {
            continue;
        };
        if cursor == id || !parent_of.contains_key(cursor) {
            return Err(invalid_doc(
                kind,
                "document.nodes",
                "구조 지도 노드의 부모를 찾을 수 없어요.",
            ));
        }
        let mut visited: HashSet<&str> = HashSet::from([id.as_str()]);
        while let Some(next_opt) = parent_of.get(cursor) {
            if !visited.insert(cursor) {
                return Err(invalid_doc(
                    kind,
                    "document.nodes",
                    "구조 지도 노드 부모가 순환해요.",
                ));
            }
            match next_opt.as_deref() {
                Some(p) => cursor = p,
                None => break,
            }
        }
    }

    let mut rel_ids = HashSet::with_capacity(relations.len());
    let mut rel_pairs = HashSet::with_capacity(relations.len());
    let mut norm_rels = Vec::with_capacity(relations.len());
    for rel in relations {
        let r = rel
            .as_object()
            .ok_or_else(|| invalid_doc(kind, "document.relations", "연결 객체가 필요해요."))?;
        check_strict_keys(
            r,
            &["id", "fromId", "toId", "label"],
            kind,
            "document.relations",
        )?;
        let id = require_trimmed_str(r.get("id"), 1, 120, kind, "document.relations.id")?;
        if !rel_ids.insert(id.clone()) {
            return Err(invalid_doc(
                kind,
                "document.relations",
                "구조 지도 연결 식별자가 중복됐어요.",
            ));
        }
        let from_id =
            require_trimmed_str(r.get("fromId"), 1, 120, kind, "document.relations.fromId")?;
        let to_id = require_trimmed_str(r.get("toId"), 1, 120, kind, "document.relations.toId")?;
        let label = require_raw_str(r.get("label"), 60, kind, "document.relations.label")?;
        if from_id == to_id || !parent_of.contains_key(&from_id) || !parent_of.contains_key(&to_id)
        {
            return Err(invalid_doc(
                kind,
                "document.relations",
                "구조 지도 연결의 양끝 노드를 찾을 수 없어요.",
            ));
        }
        if !rel_pairs.insert((from_id.clone(), to_id.clone())) {
            return Err(invalid_doc(
                kind,
                "document.relations",
                "같은 노드 쌍을 두 번 연결할 수 없어요.",
            ));
        }
        norm_rels.push(json!({ "id": id, "fromId": from_id, "toId": to_id, "label": label }));
    }
    Ok(json!({ "version": DOCUMENT_VERSION, "nodes": norm_nodes, "relations": norm_rels }))
}

pub(super) fn validate_scene_cards(raw: &Value) -> Result<Value, ApiError> {
    let kind = DocumentKind::SceneCards;
    let obj = raw
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "document", "객체가 필요해요."))?;
    check_strict_keys(obj, &["version", "cards"], kind, "document")?;
    if obj.get("version").and_then(Value::as_i64) != Some(DOCUMENT_VERSION) {
        return Err(invalid_doc(
            kind,
            "document.version",
            "버전이 1이어야 해요.",
        ));
    }
    let cards = obj
        .get("cards")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 1_000)
        .ok_or_else(|| invalid_doc(kind, "document.cards", "장면 카드 배열을 확인해 주세요."))?;

    let mut card_ids = HashSet::with_capacity(cards.len());
    let mut beats = HashSet::new();
    let mut norm_cards = Vec::with_capacity(cards.len());
    for (idx, card) in cards.iter().enumerate() {
        let c = card
            .as_object()
            .ok_or_else(|| invalid_doc(kind, "document.cards", "장면 카드 객체가 필요해요."))?;
        check_strict_keys(
            c,
            &[
                "id",
                "templateId",
                "beatKey",
                "order",
                "sceneNumber",
                "title",
                "guide",
                "goal",
                "conflict",
                "turn",
                "characterIds",
                "locationId",
                "episodeId",
                "position",
            ],
            kind,
            "document.cards",
        )?;
        let id = require_trimmed_str(c.get("id"), 1, 160, kind, "document.cards.id")?;
        if !card_ids.insert(id.clone()) {
            return Err(invalid_doc(
                kind,
                "document.cards",
                "장면 카드 식별자가 중복됐어요.",
            ));
        }
        let template_id = match c.get("templateId") {
            Some(Value::Null) => None,
            other => Some(require_trimmed_str(
                other,
                1,
                120,
                kind,
                "document.cards.templateId",
            )?),
        };
        let beat_key = match c.get("beatKey") {
            Some(Value::Null) => None,
            other => Some(require_trimmed_str(
                other,
                1,
                120,
                kind,
                "document.cards.beatKey",
            )?),
        };
        if template_id.is_none() != beat_key.is_none() {
            return Err(invalid_doc(
                kind,
                "document.cards",
                "템플릿 장면 카드는 템플릿과 비트를 함께 가져야 해요.",
            ));
        }
        if let (Some(t), Some(b)) = (&template_id, &beat_key) {
            if !beats.insert((t.clone(), b.clone())) {
                return Err(invalid_doc(
                    kind,
                    "document.cards",
                    "같은 템플릿 비트의 장면 카드가 중복됐어요.",
                ));
            }
        }
        let order = require_int_range(c.get("order"), 0, 1_000, kind, "document.cards.order")?;
        let scene_number = require_int_range(
            c.get("sceneNumber"),
            1,
            1_001,
            kind,
            "document.cards.sceneNumber",
        )?;
        if order != idx as i64 || scene_number != (idx as i64) + 1 {
            return Err(invalid_doc(
                kind,
                "document.cards",
                "장면 카드 순서와 장면 번호는 0/1부터 연속이어야 해요.",
            ));
        }
        let raw_chars = c
            .get("characterIds")
            .and_then(Value::as_array)
            .filter(|a| a.len() <= 50)
            .ok_or_else(|| {
                invalid_doc(
                    kind,
                    "document.cards.characterIds",
                    "등장인물 목록을 확인해 주세요.",
                )
            })?;
        let mut char_set = HashSet::with_capacity(raw_chars.len());
        let mut char_ids = Vec::with_capacity(raw_chars.len());
        for ch in raw_chars {
            let cid = require_trimmed_str(Some(ch), 1, 160, kind, "document.cards.characterIds")?;
            if !char_set.insert(cid.clone()) {
                return Err(invalid_doc(
                    kind,
                    "document.cards.characterIds",
                    "장면 카드 등장인물이 중복됐어요.",
                ));
            }
            char_ids.push(cid);
        }
        let location_id = match c.get("locationId") {
            Some(Value::Null) => None,
            other => Some(require_trimmed_str(
                other,
                1,
                160,
                kind,
                "document.cards.locationId",
            )?),
        };
        let episode_id = match c.get("episodeId") {
            Some(Value::Null) => None,
            other => Some(require_trimmed_str(
                other,
                1,
                160,
                kind,
                "document.cards.episodeId",
            )?),
        };
        let position = match c.get("position") {
            Some(Value::Null) => None,
            Some(v) => Some(
                v.as_f64()
                    .filter(|n| n.is_finite() && (0.0..=1.0).contains(n))
                    .ok_or_else(|| {
                        invalid_doc(
                            kind,
                            "document.cards.position",
                            "위치는 0..=1 숫자여야 해요.",
                        )
                    })?,
            ),
            None => {
                return Err(invalid_doc(
                    kind,
                    "document.cards.position",
                    "위치 필드가 필요해요.",
                ))
            }
        };
        norm_cards.push(json!({
            "id": id,
            "templateId": template_id,
            "beatKey": beat_key,
            "order": order,
            "sceneNumber": scene_number,
            "title": require_raw_str(c.get("title"), 200, kind, "document.cards.title")?,
            "guide": require_raw_str(c.get("guide"), 1_000, kind, "document.cards.guide")?,
            "goal": require_raw_str(c.get("goal"), 2_000, kind, "document.cards.goal")?,
            "conflict": require_raw_str(c.get("conflict"), 2_000, kind, "document.cards.conflict")?,
            "turn": require_raw_str(c.get("turn"), 2_000, kind, "document.cards.turn")?,
            "characterIds": char_ids,
            "locationId": location_id,
            "episodeId": episode_id,
            "position": position,
        }));
    }
    Ok(json!({ "version": DOCUMENT_VERSION, "cards": norm_cards }))
}

fn stage_max_text_len(stage_id: &str) -> usize {
    match stage_id {
        "keywords" => 500,
        "logline" => 200,
        "synopsis" => 2_000,
        "treatment" => 8_000,
        "scenario" => 12_000,
        _ => 0,
    }
}

pub(super) fn validate_story_stage_pipeline(raw: &Value) -> Result<Value, ApiError> {
    let kind = DocumentKind::StoryStagePipeline;
    let obj = raw
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "document", "객체가 필요해요."))?;
    check_strict_keys(obj, &["version", "workId", "stages"], kind, "document")?;
    if obj.get("version").and_then(Value::as_i64) != Some(DOCUMENT_VERSION) {
        return Err(invalid_doc(
            kind,
            "document.version",
            "버전이 1이어야 해요.",
        ));
    }
    let work_id = require_trimmed_str(obj.get("workId"), 1, 160, kind, "document.workId")?;
    let stages_obj = obj
        .get("stages")
        .and_then(Value::as_object)
        .ok_or_else(|| invalid_doc(kind, "document.stages", "단계 객체가 필요해요."))?;
    check_strict_keys(stages_obj, &STAGE_IDS, kind, "document.stages")?;

    let mut norm_stages = Map::new();
    let mut prev_status: Option<String> = None;
    for stage_id in STAGE_IDS {
        let s = stages_obj
            .get(stage_id)
            .and_then(Value::as_object)
            .ok_or_else(|| invalid_doc(kind, "document.stages", "모든 단계가 필요해요."))?;
        check_strict_keys(
            s,
            &[
                "stageId",
                "status",
                "text",
                "revision",
                "stale",
                "updatedAt",
                "decisions",
            ],
            kind,
            "document.stages",
        )?;
        if s.get("stageId").and_then(Value::as_str) != Some(stage_id) {
            return Err(invalid_doc(
                kind,
                "document.stages",
                "stageId가 일치하지 않아요.",
            ));
        }
        let status = s.get("status").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            status,
            "empty" | "draft" | "in-review" | "approved" | "changes-requested"
        ) {
            return Err(invalid_doc(
                kind,
                "document.stages",
                "단계 상태가 올바르지 않아요.",
            ));
        }
        let text = require_raw_str(
            s.get("text"),
            stage_max_text_len(stage_id),
            kind,
            "document.stages.text",
        )?;
        if (status == "empty" && !text.is_empty()) || (status != "empty" && text.trim().is_empty())
        {
            return Err(invalid_doc(
                kind,
                "document.stages.text",
                "단계 상태와 본문 여부가 일치하지 않아요.",
            ));
        }
        let revision = require_int_range(
            s.get("revision"),
            0,
            1_000_000,
            kind,
            "document.stages.revision",
        )?;
        let stale = require_bool(s.get("stale"), kind, "document.stages.stale")?;
        let updated_at = require_int_range(
            s.get("updatedAt"),
            0,
            i64::MAX,
            kind,
            "document.stages.updatedAt",
        )?;
        let decisions = s
            .get("decisions")
            .and_then(Value::as_array)
            .filter(|a| a.len() <= 500)
            .ok_or_else(|| {
                invalid_doc(
                    kind,
                    "document.stages.decisions",
                    "결정 목록을 확인해 주세요.",
                )
            })?;
        let mut norm_decisions = Vec::with_capacity(decisions.len());
        for d in decisions {
            let d_obj = d.as_object().ok_or_else(|| {
                invalid_doc(kind, "document.stages.decisions", "결정 객체가 필요해요.")
            })?;
            check_strict_keys(
                d_obj,
                &["kind", "decidedBy", "decidedAt", "note"],
                kind,
                "document.stages.decisions",
            )?;
            let d_kind = d_obj.get("kind").and_then(Value::as_str).unwrap_or("");
            if !matches!(d_kind, "approved" | "changes-requested") {
                return Err(invalid_doc(
                    kind,
                    "document.stages.decisions.kind",
                    "결정 종류를 확인해 주세요.",
                ));
            }
            let decided_by = require_trimmed_str(
                d_obj.get("decidedBy"),
                1,
                160,
                kind,
                "document.stages.decisions.decidedBy",
            )?;
            let decided_at = require_int_range(
                d_obj.get("decidedAt"),
                0,
                i64::MAX,
                kind,
                "document.stages.decisions.decidedAt",
            )?;
            let note = require_raw_str(
                d_obj.get("note"),
                2_000,
                kind,
                "document.stages.decisions.note",
            )?;
            if d_kind == "changes-requested" && note.trim().is_empty() {
                return Err(invalid_doc(
                    kind,
                    "document.stages.decisions.note",
                    "수정 요청에는 사유가 필요해요.",
                ));
            }
            norm_decisions.push(json!({ "kind": d_kind, "decidedBy": decided_by, "decidedAt": decided_at, "note": note }));
        }
        if prev_status
            .as_deref()
            .is_some_and(|prev| status != "empty" && prev != "approved" && !stale)
        {
            return Err(invalid_doc(
                kind,
                "document.stages",
                "앞 단계가 승인되기 전에는 다음 단계를 쓸 수 없어요.",
            ));
        }
        prev_status = Some(status.to_string());
        norm_stages.insert(
            stage_id.to_string(),
            json!({
                "stageId": stage_id,
                "status": status,
                "text": text,
                "revision": revision,
                "stale": stale,
                "updatedAt": updated_at,
                "decisions": norm_decisions,
            }),
        );
    }
    Ok(json!({ "version": DOCUMENT_VERSION, "workId": work_id, "stages": norm_stages }))
}

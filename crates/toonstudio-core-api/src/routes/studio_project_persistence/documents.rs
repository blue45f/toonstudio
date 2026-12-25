#![forbid(unsafe_code)]
//! 5종 프로젝트 기획·생성 문서의 공통 타입, 초기 문서 및 기획 3종 문서 검증.

use serde_json::{json, Map, Value};

use super::creation_docs::{validate_candidate_decisions, validate_identity_anchor_bible};
use crate::security_middleware::ApiError;

pub(super) const DOCUMENT_VERSION: i64 = 1;
pub(super) const DOCUMENT_MAX_BYTES: usize = 2 * 1024 * 1024;
pub(super) const MAX_BASE_REVISION: i64 = 2_147_483_646;

pub(super) const STAGE_IDS: [&str; 5] =
    ["keywords", "logline", "synopsis", "treatment", "scenario"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum DocumentKind {
    StoryStructureMap,
    SceneCards,
    StoryStagePipeline,
    CandidateDecisions,
    IdentityAnchorBible,
}

impl DocumentKind {
    pub(super) fn from_segment(seg: &str) -> Option<Self> {
        match seg {
            "story-structure-map" => Some(Self::StoryStructureMap),
            "scene-cards" => Some(Self::SceneCards),
            "story-stage-pipeline" => Some(Self::StoryStagePipeline),
            "candidate-decisions" => Some(Self::CandidateDecisions),
            "identity-anchor-bible" => Some(Self::IdentityAnchorBible),
            _ => None,
        }
    }

    pub(super) const fn as_str(self) -> &'static str {
        match self {
            Self::StoryStructureMap => "story-structure-map",
            Self::SceneCards => "scene-cards",
            Self::StoryStagePipeline => "story-stage-pipeline",
            Self::CandidateDecisions => "candidate-decisions",
            Self::IdentityAnchorBible => "identity-anchor-bible",
        }
    }

    pub(super) const fn label_ko(self) -> &'static str {
        match self {
            Self::StoryStructureMap => "구조 지도",
            Self::SceneCards => "장면 카드",
            Self::StoryStagePipeline => "단계 파이프라인",
            Self::CandidateDecisions => "후보 결정",
            Self::IdentityAnchorBible => "정체성 앵커 바이블",
        }
    }
}

pub(super) fn has_control_chars(s: &str) -> bool {
    s.chars().any(|c| {
        let cp = u32::from(c);
        cp <= 31 || (127..=159).contains(&cp)
    })
}

pub(super) fn validate_trimmed_id(raw: &str, max_chars: usize) -> Option<String> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if count == 0 || count > max_chars || has_control_chars(trimmed) {
        return None;
    }
    Some(trimmed.to_string())
}

pub(super) fn empty_document(kind: DocumentKind, project_id: &str) -> Value {
    match kind {
        DocumentKind::StoryStructureMap => {
            json!({ "version": DOCUMENT_VERSION, "nodes": [], "relations": [] })
        }
        DocumentKind::SceneCards => json!({ "version": DOCUMENT_VERSION, "cards": [] }),
        DocumentKind::StoryStagePipeline => {
            let mut stages = Map::new();
            for stage_id in STAGE_IDS {
                stages.insert(
                    stage_id.to_string(),
                    json!({
                        "stageId": stage_id,
                        "status": "empty",
                        "text": "",
                        "revision": 0,
                        "stale": false,
                        "updatedAt": 0,
                        "decisions": [],
                    }),
                );
            }
            json!({
                "version": DOCUMENT_VERSION,
                "workId": project_id,
                "stages": stages,
            })
        }
        DocumentKind::CandidateDecisions => json!({ "version": DOCUMENT_VERSION, "groups": [] }),
        DocumentKind::IdentityAnchorBible => json!({ "version": DOCUMENT_VERSION, "anchors": [] }),
    }
}

pub(super) struct SaveEnvelope {
    pub(super) expected_owner_id: String,
    pub(super) base_revision: i64,
    pub(super) document: Value,
}

pub(super) fn invalid_doc(kind: DocumentKind, path: &str, msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "invalid_project_document",
            "message": format!("{} 문서 형식을 확인해 주세요.", kind.label_ko()),
            "issues": [{ "path": path, "message": msg }],
        }),
    )
}

pub(super) fn check_strict_keys(
    obj: &Map<String, Value>,
    allowed: &[&str],
    kind: DocumentKind,
    path: &str,
) -> Result<(), ApiError> {
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(invalid_doc(
            kind,
            path,
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    Ok(())
}

pub(super) fn require_trimmed_str(
    val: Option<&Value>,
    min_chars: usize,
    max_chars: usize,
    kind: DocumentKind,
    path: &str,
) -> Result<String, ApiError> {
    let raw = val
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_doc(kind, path, "문자열이 필요해요."))?;
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len < min_chars || len > max_chars {
        return Err(invalid_doc(kind, path, "문자열 길이가 범위를 벗어났어요."));
    }
    Ok(trimmed.to_string())
}

pub(super) fn require_raw_str(
    val: Option<&Value>,
    max_chars: usize,
    kind: DocumentKind,
    path: &str,
) -> Result<String, ApiError> {
    let raw = val
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_doc(kind, path, "문자열이 필요해요."))?;
    if raw.chars().count() > max_chars {
        return Err(invalid_doc(kind, path, "문자열 길이가 제한을 초과했어요."));
    }
    Ok(raw.to_string())
}

pub(super) fn require_int_range(
    val: Option<&Value>,
    min: i64,
    max: i64,
    kind: DocumentKind,
    path: &str,
) -> Result<i64, ApiError> {
    let v = val
        .and_then(Value::as_i64)
        .ok_or_else(|| invalid_doc(kind, path, "정수가 필요해요."))?;
    if v < min || v > max {
        return Err(invalid_doc(kind, path, "정수 범위를 벗어났어요."));
    }
    Ok(v)
}

pub(super) fn require_bool(
    val: Option<&Value>,
    kind: DocumentKind,
    path: &str,
) -> Result<bool, ApiError> {
    val.and_then(Value::as_bool)
        .ok_or_else(|| invalid_doc(kind, path, "불리언 값이 필요해요."))
}

pub(super) fn validate_save_envelope(
    kind: DocumentKind,
    body: &[u8],
) -> Result<SaveEnvelope, ApiError> {
    let parsed: Value = serde_json::from_slice(body)
        .map_err(|_| invalid_doc(kind, "", "JSON 형식이 올바르지 않아요."))?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| invalid_doc(kind, "", "객체 형식이 필요해요."))?;
    check_strict_keys(
        obj,
        &["expectedOwnerId", "baseRevision", "document"],
        kind,
        "",
    )?;
    let expected_owner_id =
        require_trimmed_str(obj.get("expectedOwnerId"), 1, 160, kind, "expectedOwnerId")?;
    let base_revision = require_int_range(
        obj.get("baseRevision"),
        0,
        MAX_BASE_REVISION,
        kind,
        "baseRevision",
    )?;
    let raw_doc = obj
        .get("document")
        .ok_or_else(|| invalid_doc(kind, "document", "문서 본문이 필요해요."))?;
    let serialized_len = serde_json::to_vec(raw_doc)
        .map(|b| b.len())
        .unwrap_or(usize::MAX);
    if serialized_len > DOCUMENT_MAX_BYTES {
        return Err(invalid_doc(
            kind,
            "document",
            &format!("{} 문서는 2 MiB 이하로 저장할 수 있어요.", kind.label_ko()),
        ));
    }
    let document = match kind {
        DocumentKind::StoryStructureMap => validate_story_structure_map(raw_doc)?,
        DocumentKind::SceneCards => validate_scene_cards(raw_doc)?,
        DocumentKind::StoryStagePipeline => validate_story_stage_pipeline(raw_doc)?,
        DocumentKind::CandidateDecisions => validate_candidate_decisions(raw_doc)?,
        DocumentKind::IdentityAnchorBible => validate_identity_anchor_bible(raw_doc)?,
    };
    Ok(SaveEnvelope {
        expected_owner_id,
        base_revision,
        document,
    })
}

pub(super) use super::documents_story::{
    validate_scene_cards, validate_story_stage_pipeline, validate_story_structure_map,
};

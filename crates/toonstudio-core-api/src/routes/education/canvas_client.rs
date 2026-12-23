#![forbid(unsafe_code)]
//! Canvas API 토큰 AES-256-GCM 봉투, 피드백 포맷·해시 및 외부 HTTP `PUT` 클라이언트.

use bytes::Bytes;
use serde::Serialize;
use serde_json::{json, Value};

use crate::aes_gcm::{aes256_gcm_decrypt, aes256_gcm_encrypt};
use crate::crypto::{base64url_decode, base64url_encode, random_bytes, sha256_hex};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::security_middleware::ApiError;

use super::model::{CanvasRubricMappingRecord, RubricScores};
use super::policy::{
    base64_std_decode, encode_form_urlencoded, format_clean_f64, is_canvas_base_url,
    is_canvas_criterion_id, is_canvas_id, is_canvas_rubric_points_possible, rubric_axis_label_ko,
    utf16_len, CANVAS_RUBRIC_POINTS_MAX, RUBRIC_AXES,
};
use super::service_unavailable;

const CANVAS_ENCRYPTION_ENV: &str = "EDUCATION_CANVAS_ENCRYPTION_KEY";
const CANVAS_COMMENT_MAX_LENGTH: usize = 4_000;
const CANVAS_FETCH_TIMEOUT_MS: u64 = 10_000;
const CANVAS_MAX_RESPONSE_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub(super) struct CanvasRubricAssessmentEntry {
    pub criterion_id: String,
    pub points: f64,
    pub comment: String,
}

#[derive(Debug, Clone)]
pub(super) struct CanvasClientError {
    pub code: &'static str,
    pub message: String,
}

pub(super) struct PreparedCanvasDelivery {
    pub grade_id: String,
    pub submission_id: String,
    pub canvas_base_url: String,
    pub api_token_encrypted: String,
    pub canvas_course_id: String,
    pub canvas_assignment_id: String,
    pub canvas_user_id: String,
    pub text_comment: String,
    pub rubric_assessment: Vec<CanvasRubricAssessmentEntry>,
    pub feedback_hash: String,
}

pub(super) fn resolve_canvas_encryption_key_with_env<F: Fn(&str) -> Option<String>>(
    get_env: &F,
) -> Result<[u8; 32], ApiError> {
    let raw = get_env(CANVAS_ENCRYPTION_ENV);
    let key = raw
        .as_deref()
        .and_then(base64_std_decode)
        .and_then(|bytes| <[u8; 32]>::try_from(bytes).ok());
    key.ok_or_else(|| {
        service_unavailable(
            "Canvas 암호화 키(EDUCATION_CANVAS_ENCRYPTION_KEY)가 설정되지 않았어요.",
        )
    })
}

pub(super) fn encrypt_canvas_token(token: &str, key: &[u8; 32]) -> Result<String, ApiError> {
    let iv_vec = random_bytes(12)
        .map_err(|_| service_unavailable("암호화 난수 생성에 실패했어요."))?;
    let iv: [u8; 12] = iv_vec
        .try_into()
        .map_err(|_| service_unavailable("암호화 초기화 벡터 생성에 실패했어요."))?;
    let plain = serde_json::to_vec(&json!({ "apiToken": token }))
        .map_err(|_| service_unavailable("Canvas 토큰 직렬화에 실패했어요."))?;
    let (ct, tag) = aes256_gcm_encrypt(key, &iv, &[], &plain);
    Ok(format!(
        "v1.{}.{}.{}",
        base64url_encode(&iv),
        base64url_encode(&tag),
        base64url_encode(&ct),
    ))
}

pub(super) fn decrypt_canvas_token(envelope: &str, key: &[u8; 32]) -> Result<String, &'static str> {
    let parts: Vec<&str> = envelope.split('.').collect();
    if parts.len() != 4
        || parts[0] != "v1"
        || parts[1].is_empty()
        || parts[2].is_empty()
        || parts[3].is_empty()
    {
        return Err("invalid education canvas token envelope");
    }
    let iv: [u8; 12] = base64url_decode(parts[1])
        .and_then(|b| b.try_into().ok())
        .ok_or("invalid education canvas token envelope")?;
    let tag: [u8; 16] = base64url_decode(parts[2])
        .and_then(|b| b.try_into().ok())
        .ok_or("invalid education canvas token envelope")?;
    let ct = base64url_decode(parts[3]).ok_or("invalid education canvas token envelope")?;
    let plain = aes256_gcm_decrypt(key, &iv, &[], &ct, &tag)
        .ok_or("invalid education canvas token envelope")?;
    let parsed: Value =
        serde_json::from_slice(&plain).map_err(|_| "invalid education canvas token payload")?;
    parsed
        .as_object()
        .and_then(|m| m.get("apiToken"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or("invalid education canvas token payload")
}

pub(super) fn format_canvas_feedback_comment(
    scores: &RubricScores,
    total_score: u8,
    grade: &str,
    feedback: &str,
) -> String {
    let axis_parts: Vec<String> = RUBRIC_AXES
        .iter()
        .map(|axis| format!("{} {}/5", rubric_axis_label_ko(axis), scores.score_for(axis)))
        .collect();
    let mut lines = vec![
        format!("[ToonStudio 피드백] 등급 {grade} · 합계 {total_score}/25점"),
        axis_parts.join(" · "),
    ];
    let trimmed = feedback.trim();
    if !trimmed.is_empty() {
        lines.push(trimmed.to_string());
    }
    lines.join("\n")
}

pub(super) fn build_canvas_rubric_assessment(
    scores: &RubricScores,
    mappings: &[CanvasRubricMappingRecord],
) -> Vec<CanvasRubricAssessmentEntry> {
    RUBRIC_AXES
        .iter()
        .filter_map(|&axis| {
            let mapping = mappings.iter().find(|m| m.axis == axis)?;
            if !is_canvas_criterion_id(&mapping.criterion_id)
                || !is_canvas_rubric_points_possible(mapping.points_possible)
            {
                return None;
            }
            let score = scores.score_for(axis);
            let points = ((f64::from(score) / 5.0) * mapping.points_possible * 10.0).round() / 10.0;
            Some(CanvasRubricAssessmentEntry {
                criterion_id: mapping.criterion_id.clone(),
                points,
                comment: format!("{} {score}/5", rubric_axis_label_ko(axis)),
            })
        })
        .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CanonicalCanvasFeedbackHash<'a> {
    axes: Vec<(&'static str, u8)>,
    total_score: u8,
    grade: &'a str,
    feedback: &'a str,
    rubric_assessment: Vec<(&'a str, Value)>,
}

pub(super) fn hash_canvas_feedback_content(
    scores: &RubricScores,
    total_score: u8,
    grade: &str,
    feedback: &str,
    rubric_assessment: &[CanvasRubricAssessmentEntry],
) -> String {
    let axes = RUBRIC_AXES
        .iter()
        .map(|&axis| (axis, scores.score_for(axis)))
        .collect();
    let assessment = rubric_assessment
        .iter()
        .map(|entry| {
            let num = if entry.points.fract() == 0.0 && entry.points.abs() < 1e15 {
                json!(entry.points as i64)
            } else {
                json!(entry.points)
            };
            (entry.criterion_id.as_str(), num)
        })
        .collect();
    let canonical = CanonicalCanvasFeedbackHash {
        axes,
        total_score,
        grade,
        feedback,
        rubric_assessment: assessment,
    };
    let serialized = serde_json::to_vec(&canonical).unwrap_or_default();
    sha256_hex(&serialized)
}

fn extract_canvas_comment_id(payload: &Value) -> Option<String> {
    let comments = payload
        .as_object()?
        .get("submission_comments")?
        .as_array()?;
    let last = comments.last()?.as_object()?;
    match last.get("id")? {
        Value::Number(n) => n.as_i64().map(|v| v.to_string()),
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        _ => None,
    }
}

pub(super) fn send_canvas_submission_comment(
    outbound: &dyn OutboundHttpClient,
    prepared: &PreparedCanvasDelivery,
    api_token: &str,
) -> Result<Option<String>, CanvasClientError> {
    if !is_canvas_base_url(&prepared.canvas_base_url) {
        return Err(CanvasClientError {
            code: "canvas_invalid_base_url",
            message: "Canvas 주소가 올바르지 않아요.".into(),
        });
    }
    if !is_canvas_id(&prepared.canvas_course_id)
        || !is_canvas_id(&prepared.canvas_assignment_id)
        || !is_canvas_id(&prepared.canvas_user_id)
    {
        return Err(CanvasClientError {
            code: "canvas_invalid_id",
            message: "Canvas 과정·과제·사용자 식별자는 숫자여야 해요.".into(),
        });
    }
    if api_token.is_empty() || utf16_len(api_token) > 1024 {
        return Err(CanvasClientError {
            code: "canvas_invalid_token",
            message: "Canvas API 토큰이 올바르지 않아요.".into(),
        });
    }
    let text_comment = prepared.text_comment.trim();
    if text_comment.is_empty() || utf16_len(text_comment) > CANVAS_COMMENT_MAX_LENGTH {
        return Err(CanvasClientError {
            code: "canvas_invalid_comment",
            message: "Canvas에 보낼 피드백이 비어 있거나 너무 길어요.".into(),
        });
    }
    for entry in &prepared.rubric_assessment {
        if !is_canvas_criterion_id(&entry.criterion_id)
            || !entry.points.is_finite()
            || entry.points < 0.0
            || entry.points > CANVAS_RUBRIC_POINTS_MAX
            || entry.comment.trim().is_empty()
            || utf16_len(&entry.comment) > CANVAS_COMMENT_MAX_LENGTH
        {
            return Err(CanvasClientError {
                code: "canvas_invalid_rubric_assessment",
                message: "Canvas 루브릭 평가가 올바르지 않아요.".into(),
            });
        }
    }
    let url = format!(
        "{}/api/v1/courses/{}/assignments/{}/submissions/{}",
        prepared.canvas_base_url,
        prepared.canvas_course_id,
        prepared.canvas_assignment_id,
        prepared.canvas_user_id
    );
    let mut owned_pairs: Vec<(String, String)> = vec![
        ("comment[text_comment]".into(), text_comment.to_string()),
        ("comment[group_comment]".into(), "false".into()),
    ];
    for entry in &prepared.rubric_assessment {
        owned_pairs.push((
            format!("rubric_assessment[{}][points]", entry.criterion_id),
            format_clean_f64(entry.points),
        ));
        owned_pairs.push((
            format!("rubric_assessment[{}][comments]", entry.criterion_id),
            entry.comment.clone(),
        ));
    }
    let pair_refs: Vec<(&str, String)> = owned_pairs
        .iter()
        .map(|(k, v)| (k.as_str(), v.clone()))
        .collect();
    let form_body = encode_form_urlencoded(&pair_refs);
    let res = outbound
        .execute(&OutboundRequest {
            method: "PUT".into(),
            url,
            headers: vec![
                ("Authorization".into(), format!("Bearer {api_token}")),
                (
                    "Content-Type".into(),
                    "application/x-www-form-urlencoded".into(),
                ),
            ],
            body: Some(Bytes::from(form_body)),
            timeout_ms: CANVAS_FETCH_TIMEOUT_MS,
            max_response_bytes: CANVAS_MAX_RESPONSE_BYTES,
        })
        .map_err(|_| CanvasClientError {
            code: "canvas_unreachable",
            message: "Canvas에 연결하지 못했어요.".into(),
        })?;
    if !(200..300).contains(&res.status) {
        return Err(CanvasClientError {
            code: "canvas_error",
            message: format!("Canvas가 요청을 거절했어요. (HTTP {})", res.status),
        });
    }
    let parsed: Value = serde_json::from_slice(&res.body).map_err(|_| CanvasClientError {
        code: "canvas_error",
        message: "Canvas 응답을 읽지 못했어요.".into(),
    })?;
    Ok(extract_canvas_comment_id(&parsed))
}

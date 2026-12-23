#![forbid(unsafe_code)]
//! 개인 작업 보드(`cloud-workboard`) 엄격 스키마·근거·전이 검증기.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};
use url::Url;

use crate::crypto::parse_iso8601_ms;
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

pub(super) const CLOUD_WORKBOARD_BOARD_ID: &str = "cloud-workboard-v1";
pub(super) const CLOUD_WORKBOARD_JSON_LIMIT: usize = 1_500_000;
pub(super) const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;
const CLOCK_SKEW_MS: i64 = 5 * 60 * 1_000;
const FRESHNESS_MS: i64 = 24 * 60 * 60 * 1_000;

const CW_STAGES: &[&str] = &[
    "미확인", "진행 중", "검토 필요", "승인 대기", "검증 완료", "main 머지 완료",
];
const CW_ACTIONS: &[&str] = &[
    "조사·검토", "코드 수정", "main 병합", "외부 배포", "계정·인프라 변경",
    "운영 데이터 변경", "브랜치 삭제", "변경 사항 폐기", "완료 이력",
];
const CW_PRIORITIES: &[&str] = &["높음", "보통", "낮음"];
const CW_SIGNALS: &[&str] = &["미확인", "감지", "미감지"];
const CW_CI: &[&str] = &["미확인", "대기·실행 중", "통과", "실패", "일부 실패", "취소", "건너뜀"];
const CW_OPS: &[&str] = &["미확인", "승인 대기", "진행 중", "성공 이력", "현재 확인", "실패", "해당 없음"];
const CW_MAIN: &[&str] = &["미확인", "미포함 확인", "병합 이력 포함", "현재 내용 확인"];
const CW_PR_STATES: &[&str] = &["미확인", "열림", "닫힘", "병합됨"];
const CW_EVIDENCE_KINDS: &[&str] = &["GitHub", "로컬 조사", "운영 기록", "사용자 기록", "과거 대화"];
const CW_CHECK_PHASES: &[&str] = &["pre", "post", "deploy", "migration", "cleanup"];
const CW_CHECK_STATES: &[&str] = &["미확인", "통과", "실패", "해당 없음"];

pub(super) struct ParsedCloudWorkboardSave {
    pub board: Value,
    pub expected_revision: u64,
    pub mutation_id: String,
    pub import_history: Option<bool>,
    pub task_count: usize,
}

pub(super) fn empty_cloud_workboard() -> Value {
    json!({
        "schemaVersion": 1,
        "snapshotAt": "",
        "tasks": [],
        "audit": [],
    })
}

fn cw_invalid(msg: &str) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "cloud_workboard_invalid",
            "message": msg,
        }),
    )
}

pub(super) fn safe_https_url(raw: &str, max_len: usize) -> bool {
    if raw.len() > max_len || raw.contains('\\') {
        return false;
    }
    if raw.chars().any(|c| (c as u32) <= 32 || (c as u32) == 127) {
        return false;
    }
    Url::parse(raw).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

pub(super) fn is_sha40(raw: &str) -> bool {
    raw.len() == 40 && raw.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn check_str_enum(obj: &Map<String, Value>, key: &str, allowed: &[&str]) -> bool {
    obj.get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| allowed.contains(&s))
}

fn check_cw_date(val: &Value, now_ms: i64) -> bool {
    let Some(s) = val.as_str() else {
        return false;
    };
    if s.is_empty() {
        return true;
    }
    s.len() <= 40 && parse_iso8601_ms(s).is_some_and(|ms| ms <= now_ms + CLOCK_SKEW_MS)
}

fn check_cw_url(val: &Value) -> bool {
    val.as_str()
        .is_some_and(|s| s.is_empty() || safe_https_url(s, 2_000))
}

fn check_cw_sha(val: &Value) -> bool {
    val.as_str().is_some_and(|s| s.is_empty() || is_sha40(s))
}

fn check_required_short(obj: &Map<String, Value>, key: &str) -> bool {
    obj.get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 300)
}

fn validate_cw_task(task: &Value, now_ms: i64) -> Result<String, String> {
    let obj = task
        .as_object()
        .ok_or_else(|| "작업 항목 형식이 올바르지 않아요.".to_string())?;
    if !check_required_short(obj, "id")
        || !check_required_short(obj, "project")
        || !check_required_short(obj, "title")
    {
        return Err("작업의 필수 식별자·프로젝트·제목이 필요해요.".into());
    }
    if !check_str_enum(obj, "stage", CW_STAGES)
        || !check_str_enum(obj, "action", CW_ACTIONS)
        || !check_str_enum(obj, "priority", CW_PRIORITIES)
        || !check_str_enum(obj, "prState", CW_PR_STATES)
        || !check_str_enum(obj, "mainInclusion", CW_MAIN)
        || !check_str_enum(obj, "ciStatus", CW_CI)
        || !check_str_enum(obj, "deployStatus", CW_OPS)
        || !check_str_enum(obj, "migrationStatus", CW_OPS)
        || !check_str_enum(obj, "accountStatus", CW_OPS)
        || !check_str_enum(obj, "infraStatus", CW_OPS)
    {
        return Err("작업 보드의 단계·상태 값이 허용 범위를 벗어났어요.".into());
    }
    for url_key in ["repo", "pr", "comparisonLink", "ciLink", "deployLink"] {
        if !obj.get(url_key).is_some_and(check_cw_url) {
            return Err("https 링크만 입력해 주세요.".into());
        }
    }
    for sha_key in [
        "localSha",
        "remoteSha",
        "mainSha",
        "mergeSha",
        "ciSha",
        "deploySha",
    ] {
        if !obj.get(sha_key).is_some_and(check_cw_sha) {
            return Err("커밋은 전체 40자리 SHA를 입력해 주세요.".into());
        }
    }
    for date_key in ["verifiedAt", "updatedAt", "mergedAt"] {
        if !obj.get(date_key).is_some_and(|v| check_cw_date(v, now_ms)) {
            return Err("유효한 과거 확인 시각을 입력해 주세요.".into());
        }
    }
    let risks = obj
        .get("risks")
        .and_then(Value::as_object)
        .ok_or_else(|| "위험 신호 필드가 필요해요.".to_string())?;
    if risks.len() != 4
        || !["conflict", "regression", "ciFailure", "deployBlock"]
            .iter()
            .all(|k| check_str_enum(risks, k, CW_SIGNALS))
    {
        return Err("위험 신호 형식이 올바르지 않아요.".into());
    }

    let evidence = obj
        .get("evidence")
        .and_then(Value::as_array)
        .ok_or_else(|| "근거 배열이 필요해요.".to_string())?;
    if evidence.len() > 30 {
        return Err("작업당 근거는 최대 30개까지 기록할 수 있어요.".into());
    }
    let mut ev_ids = HashSet::new();
    let mut max_observed: Option<i64> = None;
    for ev in evidence {
        let e = ev
            .as_object()
            .ok_or_else(|| "근거 항목 형식이 올바르지 않아요.".to_string())?;
        if !check_required_short(e, "id")
            || !check_required_short(e, "title")
            || !check_str_enum(e, "kind", CW_EVIDENCE_KINDS)
            || !e.get("url").is_some_and(check_cw_url)
            || !e.get("subjectSha").is_some_and(check_cw_sha)
            || !e.get("observedAt").is_some_and(|v| check_cw_date(v, now_ms))
            || !e.get("occurredAt").is_some_and(|v| check_cw_date(v, now_ms))
            || !e
                .get("summary")
                .and_then(Value::as_str)
                .is_some_and(|s| s.chars().count() <= 6_000)
        {
            return Err("근거 항목 형식을 확인해 주세요.".into());
        }
        if !ev_ids.insert(e["id"].as_str().unwrap_or("")) {
            return Err("한 작업 안에 중복 증빙 ID를 기록할 수 없어요.".into());
        }
        let obs = e["observedAt"].as_str().and_then(parse_iso8601_ms);
        let occ = e["occurredAt"].as_str().and_then(parse_iso8601_ms);
        if let (Some(o_ms), Some(c_ms)) = (obs, occ) {
            if c_ms > o_ms + CLOCK_SKEW_MS {
                return Err("사건 이후에 확인한 증빙을 기록해 주세요.".into());
            }
        }
        if e["kind"].as_str() != Some("과거 대화")
            && !e["summary"].as_str().unwrap_or("").trim().is_empty()
        {
            if let Some(o_ms) = obs {
                max_observed = Some(max_observed.map_or(o_ms, |m| m.max(o_ms)));
            }
        }
    }

    if let Some(checks) = obj.get("verificationChecks").and_then(Value::as_array) {
        if checks.len() > 60 {
            return Err("검증 항목은 최대 60개까지 기록할 수 있어요.".into());
        }
        let mut check_ids = HashSet::new();
        for ch in checks {
            let c = ch
                .as_object()
                .ok_or_else(|| "검증 항목 형식이 올바르지 않아요.".to_string())?;
            if !check_required_short(c, "id")
                || !check_required_short(c, "label")
                || !check_str_enum(c, "phase", CW_CHECK_PHASES)
                || !check_str_enum(c, "state", CW_CHECK_STATES)
                || !c.get("subjectSha").is_some_and(check_cw_sha)
                || !c.get("evidenceUrl").is_some_and(check_cw_url)
                || !c.get("logUrl").is_some_and(check_cw_url)
                || !c.get("observedAt").is_some_and(|v| check_cw_date(v, now_ms))
                || !c.get("required").is_some_and(Value::is_boolean)
            {
                return Err("검증 항목 형식을 확인해 주세요.".into());
            }
            if !check_ids.insert(c["id"].as_str().unwrap_or("")) {
                return Err("한 작업 안에 중복 검증 ID를 기록할 수 없어요.".into());
            }
            if c["state"].as_str() != Some("미확인")
                && !c
                    .get("reason")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .is_empty()
                && !c["evidenceUrl"].as_str().unwrap_or("").is_empty()
            {
                if let Some(o_ms) = c["observedAt"].as_str().and_then(parse_iso8601_ms) {
                    max_observed = Some(max_observed.map_or(o_ms, |m| m.max(o_ms)));
                }
            }
        }
    }

    let action = obj["action"].as_str().unwrap_or("");
    let stage = obj["stage"].as_str().unwrap_or("");
    if action != "조사·검토" && action != "완료 이력" && stage != "승인 대기" {
        return Err("실행이 필요한 작업은 승인 대기 상태로 관리해요.".into());
    }
    if let Some(v_ms) = obj["verifiedAt"].as_str().and_then(parse_iso8601_ms) {
        if max_observed.is_none_or(|m| v_ms > m) {
            return Err("최종 확인 시각은 확인 내용을 기록한 증빙의 확인 시각 이하여야 해요.".into());
        }
    }
    Ok(obj["id"].as_str().unwrap_or("").to_string())
}

pub(super) fn validate_cloud_workboard_save(
    raw_body: &[u8],
    now_ms: i64,
) -> Result<ParsedCloudWorkboardSave, ApiError> {
    if raw_body.len() > CLOUD_WORKBOARD_JSON_LIMIT + 65_536 {
        return Err(cw_invalid(
            "작업 보드 JSON 내보내기 크기는 1.5MB 이하여야 해요.",
        ));
    }
    let val: Value = serde_json::from_slice(raw_body)
        .map_err(|_| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    let obj = val
        .as_object()
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "board" | "expectedRevision" | "mutationId" | "importHistory"
        )
    }) {
        return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
    }
    let expected_revision = obj
        .get("expectedRevision")
        .and_then(Value::as_u64)
        .filter(|&r| r <= MAX_SAFE_INT)
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    let mutation_id = obj
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?
        .to_string();
    let import_history = match obj.get("importHistory") {
        None => None,
        Some(Value::Bool(b)) => Some(*b),
        _ => return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요.")),
    };

    let board = obj
        .get("board")
        .and_then(Value::as_object)
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    if board.keys().any(|k| {
        !matches!(
            k.as_str(),
            "schemaVersion" | "snapshotAt" | "tasks" | "audit" | "sourceHistory"
        )
    }) {
        return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
    }
    if board.get("schemaVersion").and_then(Value::as_u64) != Some(1)
        || !board
            .get("snapshotAt")
            .is_some_and(|v| check_cw_date(v, now_ms))
    {
        return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
    }
    let tasks = board
        .get("tasks")
        .and_then(Value::as_array)
        .filter(|t| t.len() <= 400)
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    let audit = board
        .get("audit")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 200)
        .ok_or_else(|| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
    if let Some(sh) = board.get("sourceHistory") {
        if !sh.as_array().is_some_and(|a| a.len() <= 200) {
            return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
        }
    }

    let mut task_ids = HashSet::new();
    for task in tasks {
        let tid = validate_cw_task(task, now_ms)
            .map_err(|_| cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."))?;
        if !task_ids.insert(tid) {
            return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
        }
    }
    let mut audit_ids = HashSet::new();
    for entry in audit {
        let Some(aobj) = entry.as_object() else {
            return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
        };
        if !check_required_short(aobj, "id")
            || !check_required_short(aobj, "taskId")
            || !aobj.get("at").is_some_and(|v| check_cw_date(v, now_ms))
        {
            return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
        }
        if !audit_ids.insert(aobj["id"].as_str().unwrap_or("")) {
            return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
        }
    }

    let board_val = Value::Object(board.clone());
    let pretty_bytes = serde_json::to_vec_pretty(&board_val).map_or(usize::MAX, |v| v.len());
    if pretty_bytes > CLOUD_WORKBOARD_JSON_LIMIT {
        return Err(cw_invalid("작업 보드의 형식과 근거 정보를 확인해주세요."));
    }

    Ok(ParsedCloudWorkboardSave {
        board: board_val,
        expected_revision,
        mutation_id,
        import_history,
        task_count: tasks.len(),
    })
}

pub(super) fn validate_cloud_workboard_update(
    next_board: &Value,
    prev_board: &Value,
    now_ms: i64,
) -> Result<(), ApiError> {
    let prev_map: HashMap<&str, &Value> = prev_board
        .get("tasks")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.get("id").and_then(Value::as_str).map(|id| (id, t)))
                .collect()
        })
        .unwrap_or_default();
    let Some(next_tasks) = next_board.get("tasks").and_then(Value::as_array) else {
        return Ok(());
    };
    for task in next_tasks {
        let Some(id) = task.get("id").and_then(Value::as_str) else {
            continue;
        };
        let title = task.get("title").and_then(Value::as_str).unwrap_or(id);
        let prev = prev_map.get(id).copied();
        let stage = task.get("stage").and_then(Value::as_str).unwrap_or("");
        let changed_stage = prev.is_none_or(|p| p.get("stage") != task.get("stage"));
        if stage == "검증 완료" && changed_stage {
            let v_recent = task
                .get("verifiedAt")
                .and_then(Value::as_str)
                .and_then(parse_iso8601_ms)
                .is_some_and(|ms| ms <= now_ms + CLOCK_SKEW_MS && ms >= now_ms - FRESHNESS_MS);
            let req_checks: Vec<&Value> = task
                .get("verificationChecks")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter(|c| c.get("required").and_then(Value::as_bool) == Some(true))
                        .collect()
                })
                .unwrap_or_default();
            let all_ok = !req_checks.is_empty()
                && req_checks.iter().all(|c| {
                    matches!(
                        c.get("state").and_then(Value::as_str),
                        Some("통과" | "해당 없음")
                    )
                });
            if !v_recent || !all_ok {
                return Err(cw_invalid(&format!(
                    "{title}: 검증 완료에는 24시간 내 확인 시각과 현재 대상의 모든 필수 검증 통과 또는 적용 제외 사유가 필요해요."
                )));
            }
        }
        if stage == "main 머지 완료" && changed_stage {
            let is_done_action = task.get("action").and_then(Value::as_str) == Some("완료 이력");
            let has_merge = !task
                .get("repo")
                .and_then(Value::as_str)
                .unwrap_or("")
                .is_empty()
                && task
                    .get("mergeSha")
                    .and_then(Value::as_str)
                    .is_some_and(is_sha40)
                && !task
                    .get("mergedAt")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .is_empty();
            if !is_done_action || !has_merge {
                return Err(cw_invalid(&format!(
                    "{title}: main 머지 완료에는 저장소·병합 SHA·병합 시각과 main 대상 병합 증빙이 필요해요."
                )));
            }
        }
    }
    Ok(())
}

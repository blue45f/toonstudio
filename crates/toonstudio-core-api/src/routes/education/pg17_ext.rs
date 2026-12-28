#![forbid(unsafe_code)]
//! 교육 도메인 확장 17개 엔드포인트(교실 대화 공유 5 + 포트폴리오 내보내기 4 + Canvas 연동 8)
//! PostgreSQL 17 직접 읽기/쓰기 라우트 핸들러.
//!
//! - 포트폴리오 ZIP 조립·해싱은 DB 트랜잭션 바깥에서 수행한다.
//! - Canvas 토큰 AES-256-GCM 암복호화 및 외부 HTTP `PUT` 호출 동안 DB 트랜잭션을 보유하지 않는다.
//! - `download_export`의 `PgRwError::Conflict { code: Some("GONE"), .. }`는 HTTP `410 Gone`으로 매핑한다.
//! - `apiToken` 및 `apiTokenEncrypted`는 어떤 응답·오류에도 노출하지 않는다.

use std::collections::HashMap;

use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::education::{
    canvas as pg_canvas, conversations as pg_conversations, portfolio as pg_portfolio,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::canvas_client::{
    decrypt_canvas_token, encrypt_canvas_token, resolve_canvas_encryption_key_with_env,
    send_canvas_submission_comment, CanvasRubricAssessmentEntry as ClientRubricEntry,
    PreparedCanvasDelivery as ClientPreparedCanvasDelivery,
};
use super::policy::{
    format_clean_f64, rubric_axis_label_ko, submission_status_label, utf16_len, RUBRIC_AXES,
};
use super::portfolio_archive::{build_education_portfolio_zip, PortfolioZipEntry};
use super::{
    collapsed_orig_segments, kw, map_pg_rw_err, parse_json_value_no_store, pg_rw_unavailable_503,
    private_no_store_json, require_user_id_no_store, service_unavailable, with_no_store_err,
    CACHE_PRIVATE_NO_STORE, EDUCATION_DOMAIN,
};

const EXPORT_BUILD_FAILED_MSG: &str = "포트폴리오를 만드는 데 실패했어요. 다시 요청해 주세요.";

#[derive(Debug, Clone, PartialEq, Eq)]
enum ExtRoute<'a> {
    CreateConversation(&'a str),
    ListConversations(&'a str),
    GetConversation(&'a str, &'a str),
    ReviewConversation(&'a str, &'a str),
    RevokeConversation(&'a str, &'a str),
    RequestExport(&'a str),
    ListExports(&'a str),
    GetExport(&'a str),
    DownloadExport(&'a str),
    ConnectCanvas(&'a str),
    GetCanvasConnection(&'a str),
    DisableCanvasConnection(&'a str),
    SetCanvasRubricMappings(&'a str),
    ListCanvasRubricMappings(&'a str),
    DeleteCanvasRubricMapping(&'a str, &'a str),
    SendCanvasFeedback(&'a str),
    ListCanvasDeliveries(&'a str),
}

fn match_route<'a>(method: &HttpMethod, segs: &[&'a str]) -> Option<ExtRoute<'a>> {
    use HttpMethod::{Delete, Get, Head, Post};
    match (method, segs) {
        (Post, [a, b, c, cid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "conversations") => Some(ExtRoute::CreateConversation(cid)),
        (Get | Head, [a, b, c, cid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "conversations") => Some(ExtRoute::ListConversations(cid)),
        (Get | Head, [a, b, c, cid, e, id]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "conversations") => Some(ExtRoute::GetConversation(cid, id)),
        (Post, [a, b, c, cid, e, id, g]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "conversations") && kw(g, "review") => Some(ExtRoute::ReviewConversation(cid, id)),
        (Post, [a, b, c, cid, e, id, g]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "conversations") && kw(g, "revoke") => Some(ExtRoute::RevokeConversation(cid, id)),
        (Post, [a, b, c, cid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "portfolio-exports") => Some(ExtRoute::RequestExport(cid)),
        (Get | Head, [a, b, c, cid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "classes") && kw(e, "portfolio-exports") => Some(ExtRoute::ListExports(cid)),
        (Get | Head, [a, b, c, eid]) if kw(a, "api") && kw(b, "education") && kw(c, "portfolio-exports") => Some(ExtRoute::GetExport(eid)),
        (Get | Head, [a, b, c, eid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "portfolio-exports") && kw(e, "download") => Some(ExtRoute::DownloadExport(eid)),
        (Post, [a, b, c, iid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-connection") => Some(ExtRoute::ConnectCanvas(iid)),
        (Get | Head, [a, b, c, iid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-connection") => Some(ExtRoute::GetCanvasConnection(iid)),
        (Post, [a, b, c, iid, e, f]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-connection") && kw(f, "disable") => Some(ExtRoute::DisableCanvasConnection(iid)),
        (Post, [a, b, c, iid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-rubric-mappings") => Some(ExtRoute::SetCanvasRubricMappings(iid)),
        (Get | Head, [a, b, c, iid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-rubric-mappings") => Some(ExtRoute::ListCanvasRubricMappings(iid)),
        (Delete, [a, b, c, iid, e, mid]) if kw(a, "api") && kw(b, "education") && kw(c, "institutions") && kw(e, "canvas-rubric-mappings") => Some(ExtRoute::DeleteCanvasRubricMapping(iid, mid)),
        (Post, [a, b, c, sid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "submissions") && kw(e, "canvas-feedback") => Some(ExtRoute::SendCanvasFeedback(sid)),
        (Get | Head, [a, b, c, sid, e]) if kw(a, "api") && kw(b, "education") && kw(c, "submissions") && kw(e, "canvas-feedback") => Some(ExtRoute::ListCanvasDeliveries(sid)),
        _ => None,
    }
}

fn map_err(err: PgRwError) -> ApiError {
    map_pg_rw_err(EDUCATION_DOMAIN, err)
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_orig_segments(req);
    let Some(route) = match_route(&req.method, &segs) else {
        return Ok(None);
    };
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(pg_rw_unavailable_503(EDUCATION_DOMAIN));
    };
    let get_env = |k: &str| std::env::var(k).ok();

    // 미인증 요청은 본문 파싱보다 먼저 403("로그인이 필요해요.")으로 차단한다.
    let actor_id = require_user_id_no_store(ctx)?;
    let res = match route {
        ExtRoute::CreateConversation(cid) => {
            let body = parse_json_value_no_store(req)?;
            private_no_store_json(201, &pg_conversations::create_conversation(pool, actor_id, cid, &body).map_err(map_err)?)
        }
        ExtRoute::ListConversations(cid) => {
            let cursor = req.query_first("cursor");
            private_no_store_json(200, &pg_conversations::list_conversations(pool, actor_id, cid, cursor).map_err(map_err)?)
        }
        ExtRoute::GetConversation(cid, id) => {
            private_no_store_json(200, &pg_conversations::get_conversation(pool, actor_id, cid, id).map_err(map_err)?)
        }
        ExtRoute::ReviewConversation(cid, id) => {
            let body = parse_json_value_no_store(req)?;
            private_no_store_json(200, &pg_conversations::review_conversation(pool, actor_id, cid, id, &body).map_err(map_err)?)
        }
        ExtRoute::RevokeConversation(cid, id) => {
            let body = parse_json_value_no_store(req)?;
            private_no_store_json(200, &pg_conversations::revoke_conversation(pool, actor_id, cid, id, &body).map_err(map_err)?)
        }
        ExtRoute::RequestExport(cid) => request_export(pool, actor_id, cid, req)?,
        ExtRoute::ListExports(cid) => {
            private_no_store_json(200, &pg_portfolio::list_exports(pool, actor_id, cid).map_err(map_err)?)
        }
        ExtRoute::GetExport(eid) => {
            private_no_store_json(200, &pg_portfolio::get_export(pool, actor_id, eid).map_err(map_err)?)
        }
        ExtRoute::DownloadExport(eid) => download_export(pool, actor_id, eid)?,
        ExtRoute::ConnectCanvas(iid) => connect_canvas_with_env(pool, actor_id, iid, req, &get_env)?,
        ExtRoute::GetCanvasConnection(iid) => {
            private_no_store_json(200, &pg_canvas::get_canvas_connection(pool, actor_id, iid).map_err(map_err)?)
        }
        ExtRoute::DisableCanvasConnection(iid) => {
            private_no_store_json(200, &pg_canvas::disable_canvas_connection(pool, actor_id, iid).map_err(map_err)?)
        }
        ExtRoute::SetCanvasRubricMappings(iid) => {
            let body = parse_json_value_no_store(req)?;
            private_no_store_json(201, &pg_canvas::set_canvas_rubric_mappings(pool, actor_id, iid, &body).map_err(map_err)?)
        }
        ExtRoute::ListCanvasRubricMappings(iid) => {
            let course = req.query_first("canvasCourseId").unwrap_or("");
            let assign = req.query_first("canvasAssignmentId").unwrap_or("");
            private_no_store_json(200, &pg_canvas::list_canvas_rubric_mappings(pool, actor_id, iid, course, assign).map_err(map_err)?)
        }
        ExtRoute::DeleteCanvasRubricMapping(iid, mid) => {
            private_no_store_json(200, &pg_canvas::delete_canvas_rubric_mapping(pool, actor_id, iid, mid).map_err(map_err)?)
        }
        ExtRoute::SendCanvasFeedback(sid) => send_canvas_feedback_with_env(state, pool, actor_id, sid, req, &get_env)?,
        ExtRoute::ListCanvasDeliveries(sid) => {
            private_no_store_json(200, &pg_canvas::list_canvas_deliveries(pool, actor_id, sid).map_err(map_err)?)
        }
    };
    Ok(Some(res))
}

fn request_export(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_value_no_store(req)?;
    let created = pg_portfolio::request_export(pool, actor_id, class_id, &body).map_err(map_err)?;
    let payload = match created["export"]["id"].as_str() {
        Some(export_id) if !export_id.is_empty() => {
            finalize_portfolio_export(pool, export_id, &created, unix_timestamp_ms())
        }
        _ => created,
    };
    Ok(private_no_store_json(202, &payload))
}

fn finalize_portfolio_export(
    pool: &PgRwPool,
    export_id: &str,
    created: &Value,
    now_ms: u64,
) -> Value {
    let inputs = match pg_portfolio::load_generation_inputs(pool, export_id, now_ms) {
        Ok(Some(data)) => data,
        Ok(None) => return created.clone(),
        Err(_) => return mark_export_failed_view(pool, export_id, created),
    };
    let entries = build_portfolio_entries(&inputs);
    match build_education_portfolio_zip(&entries) {
        Ok(zip) => match pg_portfolio::complete_export(
            pool,
            export_id,
            zip.bytes,
            &zip.sha256,
            &inputs.expires_at_iso,
        ) {
            Ok(Some(view)) => json!({ "export": view }),
            Ok(None) => created.clone(),
            Err(_) => mark_export_failed_view(pool, export_id, created),
        },
        Err(_) => mark_export_failed_view(pool, export_id, created),
    }
}

fn mark_export_failed_view(pool: &PgRwPool, export_id: &str, fallback: &Value) -> Value {
    match pg_portfolio::fail_export(pool, export_id, EXPORT_BUILD_FAILED_MSG) {
        Ok(Some(view)) => json!({ "export": view }),
        _ => fallback.clone(),
    }
}

fn download_export(
    pool: &PgRwPool,
    actor_id: &str,
    export_id: &str,
) -> Result<HttpResponse, ApiError> {
    match pg_portfolio::download_export(pool, actor_id, export_id) {
        Ok(dl) => {
            let mut res = HttpResponse::text(200, "application/zip", dl.bytes);
            res.set_header(
                "Content-Disposition",
                &format!("attachment; filename=\"{}\"", dl.file_name),
            );
            res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
            Ok(res)
        }
        Err(err) => {
            if matches!(&err, PgRwError::Conflict { code: Some(code), .. } if code == "GONE") {
                let _ = pg_portfolio::mark_expired(pool, export_id);
            }
            Err(map_err(err))
        }
    }
}

fn json_bytes(val: &Value) -> Vec<u8> {
    serde_json::to_vec_pretty(val).unwrap_or_else(|_| b"{}".to_vec())
}

fn build_portfolio_entries(
    inputs: &pg_portfolio::PortfolioGenerationInputs,
) -> Vec<PortfolioZipEntry> {
    let subs_by_key: HashMap<(&str, &str), &pg_portfolio::PortfolioSourceSubmission> = inputs
        .submissions
        .iter()
        .map(|s| ((s.assignment_id.as_str(), s.student_id.as_str()), s))
        .collect();
    let grades_by_sub: HashMap<&str, &pg_portfolio::PortfolioSourceGrade> = inputs
        .grades
        .iter()
        .map(|g| (g.submission_id.as_str(), g))
        .collect();

    if inputs.kind == "personal" {
        let sid = inputs.student_id.as_deref().unwrap_or(&inputs.requested_by);
        let (doc, md) = render_student_portfolio(inputs, sid, &subs_by_key, &grades_by_sub);
        return vec![
            PortfolioZipEntry { path: "portfolio.json".into(), bytes: json_bytes(&doc) },
            PortfolioZipEntry { path: "portfolio.md".into(), bytes: md.into_bytes() },
        ];
    }

    let mut summaries = Vec::with_capacity(inputs.student_ids.len());
    let mut student_files = Vec::with_capacity(inputs.student_ids.len() * 2);
    let date = inputs.generated_at_iso.get(..10).unwrap_or(&inputs.generated_at_iso);
    let mut readme = vec![
        format!("# {} 반 포트폴리오", inputs.class_name),
        String::new(),
        format!("기관: {}", inputs.institution_name),
        format!("학습자 {}명 · 과제 {}건", inputs.student_ids.len(), inputs.assignments.len()),
        format!("생성: {date} · 다운로드 기한: 24시간"),
        String::new(),
        "## 학습자별 요약".into(),
        String::new(),
    ];

    for sid in &inputs.student_ids {
        let (doc, md) = render_student_portfolio(inputs, sid, &subs_by_key, &grades_by_sub);
        let (submitted, critiqued, passed, average) =
            summarize_student_entries(inputs, sid, &subs_by_key, &grades_by_sub);
        let avg_val = match average {
            None => Value::Null,
            Some(v) if v.fract() == 0.0 => json!(v as i64),
            Some(v) => json!(v),
        };
        summaries.push(json!({
            "studentId": sid, "submitted": submitted, "critiqued": critiqued,
            "passed": passed, "averageTotalScore": avg_val,
        }));
        let avg_text = average
            .map(|v| format!(" · 평균 {}점 / 25점", format_clean_f64(v)))
            .unwrap_or_default();
        readme.push(format!(
            "- {sid}: 제출 {submitted}건 · 채점 {critiqued}건 · 통과 {passed}건{avg_text}"
        ));
        student_files.push(PortfolioZipEntry {
            path: format!("students/{sid}/portfolio.json"),
            bytes: json_bytes(&doc),
        });
        student_files.push(PortfolioZipEntry {
            path: format!("students/{sid}/portfolio.md"),
            bytes: md.into_bytes(),
        });
    }

    let manifest = json!({
        "version": 1, "kind": "class", "classId": inputs.class_id,
        "className": inputs.class_name, "institutionName": inputs.institution_name,
        "generatedAt": inputs.generated_at_iso, "expiresAt": inputs.expires_at_iso,
        "students": inputs.student_ids, "studentSummaries": summaries,
    });
    let mut files = Vec::with_capacity(student_files.len() + 2);
    files.push(PortfolioZipEntry { path: "manifest.json".into(), bytes: json_bytes(&manifest) });
    files.push(PortfolioZipEntry { path: "README.md".into(), bytes: readme.join("\n").into_bytes() });
    files.extend(student_files);
    files
}

fn summarize_student_entries(
    inputs: &pg_portfolio::PortfolioGenerationInputs,
    student_id: &str,
    subs_by_key: &HashMap<(&str, &str), &pg_portfolio::PortfolioSourceSubmission>,
    grades_by_sub: &HashMap<&str, &pg_portfolio::PortfolioSourceGrade>,
) -> (usize, usize, usize, Option<f64>) {
    let (mut submitted, mut critiqued, mut passed) = (0_usize, 0_usize, 0_usize);
    let (mut grade_sum, mut grade_count) = (0_i64, 0_usize);
    for a in &inputs.assignments {
        let sub = subs_by_key.get(&(a.id.as_str(), student_id)).copied();
        let status = sub.map_or("assigned", |s| s.status.as_str());
        if matches!(status, "submitted" | "critiqued" | "revised" | "passed") {
            submitted += 1;
        }
        if matches!(status, "critiqued" | "revised" | "passed") {
            critiqued += 1;
        }
        if status == "passed" {
            passed += 1;
        }
        if let Some(g) = sub.and_then(|s| grades_by_sub.get(s.id.as_str()).copied()) {
            grade_sum += i64::from(g.total_score);
            grade_count += 1;
        }
    }
    let avg = (grade_count > 0)
        .then(|| (((grade_sum as f64) / (grade_count as f64)) * 10.0).round() / 10.0);
    (submitted, critiqued, passed, avg)
}

fn render_student_portfolio(
    inputs: &pg_portfolio::PortfolioGenerationInputs,
    student_id: &str,
    subs_by_key: &HashMap<(&str, &str), &pg_portfolio::PortfolioSourceSubmission>,
    grades_by_sub: &HashMap<&str, &pg_portfolio::PortfolioSourceGrade>,
) -> (Value, String) {
    let mut assignment_json = Vec::with_capacity(inputs.assignments.len());
    let mut md_lines = vec![
        format!("# {} 포트폴리오", inputs.class_name),
        String::new(),
        format!("학습자: {student_id}"),
        String::new(),
    ];
    let (mut grade_sum, mut grade_count) = (0_i64, 0_usize);
    let mut section_lines = Vec::new();
    for a in &inputs.assignments {
        let sub = subs_by_key.get(&(a.id.as_str(), student_id)).copied();
        let grade = sub.and_then(|s| grades_by_sub.get(s.id.as_str()).copied());
        let status = sub.map_or("assigned", |s| s.status.as_str());
        let status_label = submission_status_label(status);
        let content_ref = sub.map_or("", |s| s.content_ref.as_str());
        let submitted_at = sub.and_then(|s| s.submitted_at.as_deref());
        assignment_json.push(json!({
            "id": a.id, "title": a.title, "week": a.week, "dueDate": a.due_date,
            "status": status, "statusLabel": status_label, "contentRef": content_ref,
            "submittedAt": submitted_at,
            "grade": grade.map(|g| json!({
                "scores": g.scores, "totalScore": g.total_score, "grade": g.grade,
                "feedback": g.feedback, "gradedAt": g.graded_at,
            })),
        }));
        section_lines.push(format!("## {}주차 · {}", a.week, a.title));
        section_lines.push(String::new());
        section_lines.push(format!("- 상태: {status_label}"));
        if !a.due_date.is_empty() {
            section_lines.push(format!("- 마감일: {}", a.due_date));
        }
        if !content_ref.is_empty() {
            section_lines.push(format!("- 제출물: {content_ref}"));
        }
        if let Some(ts) = submitted_at {
            section_lines.push(format!("- 제출 시각: {}", ts.get(..10).unwrap_or(ts)));
        }
        if let Some(g) = grade {
            grade_sum += i64::from(g.total_score);
            grade_count += 1;
            section_lines.push(format!("- 채점: {}점 / 25점 · 등급 {}", g.total_score, g.grade));
            for axis in RUBRIC_AXES {
                let score = g.scores.get(axis).and_then(Value::as_i64).unwrap_or(0);
                section_lines.push(format!("  - {}: {score}점", rubric_axis_label_ko(axis)));
            }
            if !g.feedback.is_empty() {
                section_lines.push(format!("- 피드백: {}", g.feedback));
            }
        }
        section_lines.push(String::new());
    }
    if inputs.assignments.is_empty() {
        md_lines.push("포함된 과제가 없어요.".into());
    } else {
        let avg_suffix = if grade_count > 0 {
            format!(" · 평균 {:.1}점 / 25점", (grade_sum as f64) / (grade_count as f64))
        } else {
            String::new()
        };
        md_lines.push(format!("과제 {}건 · 채점 {grade_count}건{avg_suffix}", inputs.assignments.len()));
        md_lines.push(String::new());
        md_lines.extend(section_lines);
    }
    let doc = json!({
        "version": 1, "kind": "personal", "classId": inputs.class_id,
        "className": inputs.class_name, "institutionName": inputs.institution_name,
        "studentId": student_id, "generatedAt": inputs.generated_at_iso,
        "expiresAt": inputs.expires_at_iso, "assignments": assignment_json,
    });
    (doc, md_lines.join("\n"))
}

fn connect_canvas_with_env<F: Fn(&str) -> Option<String>>(
    pool: &PgRwPool,
    actor_id: &str,
    inst_id: &str,
    req: &HttpRequest,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_value_no_store(req)?;
    let map = body
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("Canvas 연결 정보가 올바르지 않아요.")))?;
    let canvas_base_url = map
        .get("canvasBaseUrl")
        .and_then(Value::as_str)
        .filter(|u| pg_canvas::is_canvas_base_url(u))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "Canvas 주소는 https 호스트만 입력할 수 있어요. (예: https://school.instructure.com)",
            ))
        })?;
    let api_token = map
        .get("apiToken")
        .and_then(Value::as_str)
        .filter(|t| !t.is_empty() && utf16_len(t) <= 1024)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("Canvas API 토큰을 입력해 주세요.")))?;

    // AES-256-GCM 봉투 암호화는 DB 트랜잭션 바깥에서 수행한다.
    let key = resolve_canvas_encryption_key_with_env(get_env).map_err(with_no_store_err)?;
    let api_token_encrypted = encrypt_canvas_token(api_token, &key).map_err(with_no_store_err)?;
    let payload = pg_canvas::connect_canvas(pool, actor_id, inst_id, canvas_base_url, &api_token_encrypted)
        .map_err(map_err)?;
    Ok(private_no_store_json(201, &payload))
}

fn make_delivery_record(
    prepared: pg_canvas::PreparedCanvasDelivery,
    status: &str,
    canvas_comment_id: Option<String>,
    error_message: String,
    attempted_at_ms: u64,
    sent_at_ms: Option<u64>,
) -> pg_canvas::RecordCanvasDeliveryInput {
    pg_canvas::RecordCanvasDeliveryInput {
        grade_id: prepared.grade_id,
        submission_id: prepared.submission_id,
        canvas_course_id: prepared.canvas_course_id,
        canvas_assignment_id: prepared.canvas_assignment_id,
        canvas_user_id: prepared.canvas_user_id,
        feedback_hash: prepared.feedback_hash,
        status: status.into(),
        canvas_comment_id,
        error_message,
        attempted_at_ms,
        sent_at_ms,
    }
}

fn send_canvas_feedback_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    pool: &PgRwPool,
    actor_id: &str,
    sub_id: &str,
    req: &HttpRequest,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_value_no_store(req)?;
    // 1단계: 읽기 전용 준비(락 없음).
    let prepared =
        pg_canvas::prepare_canvas_feedback(pool, actor_id, sub_id, &body).map_err(map_err)?;

    // 2단계: DB 트랜잭션 밖에서 토큰 복호화 및 Canvas HTTP PUT 호출.
    let key = resolve_canvas_encryption_key_with_env(get_env).map_err(with_no_store_err)?;
    let api_token = decrypt_canvas_token(prepared.api_token_encrypted(), &key)
        .map_err(|_| with_no_store_err(service_unavailable("Canvas API 토큰을 복호화하지 못했어요.")))?;
    let client_prepared = ClientPreparedCanvasDelivery {
        grade_id: prepared.grade_id.clone(),
        submission_id: prepared.submission_id.clone(),
        canvas_base_url: prepared.canvas_base_url.clone(),
        api_token_encrypted: String::new(),
        canvas_course_id: prepared.canvas_course_id.clone(),
        canvas_assignment_id: prepared.canvas_assignment_id.clone(),
        canvas_user_id: prepared.canvas_user_id.clone(),
        text_comment: prepared.text_comment.clone(),
        rubric_assessment: prepared
            .rubric_assessment
            .iter()
            .map(|e| ClientRubricEntry {
                criterion_id: e.criterion_id.clone(),
                points: e.points,
                comment: e.comment.clone(),
            })
            .collect(),
        feedback_hash: prepared.feedback_hash.clone(),
    };
    let attempted_at_ms = unix_timestamp_ms();
    let outbound_result =
        send_canvas_submission_comment(state.outbound.as_ref(), &client_prepared, &api_token);

    // 3단계: 전송 결과를 쓰기 트랜잭션으로 영속화한다.
    let now_ms = unix_timestamp_ms();
    match outbound_result {
        Ok(comment_id) => {
            let rec = make_delivery_record(prepared, "sent", comment_id, String::new(), attempted_at_ms, Some(now_ms));
            Ok(private_no_store_json(200, &pg_canvas::record_canvas_delivery(pool, &rec).map_err(map_err)?))
        }
        Err(err) => {
            let truncated: String = err.message.chars().take(500).collect();
            let rec = make_delivery_record(prepared, "failed", None, truncated, attempted_at_ms, None);
            let _ = pg_canvas::record_canvas_delivery(pool, &rec);
            if err.code == "canvas_unreachable" {
                Err(with_no_store_err(service_unavailable(&err.message)))
            } else {
                Err(with_no_store_err(ApiError::bad_request(&err.message)))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::education::tests::{ctx_for, make_state, req};

    fn err_cache_control(err: &ApiError) -> Option<&str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn matches_all_17_ext_routes_with_double_slash_and_case_preserved_ids() {
        let cases = [
            (HttpMethod::Post, "//api//EDUCATION//classes//Cls_A//conversations", ExtRoute::CreateConversation("Cls_A")),
            (HttpMethod::Get, "/api/education/classes/Cls_A/conversations/", ExtRoute::ListConversations("Cls_A")),
            (HttpMethod::Get, "/api/education/classes/Cls_A/CONVERSATIONS/Conv_9B", ExtRoute::GetConversation("Cls_A", "Conv_9B")),
            (HttpMethod::Post, "/api/education/classes/Cls_A/conversations/Conv_9B/REVIEW", ExtRoute::ReviewConversation("Cls_A", "Conv_9B")),
            (HttpMethod::Post, "/api/education/classes/Cls_A/conversations/Conv_9B/REVOKE", ExtRoute::RevokeConversation("Cls_A", "Conv_9B")),
            (HttpMethod::Post, "/api/education/classes/Cls_A/PORTFOLIO-EXPORTS", ExtRoute::RequestExport("Cls_A")),
            (HttpMethod::Get, "/api/education/classes/Cls_A/portfolio-exports", ExtRoute::ListExports("Cls_A")),
            (HttpMethod::Get, "/api/education/portfolio-exports/Exp_X1", ExtRoute::GetExport("Exp_X1")),
            (HttpMethod::Get, "/api/education/portfolio-exports/Exp_X1/DOWNLOAD", ExtRoute::DownloadExport("Exp_X1")),
            (HttpMethod::Post, "/api/education/institutions/Inst_1/CANVAS-CONNECTION", ExtRoute::ConnectCanvas("Inst_1")),
            (HttpMethod::Get, "/api/education/institutions/Inst_1/canvas-connection", ExtRoute::GetCanvasConnection("Inst_1")),
            (HttpMethod::Post, "/api/education/institutions/Inst_1/canvas-connection/DISABLE", ExtRoute::DisableCanvasConnection("Inst_1")),
            (HttpMethod::Post, "/api/education/institutions/Inst_1/canvas-rubric-mappings", ExtRoute::SetCanvasRubricMappings("Inst_1")),
            (HttpMethod::Get, "/api/education/institutions/Inst_1/canvas-rubric-mappings", ExtRoute::ListCanvasRubricMappings("Inst_1")),
            (HttpMethod::Delete, "/api/education/institutions/Inst_1/canvas-rubric-mappings/Map_7", ExtRoute::DeleteCanvasRubricMapping("Inst_1", "Map_7")),
            (HttpMethod::Post, "/api/education/submissions/Sub_5/CANVAS-FEEDBACK", ExtRoute::SendCanvasFeedback("Sub_5")),
            (HttpMethod::Get, "/api/education/submissions/Sub_5/canvas-feedback", ExtRoute::ListCanvasDeliveries("Sub_5")),
        ];
        for (method, path, expected) in cases {
            let r = req(method, path, None);
            assert_eq!(match_route(&r.method, &collapsed_orig_segments(&r)), Some(expected));
        }
    }

    #[test]
    fn fails_closed_503_maps_gone_410_and_builds_stored_portfolio_zip() {
        let (state, _) = make_state(None);
        for (method, path) in [
            (HttpMethod::Post, "/api/education/classes/Cls_1/conversations"),
            (HttpMethod::Post, "/api/education/classes/Cls_1/portfolio-exports"),
            (HttpMethod::Get, "/api/education/portfolio-exports/Exp_1/download"),
            (HttpMethod::Post, "/api/education/submissions/Sub_1/canvas-feedback"),
        ] {
            let Err(err) = handle(&state, &req(method, path, None), &ctx_for(Some("u-1"))) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503);
            assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
            assert_eq!(err_cache_control(&err), Some(CACHE_PRIVATE_NO_STORE));
        }

        let gone_err = map_err(PgRwError::Conflict {
            code: Some("GONE".into()),
            message: "다운로드 기한(24시간)이 지났어요.".into(),
            details: None,
        });
        assert_eq!(gone_err.status, 410);
        assert_eq!(gone_err.body["error"], json!("Gone"));
        assert_eq!(err_cache_control(&gone_err), Some(CACHE_PRIVATE_NO_STORE));

        let sid = "11111111-1111-4111-8111-111111111111";
        let inputs = pg_portfolio::PortfolioGenerationInputs {
            export_id: "exp-1".into(), class_id: "cls-1".into(), class_name: "웹툰 1반".into(),
            institution_name: "서울 학원".into(), kind: "class".into(), student_id: None,
            requested_by: "teacher-1".into(), student_ids: vec![sid.into()],
            assignments: vec![pg_portfolio::PortfolioSourceAssignment {
                id: "a-1".into(), title: "1주차".into(), week: 1, due_date: "2027-01-10".into(),
            }],
            submissions: vec![pg_portfolio::PortfolioSourceSubmission {
                id: "s-1".into(), assignment_id: "a-1".into(), student_id: sid.into(),
                status: "critiqued".into(), content_ref: "https://example.test/work/1".into(),
                submitted_at: Some("2026-12-27T01:02:03.000Z".into()),
            }],
            grades: vec![pg_portfolio::PortfolioSourceGrade {
                submission_id: "s-1".into(),
                scores: json!({
                    "direction-composition": 5, "perspective-anatomy": 4,
                    "lineart-pressure": 4, "balloon-readability": 4, "finish-polish": 4
                }),
                total_score: 21, grade: "A".into(), feedback: "좋아요".into(),
                graded_at: "2026-12-27T02:00:00.000Z".into(),
            }],
            generated_at_iso: "2026-12-27T03:00:00.000Z".into(),
            expires_at_iso: "2026-12-28T03:00:00.000Z".into(),
        };
        let entries = build_portfolio_entries(&inputs);
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[0].path, "manifest.json");
        assert_eq!(entries[1].path, "README.md");
        assert!(build_education_portfolio_zip(&entries).is_ok());
    }
}

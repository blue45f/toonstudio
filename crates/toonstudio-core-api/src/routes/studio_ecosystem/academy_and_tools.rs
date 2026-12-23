#![forbid(unsafe_code)]
//! 신뢰 배지, 교육기관 무상 합평 클래스룸, 모델러·IP·고객지원·스킬 라우터 핸들러.

use std::collections::BTreeSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use super::skill_router::execute_skill_route;
use super::sse_runtime::StudioEcosystemRuntime;
use super::types::{
    AcademyCritiqueClassroomRecord, AcademySubmissionItem, StoredTrustBadge, StudioEcosystemLedger,
    HANDOFF_PROOF_STORE_MAX_ENTRIES, MAX_CLASSROOMS,
};
use super::{
    bounded_integer, bounded_text, conflict_error, no_store_json, now_iso, optional_bool,
    optional_text, parse_json_object, plaza_public_read_json, random_hex, require_actor,
    service_unavailable, with_ledger,
};
use crate::crypto::constant_time_eq;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(crate) fn compute_objective_badge_tier(
    verified_handoff_count: u64,
    on_time_delivery_rate_pct: u32,
    clean_pass_rate_pct: u32,
    distinct_reporter_count: usize,
) -> (&'static str, &'static str) {
    if distinct_reporter_count >= 5
        && verified_handoff_count >= 25
        && on_time_delivery_rate_pct >= 95
        && clean_pass_rate_pct >= 85
    {
        return ("studio-anchor", "안정 마감 마스터");
    }
    if distinct_reporter_count >= 3
        && verified_handoff_count >= 10
        && on_time_delivery_rate_pct >= 90
        && clean_pass_rate_pct >= 80
    {
        return ("clean-finisher", "1회 승인 우수");
    }
    if distinct_reporter_count >= 2 && verified_handoff_count >= 3 {
        return ("verified-handoff", "인계 기록 확인");
    }
    ("unverified", "신규 참여")
}

fn to_badge_record_json(raw: &StoredTrustBadge) -> Value {
    let total = raw.verified_handoff_count.max(1) as f64;
    let on_time_rate = ((raw.on_time_handoff_count as f64 / total) * 100.0).round() as u32;
    let clean_rate = ((raw.first_lock_pass_count as f64 / total) * 100.0).round() as u32;
    let mut sorted = raw.response_samples.clone();
    sorted.sort_unstable();
    let median_response_minutes = if sorted.is_empty() {
        15
    } else {
        sorted[sorted.len() / 2]
    };
    let distinct_reporter_count = raw.reporters.len();
    let (tier, label_ko) = compute_objective_badge_tier(
        raw.verified_handoff_count,
        on_time_rate,
        clean_rate,
        distinct_reporter_count,
    );
    json!({
        "avatarId": raw.avatar_id,
        "nickname": raw.nickname,
        "verifiedHandoffCount": raw.verified_handoff_count,
        "onTimeHandoffCount": raw.on_time_handoff_count,
        "firstLockPassCount": raw.first_lock_pass_count,
        "onTimeDeliveryRatePct": on_time_rate,
        "cleanPassRatePct": clean_rate,
        "medianResponseMinutes": median_response_minutes,
        "badgeTier": tier,
        "badgeLabelKo": label_ko,
        "distinctReporterCount": distinct_reporter_count,
        "basis": "reporter-declared",
        "updatedAt": raw.updated_at,
    })
}

pub(super) fn handle_list_trust_badges(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let val = with_ledger(state, ledger, true, |data| {
        let items: Vec<Value> = data.trust_badges.values().map(to_badge_record_json).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(plaza_public_read_json(req, ctx, &val))
}

pub(super) fn handle_record_verified_handoff(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let avatar_id = bounded_text(body.get("avatarId"), "어시스턴트 식별자", 128, true)?;
    if avatar_id == actor {
        return Err(ApiError::forbidden("자기 인계 기록은 직접 적을 수 없어요."));
    }
    let handoff_ref = bounded_text(body.get("handoffReference"), "인계 참조", 128, true)?;
    let Some(delivered_on_time) = body.get("deliveredOnTime").and_then(Value::as_bool) else {
        return Err(ApiError::bad_request("인계 결과를 확인해 주세요."));
    };
    let Some(passed_first_lock) = body.get("passedFirstLock").and_then(Value::as_bool) else {
        return Err(ApiError::bad_request("인계 결과를 확인해 주세요."));
    };
    let response_minutes = match body.get("responseMinutes") {
        None => 10_u32,
        Some(v) => bounded_integer(Some(v), "응답 시간(분)", 1, 10_080)? as u32,
    };
    let nickname = bounded_text(body.get("nickname"), "닉네임", 60, false)?;

    let dedupe_key = format!("{actor}\0{avatar_id}\0{handoff_ref}");
    let pair_key = format!("{actor}\0{avatar_id}");

    let (badge_val, evt_payload) = with_ledger(state, ledger, false, |data| {
        if data.recorded_handoffs.contains(&dedupe_key) {
            return Err(conflict_error("이미 기록한 인계예요."));
        }
        if data.handoff_count_by_pair.get(&pair_key).copied().unwrap_or(0) >= 10 {
            return Err(conflict_error(
                "같은 상대에게는 인계 기록을 열 번까지만 남길 수 있어요.",
            ));
        }
        if !data.trust_badges.contains_key(&avatar_id)
            && data.trust_badges.len() >= HANDOFF_PROOF_STORE_MAX_ENTRIES
        {
            return Err(service_unavailable("신뢰 배지 저장 공간이 가득 찼어요."));
        }
        let prev = data
            .trust_badges
            .get(&avatar_id)
            .cloned()
            .unwrap_or_else(|| StoredTrustBadge {
                avatar_id: avatar_id.clone(),
                nickname: if nickname.is_empty() {
                    avatar_id.clone()
                } else {
                    nickname.clone()
                },
                verified_handoff_count: 0,
                on_time_handoff_count: 0,
                first_lock_pass_count: 0,
                response_samples: Vec::new(),
                reporters: BTreeSet::new(),
                updated_at: now_iso(),
            });
        let mut samples = if prev.response_samples.len() > 19 {
            prev.response_samples[prev.response_samples.len() - 19..].to_vec()
        } else {
            prev.response_samples.clone()
        };
        samples.push(response_minutes);
        let mut reporters = prev.reporters;
        reporters.insert(actor.clone());
        let updated = StoredTrustBadge {
            avatar_id: avatar_id.clone(),
            nickname: if nickname.is_empty() {
                prev.nickname
            } else {
                nickname
            },
            verified_handoff_count: prev.verified_handoff_count + 1,
            on_time_handoff_count: prev.on_time_handoff_count + u64::from(delivered_on_time),
            first_lock_pass_count: prev.first_lock_pass_count + u64::from(passed_first_lock),
            response_samples: samples,
            reporters,
            updated_at: now_iso(),
        };
        data.recorded_handoffs.insert(dedupe_key);
        *data.handoff_count_by_pair.entry(pair_key).or_insert(0) += 1;
        let badge_json = to_badge_record_json(&updated);
        let evt = json!({
            "avatarId": updated.avatar_id,
            "badgeTier": badge_json.get("badgeTier").cloned().unwrap_or_else(|| json!("unverified")),
            "verifiedHandoffCount": updated.verified_handoff_count,
        });
        data.trust_badges.insert(avatar_id, updated);
        Ok((badge_json, evt))
    })?;

    runtime.emit("plaza.trust_updated", evt_payload);
    Ok(no_store_json(201, &badge_val))
}

pub(super) fn handle_list_academy_classrooms(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let val = with_ledger(state, ledger, true, |data| {
        let items: Vec<AcademyCritiqueClassroomRecord> = data
            .classrooms
            .iter()
            .map(|room| {
                if data.classroom_owners.get(&room.classroom_id).map(String::as_str)
                    == Some(actor.as_str())
                {
                    room.clone()
                } else {
                    let mut masked = room.clone();
                    masked.invite_code = None;
                    masked.submissions.clear();
                    masked
                }
            })
            .collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(no_store_json(200, &val))
}

pub(super) fn handle_create_academy_classroom(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let inst = bounded_text(body.get("institutionName"), "교육기관명", 60, true)?;
    let course = bounded_text(body.get("courseTitle"), "수업명", 80, true)?;
    if inst.chars().count() < 2 || course.chars().count() < 2 {
        return Err(ApiError::bad_request(
            "교육기관명과 수업명을 모두 2자 이상 입력해 주세요.",
        ));
    }
    let instructor_raw = bounded_text(body.get("instructorName"), "강사명", 40, false)?;
    let cohort_size = match body.get("cohortSize") {
        None => 25_u32,
        Some(v) => bounded_integer(Some(v), "수강 인원", 1, 200)? as u32,
    };
    let target_width_px = match body.get("targetWidthPx") {
        None => 1440_u32,
        Some(v) => bounded_integer(Some(v), "목표 가로 폭", 600, 10_000)? as u32,
    };
    let target_dpi = match body.get("targetDpi") {
        None => 300_u32,
        Some(v) => bounded_integer(Some(v), "목표 해상도", 72, 1200)? as u32,
    };
    let record = AcademyCritiqueClassroomRecord {
        classroom_id: format!("acad-{}", random_hex(9)),
        institution_name: inst,
        course_title: course,
        instructor_name: if instructor_raw.is_empty() {
            "담당 교수·강사".to_string()
        } else {
            instructor_raw
        },
        cohort_size,
        invite_code: Some(format!("ACAD-{}", random_hex(6).to_ascii_uppercase())),
        fee_krw: 0,
        target_width_px,
        target_dpi,
        submissions: Vec::new(),
        created_at: now_iso(),
    };

    let (val, evt) = with_ledger(state, ledger, false, |data| {
        if data.classrooms.len() >= MAX_CLASSROOMS {
            return Err(service_unavailable(
                "합평 클래스룸 저장 공간이 가득 찼어요.",
            ));
        }
        data.classroom_owners
            .insert(record.classroom_id.clone(), actor);
        data.classrooms.insert(0, record.clone());
        let evt = json!({
            "classroomId": record.classroom_id,
            "institutionName": record.institution_name,
        });
        Ok((json!(record), evt))
    })?;

    runtime.emit("academy.classroom_created", evt);
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_submit_classroom_cut(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    classroom_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let supplied_invite = bounded_text(body.get("inviteCode"), "초대 코드", 40, false)?;
    let unresolved_pin_count = match body.get("unresolvedPinCount") {
        None => 0_u32,
        Some(v) => bounded_integer(Some(v), "미해결 핀 수", 0, 100_000)? as u32,
    };
    let passed_spec_preflight = body.get("passedSpecPreflight") == Some(&Value::Bool(true));
    let student_raw = bounded_text(body.get("studentName"), "수강생 이름", 40, false)?;
    let cut_raw = bounded_text(body.get("episodeCutLabel"), "과제 구간", 60, false)?;

    let val = with_ledger(state, ledger, false, |data| {
        let Some(room) = data
            .classrooms
            .iter_mut()
            .find(|c| c.classroom_id == classroom_id)
        else {
            return Err(ApiError::bad_request("존재하지 않는 합평 클래스룸이에요."));
        };
        let is_owner = data
            .classroom_owners
            .get(&room.classroom_id)
            .map(String::as_str)
            == Some(actor.as_str());
        let code_ok = room.invite_code.as_deref().is_some_and(|code| {
            !supplied_invite.is_empty()
                && constant_time_eq(code.as_bytes(), supplied_invite.as_bytes())
        });
        if !is_owner && !code_ok {
            return Err(ApiError::forbidden("합평 클래스룸 초대 코드가 필요해요."));
        }
        let item = AcademySubmissionItem {
            submission_id: format!("sub-{}", random_hex(9)),
            student_name: if student_raw.is_empty() {
                "수강생".to_string()
            } else {
                student_raw
            },
            episode_cut_label: if cut_raw.is_empty() {
                "주차 실습 원고".to_string()
            } else {
                cut_raw
            },
            submitted_by_user_id: actor,
            unresolved_pin_count,
            passed_spec_preflight,
            approval_locked: unresolved_pin_count > 0 || !passed_spec_preflight,
            submitted_at: now_iso(),
        };
        room.submissions.insert(0, item.clone());
        if room.submissions.len() > 50 {
            room.submissions.truncate(50);
        }
        Ok(json!(item))
    })?;
    Ok(no_store_json(201, &val))
}

pub(super) fn handle_compile_modeler_cut(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let art_style = bounded_text(body.get("artStyle"), "화풍", 80, true)?;
    let camera_shot = bounded_text(body.get("cameraShot"), "카메라 구도", 80, true)?;
    let lighting = bounded_text(body.get("lighting"), "조명", 80, true)?;
    let bg_raw = optional_text(body.get("backgroundPrompt"), "배경 설명", 500)?;
    let bg = if bg_raw.is_empty() {
        "clean webtoon background"
    } else {
        bg_raw.as_str()
    };
    let preserve = optional_bool(body.get("preserveLineartPass"), "선화 패스 유지 여부")?;
    let passes: &[&str] = if preserve == Some(false) {
        &["composite"]
    } else {
        &["lineart", "flat-color", "cel-shade", "composite"]
    };
    Ok(no_store_json(
        201,
        &json!({
            "positivePrompt": format!("Korean webtoon ({art_style}), {camera_shot}, {lighting}, background: {bg}"),
            "renderPasses": passes,
        }),
    ))
}

pub(super) fn handle_evaluate_ip_readiness(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let episodes = bounded_integer(body.get("publishedEpisodes"), "공개 회차 수", 0, 100_000)?;
    let Some(has_clean) = optional_bool(body.get("hasCleanRightsBom"), "권리 정리 여부")? else {
        return Err(ApiError::bad_request("권리 정리 여부를 확인해 주세요."));
    };
    let work_raw = optional_text(body.get("workTitle"), "작품명", 120)?;
    let work_title = if work_raw.is_empty() {
        "미정 작품".to_string()
    } else {
        work_raw
    };
    let score = if has_clean {
        (50 + episodes.min(50)).min(100)
    } else {
        30
    };
    let status = if !has_clean {
        "blocked"
    } else if score >= 80 {
        "ready"
    } else {
        "needs-prep"
    };
    Ok(no_store_json(
        201,
        &json!({
            "workTitle": work_title,
            "readinessScore": score,
            "status": status,
        }),
    ))
}

pub(super) fn handle_triage_support(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let normalized = optional_text(body.get("message"), "문의 내용", 2_000)?.to_lowercase();
    let (category, escalate, queue_min) = if normalized.contains("결제")
        || normalized.contains("환불")
        || normalized.contains("정산")
    {
        ("billing-refund", true, 4)
    } else if normalized.contains("권한")
        || normalized.contains("보안")
        || normalized.contains("rbac")
        || normalized.contains("워터마크")
    {
        ("rbac-security", true, 3)
    } else if normalized.contains("저장")
        || normalized.contains("복구")
        || normalized.contains("opfs")
    {
        ("manuscript-recovery", false, 2)
    } else {
        ("general", false, 5)
    };
    Ok(no_store_json(
        201,
        &json!({
            "category": category,
            "suggestHumanEscalation": escalate,
            "estimatedQueueMinutes": queue_min,
        }),
    ))
}

pub(super) fn handle_route_skills(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    require_actor(ctx)?;
    let body = parse_json_object(req)?;
    let result = execute_skill_route(&body)?;
    Ok(no_store_json(201, &result))
}

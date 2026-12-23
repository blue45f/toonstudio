#![forbid(unsafe_code)]
//! 창작자 경력·공개 갤러리·이력서 가져오기·활동 기록(`/api/collaborations/career*`) 9개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{
    bad_input, canonical_digest, check_hiring_uuid, check_month, check_revision,
    check_strict_keys, check_trimmed_text, display_name_of, is_public_https_url, parse_json_obj,
    parse_positive_query_u32, require_active_user, CareerContent, CareerRecord,
    CareerVersionRecord, HiringReceipt, HiringWorkspace, ResumeCareerSource, ResumeRecord,
    ResumeVersionRecord, HIRING_ROLES,
};

fn too_many(msg: &str) -> ApiError {
    ApiError::new(
        429,
        json!({ "statusCode": 429, "error": "Too Many Requests", "message": msg }),
    )
}

fn parse_opt_u32(v: Option<&Value>, max: u32) -> Result<Option<u32>, ApiError> {
    match v {
        Some(Value::Null) => Ok(None),
        Some(val) => {
            let n = val
                .as_u64()
                .filter(|&x| x <= u64::from(max))
                .ok_or_else(bad_input)?;
            Ok(Some(n as u32))
        }
        None => Err(bad_input()),
    }
}

fn parse_career_input(body: &[u8]) -> Result<(CareerContent, u32), ApiError> {
    let obj = parse_json_obj(body)?;
    const REQUIRED: &[&str] = &[
        "title",
        "role",
        "startMonth",
        "endMonth",
        "episodeFrom",
        "episodeTo",
        "scope",
        "contribution",
        "portfolioUrl",
        "rights",
        "visibility",
        "expectedRevision",
    ];
    for key in obj.keys() {
        if !REQUIRED.contains(&key.as_str()) && key != "coverImageUrl" {
            return Err(bad_input());
        }
    }
    for key in REQUIRED {
        if !obj.contains_key(*key) {
            return Err(bad_input());
        }
    }
    let title = check_trimmed_text(obj.get("title"), 1, 100)?;
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .filter(|r| HIRING_ROLES.contains(r))
        .ok_or_else(bad_input)?
        .to_string();
    let start_month = check_month(
        obj.get("startMonth")
            .and_then(Value::as_str)
            .ok_or_else(bad_input)?,
    )?;
    let end_month = match obj.get("endMonth") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(check_month(s)?),
        _ => return Err(bad_input()),
    };
    let episode_from = parse_opt_u32(obj.get("episodeFrom"), 100_000)?;
    let episode_to = parse_opt_u32(obj.get("episodeTo"), 100_000)?;
    let scope = check_trimmed_text(obj.get("scope"), 1, 800)?;
    let contribution = check_trimmed_text(obj.get("contribution"), 1, 800)?;
    let portfolio_url = check_trimmed_text(obj.get("portfolioUrl"), 1, 500)?;
    if !is_public_https_url(&portfolio_url) {
        return Err(bad_input());
    }
    let cover_image_url = match obj.get("coverImageUrl") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let u = check_trimmed_text(Some(v), 1, 500)?;
            if !is_public_https_url(&u) {
                return Err(bad_input());
            }
            Some(u)
        }
    };
    let rights = match obj.get("rights").and_then(Value::as_str) {
        Some(r @ ("pending" | "owned" | "authorized")) => r.to_string(),
        _ => return Err(bad_input()),
    };
    let visibility = match obj.get("visibility").and_then(Value::as_str) {
        Some(v @ ("private" | "public")) => v.to_string(),
        _ => return Err(bad_input()),
    };
    let expected_revision = check_revision(obj.get("expectedRevision"), 0)?;

    if visibility == "public" && rights == "pending" {
        return Err(bad_input());
    }
    if let Some(em) = end_month.as_deref() {
        if em < start_month.as_str() {
            return Err(bad_input());
        }
    }
    let ep_valid = match (episode_from, episode_to) {
        (None, None) => true,
        (Some(a), Some(b)) => a <= b,
        _ => false,
    };
    if !ep_valid {
        return Err(bad_input());
    }
    Ok((
        CareerContent {
            title,
            role,
            start_month,
            end_month,
            episode_from,
            episode_to,
            scope,
            contribution,
            portfolio_url,
            cover_image_url,
            rights,
            visibility,
        },
        expected_revision,
    ))
}

fn career_item_json(c: &CareerRecord, display_name: &str) -> Value {
    json!({
        "title": c.content.title,
        "role": c.content.role,
        "startMonth": c.content.start_month,
        "endMonth": c.content.end_month,
        "episodeFrom": c.content.episode_from,
        "episodeTo": c.content.episode_to,
        "scope": c.content.scope,
        "contribution": c.content.contribution,
        "portfolioUrl": c.content.portfolio_url,
        "coverImageUrl": c.content.cover_image_url,
        "rights": c.content.rights,
        "visibility": c.content.visibility,
        "id": c.id,
        "userId": c.user_id,
        "displayName": display_name,
        "revision": c.revision,
        "expectedRevision": c.revision,
        "proof": "self-declared",
        "updatedAt": format_iso8601_utc(c.updated_at_ms),
        "currentVersionId": c.current_version_id,
    })
}

pub fn handle_career(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("me") => {
            let actor = require_active_user(state, ctx)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let mut rows: Vec<&CareerRecord> =
                    ws.careers.values().filter(|c| c.user_id == actor).collect();
                rows.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms).then_with(|| a.id.cmp(&b.id)));
                rows.truncate(100);
                let profiles = state.domain_profiles([actor.as_str()], false)?;
                let name = display_name_of(&profiles, &actor);
                Ok(Value::Array(
                    rows.into_iter().map(|c| career_item_json(c, &name)).collect(),
                ))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("gallery") => {
            // 공개 경력 갤러리: 로그인 없이 조회 가능(권리 확인된 공개 경력만).
            let out = run_ledger(state, ledger, true, |ws| {
                let mut rows: Vec<&CareerRecord> = ws
                    .careers
                    .values()
                    .filter(|c| {
                        c.visibility == "public"
                            && matches!(c.rights.as_str(), "owned" | "authorized")
                    })
                    .collect();
                rows.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms).then_with(|| a.id.cmp(&b.id)));
                let profiles =
                    state.domain_profiles(rows.iter().map(|c| c.user_id.as_str()), false)?;
                let mut items = Vec::new();
                for c in rows {
                    if !profiles.get(&c.user_id).is_some_and(|p| p.active) {
                        continue;
                    }
                    items.push(json!({
                        "id": c.id,
                        "displayName": display_name_of(&profiles, &c.user_id),
                        "title": c.content.title,
                        "role": c.content.role,
                        "startMonth": c.content.start_month,
                        "endMonth": c.content.end_month,
                        "episodeFrom": c.content.episode_from,
                        "episodeTo": c.content.episode_to,
                        "scope": c.content.scope,
                        "contribution": c.content.contribution,
                        "portfolioUrl": c.content.portfolio_url,
                        "coverImageUrl": c.content.cover_image_url,
                        "proof": "self-declared",
                    }));
                    if items.len() >= 50 {
                        break;
                    }
                }
                Ok(Value::Array(items))
            })?;
            Ok(Some((HttpResponse::json(200, &out), false)))
        }
        (Get | Head, [a, b])
            if a.eq_ignore_ascii_case("activity") && b.eq_ignore_ascii_case("me") =>
        {
            let actor = require_active_user(state, ctx)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let mut events: Vec<_> = ws
                    .activity_ledger
                    .iter()
                    .filter(|e| e.user_id == actor)
                    .collect();
                let total: i32 = events.iter().map(|e| e.points).sum();
                events.sort_by(|x, y| {
                    y.occurred_at_ms
                        .cmp(&x.occurred_at_ms)
                        .then_with(|| x.id.cmp(&y.id))
                });
                events.truncate(100);
                let level = if total >= 150 {
                    4
                } else if total >= 50 {
                    3
                } else if total >= 10 {
                    2
                } else {
                    1
                };
                let rows: Vec<Value> = events
                    .into_iter()
                    .map(|e| {
                        json!({
                            "id": e.id,
                            "kind": e.kind,
                            "points": e.points,
                            "occurredAt": format_iso8601_utc(e.occurred_at_ms),
                        })
                    })
                    .collect();
                Ok(json!({
                    "points": total,
                    "level": level,
                    "label": "협업 참여 기록",
                    "events": rows,
                    "hiringEffect": false,
                    "verificationEffect": false,
                }))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, []) => {
            let actor = require_active_user(state, ctx)?;
            let (content, expected) = parse_career_input(&req.body)?;
            let out = save_career(state, ledger, &actor, None, content, expected)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Patch, [id]) => {
            let actor = require_active_user(state, ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let (content, expected) = parse_career_input(&req.body)?;
            let out = save_career(state, ledger, &actor, Some(career_id), content, expected)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("revoke") => {
            let actor = require_active_user(state, ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &[])?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let Some(career) = ws.careers.get_mut(&career_id) else {
                    return Err(ApiError::not_found("내 경력을 찾을 수 없어요."));
                };
                if career.user_id != actor {
                    return Err(ApiError::not_found("내 경력을 찾을 수 없어요."));
                }
                if career.content.rights == "pending" && career.content.visibility == "private" {
                    return Ok(json!({ "revision": career.revision }));
                }
                // 버전 한도(100)에 도달했더라도 권리 회수·비공개 전환은 항상 허용한다.
                career.revision = career.revision.saturating_add(1);
                career.rights = "pending".into();
                career.visibility = "private".into();
                career.content.rights = "pending".into();
                career.content.visibility = "private".into();
                career.updated_at_ms = now;
                let ver_id = random_uuid_v4();
                career.current_version_id = ver_id.clone();
                let next_rev = career.revision;
                let snap = career.content.clone();
                ws.career_versions.insert(
                    ver_id.clone(),
                    CareerVersionRecord {
                        id: ver_id,
                        career_id: career_id.clone(),
                        revision: next_rev,
                        content: snap,
                        created_at_ms: now,
                    },
                );
                ws.revoke_career_copies(&career_id, now);
                ws.redact_confirmations(|c| c.career_id == career_id, "source-changed", now);
                Ok(json!({ "revision": next_rev }))
            })?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, v_seg, vid, r_seg])
            if v_seg.eq_ignore_ascii_case("versions") && r_seg.eq_ignore_ascii_case("resume") =>
        {
            let actor = require_active_user(state, ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let version_id = check_hiring_uuid(vid)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["penName", "mutationId"])?;
            let pen_name = check_trimmed_text(obj.get("penName"), 1, 60)?;
            let mutation_id = check_hiring_uuid(
                obj.get("mutationId").and_then(Value::as_str).unwrap_or(""),
            )?;
            let now = unix_timestamp_ms();
            let digest = canonical_digest(&json!({
                "careerId": career_id,
                "versionId": version_id,
                "penName": pen_name,
            }));
            let receipt_key = format!("{actor}:career-resume-import:{mutation_id}");
            let out = run_ledger(state, ledger, false, |ws| {
                if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
                    if prev.request_digest != digest {
                        return Err(ApiError::conflict(
                            "hiring_mutation_reused",
                            "같은 요청 번호에 다른 내용이 사용되었어요.",
                            None,
                        ));
                    }
                    return Ok(prev.result.clone());
                }
                let career_rights = ws
                    .careers
                    .get(&career_id)
                    .filter(|c| c.user_id == actor)
                    .map(|c| c.rights.clone());
                let Some(rights) = career_rights.filter(|r| r != "pending") else {
                    return Err(ApiError::conflict(
                        "career_rights_required",
                        "현재 공유 권리가 확인된 내 경력만 가져올 수 있어요.",
                        None,
                    ));
                };
                let ver_content = ws
                    .career_versions
                    .get(&version_id)
                    .filter(|v| v.career_id == career_id && v.content.rights != "pending")
                    .map(|v| v.content.clone())
                    .ok_or_else(|| {
                        ApiError::conflict(
                            "career_version_ineligible",
                            "가져올 수 있는 경력 버전이 아니에요.",
                            None,
                        )
                    })?;
                let resume_count = ws.resumes.values().filter(|r| r.user_id == actor).count();
                if resume_count >= 30 {
                    return Err(too_many("최대 30개 이력서를 보관할 수 있어요."));
                }
                let resume_id = random_uuid_v4();
                let title: String = format!("{} 경력 이력서", ver_content.title)
                    .chars()
                    .take(100)
                    .collect();
                let short_contrib: String = ver_content.contribution.chars().take(500).collect();
                let resume_body = json!({
                    "penName": pen_name,
                    "summary": ver_content.scope,
                    "roles": [ver_content.role],
                    "tools": [],
                    "formats": [],
                    "languages": [],
                    "experiences": [{
                        "title": ver_content.title,
                        "role": ver_content.role,
                        "startMonth": ver_content.start_month,
                        "endMonth": ver_content.end_month,
                        "episodeFrom": ver_content.episode_from,
                        "episodeTo": ver_content.episode_to,
                        "contribution": ver_content.contribution,
                    }],
                    "portfolio": [{
                        "title": ver_content.title,
                        "url": ver_content.portfolio_url,
                        "contribution": short_contrib,
                        "permission": rights,
                    }],
                });
                ws.resumes.insert(
                    resume_id.clone(),
                    ResumeRecord {
                        id: resume_id.clone(),
                        user_id: actor.clone(),
                        title,
                        revision: 1,
                        source_invalidated_at_ms: None,
                        created_at_ms: now,
                        updated_at_ms: now,
                    },
                );
                ws.resume_versions.push(ResumeVersionRecord {
                    id: random_uuid_v4(),
                    resume_id: resume_id.clone(),
                    revision: 1,
                    content: resume_body,
                    created_at_ms: now,
                });
                ws.resume_career_sources.insert(
                    resume_id.clone(),
                    ResumeCareerSource {
                        resume_id: resume_id.clone(),
                        career_id: career_id.clone(),
                        career_version_id: version_id.clone(),
                    },
                );
                let result = json!({ "id": resume_id });
                ws.hiring_receipts.insert(
                    receipt_key,
                    HiringReceipt {
                        actor_id: actor.clone(),
                        action: "career-resume-import".into(),
                        mutation_id,
                        request_digest: digest,
                        result: result.clone(),
                    },
                );
                Ok(result)
            })?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("versions") => {
            let actor = require_active_user(state, ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let out = run_ledger(state, ledger, true, |ws| {
                let owns = ws
                    .careers
                    .get(&career_id)
                    .is_some_and(|c| c.user_id == actor);
                if !owns {
                    return Err(ApiError::not_found("내 경력을 찾을 수 없어요."));
                }
                let mut rows: Vec<&CareerVersionRecord> = ws
                    .career_versions
                    .values()
                    .filter(|v| v.career_id == career_id)
                    .collect();
                rows.sort_by_key(|a| std::cmp::Reverse(a.revision));
                rows.truncate(100);
                let items: Vec<Value> = rows
                    .into_iter()
                    .map(|v| {
                        json!({
                            "id": v.id,
                            "careerId": v.career_id,
                            "revision": v.revision,
                            "content": v.content,
                            "createdAt": format_iso8601_utc(v.created_at_ms),
                        })
                    })
                    .collect();
                Ok(Value::Array(items))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [id]) => {
            let actor = require_active_user(state, ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let expected = parse_positive_query_u32(req.query_first("revision"))?;
            let now = unix_timestamp_ms();
            let out = run_ledger(state, ledger, false, |ws| {
                let cur_rev = ws
                    .careers
                    .get(&career_id)
                    .filter(|c| c.user_id == actor)
                    .map(|c| c.revision)
                    .ok_or_else(|| ApiError::not_found("내 경력을 찾을 수 없어요."))?;
                if cur_rev != expected {
                    return Err(ApiError::conflict(
                        "career_conflict",
                        "경력 정보가 변경되었어요.",
                        None,
                    ));
                }
                ws.revoke_career_copies(&career_id, now);
                ws.redact_confirmations(|c| c.career_id == career_id, "source-deleted", now);
                ws.careers.remove(&career_id);
                ws.career_versions.retain(|_, v| v.career_id != career_id);
                ws.resume_career_sources
                    .retain(|_, s| s.career_id != career_id);
                Ok(json!({ "ok": true, "cacheCleanup": "not-applicable-link-only" }))
            })?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

fn save_career(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    actor: &str,
    id: Option<String>,
    content: CareerContent,
    expected_revision: u32,
) -> Result<Value, ApiError> {
    let now = unix_timestamp_ms();
    run_ledger(state, ledger, false, |ws| {
        let career_id = id.clone().unwrap_or_else(random_uuid_v4);
        let next_rev = expected_revision.saturating_add(1);
        let ver_id = random_uuid_v4();
        if let Some(existing_id) = id {
            let cur_rev = ws
                .careers
                .get(&existing_id)
                .filter(|c| c.user_id == actor)
                .map(|c| c.revision)
                .ok_or_else(|| ApiError::not_found("내 경력을 찾을 수 없어요."))?;
            if cur_rev != expected_revision {
                return Err(ApiError::conflict(
                    "career_conflict",
                    "경력 정보가 변경되었어요.",
                    None,
                ));
            }
            if cur_rev >= 100 {
                return Err(too_many("경력당 최대 100개 버전을 저장할 수 있어요."));
            }
            if content.rights == "pending" {
                ws.revoke_career_copies(&existing_id, now);
            }
            ws.careers.insert(
                existing_id.clone(),
                CareerRecord {
                    id: existing_id.clone(),
                    user_id: actor.to_string(),
                    revision: next_rev,
                    rights: content.rights.clone(),
                    visibility: content.visibility.clone(),
                    content: content.clone(),
                    updated_at_ms: now,
                    current_version_id: ver_id.clone(),
                },
            );
            ws.redact_confirmations(|c| c.career_id == existing_id, "source-changed", now);
        } else {
            if expected_revision != 0 {
                return Err(ApiError::conflict(
                    "career_version_zero",
                    "새 경력의 버전을 확인해 주세요.",
                    None,
                ));
            }
            let count = ws.careers.values().filter(|c| c.user_id == actor).count();
            if count >= 100 {
                return Err(too_many("최대 100개 경력을 보관할 수 있어요."));
            }
            ws.careers.insert(
                career_id.clone(),
                CareerRecord {
                    id: career_id.clone(),
                    user_id: actor.to_string(),
                    revision: 1,
                    rights: content.rights.clone(),
                    visibility: content.visibility.clone(),
                    content: content.clone(),
                    updated_at_ms: now,
                    current_version_id: ver_id.clone(),
                },
            );
        }
        ws.career_versions.insert(
            ver_id.clone(),
            CareerVersionRecord {
                id: ver_id.clone(),
                career_id: career_id.clone(),
                revision: next_rev,
                content: content.clone(),
                created_at_ms: now,
            },
        );
        Ok(json!({
            "id": career_id,
            "versionId": ver_id,
            "revision": next_rev,
            "publication": content.visibility,
            "cacheCleanup": "not-applicable-link-only",
        }))
    })
}

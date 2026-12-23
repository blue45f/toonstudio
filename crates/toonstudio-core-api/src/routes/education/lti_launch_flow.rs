#![forbid(unsafe_code)]
//! 교육 LTI 1.3 런치 완료 파이프라인(계정 탈취 방어, 반·구성원 동의 세대 전진, 과제 바인딩).

use std::collections::BTreeSet;
use std::sync::Mutex;

use serde_json::Value;
use url::Url;

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::http_types::{parse_query_map, HttpRequest};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;
use crate::storage_types::UserRecord;

use super::lti_launch_and_ags::{
    verify_lti_id_token, LtiLaunchClaims, LtiLaunchError, LtiMessageType, VerifyIdTokenOptions,
};
use super::lti_state_and_policy::{
    lti_roles_to_class_role, read_lti_state, resolve_lti_state_secret_with_env,
    web_app_base_url_with_env, LTI_STATE_TTL_MS,
};
use super::lti_types::{
    lti_account_provider, LtiAccountLinkRecord, LtiContextRecord, LtiLaunchRecord,
    LtiPlatformRecord, LtiResourceLinkRecord,
};
use super::model::{AssignmentRecord, ClassMemberRecord, ClassRecord, EducationLedger};
use super::{service_unavailable, with_ledger};

const MAX_LTI_USED_NONCES: usize = 10_000;

const AVATAR_COLORS: [&str; 6] = [
    "#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a",
];

fn avatar_for(seed: &str) -> String {
    let mut hash: u32 = 0;
    for unit in seed.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(unit as u32);
    }
    AVATAR_COLORS[(hash as usize) % AVATAR_COLORS.len()].to_string()
}

pub(super) fn map_launch_err(err: LtiLaunchError) -> ApiError {
    if err.code == "provider_unreachable" {
        service_unavailable(&err.message)
    } else {
        ApiError::bad_request(&err.message)
    }
}

pub(super) struct CompletedLaunch {
    pub user_id: String,
    pub session_version: u64,
    pub redirect_url: String,
    #[cfg(test)]
    pub class_id: String,
    #[cfg(test)]
    pub assignment_id: Option<String>,
    #[cfg(test)]
    pub message_type: &'static str,
    #[cfg(test)]
    pub launch_id: String,
}

pub(super) fn parse_launch_body(req: &HttpRequest) -> Option<(String, String)> {
    let is_form = req.single_header("content-type").is_some_and(|ct| {
        ct.to_ascii_lowercase()
            .contains("application/x-www-form-urlencoded")
    });
    if is_form {
        let raw = std::str::from_utf8(&req.body).ok()?;
        let form = parse_query_map(raw);
        let id_token = form.get("id_token")?.first()?.clone();
        let state = form.get("state")?.first()?.clone();
        return Some((id_token, state));
    }
    if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&req.body) {
        let id_token = map.get("id_token")?.as_str()?.to_string();
        let state = map.get("state")?.as_str()?.to_string();
        return Some((id_token, state));
    }
    let raw = std::str::from_utf8(&req.body).ok()?;
    let form = parse_query_map(raw);
    let id_token = form.get("id_token")?.first()?.clone();
    let state = form.get("state")?.first()?.clone();
    Some((id_token, state))
}

fn assignment_id_from_target_link_uri(target_link_uri: Option<&str>) -> Option<String> {
    let raw = target_link_uri?;
    let parsed = Url::parse(raw).ok()?;
    parsed
        .query_pairs()
        .find(|(k, _)| k == "assignment")
        .map(|(_, v)| v.into_owned())
        .filter(|s| !s.is_empty() && s.len() <= 512)
}

enum ResolvedUserPlan {
    Existing {
        user_id: String,
        session_version: u64,
        needs_link: bool,
    },
    CreateNew,
}

/// 변경(사용자 생성·원장 쓰기) 전에 모든 계정 탈취·반·과제 선행 조건을 검증한다.
fn validate_launch_preconditions(
    state: &CoreState,
    data: &EducationLedger,
    platform: &LtiPlatformRecord,
    claims: &LtiLaunchClaims,
    role: &str,
) -> Result<ResolvedUserPlan, ApiError> {
    let provider = lti_account_provider(&platform.id);
    let user_plan = if let Some(linked_uid) = data.find_lti_account_user_id(&provider, &claims.sub)
    {
        if let Some(linked) = state.storage.find_user_by_id(linked_uid) {
            if linked.status != "active" {
                return Err(ApiError::forbidden("사용할 수 없는 계정이에요."));
            }
            ResolvedUserPlan::Existing {
                user_id: linked.id,
                session_version: linked.session_version.max(1),
                needs_link: false,
            }
        } else {
            resolve_unlinked_user_plan(state, data, platform, claims)?
        }
    } else {
        resolve_unlinked_user_plan(state, data, platform, claims)?
    };

    let ctx_claim = claims
        .context
        .as_ref()
        .ok_or_else(|| ApiError::bad_request("LMS 강좌 정보가 없는 런치예요."))?;
    let existing_class_id = data
        .find_lti_context(&platform.id, &ctx_claim.id)
        .and_then(|m| data.classes.get(&m.class_id))
        .map(|c| c.id.as_str());
    if existing_class_id.is_none() && role != "instructor" {
        return Err(ApiError::bad_request(
            "아직 LMS 강좌에 연결된 반이 없어요. 강사가 먼저 열어 주세요.",
        ));
    }

    if claims.message_type == LtiMessageType::ResourceLink {
        if let (Some(class_id), Some(rl)) = (existing_class_id, claims.resource_link.as_ref()) {
            let link_exists = data
                .find_lti_resource_link(&platform.id, &rl.id)
                .is_some_and(|l| data.assignments.contains_key(&l.assignment_id));
            let hint_exists = assignment_id_from_target_link_uri(claims.target_link_uri.as_deref())
                .and_then(|aid| data.assignments.get(&aid))
                .is_some_and(|a| a.class_id == class_id);
            if !link_exists && !hint_exists && role != "instructor" {
                return Err(ApiError::bad_request(
                    "아직 LMS 과제에 연결된 과제가 없어요. 강사가 먼저 열어 주세요.",
                ));
            }
        }
    }
    Ok(user_plan)
}

fn resolve_unlinked_user_plan(
    state: &CoreState,
    data: &EducationLedger,
    platform: &LtiPlatformRecord,
    claims: &LtiLaunchClaims,
) -> Result<ResolvedUserPlan, ApiError> {
    if let Some(existing) = state.storage.find_user_by_email(&claims.email) {
        if existing.status != "active" {
            return Err(ApiError::forbidden("사용할 수 없는 계정이에요."));
        }
        let institution = data.require_institution(&platform.institution_id)?;
        if institution.owner_id != existing.id {
            return Err(ApiError::forbidden(
                "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 LMS 연결을 확인해 주세요.",
            ));
        }
        return Ok(ResolvedUserPlan::Existing {
            user_id: existing.id,
            session_version: existing.session_version.max(1),
            needs_link: true,
        });
    }
    Ok(ResolvedUserPlan::CreateNew)
}

fn apply_user_plan(
    state: &CoreState,
    data: &mut EducationLedger,
    platform: &LtiPlatformRecord,
    claims: &LtiLaunchClaims,
    plan: ResolvedUserPlan,
    now_ms: u64,
) -> Result<(String, u64), ApiError> {
    let provider = lti_account_provider(&platform.id);
    let (user_id, session_version, needs_link) = match plan {
        ResolvedUserPlan::Existing {
            user_id,
            session_version,
            needs_link,
        } => (user_id, session_version, needs_link),
        ResolvedUserPlan::CreateNew => {
            let new_id = random_uuid_v4();
            let display_name = claims
                .name
                .clone()
                .unwrap_or_else(|| claims.email.split('@').next().unwrap_or("LTI").to_string());
            let now_iso = format_iso8601_utc(now_ms);
            let mut providers = BTreeSet::new();
            providers.insert(provider.clone());
            let created = state
                .storage
                .create_user(UserRecord {
                    id: new_id.clone(),
                    email: claims.email.clone(),
                    name: Some(display_name),
                    image: claims.picture.clone(),
                    avatar: avatar_for(&claims.email),
                    role: "user".to_string(),
                    password_hash: None,
                    email_verified_at: Some(now_iso.clone()),
                    status: "active".to_string(),
                    session_version: 1,
                    linked_providers: providers,
                    created_at: now_iso,
                    bio: None,
                    creator_role_profile: None,
                    region_settings: None,
                    deleted_at: None,
                })
                .map_err(|_| service_unavailable("LTI 사용자를 만들지 못했어요."))?;
            if !created {
                return Err(ApiError::forbidden(
                    "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 LMS 연결을 확인해 주세요.",
                ));
            }
            (new_id, 1, true)
        }
    };
    if needs_link
        && data
            .find_lti_account_user_id(&provider, &claims.sub)
            .is_none()
    {
        let link_id = random_uuid_v4();
        data.lti_account_links.insert(
            link_id.clone(),
            LtiAccountLinkRecord {
                id: link_id,
                provider,
                provider_account_id: claims.sub.clone(),
                user_id: user_id.clone(),
                created_at_ms: now_ms,
            },
        );
    }
    Ok((user_id, session_version))
}

fn ensure_class_member(
    data: &mut EducationLedger,
    class_id: &str,
    user_id: &str,
    role: &str,
    now_ms: u64,
) {
    if let Some(member_id) = data.find_class_member(class_id, user_id).map(|m| m.id.clone()) {
        if let Some(member) = data.members.get_mut(&member_id) {
            if member.status != "active" || member.role != role {
                member.status = "active".to_string();
                member.role = role.to_string();
                member.joined_at_ms = now_ms.max(member.joined_at_ms.saturating_add(1));
                member.updated_at_ms = now_ms;
            }
        }
        return;
    }
    let id = random_uuid_v4();
    data.members.insert(
        id.clone(),
        ClassMemberRecord {
            id,
            class_id: class_id.to_string(),
            user_id: user_id.to_string(),
            role: role.to_string(),
            status: "active".to_string(),
            joined_at_ms: now_ms,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        },
    );
}

fn resolve_class_in_ledger(
    data: &mut EducationLedger,
    platform: &LtiPlatformRecord,
    claims: &LtiLaunchClaims,
    user_id: &str,
    role: &str,
    now_ms: u64,
) -> Result<String, ApiError> {
    let ctx_claim = claims
        .context
        .as_ref()
        .ok_or_else(|| ApiError::bad_request("LMS 강좌 정보가 없는 런치예요."))?;
    let existing_class_id = data
        .find_lti_context(&platform.id, &ctx_claim.id)
        .and_then(|m| data.classes.get(&m.class_id))
        .map(|c| c.id.clone());
    let class_id = if let Some(cid) = existing_class_id {
        cid
    } else {
        let cid = random_uuid_v4();
        let title = ctx_claim
            .title
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "LMS 강좌".to_string());
        data.classes.insert(
            cid.clone(),
            ClassRecord {
                id: cid.clone(),
                institution_id: platform.institution_id.clone(),
                name: title,
                template_id: "webtoon-foundation".to_string(),
                description: "LMS에서 연결된 반".to_string(),
                status: "active".to_string(),
                created_by: user_id.to_string(),
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
        );
        let ctx_id = random_uuid_v4();
        data.lti_contexts.insert(
            ctx_id.clone(),
            LtiContextRecord {
                id: ctx_id,
                platform_id: platform.id.clone(),
                context_id: ctx_claim.id.clone(),
                class_id: cid.clone(),
                title: ctx_claim.title.clone().unwrap_or_default(),
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
        );
        cid
    };
    ensure_class_member(data, &class_id, user_id, role, now_ms);
    Ok(class_id)
}

fn resolve_assignment_in_ledger(
    data: &mut EducationLedger,
    platform: &LtiPlatformRecord,
    claims: &LtiLaunchClaims,
    class_id: &str,
    user_id: &str,
    role: &str,
    now_ms: u64,
) -> Option<String> {
    let rl = claims.resource_link.as_ref()?;
    let incoming_lineitem = claims.ags.as_ref().and_then(|a| a.lineitem.clone());
    if let Some(link) = data.find_lti_resource_link(&platform.id, &rl.id).cloned() {
        if let Some(ref li) = incoming_lineitem {
            if link.lineitem_url.as_deref() != Some(li.as_str()) {
                if let Some(link_mut) = data.lti_resource_links.get_mut(&link.id) {
                    link_mut.lineitem_url = Some(li.clone());
                    link_mut.updated_at_ms = now_ms;
                }
            }
        }
        if data.assignments.contains_key(&link.assignment_id) {
            if role == "student" {
                data.ensure_assigned_submissions(
                    &link.assignment_id,
                    &[user_id.to_string()],
                    now_ms,
                );
            }
            return Some(link.assignment_id);
        }
    }
    if let Some(hinted_id) = assignment_id_from_target_link_uri(claims.target_link_uri.as_deref()) {
        if let Some(hinted) = data.assignments.get(&hinted_id).cloned() {
            if hinted.class_id == class_id {
                let lid = random_uuid_v4();
                data.lti_resource_links.insert(
                    lid.clone(),
                    LtiResourceLinkRecord {
                        id: lid,
                        platform_id: platform.id.clone(),
                        resource_link_id: rl.id.clone(),
                        assignment_id: hinted.id.clone(),
                        title: rl.title.clone().unwrap_or_else(|| hinted.title.clone()),
                        lineitem_url: incoming_lineitem,
                        created_at_ms: now_ms,
                        updated_at_ms: now_ms,
                    },
                );
                if role == "student" {
                    data.ensure_assigned_submissions(&hinted.id, &[user_id.to_string()], now_ms);
                }
                return Some(hinted.id);
            }
        }
    }
    let aid = random_uuid_v4();
    let title = rl
        .title
        .clone()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "LMS 과제".to_string());
    data.assignments.insert(
        aid.clone(),
        AssignmentRecord {
            id: aid.clone(),
            class_id: class_id.to_string(),
            title: title.clone(),
            week: 1,
            lesson_id: None,
            due_date: String::new(),
            notes: "LMS에서 연결된 과제".to_string(),
            status: "open".to_string(),
            created_by: user_id.to_string(),
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        },
    );
    let lid = random_uuid_v4();
    data.lti_resource_links.insert(
        lid.clone(),
        LtiResourceLinkRecord {
            id: lid,
            platform_id: platform.id.clone(),
            resource_link_id: rl.id.clone(),
            assignment_id: aid.clone(),
            title,
            lineitem_url: incoming_lineitem,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        },
    );
    Some(aid)
}

fn record_used_lti_nonce(data: &mut EducationLedger, nonce_key: String, now_ms: u64) {
    if !data.lti_used_nonces.contains_key(&nonce_key) {
        while data.lti_used_nonces.len() >= MAX_LTI_USED_NONCES {
            let Some(oldest_key) = data
                .lti_used_nonces
                .iter()
                .min_by_key(|(_, exp)| **exp)
                .map(|(k, _)| k.clone())
            else {
                break;
            };
            data.lti_used_nonces.remove(&oldest_key);
        }
    }
    data.lti_used_nonces
        .insert(nonce_key, now_ms.saturating_add(LTI_STATE_TTL_MS as u64));
}

pub(super) fn complete_launch_core<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    id_token: &str,
    raw_state: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<CompletedLaunch, ApiError> {
    let secret = resolve_lti_state_secret_with_env(&state.config, get_env)
        .map_err(|e| service_unavailable(&e))?;
    let parsed_state = read_lti_state(raw_state, &secret, now_ms)
        .ok_or_else(|| ApiError::bad_request("LTI 인증이 만료되었거나 올바르지 않아요."))?;

    // 1단계: 락 안에서 플랫폼만 읽고, 락 밖에서 JWKS 조회 및 RS256 서명 검증 수행.
    let platform = with_ledger(state, ledger, true, |data| {
        Ok(data.require_lti_platform(&parsed_state.platform_id)?.clone())
    })?;
    if platform.status != "active" {
        return Err(ApiError::forbidden("사용 중지된 LMS 플랫폼이에요."));
    }
    let claims = verify_lti_id_token(
        id_token,
        &VerifyIdTokenOptions {
            issuer: &platform.issuer,
            audience: &platform.client_id,
            deployment_id: &platform.deployment_id,
            nonce: &parsed_state.nonce,
            key_set_url: &platform.key_set_url,
            now_ms,
        },
        state.outbound.as_ref(),
    )
    .map_err(map_launch_err)?;

    let role = lti_roles_to_class_role(&claims.roles)
        .ok_or_else(|| ApiError::bad_request("LMS 역할이 강사·학습자가 아니에요."))?;

    // 2단계: 선행 조건 일괄 검증 뒤 원장 원자적 갱신(실패 시 고아 사용자 미생성).
    let web = web_app_base_url_with_env(&state.config, get_env);
    with_ledger(state, ledger, false, |data| {
        let current_platform = data.require_lti_platform(&platform.id)?.clone();
        if current_platform.status != "active" {
            return Err(ApiError::forbidden("사용 중지된 LMS 플랫폼이에요."));
        }
        data.lti_used_nonces.retain(|_, exp| *exp > now_ms);
        let nonce_key = format!("{}:{}", current_platform.id, parsed_state.nonce);
        if data.lti_used_nonces.contains_key(&nonce_key) {
            return Err(ApiError::bad_request("이미 사용된 LTI 인증 요청이에요."));
        }
        let user_plan =
            validate_launch_preconditions(state, data, &current_platform, &claims, role)?;
        let (user_id, session_version) =
            apply_user_plan(state, data, &current_platform, &claims, user_plan, now_ms)?;
        record_used_lti_nonce(data, nonce_key, now_ms);
        let class_id =
            resolve_class_in_ledger(data, &current_platform, &claims, &user_id, role, now_ms)?;
        let assignment_id = if claims.message_type == LtiMessageType::ResourceLink {
            resolve_assignment_in_ledger(
                data,
                &current_platform,
                &claims,
                &class_id,
                &user_id,
                role,
                now_ms,
            )
        } else {
            None
        };
        let message_type = match claims.message_type {
            LtiMessageType::ResourceLink => "resource-link",
            LtiMessageType::DeepLinking => "deep-linking",
        };
        let launch_id = random_uuid_v4();
        data.lti_launches.insert(
            launch_id.clone(),
            LtiLaunchRecord {
                id: launch_id.clone(),
                platform_id: current_platform.id,
                deployment_id: current_platform.deployment_id,
                message_type: message_type.to_string(),
                user_id: user_id.clone(),
                lti_sub: claims.sub.clone(),
                context_id: claims.context.as_ref().map(|c| c.id.clone()),
                resource_link_id: claims.resource_link.as_ref().map(|r| r.id.clone()),
                roles: claims.roles.clone(),
                lineitem_url: claims.ags.as_ref().and_then(|a| a.lineitem.clone()),
                target_link_uri: claims.target_link_uri.clone(),
                deep_link_return_url: claims
                    .deep_linking_settings
                    .as_ref()
                    .map(|s| s.deep_link_return_url.clone()),
                deep_link_data: claims
                    .deep_linking_settings
                    .as_ref()
                    .and_then(|s| s.data.clone()),
                created_at_ms: now_ms,
            },
        );
        let redirect_url = if message_type == "deep-linking" {
            format!("{web}/learn/lti/deep-linking?launch={launch_id}")
        } else {
            format!("{web}/learn/classroom?classId={class_id}")
        };
        let _ = &assignment_id;
        Ok(CompletedLaunch {
            user_id,
            session_version,
            redirect_url,
            #[cfg(test)]
            class_id,
            #[cfg(test)]
            assignment_id,
            #[cfg(test)]
            message_type,
            #[cfg(test)]
            launch_id,
        })
    })
}

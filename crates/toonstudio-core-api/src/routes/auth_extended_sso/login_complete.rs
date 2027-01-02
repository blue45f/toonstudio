#![forbid(unsafe_code)]
//! 조직 SSO 로그인 완료·세션 쿠키 발급·교차 저장소 보상 롤백 모듈.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::http_types::HttpResponse;
use crate::routes::domain_store::run_ledger;
use crate::routes::production_collaboration::ledger::{
    OrganizationMemberRecord, ProductionCollaborationLedger,
};
use crate::security_middleware::{session_cookie_name, ApiError};
use crate::storage_types::UserRecord;

use super::crypto_x509::clear_sso_flow_cookies;
use super::oidc::sso_domain_of_email;
use super::{
    sso_account_provider, OrganizationSsoProviderRecord, SsoRuntime, LIMIT_MEMBERS_PER_ORG,
};

const AVATAR_COLORS: [&str; 6] = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];

fn avatar_for(seed: &str) -> &'static str {
    let mut hash: u32 = 0;
    for unit in seed.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(u32::from(unit));
    }
    AVATAR_COLORS[(hash as usize) % AVATAR_COLORS.len()]
}

pub(super) fn fail_clear_cookies(
    web_base: &str,
    code: &str,
    is_prod: bool,
    saml_same_site_none: bool,
) -> HttpResponse {
    let mut res = HttpResponse::redirect(&format!(
        "{web_base}/auth/callback#error={}",
        crate::http_types::percent_encode_component(code)
    ));
    clear_sso_flow_cookies(&mut res, is_prod, saml_same_site_none);
    res
}

pub(super) struct VerifiedIdentity {
    pub(super) sub: String,
    pub(super) email: String,
    pub(super) name: Option<String>,
    pub(super) picture: Option<String>,
    /// 검증 단언이 있는 이메일인지. SAML 서명 단언은 true로 둔다.
    pub(super) email_verified_assertion: bool,
}

pub(super) struct OrgMutationUndo {
    pub(super) organization_id: String,
    pub(super) inserted_member_key: String,
    pub(super) accepted_invite_ids: Vec<String>,
    pub(super) accepted_user_id: String,
    pub(super) accepted_at: String,
    pub(super) prev_org_rev: Option<(i64, String)>,
    pub(super) applied_org_rev: Option<i64>,
}

impl OrgMutationUndo {
    pub(super) fn apply(self, data: &mut ProductionCollaborationLedger) {
        if data
            .org_members
            .get(&self.inserted_member_key)
            .is_some_and(|m| m.user_id == self.accepted_user_id && m.joined_at == self.accepted_at)
        {
            data.org_members.remove(&self.inserted_member_key);
        }
        for inv_id in self.accepted_invite_ids {
            if let Some(inv) = data.org_invites.get_mut(&inv_id) {
                // 동시 변경된 초대를 덮어쓰지 않도록 본인이 방금 수락한 상태와 일치할 때만 되돌린다.
                if inv.accepted_by.as_deref() == Some(self.accepted_user_id.as_str())
                    && inv.accepted_at.as_deref() == Some(self.accepted_at.as_str())
                {
                    inv.accepted_at = None;
                    inv.accepted_by = None;
                }
            }
        }
        if let (Some((prev_rev, prev_updated_at)), Some(applied_rev)) =
            (self.prev_org_rev, self.applied_org_rev)
        {
            if let Some(org) = data.organizations.get_mut(&self.organization_id) {
                // 조직이 동시 수정되어 revision이 달라진 경우 최신 revision/updated_at을 보존한다.
                if org.revision == applied_rev {
                    org.revision = prev_rev;
                    org.updated_at = prev_updated_at;
                }
            }
        }
    }
}

#[derive(Default)]
struct ProvisionedRollback {
    provisional_user_id: Option<String>,
    org_undo: Option<OrgMutationUndo>,
}

impl ProvisionedRollback {
    fn compensate(&mut self, rt: &SsoRuntime<'_>) {
        if let Some(undo) = self.org_undo.take() {
            let org_id = undo.organization_id.clone();
            let user_id = undo.accepted_user_id.clone();
            if let Some(ledger_mutex) = rt.org_ledger {
                if let Some(core) = rt.core {
                    if let Err(err) = run_ledger(core, ledger_mutex, false, |data| {
                        undo.apply(data);
                        Ok(Value::Null)
                    }) {
                        eprintln!(
                            "{}",
                            json!({
                                "level": "error",
                                "event": "sso_compensation_org_undo_failed",
                                "organizationId": org_id,
                                "userId": user_id,
                                "status": err.status,
                            })
                        );
                    }
                } else {
                    match ledger_mutex.lock() {
                        Ok(mut guard) => undo.apply(&mut guard),
                        Err(_) => {
                            eprintln!(
                                "{}",
                                json!({
                                    "level": "error",
                                    "event": "sso_compensation_org_lock_poisoned",
                                    "organizationId": org_id,
                                    "userId": user_id,
                                })
                            );
                        }
                    }
                }
            }
        }
        if let Some(uid) = self.provisional_user_id.take() {
            if let Err(err) = rt.storage.rollback_provisional_user(&uid) {
                eprintln!(
                    "{}",
                    json!({
                        "level": "error",
                        "event": "sso_compensation_user_rollback_failed",
                        "userId": uid,
                        "error": err.to_string(),
                    })
                );
            }
        }
    }
}

pub(super) fn finish_login_redirect(
    provider: &OrganizationSsoProviderRecord,
    identity: VerifiedIdentity,
    rt: &SsoRuntime<'_>,
    web_base: &str,
    now_ms: u64,
    saml_same_site_none: bool,
    wrap_auth_journal: bool,
) -> HttpResponse {
    let is_prod = rt.config.is_production();
    let mut rollback = ProvisionedRollback::default();
    let outcome = if wrap_auth_journal {
        if let Some(core) = rt.core {
            let mut login_err = None;
            let jres = core.journal.run(core, core.auth_extended.as_ref(), false, || {
                match complete_login_with_identity(provider, identity, rt, now_ms, &mut rollback) {
                    Ok(user) => Ok(user),
                    Err(code) => {
                        login_err = Some(code);
                        Err(ApiError::error_message(500, "sso_login_error"))
                    }
                }
            });
            match jres {
                Ok(user) => Ok(user),
                Err(_) => {
                    // step-3 auth_extended 저널 커밋 실패 시 선행 커밋된 조직 원장과 임시 계정을 역순 복구한다.
                    rollback.compensate(rt);
                    Err(login_err.unwrap_or("failed"))
                }
            }
        } else {
            let res = complete_login_with_identity(provider, identity, rt, now_ms, &mut rollback);
            if res.is_err() {
                rollback.compensate(rt);
            }
            res
        }
    } else {
        let res = complete_login_with_identity(provider, identity, rt, now_ms, &mut rollback);
        if res.is_err() {
            rollback.compensate(rt);
        }
        res
    };
    match outcome {
        Ok(user) => {
            let mut res = HttpResponse::redirect(&format!("{web_base}/auth/callback#session=1"));
            clear_sso_flow_cookies(&mut res, is_prod, saml_same_site_none);
            let jwt = sign_session_jwt(
                &user.id,
                user.session_version,
                &rt.config.auth_session_secret,
                now_ms,
            );
            let Some(wrapped) = encrypt_session_cookie_token(&jwt, &rt.config.auth_session_secret) else {
                let mut err = HttpResponse::json(503, &json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
                err.set_static_header("Cache-Control", "private, no-store, max-age=0");
                clear_sso_flow_cookies(&mut err, is_prod, saml_same_site_none);
                return err;
            };
            res.set_cookie(
                session_cookie_name(rt.config),
                &wrapped,
                SESSION_TOKEN_TTL_MS / 1_000,
                is_prod,
            );
            res
        }
        Err(code) => fail_clear_cookies(web_base, &format!("sso_{code}"), is_prod, saml_same_site_none),
    }
}

fn complete_login_with_identity(
    provider: &OrganizationSsoProviderRecord,
    identity: VerifiedIdentity,
    rt: &SsoRuntime<'_>,
    now_ms: u64,
    rollback: &mut ProvisionedRollback,
) -> Result<UserRecord, &'static str> {
    let domain = sso_domain_of_email(&identity.email).ok_or("domain_not_allowed")?;
    if !provider.allowed_domains.iter().any(|d| d == &domain) {
        return Err("domain_not_allowed");
    }
    let ledger_mutex = rt.org_ledger.ok_or("provider_unavailable")?;
    let account_provider = sso_account_provider(&provider.id);

    let linked_user_id = {
        let guard = rt.sso.inner.read().map_err(|_| "failed")?;
        guard
            .sso_accounts
            .get(&(account_provider.clone(), identity.sub.clone()))
            .cloned()
    };
    let mut user_id = linked_user_id;
    let mut existing_user_id = None;
    if user_id.is_none() {
        if let Some(existing) = rt.storage.find_user_by_email(&identity.email) {
            if existing.status != "active"
                || rt.auth_ext.is_some_and(|e| e.is_user_merged(&existing.id))
            {
                return Err("account_blocked");
            }
            existing_user_id = Some(existing.id);
        }
    }

    let membership_uid = user_id.as_deref().or(existing_user_id.as_deref());
    let read_org = || -> Result<(Option<String>, Option<String>, usize, i64), ApiError> {
        let guard = ledger_mutex
            .lock()
            .map_err(|_| ApiError::state_poisoned("Organization state poisoned"))?;
        let role = membership_uid.and_then(|uid| {
            guard
                .org_members
                .get(&format!("{}:{uid}", provider.organization_id))
                .map(|m| m.role.clone())
        });
        let inv_role = guard
            .org_invites
            .values()
            .find(|i| {
                i.organization_id == provider.organization_id
                    && i.email.eq_ignore_ascii_case(&identity.email)
                    && i.revoked_at.is_none()
                    && i.accepted_at.is_none()
                    && i.expires_at_ms > now_ms
            })
            .map(|i| i.role.clone());
        let count = guard
            .org_members
            .values()
            .filter(|m| m.organization_id == provider.organization_id)
            .count();
        let rev = guard
            .organizations
            .get(&provider.organization_id)
            .map(|o| o.revision)
            .unwrap_or(0);
        Ok((role, inv_role, count, rev))
    };
    let (existing_role, invite_role, member_count, org_rev) = if let Some(core) = rt.core {
        core.journal
            .run(core, ledger_mutex, true, read_org)
            .map_err(|_| "failed")?
    } else {
        read_org().map_err(|_| "failed")?
    };

    if existing_user_id.is_some() && !identity.email_verified_assertion {
        return Err("email_verification_required");
    }
    if existing_role.is_none() && !identity.email_verified_assertion {
        // 초대 수락·자동 가입·신규 계정은 검증 단언이 있을 때만 연다.
        // 이미 연결된 구성원 로그인은 위에서 그대로 허용된다.
        return Err("email_verification_required");
    }
    if let Some(ex_uid) = existing_user_id {
        if existing_role.is_none() {
            return Err("account_link_required");
        }
        user_id = Some(ex_uid);
    }
    let resolved_role = existing_role
        .clone()
        .or(invite_role)
        .or_else(|| provider.auto_provision.then(|| "member".to_string()))
        .ok_or("membership_required")?;
    if existing_role.is_none() && member_count >= LIMIT_MEMBERS_PER_ORG {
        return Err("membership_required");
    }

    let now_iso = format_iso8601_utc(now_ms);
    let final_user_id = if let Some(uid) = user_id {
        uid
    } else {
        let new_uid = random_uuid_v4();
        let display = identity
            .name
            .clone()
            .unwrap_or_else(|| identity.email.split('@').next().unwrap_or("SSO").to_string());
        let created = rt
            .storage
            .create_user(UserRecord {
                id: new_uid.clone(),
                email: identity.email.clone(),
                name: Some(display),
                image: identity.picture.clone(),
                avatar: avatar_for(&identity.email).into(),
                role: "user".into(),
                password_hash: None,
                email_verified_at: identity.email_verified_assertion.then(|| now_iso.clone()),
                status: "active".into(),
                session_version: 1,
                linked_providers: BTreeSet::new(),
                created_at: now_iso.clone(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .map_err(|_| "failed")?;
        if !created {
            return Err("account_link_required");
        }
        rollback.provisional_user_id = Some(new_uid.clone());
        new_uid
    };
    let Some(active_user) = rt
        .storage
        .find_user_by_id(&final_user_id)
        .filter(|u| u.status == "active" && !rt.auth_ext.is_some_and(|e| e.is_user_merged(&u.id)))
    else {
        rollback.compensate(rt);
        return Err("account_blocked");
    };

    let mut final_rev = org_rev;
    if existing_role.is_none() {
        let mut cap_exceeded = false;
        let mut org_undo: Option<OrgMutationUndo> = None;
        let mut mutate_org = |data: &mut ProductionCollaborationLedger| -> Result<Value, ApiError> {
            let key = format!("{}:{final_user_id}", provider.organization_id);
            if !data.org_members.contains_key(&key) {
                let current_count = data
                    .org_members
                    .values()
                    .filter(|m| m.organization_id == provider.organization_id)
                    .count();
                if current_count >= LIMIT_MEMBERS_PER_ORG {
                    cap_exceeded = true;
                    return Err(ApiError::forbidden("membership_required"));
                }
                data.org_members.insert(
                    key.clone(),
                    OrganizationMemberRecord {
                        organization_id: provider.organization_id.clone(),
                        user_id: final_user_id.clone(),
                        role: resolved_role.clone(),
                        joined_at: now_iso.clone(),
                    },
                );
                let mut accepted_invite_ids = Vec::new();
                for (inv_id, inv) in data.org_invites.iter_mut() {
                    if inv.organization_id == provider.organization_id
                        && inv.email.eq_ignore_ascii_case(&identity.email)
                        && inv.accepted_at.is_none()
                    {
                        inv.accepted_at = Some(now_iso.clone());
                        inv.accepted_by = Some(final_user_id.clone());
                        accepted_invite_ids.push(inv_id.clone());
                    }
                }
                let mut prev_org_rev = None;
                let mut applied_org_rev = None;
                if let Some(org) = data.organizations.get_mut(&provider.organization_id) {
                    prev_org_rev = Some((org.revision, org.updated_at.clone()));
                    org.revision = org.revision.saturating_add(1);
                    org.updated_at = now_iso.clone();
                    final_rev = org.revision;
                    applied_org_rev = Some(org.revision);
                }
                org_undo = Some(OrgMutationUndo {
                    organization_id: provider.organization_id.clone(),
                    inserted_member_key: key,
                    accepted_invite_ids,
                    accepted_user_id: final_user_id.clone(),
                    accepted_at: now_iso.clone(),
                    prev_org_rev,
                    applied_org_rev,
                });
            }
            Ok(Value::Null)
        };
        let org_res = if let Some(core) = rt.core {
            run_ledger(core, ledger_mutex, false, mutate_org)
        } else {
            let mut guard = ledger_mutex.lock().map_err(|_| {
                rollback.compensate(rt);
                "failed"
            })?;
            mutate_org(&mut guard)
        };
        if org_res.is_err() {
            // step-2 조직 원장 실패 시 journal.run이 원장을 롤백하므로 임시 계정만 회수한다.
            rollback.org_undo = None;
            rollback.compensate(rt);
            return Err(if cap_exceeded {
                "membership_required"
            } else {
                "failed"
            });
        }
        rollback.org_undo = org_undo;
    }

    let mut guard = match rt.sso.inner.write() {
        Ok(g) => g,
        Err(_) => {
            rollback.compensate(rt);
            return Err("failed");
        }
    };
    guard
        .sso_accounts
        .entry((account_provider, identity.sub))
        .or_insert_with(|| final_user_id.clone());
    guard.append_audit(
        &provider.organization_id,
        &final_user_id,
        "organization.sso.login",
        &provider.id,
        final_rev,
        &now_iso,
    );
    Ok(active_user)
}

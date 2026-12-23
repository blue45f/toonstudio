#![forbid(unsafe_code)]
//! 회원 메시지용 사용자 조회·팔로우 관계·작품/프로젝트 컨텍스트 검증 모듈.

use serde::Serialize;
use serde_json::{json, Value};

use crate::crypto::{parse_iso8601_ms, unix_timestamp_ms};
use crate::http_types::percent_encode_component;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

#[derive(Debug, Clone)]
pub(super) struct UserSnapshot {
    pub id: String,
    pub name: Option<String>,
    pub image: Option<String>,
    pub avatar: Option<String>,
    pub status: String,
    pub email_verified: bool,
    pub has_oauth_account: bool,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub(super) struct ContextProjection {
    #[serde(rename = "type")]
    pub context_type: String,
    pub id: Option<String>,
    pub label: String,
    pub href: Option<String>,
}

pub(super) fn require_auth_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

pub(super) fn lookup_user(
    state: &CoreState,
    user_id: &str,
) -> Result<Option<UserSnapshot>, ApiError> {
    if let Some(pg) = &state.pg_read {
        let unavailable = || database_unavailable_503("member_messaging");
        let row = pg
            .query_opt(
                r#"
                SELECT
                  member."id"::text,
                  member."name"::text,
                  member."image"::text,
                  member."avatar"::text,
                  member."status"::text,
                  (member."emailVerified" IS NOT NULL) AS "emailVerified",
                  (EXTRACT(EPOCH FROM member."createdAt") * 1000)::bigint AS "createdAtMs",
                  EXISTS (
                    SELECT 1 FROM public.account WHERE account."userId" = member."id"
                  ) AS "hasOAuthAccount"
                FROM public."user" AS member
                WHERE member."id"::text = $1
                LIMIT 1
                "#,
                &[&user_id],
            )
            .map_err(|_| unavailable())?;
        let Some(r) = row else {
            return Ok(None);
        };
        let created_ms: Option<i64> = r.try_get(6).map_err(|_| unavailable())?;
        return Ok(Some(UserSnapshot {
            id: r.try_get(0).map_err(|_| unavailable())?,
            name: r.try_get(1).map_err(|_| unavailable())?,
            image: r.try_get(2).map_err(|_| unavailable())?,
            avatar: r.try_get(3).map_err(|_| unavailable())?,
            status: r.try_get(4).map_err(|_| unavailable())?,
            email_verified: r.try_get(5).map_err(|_| unavailable())?,
            created_at_ms: created_ms
                .map(|v| v.max(0) as u64)
                .unwrap_or_else(unix_timestamp_ms),
            has_oauth_account: r.try_get(7).map_err(|_| unavailable())?,
        }));
    }
    let Some(u) = state.storage.find_user_by_id(user_id) else {
        return Ok(None);
    };
    let has_oauth = !state.auth_extended.linked_providers_for(&u).is_empty();
    let created_at_ms = parse_iso8601_ms(&u.created_at)
        .map(|v| v.max(0) as u64)
        .unwrap_or_else(unix_timestamp_ms);
    Ok(Some(UserSnapshot {
        id: u.id,
        name: u.name,
        image: u.image,
        avatar: (!u.avatar.is_empty()).then_some(u.avatar),
        status: u.status,
        email_verified: u
            .email_verified_at
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty()),
        has_oauth_account: has_oauth,
        created_at_ms,
    }))
}

pub(super) fn require_existing_user(
    state: &CoreState,
    user_id: &str,
) -> Result<UserSnapshot, ApiError> {
    lookup_user(state, user_id)?.ok_or_else(|| ApiError::not_found("회원을 찾을 수 없어요."))
}

pub(super) fn require_active_user(
    state: &CoreState,
    user_id: &str,
) -> Result<UserSnapshot, ApiError> {
    let user = require_existing_user(state, user_id)?;
    if user.status != "active" {
        return Err(ApiError::forbidden("현재 메시지를 사용할 수 없는 계정이에요."));
    }
    Ok(user)
}

pub(super) fn require_active_actor(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<UserSnapshot, ApiError> {
    let uid = require_auth_user_id(ctx)?;
    require_active_user(state, uid)
}

pub(super) fn display_name(name: Option<&str>, user_id: &str, status: &str) -> String {
    if status == "deleted" {
        return "탈퇴한 사용자".to_string();
    }
    if let Some(trimmed) = name.map(str::trim).filter(|s| !s.is_empty()) {
        return trimmed.chars().take(160).collect();
    }
    user_id.chars().take(160).collect()
}

pub(super) fn project_user(user: &UserSnapshot) -> Value {
    let deleted = user.status == "deleted";
    json!({
        "id": user.id,
        "name": display_name(user.name.as_deref(), &user.id, &user.status),
        "image": if deleted { None } else { user.image.as_deref() },
        "avatar": if deleted { None } else { user.avatar.as_deref() },
    })
}

pub(super) fn project_missing_user(user_id: &str) -> Value {
    json!({
        "id": user_id,
        "name": display_name(None, user_id, "deleted"),
        "image": Value::Null,
        "avatar": Value::Null,
    })
}

pub(super) fn check_follow_relation(
    state: &CoreState,
    actor_id: &str,
    recipient_id: &str,
) -> Result<(bool, bool), ApiError> {
    let (mut follows, mut followed_back) = {
        let guard = state
            .creator_studio
            .inner
            .read()
            .map_err(|_| database_unavailable_503("member_messaging"))?;
        (
            guard
                .follows
                .contains(&(actor_id.to_string(), recipient_id.to_string())),
            guard
                .follows
                .contains(&(recipient_id.to_string(), actor_id.to_string())),
        )
    };
    if (!follows || !followed_back) && state.pg_read.is_some() {
        if let Some(pg) = &state.pg_read {
            let unavailable = || database_unavailable_503("member_messaging");
            if let Some(row) = pg
                .query_opt(
                    r#"
                    SELECT
                      EXISTS (
                        SELECT 1 FROM public.creator_follow
                        WHERE "followerId" = $1 AND "creatorId" = $2
                      ) AS "follows",
                      EXISTS (
                        SELECT 1 FROM public.creator_follow
                        WHERE "followerId" = $2 AND "creatorId" = $1
                      ) AS "followedBack"
                    "#,
                    &[&actor_id, &recipient_id],
                )
                .map_err(|_| unavailable())?
            {
                let f: bool = row.try_get(0).map_err(|_| unavailable())?;
                let fb: bool = row.try_get(1).map_err(|_| unavailable())?;
                follows |= f;
                followed_back |= fb;
            }
        }
    }
    Ok((follows, followed_back))
}

pub(super) fn resolve_context(
    state: &CoreState,
    actor_id: &str,
    recipient_id: &str,
    context_type: &str,
    context_id: Option<&str>,
) -> Result<ContextProjection, ApiError> {
    if context_type == "profile" {
        let target = require_existing_user(state, recipient_id)?;
        return Ok(ContextProjection {
            context_type: "profile".to_string(),
            id: Some(recipient_id.to_string()),
            label: display_name(target.name.as_deref(), &target.id, &target.status),
            href: Some(format!("/u/{}", percent_encode_component(recipient_id))),
        });
    }
    if context_type == "general" {
        return Ok(ContextProjection {
            context_type: "general".to_string(),
            id: None,
            label: "일반 문의".to_string(),
            href: None,
        });
    }
    let cid = context_id
        .ok_or_else(|| ApiError::not_found("연결할 작품이나 프로젝트를 찾을 수 없어요."))?;

    let local_work = {
        let guard = state
            .creator_studio
            .inner
            .read()
            .map_err(|_| database_unavailable_503("member_messaging"))?;
        guard.works.get(cid).map(|w| {
            let team = guard.team_members.get(cid);
            let is_collab = |uid: &str| {
                team.is_some_and(|list| {
                    list.iter().any(|m| {
                        m.user_id == uid && matches!(m.status.as_str(), "accepted" | "active")
                    })
                })
            };
            (
                w.id.clone(),
                w.author_id.clone(),
                w.title.clone(),
                w.status.clone(),
                w.visibility == "hidden" || w.visibility == "private",
                is_collab(actor_id),
                is_collab(recipient_id),
            )
        })
    };

    let resolved = match local_work {
        Some(w) => Some(w),
        None => match &state.pg_read {
            Some(pg) => {
                let unavailable = || database_unavailable_503("member_messaging");
                pg.query_opt(
                    r#"
                    SELECT
                      work."id"::text,
                      work."userId"::text,
                      work."title"::text,
                      work."status"::text,
                      work."hidden",
                      EXISTS (
                        SELECT 1 FROM public.creator_work_collaborator AS c
                        WHERE c."workId" = work."id" AND c."userId" = $2 AND c."status" = 'active'
                      ),
                      EXISTS (
                        SELECT 1 FROM public.creator_work_collaborator AS c
                        WHERE c."workId" = work."id" AND c."userId" = $3 AND c."status" = 'active'
                      )
                    FROM public.creator_work AS work
                    WHERE work."id"::text = $1
                    LIMIT 1
                    "#,
                    &[&cid, &actor_id, &recipient_id],
                )
                .map_err(|_| unavailable())?
                .map(|r| -> Result<_, ApiError> {
                    Ok((
                        r.try_get::<_, String>(0).map_err(|_| unavailable())?,
                        r.try_get::<_, String>(1).map_err(|_| unavailable())?,
                        r.try_get::<_, String>(2).map_err(|_| unavailable())?,
                        r.try_get::<_, String>(3).map_err(|_| unavailable())?,
                        r.try_get::<_, bool>(4).map_err(|_| unavailable())?,
                        r.try_get::<_, bool>(5).map_err(|_| unavailable())?,
                        r.try_get::<_, bool>(6).map_err(|_| unavailable())?,
                    ))
                })
                .transpose()?
            }
            None => None,
        },
    };

    let Some((work_id, owner_id, title, status, hidden, actor_collab, recipient_collab)) = resolved
    else {
        return Err(ApiError::not_found(
            "연결할 작품이나 프로젝트를 찾을 수 없어요.",
        ));
    };

    if context_type == "work" {
        if hidden || status != "published" {
            return Err(ApiError::forbidden(
                "이 작품 또는 프로젝트를 공유할 권한이 없어요.",
            ));
        }
        return Ok(ContextProjection {
            context_type: "work".to_string(),
            id: Some(work_id.clone()),
            label: title,
            href: Some(format!(
                "/showcase/work/{}",
                percent_encode_component(&work_id)
            )),
        });
    }

    let actor_can = owner_id == actor_id || actor_collab;
    let recipient_can = owner_id == recipient_id || recipient_collab;
    if !actor_can || !recipient_can {
        return Err(ApiError::forbidden(
            "이 작품 또는 프로젝트를 공유할 권한이 없어요.",
        ));
    }
    Ok(ContextProjection {
        context_type: "project".to_string(),
        id: Some(work_id.clone()),
        label: title,
        href: Some(format!(
            "/studio/work/{}",
            percent_encode_component(&work_id)
        )),
    })
}

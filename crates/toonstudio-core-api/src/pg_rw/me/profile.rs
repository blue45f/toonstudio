#![forbid(unsafe_code)]
//! `me` 프로필 수정(`PATCH /api/me/profile`) 및 자기 탈퇴(`DELETE /api/me/account`) PG17 저장소.
//!
//! - `PATCH /api/me/profile`은 커밋 후 트랜잭션 밖에서 `name`·`bio`가 모두 채워졌으면
//!   `grant_reward_milestone(pool, uid, "profile-complete", uid)`를 best-effort로 호출한다.
//! - `DELETE /api/me/account`는 `unlink_webhooks.rs`의 락 순서(`"user"` -> `"account"` -> `"session"`)와
//!   SQL 상수를 그대로 재사용한다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::types::ToSql;

use crate::crypto::unix_timestamp_ms;
use crate::pg_rw::auth::unlink_webhooks::{
    empty_creator_role_profile_v2, format_deleted_email, DELETE_ALL_USER_ACCOUNTS_SQL,
    DELETE_ALL_USER_SESSIONS_SQL, LOCK_USER_FOR_UNLINK_WEBHOOK_SQL, SOFT_DELETE_USER_SQL,
};
use crate::pg_rw::membership_wallet::rewards::grant_reward_milestone;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::{is_valid_base64, MAX_PROFILE_IMAGE_BYTES};
use crate::storage_domain_types::UserProfilePatch;

use super::{
    has_non_empty_text, map_me_unavailable, normalize_role_profile_value,
    parse_optional_region_settings, require_user_id, LOGIN_REQUIRED_MSG,
    SELF_SERVICE_DELETE_REASON,
};

const USER_NOT_FOUND_MSG: &str = "사용자를 찾을 수 없어요.";
const EMPTY_PATCH_MSG: &str = "변경할 내용이 없어요.";
const PROFILE_UPDATE_RETURNING_COLS: &str = r#"RETURNING "id"::text,
          "name"::text,
          "image"::text,
          "avatar"::text,
          "email"::text,
          "bio"::text,
          "creatorRoleProfile",
          "regionSettings""#;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeUpdatedProfile {
    pub id: String,
    pub name: Option<String>,
    pub image: Option<String>,
    pub avatar: Option<String>,
    pub email: Option<String>,
    pub bio: Option<String>,
    pub creator_role_profile: Value,
    pub region_settings: Option<Value>,
}

enum ProfileParam {
    Text(String),
    OptText(Option<String>),
    Json(Value),
}

impl ProfileParam {
    fn as_sql(&self) -> &(dyn ToSql + Sync) {
        match self {
            Self::Text(v) => v,
            Self::OptText(v) => v,
            Self::Json(v) => v,
        }
    }
}

fn validate_profile_image_patch(raw: Option<&str>) -> Result<Option<String>, PgRwError> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > MAX_PROFILE_IMAGE_BYTES {
        return Err(PgRwError::BadRequest(
            "이미지가 너무 커요. (최대 400KB)".to_string(),
        ));
    }
    if !trimmed.is_ascii() {
        return Err(PgRwError::BadRequest(
            "지원하지 않는 이미지 형식이에요.".to_string(),
        ));
    }
    let Some(sep) = trimmed
        .as_bytes()
        .windows(";base64,".len())
        .position(|w| w.eq_ignore_ascii_case(b";base64,"))
    else {
        return Err(PgRwError::BadRequest(
            "지원하지 않는 이미지 형식이에요.".to_string(),
        ));
    };
    let mime = trimmed[..sep].to_ascii_lowercase();
    if !matches!(
        mime.as_str(),
        "data:image/png" | "data:image/jpeg" | "data:image/webp"
    ) {
        return Err(PgRwError::BadRequest(
            "지원하지 않는 이미지 형식이에요.".to_string(),
        ));
    }
    let b64 = &trimmed[sep + ";base64,".len()..];
    if !is_valid_base64(b64) {
        return Err(PgRwError::BadRequest(
            "지원하지 않는 이미지 형식이에요.".to_string(),
        ));
    }
    Ok(Some(trimmed.to_string()))
}

fn build_profile_update_sql(
    uid: &str,
    patch: UserProfilePatch,
) -> Result<(String, Vec<ProfileParam>), PgRwError> {
    let mut assignments: Vec<String> = Vec::with_capacity(5);
    let mut params: Vec<ProfileParam> = Vec::with_capacity(6);
    params.push(ProfileParam::Text(uid.to_string()));

    if let Some(raw_name) = patch.name {
        let name: String = raw_name.trim().chars().take(60).collect();
        if name.is_empty() {
            return Err(PgRwError::BadRequest("이름을 입력해 주세요.".to_string()));
        }
        params.push(ProfileParam::Text(name));
        assignments.push(format!(r#""name" = ${}::text"#, params.len()));
    }
    if let Some(raw_bio) = patch.bio {
        let bio = raw_bio
            .map(|s| s.trim().chars().take(280).collect::<String>())
            .filter(|s| !s.is_empty());
        params.push(ProfileParam::OptText(bio));
        assignments.push(format!(r#""bio" = ${}::text"#, params.len()));
    }
    if let Some(raw_img) = patch.image {
        let checked = validate_profile_image_patch(raw_img.as_deref())?;
        params.push(ProfileParam::OptText(checked));
        assignments.push(format!(r#""image" = ${}::text"#, params.len()));
    }
    if let Some(role_val) = patch.creator_role_profile {
        if !role_val.is_object() {
            return Err(PgRwError::BadRequest(
                "직무 프로필 형식이 올바르지 않아요.".to_string(),
            ));
        }
        params.push(ProfileParam::Json(role_val));
        assignments.push(format!(r#""creatorRoleProfile" = ${}::jsonb"#, params.len()));
    }
    if let Some(region_val) = patch.region_settings {
        params.push(ProfileParam::Json(region_val));
        assignments.push(format!(r#""regionSettings" = ${}::jsonb"#, params.len()));
    }

    if assignments.is_empty() {
        return Err(PgRwError::BadRequest(EMPTY_PATCH_MSG.to_string()));
    }
    let sql = format!(
        r#"UPDATE public."user" SET {} WHERE "id" = $1::text AND "status" = 'active' {}"#,
        assignments.join(", "),
        PROFILE_UPDATE_RETURNING_COLS
    );
    Ok((sql, params))
}

/// `PATCH /api/me/profile` 프로필 갱신 후 `name`·`bio`가 모두 채워졌으면
/// 트랜잭션 밖에서 `profile-complete` 마일스톤을 best-effort로 지급한다.
pub fn update_profile(
    pool: &PgRwPool,
    uid: &str,
    patch: UserProfilePatch,
) -> Result<MeUpdatedProfile, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let (sql, params) = build_profile_update_sql(&user_id, patch)?;
    let profile = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let refs: Vec<&(dyn ToSql + Sync)> =
                params.iter().map(ProfileParam::as_sql).collect();
            let row = tx
                .query_opt(sql.as_str(), &refs)
                .await
                .map_err(|e| map_me_unavailable("me.profile.update", e))?
                .ok_or_else(|| PgRwError::BadRequest(USER_NOT_FOUND_MSG.to_string()))?;
            let ctx = "me.profile.decode";
            let role_raw: Option<Value> = row.try_get(6).map_err(|e| map_me_unavailable(ctx, e))?;
            let region_raw: Option<Value> =
                row.try_get(7).map_err(|e| map_me_unavailable(ctx, e))?;
            let region_settings = match parse_optional_region_settings(region_raw) {
                Value::Null => None,
                other => Some(other),
            };
            Ok(MeUpdatedProfile {
                id: row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?,
                name: row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?,
                image: row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?,
                avatar: row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?,
                email: row.try_get(4).map_err(|e| map_me_unavailable(ctx, e))?,
                bio: row.try_get(5).map_err(|e| map_me_unavailable(ctx, e))?,
                creator_role_profile: normalize_role_profile_value(role_raw),
                region_settings,
            })
        })
    })?;

    if has_non_empty_text(profile.name.as_deref()) && has_non_empty_text(profile.bio.as_deref()) {
        let _ = grant_reward_milestone(pool, &user_id, "profile-complete", &user_id);
    }
    Ok(profile)
}

/// `DELETE /api/me/account` 자기 탈퇴 (`unlink_webhooks.rs`와 동일한 `"user"` -> `"account"` -> `"session"` 순서).
pub fn delete_my_account(pool: &PgRwPool, uid: &str) -> Result<String, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let now_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked = tx
                .query_opt(LOCK_USER_FOR_UNLINK_WEBHOOK_SQL, &[&user_id])
                .await
                .map_err(|e| map_me_unavailable("me.delete_account.lock_user", e))?;
            if locked.is_none() {
                return Err(PgRwError::BadRequest(USER_NOT_FOUND_MSG.to_string()));
            }
            let suspension_reason = Some(SELF_SERVICE_DELETE_REASON.to_string());
            let deleted_email = format_deleted_email(&user_id, now_ms);
            let empty_profile = empty_creator_role_profile_v2();
            let deleted_row = tx
                .query_opt(
                    SOFT_DELETE_USER_SQL,
                    &[&user_id, &suspension_reason, &deleted_email, &empty_profile],
                )
                .await
                .map_err(|e| map_me_unavailable("me.delete_account.soft_delete", e))?
                .ok_or_else(|| PgRwError::BadRequest(USER_NOT_FOUND_MSG.to_string()))?;
            let deleted_id: String = deleted_row
                .try_get(0)
                .map_err(|e| map_me_unavailable("me.delete_account.decode", e))?;
            let deleted_at: String = deleted_row
                .try_get(4)
                .map_err(|e| map_me_unavailable("me.delete_account.decode", e))?;
            tx.execute(DELETE_ALL_USER_ACCOUNTS_SQL, &[&deleted_id])
                .await
                .map_err(|e| map_me_unavailable("me.delete_account.delete_accounts", e))?;
            tx.execute(DELETE_ALL_USER_SESSIONS_SQL, &[&deleted_id])
                .await
                .map_err(|e| map_me_unavailable("me.delete_account.delete_sessions", e))?;
            Ok(deleted_at)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};
    use serde_json::json;

    #[test]
    fn profile_patch_builder_validates_fields_and_image_data_urls() {
        assert!(build_profile_update_sql("u-1", UserProfilePatch::default()).is_err());
        assert!(build_profile_update_sql(
            "u-1",
            UserProfilePatch {
                name: Some("   ".into()),
                ..Default::default()
            }
        )
        .is_err());
        assert!(build_profile_update_sql(
            "u-1",
            UserProfilePatch {
                creator_role_profile: Some(json!("invalid")),
                ..Default::default()
            }
        )
        .is_err());

        let (sql, params) = build_profile_update_sql(
            "u-1",
            UserProfilePatch {
                name: Some("  작가명  ".into()),
                bio: Some(Some("  소개  ".into())),
                image: Some(Some("data:image/png;base64,iVBORw0KGgo=".into())),
                creator_role_profile: Some(json!({ "version": 1, "primaryRole": "creator" })),
                region_settings: Some(json!({ "version": 1, "country": "KR" })),
            },
        )
        .unwrap();
        assert_no_runtime_ddl(&sql);
        assert_sequential_placeholders(&sql, 6);
        assert_eq!(params.len(), 6);
        assert!(sql.contains(r#"WHERE "id" = $1::text AND "status" = 'active'"#));
        assert!(sql.contains(r#""creatorRoleProfile" = $5::jsonb"#));
        assert!(sql.contains(r#""regionSettings" = $6::jsonb"#));

        assert!(validate_profile_image_patch(Some("data:image/svg+xml;base64,AAAA")).is_err());
        assert!(validate_profile_image_patch(Some("https://example.com/a.png")).is_err());
        assert_eq!(validate_profile_image_patch(Some("  ")).unwrap(), None);
        assert!(validate_profile_image_patch(Some("DATA:IMAGE/WEBP;BASE64,UklGRg==")).is_ok());
    }
}

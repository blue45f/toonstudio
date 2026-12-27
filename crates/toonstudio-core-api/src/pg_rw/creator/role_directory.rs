#![forbid(unsafe_code)]
//! 창작자 직무 공개 프로필 일괄 조회·직무 디렉터리·창작자 디렉터리 PG17 직접 읽기 저장소 (`0076`, `0067`).
//!
//! - 모든 조회는 `with_query_client` 비잠금 읽기이며 `"status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL`를 강제한다.
//! - 비공개 직무·전문분야·경력·협업 상태는 SQL과 Rust 양쪽에서 모두 차단한다(정렬 키 포함).
//! - `"user"."createdAt"`은 naive UTC다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::pg_rw::creator::shared_asset_media::escape_like_pattern;
use crate::pg_rw::creator::{
    decode_err, map_creator_pg_error, normalize_id, require_actor_id, INVALID_INPUT_MSG,
    LOGIN_REQUIRED_MSG, MAX_ID_UTF16_LEN,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const CREATOR_ROLE_IDS: [&str; 25] = [
    "creator",
    "story",
    "adaptation",
    "associate-writer",
    "planner",
    "storyboard",
    "associate-artist",
    "line-art",
    "background",
    "color",
    "lettering",
    "character",
    "three-d",
    "educator",
    "assistant",
    "line-assistant",
    "flat-color-assistant",
    "shading-assistant",
    "background-assistant",
    "effect-assistant",
    "lettering-assistant",
    "editor",
    "producer",
    "localization",
    "reviewer",
];

pub const CREATOR_SPECIALTY_IDS: [&str; 28] = [
    "world-building",
    "plot",
    "dialogue",
    "adaptation",
    "episode-planning",
    "storyboard",
    "scroll-direction",
    "composition",
    "character-design",
    "line-art",
    "inking",
    "background-2d",
    "background-3d",
    "prop-design",
    "flat-color",
    "rendering",
    "effects",
    "retouching",
    "lettering",
    "balloon",
    "sound-effects",
    "production-schedule",
    "budget",
    "quality-control",
    "editing",
    "proofing",
    "localization",
    "file-cleanup",
];

pub const CREATOR_EXPERIENCE_LEVELS: [&str; 3] = ["beginner", "experienced", "professional"];
pub const CREATOR_COLLAB_STATUSES: [&str; 3] = ["available", "limited", "unavailable"];

const CHECK_ACTOR_ACTIVE_SQL: &str = r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;

const BATCH_ROLE_PROFILES_SQL: &str = r#"SELECT u."id"::text, COALESCE(NULLIF(BTRIM(u."name"), ''), '익명 창작자')::text, CASE WHEN COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'roles') = 'boolean' THEN (pref."document"->'visibility'->>'roles')::boolean ELSE NULL END, CASE WHEN jsonb_typeof(u."creatorRoleProfile"->'roleVisibility') = 'boolean' THEN (u."creatorRoleProfile"->>'roleVisibility')::boolean ELSE false END, false) THEN NULLIF(BTRIM(pref."document"->>'customRoleLabel'), '') ELSE NULL END::text, u."creatorRoleProfile", COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'roles') = 'boolean' THEN (pref."document"->'visibility'->>'roles')::boolean ELSE NULL END, CASE WHEN jsonb_typeof(u."creatorRoleProfile"->'roleVisibility') = 'boolean' THEN (u."creatorRoleProfile"->>'roleVisibility')::boolean ELSE false END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'specialties') = 'boolean' THEN (pref."document"->'visibility'->>'specialties')::boolean ELSE NULL END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'experienceLevel') = 'boolean' THEN (pref."document"->'visibility'->>'experienceLevel')::boolean ELSE NULL END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'collaborationStatus') = 'boolean' THEN (pref."document"->'visibility'->>'collaborationStatus')::boolean ELSE NULL END, false)::bool FROM public."user" AS u LEFT JOIN public."creator_role_workspace_preference" AS pref ON pref."userId" = u."id" AND pref."projectKey" = 'global' WHERE u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND u."id" = ANY($1::text[]) AND u."creatorRoleProfile"->>'primaryRole' IS NOT NULL AND COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'roles') = 'boolean' THEN (pref."document"->'visibility'->>'roles')::boolean ELSE NULL END, CASE WHEN jsonb_typeof(u."creatorRoleProfile"->'roleVisibility') = 'boolean' THEN (u."creatorRoleProfile"->>'roleVisibility')::boolean ELSE false END, false) = true ORDER BY u."name" ASC, u."id" ASC"#;

const ROLE_DIRECTORY_SQL: &str = r#"SELECT u."id"::text, COALESCE(NULLIF(BTRIM(u."name"), ''), '익명 창작자')::text, NULLIF(BTRIM(pref."document"->>'customRoleLabel'), '')::text, u."creatorRoleProfile", COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'roles') = 'boolean' THEN (pref."document"->'visibility'->>'roles')::boolean ELSE NULL END, CASE WHEN jsonb_typeof(u."creatorRoleProfile"->'roleVisibility') = 'boolean' THEN (u."creatorRoleProfile"->>'roleVisibility')::boolean ELSE false END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'specialties') = 'boolean' THEN (pref."document"->'visibility'->>'specialties')::boolean ELSE NULL END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'experienceLevel') = 'boolean' THEN (pref."document"->'visibility'->>'experienceLevel')::boolean ELSE NULL END, false)::bool, COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'collaborationStatus') = 'boolean' THEN (pref."document"->'visibility'->>'collaborationStatus')::boolean ELSE NULL END, false)::bool, COUNT(*) OVER()::int8 FROM public."user" AS u LEFT JOIN public."creator_role_workspace_preference" AS pref ON pref."userId" = u."id" AND pref."projectKey" = 'global' WHERE u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND u."creatorRoleProfile"->>'primaryRole' IS NOT NULL AND COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'roles') = 'boolean' THEN (pref."document"->'visibility'->>'roles')::boolean ELSE NULL END, CASE WHEN jsonb_typeof(u."creatorRoleProfile"->'roleVisibility') = 'boolean' THEN (u."creatorRoleProfile"->>'roleVisibility')::boolean ELSE false END, false) = true AND ($1::text = '' OR u."creatorRoleProfile"->>'primaryRole' = $1::text OR COALESCE(u."creatorRoleProfile"->'secondaryRoles', '[]'::jsonb) @> jsonb_build_array($1::text)) AND ($2::text = '' OR (COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'specialties') = 'boolean' THEN (pref."document"->'visibility'->>'specialties')::boolean ELSE NULL END, false) = true AND COALESCE(u."creatorRoleProfile"->'specialties', '[]'::jsonb) @> jsonb_build_array($2::text))) AND ($3::text = '' OR (COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'collaborationStatus') = 'boolean' THEN (pref."document"->'visibility'->>'collaborationStatus')::boolean ELSE NULL END, false) = true AND u."creatorRoleProfile"->>'collaborationStatus' = $3::text)) AND ($4::text = '' OR COALESCE(u."name", '') ILIKE '%' || $4::text || '%' ESCAPE '\' OR COALESCE(pref."document"->>'customRoleLabel', '') ILIKE '%' || $4::text || '%' ESCAPE '\') ORDER BY CASE WHEN COALESCE(CASE WHEN jsonb_typeof(pref."document"->'visibility'->'collaborationStatus') = 'boolean' THEN (pref."document"->'visibility'->>'collaborationStatus')::boolean ELSE NULL END, false) = true THEN CASE u."creatorRoleProfile"->>'collaborationStatus' WHEN 'available' THEN 0 WHEN 'limited' THEN 1 ELSE 2 END ELSE 2 END ASC, u."name" ASC, u."id" ASC LIMIT $5::int8 OFFSET $6::int8"#;

const SEARCH_CREATOR_DIRECTORY_SQL: &str = r#"SELECT u."id"::text, u."name"::text, u."avatar"::text, u."bio"::text, to_char(u."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u."creatorRoleProfile" FROM public."user" AS u WHERE u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND COALESCE(u."id", '') NOT LIKE 'test-user-%' AND ((u."creatorRoleProfile"->'visibility'->>'roles')::boolean = true OR (u."creatorRoleProfile"->'visibility'->>'specialties')::boolean = true OR (u."creatorRoleProfile"->'visibility'->>'experienceLevel')::boolean = true OR (u."creatorRoleProfile"->'visibility'->>'collaborationStatus')::boolean = true) AND ($1::text = '' OR COALESCE(u."name", '') ILIKE '%' || $1::text || '%' ESCAPE '\' OR COALESCE(u."bio", '') ILIKE '%' || $1::text || '%' ESCAPE '\') AND ($2::text = '' OR ((u."creatorRoleProfile"->'visibility'->>'roles')::boolean = true AND (u."creatorRoleProfile"->>'primaryRole' = $2::text OR COALESCE(u."creatorRoleProfile"->'secondaryRoles', '[]'::jsonb) @> jsonb_build_array($2::text)))) AND ($3::text = '' OR ((u."creatorRoleProfile"->'visibility'->>'specialties')::boolean = true AND COALESCE(u."creatorRoleProfile"->'specialties', '[]'::jsonb) @> jsonb_build_array($3::text))) AND ($4::text = '' OR ((u."creatorRoleProfile"->'visibility'->>'collaborationStatus')::boolean = true AND u."creatorRoleProfile"->>'collaborationStatus' = $4::text)) ORDER BY u."createdAt" DESC NULLS LAST, u."id" DESC LIMIT $5::int8 OFFSET $6::int8"#;

#[derive(Debug, Clone, Default)]
pub struct RoleDirectoryFilter {
    pub role: Option<String>,
    pub specialty: Option<String>,
    pub collaboration_status: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

fn validate_optional_filters(
    f: &RoleDirectoryFilter,
    max_q_chars: usize,
) -> Result<(String, String, String, String), PgRwError> {
    let role = match f.role.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(r) if CREATOR_ROLE_IDS.contains(&r) => r.to_string(),
        Some(_) => return Err(PgRwError::BadRequest("유효하지 않은 role 필터예요.".to_string())),
        None => String::new(),
    };
    let spec = match f.specialty.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) if CREATOR_SPECIALTY_IDS.contains(&s) => s.to_string(),
        Some(_) => return Err(PgRwError::BadRequest("유효하지 않은 specialty 필터예요.".to_string())),
        None => String::new(),
    };
    let status = match f.collaboration_status.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(st) if CREATOR_COLLAB_STATUSES.contains(&st) => st.to_string(),
        Some(_) => return Err(PgRwError::BadRequest("유효하지 않은 collaborationStatus 필터예요.".to_string())),
        None => String::new(),
    };
    let q = match f.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) if raw.chars().count() <= max_q_chars && !raw.contains('\0') => {
            escape_like_pattern(raw)
        }
        Some(_) => return Err(PgRwError::BadRequest("검색어 길이를 확인해 주세요.".to_string())),
        None => String::new(),
    };
    Ok((role, spec, status, q))
}

fn build_public_role_profile(
    raw: &Value,
    vis_roles: bool,
    vis_spec: bool,
    vis_exp: bool,
    vis_collab: bool,
) -> Value {
    let obj = raw.as_object();
    let primary_role = if vis_roles {
        obj.and_then(|m| m.get("primaryRole"))
            .and_then(Value::as_str)
            .filter(|r| CREATOR_ROLE_IDS.contains(r))
    } else {
        None
    };
    let secondary_roles: Vec<Value> = if vis_roles {
        obj.and_then(|m| m.get("secondaryRoles"))
            .and_then(Value::as_array)
            .map(|arr| {
                let mut seen = std::collections::HashSet::new();
                arr.iter()
                    .filter_map(Value::as_str)
                    .filter(|r| CREATOR_ROLE_IDS.contains(r) && Some(*r) != primary_role && seen.insert(*r))
                    .take(8)
                    .map(|r| Value::String(r.to_string()))
                    .collect()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let specialties: Vec<Value> = if vis_spec {
        obj.and_then(|m| m.get("specialties"))
            .and_then(Value::as_array)
            .map(|arr| {
                let mut seen = std::collections::HashSet::new();
                arr.iter()
                    .filter_map(Value::as_str)
                    .filter(|s| CREATOR_SPECIALTY_IDS.contains(s) && seen.insert(*s))
                    .take(12)
                    .map(|s| Value::String(s.to_string()))
                    .collect()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let experience_level = if vis_exp {
        obj.and_then(|m| m.get("experienceLevel"))
            .and_then(Value::as_str)
            .filter(|e| CREATOR_EXPERIENCE_LEVELS.contains(e))
            .map(|e| Value::String(e.to_string()))
            .unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    let collab_status = if vis_collab {
        obj.and_then(|m| m.get("collaborationStatus"))
            .and_then(Value::as_str)
            .filter(|c| CREATOR_COLLAB_STATUSES.contains(c))
            .map(|c| Value::String(c.to_string()))
            .unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    json!({
        "version": 2,
        "primaryRole": primary_role,
        "secondaryRoles": secondary_roles,
        "specialties": specialties,
        "experienceLevel": experience_level,
        "collaborationStatus": collab_status,
        "roleAliases": [],
    })
}

fn decode_candidate_row(row: &Row) -> Result<Option<Value>, PgRwError> {
    let user_id: String = row.try_get(0).map_err(decode_err)?;
    let name: String = row.try_get(1).map_err(decode_err)?;
    let custom_label: Option<String> = row.try_get(2).map_err(decode_err)?;
    let raw_profile: Value = row.try_get(3).map_err(decode_err)?;
    let vis_roles: bool = row.try_get(4).map_err(decode_err)?;
    let vis_spec: bool = row.try_get(5).map_err(decode_err)?;
    let vis_exp: bool = row.try_get(6).map_err(decode_err)?;
    let vis_collab: bool = row.try_get(7).map_err(decode_err)?;
    if !vis_roles {
        return Ok(None);
    }
    let role_profile = build_public_role_profile(&raw_profile, vis_roles, vis_spec, vis_exp, vis_collab);
    if role_profile.get("primaryRole").is_none_or(Value::is_null) {
        return Ok(None);
    }
    let clean_label = custom_label
        .map(|s| s.trim().chars().take(48).collect::<String>())
        .filter(|s| !s.is_empty());
    Ok(Some(json!({
        "userId": user_id,
        "name": name,
        "roleProfile": role_profile,
        "capacity": Value::Null,
        "customRoleLabel": clean_label,
    })))
}

pub fn batch_role_profiles(
    pool: &PgRwPool,
    actor_id: &str,
    user_ids: Vec<String>,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if user_ids.is_empty() || user_ids.len() > 100 {
        return Err(PgRwError::BadRequest("userIds는 1..=100개여야 해요.".to_string()));
    }
    let mut seen = std::collections::HashSet::with_capacity(user_ids.len());
    let mut clean_ids = Vec::with_capacity(user_ids.len());
    for raw in &user_ids {
        let uid = normalize_id(raw, MAX_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
        if raw.contains('\\') || !seen.insert(uid.clone()) {
            return Err(PgRwError::BadRequest("userIds 형식이 올바르지 않거나 중복이 있어요.".to_string()));
        }
        clean_ids.push(uid);
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if client
                .query_opt(CHECK_ACTOR_ACTIVE_SQL, &[&actor])
                .await
                .map_err(map_creator_pg_error)?
                .is_none()
            {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string()));
            }
            let rows = client
                .query(BATCH_ROLE_PROFILES_SQL, &[&clean_ids])
                .await
                .map_err(map_creator_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                if let Some(candidate) = decode_candidate_row(row)? {
                    items.push(candidate);
                }
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn query_role_directory(pool: &PgRwPool, filter: RoleDirectoryFilter) -> Result<Value, PgRwError> {
    let (role, spec, status, q) = validate_optional_filters(&filter, 80)?;
    let lim = match filter.limit {
        Some(v) if (1..=50).contains(&v) => v,
        Some(_) => return Err(PgRwError::BadRequest("limit은 1..=50이어야 해요.".to_string())),
        None => 12,
    };
    let off = match filter.offset {
        Some(v) if (0..=100_000).contains(&v) => v,
        Some(_) => return Err(PgRwError::BadRequest("offset 범위를 확인해 주세요.".to_string())),
        None => 0,
    };
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(ROLE_DIRECTORY_SQL, &[&role, &spec, &status, &q, &lim, &off])
                .await
                .map_err(map_creator_pg_error)?;
            let total: i64 = rows
                .first()
                .map(|r| r.try_get(8).map_err(decode_err))
                .transpose()?
                .unwrap_or(0)
                .max(0);
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                if let Some(candidate) = decode_candidate_row(row)? {
                    items.push(candidate);
                }
            }
            Ok(json!({
                "items": items,
                "total": total,
                "limit": lim,
                "offset": off,
            }))
        })
    })
}

pub fn search_creator_directory(pool: &PgRwPool, filter: RoleDirectoryFilter) -> Result<Value, PgRwError> {
    let (role, spec, status, q) = validate_optional_filters(&filter, 60)?;
    let lim = match filter.limit {
        Some(v) if (1..=50).contains(&v) => v,
        Some(_) => return Err(PgRwError::BadRequest("limit은 1..=50이어야 해요.".to_string())),
        None => 24,
    };
    let off = match filter.offset {
        Some(v) if (0..=10_000).contains(&v) => v,
        Some(_) => return Err(PgRwError::BadRequest("offset 범위를 확인해 주세요.".to_string())),
        None => 0,
    };
    let fetch_lim = lim + 1;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SEARCH_CREATOR_DIRECTORY_SQL, &[&q, &role, &spec, &status, &fetch_lim, &off])
                .await
                .map_err(map_creator_pg_error)?;
            let has_more = (rows.len() as i64) > lim;
            let mut items = Vec::with_capacity(rows.len().min(lim as usize));
            for r in rows.iter().take(lim as usize) {
                let raw_profile: Value = r.try_get(5).map_err(decode_err)?;
                let vis = raw_profile.get("visibility").and_then(Value::as_object);
                let flag = |k: &str| vis.and_then(|v| v.get(k)).and_then(Value::as_bool).unwrap_or(false);
                let profile = build_public_role_profile(
                    &raw_profile,
                    flag("roles"),
                    flag("specialties"),
                    flag("experienceLevel"),
                    flag("collaborationStatus"),
                );
                let name = r.try_get::<_, Option<String>>(1).map_err(decode_err)?;
                let avatar = r.try_get::<_, Option<String>>(2).map_err(decode_err)?;
                let bio = r.try_get::<_, Option<String>>(3).map_err(decode_err)?;
                items.push(json!({
                    "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                    "name": name.filter(|s| !s.is_empty()).unwrap_or_else(|| "익명".to_string()),
                    "avatar": avatar.filter(|s| !s.is_empty()).unwrap_or_else(|| "#7c5cfc".to_string()),
                    "bio": bio.unwrap_or_default(),
                    "createdAt": r.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                    "creatorRoleProfile": profile,
                }));
            }
            Ok(json!({
                "items": items,
                "nextOffset": if has_more { json!(off + lim) } else { Value::Null },
            }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };

    const ALL_SQL: [(&str, usize); 4] = [
        (CHECK_ACTOR_ACTIVE_SQL, 1),
        (BATCH_ROLE_PROFILES_SQL, 1),
        (ROLE_DIRECTORY_SQL, 6),
        (SEARCH_CREATOR_DIRECTORY_SQL, 6),
    ];

    #[test]
    fn enforces_zero_ddl_active_user_checks_and_visibility_gates() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
            assert!(sql.contains(r#""mergedIntoUserId" IS NULL"#));
            assert!(sql.contains(r#""deletedAt" IS NULL"#));
        }
        assert_naive_utc_sql(SEARCH_CREATOR_DIRECTORY_SQL);
        let filtered = build_public_role_profile(
            &json!({
                "primaryRole": "story",
                "secondaryRoles": ["story", "color", "invalid"],
                "specialties": ["plot", "invalid"],
                "experienceLevel": "professional",
                "collaborationStatus": "available",
            }),
            true,
            false,
            false,
            false,
        );
        assert_eq!(filtered["primaryRole"], json!("story"));
        assert_eq!(filtered["secondaryRoles"], json!(["color"]));
        assert_eq!(filtered["specialties"], json!([]));
        assert!(filtered["experienceLevel"].is_null());
        assert!(filtered["collaborationStatus"].is_null());
    }
}

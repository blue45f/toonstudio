//! Tier 1 PostgreSQL 읽기 전용 쿼리 (인증·설정·리뷰·계정 계약 패리티).

use serde_json::{json, Value};

use crate::pg_read::{PgReadError, PgReadPool};

const VALID_OAUTH_PROVIDERS: [&str; 5] = ["google", "github", "kakao", "naver", "apple"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgAuthUser {
    pub id: String,
    pub name: String,
    pub email: String,
    pub image: Option<String>,
    pub role: String,
    pub status: String,
    pub session_version: u64,
}

impl PgAuthUser {
    pub fn is_active(&self) -> bool {
        is_active_account_status(&self.status)
    }

    pub fn to_json_profile(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "image": self.image,
            "role": self.role,
        })
    }
}

pub fn is_active_account_status(status: &str) -> bool {
    status.trim().eq_ignore_ascii_case("active")
}

fn map_pg_decode_err(err: tokio_postgres::Error) -> PgReadError {
    PgReadError::Unavailable(format!("postgres row decode error: {err}"))
}

pub fn normalize_user_role(raw: Option<&str>) -> String {
    let lower = raw.map(str::trim).unwrap_or("").to_ascii_lowercase();
    match lower.as_str() {
        "admin" | "operator" | "creator" => lower,
        _ => "user".to_string(),
    }
}

/// 데모 세션(`demo-*`)은 `session_version == 1`일 때만 PG 조회 없이 허용한다
/// (`apps/api/src/server/user-lifecycle.ts:89` 패리티).
/// 운영 환경 차단 여부를 반드시 호출처에서 검증하려면 [`demo_session_profile_for_env`]를 사용한다.
pub fn demo_session_profile(user_id: &str, session_version: u64) -> Option<PgAuthUser> {
    if session_version.max(1) != 1 {
        return None;
    }
    let (name, email) = match user_id {
        "demo-google" => ("구글 데모 사용자", "demo.google@webdex.local"),
        "demo-kakao" => ("카카오 데모 사용자", "demo.kakao@webdex.local"),
        "demo-naver" => ("네이버 데모 사용자", "demo.naver@webdex.local"),
        _ => return None,
    };
    Some(PgAuthUser {
        id: user_id.to_string(),
        name: name.to_string(),
        email: email.to_string(),
        image: None,
        role: "user".to_string(),
        status: "active".to_string(),
        session_version: 1,
    })
}

/// 운영 환경(`is_production == true`)에서는 데모 DB 조회 생략 우회를 비활성화한다.
pub fn demo_session_profile_for_env(
    user_id: &str,
    session_version: u64,
    is_production: bool,
) -> Option<PgAuthUser> {
    if is_production {
        return None;
    }
    demo_session_profile(user_id, session_version)
}
pub fn fetch_auth_user(pg: &PgReadPool, user_id: &str) -> Result<Option<PgAuthUser>, PgReadError> {
    let row = pg.query_opt(
        r#"SELECT "id"::text,
                  "name"::text,
                  "email"::text,
                  "image"::text,
                  "role"::text,
                  COALESCE(NULLIF(BTRIM("status"::text), ''), 'inactive'),
                  COALESCE("sessionVersion", 1)::int4
           FROM "user" WHERE "id" = $1 AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1"#,
        &[&user_id],
    )?;
    row.map(|r| {
        let role_raw = r
            .try_get::<_, Option<String>>(4)
            .map_err(map_pg_decode_err)?;
        let sv_raw = r.try_get::<_, i32>(6).map_err(map_pg_decode_err)?;
        Ok(PgAuthUser {
            id: r.try_get::<_, String>(0).map_err(map_pg_decode_err)?,
            name: r
                .try_get::<_, Option<String>>(1)
                .map_err(map_pg_decode_err)?
                .unwrap_or_default(),
            email: r
                .try_get::<_, Option<String>>(2)
                .map_err(map_pg_decode_err)?
                .unwrap_or_default(),
            image: r
                .try_get::<_, Option<String>>(3)
                .map_err(map_pg_decode_err)?,
            role: normalize_user_role(role_raw.as_deref()),
            status: r.try_get::<_, String>(5).map_err(map_pg_decode_err)?,
            session_version: u64::try_from(sv_raw.max(1)).unwrap_or(1),
        })
    })
    .transpose()
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgLinkedAccounts {
    pub password: bool,
    pub email_verified: bool,
    pub active: bool,
    pub providers: Vec<String>,
}

pub fn fetch_linked_accounts(
    pg: &PgReadPool,
    user_id: &str,
) -> Result<Option<PgLinkedAccounts>, PgReadError> {
    let uid = user_id.to_string();
    pg.with_ro_client(move |client| {
        Box::pin(async move {
            let user_row = client
                .query_opt(
                    r#"SELECT ("passwordHash" IS NOT NULL AND "passwordHash" <> ''),
                              ("emailVerified" IS NOT NULL),
                              COALESCE(NULLIF(BTRIM("status"::text), ''), 'active')
                       FROM "user" WHERE "id" = $1 LIMIT 1"#,
                    &[&uid],
                )
                .await?;
            let Some(row) = user_row else {
                return Ok(None);
            };
            let has_pw: bool = row.try_get(0)?;
            let email_verified: bool = row.try_get(1)?;
            let status: String = row.try_get(2)?;
            let acct_rows = client
                .query(
                    r#"SELECT DISTINCT "provider"::text FROM "account" WHERE "userId" = $1 ORDER BY "provider"::text ASC"#,
                    &[&uid],
                )
                .await?;
            let mut providers = Vec::with_capacity(acct_rows.len());
            for r in acct_rows {
                if let Some(p) = r.try_get::<_, Option<String>>(0)? {
                    if VALID_OAUTH_PROVIDERS.contains(&p.as_str()) {
                        providers.push(p);
                    }
                }
            }
            Ok(Some(PgLinkedAccounts {
                password: has_pw,
                email_verified,
                active: is_active_account_status(&status),
                providers,
            }))
        })
    })
}
fn pick_bool(obj: Option<&serde_json::Map<String, Value>>, key: &str, default: bool) -> bool {
    obj.and_then(|m| m.get(key))
        .and_then(Value::as_bool)
        .unwrap_or(default)
}

pub fn sanitize_app_config(raw: Option<&Value>) -> Value {
    let obj = raw.and_then(Value::as_object);
    let billing_mode = match obj
        .and_then(|m| m.get("billingMode"))
        .and_then(Value::as_str)
    {
        Some("paid") => "paid",
        _ => "free",
    };
    let maintenance_message = obj
        .and_then(|m| m.get("maintenanceMessage"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(500).collect::<String>())
        .unwrap_or_else(|| "시스템 점검 중이에요.".to_string());

    json!({
        "monetizationEnabled": pick_bool(obj, "monetizationEnabled", false),
        "billingMode": billing_mode,
        "authKakao": pick_bool(obj, "authKakao", false),
        "authNaver": pick_bool(obj, "authNaver", false),
        "showCovers": pick_bool(obj, "showCovers", true),
        "showPricing": pick_bool(obj, "showPricing", true),
        "showAvailability": pick_bool(obj, "showAvailability", true),
        "showSynopsis": pick_bool(obj, "showSynopsis", true),
        "showRelatedInfo": pick_bool(obj, "showRelatedInfo", true),
        "maintenanceModeEnabled": pick_bool(obj, "maintenanceModeEnabled", false),
        "maintenanceMessage": maintenance_message,
    })
}

pub fn fetch_app_config(pg: &PgReadPool) -> Result<Value, PgReadError> {
    let opt_row = pg.query_opt(
        r#"SELECT "value" FROM "app_setting" WHERE "key" = 'config' LIMIT 1"#,
        &[],
    )?;
    let val = match opt_row {
        Some(row) => row
            .try_get::<_, Option<Value>>(0)
            .map_err(map_pg_decode_err)?,
        None => None,
    };
    Ok(sanitize_app_config(val.as_ref()))
}

pub fn fetch_public_review_count(pg: &PgReadPool) -> Result<u64, PgReadError> {
    let row = pg.query_opt(
        r#"SELECT COUNT(*)::bigint FROM "review"
           WHERE COALESCE("hidden", false) = false
             AND "titleId" NOT LIKE 'toonspectrum:market-package:%'"#,
        &[],
    )?;
    let count = match row {
        Some(r) => r
            .try_get::<_, Option<i64>>(0)
            .map_err(map_pg_decode_err)?
            .unwrap_or(0)
            .max(0),
        None => 0,
    };
    Ok(count as u64)
}
#[derive(Debug, Clone, PartialEq)]
pub struct PgReviewRow {
    pub id: String,
    pub user_id: String,
    pub author: String,
    pub avatar: String,
    pub rating_x10: i32,
    pub text: String,
    pub tags: Vec<String>,
    pub spoiler: bool,
    pub likes: u64,
    pub created_at: String,
}

impl PgReviewRow {
    fn rating_value(&self) -> Value {
        if self.rating_x10 % 10 == 0 {
            json!(self.rating_x10 / 10)
        } else {
            json!((f64::from(self.rating_x10)) / 10.0)
        }
    }

    pub fn to_title_review_json(&self) -> Value {
        json!({
            "id": self.id,
            "userId": self.user_id,
            "author": self.author,
            "avatar": self.avatar,
            "rating": self.rating_value(),
            "text": self.text,
            "tags": self.tags,
            "spoiler": self.spoiler,
            "likes": self.likes,
            "createdAt": self.created_at,
        })
    }

    pub fn to_title_detail_json(&self, title_id: &str) -> Value {
        json!({
            "id": self.id,
            "titleId": title_id,
            "userId": self.user_id,
            "author": self.author,
            "avatar": self.avatar,
            "rating": self.rating_value(),
            "text": self.text,
            "tags": self.tags,
            "spoiler": self.spoiler,
            "likes": self.likes,
            "createdAt": self.created_at,
            "progress": "정주행중",
        })
    }
}
const TITLE_REVIEWS_SQL: &str = r#"
SELECT
  r."id"::text,
  r."userId"::text,
  COALESCE(NULLIF(BTRIM(u."name"::text), ''), '익명') AS "author",
  COALESCE(NULLIF(BTRIM(u."avatar"::text), ''), '#7c5cfc') AS "avatar",
  COALESCE(r."rating", 0)::int4 AS "rating",
  COALESCE(r."text", '')::text AS "text",
  COALESCE(r."tags", '[]'::jsonb) AS "tags",
  COALESCE(r."spoiler", false) AS "spoiler",
  to_char((COALESCE(r."createdAt", NOW()) AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
  (
    SELECT COUNT(*)::bigint
    FROM "review_like" rl
    WHERE rl."reviewId" = r."id"
      AND ($2::text IS NULL OR NOT EXISTS (
        SELECT 1 FROM "member_message_block" b
        WHERE (b."blockerId" = $2 AND b."blockedUserId" = rl."userId")
           OR (b."blockerId" = rl."userId" AND b."blockedUserId" = $2)
      ))
  ) AS "likes"
FROM "review" r
LEFT JOIN "user" u ON u."id" = r."userId"
WHERE r."titleId" = $1
  AND COALESCE(r."hidden", false) = false
  AND ($2::text IS NULL OR NOT EXISTS (
    SELECT 1 FROM "member_message_block" b
    WHERE (b."blockerId" = $2 AND b."blockedUserId" = r."userId")
       OR (b."blockerId" = r."userId" AND b."blockedUserId" = $2)
  ))
ORDER BY r."createdAt" DESC
LIMIT 200
"#;
pub fn fetch_title_reviews(
    pg: &PgReadPool,
    title_id: &str,
    viewer_id: Option<&str>,
) -> Result<Vec<PgReviewRow>, PgReadError> {
    let rows = pg.query(TITLE_REVIEWS_SQL, &[&title_id, &viewer_id])?;
    rows.into_iter()
        .map(|row| {
            let tags_val = row
                .try_get::<_, Option<Value>>(6)
                .map_err(map_pg_decode_err)?;
            let tags = tags_val
                .and_then(|v| v.as_array().cloned())
                .unwrap_or_default()
                .into_iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect();
            let likes = row
                .try_get::<_, Option<i64>>(9)
                .map_err(map_pg_decode_err)?
                .unwrap_or(0)
                .max(0) as u64;
            Ok(PgReviewRow {
                id: row.try_get::<_, String>(0).map_err(map_pg_decode_err)?,
                user_id: row.try_get::<_, String>(1).map_err(map_pg_decode_err)?,
                author: row.try_get::<_, String>(2).map_err(map_pg_decode_err)?,
                avatar: row.try_get::<_, String>(3).map_err(map_pg_decode_err)?,
                rating_x10: row.try_get::<_, i32>(4).map_err(map_pg_decode_err)?,
                text: row.try_get::<_, String>(5).map_err(map_pg_decode_err)?,
                tags,
                spoiler: row.try_get::<_, bool>(7).map_err(map_pg_decode_err)?,
                created_at: row.try_get::<_, String>(8).map_err(map_pg_decode_err)?,
                likes,
            })
        })
        .collect()
}
pub fn summarize_title_reviews(title_id: &str, rows: &[PgReviewRow]) -> (Vec<Value>, usize, f64) {
    let items: Vec<Value> = rows
        .iter()
        .map(|row| row.to_title_detail_json(title_id))
        .collect();
    let count = items.len();
    let avg = if count > 0 {
        let sum: f64 = rows.iter().map(|r| f64::from(r.rating_x10) / 10.0).sum();
        ((sum / count as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };
    (items, count, avg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_roles_demos_and_config_defaults() {
        assert_eq!(normalize_user_role(Some(" ADMIN ")), "admin");
        assert_eq!(normalize_user_role(Some("moderator")), "user");
        assert!(demo_session_profile("demo-google", 1).is_some());
        assert!(demo_session_profile("demo-kakao", 1).is_some());
        assert!(demo_session_profile("demo-naver", 1).is_some());
        assert!(demo_session_profile("demo-google", 2).is_none());
        assert!(demo_session_profile("real-user", 1).is_none());

        let cfg = sanitize_app_config(Some(&json!({
            "monetizationEnabled": "invalid-string",
            "billingMode": "paid",
            "maintenanceMessage": "  정기 점검  ",
            "showCovers": false
        })));
        assert_eq!(cfg["monetizationEnabled"], false);
        assert_eq!(cfg["billingMode"], "paid");
        assert_eq!(cfg["showCovers"], false);
        assert_eq!(cfg["showPricing"], true);
        assert_eq!(cfg["maintenanceMessage"], "정기 점검");

        let rows = vec![PgReviewRow {
            id: "r1".into(),
            user_id: "u1".into(),
            author: "독자".into(),
            avatar: "#7c5cfc".into(),
            rating_x10: 45,
            text: "좋아요".into(),
            tags: vec!["작화".into()],
            spoiler: false,
            likes: 3,
            created_at: "2026-10-05T00:00:00.000Z".into(),
        }];
        assert_eq!(rows[0].to_title_review_json().get("progress"), None);
        let (detail, count, avg) = summarize_title_reviews("t1", &rows);
        assert_eq!(count, 1);
        assert_eq!(avg, 4.5);
        assert_eq!(detail[0]["progress"], "정주행중");
        assert_eq!(detail[0]["titleId"], "t1");
    }

    #[test]
    fn enforces_active_account_status_allowlist_and_utc_review_sql() {
        assert!(is_active_account_status("active"));
        assert!(is_active_account_status(" ACTIVE "));
        assert!(!is_active_account_status("suspended"));
        assert!(!is_active_account_status("deleted"));
        assert!(!is_active_account_status("merged"));
        assert!(!is_active_account_status("locked"));
        assert!(!is_active_account_status("pending"));
        assert!(!is_active_account_status(""));
        assert!(!is_active_account_status("   "));

        let mut user = demo_session_profile("demo-google", 1).unwrap();
        assert!(user.is_active());
        user.status = "locked".to_string();
        assert!(!user.is_active());
        user.status = String::new();
        assert!(!user.is_active());

        assert!(
            TITLE_REVIEWS_SQL.contains(r#"(COALESCE(r."createdAt", NOW()) AT TIME ZONE 'UTC')"#)
        );
    }
}

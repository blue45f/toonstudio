//! `public.business_inquiry` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `BusinessInquiryService` 패리티).

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_read_queries::{is_active_account_status, normalize_user_role};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::storage_domain_types::NewBusinessInquiryInput;

pub const BUSINESS_INQUIRY_TYPES: [&str; 6] = [
    "investment",
    "partnership",
    "content_ip",
    "sponsorship",
    "ir_material",
    "meeting",
];

pub const BUSINESS_INQUIRY_STATUSES: [&str; 6] = [
    "new",
    "reviewing",
    "meeting_scheduled",
    "negotiating",
    "completed",
    "on_hold",
];

pub const MAX_PER_EMAIL_PER_HOUR: i32 = 4;

const CHECK_DUPLICATE_SQL: &str = r#"
SELECT id
FROM public.business_inquiry
WHERE fingerprint = $1
  AND "createdAt" >= NOW() - make_interval(hours => 12)
LIMIT 1
"#;

const COUNT_RECENT_EMAIL_SQL: &str = r#"
SELECT count(*)::int4
FROM public.business_inquiry
WHERE email = $1
  AND "createdAt" >= NOW() - make_interval(hours => 1)
"#;

const INSERT_INQUIRY_SQL: &str = r#"
INSERT INTO public.business_inquiry (
  id, type, organization, "contactName", email, website, message,
  "sourcePath", "consentVersion", fingerprint, status, "createdAt", "updatedAt"
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'new', NOW(), NOW())
"#;

const OPERATOR_ROLE_SQL: &str = r#"
SELECT "role"::text,
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active')
FROM "user"
WHERE "id" = $1
LIMIT 1
"#;

const LIST_INQUIRIES_SQL: &str = r#"
SELECT
  id, type, organization, "contactName", email, website, message, "sourcePath", status,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.business_inquiry
WHERE ($1::text IS NULL OR status = $1)
ORDER BY "createdAt" DESC, id DESC
LIMIT $2
"#;

const COUNT_INQUIRIES_SQL: &str = r#"
SELECT count(*)::int4
FROM public.business_inquiry
WHERE ($1::text IS NULL OR status = $1)
"#;

const UPDATE_INQUIRY_STATUS_SQL: &str = r#"
UPDATE public.business_inquiry
SET status = $2, "updatedAt" = NOW()
WHERE id = $1
RETURNING
  id, type, organization, "contactName", email, website, message, "sourcePath", status,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InsertInquiryOutcome {
    Inserted { id: String },
    DuplicateIgnored,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BusinessInquiryEntry {
    pub id: String,
    pub inquiry_type: String,
    pub organization: String,
    pub contact_name: String,
    pub email: String,
    pub website: String,
    pub message: String,
    pub source_path: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

impl BusinessInquiryEntry {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "type": self.inquiry_type,
            "organization": self.organization,
            "contactName": self.contact_name,
            "email": self.email,
            "website": self.website,
            "message": self.message,
            "sourcePath": self.source_path,
            "status": self.status,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        })
    }
}

pub fn is_valid_inquiry_type(value: &str) -> bool {
    BUSINESS_INQUIRY_TYPES.contains(&value)
}

pub fn is_valid_inquiry_status(value: &str) -> bool {
    BUSINESS_INQUIRY_STATUSES.contains(&value)
}

fn is_official_operator(role: Option<&str>, status: &str) -> bool {
    is_active_account_status(status)
        && matches!(normalize_user_role(role).as_str(), "admin" | "operator")
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        match db_err.code().code() {
            "23514" | "22P02" => {
                return PgRwError::BadRequest("문의 내용을 확인해 주세요.".into());
            }
            _ => {}
        }
    }
    PgRwError::Unavailable(err.to_string())
}

fn entry_from_row(row: &Row) -> Result<BusinessInquiryEntry, PgRwError> {
    let decode = |e: tokio_postgres::Error| PgRwError::Unavailable(format!("row decode error: {e}"));
    Ok(BusinessInquiryEntry {
        id: row.try_get(0).map_err(decode)?,
        inquiry_type: row.try_get(1).map_err(decode)?,
        organization: row.try_get(2).map_err(decode)?,
        contact_name: row.try_get(3).map_err(decode)?,
        email: row.try_get(4).map_err(decode)?,
        website: row.try_get(5).map_err(decode)?,
        message: row.try_get(6).map_err(decode)?,
        source_path: row.try_get(7).map_err(decode)?,
        status: row.try_get(8).map_err(decode)?,
        created_at: row.try_get(9).map_err(decode)?,
        updated_at: row.try_get(10).map_err(decode)?,
    })
}

fn validate_insert_input(input: &NewBusinessInquiryInput) -> Result<(), PgRwError> {
    if !is_valid_inquiry_type(&input.inquiry_type) {
        return Err(PgRwError::BadRequest("문의 유형을 선택해 주세요.".into()));
    }
    if input.contact_name.chars().count() < 2 || input.contact_name.chars().count() > 80 {
        return Err(PgRwError::BadRequest(
            "담당자 이름을 2자 이상 입력해 주세요.".into(),
        ));
    }
    let email_len = input.email.chars().count();
    if !(3..=254).contains(&email_len) {
        return Err(PgRwError::BadRequest(
            "회신받을 이메일 주소를 확인해 주세요.".into(),
        ));
    }
    if input.organization.chars().count() > 120 || input.website.chars().count() > 300 {
        return Err(PgRwError::BadRequest("문의 내용을 확인해 주세요.".into()));
    }
    let msg_len = input.message.chars().count();
    if !(10..=5000).contains(&msg_len) {
        return Err(PgRwError::BadRequest(
            "문의 내용은 10자 이상 5000자 이하로 입력해 주세요.".into(),
        ));
    }
    if input.source_path.chars().count() > 500 || input.fingerprint.chars().count() != 64 {
        return Err(PgRwError::BadRequest("문의 내용을 확인해 주세요.".into()));
    }
    Ok(())
}

async fn require_operator_client(client: &PgRwClient<'_>, actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let row = client
        .query_opt(OPERATOR_ROLE_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?;
    let Some(row) = row else {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    };
    let role: Option<String> = row
        .try_get(0)
        .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?;
    let status: String = row
        .try_get(1)
        .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?;
    if !is_official_operator(role.as_deref(), &status) {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    Ok(())
}

async fn require_operator_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let row = tx
        .query_opt(OPERATOR_ROLE_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?;
    let Some(row) = row else {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    };
    let role: Option<String> = row
        .try_get(0)
        .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?;
    let status: String = row
        .try_get(1)
        .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?;
    if !is_official_operator(role.as_deref(), &status) {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    Ok(())
}

pub fn insert_business_inquiry(
    pool: &PgRwPool,
    input: NewBusinessInquiryInput,
) -> Result<InsertInquiryOutcome, PgRwError> {
    validate_insert_input(&input)?;
    let id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let duplicate = tx
                .query_opt(CHECK_DUPLICATE_SQL, &[&input.fingerprint])
                .await
                .map_err(map_pg_error)?;
            if duplicate.is_some() {
                return Ok(InsertInquiryOutcome::DuplicateIgnored);
            }
            let count_row = tx
                .query_one(COUNT_RECENT_EMAIL_SQL, &[&input.email])
                .await
                .map_err(map_pg_error)?;
            let recent_count: i32 = count_row
                .try_get(0)
                .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?;
            if recent_count >= MAX_PER_EMAIL_PER_HOUR {
                return Err(PgRwError::RateLimited(
                    "문의가 연속으로 접수됐어요. 잠시 후 다시 시도해 주세요.".into(),
                ));
            }
            tx.execute(
                INSERT_INQUIRY_SQL,
                &[
                    &id,
                    &input.inquiry_type,
                    &input.organization,
                    &input.contact_name,
                    &input.email,
                    &input.website,
                    &input.message,
                    &input.source_path,
                    &input.consent_version,
                    &input.fingerprint,
                ],
            )
            .await
            .map_err(map_pg_error)?;
            Ok(InsertInquiryOutcome::Inserted { id })
        })
    })
}

pub fn list_business_inquiries(
    pool: &PgRwPool,
    actor_id: &str,
    status_filter: Option<&str>,
    limit: usize,
) -> Result<Value, PgRwError> {
    if let Some(st) = status_filter {
        if !is_valid_inquiry_status(st) {
            return Err(PgRwError::BadRequest(
                "문의 상태 필터를 확인해 주세요.".into(),
            ));
        }
    }
    let actor = actor_id.to_string();
    let status = status_filter.map(str::to_string);
    let clamped_limit = i64::try_from(limit.clamp(1, 100)).unwrap_or(50);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_operator_client(&client, &actor).await?;
            let status_param = status.as_deref();
            let rows = client
                .query(LIST_INQUIRIES_SQL, &[&status_param, &clamped_limit])
                .await
                .map_err(map_pg_error)?;
            let count_row = client
                .query_opt(COUNT_INQUIRIES_SQL, &[&status_param])
                .await
                .map_err(map_pg_error)?;
            let total: i32 = match count_row {
                Some(r) => r
                    .try_get(0)
                    .map_err(|e| PgRwError::Unavailable(format!("row decode error: {e}")))?,
                None => 0,
            };
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(entry_from_row(row)?.to_json());
            }
            Ok(json!({ "items": items, "total": total.max(0) }))
        })
    })
}

pub fn update_business_inquiry_status(
    pool: &PgRwPool,
    actor_id: &str,
    inquiry_id: &str,
    status: &str,
) -> Result<Value, PgRwError> {
    if !is_valid_inquiry_status(status) {
        return Err(PgRwError::BadRequest(
            "변경할 문의 상태를 확인해 주세요.".into(),
        ));
    }
    let trimmed_id = inquiry_id.trim().to_string();
    if trimmed_id.is_empty() || trimmed_id.chars().count() > 100 {
        return Err(PgRwError::BadRequest("문의 ID를 확인해 주세요.".into()));
    }
    let actor = actor_id.to_string();
    let next_status = status.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_operator_tx(tx, &actor).await?;
            let row = tx
                .query_opt(UPDATE_INQUIRY_STATUS_SQL, &[&trimmed_id, &next_status])
                .await
                .map_err(map_pg_error)?;
            let Some(row) = row else {
                return Err(PgRwError::NotFound("문의를 찾을 수 없어요.".into()));
            };
            Ok(entry_from_row(&row)?.to_json())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_types_statuses_operator_roles_and_entry_json_shape() {
        for t in BUSINESS_INQUIRY_TYPES {
            assert!(is_valid_inquiry_type(t));
        }
        assert!(!is_valid_inquiry_type("other"));
        for s in BUSINESS_INQUIRY_STATUSES {
            assert!(is_valid_inquiry_status(s));
        }
        assert!(!is_valid_inquiry_status("archived"));

        assert!(is_official_operator(Some("admin"), "active"));
        assert!(is_official_operator(Some("OPERATOR"), "active"));
        assert!(!is_official_operator(Some("admin"), "suspended"));
        assert!(!is_official_operator(Some("user"), "active"));
        assert!(!is_official_operator(Some("creator"), "active"));
        assert!(!is_official_operator(None, "active"));

        let entry = BusinessInquiryEntry {
            id: "inq-1".into(),
            inquiry_type: "partnership".into(),
            organization: "스튜디오".into(),
            contact_name: "홍길동".into(),
            email: "biz@example.com".into(),
            website: "https://example.com".into(),
            message: "사업 제휴 문의 드립니다.".into(),
            source_path: "/business".into(),
            status: "reviewing".into(),
            created_at: "2026-12-27T07:00:00.000Z".into(),
            updated_at: "2026-12-27T07:05:00.000Z".into(),
        };
        let j = entry.to_json();
        assert_eq!(j["type"], "partnership");
        assert_eq!(j["contactName"], "홍길동");
        assert_eq!(j["sourcePath"], "/business");
        assert_eq!(j["createdAt"], "2026-12-27T07:00:00.000Z");
        assert_eq!(j["updatedAt"], "2026-12-27T07:05:00.000Z");
        assert!(j.get("consentVersion").is_none());
        assert!(j.get("fingerprint").is_none());

        assert!(LIST_INQUIRIES_SQL.contains(r#"ORDER BY "createdAt" DESC, id DESC"#));
        assert!(LIST_INQUIRIES_SQL.contains(r#"AT TIME ZONE 'UTC'"#));
        assert!(UPDATE_INQUIRY_STATUS_SQL.contains("RETURNING"));
        assert!(!INSERT_INQUIRY_SQL.to_ascii_uppercase().contains("CREATE TABLE"));
        assert!(!LIST_INQUIRIES_SQL.to_ascii_uppercase().contains("CREATE TABLE"));
        assert!(!UPDATE_INQUIRY_STATUS_SQL.to_ascii_uppercase().contains("CREATE TABLE"));
    }

    #[test]
    fn validates_insert_input_bounds_before_hitting_pool() {
        let valid = NewBusinessInquiryInput {
            inquiry_type: "investment".into(),
            organization: "Acme".into(),
            contact_name: "김철수".into(),
            email: "ir@example.com".into(),
            website: "https://example.com".into(),
            message: "투자 검토를 위해 연락드립니다.".into(),
            source_path: "/business".into(),
            consent_version: "business-inquiry-2026-09-18".into(),
            fingerprint: "a".repeat(64),
        };
        assert!(validate_insert_input(&valid).is_ok());

        let mut bad_type = valid.clone();
        bad_type.inquiry_type = "spam".into();
        assert!(matches!(validate_insert_input(&bad_type), Err(PgRwError::BadRequest(_))));

        let mut bad_name = valid.clone();
        bad_name.contact_name = "김".into();
        assert!(matches!(validate_insert_input(&bad_name), Err(PgRwError::BadRequest(_))));

        let mut bad_msg = valid.clone();
        bad_msg.message = "짧음".into();
        assert!(matches!(validate_insert_input(&bad_msg), Err(PgRwError::BadRequest(_))));

        let mut bad_fp = valid;
        bad_fp.fingerprint = "short".into();
        assert!(matches!(validate_insert_input(&bad_fp), Err(PgRwError::BadRequest(_))));
    }
}

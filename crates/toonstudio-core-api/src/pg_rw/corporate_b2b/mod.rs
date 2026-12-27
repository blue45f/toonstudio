#![forbid(unsafe_code)]
//! 법인 견적서(10개) 및 법인 결제·세금계산서 장부(13개) PostgreSQL 17 직접 읽기/쓰기 저장소.
//! - 정본 스키마: `0043_admin_runtime_schema.sql`, `0109_production_organization.sql`,
//!   `0136_team_subscription_billing.sql`, `0145_corporate_billing.sql`, `0146_corporate_quotation.sql`
//! - 자동 DDL 금지, 금액 계산은 정수(`i64`/`i128`)만 사용하며 부동소수 연산을 두지 않는다.
//! - 전역 락 순서(교착 방지): `user` -> `production_organization_member` -> `corporate_quotation`
//!   -> (`team_subscription_charge` | `corporate_payment`) -> `corporate_tax_invoice`
//!   -> `corporate_quotation_item` -> `admin_audit_logs`.

pub mod billing;
mod payments;
pub mod quotations;
pub mod sql;
pub mod validation;

#[cfg(test)]
mod tests;

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::crypto::random_uuid_v4;
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
#[cfg(test)]
use crate::pg_tls::redact_pg_error_text;

pub use validation::{
    billing_bad_request_code, format_signed_iso, is_valid_account_last4, is_valid_business_number,
    is_valid_org_id, is_valid_period, kst_doc_period_for_ms, kst_period_for_ms,
    kst_period_range_ms, mask_business_number, normalize_business_number, parse_date_ms,
    parse_limit, parse_optional_org_id, parse_period, parse_safe_int, quotation_bad_request_code,
    require_org_id, split_inclusive_amount, tax_from_supply_amount,
};

pub const CURRENCY: &str = "KRW";
pub const MAX_AMOUNT_KRW: i64 = 1_000_000_000;
pub const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
pub const DAY_MS: u64 = 24 * 60 * 60 * 1_000;

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요합니다.";
pub const ADMIN_LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ORG_ID_INVALID_MSG: &str = "조직 ID를 확인해 주세요.";
pub const ORG_NOT_FOUND_MSG: &str = "접근 가능한 조직이 없습니다.";
pub const ADMIN_READ_REQUIRED_MSG: &str = "관리자 권한이 필요해요.";
pub const STAFF_PAGE_REQUIRED_MSG: &str = "관리자 전용 페이지예요.";
pub const ADMIN_MUTATION_REQUIRED_MSG: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
pub const BILLING_WRITE_DENIED_MSG: &str =
    "법인 결제·세금계산서 변경은 조직 소유자나 관리자만 할 수 있어요.";
pub const QUOTATION_WRITE_DENIED_MSG: &str =
    "견적서 변경은 조직 소유자나 관리자만 할 수 있어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub(crate) const ROW_DECODE_ERR_MSG: &str = "corporate_b2b row decode error";
pub(crate) const DB_UNAVAILABLE_ERR_MSG: &str = "corporate_b2b database unavailable";

pub(crate) const PERIOD_INVALID_MSG: &str =
    "보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.";
pub(crate) const FUTURE_PERIOD_MSG: &str = "다음 달 이후 귀속 결제는 기록할 수 없어요.";
pub(crate) const AMOUNT_INVALID_MSG: &str =
    "결제 금액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.";
pub(crate) const BUSINESS_NUMBER_INVALID_MSG: &str =
    "사업자등록번호를 확인해 주세요. 10자리 숫자와 검사 숫자가 맞아야 해요.";
pub(crate) const BUSINESS_INFO_INVALID_MSG: &str = "상호·대표자명·주소를 모두 입력해 주세요.";
pub(crate) const INVOICE_SOURCE_TYPE_INVALID_MSG: &str = "세금계산서 근거 종류를 확인해 주세요.";
pub(crate) const INVOICE_SOURCE_ID_INVALID_MSG: &str = "세금계산서 근거를 확인해 주세요.";
pub(crate) const INVOICE_CHARGE_NOT_PAID_MSG: &str =
    "결제 완료된 청구만 세금계산서를 발행할 수 있어요.";
pub(crate) const INVOICE_PAYMENT_NOT_CONFIRMED_MSG: &str =
    "확인된 법인 결제만 세금계산서를 발행할 수 있어요.";
pub(crate) const INVOICE_ALREADY_ISSUED_MSG: &str = "이 근거로는 이미 세금계산서를 발행했어요.";
pub(crate) const INVOICE_CANCEL_REASON_REQUIRED_MSG: &str = "세금계산서 취소 사유를 입력해 주세요.";
pub(crate) const PAYMENT_METHOD_INVALID_MSG: &str = "법인 결제 방식을 확인해 주세요.";
pub(crate) const PAYMENT_BANK_INFO_INVALID_MSG: &str =
    "계좌이체는 은행명·예금주·계좌 뒤 4자리를 모두 입력해 주세요.";
pub(crate) const PAYMENT_ACCOUNT_LAST4_INVALID_MSG: &str =
    "계좌 뒤 4자리는 숫자 4자리로 입력해 주세요.";
pub(crate) const PAYMENT_DUE_INVALID_MSG: &str = "후불 결제는 납부기한을 입력해 주세요.";
pub(crate) const PAYMENT_FAIL_REASON_REQUIRED_MSG: &str = "법인 결제 실패 사유를 입력해 주세요.";

pub(crate) const QUO_ITEMS_INVALID_MSG: &str = "견적 품목은 1개 이상 50개 이하로 입력해 주세요.";
pub(crate) const QUO_TOTAL_INVALID_MSG: &str =
    "견적 총액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.";
pub(crate) const QUO_VALID_UNTIL_INVALID_MSG: &str =
    "견적 유효기간을 확인해 주세요. 지금보다 뒤이고 365일 이내여야 해요.";
pub(crate) const QUO_ISSUE_EXPIRED_MSG: &str =
    "유효기간이 지난 견적서는 발행할 수 없어요. 유효기간을 바꾸고 다시 발행해 주세요.";
pub(crate) const QUO_ACCEPT_EXPIRED_MSG: &str =
    "유효기간이 지난 견적서는 수락할 수 없어요. 새로 견적을 받아 주세요.";
pub(crate) const QUO_CANCEL_REASON_REQUIRED_MSG: &str = "견적서 취소 사유를 입력해 주세요.";
pub(crate) const QUO_ALREADY_CONVERTED_MSG: &str = "이 견적서는 이미 전환했어요.";
pub(crate) const QUO_CONV_TARGET_TYPE_INVALID_MSG: &str = "전환 대상 종류를 확인해 주세요.";
pub(crate) const QUO_CONV_TARGET_ID_INVALID_MSG: &str = "전환 대상을 확인해 주세요.";
pub(crate) const QUO_CONV_PAYMENT_NOT_CONFIRMED_MSG: &str =
    "확인된 법인 결제만 전환할 수 있어요.";
pub(crate) const QUO_CONV_PAYMENT_NOT_CONFIRMED_CODE: &str =
    "corporate_quotation_conversion_target_not_confirmed";

pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into())
}

pub fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        }
        "23505" => PgRwError::Conflict {
            code: None,
            message: CONFLICT_MSG.into(),
            details: None,
        },
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error_parts(sqlstate: Option<&str>) -> PgRwError {
    match sqlstate {
        Some(code) => map_pg_sqlstate(code, DB_UNAVAILABLE_ERR_MSG.into()),
        None => PgRwError::Unavailable(DB_UNAVAILABLE_ERR_MSG.into()),
    }
}

pub fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    map_pg_error_parts(err.as_db_error().map(|db_err| db_err.code().code()))
}

pub(crate) fn unique_violation_constraint(err: &tokio_postgres::Error) -> Option<&str> {
    let db_err = err.as_db_error()?;
    (db_err.code().code() == "23505")
        .then(|| db_err.constraint())
        .flatten()
}

async fn check_org_member_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    raw_org_id: &str,
    writer_only: bool,
    denied_msg: &str,
) -> Result<(String, String), PgRwError> {
    let actor = validation::require_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    if client
        .query_opt(sql::SELECT_ACTIVE_USER_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
        .is_none()
    {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    let org_id = require_org_id(raw_org_id)?;
    let Some(row) = client
        .query_opt(sql::SELECT_ORG_MEMBER_ROLE_CLIENT_SQL, &[&org_id, &actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match role.as_deref() {
        Some("owner" | "admin") => Ok((actor, org_id)),
        Some("manager" | "member" | "guest") if !writer_only => Ok((actor, org_id)),
        Some("manager" | "member" | "guest") => Err(PgRwError::Forbidden(denied_msg.into())),
        _ => Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into())),
    }
}

/// 읽기 전용 경로(`with_query_client`) 조직 구성원 권한 검증 (`FOR SHARE`/`FOR UPDATE` 금지).
pub(crate) async fn require_org_read_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    raw_org_id: &str,
) -> Result<(String, String), PgRwError> {
    check_org_member_client(client, actor_id, raw_org_id, false, "").await
}

/// 쓰기 사전 검증용 비잠금(`with_query_client`) 조직 소유자·관리자 권한 검증 (`FOR SHARE` 금지).
pub(crate) async fn require_org_writer_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    raw_org_id: &str,
    denied_msg: &str,
) -> Result<(String, String), PgRwError> {
    check_org_member_client(client, actor_id, raw_org_id, true, denied_msg).await
}

/// 쓰기 트랜잭션 조직 소유자·관리자 권한 검증 (`FOR SHARE` 잠금).
pub(crate) async fn require_org_writer_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    raw_org_id: &str,
    denied_msg: &str,
) -> Result<(String, String), PgRwError> {
    let actor = validation::require_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    if tx
        .query_opt(sql::SELECT_ACTIVE_USER_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
        .is_none()
    {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    let org_id = require_org_id(raw_org_id)?;
    let Some(row) = tx
        .query_opt(sql::SELECT_ORG_MEMBER_ROLE_FOR_SHARE_SQL, &[&org_id, &actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match role.as_deref() {
        Some("owner" | "admin") => Ok((actor, org_id)),
        Some("manager" | "member" | "guest") => Err(PgRwError::Forbidden(denied_msg.into())),
        _ => Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into())),
    }
}

/// 읽기 전용 경로(`with_query_client`) 스태프(`admin`/`operator`) 권한 검증 (`FOR SHARE` 금지).
pub(crate) async fn require_staff_read_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = validation::require_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    let Some(row) = client
        .query_opt(sql::SELECT_STAFF_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::Forbidden(ADMIN_READ_REQUIRED_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if matches!(normalize_user_role(role.as_deref()).as_str(), "admin" | "operator") {
        Ok(actor)
    } else {
        Err(PgRwError::Forbidden(ADMIN_READ_REQUIRED_MSG.into()))
    }
}

/// 쓰기 사전 검증용 비잠금(`with_query_client`) `admin` 단독 활성 계정 검증 (`FOR SHARE` 금지).
pub(crate) async fn require_admin_mutation_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = validation::require_actor_id(actor_id, ADMIN_LOGIN_REQUIRED_MSG)?;
    let Some(row) = client
        .query_opt(sql::SELECT_STAFF_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::Forbidden(STAFF_PAGE_REQUIRED_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match normalize_user_role(role.as_deref()).as_str() {
        "admin" => Ok(actor),
        "operator" => Err(PgRwError::Forbidden(ADMIN_MUTATION_REQUIRED_MSG.into())),
        _ => Err(PgRwError::Forbidden(STAFF_PAGE_REQUIRED_MSG.into())),
    }
}

/// 본문 파싱 전 비잠금(`with_query_client`) 조직 쓰기 권한 사전 검증.
pub fn preflight_org_writer(
    pool: &PgRwPool,
    actor_id: &str,
    raw_org_id: &str,
    denied_msg: &str,
) -> Result<(), PgRwError> {
    let actor = actor_id.to_string();
    let raw_org = raw_org_id.to_string();
    let denied = denied_msg.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_org_writer_client(&client, &actor, &raw_org, &denied).await?;
            Ok(())
        })
    })
}

/// 본문 파싱 전 비잠금(`with_query_client`) 고위험 관리자 권한 사전 검증.
pub fn preflight_admin_mutation(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_admin_mutation_client(&client, &actor).await?;
            Ok(())
        })
    })
}

/// 고위험 변경 전용 `admin` 단독 활성 계정 검증 (`FOR SHARE` 잠금).
pub(crate) async fn require_admin_mutation_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = validation::require_actor_id(actor_id, ADMIN_LOGIN_REQUIRED_MSG)?;
    let Some(row) = tx
        .query_opt(sql::SELECT_ADMIN_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::Forbidden(STAFF_PAGE_REQUIRED_MSG.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    match normalize_user_role(role.as_deref()).as_str() {
        "admin" => Ok(actor),
        "operator" => Err(PgRwError::Forbidden(ADMIN_MUTATION_REQUIRED_MSG.into())),
        _ => Err(PgRwError::Forbidden(STAFF_PAGE_REQUIRED_MSG.into())),
    }
}

/// TS `logAuditAction` 패리티: 활성 `admin`/`operator`면 동일 RW 트랜잭션에 감사 로그를 남긴다.
pub(crate) async fn log_admin_audit_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: &Value,
) -> Result<bool, PgRwError> {
    let actor = actor_id.trim();
    if actor.is_empty() || actor_id.contains('\0') {
        return Ok(false);
    }
    let Some(row) = tx
        .query_opt(sql::SELECT_AUDIT_ACTOR_SQL, &[&actor])
        .await
        .map_err(map_pg_error)?
    else {
        return Ok(false);
    };
    let admin_id: String = row.try_get(0).map_err(decode_err)?;
    let admin_email: Option<String> = row.try_get(1).map_err(decode_err)?;
    let audit_id = random_uuid_v4();
    tx.execute(
        sql::INSERT_ADMIN_AUDIT_LOG_SQL,
        &[
            &audit_id,
            &admin_id,
            &admin_email,
            &action,
            &target_type,
            &target_id,
            details,
        ],
    )
    .await
    .map_err(map_pg_error)?;
    Ok(true)
}

#[cfg(test)]
mod redaction_tests {
    use super::*;

    #[test]
    fn error_categories_never_leak_raw_pg_details() {
        assert_eq!(
            map_pg_error_parts(Some("22P02")),
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        );
        assert!(matches!(
            map_pg_error_parts(Some("23505")),
            PgRwError::Conflict { code: None, .. }
        ));
        assert_eq!(
            map_pg_error_parts(Some("42703")),
            PgRwError::Unavailable(DB_UNAVAILABLE_ERR_MSG.into())
        );
        assert_eq!(
            map_pg_error_parts(None),
            PgRwError::Unavailable(DB_UNAVAILABLE_ERR_MSG.into())
        );
        for msg in [ROW_DECODE_ERR_MSG, DB_UNAVAILABLE_ERR_MSG] {
            for forbidden in ["DETAIL", "Key (", "SQLSTATE", "column", "postgres://"] {
                assert!(!msg.contains(forbidden), "unexpected {forbidden:?} in {msg:?}");
            }
        }
    }
}

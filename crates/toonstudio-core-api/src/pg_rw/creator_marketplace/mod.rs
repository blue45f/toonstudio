#![forbid(unsafe_code)]
//! 창작자 마켓플레이스(`0013`/`0021`/`0022`/`0030`–`0035`/`0037`/`0170`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - `creator_marketplace_*` 시각 컬럼은 `timestamptz(3)`/`timestamptz` 정본이다.
//!   수명주기·검수 상태·라이브러리 갱신 트리거는 반드시 `NEW."updatedAt" > OLD."updatedAt"`를 강제한다.
//! - 자동 DDL을 절대 실행하지 않으며, `with_query_client` 읽기 경로는 `FOR SHARE`/`FOR UPDATE` 없이 비잠금으로 유지한다.
//! - 전역 락 순서(교착 방지 정본):
//!   `toonspectrum:creator-marketplace-release:v1:`(advisory) -> `creator_marketplace_package_moderation(FOR UPDATE)`
//!   -> `"user"(ORDER BY id FOR UPDATE)` -> `creator_marketplace_resource(FOR UPDATE)`
//!   -> `toonspectrum:creator-marketplace-library:v1:`(advisory) -> `creator_marketplace_library_item(FOR UPDATE)`.

pub mod catalog;
pub mod catalog_cursor;
pub mod library;
pub mod publish_moderation;
pub mod recommendations;
pub mod review_attachments;
pub mod review_curation;
pub mod social;
pub mod sql;

use std::cmp::Ordering;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{hex_encode, sha256};
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError};

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ACTIVE_ACCOUNT_REQUIRED_MSG: &str = "활성화된 계정으로만 마켓 기능을 사용할 수 있어요.";
pub const ADMIN_ONLY_MSG: &str = "관리자만 마켓 신고를 검수할 수 있어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "마켓 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "마켓 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "creator marketplace row decode error";

/// `0170_creator_marketplace_toonstudio_standard_license.sql` 기준 표준 라이선스 등가 쌍.
pub const STANDARD_LICENSE_EQUIVALENTS: [&str; 2] =
    ["toonstudio-standard", "toonspectrum-standard"];

pub const CREATOR_MARKETPLACE_LICENSES: [&str; 5] = [
    "toonstudio-standard",
    "toonspectrum-standard",
    "cc0-1.0",
    "cc-by-4.0",
    "cc-by-nc-4.0",
];
pub const CREATOR_MARKETPLACE_KINDS: [&str; 7] = [
    "asset",
    "brush",
    "filter",
    "palette",
    "template",
    "3d-preset",
    "3d-asset",
];
pub const STUDIO_CONFIRMABLE_KINDS: [&str; 3] = ["brush", "filter", "palette"];
pub const RESOURCE_ENGINES: [&str; 4] = ["canvas2d", "webgl2", "webgpu", "three"];
pub const PROVENANCE_ORIGINS: [&str; 2] = ["original", "permissive"];
pub const REPORT_REASONS: [&str; 5] = ["copyright", "unsafe", "spam", "misleading", "other"];
pub const REPORT_STATUSES: [&str; 3] = ["open", "resolved", "dismissed"];
pub const MODERATION_ACTIONS: [&str; 3] = ["hide", "restore", "dismiss"];
pub const RESOURCE_SORTS: [&str; 8] = [
    "newest",
    "relevance",
    "nameAsc",
    "nameDesc",
    "priceAsc",
    "priceDesc",
    "reviewCount",
    "helpfulCount",
];

pub const MAX_MANIFEST_BYTES: usize = 65_536;
pub const MAX_PAGE_SIZE: usize = 20;
pub const MAX_MODERATION_PAGE_SIZE: usize = 50;
pub const MAX_MODERATION_OFFSET: usize = 1_000_000;
pub const MAX_LIBRARY_PAGE_SIZE: usize = 50;
pub const MAX_CURSOR_CHARS: usize = 512;
pub const MAX_RELEASE_ORDINAL: i32 = 2_147_483_647;
pub const MAX_CATALOG_PRICE_KRW: u64 = 10_000_000;
pub const PUBLISH_RATE_LIMIT: i32 = 20;
pub const PUBLISH_LEASE_MS: i32 = 30_000;
pub const PUBLISH_GATE_RETENTION_MS: i32 = 2 * 60 * 60 * 1_000;
pub const PUBLISH_GATE_CLEANUP_BATCH_SIZE: i32 = 64;
pub const REPORT_RATE_LIMIT: i32 = 20;
pub const REPORT_GATE_RETENTION_MS: i32 = 2 * 24 * 60 * 60 * 1_000;
pub const REPORT_GATE_CLEANUP_BATCH_SIZE: i32 = 64;
const SEMVER_MAX_CHARS: usize = 40;
const CANON_MAX_DEPTH: usize = 64;
const CANON_MAX_NODES: usize = 100_000;

/// 미인증·공백·NUL 포함 사용자 ID를 `403("로그인이 필요해요.")`로 거부한다.
pub fn require_user_id_403(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

fn check_active_user_row(row: Option<Row>) -> Result<(), PgRwError> {
    if row.is_none() {
        return Err(PgRwError::Forbidden(ACTIVE_ACCOUNT_REQUIRED_MSG.to_string()));
    }
    Ok(())
}

fn check_staff_role_row(row: Option<Row>) -> Result<(), PgRwError> {
    let Some(row) = row else {
        return Err(PgRwError::Forbidden(ADMIN_ONLY_MSG.to_string()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if matches!(
        normalize_user_role(role.as_deref()).as_str(),
        "admin" | "operator"
    ) {
        Ok(())
    } else {
        Err(PgRwError::Forbidden(ADMIN_ONLY_MSG.to_string()))
    }
}

/// 읽기 전용 경로(`with_query_client`)에서 비잠금으로 활성 계정을 검증한다.
pub async fn require_active_actor(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = client
        .query_opt(sql::SELECT_ACTIVE_USER_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_market_pg_error)?;
    check_active_user_row(row)?;
    Ok(actor)
}

/// 쓰기 트랜잭션 안에서 `FOR SHARE`로 활성 계정을 재검증한다.
pub async fn require_active_actor_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = tx
        .query_opt(sql::SELECT_ACTIVE_USER_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_market_pg_error)?;
    check_active_user_row(row)?;
    Ok(actor)
}

/// 읽기 전용 경로(`with_query_client`)에서 비잠금으로 활성 `admin`/`operator` 권한을 검증한다.
pub async fn require_staff_actor(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = client
        .query_opt(sql::SELECT_ACTIVE_STAFF_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_market_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 쓰기 트랜잭션 안에서 `FOR SHARE`로 활성 `admin`/`operator` 권한을 재검증한다.
pub async fn require_staff_actor_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = tx
        .query_opt(sql::SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_market_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 행 디코딩 실패를 원시 오류/컬럼명 없이 고정 메시지로 축약한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_code(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(code.to_string()),
        message: message.to_string(),
        details: None,
    }
}

pub fn bad_request_code(code: &str, message: &str) -> PgRwError {
    PgRwError::BadRequest(format!("{code}: {message}"))
}

pub fn not_found_code(code: &str, message: &str) -> PgRwError {
    PgRwError::NotFound(format!("{code}: {message}"))
}

/// `PgRwError`에는 `PaymentRequired` 변형이 없으므로 라우트 어댑터가 `code`와 `details.statusCode == 402`로 매핑한다.
pub fn payment_required_err(amount: i64, resource_id: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some("commerce_payment_required".to_string()),
        message: "이 리소스는 결제 후 내 소재에 추가할 수 있어요.".to_string(),
        details: Some(json!({
            "statusCode": 402,
            "amount": amount,
            "currency": "KRW",
            "resourceId": resource_id,
        })),
    }
}

/// `0021`/`0022`/`0030`–`0035`/`0037`/`0170` 제약·트리거 오류를 민감 정보 없이 매핑한다.
pub fn map_market_constraint_error(constraint: Option<&str>, sqlstate: &str) -> PgRwError {
    if let Some(name) = constraint {
        match name {
            "creator_marketplace_resource_publisher_package_version_unique"
            | "creator_marketplace_resource_publisher_manifest_hash_unique"
            | "creator_marketplace_resource_publisher_package_ordinal_unique"
            | "creator_marketplace_resource_publisher_package_precedence_uniq" => {
                return conflict_code(
                    "creator_marketplace_resource_duplicate",
                    "같은 패키지 버전 또는 동일한 manifest를 이미 공유했어요.",
                );
            }
            "creator_marketplace_resource_publish_moderated"
            | "creator_marketplace_package_moderated" => {
                return conflict_code(
                    "creator_marketplace_package_moderated",
                    "관리자 숨김 상태인 패키지는 새 버전을 게시할 수 없어요.",
                );
            }
            "creator_marketplace_resource_release_monotonic_check" => {
                return conflict_code(
                    "creator_marketplace_resource_version_monotonic",
                    "현재 최신 버전보다 높은 엄격 SemVer 2.0 버전과 연속 순번으로 게시해 주세요.",
                );
            }
            "creator_marketplace_resource_relist_moderated" => {
                return conflict_code(
                    "creator_marketplace_relist_moderated",
                    "관리자가 숨긴 릴리스는 소유자가 다시 등록할 수 없어요.",
                );
            }
            "creator_marketplace_resource_relist_non_head" => {
                return conflict_code(
                    "creator_marketplace_relist_non_head",
                    "최신 패키지 릴리스만 다시 등록할 수 있어요.",
                );
            }
            "creator_marketplace_resource_delist_non_head" => {
                return conflict_code(
                    "creator_marketplace_delist_non_head",
                    "최신 패키지 릴리스만 목록에서 내릴 수 있어요.",
                );
            }
            "creator_marketplace_resource_package_kind_continuity" => {
                return conflict_code(
                    "creator_marketplace_resource_kind_immutable",
                    "같은 패키지의 판올림에서는 소재 종류를 바꿀 수 없어요.",
                );
            }
            "creator_marketplace_resource_immutable_content"
            | "creator_marketplace_resource_hidden_legacy"
            | "creator_marketplace_resource_lifecycle_separation"
            | "creator_marketplace_resource_delisting_event_immutable"
            | "creator_marketplace_resource_monotonic_delisting"
            | "creator_marketplace_resource_lifecycle_timestamp_required"
            | "creator_marketplace_resource_monotonic_update" => {
                return conflict_code(
                    "creator_marketplace_lifecycle_conflict",
                    "마켓 릴리스 수명주기 상태 또는 시각이 최신 기준과 맞지 않아요.",
                );
            }
            "creator_marketplace_resource_report_release_reporter_unique"
            | "creator_marketplace_resource_report_release_reporter_v1_unique"
            | "creator_marketplace_resource_report_package_reporter_v2_unique"
            | "creator_marketplace_resource_report_package_epoch_reporter_v3_unique" => {
                return conflict_code(
                    "creator_marketplace_report_duplicate",
                    "현재 패키지 릴리스 주기에서 이미 신고했어요.",
                );
            }
            "creator_marketplace_resource_report_immutable_evidence"
            | "creator_marketplace_resource_report_immutable_decision"
            | "creator_marketplace_resource_report_reviewer_required"
            | "creator_marketplace_resource_report_evidence_v3_required"
            | "creator_marketplace_resource_report_package_unavailable" => {
                return conflict_code(
                    "creator_marketplace_report_integrity",
                    "마켓 신고 상태가 변경되었거나 무결성 검증을 통과하지 못했어요.",
                );
            }
            "creator_marketplace_package_moderation_missing"
            | "creator_marketplace_package_moderation_decision_sequence"
            | "creator_marketplace_package_moderation_decision_source"
            | "creator_marketplace_package_moderation_decision_immutable"
            | "creator_marketplace_package_moderation_decision_actor_check"
            | "creator_marketplace_package_moderation_decision_reviewer_required"
            | "creator_marketplace_package_moderation_decision_coupling"
            | "creator_marketplace_package_moderation_initial_state"
            | "creator_marketplace_package_moderation_identity_immutable"
            | "creator_marketplace_package_moderation_transition" => {
                return conflict_code(
                    "creator_marketplace_package_moderation_conflict",
                    "패키지 검수 상태가 동시 요청과 충돌했어요. 새로고침 후 다시 시도해 주세요.",
                );
            }
            "creator_marketplace_library_active_user_required" => {
                return PgRwError::Forbidden(
                    "활성화된 계정으로만 마켓 라이브러리를 사용할 수 있어요.".to_string(),
                );
            }
            "creator_marketplace_library_package_moderated" => {
                return not_found_code(
                    "creator_marketplace_library_acquisition_moderated",
                    "이 마켓 릴리스는 현재 획득할 수 없어요.",
                );
            }
            "creator_marketplace_library_package_available"
            | "creator_marketplace_library_acquisition_current_head" => {
                return not_found_code(
                    "creator_marketplace_library_acquisition_superseded",
                    "이전 릴리스 대신 현재 공개된 최신 패키지 버전을 추가해 주세요.",
                );
            }
            "creator_marketplace_library_confirmable_kind" => {
                return bad_request_code(
                    "creator_marketplace_library_studio_kind_unsupported",
                    "Studio 설치 확인은 브러시, 필터, 팔레트에만 지원돼요.",
                );
            }
            "creator_marketplace_library_package_identity_integrity"
            | "creator_marketplace_library_user_raw_package_unique"
            | "creator_marketplace_library_user_package_hash_unique" => {
                return conflict_code(
                    "creator_marketplace_library_package_identity_collision",
                    "마켓 라이브러리 패키지 식별자가 기존 항목과 충돌해요.",
                );
            }
            "creator_marketplace_library_confirmation_equivocation" => {
                return conflict_code(
                    "creator_marketplace_library_confirmation_equivocation",
                    "동일 순번의 설치 확인 증거가 서로 일치하지 않아요.",
                );
            }
            "creator_marketplace_library_confirmation_integrity"
            | "creator_marketplace_library_confirmation_monotonic"
            | "creator_marketplace_library_confirmation_idempotent"
            | "creator_marketplace_library_update_timestamp"
            | "creator_marketplace_library_source_integrity"
            | "creator_marketplace_library_immutable_snapshot"
            | "creator_marketplace_library_insert_active_membership" => {
                return conflict_code(
                    "creator_marketplace_library_integrity_failure",
                    "마켓 라이브러리 무결성 조건과 맞지 않아 요청을 완료하지 않았어요.",
                );
            }
            c if c.starts_with("creator_marketplace_resource_")
                || c.starts_with("creator_marketplace_library_")
                || c.starts_with("creator_marketplace_publish_gate_")
                || c.starts_with("creator_marketplace_resource_report_") =>
            {
                return PgRwError::BadRequest(INVALID_INPUT_MSG.to_string());
            }
            _ => {}
        }
    }
    match sqlstate {
        "23505" => conflict_code("creator_marketplace_conflict", CONFLICT_MSG),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·SQLSTATE·원시 상세를 제거해 안전 오류로 변환한다.
pub fn map_market_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_market_constraint_error(db_err.constraint(), db_err.code().code()),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn normalize_license_filter(license: &str) -> &'static [&'static str] {
    match license {
        "toonstudio-standard" | "toonspectrum-standard" => &STANDARD_LICENSE_EQUIVALENTS,
        "cc0-1.0" => &["cc0-1.0"],
        "cc-by-4.0" => &["cc-by-4.0"],
        "cc-by-nc-4.0" => &["cc-by-nc-4.0"],
        _ => &[],
    }
}

pub fn matches_license_filter(record_license: &str, filter_license: &str) -> bool {
    if record_license == filter_license {
        return true;
    }
    matches!(
        (record_license, filter_license),
        ("toonstudio-standard", "toonspectrum-standard")
            | ("toonspectrum-standard", "toonstudio-standard")
    )
}

pub fn is_valid_hex64_lower(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn is_valid_package_id(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 160
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'/' | b'-'))
}

pub fn is_confirmable_kind(kind: &str) -> bool {
    STUDIO_CONFIRMABLE_KINDS.contains(&kind)
}

pub fn package_identity_hash(publisher_id: &str, package_id: &str) -> [u8; 32] {
    let preimage = format!("{}\0{}", publisher_id.trim(), package_id.trim());
    sha256(preimage.as_bytes())
}

pub fn package_identity_hash_hex(publisher_id: &str, package_id: &str) -> String {
    hex_encode(&package_identity_hash(publisher_id, package_id))
}

pub fn logical_pack_id_from_hex(hex: &str) -> String {
    format!("community:{hex}")
}

pub fn decode_hex_bytes(hex: &str) -> Option<Vec<u8>> {
    if !hex.len().is_multiple_of(2) {
        return None;
    }
    let mut out = Vec::with_capacity(hex.len() / 2);
    for pair in hex.as_bytes().as_chunks::<2>().0 {
        let hi = (pair[0] as char).to_digit(16)?;
        let lo = (pair[1] as char).to_digit(16)?;
        out.push(((hi << 4) | lo) as u8);
    }
    Some(out)
}

pub fn escape_like_pattern(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn ascii_lower_name_key(name: &str) -> String {
    name.chars()
        .map(|c| if c.is_ascii_uppercase() { c.to_ascii_lowercase() } else { c })
        .collect()
}

pub fn parse_limit_clamped(raw: Option<usize>, default_val: usize, max_val: usize) -> usize {
    raw.unwrap_or(default_val).clamp(1, max_val)
}

fn is_no_leading_zero_uint(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.iter().all(u8::is_ascii_digit)
        && (bytes.len() == 1 || bytes[0] != b'0')
}

fn is_semver_ident(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn parse_semver_parts(raw: &str) -> Option<(String, String, String, Vec<String>)> {
    if raw.is_empty() || raw.len() > SEMVER_MAX_CHARS {
        return None;
    }
    let (without_build, build_opt) = match raw.split_once('+') {
        Some((l, r)) => (l, Some(r)),
        None => (raw, None),
    };
    if let Some(build) = build_opt {
        if build.is_empty() || !build.split('.').all(is_semver_ident) {
            return None;
        }
    }
    let (core, pre_opt) = match without_build.split_once('-') {
        Some((l, r)) => (l, Some(r)),
        None => (without_build, None),
    };
    let mut parts = core.split('.');
    let major = parts.next()?;
    let minor = parts.next()?;
    let patch = parts.next()?;
    if parts.next().is_some()
        || !is_no_leading_zero_uint(major)
        || !is_no_leading_zero_uint(minor)
        || !is_no_leading_zero_uint(patch)
    {
        return None;
    }
    let mut pre = Vec::new();
    if let Some(raw_pre) = pre_opt {
        if raw_pre.is_empty() {
            return None;
        }
        for ident in raw_pre.split('.') {
            if !is_semver_ident(ident) {
                return None;
            }
            if ident.bytes().all(|b| b.is_ascii_digit()) && !is_no_leading_zero_uint(ident) {
                return None;
            }
            pre.push(ident.to_string());
        }
    }
    Some((major.to_string(), minor.to_string(), patch.to_string(), pre))
}

fn cmp_decimal_uint(a: &str, b: &str) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

/// 엄격 SemVer 2.0 비교 (0030 `creator_marketplace_semver_compare` 동치).
pub fn compare_semver(left: &str, right: &str) -> Result<Ordering, &'static str> {
    let (la, li, lp, lpre) = parse_semver_parts(left).ok_or("invalid-left-semver")?;
    let (ra, ri, rp, rpre) = parse_semver_parts(right).ok_or("invalid-right-semver")?;
    let core = cmp_decimal_uint(&la, &ra)
        .then_with(|| cmp_decimal_uint(&li, &ri))
        .then_with(|| cmp_decimal_uint(&lp, &rp));
    if core != Ordering::Equal {
        return Ok(core);
    }
    match (lpre.is_empty(), rpre.is_empty()) {
        (true, true) => Ok(Ordering::Equal),
        (true, false) => Ok(Ordering::Greater),
        (false, true) => Ok(Ordering::Less),
        (false, false) => {
            for (l, r) in lpre.iter().zip(rpre.iter()) {
                if l == r {
                    continue;
                }
                let l_num = l.bytes().all(|b| b.is_ascii_digit());
                let r_num = r.bytes().all(|b| b.is_ascii_digit());
                return Ok(match (l_num, r_num) {
                    (true, true) => cmp_decimal_uint(l, r),
                    (true, false) => Ordering::Less,
                    (false, true) => Ordering::Greater,
                    (false, false) => l.cmp(r),
                });
            }
            Ok(lpre.len().cmp(&rpre.len()))
        }
    }
}

/// 0021 legacy v1(선행 0 prerelease 허용) 문자열을 엄격 SemVer 2.0 비교용으로 정규화한다.
pub fn normalize_legacy_semver(raw: &str) -> Option<String> {
    if parse_semver_parts(raw).is_some() {
        return Some(raw.to_string());
    }
    let (core, pre_opt) = match raw.split_once('-') {
        Some((l, r)) => (l, Some(r)),
        None => (raw, None),
    };
    let pre = pre_opt?;
    let normalized: Vec<String> = pre
        .split('.')
        .map(|ident| {
            if !ident.is_empty() && ident.bytes().all(|b| b.is_ascii_digit()) {
                let stripped = ident.trim_start_matches('0');
                if stripped.is_empty() { "0".to_string() } else { stripped.to_string() }
            } else {
                ident.to_string()
            }
        })
        .collect();
    let candidate = format!("{core}-{}", normalized.join("."));
    parse_semver_parts(&candidate).map(|_| candidate)
}

pub fn canonicalize_json(value: &Value) -> Result<String, &'static str> {
    let mut out = String::new();
    let mut visited = 0usize;
    canonicalize_inner(value, 0, &mut visited, &mut out)?;
    Ok(out)
}

fn canonicalize_inner(
    value: &Value,
    depth: usize,
    visited: &mut usize,
    out: &mut String,
) -> Result<(), &'static str> {
    *visited += 1;
    if *visited > CANON_MAX_NODES || depth > CANON_MAX_DEPTH {
        return Err("canonical-limit-exceeded");
    }
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => {
            if n.as_f64().is_some_and(|f| !f.is_finite()) {
                return Err("non-finite-number");
            }
            out.push_str(&serde_json::to_string(n).map_err(|_| "num-ser")?);
        }
        Value::String(s) => out.push_str(&serde_json::to_string(s).map_err(|_| "str-ser")?),
        Value::Array(arr) => {
            out.push('[');
            for (i, item) in arr.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonicalize_inner(item, depth + 1, visited, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by_key(|(k, _)| *k);
            out.push('{');
            for (i, (k, v)) in entries.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).map_err(|_| "key-ser")?);
                out.push(':');
                canonicalize_inner(v, depth + 1, visited, out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(!upper.contains(kw), "unexpected DDL keyword {kw} in SQL: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "FOR SHARE",
        "FOR UPDATE",
        "FOR NO KEY UPDATE",
        "FOR KEY SHARE",
        "PG_ADVISORY_",
        "INSERT ",
        "UPDATE ",
        "DELETE ",
    ] {
        assert!(!upper.contains(kw), "unexpected lock/write keyword {kw} in read SQL: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0);
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            in_single = !in_single;
            i += 1;
            continue;
        }
        if !in_single && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                found.insert(sql_text[start..end].parse::<usize>().unwrap());
                i = end;
                continue;
            }
        }
        i += 1;
    }
    let expected: std::collections::BTreeSet<usize> = (1..=expected_count).collect();
    assert_eq!(found, expected, "placeholder mismatch in SQL: {sql_text}");
}

#[cfg(test)]
pub fn assert_timestamptz_utc_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    assert!(!upper.contains("TIMESTAMP WITHOUT TIME ZONE"), "unexpected naive timestamp in SQL: {sql_text}");
    assert!(!upper.contains("TIMEZONE('UTC',"), "naive UTC timezone() used on timestamptz table SQL: {sql_text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_0030_to_0034_trigger_constraints_without_leaking_internals() {
        let cases = [
            ("creator_marketplace_resource_publish_moderated", "creator_marketplace_package_moderated"),
            ("creator_marketplace_resource_release_monotonic_check", "creator_marketplace_resource_version_monotonic"),
            ("creator_marketplace_resource_relist_moderated", "creator_marketplace_relist_moderated"),
            ("creator_marketplace_resource_relist_non_head", "creator_marketplace_relist_non_head"),
            ("creator_marketplace_resource_delist_non_head", "creator_marketplace_delist_non_head"),
            ("creator_marketplace_resource_package_kind_continuity", "creator_marketplace_resource_kind_immutable"),
            ("creator_marketplace_resource_lifecycle_timestamp_required", "creator_marketplace_lifecycle_conflict"),
            ("creator_marketplace_resource_report_package_epoch_reporter_v3_unique", "creator_marketplace_report_duplicate"),
            ("creator_marketplace_package_moderation_decision_coupling", "creator_marketplace_package_moderation_conflict"),
            ("creator_marketplace_library_confirmation_equivocation", "creator_marketplace_library_confirmation_equivocation"),
            ("creator_marketplace_library_package_identity_integrity", "creator_marketplace_library_package_identity_collision"),
        ];
        for (constraint, expected_code) in cases {
            match map_market_constraint_error(Some(constraint), "23514") {
                PgRwError::Conflict { code, message, .. } => {
                    assert_eq!(code.as_deref(), Some(expected_code));
                    for leak in ["postgres://", "SQLSTATE", "DETAIL", "Key ("] {
                        assert!(!message.contains(leak));
                    }
                }
                other => panic!("expected conflict for {constraint}, got {other:?}"),
            }
        }
        assert!(matches!(
            map_market_constraint_error(Some("creator_marketplace_library_active_user_required"), "23514"),
            PgRwError::Forbidden(_)
        ));
        assert!(matches!(
            map_market_constraint_error(Some("creator_marketplace_library_confirmable_kind"), "23514"),
            PgRwError::BadRequest(_)
        ));
        assert!(matches!(
            map_market_constraint_error(None, "42P01"),
            PgRwError::Unavailable(m) if m == SCHEMA_UNAVAILABLE_MSG
        ));
        assert_eq!(
            map_market_constraint_error(Some("creator_marketplace_resource_license_check"), "23514"),
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        );
    }

    #[test]
    fn auth_license_parity_semver_and_canonical_json_hold() {
        assert_eq!(require_user_id_403("  u-1 ").unwrap(), "u-1");
        assert!(matches!(require_user_id_403(" "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(require_user_id_403("u\0x"), Err(PgRwError::Forbidden(_))));
        assert_eq!(normalize_license_filter("toonstudio-standard"), &STANDARD_LICENSE_EQUIVALENTS);
        assert_eq!(normalize_license_filter("toonspectrum-standard"), &STANDARD_LICENSE_EQUIVALENTS);
        assert!(matches_license_filter("toonstudio-standard", "toonspectrum-standard"));
        assert!(!matches_license_filter("cc0-1.0", "toonstudio-standard"));
        assert_eq!(compare_semver("1.0.0-alpha.1", "1.0.0-alpha.beta"), Ok(Ordering::Less));
        assert_eq!(compare_semver("1.0.0+a", "1.0.0+b"), Ok(Ordering::Equal));
        assert_eq!(compare_semver("1.10.0", "1.2.0"), Ok(Ordering::Greater));
        assert_eq!(normalize_legacy_semver("1.0.0-01").as_deref(), Some("1.0.0-1"));
        assert_eq!(canonicalize_json(&json!({"b": 1, "a": 2})).unwrap(), r#"{"a":2,"b":1}"#);
        let hex = package_identity_hash_hex(" pub-1 ", " pkg-1 ");
        assert!(is_valid_hex64_lower(&hex));
        assert_eq!(decode_hex_bytes(&hex).unwrap().len(), 32);
        assert_eq!(escape_like_pattern(r"a%b_c\d"), r"a\%b\_c\\d");
        assert_eq!(ascii_lower_name_key("AbC한글"), "abc한글");
        assert_no_runtime_ddl("SELECT 1 FROM public.\"creator_marketplace_resource\"");
    }
}

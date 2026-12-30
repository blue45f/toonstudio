#![forbid(unsafe_code)]
//! 커뮤니티 도메인(`0058`, `0104`, `0105`, `0164`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - `fan_post*`, `community_cafe*` 시각 컬럼은 naive UTC `timestamp without time zone` 정본이다.
//!   쓰기는 `timezone('UTC', now())` / `(NULLIF($n::text, '')::timestamptz AT TIME ZONE 'UTC')`,
//!   읽기는 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`로 이중 시프트를 차단한다.
//! - `community_post_attachment`는 `timestamptz(3)` 정본이므로 `sql.rs` 하단에 분리해 관리한다.
//! - `with_query_client` 읽기 경로는 `FOR SHARE`/`FOR UPDATE` 없이 비잠금으로 유지한다.
//! - `community_cafe_invite.codeHash`, DSN, 원시 SQLSTATE는 절대 외부에 노출하지 않는다.

pub mod admin_bridge;
pub mod attachments;
pub mod cafes;
pub mod governance;
pub mod posts;
pub mod reviews;
pub mod sql;

use std::collections::{HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError};

pub const COMMUNITY_CAFE_KINDS: [&str; 6] =
    ["creator", "work", "genre", "project", "study", "social"];
pub const COMMUNITY_CAFE_VISIBILITIES: [&str; 2] = ["public", "private"];
pub const COMMUNITY_CAFE_JOIN_POLICIES: [&str; 3] = ["open", "approval", "invite"];
pub const COMMUNITY_CAFE_POSTING_POLICIES: [&str; 2] = ["members", "staff"];
pub const COMMUNITY_CAFE_ROLES: [&str; 4] = ["owner", "admin", "moderator", "member"];
pub const POST_KINDS: [&str; 6] = ["talk", "theory", "fanart", "cosplay", "event", "cheer"];
pub const POST_SCOPES: [&str; 4] = ["title", "author", "pencafe", "cafe"];

pub const MAX_OWNED_COMMUNITIES: i64 = 5;
pub const MAX_JOIN_MESSAGE: usize = 300;
pub const MAX_BAN_REASON: usize = 300;
pub const MAX_REPLY_DEPTH: usize = 4;
pub const MAX_REPLY_TEXT_LENGTH: usize = 700;
pub const MAX_POST_TEXT_LENGTH: usize = 1_200;
pub const MAX_POST_TITLE_LENGTH: usize = 80;
pub const ATTACHMENT_MAX_COUNT: usize = 3;

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ADMIN_ONLY_MSG: &str = "관리자만 볼 수 있어요.";
pub const CAFE_NOT_FOUND_MSG: &str = "커뮤니티를 찾을 수 없어요.";
pub const POST_NOT_FOUND_MSG: &str = "토론 글을 찾을 수 없어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "커뮤니티 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "커뮤니티 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "community row decode error";

/// 미인증·공백·NUL 포함 사용자 ID를 `401("로그인이 필요해요.")`로 거부한다.
pub fn require_user_401(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn optional_viewer_id(raw: Option<&str>) -> Option<String> {
    let value = raw?;
    if value.contains('\0') {
        return None;
    }
    let trimmed = value.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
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

/// 읽기 전용 경로(`with_query_client`)에서 비잠금으로 활성 `admin`/`operator` 권한을 검증한다.
pub async fn require_staff_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let row = client
        .query_opt(sql::SELECT_ACTIVE_STAFF_CLIENT_SQL, &[&actor])
        .await
        .map_err(map_community_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 쓰기 트랜잭션 안에서 활성 `admin`/`operator` 권한을 `FOR SHARE`로 재검증한다.
pub async fn require_staff_tx(tx: &Transaction<'_>, actor_id: &str) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let row = tx
        .query_opt(sql::SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_community_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 행 디코딩 실패를 원시 오류/컬럼명 없이 고정 메시지로 축약한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.to_string(),
        details: None,
    }
}

pub(crate) fn map_community_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => conflict_err(CONFLICT_MSG),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·SQLSTATE·원시 상세를 제거해 안전 오류로 변환한다.
pub fn map_community_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_community_sqlstate(db_err.code().code()),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn unique_violation_constraint(err: &tokio_postgres::Error) -> Option<&str> {
    let db_err = err.as_db_error()?;
    (db_err.code().code() == "23505")
        .then(|| db_err.constraint())
        .flatten()
}

pub fn role_rank(role: Option<&str>) -> u8 {
    match role {
        Some("owner") => 4,
        Some("admin") => 3,
        Some("moderator") => 2,
        Some("member") => 1,
        _ => 0,
    }
}

pub fn can_manage_cafe(role: Option<&str>) -> bool {
    role_rank(role) >= 3
}

pub fn can_moderate_cafe(role: Option<&str>) -> bool {
    role_rank(role) >= 2
}

pub fn can_publish_cafe_post(role: Option<&str>, posting_policy: &str) -> bool {
    match role {
        None => false,
        Some(_) if posting_policy == "members" => true,
        Some(_) => can_moderate_cafe(role),
    }
}

pub fn parse_enum<'a>(value: &str, allowed: &[&'a str], fallback: &'a str) -> &'a str {
    allowed.iter().copied().find(|&item| item == value).unwrap_or(fallback)
}

pub fn value_as_string(val: Option<&Value>) -> String {
    match val {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(_) => String::new(),
    }
}

pub fn clean_inline(raw: &str, max_chars: usize) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect()
}

pub fn normalize_multiline(raw: &str) -> String {
    let lf = raw.replace("\r\n", "\n");
    let trimmed = lf.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut newlines = 0_usize;
    for ch in trimmed.chars() {
        if ch == '\n' {
            newlines += 1;
            if newlines <= 2 {
                out.push('\n');
            }
        } else {
            newlines = 0;
            out.push(ch);
        }
    }
    out
}

pub fn clean_multiline(raw: &str, max_chars: usize) -> String {
    normalize_multiline(raw).chars().take(max_chars).collect()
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

pub fn normalize_tag_filter(raw: &str) -> String {
    raw.trim()
        .trim_start_matches('#')
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_lowercase()
        .chars()
        .take(30)
        .collect()
}

pub fn slugify_cafe_name(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let mut collapsed = String::with_capacity(lower.len());
    let mut prev_dash = false;
    for ch in lower.chars() {
        if ch.is_whitespace() || ch == '_' || ch == '-' {
            if !prev_dash && !collapsed.is_empty() {
                collapsed.push('-');
                prev_dash = true;
            }
        } else if ch.is_alphabetic() || ch.is_numeric() {
            collapsed.push(ch);
            prev_dash = false;
        }
    }
    collapsed
        .trim_matches('-')
        .chars()
        .take(60)
        .collect()
}

pub fn parse_json_string_array(raw: &str) -> Vec<String> {
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Array(arr)) => arr
            .into_iter()
            .filter_map(|v| match v {
                Value::String(s) => Some(s),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

pub fn decode_json_object_text(raw: &str) -> Value {
    match serde_json::from_str::<Value>(raw) {
        Ok(val @ Value::Object(_)) => val,
        _ => crate::http_types::json_empty_object(),
    }
}

pub fn encode_json_text(val: &Value) -> String {
    serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string())
}

pub fn author_json(user_id: &str, name: Option<&str>, avatar: Option<&str>) -> Value {
    json!({
        "id": user_id,
        "name": name.unwrap_or("익명"),
        "avatar": avatar.unwrap_or("#7c5cfc"),
    })
}

pub struct FlatReplyRow {
    pub id: String,
    pub parent_id: Option<String>,
    pub base_json: Map<String, Value>,
    pub deleted: bool,
}

/// 플랫 댓글 목록을 트리로 조립한다. 보이지 않는 부모 노드는 루트로 승격하고 삭제 노드를 마스킹한다.
pub fn build_reply_tree_values(rows: Vec<FlatReplyRow>) -> Vec<Value> {
    let visible_ids: HashSet<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut children_map: HashMap<String, Vec<usize>> = HashMap::new();
    let mut root_indices: Vec<usize> = Vec::new();
    for (idx, row) in rows.iter().enumerate() {
        if let Some(ref pid) = row.parent_id {
            if visible_ids.contains(pid) && pid != &row.id {
                children_map.entry(pid.clone()).or_default().push(idx);
                continue;
            }
        }
        root_indices.push(idx);
    }

    fn materialize(
        idx: usize,
        rows: &[FlatReplyRow],
        children_map: &HashMap<String, Vec<usize>>,
        visited: &mut HashSet<usize>,
    ) -> Value {
        let row = &rows[idx];
        let mut obj = row.base_json.clone();
        if row.deleted {
            obj.insert("deleted".into(), json!(true));
            obj.insert("text".into(), json!(""));
            obj.insert(
                "author".into(),
                json!({ "name": "삭제됨", "avatar": "#5b5751" }),
            );
        } else {
            obj.insert("deleted".into(), json!(false));
        }
        let mut children = Vec::new();
        if let Some(child_indices) = children_map.get(&row.id) {
            for &c_idx in child_indices {
                if visited.insert(c_idx) {
                    children.push(materialize(c_idx, rows, children_map, visited));
                }
            }
        }
        obj.insert("children".into(), Value::Array(children));
        Value::Object(obj)
    }

    let mut visited = HashSet::new();
    let mut roots = Vec::with_capacity(root_indices.len());
    for r_idx in root_indices {
        if visited.insert(r_idx) {
            roots.push(materialize(r_idx, &rows, &children_map, &mut visited));
        }
    }
    roots
}

pub fn count_reply_tree(items: &[Value]) -> usize {
    items
        .iter()
        .map(|node| {
            let sub = node
                .get("children")
                .and_then(Value::as_array)
                .map_or(0, |arr| count_reply_tree(arr));
            1 + sub
        })
        .sum()
}

pub fn parse_limit_clamped(raw: Option<usize>, default_val: usize, max_val: usize) -> usize {
    raw.unwrap_or(default_val).clamp(1, max_val)
}

pub(crate) fn parse_limit_usize(limit: usize, max_val: usize) -> usize {
    if limit == 0 {
        20
    } else {
        limit.clamp(1, max_val)
    }
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(
            !upper.contains(kw),
            "unexpected DDL keyword {kw} in SQL: {sql_text}"
        );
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
        assert!(
            !upper.contains(kw),
            "unexpected lock/write keyword {kw} in read SQL: {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_naive_utc_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "CLOCK_TIMESTAMP(",
        "LOCALTIMESTAMP",
        "CURRENT_TIMESTAMP",
        "TIMESTAMP WITHOUT TIME ZONE",
    ] {
        assert!(
            !upper.contains(kw),
            "unexpected timestamp expression {kw} in naive UTC SQL: {sql_text}"
        );
    }
    let bytes = upper.as_bytes();
    let mut pos = 0;
    while let Some(offset) = upper[pos..].find("TO_CHAR(") {
        let start = pos + offset + "TO_CHAR(".len();
        let mut depth = 1_usize;
        let mut idx = start;
        while idx < bytes.len() && depth > 0 {
            if bytes[idx] == b'(' {
                depth += 1;
            } else if bytes[idx] == b')' {
                depth -= 1;
            }
            idx += 1;
        }
        let body = &upper[start..idx.saturating_sub(1)];
        assert!(
            !body.contains("AT TIME ZONE"),
            "double-shifted naive UTC read inside to_char(): {sql_text}"
        );
        pos = idx;
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("NOW()") {
        let abs = pos + offset;
        let prefix = upper[..abs].trim_end();
        assert!(
            prefix.ends_with("TIMEZONE('UTC',"),
            "bare now() in naive UTC SQL (must use timezone('UTC', now())): {sql_text}"
        );
        pos = abs + "NOW()".len();
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("::TIMESTAMP") {
        let after = pos + offset + "::TIMESTAMP".len();
        assert_eq!(
            bytes.get(after..after + 2),
            Some(b"TZ".as_slice()),
            "unexpected non-tz ::timestamp cast in SQL: {sql_text}"
        );
        pos = after;
    }
}

#[cfg(test)]
pub fn assert_no_code_hash_projection(sql_text: &str) {
    let lower = sql_text.to_ascii_lowercase();
    if let Some(after_select) = lower.strip_prefix("select ") {
        let bytes = after_select.as_bytes();
        let mut depth = 0_usize;
        let mut from_idx = after_select.len();
        for i in 0..bytes.len() {
            match bytes[i] {
                b'(' => depth += 1,
                b')' => depth = depth.saturating_sub(1),
                _ if depth == 0 && after_select[i..].starts_with(" from ") => {
                    from_idx = i;
                    break;
                }
                _ => {}
            }
        }
        assert!(
            !after_select[..from_idx].contains("codehash"),
            "codeHash leaked in SELECT projection: {sql_text}"
        );
    }
    if let Some(idx) = lower.find(" returning ") {
        assert!(
            !lower[idx..].contains("codehash"),
            "codeHash leaked in RETURNING projection: {sql_text}"
        );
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
mod tests {
    use super::*;

    #[test]
    fn auth_redaction_and_helpers_hold() {
        assert_eq!(require_user_401("  u-1  ").unwrap(), "u-1");
        assert_eq!(
            require_user_401(""),
            Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()))
        );
        assert_eq!(
            require_user_401("   \t"),
            Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()))
        );
        assert_eq!(
            require_user_401("u-1\0x"),
            Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()))
        );
        assert_eq!(optional_viewer_id(Some("  ")), None);
        assert_eq!(optional_viewer_id(Some("u-1\0")), None);
        assert_eq!(optional_viewer_id(Some(" u-2 ")).as_deref(), Some("u-2"));
        assert_eq!(map_community_sqlstate("23505"), conflict_err(CONFLICT_MSG));
        assert_eq!(
            map_community_sqlstate("22P02"),
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        );
        assert_eq!(
            map_community_sqlstate("42P01"),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string())
        );
        assert_eq!(
            map_community_sqlstate("08006"),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
        for msg in [
            ROW_DECODE_ERR_MSG,
            SCHEMA_UNAVAILABLE_MSG,
            STORE_UNAVAILABLE_MSG,
            INVALID_INPUT_MSG,
            CONFLICT_MSG,
        ] {
            for leaked in ["postgres://", "SQLSTATE", "codeHash", "DETAIL", "Key ("] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
        assert_eq!(slugify_cafe_name("  판타지_모임!! 2026 "), "판타지-모임-2026");
        assert_eq!(escape_like_pattern(r"a%b_c\d"), r"a\%b\_c\\d");
        assert_eq!(role_rank(Some("owner")), 4);
        assert!(can_manage_cafe(Some("admin")));
        assert!(!can_manage_cafe(Some("moderator")));
        assert!(can_moderate_cafe(Some("moderator")));
        assert!(can_publish_cafe_post(Some("member"), "members"));
        assert!(!can_publish_cafe_post(Some("member"), "staff"));
    }

    #[test]
    fn reply_tree_masks_deleted_and_promotes_orphans() {
        let mut root_map = Map::new();
        root_map.insert("id".into(), json!("r1"));
        root_map.insert("text".into(), json!("secret"));
        let mut orphan_map = Map::new();
        orphan_map.insert("id".into(), json!("r2"));
        orphan_map.insert("text".into(), json!("reply"));
        let tree = build_reply_tree_values(vec![
            FlatReplyRow {
                id: "r1".into(),
                parent_id: None,
                base_json: root_map,
                deleted: true,
            },
            FlatReplyRow {
                id: "r2".into(),
                parent_id: Some("blocked-parent".into()),
                base_json: orphan_map,
                deleted: false,
            },
        ]);
        assert_eq!(tree.len(), 2);
        assert_eq!(count_reply_tree(&tree), 2);
        assert_eq!(tree[0]["deleted"], json!(true));
        assert_eq!(tree[0]["text"], json!(""));
        assert_eq!(tree[0]["author"]["name"], json!("삭제됨"));
        assert_eq!(tree[1]["text"], json!("reply"));
    }
}

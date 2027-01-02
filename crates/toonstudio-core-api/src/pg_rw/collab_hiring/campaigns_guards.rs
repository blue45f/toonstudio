#![forbid(unsafe_code)]
//! 창작자 채용 캠페인 잠금·권한·자격 검증·오류 매핑 헬퍼.

use serde_json::{Map, Value};

use super::campaigns_sql::*;
use super::STORE_UNAVAILABLE_MSG;
use crate::crypto::{parse_iso8601_ms, sha256_hex, write_uuid_v4_bytes};
use crate::pg_rw::{PgRwClient, PgRwError};
use crate::pg_tls::redact_pg_error_text;

pub(super) struct PostLock {
    pub(super) owner_id: String,
    pub(super) version: i32,
    pub(super) status: String,
    pub(super) hidden: bool,
    pub(super) past_deadline: bool,
}
pub(super) struct SlotTermsRef {
    pub(super) role: String,
    pub(super) tools: Vec<String>,
    pub(super) formats: Vec<String>,
    pub(super) starts_at: String,
    pub(super) due_at: String,
    starts_ms: u64,
    pub(super) due_ms: u64,
    pub(super) max_rate: i64,
    pub(super) rate_unit: String,
}

pub(super) fn new_uuid_v4() -> String {
    let mut out = [0_u8; 36];
    write_uuid_v4_bytes(&mut out);
    String::from_utf8(out.to_vec()).unwrap_or_default()
}
pub(super) fn bad_input() -> PgRwError { PgRwError::BadRequest("입력 항목의 형식과 길이를 확인해 주세요.".into()) }
pub(super) fn conflict_code(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: message.into(), details: None }
}
pub(super) fn automation_disabled_err() -> PgRwError {
    PgRwError::Unavailable("자동 초대가 운영 설정에서 활성화되지 않았어요. 수동 초대를 이용해 주세요.".into())
}
fn unavailable_redacted(err: &tokio_postgres::Error) -> PgRwError {
    let _redacted = redact_pg_error_text(&err.to_string(), "");
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into())
}
pub(super) fn map_pg_sqlstate(code: &str) -> Option<PgRwError> {
    match code {
        "23505" => Some(conflict_code("hiring_conflict", "요청이 현재 상태와 충돌했어요. 다시 확인해 주세요.")),
        "23503" => Some(PgRwError::NotFound("연결된 대상을 찾을 수 없어요.".into())),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => Some(bad_input()),
        "40P01" | "40001" | "55P03" => Some(conflict_code("CONCURRENT_MODIFICATION", "요청 상태가 바뀌었어요. 잠시 후 다시 시도해 주세요.")),
        _ => None,
    }
}
pub(super) fn map_pg_error(err: tokio_postgres::Error) -> PgRwError { err.as_db_error().and_then(|db| map_pg_sqlstate(db.code().code())).unwrap_or_else(|| unavailable_redacted(&err)) }
pub(super) fn decode_err(err: tokio_postgres::Error) -> PgRwError { unavailable_redacted(&err) }
pub(super) fn check_uuid(raw: &str) -> Result<&str, PgRwError> {
    let b = raw.as_bytes();
    if b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }) { Ok(raw) } else { Err(bad_input()) }
}
pub(super) fn parse_ms(raw: &str) -> Result<u64, PgRwError> {
    parse_iso8601_ms(raw).and_then(|v| u64::try_from(v).ok()).ok_or_else(bad_input)
}
pub(super) fn canonical_digest(v: &Value) -> String {
    fn sort(v: &Value) -> Value {
        match v {
            Value::Array(a) => Value::Array(a.iter().map(sort).collect()),
            Value::Object(o) => {
                let mut pairs: Vec<_> = o.iter().collect();
                pairs.sort_by(|a, b| a.0.cmp(b.0));
                let mut m = Map::with_capacity(pairs.len());
                for (k, val) in pairs { m.insert(k.clone(), sort(val)); }
                Value::Object(m)
            }
            other => other.clone(),
        }
    }
    sha256_hex(serde_json::to_string(&sort(v)).unwrap_or_default().as_bytes())
}

pub(super) fn extract_slot_terms(v: &Value) -> Result<SlotTermsRef, PgRwError> {
    if v.get("compensation").and_then(Value::as_str) == Some("revenue-share") {
        return Err(conflict_code("hiring_invalid_terms", "지원하지 않거나 유효하지 않은 보수 조건이에요."));
    }
    let s_arr = |k: &str| v.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect::<Vec<_>>()).ok_or_else(bad_input);
    let role = v.get("role").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let starts_at = v.get("startsAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let due_at = v.get("dueAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let max_rate = v.get("maxRate").and_then(Value::as_u64).ok_or_else(bad_input)? as i64;
    let rate_unit = v.get("rateUnit").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    Ok(SlotTermsRef {
        role, tools: s_arr("tools")?, formats: s_arr("formats")?,
        starts_ms: parse_ms(&starts_at)?, due_ms: parse_ms(&due_at)?, starts_at, due_at, max_rate, rate_unit,
    })
}

fn peak_overlap(intervals: &[(u64, u64)], window: (u64, u64)) -> i32 {
    let mut events: Vec<(u64, i32)> = Vec::with_capacity(intervals.len() * 2);
    for &(s, e) in intervals {
        let (st, en) = (s.max(window.0), e.min(window.1));
        if st < en { events.push((st, 1)); events.push((en, -1)); }
    }
    events.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let (mut active, mut peak) = (0_i32, 0_i32);
    for (_, d) in events { active += d; if active > peak { peak = active; } }
    peak
}

pub(super) async fn begin_ready(client: &PgRwClient<'_>, require_auto: bool) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(map_pg_error)?;
    client.query_opt(if require_auto { REQUIRE_AUTO_READY_SQL } else { REQUIRE_READY_SQL }, &[]).await.map_err(map_pg_error)?;
    Ok(())
}
pub(super) async fn require_active(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if user_id.is_empty() || client.query_opt(REQUIRE_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized("사용 가능한 계정으로 로그인해 주세요.".into()));
    }
    Ok(())
}
pub(super) async fn advisory_lock(client: &PgRwClient<'_>, key: &str) -> Result<(), PgRwError> {
    client.query_opt(ADVISORY_LOCK_SQL, &[&key]).await.map_err(map_pg_error)?;
    Ok(())
}
pub(super) async fn lock_post(client: &PgRwClient<'_>, post_id: &str) -> Result<PostLock, PgRwError> {
    let r = client.query_opt(LOCK_POST_SQL, &[&post_id]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    Ok(PostLock { owner_id: r.try_get(1).map_err(decode_err)?, version: r.try_get(2).map_err(decode_err)?, status: r.try_get(3).map_err(decode_err)?, hidden: r.try_get(4).map_err(decode_err)?, past_deadline: r.try_get(5).map_err(decode_err)? })
}
pub(super) fn require_owner(post: &PostLock, actor: &str) -> Result<(), PgRwError> {
    if post.owner_id != actor { Err(PgRwError::Forbidden("공고 작성자만 관리할 수 있어요.".into())) } else { Ok(()) }
}
pub(super) fn ensure_open(status: &str, hidden: bool, past_deadline: bool) -> Result<(), PgRwError> {
    if hidden { return Err(PgRwError::NotFound("공고를 찾을 수 없어요.".into())); }
    if status != "open" || past_deadline { return Err(conflict_code("hiring_post_closed", "모집이 마감되었어요.")); }
    Ok(())
}
pub(super) async fn ensure_current_open(client: &PgRwClient<'_>, post_id: &str, due_ms: u64) -> Result<(), PgRwError> {
    let r = client.query_opt(CHECK_CURRENT_OPEN_SQL, &[&post_id]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    ensure_open(&r.try_get::<_, String>(0).map_err(decode_err)?, r.try_get::<_, bool>(1).map_err(decode_err)?, r.try_get::<_, bool>(2).map_err(decode_err)?)?;
    let now_ms = parse_ms(&r.try_get::<_, String>(3).map_err(decode_err)?)?;
    if due_ms <= now_ms { return Err(conflict_code("hiring_task_elapsed", "작업 납기일이 지났어요. 모집 조건을 다시 확인해 주세요.")); }
    Ok(())
}
pub(super) async fn expire_holds_range(client: &PgRwClient<'_>, post_id: &str, idxs: &[usize]) -> Result<(), PgRwError> {
    for &i in idxs {
        if i == 4 { client.query(LOCK_POST_INVITATIONS_SQL, &[&post_id]).await.map_err(map_pg_error)?; }
        client.execute(EXPIRE_HOLDS_SQLS[i], &[&post_id]).await.map_err(map_pg_error)?;
    }
    Ok(())
}
pub(super) async fn expire_holds(client: &PgRwClient<'_>, post_id: &str) -> Result<(), PgRwError> { expire_holds_range(client, post_id, &[0, 1, 2, 3, 4, 5, 6, 7, 8]).await }
pub(super) async fn lock_capacities(client: &PgRwClient<'_>, ids: &[String]) -> Result<(), PgRwError> {
    let mut sorted = ids.to_vec();
    sorted.sort_unstable_by(|a, b| a.as_bytes().cmp(b.as_bytes()));
    sorted.dedup();
    if sorted.is_empty() { return Ok(()); }
    client.execute(INSERT_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?;
    client.query(LOCK_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?;
    Ok(())
}
pub(super) async fn prior_receipt(client: &PgRwClient<'_>, actor: &str, action: &str, mid: &str, digest: &str) -> Result<Option<Value>, PgRwError> {
    let Some(r) = client.query_opt(SELECT_RECEIPT_SQL, &[&actor, &action, &mid]).await.map_err(map_pg_error)? else { return Ok(None) };
    if r.try_get::<_, String>(0).map_err(decode_err)? != digest {
        return Err(conflict_code("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요."));
    }
    Ok(Some(r.try_get(1).map_err(decode_err)?))
}
pub(super) async fn is_eligible(client: &PgRwClient<'_>, recruiter: &str, candidate: &str, terms: &SlotTermsRef) -> Result<bool, PgRwError> {
    let Some(r) = client.query_opt(ELIGIBLE_CHECK_SQL, &[&candidate, &recruiter]).await.map_err(map_pg_error)? else { return Ok(false) };
    let (roles, tools, formats): (Value, Value, Value) = (r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?, r.try_get(2).map_err(decode_err)?);
    let (min_rate, rate_unit): (i64, String) = (r.try_get(3).map_err(decode_err)?, r.try_get(4).map_err(decode_err)?);
    let (discoverable, opt_in, cap): (bool, bool, i32) = (r.try_get(5).map_err(decode_err)?, r.try_get(6).map_err(decode_err)?, r.try_get(7).map_err(decode_err)?);
    let (a_start, a_end, a_exp, now_ms) = (parse_ms(&r.try_get::<_, String>(8).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(9).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(10).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(11).map_err(decode_err)?)?);
    let has = |arr: &Value, needle: &str| arr.as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(needle)));
    if !discoverable || !opt_in || rate_unit != terms.rate_unit || min_rate > terms.max_rate
        || terms.due_ms <= now_ms || a_start > now_ms || a_exp <= now_ms || a_start > terms.starts_ms || a_end < terms.due_ms
        || !has(&roles, &terms.role) || !terms.tools.iter().all(|t| has(&tools, t)) || !terms.formats.iter().all(|f| has(&formats, f))
    {
        return Ok(false);
    }
    let rows = client.query(SELECT_OVERLAP_INTERVALS_SQL, &[&candidate]).await.map_err(map_pg_error)?;
    let mut intervals = Vec::with_capacity(rows.len());
    for row in rows {
        intervals.push((parse_ms(&row.try_get::<_, String>(0).map_err(decode_err)?)?, parse_ms(&row.try_get::<_, String>(1).map_err(decode_err)?)?));
    }
    Ok(cap > peak_overlap(&intervals, (terms.starts_ms, terms.due_ms)))
}

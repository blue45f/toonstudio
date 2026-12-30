#![forbid(unsafe_code)]
//! 공개 작품 정보와 별도로 원본 획에 팀 권한을 적용한다.
//!
//! PG17 모드(`rust-pg17-runtime` 또는 `studio-live`·`creator` PG17 활성화)에서는
//! 인메모리 `state.creator_studio`를 절대 신뢰하지 않고 `public."creator_work"`,
//! `public."creator_draft_collaboration_room"`, `public."creator_work_collaborator"`,
//! `public."user"`를 잠금 없는 순수 `SELECT`(`PgRwPool::with_query_client`)로 조회한다.
//! PG17 풀이 없거나 조회가 실패하면 `503`으로 fail-closed 한다.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};
use std::time::Instant;

use tokio_postgres::Row;

use super::creator_studio_store::{can_edit_work, CreatorStudioState};
use super::CoreState;
use crate::config::{CoreRuntimeMode, ServerConfig};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError};

pub(crate) const STUDIO_LIVE_DOMAIN: &str = "studio-live";
const DENIED_MSG: &str = "이 작품의 스트로크에 접근할 권한이 없어요.";
const CACHE_CONTROL_PRIVATE: &str = "private, no-store, max-age=0";
const MAX_ID_CHARS: usize = 160;
const UNAVAILABLE_ERR_MSG: &str = "실시간 스트로크 권한 저장소를 사용할 수 없어요.";

pub(crate) const ACCESS_CACHE_MAX_ENTRIES: usize = 4_096;
pub(crate) const ACCESS_CACHE_TTL_MS: i64 = 2_000;

const SELECT_STROKE_ACCESS_SQL: &str = r#"SELECT w."userId"::text, w."status"::text, w."hidden", d."status"::text, d."ownerUserId"::text, CASE WHEN d."expiresAt" IS NOT NULL THEN (d."expiresAt" > clk.ts) ELSE NULL END, c."role"::text, c."status"::text, CASE WHEN d."expiresAt" IS NOT NULL AND d."expiresAt" > clk.ts THEN CASE WHEN d."expiresAt" - clk.ts >= interval '2 seconds' THEN 2000::bigint ELSE GREATEST(0::bigint, FLOOR(EXTRACT(EPOCH FROM (d."expiresAt" - clk.ts)) * 1000)::bigint) END ELSE NULL END FROM public."creator_work" AS w CROSS JOIN (SELECT clock_timestamp() AS ts) AS clk INNER JOIN public."user" AS u ON u."id" = $2::text AND u."status" = 'active' AND u."mergedIntoUserId" IS NULL AND u."deletedAt" IS NULL LEFT JOIN public."creator_draft_collaboration_room" AS d ON d."workId" = w."id" LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = w."id" AND c."userId" = $2::text WHERE w."id" = $1::text AND w."deletedAt" IS NULL LIMIT 1"#;
const SELECT_STROKE_ACCESS_BATCH_SQL: &str = r#"SELECT a.user_id::text, w."userId"::text, w."status"::text, w."hidden", d."status"::text, d."ownerUserId"::text, CASE WHEN d."expiresAt" IS NOT NULL THEN (d."expiresAt" > clk.ts) ELSE NULL END, c."role"::text, c."status"::text, CASE WHEN d."expiresAt" IS NOT NULL AND d."expiresAt" > clk.ts THEN CASE WHEN d."expiresAt" - clk.ts >= interval '2 seconds' THEN 2000::bigint ELSE GREATEST(0::bigint, FLOOR(EXTRACT(EPOCH FROM (d."expiresAt" - clk.ts)) * 1000)::bigint) END ELSE NULL END FROM public."creator_work" AS w CROSS JOIN (SELECT clock_timestamp() AS ts) AS clk CROSS JOIN unnest($2::text[]) AS a(user_id) INNER JOIN public."user" AS u ON u."id" = a.user_id AND u."status" = 'active' AND u."mergedIntoUserId" IS NULL AND u."deletedAt" IS NULL LEFT JOIN public."creator_draft_collaboration_room" AS d ON d."workId" = w."id" LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = w."id" AND c."userId" = a.user_id WHERE w."id" = $1::text AND w."deletedAt" IS NULL"#;

struct PgStrokeAccessRow {
    owner_user_id: String,
    work_status: String,
    work_hidden: bool,
    draft_status: Option<String>,
    draft_owner: Option<String>,
    draft_unexpired: Option<bool>,
    collab_role: Option<String>,
    collab_status: Option<String>,
    draft_remaining_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct AccessCacheKey {
    work_id: String,
    user_id: String,
    write: bool,
}

struct PositiveAccessCache {
    max_entries: usize,
    epoch: u64,
    next_seq: u64,
    entries: HashMap<AccessCacheKey, (i64, u64)>,
    order: VecDeque<(u64, AccessCacheKey)>,
}

impl PositiveAccessCache {
    fn new(max_entries: usize) -> Self {
        Self {
            max_entries: max_entries.max(1),
            epoch: 0,
            next_seq: 0,
            entries: HashMap::with_capacity(max_entries.min(256)),
            order: VecDeque::with_capacity(max_entries.min(256)),
        }
    }

    fn is_granted(&mut self, work_id: &str, user_id: &str, write: bool, now_ms: i64) -> bool {
        let key = AccessCacheKey {
            work_id: work_id.to_owned(),
            user_id: user_id.to_owned(),
            write,
        };
        match self.entries.get(&key).copied() {
            Some((expires_at_ms, _)) if expires_at_ms > now_ms => true,
            Some(_) => {
                self.entries.remove(&key);
                false
            }
            None => false,
        }
    }

    fn insert_positive(
        &mut self,
        work_id: &str,
        user_id: &str,
        write: bool,
        expires_at_ms: i64,
        now_ms: i64,
    ) {
        if expires_at_ms <= now_ms {
            return;
        }
        let key = AccessCacheKey {
            work_id: work_id.to_owned(),
            user_id: user_id.to_owned(),
            write,
        };
        if !self.entries.contains_key(&key) && self.entries.len() >= self.max_entries {
            self.evict_for_new_entry(now_ms);
        }
        self.next_seq = self.next_seq.wrapping_add(1);
        let seq = self.next_seq;
        self.entries.insert(key.clone(), (expires_at_ms, seq));
        self.order.push_back((seq, key));
        if self.order.len() > self.max_entries.saturating_mul(2) {
            self.compact_order(now_ms);
        }
    }

    fn evict_for_new_entry(&mut self, now_ms: i64) {
        self.entries.retain(|_, (exp, _)| *exp > now_ms);
        while self.entries.len() >= self.max_entries {
            let Some((seq, old_key)) = self.order.pop_front() else {
                self.entries.clear();
                break;
            };
            if self
                .entries
                .get(&old_key)
                .is_some_and(|&(_, cur_seq)| cur_seq == seq)
            {
                self.entries.remove(&old_key);
            }
        }
    }

    fn compact_order(&mut self, now_ms: i64) {
        self.entries.retain(|_, (exp, _)| *exp > now_ms);
        let mut kept = VecDeque::with_capacity(self.entries.len());
        while let Some((seq, key)) = self.order.pop_front() {
            if self
                .entries
                .get(&key)
                .is_some_and(|&(exp, cur_seq)| cur_seq == seq && exp > now_ms)
            {
                kept.push_back((seq, key));
            }
        }
        self.order = kept;
    }

    fn invalidate_work(&mut self, work_id: &str) {
        self.epoch = self.epoch.wrapping_add(1);
        self.entries.retain(|k, _| k.work_id != work_id);
    }
}

static ACCESS_CACHE_ORIGIN: LazyLock<Instant> = LazyLock::new(Instant::now);
static POSITIVE_ACCESS_CACHE: LazyLock<Mutex<PositiveAccessCache>> =
    LazyLock::new(|| Mutex::new(PositiveAccessCache::new(ACCESS_CACHE_MAX_ENTRIES)));

fn cache_now_ms() -> i64 {
    ACCESS_CACHE_ORIGIN
        .elapsed()
        .as_millis()
        .min(i64::MAX as u128) as i64
}

fn compute_positive_grant_expiry_ms(
    now_ms: i64,
    draft_status: Option<&str>,
    draft_room_expires_at_ms: Option<i64>,
) -> Option<i64> {
    let default_exp = now_ms.saturating_add(ACCESS_CACHE_TTL_MS);
    match draft_status {
        None | Some("promoted") => Some(default_exp),
        Some("active") => {
            let room_exp = draft_room_expires_at_ms?;
            if room_exp <= now_ms {
                return None;
            }
            Some(default_exp.min(room_exp))
        }
        Some(_) => None,
    }
}

/// 작품의 멤버십·초안 협업방 변경 커밋 직후 이 인스턴스의 긍정 권한 캐시를 즉시 무효화한다.
/// 다중 인스턴스 환경에서는 2초 TTL과 `draft_remaining_ms` 상한으로 자연 만료된다.
pub(crate) fn invalidate_work_access(work_id: &str) {
    if let Ok(mut cache) = POSITIVE_ACCESS_CACHE.lock() {
        cache.invalidate_work(work_id);
    }
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE.into()));
    err
}

fn denied_error() -> ApiError {
    private_no_store_err(ApiError::forbidden(DENIED_MSG))
}

fn unavailable_error() -> ApiError {
    private_no_store_err(database_unavailable_503(STUDIO_LIVE_DOMAIN))
}

fn is_valid_id(value: &str) -> bool {
    (1..=MAX_ID_CHARS).contains(&value.chars().count())
        && value == value.trim()
        && !value.chars().any(|c| {
            let cp = u32::from(c);
            cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
        })
}

fn is_draft_lease_valid(row: &PgStrokeAccessRow) -> bool {
    let Some(status) = row.draft_status.as_deref() else {
        return true;
    };
    if row.draft_owner.as_deref() != Some(row.owner_user_id.as_str()) {
        return false;
    }
    match status {
        "promoted" => true,
        "active" => row.work_status == "draft" && row.work_hidden && row.draft_unexpired == Some(true),
        _ => false,
    }
}

fn has_pg_stroke_access(actor_user_id: &str, row: &PgStrokeAccessRow, write: bool) -> bool {
    if actor_user_id.is_empty() || row.owner_user_id.is_empty() || !is_draft_lease_valid(row) {
        return false;
    }
    if actor_user_id == row.owner_user_id {
        return true;
    }
    if row.collab_status.as_deref() != Some("active") {
        return false;
    }
    matches!(
        (row.collab_role.as_deref(), write),
        (Some("admin" | "editor"), _) | (Some("commenter" | "viewer"), false)
    )
}

fn decode_pg_access_row(row: &Row, offset: usize) -> Result<PgStrokeAccessRow, PgRwError> {
    let err = |_| PgRwError::Unavailable(UNAVAILABLE_ERR_MSG.into());
    Ok(PgStrokeAccessRow {
        owner_user_id: row.try_get(offset).map_err(err)?,
        work_status: row.try_get(offset + 1).map_err(err)?,
        work_hidden: row.try_get(offset + 2).map_err(err)?,
        draft_status: row.try_get(offset + 3).map_err(err)?,
        draft_owner: row.try_get(offset + 4).map_err(err)?,
        draft_unexpired: row.try_get(offset + 5).map_err(err)?,
        collab_role: row.try_get(offset + 6).map_err(err)?,
        collab_status: row.try_get(offset + 7).map_err(err)?,
        draft_remaining_ms: row.try_get(offset + 8).map_err(err)?,
    })
}

/// PG17 모드(`rust-pg17-runtime` 또는 `studio-live`·`creator` PG17 활성화) 여부를 반환한다.
pub(crate) fn is_pg17_stroke_access_active(config: &ServerConfig) -> bool {
    config.runtime_mode == CoreRuntimeMode::RustPg17Runtime
        || config.is_pg17_domain_enabled(STUDIO_LIVE_DOMAIN)
        || config.is_pg17_domain_enabled("creator")
}

pub(crate) fn has_access_locked(
    guard: &super::creator_studio_store::CreatorStudioInner,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> bool {
    let Some(work) = guard.works.get(work_id) else {
        return false;
    };
    can_edit_work(guard, work, user_id)
        || (!write
            && guard.team_members.get(work_id).is_some_and(|members| {
                members
                    .iter()
                    .any(|member| member.user_id == user_id && member.status == "accepted")
            }))
}

pub(crate) fn require_access(
    state: &CreatorStudioState,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    let guard = state.inner.read().map_err(|_| denied_error())?;
    if has_access_locked(&guard, user_id, work_id, write) {
        Ok(())
    } else {
        Err(denied_error())
    }
}

/// PG17에서 단일 사용자의 원본 스트로크 접근 권한을 잠금 없는 `SELECT`로 조회한다.
/// 저장소 오류·연결 실패는 `503`으로 fail-closed 한다.
pub(crate) fn has_access_pg17(
    pool: &PgRwPool,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<bool, ApiError> {
    if !is_valid_id(user_id) || !is_valid_id(work_id) {
        return Ok(false);
    }
    let started_ms = cache_now_ms();
    let req_epoch = if let Ok(mut cache) = POSITIVE_ACCESS_CACHE.lock() {
        if cache.is_granted(work_id, user_id, write, started_ms) {
            return Ok(true);
        }
        Some(cache.epoch)
    } else {
        None
    };
    let actor = user_id.to_owned();
    let work = work_id.to_owned();
    let grant_expiry_ms = pool
        .with_query_client(move |client| {
            Box::pin(async move {
                let Some(row) = client
                    .query_opt(SELECT_STROKE_ACCESS_SQL, &[&work, &actor])
                    .await
                    .map_err(|_| PgRwError::Unavailable(UNAVAILABLE_ERR_MSG.into()))?
                else {
                    return Ok(None);
                };
                let decoded = decode_pg_access_row(&row, 0)?;
                if !has_pg_stroke_access(&actor, &decoded, write) {
                    return Ok(None);
                }
                let draft_exp = decoded
                    .draft_remaining_ms
                    .map(|rem| started_ms.saturating_add(rem.max(0)));
                Ok(Some(compute_positive_grant_expiry_ms(
                    started_ms,
                    decoded.draft_status.as_deref(),
                    draft_exp,
                )))
            })
        })
        .map_err(|_| unavailable_error())?;
    let Some(maybe_exp) = grant_expiry_ms else {
        return Ok(false);
    };
    if let (Some(exp), Some(epoch)) = (maybe_exp, req_epoch) {
        if let Ok(mut cache) = POSITIVE_ACCESS_CACHE.lock() {
            if cache.epoch == epoch {
                cache.insert_positive(work_id, user_id, write, exp, cache_now_ms());
            }
        }
    }
    Ok(true)
}

pub(crate) fn require_access_pg17(
    pool: &PgRwPool,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    if has_access_pg17(pool, user_id, work_id, write)? {
        Ok(())
    } else {
        Err(denied_error())
    }
}

/// WS 팬아웃용 배치 권한 검사: 단일 잠금 없는 `SELECT`로 허용된 `user_id` 집합만 반환한다.
/// 연동 지점: `realtime/tscr_stroke_stream.rs::fanout_raw_ws_tscr_with_mode`.
pub(crate) fn filter_authorized_actors_pg17(
    pool: &PgRwPool,
    work_id: &str,
    actor_ids: &[String],
    write: bool,
) -> Result<BTreeSet<String>, ApiError> {
    if !is_valid_id(work_id) {
        return Ok(BTreeSet::new());
    }
    let unique: BTreeSet<String> = actor_ids
        .iter()
        .filter(|id| is_valid_id(id))
        .cloned()
        .collect();
    if unique.is_empty() {
        return Ok(BTreeSet::new());
    }
    let started_ms = cache_now_ms();
    let mut allowed = BTreeSet::new();
    let mut misses = Vec::new();
    let req_epoch = if let Ok(mut cache) = POSITIVE_ACCESS_CACHE.lock() {
        for actor_id in unique {
            if cache.is_granted(work_id, &actor_id, write, started_ms) {
                allowed.insert(actor_id);
            } else {
                misses.push(actor_id);
            }
        }
        Some(cache.epoch)
    } else {
        misses = unique.into_iter().collect();
        None
    };
    if misses.is_empty() {
        return Ok(allowed);
    }
    let work = work_id.to_owned();
    let fetched = pool
        .with_query_client(move |client| {
            Box::pin(async move {
                let rows = client
                    .query(SELECT_STROKE_ACCESS_BATCH_SQL, &[&work, &misses])
                    .await
                    .map_err(|_| PgRwError::Unavailable(UNAVAILABLE_ERR_MSG.into()))?;
                let mut granted = Vec::new();
                for row in &rows {
                    let actor: String = row
                        .try_get(0)
                        .map_err(|_| PgRwError::Unavailable(UNAVAILABLE_ERR_MSG.into()))?;
                    let decoded = decode_pg_access_row(row, 1)?;
                    if has_pg_stroke_access(&actor, &decoded, write) {
                        let draft_exp = decoded
                            .draft_remaining_ms
                            .map(|rem| started_ms.saturating_add(rem.max(0)));
                        let exp = compute_positive_grant_expiry_ms(
                            started_ms,
                            decoded.draft_status.as_deref(),
                            draft_exp,
                        );
                        granted.push((actor, exp));
                    }
                }
                Ok(granted)
            })
        })
        .map_err(|_| unavailable_error())?;
    let insert_now = cache_now_ms();
    let mut cache_guard = req_epoch.and_then(|epoch| {
        POSITIVE_ACCESS_CACHE
            .lock()
            .ok()
            .filter(|c| c.epoch == epoch)
    });
    for (actor, maybe_exp) in fetched {
        if let (Some(exp), Some(cache)) = (maybe_exp, cache_guard.as_deref_mut()) {
            cache.insert_positive(work_id, &actor, write, exp, insert_now);
        }
        allowed.insert(actor);
    }
    Ok(allowed)
}

/// `pg17_active == true`일 때는 인메모리 상태를 절대 조회하지 않고 PG17 풀 부재·오류 시 `503`을 반환한다.
pub(crate) fn require_access_with_mode(
    pg17_active: bool,
    pg_rw: Option<&PgRwPool>,
    creator_state: &CreatorStudioState,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    if pg17_active {
        let pool = pg_rw.ok_or_else(unavailable_error)?;
        return require_access_pg17(pool, user_id, work_id, write);
    }
    require_access(creator_state, user_id, work_id, write)
}

/// 연동 지점: `routes/mod.rs`, `routes/creator_studio_ext/collab_ops.rs::issue_ice_policy`.
#[allow(dead_code)]
pub(crate) fn require_access_for_state(
    state: &CoreState,
    user_id: &str,
    work_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    require_access_with_mode(
        is_pg17_stroke_access_active(&state.config),
        state.pg_rw.as_deref(),
        &state.creator_studio,
        user_id,
        work_id,
        write,
    )
}

#[cfg(test)]
pub(crate) fn seed_work(state: &CreatorStudioState, work_id: &str, reader: &str) {
    use super::creator_studio_store::{TeamMemberRecord, WorkRecord};
    let owner = "demo-artist-01";
    let mut guard = state.inner.write().unwrap();
    guard.works.insert(
        work_id.into(),
        WorkRecord {
            id: work_id.into(),
            author_id: owner.into(),
            series_id: None,
            title: "검증용 원고".into(),
            synopsis: String::new(),
            format: "webtoon".into(),
            status: "published".into(),
            visibility: "public".into(),
            tags: vec![],
            content: crate::http_types::json_empty_object(),
            likes: Default::default(),
            bookmarks: Default::default(),
            current_revision: 0,
            scheduled_publish_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        },
    );
    guard.team_members.insert(
        work_id.into(),
        vec![TeamMemberRecord {
            work_id: work_id.into(),
            user_id: reader.into(),
            role: "viewer".into(),
            status: "accepted".into(),
            invited_by: owner.into(),
            invited_at: String::new(),
            responded_at: None,
        }],
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use std::net::TcpListener;

    fn sample_row(
        work_status: &str,
        work_hidden: bool,
        collab_role: Option<&str>,
        collab_status: Option<&str>,
    ) -> PgStrokeAccessRow {
        PgStrokeAccessRow {
            owner_user_id: "owner-1".into(),
            work_status: work_status.into(),
            work_hidden,
            draft_status: None,
            draft_owner: None,
            draft_unexpired: None,
            collab_role: collab_role.map(str::to_owned),
            collab_status: collab_status.map(str::to_owned),
            draft_remaining_ms: None,
        }
    }

    fn has_private_no_store(err: &ApiError) -> bool {
        err.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == CACHE_CONTROL_PRIVATE
        })
    }

    #[test]
    fn raw_strokes_use_private_team_roles_even_when_work_is_public() {
        let state = CreatorStudioState::new();
        seed_work(&state, "work", "reader");
        assert!(require_access(&state, "demo-artist-01", "work", true).is_ok());
        assert!(require_access(&state, "reader", "work", false).is_ok());
        assert!(require_access(&state, "reader", "work", true).is_err());
        assert!(require_access(&state, "nonmember", "work", false).is_err());
        assert!(require_access(&state, "demo-artist-01", "unknown", true).is_err());
    }

    #[test]
    fn pg17_sql_constants_are_read_only_lock_free_ddl_free_and_filter_deleted_works() {
        let has_kw = |sql: &str, kw: &str| {
            let (b, n) = (sql.as_bytes(), kw.as_bytes());
            let ident = |c: u8| c.is_ascii_alphanumeric() || c == b'_';
            let mut i = 0;
            while let Some(pos) = sql[i..].find(kw) {
                let (s, e) = (i + pos, i + pos + n.len());
                if (s == 0 || !ident(b[s - 1])) && (e == b.len() || !ident(b[e])) {
                    return true;
                }
                i = e;
            }
            false
        };
        for sql in [SELECT_STROKE_ACCESS_SQL, SELECT_STROKE_ACCESS_BATCH_SQL] {
            assert!(!sql.contains(';'));
            assert!(sql.starts_with("SELECT "));
            assert!(sql.contains(r#"w."deletedAt" IS NULL"#));
            assert!(sql.contains(r#"public."creator_work""#));
            assert!(sql.contains(r#"public."creator_draft_collaboration_room""#));
            assert!(sql.contains(r#"public."creator_work_collaborator""#));
            assert!(sql.contains(r#"public."user""#));
            assert!(sql.contains("clock_timestamp()"));
            assert!(sql.contains("$1::text") && sql.contains("$2::text"));
            let upper = sql.to_ascii_uppercase();
            for bad in [
                "CREATE", "ALTER", "DROP", "TRUNCATE", "INSERT", "UPDATE", "DELETE", "GRANT",
                "REVOKE", "FOR SHARE", "FOR UPDATE", "PG_ADVISORY_XACT_LOCK",
            ] {
                assert!(!has_kw(&upper, bad), "forbidden {bad} in {sql}");
            }
        }
        assert!(SELECT_STROKE_ACCESS_BATCH_SQL.contains("unnest($2::text[])"));
    }

    #[test]
    fn pg17_stroke_access_enforces_active_roles_draft_leases_and_private_strokes() {
        let pub_owner = sample_row("published", false, None, None);
        assert!(has_pg_stroke_access("owner-1", &pub_owner, true));
        assert!(has_pg_stroke_access("owner-1", &pub_owner, false));
        assert!(!has_pg_stroke_access("stranger", &pub_owner, false));

        for (role, can_write) in [
            ("admin", true),
            ("editor", true),
            ("commenter", false),
            ("viewer", false),
        ] {
            let active = sample_row("published", false, Some(role), Some("active"));
            assert!(has_pg_stroke_access("u2", &active, false));
            assert_eq!(has_pg_stroke_access("u2", &active, true), can_write);
            for inactive in ["pending", "declined", "accepted"] {
                let row = sample_row("published", false, Some(role), Some(inactive));
                assert!(!has_pg_stroke_access("u2", &row, false));
            }
        }

        let mut active_draft = sample_row("draft", true, Some("editor"), Some("active"));
        active_draft.draft_status = Some("active".into());
        active_draft.draft_owner = Some("owner-1".into());
        active_draft.draft_unexpired = Some(true);
        assert!(has_pg_stroke_access("owner-1", &active_draft, true));
        assert!(has_pg_stroke_access("u2", &active_draft, true));

        let mut expired_draft = sample_row("draft", true, Some("editor"), Some("active"));
        expired_draft.draft_status = Some("active".into());
        expired_draft.draft_owner = Some("owner-1".into());
        expired_draft.draft_unexpired = Some(false);
        assert!(!has_pg_stroke_access("owner-1", &expired_draft, false));

        let mut mismatch_draft = sample_row("draft", true, None, None);
        mismatch_draft.draft_status = Some("active".into());
        mismatch_draft.draft_owner = Some("other".into());
        mismatch_draft.draft_unexpired = Some(true);
        assert!(!has_pg_stroke_access("owner-1", &mismatch_draft, false));

        let mut promoted = sample_row("published", false, Some("viewer"), Some("active"));
        promoted.draft_status = Some("promoted".into());
        promoted.draft_owner = Some("owner-1".into());
        assert!(has_pg_stroke_access("u2", &promoted, false));
        assert!(!has_pg_stroke_access("u2", &promoted, true));
        assert!(!is_valid_id(" work-1"));
        assert!(!is_valid_id("work\0id"));
    }

    #[test]
    fn require_access_with_mode_fails_closed_503_without_in_memory_fallback() {
        let state = CreatorStudioState::new();
        seed_work(&state, "work", "reader");

        let missing = require_access_with_mode(true, None, &state, "demo-artist-01", "work", true)
            .expect_err("must fail closed when PG17 pool is absent");
        assert_eq!(missing.status, 503);
        assert!(has_private_no_store(&missing));

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().expect("local addr").port();
        drop(listener);
        let dsn = format!("{}://u:secretPass@127.0.0.1:{port}/toonstudio?sslmode=disable", "postgres");
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn,
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .expect("build pool");
        let db_err =
            require_access_with_mode(true, Some(&pool), &state, "demo-artist-01", "work", true)
                .expect_err("must fail closed when PG17 is unreachable");
        assert_eq!(db_err.status, 503);
        assert!(has_private_no_store(&db_err));
        assert!(!db_err.body.to_string().contains("secretPass"));

        let mut cfg = ServerConfig::from_env_map(|_| None).expect("default config");
        assert!(!is_pg17_stroke_access_active(&cfg));
        cfg.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
        assert!(is_pg17_stroke_access_active(&cfg));
    }

    #[test]
    fn positive_access_cache_enforces_ttl_draft_clamping_no_negative_caching_and_eviction() {
        let mut cache = PositiveAccessCache::new(ACCESS_CACHE_MAX_ENTRIES);
        let t0 = 10_000_i64;

        // Standard grant expires strictly at t0 + 2_000 ms.
        let std_exp = compute_positive_grant_expiry_ms(t0, None, None).expect("standard ttl");
        assert_eq!(std_exp, t0 + ACCESS_CACHE_TTL_MS);
        cache.insert_positive("work-1", "u1", false, std_exp, t0);
        assert!(cache.is_granted("work-1", "u1", false, t0));
        assert!(cache.is_granted("work-1", "u1", false, t0 + ACCESS_CACHE_TTL_MS - 1));
        assert!(!cache.is_granted("work-1", "u1", true, t0)); // write bit isolated
        assert!(!cache.is_granted("work-1", "u1", false, t0 + ACCESS_CACHE_TTL_MS));

        // Active draft room clamps expiry to min(now + 2_000, draft_room_expires_at_ms).
        let short_room = compute_positive_grant_expiry_ms(t0, Some("active"), Some(t0 + 450))
            .expect("clamped ttl");
        assert_eq!(short_room, t0 + 450);
        let long_room = compute_positive_grant_expiry_ms(t0, Some("active"), Some(t0 + 60_000))
            .expect("capped ttl");
        assert_eq!(long_room, t0 + ACCESS_CACHE_TTL_MS);
        assert_eq!(
            compute_positive_grant_expiry_ms(t0, Some("active"), Some(t0)),
            None
        );
        assert_eq!(compute_positive_grant_expiry_ms(t0, Some("active"), None), None);
        assert_eq!(
            compute_positive_grant_expiry_ms(t0, Some("revoked"), Some(t0 + 60_000)),
            None
        );
        assert_eq!(
            compute_positive_grant_expiry_ms(t0, Some("promoted"), Some(t0 + 10)),
            Some(t0 + ACCESS_CACHE_TTL_MS)
        );

        // Expired/zero-TTL inserts and denials are never cached.
        cache.insert_positive("work-denied", "u2", false, t0, t0);
        assert!(!cache.is_granted("work-denied", "u2", false, t0));
        cache.insert_positive("work-1", "u3", false, short_room, t0);
        assert!(cache.is_granted("work-1", "u3", false, t0 + 449));
        assert!(!cache.is_granted("work-1", "u3", false, t0 + 450));

        // Invalidation drops all entries for that work and bumps epoch.
        let prev_epoch = cache.epoch;
        cache.insert_positive("work-a", "u1", false, t0 + 2_000, t0);
        cache.insert_positive("work-b", "u1", false, t0 + 2_000, t0);
        cache.invalidate_work("work-a");
        assert_ne!(cache.epoch, prev_epoch);
        assert!(!cache.is_granted("work-a", "u1", false, t0));
        assert!(cache.is_granted("work-b", "u1", false, t0));

        // Bounded eviction at 4,096 entries.
        let mut bounded = PositiveAccessCache::new(ACCESS_CACHE_MAX_ENTRIES);
        for i in 0..(ACCESS_CACHE_MAX_ENTRIES + 5) {
            bounded.insert_positive(&format!("w-{i}"), "u", false, t0 + 2_000, t0);
        }
        assert_eq!(bounded.entries.len(), ACCESS_CACHE_MAX_ENTRIES);
        assert!(!bounded.is_granted("w-0", "u", false, t0));
        assert!(!bounded.is_granted("w-4", "u", false, t0));
        assert!(bounded.is_granted("w-5", "u", false, t0));
        assert!(bounded.is_granted(&format!("w-{}", ACCESS_CACHE_MAX_ENTRIES + 4), "u", false, t0));

        // Global invalidation clears cached entries via public helper.
        if let Ok(mut global) = POSITIVE_ACCESS_CACHE.lock() {
            global.insert_positive("global-work", "u1", false, cache_now_ms() + 2_000, cache_now_ms());
        }
        invalidate_work_access("global-work");
        if let Ok(mut global) = POSITIVE_ACCESS_CACHE.lock() {
            assert!(!global.is_granted("global-work", "u1", false, cache_now_ms()));
        }
    }
}

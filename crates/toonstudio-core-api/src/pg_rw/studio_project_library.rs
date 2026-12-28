//! `public."studio_project_library_entry"` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `StudioProjectLibraryService` 패리티).

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::storage_types::StudioProjectLibraryEntry;

pub const STUDIO_PROJECT_LIBRARY_MAX_ENTRIES: usize = 5_000;
pub const MAX_SYNC_PAYLOAD_BYTES: usize = 8 * 1024 * 1024;
pub const LIBRARY_PROJECT_KINDS: [&str; 8] = [
    "webtoon",
    "illustration",
    "image",
    "design",
    "slides",
    "storyboard",
    "three-d",
    "animation",
];
pub const LIBRARY_PROJECT_STATUSES: [&str; 3] = ["active", "archived", "trashed"];
pub const LIBRARY_STATUS_BEFORE_TRASH: [&str; 2] = ["active", "archived"];

const SELECT_LIBRARY_SQL: &str =
    r#"SELECT "entry" FROM public."studio_project_library_entry" WHERE "userId" = $1"#;
const SELECT_LIBRARY_FOR_UPDATE_SQL: &str =
    r#"SELECT "projectId", "entry" FROM public."studio_project_library_entry" WHERE "userId" = $1 FOR UPDATE"#;
const DELETE_LIBRARY_ENTRIES_SQL: &str =
    r#"DELETE FROM public."studio_project_library_entry" WHERE "userId" = $1 AND "projectId" = ANY($2::text[])"#;
const UPSERT_LIBRARY_ENTRY_SQL: &str = r#"INSERT INTO public."studio_project_library_entry" ("userId", "projectId", "entry", "entryUpdatedAt", "syncedAt") VALUES ($1, $2, $3::jsonb, $4::text::timestamptz, NOW()) ON CONFLICT ("userId", "projectId") DO UPDATE SET "entry" = EXCLUDED."entry", "entryUpdatedAt" = EXCLUDED."entryUpdatedAt", "syncedAt" = NOW() WHERE EXCLUDED."entryUpdatedAt" >= public."studio_project_library_entry"."entryUpdatedAt""#;

#[derive(Debug, Clone)]
pub struct MergeLibraryPlan {
    pub projects: Vec<StudioProjectLibraryEntry>,
    pub upserts: Vec<StudioProjectLibraryEntry>,
    pub deleted_ids: Vec<String>,
}

fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn check_opt_max(opt: Option<&str>, max: usize) -> bool {
    opt.is_none_or(|s| utf16_len(s) <= max)
}

fn is_ascii_digits(bytes: &[u8]) -> bool {
    !bytes.is_empty() && bytes.iter().all(u8::is_ascii_digit)
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        2 => 28,
        _ => 0,
    }
}

/// 엄격한 ISO-8601 타임스탬프(명시적 `Z` 또는 `±HH:MM` 오프셋 필수, 윤년·월말 일수 검증)를 epoch ms로 변환한다.
pub fn parse_iso8601_offset_ms(raw: &str) -> Option<i64> {
    let b = raw.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' || b[16] != b':' {
        return None;
    }
    if [&b[0..4], &b[5..7], &b[8..10], &b[11..13], &b[14..16], &b[17..19]]
        .iter()
        .any(|s| !is_ascii_digits(s))
    {
        return None;
    }
    let year: i64 = raw.get(0..4)?.parse().ok()?;
    let month: u32 = raw.get(5..7)?.parse().ok()?;
    let day: u32 = raw.get(8..10)?.parse().ok()?;
    let hour: u32 = raw.get(11..13)?.parse().ok()?;
    let min: u32 = raw.get(14..16)?.parse().ok()?;
    let sec: u32 = raw.get(17..19)?.parse().ok()?;
    let max_day = days_in_month(year, month);
    if year < 1 || max_day == 0 || !(1..=max_day).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    let mut idx = 19;
    if b.get(idx) == Some(&b'.') {
        idx += 1;
        let start = idx;
        while idx < b.len() && b[idx].is_ascii_digit() {
            idx += 1;
        }
        if idx == start {
            return None;
        }
    }
    let tz = raw.get(idx..)?;
    if tz != "Z" {
        let tb = tz.as_bytes();
        if tb.len() != 6
            || (tb[0] != b'+' && tb[0] != b'-')
            || tb[3] != b':'
            || !is_ascii_digits(&tb[1..3])
            || !is_ascii_digits(&tb[4..6])
        {
            return None;
        }
        let oh: u32 = tz.get(1..3)?.parse().ok()?;
        let om: u32 = tz.get(4..6)?.parse().ok()?;
        if oh > 23 || om > 59 {
            return None;
        }
    }
    parse_iso8601_ms(raw)
}

fn require_user_id(user_id: &str) -> Result<String, PgRwError> {
    let trimmed = user_id.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Unauthorized("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

pub fn validate_library_entry(entry: &StudioProjectLibraryEntry) -> Result<(), PgRwError> {
    if !(1..=200).contains(&utf16_len(&entry.id)) || !(1..=120).contains(&utf16_len(&entry.title)) {
        return Err(PgRwError::BadRequest(
            "작품 라이브러리 항목 식별자 또는 제목이 올바르지 않아요.".into(),
        ));
    }
    let prev_ok = entry
        .status_before_trash
        .as_deref()
        .is_none_or(|p| LIBRARY_STATUS_BEFORE_TRASH.contains(&p));
    if !LIBRARY_PROJECT_KINDS.contains(&entry.kind.as_str())
        || !LIBRARY_PROJECT_STATUSES.contains(&entry.status.as_str())
        || !prev_ok
        || !check_opt_max(entry.template_id.as_deref(), 200)
        || utf16_len(&entry.description) > 1_000
        || !(2..=35).contains(&utf16_len(&entry.primary_locale))
        || !check_opt_max(entry.last_opened_document_id.as_deref(), 200)
        || !check_opt_max(entry.thumbnail_url.as_deref(), 2_048)
    {
        return Err(PgRwError::BadRequest(
            "작품 라이브러리 항목 형식이 올바르지 않아요.".into(),
        ));
    }
    if parse_iso8601_offset_ms(&entry.created_at).is_none()
        || parse_iso8601_offset_ms(&entry.updated_at).is_none()
        || parse_iso8601_offset_ms(&entry.last_opened_at).is_none()
    {
        return Err(PgRwError::BadRequest(
            "작품 라이브러리 날짜 형식이 ISO-8601이 아니에요.".into(),
        ));
    }
    Ok(())
}

pub fn validate_sync_request(
    projects: &[StudioProjectLibraryEntry],
    deleted_ids: &[String],
) -> Result<(), PgRwError> {
    if projects.len() > STUDIO_PROJECT_LIBRARY_MAX_ENTRIES
        || deleted_ids.len() > STUDIO_PROJECT_LIBRARY_MAX_ENTRIES
    {
        return Err(PgRwError::BadRequest(
            "작품 라이브러리 항목은 최대 5,000개까지 동기화할 수 있어요.".into(),
        ));
    }
    for entry in projects {
        validate_library_entry(entry)?;
    }
    for del in deleted_ids {
        if !(1..=200).contains(&utf16_len(del)) {
            return Err(PgRwError::BadRequest(
                "삭제할 작품 식별자가 올바르지 않아요.".into(),
            ));
        }
    }
    Ok(())
}

fn entry_updated_ms(entry: &StudioProjectLibraryEntry) -> i64 {
    parse_iso8601_offset_ms(&entry.updated_at)
        .or_else(|| parse_iso8601_ms(&entry.updated_at))
        .unwrap_or(i64::MIN)
}

fn entry_last_opened_ms(entry: &StudioProjectLibraryEntry) -> i64 {
    parse_iso8601_offset_ms(&entry.last_opened_at)
        .or_else(|| parse_iso8601_ms(&entry.last_opened_at))
        .unwrap_or(i64::MIN)
}

pub fn sort_library_entries(entries: &mut [StudioProjectLibraryEntry]) {
    entries.sort_by(|a, b| {
        entry_last_opened_ms(b)
            .cmp(&entry_last_opened_ms(a))
            .then_with(|| a.id.cmp(&b.id))
    });
}

/// 항목 단위 LWW 병합: `deletedIds`는 항상 우선(부활 금지), `updatedAt` 동률(`>=`)은 들어온 항목 우선, 결과는 `lastOpenedAt DESC, id ASC`.
pub fn merge_library_entries(
    server: Vec<StudioProjectLibraryEntry>,
    incoming: Vec<StudioProjectLibraryEntry>,
    deleted_ids: Vec<String>,
) -> MergeLibraryPlan {
    let deleted: BTreeSet<String> = deleted_ids.into_iter().collect();
    let mut by_id: BTreeMap<String, (StudioProjectLibraryEntry, i64, bool)> = BTreeMap::new();

    for entry in server {
        if !deleted.contains(&entry.id) {
            let ms = entry_updated_ms(&entry);
            by_id.insert(entry.id.clone(), (entry, ms, false));
        }
    }
    for entry in incoming {
        if deleted.contains(&entry.id) {
            continue;
        }
        let ms = entry_updated_ms(&entry);
        let replace = by_id
            .get(&entry.id)
            .is_none_or(|(_, cur_ms, _)| ms >= *cur_ms);
        if replace {
            by_id.insert(entry.id.clone(), (entry, ms, true));
        }
    }

    let mut projects = Vec::with_capacity(by_id.len());
    let mut upserts = Vec::new();
    for (entry, _, from_incoming) in by_id.into_values() {
        if from_incoming {
            upserts.push(entry.clone());
        }
        projects.push(entry);
    }
    sort_library_entries(&mut projects);
    MergeLibraryPlan {
        projects,
        upserts,
        deleted_ids: deleted.into_iter().collect(),
    }
}

pub(crate) fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => PgRwError::Unauthorized("로그인이 필요해요.".into()),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => {
            PgRwError::BadRequest("작품 라이브러리 항목 형식이 올바르지 않아요.".into())
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn decode_entry_value(raw: Value) -> Result<StudioProjectLibraryEntry, PgRwError> {
    serde_json::from_value(raw)
        .map_err(|_| PgRwError::Unavailable("row decode error: invalid library entry".into()))
}

pub fn get_library(
    pool: &PgRwPool,
    user_id: &str,
) -> Result<Vec<StudioProjectLibraryEntry>, PgRwError> {
    let uid = require_user_id(user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_LIBRARY_SQL, &[&uid])
                .await
                .map_err(map_pg_error)?;
            let mut entries = Vec::with_capacity(rows.len());
            for row in rows {
                let raw: Value = row.try_get(0).map_err(|_| {
                    PgRwError::Unavailable("row decode error: missing entry column".into())
                })?;
                entries.push(decode_entry_value(raw)?);
            }
            sort_library_entries(&mut entries);
            Ok(entries)
        })
    })
}

pub fn sync_library(
    pool: &PgRwPool,
    user_id: &str,
    incoming: Vec<StudioProjectLibraryEntry>,
    deleted_ids: Vec<String>,
) -> Result<Vec<StudioProjectLibraryEntry>, PgRwError> {
    let uid = require_user_id(user_id)?;
    validate_sync_request(&incoming, &deleted_ids)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let rows = tx
                .query(SELECT_LIBRARY_FOR_UPDATE_SQL, &[&uid])
                .await
                .map_err(map_pg_error)?;
            let mut server_entries = Vec::with_capacity(rows.len());
            for row in rows {
                let _project_id: String = row.try_get(0).map_err(|_| {
                    PgRwError::Unavailable("row decode error: missing projectId column".into())
                })?;
                let raw: Value = row.try_get(1).map_err(|_| {
                    PgRwError::Unavailable("row decode error: missing entry column".into())
                })?;
                server_entries.push(decode_entry_value(raw)?);
            }

            let plan = merge_library_entries(server_entries, incoming, deleted_ids);
            if !plan.deleted_ids.is_empty() {
                tx.execute(DELETE_LIBRARY_ENTRIES_SQL, &[&uid, &plan.deleted_ids])
                    .await
                    .map_err(map_pg_error)?;
            }
            for entry in &plan.upserts {
                let entry_json = serde_json::to_value(entry).map_err(|_| {
                    PgRwError::BadRequest("작품 라이브러리 항목 형식이 올바르지 않아요.".into())
                })?;
                tx.execute(
                    UPSERT_LIBRARY_ENTRY_SQL,
                    &[&uid, &entry.id, &entry_json, &entry.updated_at],
                )
                .await
                .map_err(map_pg_error)?;
            }
            Ok(plan.projects)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_entry(id: &str) -> StudioProjectLibraryEntry {
        StudioProjectLibraryEntry {
            id: id.into(),
            title: "별빛 항해자".into(),
            kind: "webtoon".into(),
            status: "active".into(),
            status_before_trash: None,
            template_id: None,
            description: String::new(),
            primary_locale: "ko-KR".into(),
            created_at: "2026-10-01T00:00:00.000Z".into(),
            updated_at: "2026-10-02T00:00:00.000Z".into(),
            last_opened_at: "2026-10-02T00:00:00.000Z".into(),
            last_opened_document_id: None,
            thumbnail_url: None,
            definition: None,
        }
    }

    #[test]
    fn enforces_strict_iso8601_with_explicit_offset_and_calendar_bounds() {
        assert_eq!(
            parse_iso8601_offset_ms("2026-10-02T09:00:00+09:00"),
            parse_iso8601_offset_ms("2026-10-02T00:00:00Z")
        );
        for ok in [
            "2026-10-02T00:00:00Z",
            "2026-10-02T00:00:00.5Z",
            "2026-10-02T00:00:00.123456Z",
            "2024-02-29T12:00:00-05:30",
            "2000-02-29T00:00:00Z",
        ] {
            assert!(parse_iso8601_offset_ms(ok).is_some(), "expected accept: {ok}");
        }
        for bad in [
            "2026-10-02T00:00:00",
            "2026-10-02T00:00:00z",
            "2026-10-02T00:00:00+0900",
            "2026-10-02T00:00:00+24:00",
            "2026-10-02T00:00:00+09:60",
            "2026-10-02T00:00:00.",
            "2026-10-02T00:00:00Z ",
            "2026-02-29T00:00:00Z",
            "1900-02-29T00:00:00Z",
            "2026-04-31T00:00:00Z",
            "2026-10-02T24:00:00Z",
            "2026-10-02T00:00:60Z",
            "0000-01-01T00:00:00Z",
            "어제",
        ] {
            assert!(parse_iso8601_offset_ms(bad).is_none(), "expected reject: {bad}");
        }
    }

    #[test]
    fn validates_entry_enums_utf16_lengths_and_deleted_id_bounds() {
        let valid = StudioProjectLibraryEntry {
            title: "가".repeat(120),
            status_before_trash: Some("archived".into()),
            template_id: Some("t".repeat(200)),
            description: "설".repeat(1_000),
            last_opened_document_id: Some("d".repeat(200)),
            thumbnail_url: Some("https://cdn.toonstudio.cloud/".to_string() + &"a".repeat(2_019)),
            ..sample_entry("proj-1")
        };
        assert!(validate_library_entry(&valid).is_ok());
        for kind in LIBRARY_PROJECT_KINDS {
            let e = StudioProjectLibraryEntry { kind: kind.into(), ..sample_entry("k") };
            assert!(validate_library_entry(&e).is_ok());
        }
        let invalid = [
            StudioProjectLibraryEntry { kind: "hologram".into(), ..sample_entry("p") },
            StudioProjectLibraryEntry { status_before_trash: Some("trashed".into()), ..sample_entry("p") },
            StudioProjectLibraryEntry { template_id: Some("t".repeat(201)), ..sample_entry("p") },
            StudioProjectLibraryEntry { primary_locale: "k".into(), ..sample_entry("p") },
            StudioProjectLibraryEntry { primary_locale: "a".repeat(36), ..sample_entry("p") },
            StudioProjectLibraryEntry { description: "설".repeat(1_001), ..sample_entry("p") },
            StudioProjectLibraryEntry { last_opened_document_id: Some("d".repeat(201)), ..sample_entry("p") },
            StudioProjectLibraryEntry { thumbnail_url: Some("a".repeat(2_049)), ..sample_entry("p") },
            StudioProjectLibraryEntry { updated_at: "2026-10-02T00:00:00".into(), ..sample_entry("p") },
            StudioProjectLibraryEntry { title: "가".repeat(121), ..sample_entry("p") },
        ];
        for e in invalid {
            assert!(matches!(validate_library_entry(&e), Err(PgRwError::BadRequest(_))));
        }
        assert!(matches!(validate_sync_request(&[], &["".into()]), Err(PgRwError::BadRequest(_))));
        let too_many_ids = vec!["x".to_string(); STUDIO_PROJECT_LIBRARY_MAX_ENTRIES + 1];
        assert!(matches!(validate_sync_request(&[], &too_many_ids), Err(PgRwError::BadRequest(_))));
        let too_many_entries = vec![sample_entry("p"); STUDIO_PROJECT_LIBRARY_MAX_ENTRIES + 1];
        assert!(matches!(validate_sync_request(&too_many_entries, &[]), Err(PgRwError::BadRequest(_))));
    }

    #[test]
    fn merges_lww_prevents_resurrection_dedups_deletes_and_sorts_deterministically() {
        let server = vec![
            sample_entry("server-only"),
            StudioProjectLibraryEntry {
                title: "서버 최신".into(),
                updated_at: "2026-10-05T00:00:00.000Z".into(),
                ..sample_entry("srv-wins")
            },
            StudioProjectLibraryEntry {
                title: "서버 동률".into(),
                updated_at: "2026-10-03T00:00:00.000Z".into(),
                ..sample_entry("tie")
            },
            sample_entry("removed"),
        ];
        let incoming = vec![
            StudioProjectLibraryEntry {
                title: "클라 과거".into(),
                updated_at: "2026-10-04T00:00:00.000Z".into(),
                ..sample_entry("srv-wins")
            },
            StudioProjectLibraryEntry {
                title: "클라 동률 승리".into(),
                updated_at: "2026-10-03T09:00:00+09:00".into(),
                ..sample_entry("tie")
            },
            StudioProjectLibraryEntry {
                updated_at: "2026-10-10T00:00:00.000Z".into(),
                ..sample_entry("removed")
            },
            StudioProjectLibraryEntry {
                title: "첫 중복".into(),
                updated_at: "2026-10-06T00:00:00.000Z".into(),
                last_opened_at: "2026-10-08T00:00:00.000Z".into(),
                ..sample_entry("dup")
            },
            StudioProjectLibraryEntry {
                title: "둘째 중복".into(),
                updated_at: "2026-10-06T00:00:00.000Z".into(),
                last_opened_at: "2026-10-08T00:00:00.000Z".into(),
                ..sample_entry("dup")
            },
            StudioProjectLibraryEntry {
                last_opened_at: "2026-10-08T00:00:00.000Z".into(),
                ..sample_entry("alpha")
            },
        ];
        let plan = merge_library_entries(server, incoming, vec!["removed".into(), "removed".into(), "other".into()]);
        assert_eq!(plan.deleted_ids, vec!["other", "removed"]);
        let ids: Vec<&str> = plan.projects.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["alpha", "dup", "server-only", "srv-wins", "tie"]);
        assert_eq!(plan.projects.iter().find(|e| e.id == "srv-wins").unwrap().title, "서버 최신");
        assert_eq!(plan.projects.iter().find(|e| e.id == "tie").unwrap().title, "클라 동률 승리");
        assert_eq!(plan.projects.iter().find(|e| e.id == "dup").unwrap().title, "둘째 중복");
        let upsert_ids: Vec<&str> = plan.upserts.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(upsert_ids, vec!["alpha", "dup", "tie"]);
        assert_eq!(plan.upserts.iter().find(|e| e.id == "dup").unwrap().title, "둘째 중복");
    }

    #[test]
    fn maps_sqlstates_redacts_errors_and_avoids_runtime_ddl() {
        assert_eq!(
            map_pg_sqlstate("23503", "violates fk studio_project_library_entry_userId_user_id_fk".into()),
            PgRwError::Unauthorized("로그인이 필요해요.".into())
        );
        for code in ["22P02", "22007", "22008", "23514"] {
            assert!(matches!(map_pg_sqlstate(code, "bad".into()), PgRwError::BadRequest(_)));
        }
        let redacted = redact_pg_error_text(concat!("connect postgres", "://", "u:s3cr3t@127.0.0.1:5432/app failed"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3t")));
        assert_eq!(require_user_id("   "), Err(PgRwError::Unauthorized("로그인이 필요해요.".into())));
        for sql in [SELECT_LIBRARY_SQL, SELECT_LIBRARY_FOR_UPDATE_SQL, DELETE_LIBRARY_ENTRIES_SQL, UPSERT_LIBRARY_ENTRY_SQL] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE"));
        }
        assert!(SELECT_LIBRARY_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(DELETE_LIBRARY_ENTRIES_SQL.contains("ANY($2::text[])"));
        assert!(UPSERT_LIBRARY_ENTRY_SQL.contains(r#"ON CONFLICT ("userId", "projectId") DO UPDATE"#));
        assert!(UPSERT_LIBRARY_ENTRY_SQL.contains("$3::jsonb") && UPSERT_LIBRARY_ENTRY_SQL.contains("$4::text::timestamptz"));
    }
}

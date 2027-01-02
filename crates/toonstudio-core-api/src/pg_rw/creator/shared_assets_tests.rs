#![forbid(unsafe_code)]
//! 공유 소재 SQL 계약·비잠금 조회·타임스탬프 분리 정적 검증 테스트.

use super::*;
use crate::pg_rw::creator::{
    assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
    assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    assert_tz_utc_to_char,
};

const ALL_SQL: [(&str, usize); 17] = [
    (CHECK_ACTIVE_STAFF_CLIENT_SQL, 1),
    (SELECT_SHARED_ASSETS_FULL_SQL, 9),
    (SELECT_SHARED_ASSET_CATALOG_SQL, 9),
    (SELECT_ASSET_CONTENT_SQL, 1),
    (LIST_ASSET_MODERATION_QUEUE_SQL, 3),
    (mutations::SELECT_ACTOR_DISPLAY_SQL, 1),
    (mutations::INSERT_SHARED_ASSET_SQL, 21),
    (mutations::LOCK_ASSET_FOR_DELETE_SQL, 1),
    (mutations::CHECK_OPEN_ASSET_REPORT_SQL, 1),
    (mutations::HIDE_ASSET_ADMIN_SQL, 2),
    (mutations::HIDE_ASSET_WITHDRAW_SQL, 1),
    (mutations::HIDE_ASSET_ONLY_SQL, 1),
    (mutations::DELETE_ASSET_SQL, 1),
    (mutations::LOCK_ASSET_FOR_REPORT_SQL, 1),
    (mutations::INSERT_ASSET_REPORT_SQL, 5),
    (mutations::INCREMENT_ASSET_REPORT_COUNT_SQL, 1),
    (mutations::LOCK_ASSET_FOR_MOD_SQL, 1),
];

#[test]
fn enforces_zero_ddl_and_timestamp_separation_for_shared_assets() {
    for (sql, count) in ALL_SQL {
        assert_no_runtime_ddl(sql);
        assert_no_secret_or_object_path_projection(sql);
        assert_sequential_placeholders(sql, count);
    }
    for (sql, count) in [
        (mutations::UPDATE_ASSET_MODERATION_SQL, 4),
        (mutations::RESOLVE_OPEN_ASSET_REPORTS_SQL, 4),
        (mutations::BUMP_ASSET_DOWNLOADS_SQL, 1),
    ] {
        assert_no_runtime_ddl(sql);
        assert_no_secret_or_object_path_projection(sql);
        assert_sequential_placeholders(sql, count);
    }
    for sql in [
        CHECK_ACTIVE_STAFF_CLIENT_SQL,
        SELECT_SHARED_ASSETS_FULL_SQL,
        SELECT_SHARED_ASSET_CATALOG_SQL,
        SELECT_ASSET_CONTENT_SQL,
        LIST_ASSET_MODERATION_QUEUE_SQL,
        mutations::SELECT_ACTOR_DISPLAY_SQL,
    ] {
        assert_lock_free_read_sql(sql);
    }
    assert_naive_utc_sql(SELECT_SHARED_ASSETS_FULL_SQL);
    assert_naive_utc_sql(SELECT_SHARED_ASSET_CATALOG_SQL);
    assert_tz_utc_to_char(LIST_ASSET_MODERATION_QUEUE_SQL, r#"r."createdAt""#);
    assert!(LIST_ASSET_MODERATION_QUEUE_SQL.contains(r#"to_char(a."createdAt","#));
    assert!(SELECT_SHARED_ASSET_CATALOG_SQL.contains("octet_length("));
    assert!(!SELECT_SHARED_ASSET_CATALOG_SQL.contains(r#"a."dataUrl""#));
    assert!(CHECK_ACTIVE_STAFF_CLIENT_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
}

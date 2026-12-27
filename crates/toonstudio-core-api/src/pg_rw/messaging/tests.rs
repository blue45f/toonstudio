#![forbid(unsafe_code)]

use serde_json::json;

use super::requests::new_thread_limit_for_age_ms;
use super::sql;
use super::threads::list_threads_sql_for_tab;
use super::*;

fn strip_sql_literals_and_quoted_idents(sql_text: &str) -> String {
    let mut out = String::with_capacity(sql_text.len());
    let chars: Vec<char> = sql_text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '\'' => {
                out.push(' ');
                i += 1;
                while i < chars.len() {
                    if chars[i] == '\'' {
                        if chars.get(i + 1) == Some(&'\'') {
                            i += 2;
                            continue;
                        }
                        i += 1;
                        break;
                    }
                    i += 1;
                }
            }
            '"' => {
                out.push(' ');
                i += 1;
                while i < chars.len() {
                    if chars[i] == '"' {
                        if chars.get(i + 1) == Some(&'"') {
                            i += 2;
                            continue;
                        }
                        i += 1;
                        break;
                    }
                    i += 1;
                }
            }
            ch => {
                out.push(ch);
                i += 1;
            }
        }
    }
    out
}

fn collect_placeholders(sql_text: &str) -> Vec<usize> {
    let cleaned = strip_sql_literals_and_quoted_idents(sql_text);
    let bytes = cleaned.as_bytes();
    let mut nums = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                let n: usize = cleaned[start..end].parse().expect("valid placeholder integer");
                nums.push(n);
                i = end;
                continue;
            }
        }
        i += 1;
    }
    nums
}

fn assert_contiguous_placeholders(sql_text: &str, expected_max: usize) {
    let mut nums = collect_placeholders(sql_text);
    assert!(!nums.contains(&0), "placeholder $0 is invalid in:\n{sql_text}");
    nums.sort_unstable();
    nums.dedup();
    let expected: Vec<usize> = (1..=expected_max).collect();
    assert_eq!(nums, expected, "unexpected placeholders in:\n{sql_text}");
}

#[test]
fn enforces_zero_ddl_and_append_only_messages() {
    for &(stmt, expected_params) in sql::READ_SQL.iter().chain(sql::WRITE_TX_SQL.iter()) {
        assert_contiguous_placeholders(stmt, expected_params);
        let stripped = strip_sql_literals_and_quoted_idents(stmt).to_ascii_uppercase();
        for forbidden in [
            "CREATE ",
            "ALTER ",
            "DROP ",
            "TRUNCATE ",
            "GRANT ",
            "REVOKE ",
            "VACUUM ",
            "SETVAL(",
            "NEXTVAL(",
        ] {
            assert!(
                !stripped.contains(forbidden),
                "forbidden DDL/admin token {forbidden:?} found in:\n{stmt}"
            );
        }
        let upper_raw = stmt.to_ascii_uppercase();
        assert!(
            !upper_raw.contains(r#"UPDATE PUBLIC."USER""#),
            "must never update public.user:\n{stmt}"
        );
        assert!(
            !upper_raw.contains(r#"UPDATE PUBLIC."MEMBER_MESSAGE""#)
                && !upper_raw.contains(r#"DELETE FROM PUBLIC."MEMBER_MESSAGE""#),
            "member_message must remain append-only:\n{stmt}"
        );
        if stripped.contains("DELETE ") {
            assert!(
                upper_raw.contains(r#"DELETE FROM PUBLIC."MEMBER_MESSAGE_BLOCK""#),
                "DELETE is permitted only on member_message_block:\n{stmt}"
            );
        }
    }
}

#[test]
fn read_lane_sql_never_uses_row_locks_advisory_locks_or_writes() {
    for &(stmt, _) in &sql::READ_SQL {
        let stripped = strip_sql_literals_and_quoted_idents(stmt).to_ascii_uppercase();
        for forbidden in [
            "FOR UPDATE",
            "FOR SHARE",
            "PG_ADVISORY_XACT_LOCK",
            "INSERT ",
            "UPDATE ",
            "DELETE ",
        ] {
            assert!(
                !stripped.contains(forbidden),
                "read-lane SQL must not contain {forbidden:?}:\n{stmt}"
            );
        }
    }
}

#[test]
fn verifies_tab_routing_and_utc_timestamp_casts() {
    for tab in [
        ThreadListTab::Active,
        ThreadListTab::Requests,
        ThreadListTab::Archived,
        ThreadListTab::All,
    ] {
        assert_contiguous_placeholders(list_threads_sql_for_tab(tab), 3);
    }
    // `public."user"."createdAt"` is `timestamp without time zone`: always pin to UTC.
    assert!(sql::SELECT_USER_SNAPSHOT_SQL.contains(r#"member."createdAt" AT TIME ZONE 'UTC'"#));
    assert!(sql::SELECT_USER_SNAPSHOT_SQL.contains(r#"member."emailVerified" IS NOT NULL"#));
    assert!(sql::LIST_THREAD_MESSAGES_SQL.contains(UTC_ISO_MS_EXPR));
    assert!(sql::UPDATE_MARK_READ_SQL.contains("now()"));
    assert!(sql::SELECT_REPORT_EVIDENCE_BEFORE_SQL.contains("target.\"createdAt\" - interval '24 hours'"));
    assert!(sql::SELECT_REPORT_EVIDENCE_AFTER_SQL.contains("target.\"createdAt\" + interval '24 hours'"));
}

#[test]
fn maps_sqlstates_and_redacts_dsn_sqlstate_and_pii() {
    assert_eq!(
        map_pg_sqlstate("23505", PgErrorContext::ReportMessage),
        conflict_err(ALREADY_REPORTED_MSG)
    );
    assert_eq!(
        map_pg_sqlstate("23505", PgErrorContext::CreateRequest),
        conflict_err(THREAD_EXISTS_MSG)
    );
    assert_eq!(
        map_pg_sqlstate("23503", PgErrorContext::CreateRequest),
        PgRwError::NotFound(USER_NOT_FOUND_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", PgErrorContext::ReportMessage),
        PgRwError::NotFound(MESSAGE_NOT_FOUND_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", PgErrorContext::ParticipantScoped),
        PgRwError::Forbidden(MEMBERSHIP_FORBIDDEN_MSG.into())
    );
    for code in ["22P02", "22P05", "22021", "22007", "22008", "23514"] {
        assert_eq!(
            map_pg_sqlstate(code, PgErrorContext::General),
            PgRwError::BadRequest(INVALID_REQUEST_MSG.into())
        );
    }
    for code in ["42P01", "42703", "42501"] {
        assert_eq!(
            map_pg_sqlstate(code, PgErrorContext::General),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.into())
        );
    }
    let unknown = map_pg_sqlstate("XX001", PgErrorContext::General);
    assert_eq!(unknown, PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()));
    assert!(!unknown.to_string().contains("XX001"));

    let redacted = redact_messaging_error(
        concat!("db error: ERROR: Key (email)=(alice@example.test) SQLSTATE 23505 postgres", "://", "u:s3cr3t@10.0.0.1/db"),
        concat!("postgres", "://", "u:s3cr3t@10.0.0.1/db"),
    );
    assert_eq!(redacted, STORE_UNAVAILABLE_MSG);
    assert!(!redacted.contains("alice@example.test"));
    assert!(!redacted.contains("s3cr3t"));
    assert!(!redacted.contains("23505"));

    let converted = MessagingPgError::from(PgRwError::Unavailable(
        "postgres://u:pw@host/db SQLSTATE 42501 alice@example.test".into(),
    ));
    assert_eq!(converted.status_code(), 503);
    assert!(!converted.to_string().contains("pw"));
    assert!(!converted.to_string().contains("alice@example.test"));

    let rl = MessagingPgError::RateLimited {
        reason: "new_threads",
        retry_after_secs: 0,
    };
    assert_eq!(rl.status_code(), 429);
    assert_eq!(rl.to_error_json()["retryAfterSeconds"], 1);
    assert_eq!(rl.to_error_json()["reason"], "new_threads");
}

#[test]
fn validates_pure_domain_helpers_and_projections() {
    let k1 = build_direct_message_key("member-a", "member-b");
    let k2 = build_direct_message_key("member-b", "member-a");
    assert_eq!(k1, k2);
    assert_eq!(k1.len(), 64);
    assert!(k1.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
    assert_ne!(
        build_direct_message_key("ab", "c"),
        build_direct_message_key("a", "bc")
    );
    assert_eq!(ordered_pair("z", "a"), ("a", "z"));

    assert_eq!(validate_id("  abc-123  ").unwrap(), "abc-123");
    assert!(validate_id("   ").is_err());
    assert!(validate_id(&"a".repeat(161)).is_err());
    assert!(validate_id("a\0b").is_err());

    assert_eq!(normalize_text("  첫 줄\r\n둘째 줄  ", 300).unwrap(), "첫 줄\n둘째 줄");
    assert!(normalize_text("정상\u{0000}아님", 300).is_err());
    assert!(normalize_text("공백\u{200b}문자", 300).is_err());
    assert!(normalize_text(&"가".repeat(501), 300).is_err());

    assert!(contains_external_url("HTTPS://example.com"));
    assert!(contains_external_url("확인 www.example.com"));
    assert!(contains_external_url("링크http://a.test"));
    assert!(!contains_external_url("prefixwww.example.com"));
    assert!(!contains_external_url("안녕하세요 반갑습니다"));

    assert!(parse_thread_tab("requests").is_ok());
    assert!(parse_thread_tab("unknown").is_err());
    assert!(parse_request_category("collaboration").is_ok());
    assert!(parse_context_type("project").is_ok());
    assert!(parse_message_kind("work_card").is_ok());
    assert!(parse_receive_from("mutuals").is_ok());
    assert!(parse_report_reason("copyright").is_ok());
    assert!(parse_report_reason("invalid").is_err());

    assert!(validate_optional_context_label(None).unwrap().is_none());
    assert!(validate_optional_context_label(Some(&"가".repeat(161))).is_err());
    assert!(validate_report_details(&"신".repeat(1_001)).is_err());

    assert!(validate_iso8601_offset_datetime("2026-12-27T10:00:00.000Z").is_ok());
    assert!(validate_iso8601_offset_datetime("2028-02-29T10:00:00+09:00").is_ok());
    assert!(validate_iso8601_offset_datetime("2026-02-29T10:00:00Z").is_err());
    assert!(validate_iso8601_offset_datetime("2026-12-27T10:00:00").is_err());

    let now_ms = 1_700_000_000_000_u64;
    assert!(validate_mute_until_ms(now_ms as i64, now_ms).is_err());
    assert!(validate_mute_until_ms((now_ms + MAX_MUTE_MS + 1) as i64, now_ms).is_err());
    assert_eq!(
        validate_mute_until_ms((now_ms + 60_000) as i64, now_ms).unwrap(),
        now_ms + 60_000
    );
    assert_eq!(seconds_until(now_ms, 10_000, now_ms + 9_500), 1);
    assert_eq!(seconds_until(now_ms, 10_000, now_ms), 10);

    assert_eq!(new_thread_limit_for_age_ms(Some((now_ms - 60_000) as i64), now_ms), 3);
    assert_eq!(
        new_thread_limit_for_age_ms(Some((now_ms - NEW_ACCOUNT_AGE_MS - 1) as i64), now_ms),
        10
    );
    assert_eq!(message_type_for_context("work"), "work_card");
    assert_eq!(message_type_for_context("project"), "project_card");
    assert_eq!(message_type_for_context("profile"), "text");

    let other = json!({ "id": "member-b", "name": "회원 B" });
    assert_eq!(
        thread_context_for_viewer("profile", Some("member-a"), "회원 A", &other),
        json!({ "type": "profile", "id": "member-b", "label": "회원 B", "href": "/u/member-b" })
    );
    assert_eq!(
        thread_context_for_viewer("work", Some("w1"), "작품 1", &other),
        json!({ "type": "work", "id": "w1", "label": "작품 1", "href": "/showcase/work/w1" })
    );
    assert_eq!(
        assemble_report_evidence(vec!["b2", "b1"], "target", vec!["a1", "a2"]),
        vec!["b1", "b2", "target", "a1", "a2"]
    );
    assert_eq!(display_name(Some("작가"), "u1", "deleted"), DELETED_USER_NAME);
    assert_eq!(display_name(Some("  "), "u1", "active"), "u1");

    let meta = json!({ "context": { "type": "work" } });
    let masked = project_message_json(&MessageProjectionInput {
        id: "m1",
        thread_id: "t1",
        sender_id: Some("member-a"),
        msg_type: "work_card",
        body: "원문",
        metadata: &meta,
        created_at: "2026-12-27T00:00:00.000Z",
        deleted_at: Some("2026-12-27T00:01:00.000Z"),
        actor_user_id: "member-a",
        other_has_read: true,
        other_read_receipt: true,
        include_receipt: true,
    });
    assert_eq!(masked["body"], DELETED_MESSAGE_BODY);
    assert_eq!(masked["metadata"], json!({}));
    assert_eq!(masked["readByOther"], true);

    let suppressed = project_message_json(&MessageProjectionInput {
        id: "m2",
        thread_id: "t1",
        sender_id: Some("member-a"),
        msg_type: "text",
        body: "안녕",
        metadata: &json!({}),
        created_at: "2026-12-27T00:00:00.000Z",
        deleted_at: None,
        actor_user_id: "member-a",
        other_has_read: true,
        other_read_receipt: false,
        include_receipt: true,
    });
    assert_eq!(suppressed["readByOther"], false);
}

fn fn_body<'a>(src: &'a str, signature: &str) -> &'a str {
    let start = src
        .find(signature)
        .unwrap_or_else(|| panic!("missing function signature: {signature}"));
    let rest = &src[start..];
    let open = rest
        .find('{')
        .unwrap_or_else(|| panic!("missing opening brace for: {signature}"));
    let mut depth = 0usize;
    for (offset, ch) in rest[open..].char_indices() {
        match ch {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return &rest[open + 1..open + offset];
                }
            }
            _ => {}
        }
    }
    panic!("unclosed brace for: {signature}");
}

#[test]
fn enforces_messaging_lock_order_pair_before_thread() {
    assert_contiguous_placeholders(sql::SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL, 2);
    let stripped =
        strip_sql_literals_and_quoted_idents(sql::SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL)
            .to_ascii_uppercase();
    for forbidden in [
        "FOR UPDATE",
        "FOR SHARE",
        "FOR NO KEY UPDATE",
        "FOR KEY SHARE",
        "PG_ADVISORY_XACT_LOCK",
    ] {
        assert!(
            !stripped.contains(forbidden),
            "pair lookup SQL must be non-locking, found {forbidden:?}:\n{}",
            sql::SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL
        );
    }

    let requests_src = include_str!("requests.rs");
    assert!(requests_src.contains(
        "`rate_limit(actor)` -> `pair(dm_key)` -> `thread(thread_id)` -> `participant(thread_id, user_id)`"
    ));

    let helper = fn_body(requests_src, "async fn lock_pair_then_thread(");
    let select_pos = helper
        .find("sql::SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL")
        .expect("lock_pair_then_thread must run non-locking pair lookup");
    let pair_pos = helper
        .find("lock_pair_advisory(")
        .expect("lock_pair_then_thread must acquire pair advisory lock");
    let thread_pos = helper
        .find("lock_thread(")
        .expect("lock_pair_then_thread must lock thread row");
    assert!(
        select_pos < pair_pos && pair_pos < thread_pos,
        "expected SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL -> lock_pair_advisory -> lock_thread"
    );
    assert!(
        helper.contains(
            "build_direct_message_key(&thread.member_a_id, &thread.member_b_id) != dm_key"
        ),
        "lock_pair_then_thread must re-verify locked thread pair against dm_key"
    );

    let create_body = fn_body(requests_src, "pub fn create_request(");
    let rl_pos = create_body
        .find("lock_actor_rate_limit(")
        .expect("create_request must lock actor rate limit");
    let create_pair_pos = create_body
        .find("lock_pair_advisory(")
        .expect("create_request must lock pair");
    let create_thread_pos = create_body
        .find("sql::LOCK_THREAD_BY_DM_KEY_SQL")
        .expect("create_request must lock thread by dmKey");
    assert!(rl_pos < create_pair_pos && create_pair_pos < create_thread_pos);

    let accept_body = fn_body(requests_src, "pub fn accept_request(");
    assert!(accept_body.contains("lock_pair_then_thread("));
    assert!(!accept_body.contains("lock_thread("));
    assert!(!accept_body.contains("lock_pair_advisory("));

    let send_body = fn_body(requests_src, "pub fn send_message(");
    let send_rl_pos = send_body
        .find("lock_actor_rate_limit(")
        .expect("send_message must lock actor rate limit");
    let send_lock_pos = send_body
        .find("lock_pair_then_thread(")
        .expect("send_message must acquire pair then thread lock");
    assert!(send_rl_pos < send_lock_pos);
    assert!(!send_body.contains("lock_thread("));
    assert!(!send_body.contains("lock_pair_advisory("));

    let decline_body = fn_body(requests_src, "pub fn decline_request(");
    assert!(decline_body.contains("lock_thread("));
    assert!(!decline_body.contains("lock_pair_advisory("));
    assert!(!decline_body.contains("lock_pair_then_thread("));
}

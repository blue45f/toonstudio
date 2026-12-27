#![forbid(unsafe_code)]

use super::sql::{
    ADVISORY_LOCK_AI_BUDGET_SQL, ADVISORY_LOCK_CREATE_SQL, ADVISORY_LOCK_SEND_SQL, ALL_SQL,
    AI_USAGE_SQL, CHECK_OPERATOR_SQL, COUNT_AI_DAY_ATTEMPTS_SQL, COUNT_AI_MONTH_ATTEMPTS_SQL,
    LIST_CONVERSATIONS_SQL, LIST_MESSAGES_DETAIL_SQL, LOCK_CONVERSATION_SQL,
    UPDATE_CONVERSATION_CLEAR_LEASE_SQL, UPDATE_CONVERSATION_SET_LEASE_SQL,
    UPDATE_CONVERSATION_STATUS_SQL,
};
use super::*;

const ALLOWED_UPDATE_COLS: [&str; 4] = ["status", "aiLease", "aiLeaseUntil", "updatedAt"];
const FORBIDDEN_UPDATE_COLS: [&str; 4] = ["id", "ownerId", "subject", "createdAt"];

fn extract_update_lhs_columns(sql_text: &str) -> Vec<String> {
    let upper = sql_text.to_ascii_uppercase();
    let set_pos = upper.find("SET ").expect("UPDATE must contain SET");
    let after_set = &sql_text[set_pos + 4..];
    let after_set_upper = after_set.to_ascii_uppercase();
    let end_pos = after_set_upper
        .find("WHERE ")
        .unwrap_or(after_set.len());
    after_set[..end_pos]
        .split(',')
        .map(|assign| {
            let lhs = assign.split('=').next().unwrap_or("").trim();
            lhs.trim_matches('"').to_string()
        })
        .filter(|col| !col.is_empty())
        .collect()
}

#[test]
fn enforces_strict_column_level_acl_and_zero_ddl() {
    for stmt in ALL_SQL {
        let u = stmt.to_ascii_uppercase();
        for forbidden in [
            "CREATE ",
            "ALTER ",
            "DROP ",
            "TRUNCATE ",
            "DELETE ",
            "GRANT ",
            "REVOKE ",
            "SETVAL(",
            "NEXTVAL(",
        ] {
            assert!(
                !u.contains(forbidden),
                "forbidden SQL token {forbidden:?} found in:\n{stmt}"
            );
        }
        assert!(
            !u.contains("UPDATE PUBLIC.CUSTOMER_SUPPORT_MESSAGE"),
            "messages table is append-only:\n{stmt}"
        );
        assert!(
            !u.contains("UPDATE PUBLIC.CUSTOMER_SUPPORT_AI_ATTEMPT"),
            "ai_attempt table is append-only:\n{stmt}"
        );
        assert!(
            !u.contains(r#"UPDATE PUBLIC."USER""#) && !u.contains("UPDATE \"USER\""),
            "must never update user table:\n{stmt}"
        );
        if u.contains("FOR UPDATE") {
            assert!(
                u.contains("FROM PUBLIC.CUSTOMER_SUPPORT_CONVERSATION"),
                "FOR UPDATE must only lock conversation row:\n{stmt}"
            );
        }
        if u.trim_start().starts_with("UPDATE ") {
            assert!(
                u.contains("UPDATE PUBLIC.CUSTOMER_SUPPORT_CONVERSATION"),
                "only conversation table may be updated:\n{stmt}"
            );
            let cols = extract_update_lhs_columns(stmt);
            assert!(!cols.is_empty());
            for col in &cols {
                assert!(
                    ALLOWED_UPDATE_COLS.contains(&col.as_str()),
                    "column {col:?} is NOT in runtime UPDATE ACL in:\n{stmt}"
                );
                assert!(
                    !FORBIDDEN_UPDATE_COLS.contains(&col.as_str()),
                    "forbidden column {col:?} updated in:\n{stmt}"
                );
            }
        }
    }

    // Verify all 3 update statements cover only the 4 mutable columns.
    assert_eq!(
        extract_update_lhs_columns(UPDATE_CONVERSATION_STATUS_SQL),
        vec!["status", "updatedAt", "aiLease", "aiLeaseUntil"]
    );
    assert_eq!(
        extract_update_lhs_columns(UPDATE_CONVERSATION_SET_LEASE_SQL),
        vec!["aiLease", "aiLeaseUntil"]
    );
    assert_eq!(
        extract_update_lhs_columns(UPDATE_CONVERSATION_CLEAR_LEASE_SQL),
        vec!["aiLease", "aiLeaseUntil", "updatedAt"]
    );
    assert!(UPDATE_CONVERSATION_SET_LEASE_SQL.contains("interval '45 seconds'"));
}

#[test]
fn verifies_advisory_locks_operator_acl_utc_queries_and_uuid_casts() {
    assert_eq!(
        ADVISORY_LOCK_CREATE_SQL,
        "SELECT pg_advisory_xact_lock(hashtext('customer-support-create'), hashtext($1::text))"
    );
    assert_eq!(
        ADVISORY_LOCK_SEND_SQL,
        "SELECT pg_advisory_xact_lock(hashtext('customer-support-send'), hashtext($1::text))"
    );
    assert_eq!(
        ADVISORY_LOCK_AI_BUDGET_SQL,
        "SELECT pg_advisory_xact_lock(hashtext('customer-support-ai-budget'))"
    );

    assert!(CHECK_OPERATOR_SQL.contains(r#""status" = 'active'"#));
    assert!(CHECK_OPERATOR_SQL.contains(r#"LOWER("role") IN ('admin', 'operator')"#));
    assert!(LOCK_CONVERSATION_SQL.contains("FOR UPDATE"));
    assert!(LOCK_CONVERSATION_SQL.contains("$1::text::uuid"));
    assert!(LOCK_CONVERSATION_SQL.contains("AT TIME ZONE 'UTC'"));
    assert!(LIST_CONVERSATIONS_SQL.contains(r#"ORDER BY "updatedAt" DESC, id ASC"#));
    assert!(LIST_MESSAGES_DETAIL_SQL.contains("ORDER BY sequence ASC"));
    assert!(LIST_MESSAGES_DETAIL_SQL.contains("LIMIT 200"));
    assert!(COUNT_AI_DAY_ATTEMPTS_SQL.contains("date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"));
    assert!(COUNT_AI_MONTH_ATTEMPTS_SQL.contains("date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"));
    assert!(AI_USAGE_SQL.contains("date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"));
    assert!(AI_USAGE_SQL.contains("date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"));
}

#[test]
fn maps_pg_sqlstates_accurately_and_redacts_unavailable_errors() {
    assert_eq!(
        map_pg_sqlstate("23505", Some("customer_support_message_conversationId_clientMessageId_key"), PgErrorContext::SendMessage, "dup".into()),
        PgRwError::Conflict {
            code: None,
            message: DUPLICATE_CLIENT_MSG_ID_MSG.into(),
            details: None,
        }
    );
    assert_eq!(
        map_pg_sqlstate("23503", Some("customer_support_message_conversationId_fkey"), PgErrorContext::SendMessage, "fk".into()),
        PgRwError::NotFound(NOT_FOUND_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", Some("customer_support_conversation_ownerId_fkey"), PgErrorContext::CreateConversation, "fk".into()),
        PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", Some("customer_support_message_senderId_fkey"), PgErrorContext::SendMessage, "fk".into()),
        PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", None, PgErrorContext::CreateConversation, "fk".into()),
        PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", None, PgErrorContext::ConversationScoped, "fk".into()),
        PgRwError::NotFound(NOT_FOUND_MSG.into())
    );
    assert_eq!(
        map_pg_sqlstate("23503", None, PgErrorContext::General, "fk".into()),
        PgRwError::BadRequest(INVALID_INPUT_MSG.into())
    );
    for code in ["22P02", "22P05", "22021", "23514"] {
        assert_eq!(
            map_pg_sqlstate(code, None, PgErrorContext::General, "err".into()),
            PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
            "expected BadRequest for SQLSTATE {code}"
        );
    }
    let redacted = redact_pg_error_text(
        concat!("postgres", "://", "support_rw:SuperSecretPass99@10.0.0.5:5432/toonstudio permission denied"),
        "",
    );
    let mapped = map_pg_sqlstate("42501", None, PgErrorContext::General, redacted);
    assert!(matches!(mapped, PgRwError::Unavailable(ref m) if !m.contains("SuperSecretPass99")));
}

#[test]
fn validates_preconditions_status_transitions_uuids_and_json_projection() {
    assert!(is_valid_uuid("550e8400-e29b-41d4-a716-446655440000"));
    assert!(!is_valid_uuid("not-a-uuid"));
    assert!(require_uuid("bad").is_err());

    // Send preconditions: closed, active lease, 199 vs 200 cap.
    assert!(check_send_preconditions("closed", false, 0, false).is_err());
    assert!(check_send_preconditions("closed", false, 0, true).is_err());
    assert!(check_send_preconditions("ai", true, 1, false).is_err());
    assert!(check_send_preconditions("ai", true, 1, true).is_ok());
    assert!(check_send_preconditions("ai", false, 198, false).is_ok());
    assert!(check_send_preconditions("ai", false, 199, false).is_err());
    assert!(check_send_preconditions("ai", false, 199, true).is_ok());
    assert!(check_send_preconditions("open", false, 199, false).is_ok());
    assert!(check_send_preconditions("open", false, 200, false).is_err());
    assert!(check_send_preconditions("open", false, 200, true).is_err());

    // Status transitions: owner cannot reopen closed; idempotent close ok; admin can reopen.
    assert!(check_status_transition(true, "closed", "waiting").is_err());
    assert!(check_status_transition(true, "closed", "closed").is_ok());
    assert!(check_status_transition(false, "closed", "open").is_ok());

    // Projection never leaks ownerId or aiLease metadata.
    let conv = ConversationRow {
        id: "550e8400-e29b-41d4-a716-446655440000".into(),
        owner_id: "secret-owner".into(),
        subject: "저장 문의".into(),
        status: "ai".into(),
        ai_lease: Some("550e8400-e29b-41d4-a716-446655440001".into()),
        ai_lease_active: true,
        created_at: "2026-12-27T00:00:00.000Z".into(),
        updated_at: "2026-12-27T00:01:00.000Z".into(),
    };
    let val = conv.to_json();
    assert_eq!(val["status"], "ai");
    assert!(val.get("ownerId").is_none());
    assert!(val.get("aiLease").is_none());
    assert!(val.get("aiLeaseUntil").is_none());
}

#[test]
fn validates_ai_context_token_reservation_and_budget_caps() {
    let mut msgs = Vec::new();
    for i in 0..25 {
        let role = if i == 22 {
            "admin"
        } else if i % 2 == 0 {
            "user"
        } else {
            "assistant"
        };
        msgs.push(SupportMessageView {
            id: format!("id-{i}"),
            conversation_id: "c-1".into(),
            role: role.into(),
            content: if i == 24 { "가나다".into() } else { format!("m{i}") },
            created_at: "2026-12-27T00:00:00.000Z".into(),
        });
    }
    let ctx = ai_context_messages(&msgs);
    assert!(ctx.len() <= 20);
    assert!(ctx.iter().all(|m| m.role != "admin"));
    assert_eq!(ctx.first().unwrap().role, "user");
    assert_eq!(ctx.last().unwrap().content, "가나다");
    // UTF-8 byte length: "가나다" = 9 bytes.
    let single = vec![AiContextMessage {
        role: "user".into(),
        content: "가나다".into(),
    }];
    assert_eq!(ai_reserved_tokens(&single), 9_216 + 9);

    let limits = SupportAiBudgetLimits {
        user_daily_requests: 100,
        global_daily_requests: 1000,
        global_daily_tokens: 9_000_000,
        user_monthly_requests: 1000,
        global_monthly_requests: 10_000,
        global_monthly_tokens: 90_000_000,
    };
    let ok = AiBucketCount { total: 0, own: 0, tokens: 0 };
    assert!(evaluate_ai_budget(ok, ok, 10_000, &limits).is_none());
    // Hard daily cap clamps configured 100 -> 30.
    assert_eq!(
        evaluate_ai_budget(AiBucketCount { total: 30, own: 30, tokens: 0 }, ok, 10, &limits),
        Some(("SUPPORT_AI_LIMIT", AI_DAILY_LIMIT_MSG))
    );
    // Hard global daily cap clamps configured 1000 -> 400.
    assert_eq!(
        evaluate_ai_budget(AiBucketCount { total: 400, own: 1, tokens: 0 }, ok, 10, &limits),
        Some(("SUPPORT_AI_LIMIT", AI_DAILY_LIMIT_MSG))
    );
    // Hard global daily token cap clamps configured 9M -> 3M.
    assert_eq!(
        evaluate_ai_budget(AiBucketCount { total: 1, own: 1, tokens: 2_999_991 }, ok, 10, &limits),
        Some(("SUPPORT_AI_LIMIT", AI_DAILY_LIMIT_MSG))
    );
    // Hard monthly cap clamps configured 1000 -> 300.
    assert_eq!(
        evaluate_ai_budget(ok, AiBucketCount { total: 300, own: 300, tokens: 0 }, 10, &limits),
        Some(("SUPPORT_AI_LIMIT", AI_MONTHLY_LIMIT_MSG))
    );
    // Lower configured limit wins over hard cap.
    let tight = SupportAiBudgetLimits {
        user_daily_requests: 2,
        ..limits
    };
    assert_eq!(
        evaluate_ai_budget(AiBucketCount { total: 2, own: 2, tokens: 0 }, ok, 10, &tight),
        Some(("SUPPORT_AI_LIMIT", AI_DAILY_LIMIT_MSG))
    );
}

#![forbid(unsafe_code)]
//! 창작자 채용 캠페인·초대·자동화 PostgreSQL 17 SQL 상수 (`claim_token` 프로젝션 금지).

pub(super) const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
pub(super) const REQUIRE_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
pub(super) const REQUIRE_AUTO_READY_SQL: &str = "SELECT creator_hiring_automation_require_ready()";
pub(super) const CHECK_AUTO_INSTALLED_SQL: &str =
    "SELECT to_regprocedure('creator_hiring_automation_require_ready()') IS NOT NULL";
pub(super) const REQUIRE_ACTIVE_USER_SQL: &str =
    r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
pub(super) const ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
pub(super) const LOCK_POST_SQL: &str = r#"SELECT id, "userId", version, status, hidden,
  ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) AS past_deadline
  FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
pub(super) const CHECK_CURRENT_OPEN_SQL: &str = r#"SELECT status, hidden,
  ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) AS past_deadline,
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL"#;
pub(super) const SELECT_RECEIPT_SQL: &str = "SELECT request_digest, result FROM creator_hiring_receipt
  WHERE actor_id = $1::text AND action = $2::text AND mutation_id = $3::text";
pub(super) const INSERT_RECEIPT_SQL: &str = "INSERT INTO creator_hiring_receipt
  (actor_id, action, mutation_id, request_digest, result)
  VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)";

pub(super) const INSERT_CAPACITIES_SQL: &str =
    "INSERT INTO creator_hiring_capacity (user_id) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING";
pub(super) const LOCK_CAPACITIES_SQL: &str = r#"SELECT user_id, capacity FROM creator_hiring_capacity
  WHERE user_id = ANY($1::text[]) ORDER BY user_id COLLATE "C" FOR UPDATE"#;

pub(super) const EXPIRE_HOLDS_SQLS: [&str; 9] = [
    r#"UPDATE creator_hiring_commitment c SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p
      WHERE c.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND c.state = 'reserved'
      AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_commitment c SET state = 'expired' FROM creator_hiring_slot s
      WHERE c.slot_id = s.id AND s.post_id = $1::text AND c.state = 'reserved'
      AND (c.hold_expires_at <= clock_timestamp() OR c.ends_at <= clock_timestamp())",
    "UPDATE creator_hiring_offer o SET state = 'expired' FROM creator_hiring_slot s
      WHERE o.slot_id = s.id AND s.post_id = $1::text AND (
        (o.state = 'pending' AND (o.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp()))
        OR (o.state = 'accepted' AND EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.offer_id = o.id AND c.state = 'expired')))",
    r#"UPDATE creator_hiring_offer o SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p
      WHERE o.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND o.state IN ('pending', 'accepted')
      AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    r#"UPDATE creator_hiring_slot s SET state = 'paused', revision = s.revision + 1, updated_at = now()
      FROM creator_collab_post p WHERE s.post_id = p.id AND p.id = $1::text AND s.state IN ('open', 'matching', 'reserved')
      AND (s.due_at <= clock_timestamp() OR p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_campaign c SET state = 'stopped' FROM creator_hiring_slot s
      WHERE c.slot_id = s.id AND s.post_id = $1::text AND s.state IN ('paused', 'cancelled', 'filled') AND c.state = 'active'",
    "UPDATE creator_hiring_invitation i SET state = CASE WHEN i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() THEN 'expired' ELSE 'cancelled' END
      FROM creator_hiring_slot s WHERE i.slot_id = s.id AND s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested')
      AND (i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() OR s.state NOT IN ('open', 'matching'))",
    "UPDATE creator_hiring_slot s SET state = 'open', updated_at = now()
      WHERE s.post_id = $1::text AND s.state = 'reserved'
      AND NOT EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.slot_id = s.id AND c.state IN ('reserved', 'active'))",
    "UPDATE creator_hiring_outbox o SET state = 'failed' WHERE event_type = 'role-assignment-requested' AND state IN ('pending', 'processing')
      AND EXISTS (SELECT 1 FROM creator_hiring_commitment c JOIN creator_hiring_slot s ON s.id = c.slot_id WHERE c.id = o.aggregate_id AND s.post_id = $1::text AND c.state IN ('expired', 'cancelled'))",
];

pub(super) const SELECT_CAMPAIGN_SQL: &str = r#"SELECT c.round, c.state,
  to_char((c.next_dispatch_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i WHERE i.slot_id = c.slot_id)
  FROM creator_hiring_campaign c
  JOIN creator_hiring_slot s ON s.id = c.slot_id
  WHERE s.id = $1::text AND s.post_id = $2::text"#;
pub(super) const LOCK_SLOT_SQL: &str = r#"SELECT revision, state, terms,
  to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_slot WHERE id = $1::text AND post_id = $2::text FOR UPDATE"#;
pub(super) const ENSURE_CAMPAIGN_SQL: &str =
    "INSERT INTO creator_hiring_campaign (slot_id) VALUES ($1::text) ON CONFLICT DO NOTHING";
pub(super) const LOCK_CAMPAIGN_SQL: &str = r#"SELECT round, state,
  to_char((next_dispatch_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_campaign WHERE slot_id = $1::text FOR UPDATE"#;

pub(super) const CAMPAIGN_CANDIDATES_SQL: &str = r#"WITH matched AS MATERIALIZED (
  SELECT a.user_id, a.expires_at, c.capacity, statement_timestamp() AS now_ts
  FROM creator_hiring_availability a
  JOIN "user" u ON u.id = a.user_id AND u.status = 'active'
  JOIN creator_hiring_capacity c ON c.user_id = a.user_id
  WHERE $6::text::timestamptz > statement_timestamp()
    AND a.discoverable AND a.notification_opt_in
    AND a.expires_at > statement_timestamp() AND a.starts_at <= statement_timestamp()
    AND a.user_id <> $1::text
    AND EXISTS (SELECT 1 FROM "user" rec WHERE rec.id = $1::text AND rec.status = 'active')
    AND a.roles @> $2::jsonb AND a.tools @> $3::jsonb AND a.formats @> $4::jsonb
    AND a.starts_at <= $5::text::timestamptz AND a.ends_at >= $6::text::timestamptz
    AND a.min_rate <= $7::bigint AND a.rate_unit = $8::text
    AND NOT EXISTS (SELECT 1 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id
      WHERE s.post_id = $9::text AND i.candidate_id = a.user_id)
    AND (SELECT count(*)::int4 FROM creator_hiring_invitation i
      WHERE i.candidate_id = a.user_id AND i.created_at > statement_timestamp() - interval '24 hours') < 5
    AND NOT EXISTS (SELECT 1 FROM creator_collab_application app
      WHERE app."postId" = $9::text AND app."userId" = a.user_id AND app.status = 'withdrawn')
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = a.user_id AND b."blockedUserId" = $1::text)
         OR (b."blockerId" = $1::text AND b."blockedUserId" = a.user_id))
), occupied AS (
  SELECT cm.candidate_id,
    GREATEST(cm.starts_at, $5::text::timestamptz) AS starts_at,
    LEAST(cm.ends_at, $6::text::timestamptz) AS ends_at
  FROM creator_hiring_commitment cm JOIN matched m ON m.user_id = cm.candidate_id
  JOIN creator_hiring_slot s ON s.id = cm.slot_id JOIN creator_collab_post p ON p.id = s.post_id
  WHERE cm.starts_at < $6::text::timestamptz AND cm.ends_at > $5::text::timestamptz AND cm.ends_at > m.now_ts
    AND (cm.state = 'active' OR (cm.state = 'reserved' AND cm.hold_expires_at > m.now_ts
      AND p.status = 'open' AND NOT p.hidden AND p."deletedAt" IS NULL
      AND (p."deadlineAt" IS NULL OR p."deadlineAt" > m.now_ts)))
), events AS (
  SELECT candidate_id, starts_at AS at, 1 AS delta FROM occupied
  UNION ALL SELECT candidate_id, ends_at AS at, -1 AS delta FROM occupied
), loads AS (
  SELECT candidate_id, sum(sum(delta)) OVER (PARTITION BY candidate_id ORDER BY at) AS concurrent
  FROM events GROUP BY candidate_id, at
), peaks AS (
  SELECT candidate_id, max(concurrent)::int4 AS peak FROM loads GROUP BY candidate_id
)
SELECT m.user_id, to_char((m.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM matched m LEFT JOIN peaks pk ON pk.candidate_id = m.user_id
WHERE m.capacity > COALESCE(pk.peak, 0)
ORDER BY m.user_id COLLATE "C" LIMIT 30"#;

pub(super) const ELIGIBLE_CHECK_SQL: &str = r#"SELECT a.roles, a.tools, a.formats, a.min_rate, a.rate_unit,
  a.discoverable, a.notification_opt_in, c.capacity,
  to_char((a.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((a.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((a.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_availability a
  JOIN "user" u ON u.id = a.user_id AND u.status = 'active'
  JOIN creator_hiring_capacity c ON c.user_id = a.user_id
  WHERE a.user_id = $1::text AND a.user_id <> $2::text
    AND EXISTS (SELECT 1 FROM "user" r WHERE r.id = $2::text AND r.status = 'active')
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = $1::text AND b."blockedUserId" = $2::text)
         OR (b."blockerId" = $2::text AND b."blockedUserId" = $1::text))
  FOR SHARE OF u"#;
pub(super) const SELECT_OVERLAP_INTERVALS_SQL: &str = r#"SELECT
  to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_commitment
  WHERE candidate_id = $1::text AND ends_at > clock_timestamp()
    AND (state = 'active' OR (state = 'reserved' AND hold_expires_at > clock_timestamp() AND EXISTS (
      SELECT 1 FROM creator_hiring_slot s JOIN creator_collab_post p ON p.id = s.post_id
      WHERE s.id = creator_hiring_commitment.slot_id AND p.status = 'open' AND NOT p.hidden
        AND p."deletedAt" IS NULL AND (p."deadlineAt" IS NULL OR p."deadlineAt" > clock_timestamp()))))"#;
pub(super) const INVITE_COUNTS_SQL: &str = "SELECT
  (SELECT count(*)::int4 FROM creator_hiring_invitation WHERE candidate_id = $1::text AND created_at > now() - interval '24 hours'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation WHERE recruiter_id = $2::text AND created_at > now() - interval '24 hours'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $3::text),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $3::text AND i.candidate_id = $1::text)";
pub(super) const INSERT_INVITATION_SQL: &str = "INSERT INTO creator_hiring_invitation
  (id, slot_id, candidate_id, recruiter_id, expires_at)
  VALUES ($1::text, $2::text, $3::text, $4::text,
    LEAST($5::text::timestamptz, $6::text::timestamptz, clock_timestamp() + interval '2 hours'))";
pub(super) const UPDATE_CAMPAIGN_AFTER_ROUND_SQL: &str = "UPDATE creator_hiring_campaign
  SET round = $2::int4, state = $3::text, next_dispatch_at = clock_timestamp() + $4::bigint * interval '1 millisecond'
  WHERE slot_id = $1::text";
pub(super) const STOP_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'stopped' WHERE slot_id = $1::text";
pub(super) const CANCEL_SLOT_INVITATIONS_SQL: &str =
    "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested')";

pub(super) const LIST_INVITATIONS_SQL: &str = r#"SELECT i.id, i.slot_id, s.post_id, p.title, s.terms->>'role', i.state,
  to_char((i.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((i.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((s.due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  (p.status <> 'open' OR p.hidden OR COALESCE(p."deadlineAt" <= clock_timestamp(), false) OR s.state NOT IN ('open', 'matching'))
  FROM creator_hiring_invitation i
  JOIN creator_hiring_slot s ON s.id = i.slot_id
  JOIN creator_collab_post p ON p.id = s.post_id
  JOIN "user" u ON u.id = i.recruiter_id AND u.status = 'active'
  WHERE i.candidate_id = $1::text AND p."deletedAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = $1::text AND b."blockedUserId" = i.recruiter_id)
         OR (b."blockerId" = i.recruiter_id AND b."blockedUserId" = $1::text))
  ORDER BY i.created_at DESC, i.id LIMIT 100"#;
pub(super) const SELECT_INVITATION_REF_SQL: &str =
    "SELECT s.post_id, i.candidate_id, i.slot_id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE i.id = $1::text";
pub(super) const LOCK_INVITATION_SQL: &str = r#"SELECT state, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_invitation WHERE id = $1::text AND candidate_id = $2::text FOR UPDATE"#;
pub(super) const LOCK_POST_INVITATIONS_SQL: &str = r#"SELECT i.id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested') ORDER BY i.id COLLATE "C" FOR UPDATE OF i"#;
pub(super) const LOCK_SLOT_INVITATIONS_SQL: &str = r#"SELECT i.id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE i.slot_id = $1::text AND s.post_id = $2::text AND i.state IN ('unread', 'read', 'interested') ORDER BY i.id COLLATE "C" FOR UPDATE OF i"#;
pub(super) const LOCK_CANDIDATE_INVITATIONS_SQL: &str = r#"SELECT id FROM creator_hiring_invitation WHERE candidate_id = $2::text AND (id = $1::text OR state IN ('unread', 'read', 'interested')) ORDER BY id COLLATE "C" FOR UPDATE"#;
pub(super) const OPT_OUT_AVAILABILITY_SQL: &str =
    "UPDATE creator_hiring_availability SET notification_opt_in = false, revision = revision + 1 WHERE user_id = $1::text";
pub(super) const CANCEL_ALL_USER_INVITATIONS_SQL: &str =
    "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE candidate_id = $1::text AND state IN ('unread', 'read', 'interested')";
pub(super) const UPDATE_INVITATION_STATE_SQL: &str = "UPDATE creator_hiring_invitation SET state = $2::text WHERE id = $1::text";

// claim_token은 절대 SELECT 프로젝션에 포함하지 않는다.
pub(super) const SELECT_JOB_PUBLIC_SQL: &str = r#"SELECT id, generation, terms_revision, requested_mode, status, attempts,
  to_char((next_execution_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN lease_until IS NULL THEN NULL ELSE to_char((lease_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  terminal_reason,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_campaign_job WHERE slot_id = $1::text AND post_id = $2::text"#;
pub(super) const RECONCILE_JOBS_SQL: &str = r#"UPDATE creator_hiring_campaign_job j
  SET status = CASE WHEN s.due_at <= clock_timestamp() OR p."deadlineAt" <= clock_timestamp() THEN 'expired' ELSE 'stopped' END,
      terminal_reason = 'authority-changed', claim_token = NULL, lease_until = NULL, updated_at = clock_timestamp()
  FROM creator_hiring_slot s, creator_collab_post p, "user" u, creator_hiring_campaign a
  WHERE j.post_id = $1::text AND s.id = j.slot_id AND p.id = j.post_id AND u.id = j.recruiter_id AND a.slot_id = j.slot_id
    AND j.status IN ('queued', 'processing')
    AND (s.revision <> j.terms_revision OR p.version <> j.post_version OR s.state NOT IN ('open', 'matching')
      OR p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR u.status <> 'active'
      OR a.state = 'stopped' OR s.due_at <= clock_timestamp() OR p."deadlineAt" <= clock_timestamp())"#;
pub(super) const LOCK_JOB_STATUS_SQL: &str =
    "SELECT id, status FROM creator_hiring_campaign_job WHERE slot_id = $1::text FOR UPDATE";
pub(super) const ACTIVATE_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'active' WHERE slot_id = $1::text";
pub(super) const UPSERT_JOB_SQL: &str = "INSERT INTO creator_hiring_campaign_job
  (id, slot_id, post_id, recruiter_id, terms_revision, post_version, next_round, next_execution_at)
  VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::int4, $7::int4, $8::text::timestamptz)
  ON CONFLICT (slot_id) DO UPDATE SET
    generation = creator_hiring_campaign_job.generation + 1,
    terms_revision = EXCLUDED.terms_revision, post_version = EXCLUDED.post_version,
    next_round = EXCLUDED.next_round, next_execution_at = EXCLUDED.next_execution_at,
    status = 'queued', attempts = 0, lease_until = NULL, claim_token = NULL,
    terminal_reason = NULL, updated_at = clock_timestamp()";
pub(super) const STOP_JOB_SQL: &str = "UPDATE creator_hiring_campaign_job
  SET status = 'stopped', terminal_reason = 'recruiter-stopped', claim_token = NULL, lease_until = NULL, updated_at = clock_timestamp()
  WHERE slot_id = $1::text AND post_id = $2::text AND status IN ('queued', 'processing', 'failed')";
pub(super) const STOP_CAMPAIGN_IF_POST_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'stopped'
  WHERE slot_id = $1::text AND EXISTS (SELECT 1 FROM creator_hiring_slot s WHERE s.id = $1::text AND s.post_id = $2::text)";
pub(super) const CANCEL_INVITATIONS_IF_POST_SQL: &str = "UPDATE creator_hiring_invitation SET state = 'cancelled'
  WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested')
    AND EXISTS (SELECT 1 FROM creator_hiring_slot s WHERE s.id = $1::text AND s.post_id = $2::text)";

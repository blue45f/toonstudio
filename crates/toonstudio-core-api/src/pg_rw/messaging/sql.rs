#![forbid(unsafe_code)]
//! `public.member_message_*` PostgreSQL 17 SQL 정본(자동 DDL 금지, `member_message` append-only).
//!
//! `READ_SQL`은 `with_query_client` 전용(행 잠금·자문 잠금·쓰기 금지),
//! `WRITE_TX_SQL`은 `with_rw_tx` 전용이다.

macro_rules! thread_summary_sql {
    ($where_filter:expr, $tail:expr) => {
        concat!(
            r#"SELECT
  thread."id"::text, thread."state"::text, thread."requestCategory"::text,
  thread."contextType"::text, thread."contextId"::text, thread."contextLabel"::text,
  thread."createdBy"::text, thread."requestRecipientId"::text,
  thread."memberAId"::text, thread."memberBId"::text,
  to_char((thread."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((thread."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((thread."lastMessageAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN participant."archivedAt" IS NULL THEN NULL ELSE to_char((participant."archivedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  CASE WHEN participant."mutedUntil" IS NULL THEN NULL ELSE to_char((participant."mutedUntil" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  other_user."id"::text, other_user."name"::text, other_user."image"::text,
  other_user."avatar"::text, other_user."status"::text,
  (SELECT count(*)::bigint FROM public."member_message" AS unread_message
    WHERE unread_message."threadId" = thread."id"
      AND unread_message."senderId" IS DISTINCT FROM $1::text
      AND unread_message."deletedAt" IS NULL
      AND (participant."lastReadAt" IS NULL OR unread_message."createdAt" > participant."lastReadAt")
  ) AS "unreadCount",
  EXISTS (SELECT 1 FROM public."member_message_block" AS block
    WHERE (block."blockerId" = $1::text AND block."blockedUserId" = other_user."id")
       OR (block."blockerId" = other_user."id" AND block."blockedUserId" = $1::text)
  ) AS "blocked",
  last_message."id"::text, last_message."senderId"::text,
  last_message."type"::text, last_message."body"::text,
  CASE WHEN last_message."createdAt" IS NULL THEN NULL ELSE to_char((last_message."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  CASE WHEN last_message."deletedAt" IS NULL THEN NULL ELSE to_char((last_message."deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public."member_message_thread" AS thread
JOIN public."member_message_participant" AS participant ON participant."threadId" = thread."id"
JOIN public."user" AS other_user
  ON other_user."id" = CASE WHEN thread."memberAId" = $1::text THEN thread."memberBId" ELSE thread."memberAId" END
LEFT JOIN LATERAL (
  SELECT message."id", message."senderId", message."type", message."body",
         message."createdAt", message."deletedAt"
  FROM public."member_message" AS message
  WHERE message."threadId" = thread."id"
  ORDER BY message."createdAt" DESC, message."id" DESC
  LIMIT 1
) AS last_message ON true
"#,
            $where_filter,
            $tail
        )
    };
}

// ── Read-lane SQL (safe in `with_query_client`) ─────────────────────────────────────────────────
pub(super) const SELECT_USER_SNAPSHOT_SQL: &str = r#"
SELECT
  member."id"::text, member."name"::text, member."image"::text,
  member."avatar"::text, member."status"::text,
  (member."emailVerified" IS NOT NULL) AS "emailVerified",
  (EXTRACT(EPOCH FROM (member."createdAt" AT TIME ZONE 'UTC')) * 1000)::bigint AS "createdAtMs",
  EXISTS (SELECT 1 FROM public.account AS acc WHERE acc."userId" = member."id") AS "hasOAuthAccount"
FROM public."user" AS member
WHERE member."id" = $1::text
LIMIT 1
"#;

pub(super) const CHECK_BLOCKED_BETWEEN_SQL: &str = r#"
SELECT 1 FROM public."member_message_block"
WHERE ("blockerId" = $1::text AND "blockedUserId" = $2::text)
   OR ("blockerId" = $2::text AND "blockedUserId" = $1::text)
LIMIT 1
"#;

pub(super) const SELECT_RECIPIENT_RECEIVE_FROM_SQL: &str = r#"
SELECT COALESCE(preference."receiveFrom", 'everyone')::text AS "receiveFrom"
FROM public."user" AS recipient
LEFT JOIN public."member_message_preference" AS preference ON preference."userId" = recipient."id"
WHERE recipient."id" = $1::text
LIMIT 1
"#;

pub(super) const SELECT_FOLLOW_RELATION_SQL: &str = r#"
SELECT
  EXISTS (SELECT 1 FROM public.creator_follow WHERE "followerId" = $1::text AND "creatorId" = $2::text) AS "follows",
  EXISTS (SELECT 1 FROM public.creator_follow WHERE "followerId" = $2::text AND "creatorId" = $1::text) AS "followedBack"
"#;

pub(super) const SELECT_WORK_CONTEXT_SQL: &str = r#"
SELECT
  work."id"::text, work."userId"::text, work."title"::text, work."status"::text, work."hidden",
  EXISTS (SELECT 1 FROM public.creator_work_collaborator AS c
    WHERE c."workId" = work."id" AND c."userId" = $2::text AND c."status" = 'active') AS "actorCollaborator",
  EXISTS (SELECT 1 FROM public.creator_work_collaborator AS c
    WHERE c."workId" = work."id" AND c."userId" = $3::text AND c."status" = 'active') AS "recipientCollaborator"
FROM public.creator_work AS work
WHERE work."id" = $1::text
LIMIT 1
"#;

pub(super) const SELECT_PREFERENCES_SQL: &str = r#"
SELECT "receiveFrom"::text, "emailNotification", "readReceipt",
       to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."member_message_preference"
WHERE "userId" = $1::text
LIMIT 1
"#;

pub(super) const LIST_BLOCKS_SQL: &str = r#"
SELECT blocked."id"::text, blocked."name"::text, blocked."image"::text,
       blocked."avatar"::text, blocked."status"::text,
       to_char((block."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."member_message_block" AS block
JOIN public."user" AS blocked ON blocked."id" = block."blockedUserId"
WHERE block."blockerId" = $1::text
ORDER BY block."createdAt" DESC, blocked."id" ASC
"#;

pub(super) const LIST_THREADS_ACTIVE_SQL: &str = thread_summary_sql!(
    r#"WHERE participant."userId" = $1::text AND participant."archivedAt" IS NULL AND (thread."state" = 'active' OR (thread."state" = 'pending' AND thread."createdBy" = $1::text))"#,
    r#" ORDER BY thread."lastMessageAt" DESC, thread."id" DESC LIMIT $2::bigint OFFSET $3::bigint"#
);

pub(super) const LIST_THREADS_REQUESTS_SQL: &str = thread_summary_sql!(
    r#"WHERE participant."userId" = $1::text AND thread."state" = 'pending' AND thread."requestRecipientId" = $1::text AND participant."archivedAt" IS NULL"#,
    r#" ORDER BY thread."lastMessageAt" DESC, thread."id" DESC LIMIT $2::bigint OFFSET $3::bigint"#
);

pub(super) const LIST_THREADS_ARCHIVED_SQL: &str = thread_summary_sql!(
    r#"WHERE participant."userId" = $1::text AND participant."archivedAt" IS NOT NULL"#,
    r#" ORDER BY thread."lastMessageAt" DESC, thread."id" DESC LIMIT $2::bigint OFFSET $3::bigint"#
);

pub(super) const LIST_THREADS_ALL_SQL: &str = thread_summary_sql!(
    r#"WHERE participant."userId" = $1::text"#,
    r#" ORDER BY thread."lastMessageAt" DESC, thread."id" DESC LIMIT $2::bigint OFFSET $3::bigint"#
);

pub(super) const GET_THREAD_SUMMARY_SQL: &str = thread_summary_sql!(
    r#"WHERE participant."userId" = $1::text AND thread."id" = $2::text"#,
    r#" LIMIT 1"#
);

pub(super) const CHECK_PARTICIPANT_SQL: &str = r#"
SELECT 1 FROM public."member_message_participant"
WHERE "threadId" = $1::text AND "userId" = $2::text
LIMIT 1
"#;

pub(super) const SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL: &str = r#"
SELECT thread."memberAId"::text, thread."memberBId"::text
FROM public."member_message_thread" AS thread
JOIN public."member_message_participant" AS participant
  ON participant."threadId" = thread."id" AND participant."userId" = $2::text
WHERE thread."id" = $1::text
LIMIT 1
"#;

pub(super) const CHECK_CURSOR_MESSAGE_SQL: &str = r#"
SELECT 1 FROM public."member_message"
WHERE "threadId" = $1::text AND "id" = $2::text
LIMIT 1
"#;

pub(super) const LIST_THREAD_MESSAGES_SQL: &str = r#"
SELECT
  message."id"::text, message."threadId"::text, message."senderId"::text,
  message."type"::text, message."body"::text, message."metadata"::text,
  to_char((message."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN message."deletedAt" IS NULL THEN NULL ELSE to_char((message."deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  (other_participant."lastReadAt" IS NOT NULL AND other_participant."lastReadAt" >= message."createdAt") AS "otherHasRead",
  COALESCE(other_preference."readReceipt", true) AS "otherReadReceipt"
FROM public."member_message" AS message
LEFT JOIN public."member_message_participant" AS other_participant
  ON other_participant."threadId" = message."threadId" AND other_participant."userId" <> $2::text
LEFT JOIN public."member_message_preference" AS other_preference
  ON other_preference."userId" = other_participant."userId"
WHERE message."threadId" = $1::text
ORDER BY message."createdAt" DESC, message."id" DESC
LIMIT $3::bigint
"#;

pub(super) const LIST_THREAD_MESSAGES_BEFORE_SQL: &str = r#"
SELECT
  message."id"::text, message."threadId"::text, message."senderId"::text,
  message."type"::text, message."body"::text, message."metadata"::text,
  to_char((message."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN message."deletedAt" IS NULL THEN NULL ELSE to_char((message."deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  (other_participant."lastReadAt" IS NOT NULL AND other_participant."lastReadAt" >= message."createdAt") AS "otherHasRead",
  COALESCE(other_preference."readReceipt", true) AS "otherReadReceipt"
FROM public."member_message" AS message
LEFT JOIN public."member_message_participant" AS other_participant
  ON other_participant."threadId" = message."threadId" AND other_participant."userId" <> $2::text
LEFT JOIN public."member_message_preference" AS other_preference
  ON other_preference."userId" = other_participant."userId"
WHERE message."threadId" = $1::text
  AND (message."createdAt", message."id") < (
    SELECT "createdAt", "id" FROM public."member_message"
    WHERE "threadId" = $1::text AND "id" = $4::text
  )
ORDER BY message."createdAt" DESC, message."id" DESC
LIMIT $3::bigint
"#;

pub(super) const SELECT_UNREAD_COUNT_SQL: &str = r#"
SELECT
  count(DISTINCT message."id") FILTER (
    WHERE thread."state" = 'active'
      AND message."senderId" IS DISTINCT FROM $1::text
      AND message."deletedAt" IS NULL
      AND (participant."mutedUntil" IS NULL OR participant."mutedUntil" <= now())
      AND (participant."lastReadAt" IS NULL OR message."createdAt" > participant."lastReadAt")
  )::bigint AS "messages",
  count(DISTINCT thread."id") FILTER (
    WHERE thread."state" = 'pending'
      AND thread."requestRecipientId" = $1::text
      AND (participant."mutedUntil" IS NULL OR participant."mutedUntil" <= now())
  )::bigint AS "requests"
FROM public."member_message_participant" AS participant
JOIN public."member_message_thread" AS thread ON thread."id" = participant."threadId"
LEFT JOIN public."member_message" AS message ON message."threadId" = thread."id"
WHERE participant."userId" = $1::text AND participant."archivedAt" IS NULL
"#;

// ── Write-tx SQL (strictly inside `with_rw_tx`) ─────────────────────────────────────────────────
pub(super) const ADVISORY_LOCK_PAIR_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('member-messaging-pair'), hashtext($1::text))"#;

pub(super) const ADVISORY_LOCK_RATE_LIMIT_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('member-messaging-rate-limit'), hashtext($1::text))"#;

pub(super) const UPSERT_PREFERENCES_SQL: &str = r#"
INSERT INTO public."member_message_preference" ("userId", "receiveFrom", "emailNotification", "readReceipt", "updatedAt")
VALUES ($1::text, COALESCE($2::text, 'everyone'), COALESCE($3::bool, false), COALESCE($4::bool, true), now())
ON CONFLICT ("userId") DO UPDATE SET
  "receiveFrom" = COALESCE($2::text, public."member_message_preference"."receiveFrom"),
  "emailNotification" = COALESCE($3::bool, public."member_message_preference"."emailNotification"),
  "readReceipt" = COALESCE($4::bool, public."member_message_preference"."readReceipt"),
  "updatedAt" = now()
RETURNING "receiveFrom"::text, "emailNotification", "readReceipt",
          to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
"#;

pub(super) const INSERT_BLOCK_SQL: &str = r#"
INSERT INTO public."member_message_block" ("blockerId", "blockedUserId", "createdAt")
VALUES ($1::text, $2::text, now())
ON CONFLICT ("blockerId", "blockedUserId") DO NOTHING
"#;

pub(super) const ARCHIVE_PAIR_THREADS_ON_BLOCK_SQL: &str = r#"
UPDATE public."member_message_participant" AS participant
SET "archivedAt" = now()
FROM public."member_message_thread" AS thread
WHERE participant."threadId" = thread."id" AND participant."userId" = $1::text
  AND ((thread."memberAId" = $1::text AND thread."memberBId" = $2::text)
    OR (thread."memberAId" = $2::text AND thread."memberBId" = $1::text))
"#;

pub(super) const DELETE_BLOCK_SQL: &str = r#"
DELETE FROM public."member_message_block"
WHERE "blockerId" = $1::text AND "blockedUserId" = $2::text
"#;

pub(super) const FIND_REPORTABLE_MESSAGE_SQL: &str = r#"
SELECT message."id"::text, message."threadId"::text, message."senderId"::text,
       message."type"::text, message."body"::text, message."metadata"::text,
       to_char((message."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
       to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."member_message" AS message
JOIN public."member_message_participant" AS participant
  ON participant."threadId" = message."threadId" AND participant."userId" = $1::text
WHERE message."id" = $2::text
LIMIT 1
"#;

pub(super) const SELECT_REPORT_EVIDENCE_BEFORE_SQL: &str = r#"
WITH target AS (
  SELECT "createdAt", "id" FROM public."member_message"
  WHERE "threadId" = $1::text AND "id" = $2::text LIMIT 1
)
SELECT m."id"::text, m."senderId"::text, m."type"::text, m."body"::text, m."metadata"::text,
       to_char((m."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."member_message" AS m CROSS JOIN target
WHERE m."threadId" = $1::text
  AND m."createdAt" >= target."createdAt" - interval '24 hours'
  AND (m."createdAt", m."id") < (target."createdAt", target."id")
ORDER BY m."createdAt" DESC, m."id" DESC
LIMIT 10
"#;

pub(super) const SELECT_REPORT_EVIDENCE_AFTER_SQL: &str = r#"
WITH target AS (
  SELECT "createdAt", "id" FROM public."member_message"
  WHERE "threadId" = $1::text AND "id" = $2::text LIMIT 1
)
SELECT m."id"::text, m."senderId"::text, m."type"::text, m."body"::text, m."metadata"::text,
       to_char((m."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."member_message" AS m CROSS JOIN target
WHERE m."threadId" = $1::text
  AND m."createdAt" <= target."createdAt" + interval '24 hours'
  AND (m."createdAt", m."id") > (target."createdAt", target."id")
ORDER BY m."createdAt" ASC, m."id" ASC
LIMIT 10
"#;

pub(super) const INSERT_REPORT_SQL: &str = r#"
INSERT INTO public."member_message_report" (
  "id", "reporterId", "reportedUserId", "messageId", "reason",
  "details", "evidenceSnapshot", "status", "createdAt"
) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::jsonb, 'open', now())
"#;

pub(super) const SELECT_LATEST_MESSAGE_ID_SQL: &str = r#"
SELECT "id"::text FROM public."member_message"
WHERE "threadId" = $1::text
ORDER BY "createdAt" DESC, "id" DESC
LIMIT 1
"#;

pub(super) const UPDATE_MARK_READ_SQL: &str = r#"
UPDATE public."member_message_participant" AS participant
SET "lastReadMessageId" = CASE
      WHEN participant."lastReadAt" IS NULL OR participant."lastReadAt" <= target."readAt"
        THEN target."messageId"
      ELSE participant."lastReadMessageId"
    END,
    "lastReadAt" = GREATEST(COALESCE(participant."lastReadAt", '-infinity'::timestamptz), target."readAt")
FROM (
  SELECT msg."id" AS "messageId", msg."createdAt" AS "readAt"
  FROM public."member_message" AS msg
  WHERE msg."threadId" = $1::text AND msg."id" = $2::text
  UNION ALL
  SELECT NULL::text AS "messageId", now() AS "readAt"
  WHERE $2::text IS NULL
  LIMIT 1
) AS target
WHERE participant."threadId" = $1::text AND participant."userId" = $3::text
RETURNING target."messageId"::text,
          to_char((target."readAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
"#;

pub(super) const UPDATE_ARCHIVE_THREAD_SQL: &str = r#"
UPDATE public."member_message_participant"
SET "archivedAt" = CASE WHEN $3::bool THEN now() ELSE NULL END
WHERE "threadId" = $1::text AND "userId" = $2::text
RETURNING CASE WHEN "archivedAt" IS NULL THEN NULL ELSE to_char(("archivedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
"#;

pub(super) const CHECK_MUTE_WINDOW_SQL: &str = r#"
SELECT ($1::text::timestamptz > now() AND $1::text::timestamptz <= now() + interval '365 days') AS "valid"
"#;

pub(super) const UPDATE_MUTE_THREAD_SQL: &str = r#"
UPDATE public."member_message_participant"
SET "mutedUntil" = $3::text::timestamptz
WHERE "threadId" = $1::text AND "userId" = $2::text
RETURNING CASE WHEN "mutedUntil" IS NULL THEN NULL ELSE to_char(("mutedUntil" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
"#;

pub(super) const LOCK_THREAD_BY_DM_KEY_SQL: &str = r#"
SELECT "id"::text FROM public."member_message_thread" WHERE "dmKey" = $1::text FOR UPDATE
"#;

pub(super) const LOCK_THREAD_FOR_PARTICIPANT_SQL: &str = r#"
SELECT thread."id"::text, thread."state"::text, thread."requestRecipientId"::text,
       thread."memberAId"::text, thread."memberBId"::text
FROM public."member_message_thread" AS thread
JOIN public."member_message_participant" AS participant
  ON participant."threadId" = thread."id" AND participant."userId" = $2::text
WHERE thread."id" = $1::text
FOR UPDATE OF thread
"#;

pub(super) const COUNT_RECENT_NEW_THREADS_SQL: &str = r#"
SELECT count(*)::bigint,
       GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM (COALESCE(min("createdAt"), now()) + interval '24 hours' - now())))::bigint)
FROM public."member_message_thread"
WHERE "createdBy" = $1::text AND "createdAt" >= now() - interval '24 hours'
"#;

pub(super) const COUNT_RECENT_DUPLICATE_TEXT_SQL: &str = r#"
SELECT count(*)::bigint,
       GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM (COALESCE(min("createdAt"), now()) + interval '24 hours' - now())))::bigint)
FROM public."member_message"
WHERE "senderId" = $1::text AND "body" = $2::text AND "createdAt" >= now() - interval '24 hours'
"#;

pub(super) const COUNT_MESSAGE_RATE_LIMITS_SQL: &str = r#"
SELECT
  count(*) FILTER (WHERE "threadId" = $2::text AND "createdAt" >= now() - interval '10 minutes')::bigint,
  GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM (COALESCE(min("createdAt") FILTER (WHERE "threadId" = $2::text AND "createdAt" >= now() - interval '10 minutes'), now()) + interval '10 minutes' - now())))::bigint),
  count(*) FILTER (WHERE "createdAt" >= now() - interval '10 minutes')::bigint,
  GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM (COALESCE(min("createdAt") FILTER (WHERE "createdAt" >= now() - interval '10 minutes'), now()) + interval '10 minutes' - now())))::bigint),
  count(*) FILTER (WHERE "body" = $3::text AND "createdAt" >= now() - interval '24 hours')::bigint,
  GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM (COALESCE(min("createdAt") FILTER (WHERE "body" = $3::text AND "createdAt" >= now() - interval '24 hours'), now()) + interval '24 hours' - now())))::bigint)
FROM public."member_message"
WHERE "senderId" = $1::text AND "createdAt" >= now() - interval '24 hours'
"#;

pub(super) const INSERT_THREAD_SQL: &str = r#"
INSERT INTO public."member_message_thread" (
  "id", "dmKey", "memberAId", "memberBId", "createdBy",
  "requestRecipientId", "state", "requestCategory", "contextType",
  "contextId", "contextLabel", "lastMessageAt", "createdAt", "updatedAt"
) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 'pending', $7::text, $8::text, $9::text, $10::text, now(), now(), now())
"#;

pub(super) const INSERT_REQUEST_PARTICIPANTS_SQL: &str = r#"
INSERT INTO public."member_message_participant" ("threadId", "userId", "lastReadMessageId", "lastReadAt", "joinedAt")
VALUES ($1::text, $2::text, $4::text, now(), now()), ($1::text, $3::text, NULL, NULL, now())
"#;

pub(super) const INSERT_FIRST_MESSAGE_SQL: &str = r#"
INSERT INTO public."member_message" ("id", "threadId", "senderId", "type", "body", "metadata", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text::jsonb, now())
"#;

pub(super) const UPDATE_ACCEPT_REQUEST_SQL: &str = r#"
UPDATE public."member_message_thread"
SET "state" = 'active', "acceptedAt" = now(), "declinedAt" = NULL, "updatedAt" = GREATEST("createdAt", now())
WHERE "id" = $1::text
"#;

pub(super) const UPDATE_UNARCHIVE_ALL_PARTICIPANTS_SQL: &str = r#"
UPDATE public."member_message_participant" SET "archivedAt" = NULL WHERE "threadId" = $1::text
"#;

pub(super) const UPDATE_DECLINE_REQUEST_SQL: &str = r#"
UPDATE public."member_message_thread"
SET "state" = 'declined', "declinedAt" = now(), "updatedAt" = GREATEST("createdAt", now())
WHERE "id" = $1::text
"#;

pub(super) const UPDATE_ARCHIVE_SELF_ON_DECLINE_SQL: &str = r#"
UPDATE public."member_message_participant" SET "archivedAt" = now()
WHERE "threadId" = $1::text AND "userId" = $2::text
"#;

pub(super) const INSERT_MESSAGE_RETURNING_SQL: &str = r#"
INSERT INTO public."member_message" ("id", "threadId", "senderId", "type", "body", "metadata", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text::jsonb, now())
RETURNING "id"::text, "threadId"::text, "senderId"::text, "type"::text, "body"::text, "metadata"::text,
          to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          CASE WHEN "deletedAt" IS NULL THEN NULL ELSE to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
"#;

pub(super) const UPDATE_THREAD_LAST_MESSAGE_SQL: &str = r#"
UPDATE public."member_message_thread"
SET "lastMessageAt" = GREATEST("createdAt", now()), "updatedAt" = GREATEST("createdAt", now())
WHERE "id" = $1::text
"#;

pub(super) const UPDATE_PARTICIPANTS_ON_SEND_SQL: &str = r#"
UPDATE public."member_message_participant"
SET "archivedAt" = NULL,
    "lastReadMessageId" = CASE WHEN "userId" = $2::text THEN $3::text ELSE "lastReadMessageId" END,
    "lastReadAt" = CASE WHEN "userId" = $2::text THEN now() ELSE "lastReadAt" END
WHERE "threadId" = $1::text
"#;

#[cfg(test)]
pub(super) const READ_SQL: [(&str, usize); 18] = [
    (SELECT_USER_SNAPSHOT_SQL, 1),
    (CHECK_BLOCKED_BETWEEN_SQL, 2),
    (SELECT_RECIPIENT_RECEIVE_FROM_SQL, 1),
    (SELECT_FOLLOW_RELATION_SQL, 2),
    (SELECT_WORK_CONTEXT_SQL, 3),
    (SELECT_PREFERENCES_SQL, 1),
    (LIST_BLOCKS_SQL, 1),
    (LIST_THREADS_ACTIVE_SQL, 3),
    (LIST_THREADS_REQUESTS_SQL, 3),
    (LIST_THREADS_ARCHIVED_SQL, 3),
    (LIST_THREADS_ALL_SQL, 3),
    (GET_THREAD_SUMMARY_SQL, 2),
    (CHECK_PARTICIPANT_SQL, 2),
    (SELECT_THREAD_PAIR_FOR_PARTICIPANT_SQL, 2),
    (CHECK_CURSOR_MESSAGE_SQL, 2),
    (LIST_THREAD_MESSAGES_SQL, 3),
    (LIST_THREAD_MESSAGES_BEFORE_SQL, 4),
    (SELECT_UNREAD_COUNT_SQL, 1),
];

#[cfg(test)]
pub(super) const WRITE_TX_SQL: [(&str, usize); 30] = [
    (ADVISORY_LOCK_PAIR_SQL, 1),
    (ADVISORY_LOCK_RATE_LIMIT_SQL, 1),
    (UPSERT_PREFERENCES_SQL, 4),
    (INSERT_BLOCK_SQL, 2),
    (ARCHIVE_PAIR_THREADS_ON_BLOCK_SQL, 2),
    (DELETE_BLOCK_SQL, 2),
    (FIND_REPORTABLE_MESSAGE_SQL, 2),
    (SELECT_REPORT_EVIDENCE_BEFORE_SQL, 2),
    (SELECT_REPORT_EVIDENCE_AFTER_SQL, 2),
    (INSERT_REPORT_SQL, 7),
    (SELECT_LATEST_MESSAGE_ID_SQL, 1),
    (UPDATE_MARK_READ_SQL, 3),
    (UPDATE_ARCHIVE_THREAD_SQL, 3),
    (CHECK_MUTE_WINDOW_SQL, 1),
    (UPDATE_MUTE_THREAD_SQL, 3),
    (LOCK_THREAD_BY_DM_KEY_SQL, 1),
    (LOCK_THREAD_FOR_PARTICIPANT_SQL, 2),
    (COUNT_RECENT_NEW_THREADS_SQL, 1),
    (COUNT_RECENT_DUPLICATE_TEXT_SQL, 2),
    (COUNT_MESSAGE_RATE_LIMITS_SQL, 3),
    (INSERT_THREAD_SQL, 10),
    (INSERT_REQUEST_PARTICIPANTS_SQL, 4),
    (INSERT_FIRST_MESSAGE_SQL, 6),
    (UPDATE_ACCEPT_REQUEST_SQL, 1),
    (UPDATE_UNARCHIVE_ALL_PARTICIPANTS_SQL, 1),
    (UPDATE_DECLINE_REQUEST_SQL, 1),
    (UPDATE_ARCHIVE_SELF_ON_DECLINE_SQL, 2),
    (INSERT_MESSAGE_RETURNING_SQL, 6),
    (UPDATE_THREAD_LAST_MESSAGE_SQL, 1),
    (UPDATE_PARTICIPANTS_ON_SEND_SQL, 3),
];

#![forbid(unsafe_code)]
//! 교육 도메인(`0143`, `0148`, `0149`, `0150`, `0151`, `0163`) PostgreSQL 17 SQL 정본 상수.
//!
//! - 모든 시각 컬럼은 `timestamptz` 정본이다(`AT TIME ZONE 'UTC'` ISO-8601 밀리초 직렬화).
//! - `*_CLIENT_SQL` / `LIST_*` / `SELECT_*_CLIENT_SQL`은 `with_query_client` 전용 비잠금 SQL이다.
//! - `*_FOR_SHARE_SQL` / `*_FOR_UPDATE_SQL` / `INSERT_*` / `UPDATE_*` / `UPSERT_*` / `DELETE_*`는 `with_rw_tx` 전용이다.
//! - 초대 코드 조회·목록 SQL은 `"codeHash"`를 API 응답용으로 투영하지 않는다.

macro_rules! ts_utc {
    ($col:expr) => {
        concat!(
            "to_char((",
            $col,
            " AT TIME ZONE 'UTC'), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"
        )
    };
}

macro_rules! institution_cols {
    ($p:expr) => {
        concat!(
            $p, r#""id"::text, "#,
            $p, r#""name"::text, "#,
            $p, r#""kind"::text, "#,
            $p, r#""region"::text, "#,
            $p, r#""contactEmail"::text, "#,
            $p, r#""ownerId"::text, "#,
            $p, r#""status"::text, "#,
            ts_utc!(concat!($p, r#""createdAt""#)), ", ",
            ts_utc!(concat!($p, r#""updatedAt""#))
        )
    };
}

macro_rules! class_cols {
    ($p:expr) => {
        concat!(
            $p, r#""id"::text, "#,
            $p, r#""institutionId"::text, "#,
            $p, r#""name"::text, "#,
            $p, r#""templateId"::text, "#,
            $p, r#""description"::text, "#,
            $p, r#""status"::text, "#,
            $p, r#""createdBy"::text, "#,
            ts_utc!(concat!($p, r#""createdAt""#)), ", ",
            ts_utc!(concat!($p, r#""updatedAt""#))
        )
    };
}

macro_rules! member_cols {
    ($p:expr) => {
        concat!(
            $p, r#""id"::text, "#,
            $p, r#""classId"::text, "#,
            $p, r#""userId"::text, "#,
            $p, r#""role"::text, "#,
            $p, r#""status"::text, "#,
            ts_utc!(concat!($p, r#""joinedAt""#))
        )
    };
}

macro_rules! invite_view_cols {
    () => {
        concat!(
            r#""id"::text, "classId"::text, "role"::text, "#,
            ts_utc!(r#""expiresAt""#), ", ",
            r#""maxUses"::int4, "usedCount"::int4, "#,
            ts_utc!(r#""revokedAt""#), ", ",
            ts_utc!(r#""createdAt""#)
        )
    };
}

macro_rules! assignment_cols {
    () => {
        concat!(
            r#""id"::text, "classId"::text, "title"::text, "week"::int4, "#,
            r#""lessonId"::text, "dueDate"::text, "notes"::text, "status"::text, "createdBy"::text, "#,
            ts_utc!(r#""createdAt""#), ", ",
            ts_utc!(r#""updatedAt""#)
        )
    };
}

macro_rules! submission_cols {
    ($p:expr) => {
        concat!(
            $p, r#""id"::text, "#,
            $p, r#""assignmentId"::text, "#,
            $p, r#""studentId"::text, "#,
            $p, r#""status"::text, "#,
            $p, r#""contentRef"::text, "#,
            ts_utc!(concat!($p, r#""submittedAt""#)), ", ",
            ts_utc!(concat!($p, r#""createdAt""#)), ", ",
            ts_utc!(concat!($p, r#""updatedAt""#))
        )
    };
}

macro_rules! grade_cols {
    ($p:expr) => {
        concat!(
            $p, r#""id"::text, "#,
            $p, r#""submissionId"::text, "#,
            $p, r#""graderId"::text, "#,
            $p, r#""scores"::jsonb, "#,
            $p, r#""totalScore"::int4, "#,
            $p, r#""grade"::text, "#,
            $p, r#""feedback"::text, "#,
            ts_utc!(concat!($p, r#""gradedAt""#))
        )
    };
}

macro_rules! lesson_plan_cols {
    () => {
        concat!(
            r#""id"::text, "classId"::text, "ownerId"::text, "name"::text, "#,
            r#""templateId"::text, "document"::jsonb, "revision"::int4, "#,
            ts_utc!(r#""createdAt""#), ", ",
            ts_utc!(r#""updatedAt""#)
        )
    };
}

macro_rules! license_cols {
    () => {
        concat!(
            r#""id"::text, "institutionId"::text, "seats"::int4, "amountKrw"::int4, "#,
            r#""currency"::text, "status"::text, "note"::text, "recordedBy"::text, "#,
            ts_utc!(r#""recordedAt""#), ", ",
            ts_utc!(r#""createdAt""#), ", ",
            ts_utc!(r#""updatedAt""#)
        )
    };
}

// ── 0. 공용 관리자 권한 확인 (`public."user"`) ───────────────────────────────────────────────────
pub const SELECT_ACTIVE_STAFF_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text
FROM public."user"
WHERE "id" = $1::text AND "status" = 'active'
LIMIT 1"#;

pub const SELECT_ACTIVE_STAFF_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text
FROM public."user"
WHERE "id" = $1::text AND "status" = 'active'
LIMIT 1 FOR SHARE"#;

// ── 1. `0143` 기관·반·구성원·초대 (비잠금 읽기 / 트랜잭션 쓰기) ───────────────────────────────────
pub const INSERT_INSTITUTION_SQL: &str = concat!(
    r#"INSERT INTO public."education_institution" ("id", "name", "kind", "region", "contactEmail", "ownerId", "status", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 'active', clock_timestamp(), clock_timestamp()) RETURNING "#,
    institution_cols!("")
);

pub const SELECT_INSTITUTION_CLIENT_SQL: &str = concat!(
    "SELECT ", institution_cols!(""),
    r#" FROM public."education_institution" WHERE "id" = $1::text LIMIT 1"#
);

pub const SELECT_INSTITUTION_FOR_SHARE_SQL: &str = concat!(
    "SELECT ", institution_cols!(""),
    r#" FROM public."education_institution" WHERE "id" = $1::text LIMIT 1 FOR SHARE"#
);

pub const LIST_INSTITUTIONS_BY_OWNER_SQL: &str = concat!(
    "SELECT ", institution_cols!(""),
    r#" FROM public."education_institution" WHERE "ownerId" = $1::text ORDER BY "createdAt" DESC, "id" ASC"#
);

pub const INSERT_CLASS_SQL: &str = concat!(
    r#"INSERT INTO public."education_class" ("id", "institutionId", "name", "templateId", "description", "status", "createdBy", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'active', $6::text, clock_timestamp(), clock_timestamp()) RETURNING "#,
    class_cols!("")
);

pub const SELECT_CLASS_CLIENT_SQL: &str = concat!(
    "SELECT ", class_cols!(""),
    r#" FROM public."education_class" WHERE "id" = $1::text LIMIT 1"#
);

pub const SELECT_CLASS_FOR_SHARE_SQL: &str = concat!(
    "SELECT ", class_cols!(""),
    r#" FROM public."education_class" WHERE "id" = $1::text LIMIT 1 FOR SHARE"#
);

pub const LIST_CLASSES_BY_INSTITUTION_OWNER_SQL: &str = concat!(
    "SELECT ", class_cols!(""),
    r#" FROM public."education_class" WHERE "institutionId" = $1::text ORDER BY "createdAt" ASC, "id" ASC"#
);

pub const LIST_CLASSES_BY_INSTITUTION_MEMBER_SQL: &str = concat!(
    "SELECT ", class_cols!("c."),
    r#" FROM public."education_class" c "#,
    r#"JOIN public."education_class_member" m ON m."classId" = c."id" "#,
    r#"WHERE c."institutionId" = $1::text AND m."userId" = $2::text AND m."status" = 'active' "#,
    r#"ORDER BY c."createdAt" ASC, c."id" ASC"#
);

pub const LIST_MY_CLASSES_SQL: &str = concat!(
    "SELECT ", class_cols!("c."), r#", COALESCE(i."name", '')::text, m."role"::text "#,
    r#"FROM public."education_class_member" m "#,
    r#"JOIN public."education_class" c ON c."id" = m."classId" "#,
    r#"LEFT JOIN public."education_institution" i ON i."id" = c."institutionId" "#,
    r#"WHERE m."userId" = $1::text AND m."status" = 'active' "#,
    r#"ORDER BY m."joinedAt" ASC, m."id" ASC"#
);

pub const SELECT_CLASS_MEMBER_CLIENT_SQL: &str = concat!(
    "SELECT ", member_cols!(""),
    r#" FROM public."education_class_member" WHERE "classId" = $1::text AND "userId" = $2::text LIMIT 1"#
);

pub const SELECT_CLASS_MEMBER_FOR_SHARE_SQL: &str = concat!(
    "SELECT ", member_cols!(""),
    r#" FROM public."education_class_member" WHERE "classId" = $1::text AND "userId" = $2::text LIMIT 1 FOR SHARE"#
);

pub const LIST_CLASS_MEMBERS_SQL: &str = concat!(
    "SELECT ", member_cols!(""),
    r#" FROM public."education_class_member" WHERE "classId" = $1::text ORDER BY "joinedAt" ASC, "id" ASC"#
);

pub const LIST_ACTIVE_STUDENT_IDS_SQL: &str = r#"SELECT "userId"::text
FROM public."education_class_member"
WHERE "classId" = $1::text AND "role" = 'student' AND "status" = 'active'
ORDER BY "joinedAt" ASC, "id" ASC"#;

pub const INSERT_CLASS_INVITE_SQL: &str = concat!(
    r#"INSERT INTO public."education_class_invite" ("id", "classId", "role", "codeHash", "createdBy", "expiresAt", "maxUses", "usedCount", "revokedAt", "createdAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text::timestamptz, $7::int4, 0, NULL, clock_timestamp()) "#,
    r#"ON CONFLICT ("codeHash") DO NOTHING RETURNING "#,
    invite_view_cols!()
);

pub const LIST_CLASS_INVITES_SQL: &str = concat!(
    "SELECT ", invite_view_cols!(),
    r#" FROM public."education_class_invite" WHERE "classId" = $1::text ORDER BY "createdAt" DESC, "id" ASC"#
);

pub const REVOKE_CLASS_INVITE_SQL: &str = concat!(
    r#"UPDATE public."education_class_invite" SET "revokedAt" = COALESCE("revokedAt", clock_timestamp()) "#,
    r#"WHERE "classId" = $1::text AND "id" = $2::text RETURNING "#,
    invite_view_cols!()
);

pub const SELECT_INVITE_BY_HASH_SQL: &str = r#"SELECT
  "id"::text, "classId"::text, "role"::text,
  ("revokedAt" IS NOT NULL) AS "revoked",
  ("expiresAt" < clock_timestamp()) AS "expiredLt",
  "usedCount"::int4, "maxUses"::int4
FROM public."education_class_invite"
WHERE "codeHash" = $1::text
LIMIT 1"#;

pub const LOCK_INVITE_FOR_REDEEM_SQL: &str = r#"SELECT
  "id"::text, "classId"::text, "role"::text,
  ("revokedAt" IS NOT NULL) AS "revoked",
  ("expiresAt" <= clock_timestamp()) AS "expiredLe",
  "usedCount"::int4, "maxUses"::int4
FROM public."education_class_invite"
WHERE "id" = $1::text AND "classId" = $2::text AND "codeHash" = $3::text
LIMIT 1 FOR UPDATE"#;

pub const SELECT_ACTIVE_INSTITUTION_FOR_SHARE_SQL: &str = r#"SELECT "id"::text
FROM public."education_institution"
WHERE "id" = $1::text AND "status" = 'active'
LIMIT 1 FOR SHARE"#;

pub const UPSERT_REDEEM_CLASS_MEMBER_SQL: &str = concat!(
    r#"INSERT INTO public."education_class_member" ("id", "classId", "userId", "role", "status", "joinedAt", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, 'active', clock_timestamp(), clock_timestamp(), clock_timestamp()) "#,
    r#"ON CONFLICT ("classId", "userId") DO UPDATE SET "#,
    r#""role" = EXCLUDED."role", "status" = 'active', "#,
    r#""joinedAt" = GREATEST(clock_timestamp(), public."education_class_member"."joinedAt" + interval '1 millisecond'), "#,
    r#""updatedAt" = clock_timestamp() "#,
    r#"WHERE public."education_class_member"."status" = 'removed' RETURNING "#,
    member_cols!("")
);

pub const CONSUME_CLASS_INVITE_SQL: &str = r#"UPDATE public."education_class_invite"
SET "usedCount" = "usedCount" + 1
WHERE "id" = $1::text
  AND "classId" = $2::text
  AND "codeHash" = $3::text
  AND "revokedAt" IS NULL
  AND "expiresAt" > clock_timestamp()
  AND "usedCount" < "maxUses"
RETURNING "id"::text"#;

pub const SELECT_INSTITUTION_ENROLLMENT_SQL: &str = r#"SELECT
  COUNT(DISTINCT m."userId")::bigint AS "students",
  COUNT(m."id")::bigint AS "memberships",
  COALESCE((
    SELECT SUM(l."seats")::bigint
    FROM public."education_license_ledger" l
    WHERE l."institutionId" = i."id" AND l."status" = 'recorded'
  ), 0)::bigint AS "recordedSeats"
FROM public."education_institution" i
LEFT JOIN public."education_class" c
  ON c."institutionId" = i."id" AND c."status" = 'active'
LEFT JOIN public."education_class_member" m
  ON m."classId" = c."id" AND m."status" = 'active' AND m."role" = 'student'
WHERE i."id" = $1::text AND i."ownerId" = $2::text AND i."status" = 'active'
GROUP BY i."id""#;

pub const REMOVE_STUDENT_MEMBER_SQL: &str = concat!(
    r#"UPDATE public."education_class_member" SET "#,
    r#""status" = 'removed', "#,
    r#""joinedAt" = GREATEST(clock_timestamp(), "joinedAt" + interval '1 millisecond'), "#,
    r#""updatedAt" = clock_timestamp() "#,
    r#"WHERE "classId" = $1::text AND "id" = $2::text AND "userId" = $3::text "#,
    r#"AND "status" = 'active' AND "role" = 'student' "#,
    r#"AND date_trunc('milliseconds', "joinedAt") = $4::text::timestamptz RETURNING "#,
    member_cols!("")
);

// ── 2. `0143` 과제·제출·5축 루브릭 채점·수업 계획·이용권 장부 ────────────────────────────────────
pub const INSERT_ASSIGNMENT_SQL: &str = concat!(
    r#"INSERT INTO public."education_assignment" ("id", "classId", "title", "week", "lessonId", "dueDate", "notes", "status", "createdBy", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::int4, $5::text, $6::text, $7::text, 'open', $8::text, clock_timestamp(), clock_timestamp()) RETURNING "#,
    assignment_cols!()
);

pub const SELECT_ASSIGNMENT_CLIENT_SQL: &str = concat!(
    "SELECT ", assignment_cols!(),
    r#" FROM public."education_assignment" WHERE "id" = $1::text LIMIT 1"#
);

pub const SELECT_ASSIGNMENT_FOR_SHARE_SQL: &str = concat!(
    "SELECT ", assignment_cols!(),
    r#" FROM public."education_assignment" WHERE "id" = $1::text LIMIT 1 FOR SHARE"#
);

pub const LIST_ASSIGNMENTS_BY_CLASS_SQL: &str = concat!(
    "SELECT ", assignment_cols!(),
    r#" FROM public."education_assignment" WHERE "classId" = $1::text ORDER BY "week" ASC, "createdAt" ASC, "id" ASC"#
);

pub const LIST_OPEN_ASSIGNMENT_IDS_SQL: &str = r#"SELECT "id"::text
FROM public."education_assignment"
WHERE "classId" = $1::text AND "status" = 'open'
ORDER BY "week" ASC, "createdAt" ASC, "id" ASC"#;

pub const INSERT_ASSIGNED_SUBMISSION_SQL: &str = r#"INSERT INTO public."education_submission"
  ("id", "assignmentId", "studentId", "status", "contentRef", "submittedAt", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, 'assigned', '', NULL, clock_timestamp(), clock_timestamp())
ON CONFLICT ("assignmentId", "studentId") DO NOTHING"#;

pub const SELECT_SUBMISSION_REFS_CLIENT_SQL: &str = r#"SELECT s."assignmentId"::text, a."classId"::text
FROM public."education_submission" s
JOIN public."education_assignment" a ON a."id" = s."assignmentId"
WHERE s."id" = $1::text
LIMIT 1"#;

pub const SELECT_SUBMISSION_FOR_UPDATE_BY_PAIR_SQL: &str = concat!(
    "SELECT ", submission_cols!(""),
    r#" FROM public."education_submission" WHERE "assignmentId" = $1::text AND "studentId" = $2::text LIMIT 1 FOR UPDATE"#
);

pub const SELECT_SUBMISSION_FOR_UPDATE_BY_ID_SQL: &str = concat!(
    "SELECT ", submission_cols!(""),
    r#" FROM public."education_submission" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#
);

pub const INSERT_SUBMITTED_SUBMISSION_SQL: &str = concat!(
    r#"INSERT INTO public."education_submission" ("id", "assignmentId", "studentId", "status", "contentRef", "submittedAt", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, 'submitted', $4::text, clock_timestamp(), clock_timestamp(), clock_timestamp()) RETURNING "#,
    submission_cols!("")
);

pub const UPDATE_SUBMITTED_SUBMISSION_SQL: &str = concat!(
    r#"UPDATE public."education_submission" SET "#,
    r#""status" = $2::text, "contentRef" = $3::text, "submittedAt" = clock_timestamp(), "updatedAt" = clock_timestamp() "#,
    r#"WHERE "id" = $1::text RETURNING "#,
    submission_cols!("")
);

pub const UPDATE_SUBMISSION_STATUS_SQL: &str = concat!(
    r#"UPDATE public."education_submission" SET "status" = $2::text, "updatedAt" = clock_timestamp() "#,
    r#"WHERE "id" = $1::text RETURNING "#,
    submission_cols!("")
);

pub const LIST_SUBMISSIONS_WITH_GRADE_SQL: &str = concat!(
    "SELECT ", submission_cols!("s."), ", ", grade_cols!("g."),
    r#" FROM public."education_submission" s "#,
    r#"LEFT JOIN public."education_grade" g ON g."submissionId" = s."id" "#,
    r#"WHERE s."assignmentId" = $1::text AND ($2::bool OR s."studentId" = $3::text) "#,
    r#"ORDER BY s."createdAt" ASC, s."id" ASC"#
);

pub const SELECT_GRADE_BY_SUBMISSION_SQL: &str = concat!(
    "SELECT ", grade_cols!(""),
    r#" FROM public."education_grade" WHERE "submissionId" = $1::text LIMIT 1"#
);

pub const UPSERT_GRADE_SQL: &str = concat!(
    r#"INSERT INTO public."education_grade" ("id", "submissionId", "graderId", "scores", "totalScore", "grade", "feedback", "gradedAt", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::jsonb, $5::int4, $6::text, $7::text, clock_timestamp(), clock_timestamp(), clock_timestamp()) "#,
    r#"ON CONFLICT ("submissionId") DO UPDATE SET "#,
    r#""graderId" = EXCLUDED."graderId", "scores" = EXCLUDED."scores", "#,
    r#""totalScore" = EXCLUDED."totalScore", "grade" = EXCLUDED."grade", "#,
    r#""feedback" = EXCLUDED."feedback", "gradedAt" = clock_timestamp(), "updatedAt" = clock_timestamp() "#,
    "RETURNING ", grade_cols!("")
);

pub const SELECT_LESSON_PLAN_BY_CLASS_SQL: &str = concat!(
    "SELECT ", lesson_plan_cols!(),
    r#" FROM public."education_lesson_plan" WHERE "classId" = $1::text LIMIT 1"#
);

pub const UPSERT_LESSON_PLAN_SQL: &str = concat!(
    r#"INSERT INTO public."education_lesson_plan" ("id", "classId", "ownerId", "name", "templateId", "document", "revision", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, 1, clock_timestamp(), clock_timestamp()) "#,
    r#"ON CONFLICT ("classId") DO UPDATE SET "#,
    r#""ownerId" = EXCLUDED."ownerId", "name" = EXCLUDED."name", "templateId" = EXCLUDED."templateId", "#,
    r#""document" = EXCLUDED."document", "revision" = public."education_lesson_plan"."revision" + 1, "updatedAt" = clock_timestamp() "#,
    "RETURNING ", lesson_plan_cols!()
);

pub const INSERT_LICENSE_ENTRY_SQL: &str = concat!(
    r#"INSERT INTO public."education_license_ledger" ("id", "institutionId", "seats", "amountKrw", "currency", "status", "note", "recordedBy", "recordedAt", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::int4, $4::int4, 'KRW', 'recorded', $5::text, $6::text, clock_timestamp(), clock_timestamp(), clock_timestamp()) RETURNING "#,
    license_cols!()
);

pub const LIST_LICENSES_BY_INSTITUTION_SQL: &str = concat!(
    "SELECT ", license_cols!(),
    r#" FROM public."education_license_ledger" WHERE "institutionId" = $1::text ORDER BY "createdAt" DESC, "id" ASC"#
);

pub const SELECT_LICENSE_FOR_UPDATE_SQL: &str = concat!(
    "SELECT ", license_cols!(),
    r#" FROM public."education_license_ledger" WHERE "id" = $1::text AND "institutionId" = $2::text LIMIT 1 FOR UPDATE"#
);

pub const VOID_LICENSE_ENTRY_SQL: &str = concat!(
    r#"UPDATE public."education_license_ledger" SET "status" = 'voided', "updatedAt" = clock_timestamp() "#,
    r#"WHERE "id" = $1::text AND "institutionId" = $2::text AND "status" = 'recorded' RETURNING "#,
    license_cols!()
);

pub const LIST_ADMIN_LICENSES_SQL: &str = concat!(
    "SELECT ", license_cols!(),
    r#" FROM public."education_license_ledger" ORDER BY "createdAt" DESC, "id" ASC LIMIT $1::int8"#
);

// ── 3. `0148` LTI 1.3 핵심 SQL (`timestamptz`) ───────────────────────────────────────────────────
pub const SELECT_LTI_PLATFORM_BY_KEY_SQL: &str = concat!(
    r#"SELECT "id"::text, "institutionId"::text, "name"::text, "issuer"::text, "clientId"::text, "#,
    r#""authLoginUrl"::text, "authTokenUrl"::text, "keySetUrl"::text, "deploymentId"::text, "status"::text, "createdBy"::text, "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_lti_platform" WHERE "issuer" = $1::text AND "clientId" = $2::text AND "deploymentId" = $3::text LIMIT 1"#
);

pub const SELECT_LTI_CONTEXT_SQL: &str = concat!(
    r#"SELECT "id"::text, "platformId"::text, "contextId"::text, "classId"::text, "title"::text, "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_lti_context" WHERE "platformId" = $1::text AND "contextId" = $2::text LIMIT 1"#
);

pub const SELECT_LTI_RESOURCE_LINK_SQL: &str = concat!(
    r#"SELECT "id"::text, "platformId"::text, "resourceLinkId"::text, "assignmentId"::text, "title"::text, "lineitemUrl"::text, "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_lti_resource_link" WHERE "platformId" = $1::text AND "resourceLinkId" = $2::text LIMIT 1"#
);

pub const INSERT_LTI_LAUNCH_SQL: &str = concat!(
    r#"INSERT INTO public."education_lti_launch" ("id", "platformId", "deploymentId", "messageType", "userId", "ltiSub", "contextId", "resourceLinkId", "roles", "lineitemUrl", "targetLinkUri", "deepLinkReturnUrl", "deepLinkData", "createdAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::text, $12::text, $13::text, clock_timestamp()) "#,
    r#"RETURNING "id"::text, "#, ts_utc!(r#""createdAt""#)
);

// ── 4. `0149`·`0151` Canvas 연동·피드백·루브릭 매핑 핵심 SQL (`timestamptz`) ───────────────────────
pub const SELECT_CANVAS_CONNECTION_VIEW_SQL: &str = concat!(
    r#"SELECT "institutionId"::text, "canvasBaseUrl"::text, "status"::text, "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_canvas_connection" WHERE "institutionId" = $1::text LIMIT 1"#
);

pub const SELECT_CANVAS_SENT_DELIVERY_SQL: &str = concat!(
    r#"SELECT "id"::text, "gradeId"::text, "submissionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "#,
    r#""canvasUserId"::text, "status"::text, "canvasCommentId"::text, "errorMessage"::text, "#,
    ts_utc!(r#""attemptedAt""#), ", ", ts_utc!(r#""sentAt""#), ", ", ts_utc!(r#""createdAt""#),
    r#" FROM public."education_canvas_feedback_delivery" WHERE "gradeId" = $1::text AND "feedbackHash" = $2::text AND "status" = 'sent' LIMIT 1"#
);

pub const LIST_CANVAS_RUBRIC_MAPPINGS_SQL: &str = concat!(
    r#"SELECT "id"::text, "institutionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "#,
    r#""axis"::text, "criterionId"::text, "pointsPossible"::real, "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_canvas_rubric_mapping" "#,
    r#"WHERE "institutionId" = $1::text AND "canvasCourseId" = $2::text AND "canvasAssignmentId" = $3::text "#,
    r#"ORDER BY "axis" ASC"#
);

// ── 5. `0150` 포트폴리오 내보내기 핵심 SQL (`timestamptz`, 목록 뷰는 `fileBytes` 제외) ─────────────
pub const SELECT_PORTFOLIO_EXPORT_VIEW_SQL: &str = concat!(
    r#"SELECT "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text, "#,
    r#""assignmentIds"::jsonb, "fromWeek"::int4, "toWeek"::int4, "status"::text, "#,
    r#""fileSha256"::text, "fileSizeBytes"::int4, "error"::text, "#,
    ts_utc!(r#""expiresAt""#), ", ", ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_portfolio_export" WHERE "id" = $1::text LIMIT 1"#
);

pub const LIST_PORTFOLIO_EXPORTS_BY_CLASS_SQL: &str = concat!(
    r#"SELECT "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text, "#,
    r#""assignmentIds"::jsonb, "fromWeek"::int4, "toWeek"::int4, "status"::text, "#,
    r#""fileSha256"::text, "fileSizeBytes"::int4, "error"::text, "#,
    ts_utc!(r#""expiresAt""#), ", ", ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#),
    r#" FROM public."education_portfolio_export" WHERE "classId" = $1::text ORDER BY "createdAt" DESC, "id" ASC"#
);

// ── 6. `0163` 교실 선택 대화 공유 핵심 SQL (`timestamptz`, `joinedAt` 마이크로초 보존) ─────────────
pub const SELECT_CLASS_STUDENT_MEMBERSHIP_PRECISE_FOR_SHARE_SQL: &str = r#"SELECT m."id"::text, m."joinedAt"::text
FROM public."education_class_member" m
JOIN public."education_class" c ON c."id" = m."classId"
JOIN public."education_institution" i ON i."id" = c."institutionId"
WHERE m."classId" = $1::text AND m."userId" = $2::text
  AND m."status" = 'active' AND m."role" = 'student'
  AND c."status" = 'active' AND i."status" = 'active'
LIMIT 1 FOR SHARE"#;

pub const INSERT_CONVERSATION_SHARE_SQL: &str = concat!(
    r#"INSERT INTO public."education_conversation_share" ("id", "classId", "studentId", "studentMembershipId", "membershipJoinedAt", "requestId", "requestDigest", "title", "messages", "status", "revision", "consentVersion", "consentedAt", "createdAt", "updatedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text::timestamptz, $6::text, $7::text, $8::text, $9::jsonb, 'pending', 1, $10::int4, clock_timestamp(), clock_timestamp(), clock_timestamp()) "#,
    r#"ON CONFLICT ("classId", "studentId", "requestId") DO NOTHING RETURNING "id"::text, "#,
    ts_utc!(r#""createdAt""#)
);

pub const REVOKE_CONVERSATION_SHARE_SQL: &str = concat!(
    r#"UPDATE public."education_conversation_share" SET "#,
    r#""status" = 'revoked', "revokedAt" = clock_timestamp(), "updatedAt" = clock_timestamp(), "#,
    r#""title" = '철회한 대화', "messages" = '[]'::jsonb, "requestDigest" = NULL, "#,
    r#""reviewReason" = '', "reviewedBy" = NULL, "reviewedAt" = NULL, "revision" = "revision" + 1 "#,
    r#"WHERE "id" = $1::text AND "classId" = $2::text AND "studentId" = $3::text AND "status" <> 'revoked' "#,
    r#"RETURNING "id"::text, "status"::text, "revision"::int4, "#,
    ts_utc!(r#""revokedAt""#), ", ", ts_utc!(r#""updatedAt""#)
);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::education::{
        assert_lock_free_read_sql, assert_no_naive_timestamp_sql, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn all_education_sql_has_zero_ddl_and_uses_timestamptz_only() {
        let all: &[(&str, usize)] = &[
            (SELECT_ACTIVE_STAFF_CLIENT_SQL, 1),
            (SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, 1),
            (INSERT_INSTITUTION_SQL, 6),
            (SELECT_INSTITUTION_CLIENT_SQL, 1),
            (SELECT_INSTITUTION_FOR_SHARE_SQL, 1),
            (LIST_INSTITUTIONS_BY_OWNER_SQL, 1),
            (INSERT_CLASS_SQL, 6),
            (SELECT_CLASS_CLIENT_SQL, 1),
            (SELECT_CLASS_FOR_SHARE_SQL, 1),
            (LIST_CLASSES_BY_INSTITUTION_OWNER_SQL, 1),
            (LIST_CLASSES_BY_INSTITUTION_MEMBER_SQL, 2),
            (LIST_MY_CLASSES_SQL, 1),
            (SELECT_CLASS_MEMBER_CLIENT_SQL, 2),
            (SELECT_CLASS_MEMBER_FOR_SHARE_SQL, 2),
            (LIST_CLASS_MEMBERS_SQL, 1),
            (LIST_ACTIVE_STUDENT_IDS_SQL, 1),
            (INSERT_CLASS_INVITE_SQL, 7),
            (LIST_CLASS_INVITES_SQL, 1),
            (REVOKE_CLASS_INVITE_SQL, 2),
            (SELECT_INVITE_BY_HASH_SQL, 1),
            (LOCK_INVITE_FOR_REDEEM_SQL, 3),
            (SELECT_ACTIVE_INSTITUTION_FOR_SHARE_SQL, 1),
            (UPSERT_REDEEM_CLASS_MEMBER_SQL, 4),
            (CONSUME_CLASS_INVITE_SQL, 3),
            (SELECT_INSTITUTION_ENROLLMENT_SQL, 2),
            (REMOVE_STUDENT_MEMBER_SQL, 4),
            (INSERT_ASSIGNMENT_SQL, 8),
            (SELECT_ASSIGNMENT_CLIENT_SQL, 1),
            (SELECT_ASSIGNMENT_FOR_SHARE_SQL, 1),
            (LIST_ASSIGNMENTS_BY_CLASS_SQL, 1),
            (LIST_OPEN_ASSIGNMENT_IDS_SQL, 1),
            (INSERT_ASSIGNED_SUBMISSION_SQL, 3),
            (SELECT_SUBMISSION_REFS_CLIENT_SQL, 1),
            (SELECT_SUBMISSION_FOR_UPDATE_BY_PAIR_SQL, 2),
            (SELECT_SUBMISSION_FOR_UPDATE_BY_ID_SQL, 1),
            (INSERT_SUBMITTED_SUBMISSION_SQL, 4),
            (UPDATE_SUBMITTED_SUBMISSION_SQL, 3),
            (UPDATE_SUBMISSION_STATUS_SQL, 2),
            (LIST_SUBMISSIONS_WITH_GRADE_SQL, 3),
            (SELECT_GRADE_BY_SUBMISSION_SQL, 1),
            (UPSERT_GRADE_SQL, 7),
            (SELECT_LESSON_PLAN_BY_CLASS_SQL, 1),
            (UPSERT_LESSON_PLAN_SQL, 6),
            (INSERT_LICENSE_ENTRY_SQL, 6),
            (LIST_LICENSES_BY_INSTITUTION_SQL, 1),
            (SELECT_LICENSE_FOR_UPDATE_SQL, 2),
            (VOID_LICENSE_ENTRY_SQL, 2),
            (LIST_ADMIN_LICENSES_SQL, 1),
            (SELECT_LTI_PLATFORM_BY_KEY_SQL, 3),
            (SELECT_LTI_CONTEXT_SQL, 2),
            (SELECT_LTI_RESOURCE_LINK_SQL, 2),
            (INSERT_LTI_LAUNCH_SQL, 13),
            (SELECT_CANVAS_CONNECTION_VIEW_SQL, 1),
            (SELECT_CANVAS_SENT_DELIVERY_SQL, 2),
            (LIST_CANVAS_RUBRIC_MAPPINGS_SQL, 3),
            (SELECT_PORTFOLIO_EXPORT_VIEW_SQL, 1),
            (LIST_PORTFOLIO_EXPORTS_BY_CLASS_SQL, 1),
            (SELECT_CLASS_STUDENT_MEMBERSHIP_PRECISE_FOR_SHARE_SQL, 2),
            (INSERT_CONVERSATION_SHARE_SQL, 10),
            (REVOKE_CONVERSATION_SHARE_SQL, 3),
        ];
        for (sql_text, count) in all {
            assert_no_runtime_ddl(sql_text);
            assert_no_naive_timestamp_sql(sql_text);
            assert_sequential_placeholders(sql_text, *count);
        }

        let read_only = [
            SELECT_ACTIVE_STAFF_CLIENT_SQL,
            SELECT_INSTITUTION_CLIENT_SQL,
            LIST_INSTITUTIONS_BY_OWNER_SQL,
            SELECT_CLASS_CLIENT_SQL,
            LIST_CLASSES_BY_INSTITUTION_OWNER_SQL,
            LIST_CLASSES_BY_INSTITUTION_MEMBER_SQL,
            LIST_MY_CLASSES_SQL,
            SELECT_CLASS_MEMBER_CLIENT_SQL,
            LIST_CLASS_MEMBERS_SQL,
            LIST_ACTIVE_STUDENT_IDS_SQL,
            LIST_CLASS_INVITES_SQL,
            SELECT_INVITE_BY_HASH_SQL,
            SELECT_INSTITUTION_ENROLLMENT_SQL,
            SELECT_ASSIGNMENT_CLIENT_SQL,
            LIST_ASSIGNMENTS_BY_CLASS_SQL,
            LIST_OPEN_ASSIGNMENT_IDS_SQL,
            SELECT_SUBMISSION_REFS_CLIENT_SQL,
            LIST_SUBMISSIONS_WITH_GRADE_SQL,
            SELECT_GRADE_BY_SUBMISSION_SQL,
            SELECT_LESSON_PLAN_BY_CLASS_SQL,
            LIST_LICENSES_BY_INSTITUTION_SQL,
            LIST_ADMIN_LICENSES_SQL,
            SELECT_LTI_PLATFORM_BY_KEY_SQL,
            SELECT_LTI_CONTEXT_SQL,
            SELECT_LTI_RESOURCE_LINK_SQL,
            SELECT_CANVAS_CONNECTION_VIEW_SQL,
            SELECT_CANVAS_SENT_DELIVERY_SQL,
            LIST_CANVAS_RUBRIC_MAPPINGS_SQL,
            SELECT_PORTFOLIO_EXPORT_VIEW_SQL,
            LIST_PORTFOLIO_EXPORTS_BY_CLASS_SQL,
        ];
        for sql_text in read_only {
            assert_lock_free_read_sql(sql_text);
        }

        assert!(CONSUME_CLASS_INVITE_SQL.contains(r#""usedCount" < "maxUses""#));
        assert!(!LIST_CLASS_INVITES_SQL.contains("codeHash"));
        assert!(!INSERT_CLASS_INVITE_SQL.split("RETURNING").nth(1).unwrap().contains("codeHash"));
        assert!(!SELECT_PORTFOLIO_EXPORT_VIEW_SQL.contains("fileBytes"));
        assert!(!SELECT_CANVAS_CONNECTION_VIEW_SQL.contains("apiTokenEncrypted"));
        assert!(SELECT_CLASS_STUDENT_MEMBERSHIP_PRECISE_FOR_SHARE_SQL.contains(r#""joinedAt"::text"#));
    }
}

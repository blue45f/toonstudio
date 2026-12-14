// 커뮤니티 스키마는 배포 마이그레이션이 준비하고 런타임은 읽기 전용으로 정합성만 확인한다.
import { dbPool } from "../../platform/database";
import { isDatabaseAvailabilityError } from "../../platform/http/database-availability";
import {
  capabilityUnavailableException,
  DATABASE_UNAVAILABLE_CODE,
  DEFAULT_SERVICE_RETRY_AFTER_SECONDS,
} from "../../platform/http/service-availability";

const VERIFY_COMMUNITY_SCHEMA_SQL = `
  WITH
    creator_work_access AS (
      SELECT
        "id", "userId", "titleId", "title", "description", "cover", "tags", "format",
        "pages", "doc", "status", "hidden", "views", "revision", "seriesId", "episodeNo",
        "challengeId", "remixFromId", "createdAt", "updatedAt"
      FROM "creator_work"
      LIMIT 0
    ),
    creator_work_revision_access AS (
      SELECT "workId", "revision", "snapshot", "restoredFromRevision", "createdAt"
      FROM "creator_work_revision"
      LIMIT 0
    ),
    creator_series_access AS (
      SELECT
        "id", "userId", "author", "avatar", "title", "description", "cover", "tags",
        "status", "showcaseEnabled", "hidden", "createdAt", "updatedAt"
      FROM "creator_series"
      LIMIT 0
    ),
    creator_challenge_access AS (
      SELECT "id", "slug", "title", "theme", "startsAt", "endsAt", "createdAt"
      FROM "creator_challenge"
      LIMIT 0
    ),
    creator_follow_access AS (
      SELECT "followerId", "creatorId", "createdAt"
      FROM "creator_follow"
      LIMIT 0
    ),
    normalized_check_constraints AS (
      SELECT
        constraint_row.conrelid AS "relationId",
        constraint_row.conname AS "constraintName",
        constraint_row.convalidated AS "validated",
        regexp_replace(
          replace(
            lower(pg_get_expr(constraint_row.conbin, constraint_row.conrelid)),
            '::text',
            ''
          ),
          '[[:space:]"()]',
          '',
          'g'
        ) AS "expression"
      FROM pg_constraint AS constraint_row
      WHERE constraint_row.contype = 'c'
        AND constraint_row.conrelid IN (
          'creator_work'::regclass,
          'creator_work_revision'::regclass
        )
    )
  SELECT (
    (SELECT count(*) FROM creator_work_access) = 0
    AND (SELECT count(*) FROM creator_work_revision_access) = 0
    AND (SELECT count(*) FROM creator_series_access) = 0
    AND (SELECT count(*) FROM creator_challenge_access) = 0
    AND (SELECT count(*) FROM creator_follow_access) = 0
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      LEFT JOIN pg_attrdef AS default_row
        ON default_row.adrelid = attribute_row.attrelid
       AND default_row.adnum = attribute_row.attnum
      WHERE attribute_row.attrelid = 'creator_work'::regclass
        AND attribute_row.attname = 'revision'
        AND NOT attribute_row.attisdropped
        AND attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod) = 'integer'
        AND pg_get_expr(default_row.adbin, default_row.adrelid) IN ('1', '1::integer')
    )
    AND EXISTS (
      SELECT 1 FROM normalized_check_constraints
      WHERE "relationId" = 'creator_work'::regclass
        AND "constraintName" = 'creator_work_revision_value_positive_check'
        AND "validated"
        AND "expression" = 'revision>=1'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      WHERE attribute_row.attrelid = 'creator_work_revision'::regclass
        AND attribute_row.attname = 'workId'
        AND NOT attribute_row.attisdropped
        AND attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod) = 'text'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      WHERE attribute_row.attrelid = 'creator_work_revision'::regclass
        AND attribute_row.attname = 'revision'
        AND NOT attribute_row.attisdropped
        AND attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod) = 'integer'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      WHERE attribute_row.attrelid = 'creator_work_revision'::regclass
        AND attribute_row.attname = 'snapshot'
        AND NOT attribute_row.attisdropped
        AND attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod) = 'jsonb'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      WHERE attribute_row.attrelid = 'creator_work_revision'::regclass
        AND attribute_row.attname = 'restoredFromRevision'
        AND NOT attribute_row.attisdropped
        AND NOT attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod) = 'integer'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_attribute AS attribute_row
      LEFT JOIN pg_attrdef AS default_row
        ON default_row.adrelid = attribute_row.attrelid
       AND default_row.adnum = attribute_row.attnum
      WHERE attribute_row.attrelid = 'creator_work_revision'::regclass
        AND attribute_row.attname = 'createdAt'
        AND NOT attribute_row.attisdropped
        AND attribute_row.attnotnull
        AND format_type(attribute_row.atttypid, attribute_row.atttypmod)
          = 'timestamp with time zone'
        AND lower(pg_get_expr(default_row.adbin, default_row.adrelid))
          IN ('current_timestamp', 'now()')
    )
    AND EXISTS (
      SELECT 1 FROM normalized_check_constraints
      WHERE "relationId" = 'creator_work_revision'::regclass
        AND "constraintName" = 'creator_work_revision_positive_check'
        AND "validated"
        AND "expression" = 'revision>=1'
    )
    AND EXISTS (
      SELECT 1 FROM normalized_check_constraints
      WHERE "relationId" = 'creator_work_revision'::regclass
        AND "constraintName" = 'creator_work_revision_restored_from_positive_check'
        AND "validated"
        AND "expression" = 'restoredfromrevisionisnullorrestoredfromrevision>=1'
    )
    AND EXISTS (
      SELECT 1 FROM normalized_check_constraints
      WHERE "relationId" = 'creator_work_revision'::regclass
        AND "constraintName" = 'creator_work_revision_snapshot_object_check'
        AND "validated"
        AND "expression" = 'jsonb_typeofsnapshot=''object'''
    )
    AND EXISTS (
      SELECT 1
      FROM pg_constraint AS constraint_row
      WHERE constraint_row.conrelid = 'creator_work_revision'::regclass
        AND constraint_row.contype = 'p'
        AND constraint_row.convalidated
        AND (
          SELECT array_agg(attribute_row.attname ORDER BY key_row.ordinality)
          FROM unnest(constraint_row.conkey) WITH ORDINALITY AS key_row(attnum, ordinality)
          JOIN pg_attribute AS attribute_row
            ON attribute_row.attrelid = constraint_row.conrelid
           AND attribute_row.attnum = key_row.attnum
        ) = ARRAY['workId', 'revision']::name[]
    )
    AND EXISTS (
      SELECT 1
      FROM pg_constraint AS constraint_row
      WHERE constraint_row.conrelid = 'creator_work_revision'::regclass
        AND constraint_row.confrelid = 'creator_work'::regclass
        AND constraint_row.contype = 'f'
        AND constraint_row.convalidated
        AND constraint_row.confdeltype = 'c'
        AND (
          SELECT array_agg(attribute_row.attname ORDER BY key_row.ordinality)
          FROM unnest(constraint_row.conkey) WITH ORDINALITY AS key_row(attnum, ordinality)
          JOIN pg_attribute AS attribute_row
            ON attribute_row.attrelid = constraint_row.conrelid
           AND attribute_row.attnum = key_row.attnum
        ) = ARRAY['workId']::name[]
        AND (
          SELECT array_agg(attribute_row.attname ORDER BY key_row.ordinality)
          FROM unnest(constraint_row.confkey) WITH ORDINALITY AS key_row(attnum, ordinality)
          JOIN pg_attribute AS attribute_row
            ON attribute_row.attrelid = constraint_row.confrelid
           AND attribute_row.attnum = key_row.attnum
        ) = ARRAY['id']::name[]
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "creator_work" AS work
      WHERE NOT EXISTS (
        SELECT 1
        FROM "creator_work_revision" AS work_revision
        WHERE work_revision."workId" = work."id"
          AND work_revision."revision" = work."revision"
      )
    )
  ) AS "ready";
`;

const COMMUNITY_SCHEMA_RETRY_BACKOFF_MS = DEFAULT_SERVICE_RETRY_AFTER_SECONDS * 1_000;

type CommunitySchemaFailureKind = "database" | "schema";

interface CommunitySchemaFailure {
  readonly kind: CommunitySchemaFailureKind;
  readonly retryAt: number;
}

let communitySchemaReady = false;
let communitySchemaEnsurePromise: Promise<boolean> | null = null;
let communitySchemaFailure: CommunitySchemaFailure | null = null;

async function verifyCreatorCommunitySchema(): Promise<boolean> {
  // 인덱스는 배포 마이그레이션이 검증한다. 요청 경로에서는 현재 읽기·쓰기에 필요한
  // 스키마와 revision 무결성만 확인하며, 런타임 DB 역할에 DDL 권한을 요구하지 않는다.
  const result = await dbPool.query<{ ready: boolean }>(VERIFY_COMMUNITY_SCHEMA_SQL);
  return result.rows[0]?.ready === true;
}

function incompleteCommunitySchemaError(): Error & { code: string } {
  return Object.assign(
    new Error("창작 커뮤니티 스키마가 준비되지 않았습니다. 정본 DB 마이그레이션을 먼저 적용하세요."),
    { code: "CREATOR_COMMUNITY_SCHEMA_INCOMPLETE" }
  );
}

async function ensureCreatorCommunitySchemaUncached(): Promise<boolean> {
  try {
    if (!(await verifyCreatorCommunitySchema())) {
      throw incompleteCommunitySchemaError();
    }

    communitySchemaReady = true;
    communitySchemaFailure = null;
    return true;
  } catch (error) {
    const e = error as { code?: string; message?: string };
    const databaseUnavailable = isDatabaseAvailabilityError(error);
    communitySchemaFailure = {
      kind: databaseUnavailable ? "database" : "schema",
      retryAt: databaseUnavailable ? Date.now() + COMMUNITY_SCHEMA_RETRY_BACKOFF_MS : 0,
    };
    console.error(
      `[creator_community] ensure schema failed (code=${e?.code ?? "?"}): ${e?.message ?? error}`
    );
    return false;
  }
}

export async function ensureCreatorCommunitySchema(): Promise<boolean> {
  if (communitySchemaReady) return true;
  if (
    communitySchemaFailure?.kind === "database"
    && Date.now() < communitySchemaFailure.retryAt
  ) {
    return false;
  }
  if (communitySchemaEnsurePromise) return communitySchemaEnsurePromise;

  communitySchemaEnsurePromise = ensureCreatorCommunitySchemaUncached().finally(() => {
    communitySchemaEnsurePromise = null;
  });
  return communitySchemaEnsurePromise;
}

export async function ensureCreatorCommunitySchemaForCapability(
  capability: string,
): Promise<boolean> {
  const ready = await ensureCreatorCommunitySchema();
  if (ready) return true;
  if (communitySchemaFailure?.kind !== "database") return false;
  const remainingSeconds = Math.max(
    1,
    Math.ceil((communitySchemaFailure.retryAt - Date.now()) / 1_000),
  );
  throw capabilityUnavailableException(capability, {
    code: DATABASE_UNAVAILABLE_CODE,
    retryAfterSeconds: remainingSeconds,
  });
}

export async function requireCreatorCommunitySchema(
  capability: string,
): Promise<void> {
  if (await ensureCreatorCommunitySchemaForCapability(capability)) return;
  throw capabilityUnavailableException(capability, {
    code: "SCHEMA_NOT_READY",
  });
}

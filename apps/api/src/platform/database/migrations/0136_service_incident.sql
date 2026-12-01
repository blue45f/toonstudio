-- 서비스 장애 기록: 장애 감지·알림이 여는 장애를 DB에 남긴다.
-- Additive only: 새 테이블과 인덱스만 만든다. 기존 값·제약 변경 없음.
-- 롤백: DROP TABLE IF EXISTS "service_incident"; (장애 기록만 사라진다.)

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "service_incident" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL,
  "severity" text NOT NULL CHECK ("severity" IN ('critical', 'major', 'minor')),
  "status" text NOT NULL CHECK ("status" IN ('open', 'acknowledged', 'resolved')),
  "title" text NOT NULL,
  "detail" text NOT NULL DEFAULT '',
  "failed_capabilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "started_at" timestamptz NOT NULL,
  "resolved_at" timestamptz,
  "acknowledged_at" timestamptz,
  "acknowledged_by" text,
  "last_alert_at" timestamptz,
  "alert_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "service_incident_status_started"
  ON "service_incident" ("status", "started_at");

CREATE INDEX IF NOT EXISTS "service_incident_kind_status"
  ON "service_incident" ("kind", "status");

COMMIT;

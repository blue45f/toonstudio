-- Migration 0170: admit toonstudio-standard license in marketplace resources and report evidence.
--
-- @toonstudio/contracts and the web publisher allow `toonstudio-standard` alongside
-- `toonspectrum-standard`, `cc0-1.0`, `cc-by-4.0`, and `cc-by-nc-4.0`, but the
-- PostgreSQL CHECK constraints still only accepted the original four values.
-- This additive, idempotent migration widens the allowed license set without
-- tightening any existing invariant or modifying existing rows.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public."creator_marketplace_resource"
  DROP CONSTRAINT IF EXISTS "creator_marketplace_resource_license_check_expanded";

ALTER TABLE public."creator_marketplace_resource"
  ADD CONSTRAINT "creator_marketplace_resource_license_check_expanded"
  CHECK ("license" IN (
    'toonstudio-standard',
    'toonspectrum-standard',
    'cc0-1.0',
    'cc-by-4.0',
    'cc-by-nc-4.0'
  )) NOT VALID;

ALTER TABLE public."creator_marketplace_resource"
  VALIDATE CONSTRAINT "creator_marketplace_resource_license_check_expanded";

ALTER TABLE public."creator_marketplace_resource"
  DROP CONSTRAINT IF EXISTS "creator_marketplace_resource_license_check";

ALTER TABLE public."creator_marketplace_resource"
  RENAME CONSTRAINT "creator_marketplace_resource_license_check_expanded"
  TO "creator_marketplace_resource_license_check";

ALTER TABLE public."creator_marketplace_resource_report"
  DROP CONSTRAINT IF EXISTS "creator_marketplace_resource_report_evidence_check_expanded";

ALTER TABLE public."creator_marketplace_resource_report"
  ADD CONSTRAINT "creator_marketplace_resource_report_evidence_check_expanded"
  CHECK ((
    jsonb_typeof("evidence") = 'object'
    AND "evidence"->>'resourceId' = "resourceSnapshotId"
    AND ("resourceId" IS NULL OR "evidence"->>'resourceId' = "resourceId")
    AND "evidence"->>'manifestHash' ~ '^[0-9a-f]{64}$'
    AND ("evidence"->>'manifestByteSize')::integer BETWEEN 1 AND 65536
    AND "evidence"->>'kind' IN (
      'asset',
      'brush',
      'filter',
      'palette',
      'template',
      '3d-preset',
      '3d-asset'
    )
    AND "evidence"->>'license' IN (
      'toonstudio-standard',
      'toonspectrum-standard',
      'cc0-1.0',
      'cc-by-4.0',
      'cc-by-nc-4.0'
    )
    AND (
      (
        "evidence"->>'schemaVersion' = '1'
        AND "packageReportEpoch" IS NULL
      )
      OR (
        "evidence"->>'schemaVersion' = '2'
        AND "packagePublisherIdSnapshot" IS NOT NULL
        AND "packageIdSnapshot" IS NOT NULL
        AND "packageModerationRevision" IS NOT NULL
        AND "packageReportEpoch" IS NULL
        AND "evidence"->>'publisherId' = "packagePublisherIdSnapshot"
        AND "evidence"->>'packageId' = "packageIdSnapshot"
        AND ("evidence"->>'packageModerationRevision')::integer = "packageModerationRevision"
      )
      OR (
        "evidence"->>'schemaVersion' = '3'
        AND "packagePublisherIdSnapshot" IS NOT NULL
        AND "packageIdSnapshot" IS NOT NULL
        AND "packageModerationRevision" IS NOT NULL
        AND "packageReportEpoch" IS NOT NULL
        AND "evidence"->>'publisherId' = "packagePublisherIdSnapshot"
        AND "evidence"->>'packageId' = "packageIdSnapshot"
        AND ("evidence"->>'packageModerationRevision')::integer = "packageModerationRevision"
        AND ("evidence"->>'packageReportEpoch')::integer = "packageReportEpoch"
      )
    )
  ) IS TRUE) NOT VALID;

ALTER TABLE public."creator_marketplace_resource_report"
  VALIDATE CONSTRAINT "creator_marketplace_resource_report_evidence_check_expanded";

ALTER TABLE public."creator_marketplace_resource_report"
  DROP CONSTRAINT IF EXISTS "creator_marketplace_resource_report_evidence_check";

ALTER TABLE public."creator_marketplace_resource_report"
  RENAME CONSTRAINT "creator_marketplace_resource_report_evidence_check_expanded"
  TO "creator_marketplace_resource_report_evidence_check";

COMMIT;

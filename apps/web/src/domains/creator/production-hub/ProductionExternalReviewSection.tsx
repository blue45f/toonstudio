/**
 * 외부 검수 링크 3단계 마법사 연결 래퍼.
 *
 * ProductionReviewSurface에서 지연 로드되어 제출본 목록을 매핑하고,
 * 외부 검수 접근 레코드(`external-review-access`)를 생성해 공유 URL을 돌려준다.
 */
import type {
  ExternalReviewAccess,
  ProductionProjectAggregate,
} from "@toonstudio/contracts/production";
import { useMemo } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ProductionClientCommand } from "./production-api";
import {
  ProductionExternalReviewWizard,
  type ExternalReviewPermissionPreset,
  type ExternalReviewWizardInput,
  type ExternalReviewWizardSubmission,
} from "./ProductionExternalReviewWizard";

const DAY_MS = 24 * 60 * 60 * 1000;

async function sha256Hex(value: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const encoded = new TextEncoder().encode(value);
    const buffer = await globalThis.crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(buffer))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  return `local-digest-${value.slice(0, 32)}`;
}

function permissionsForPreset(
  preset: ExternalReviewPermissionPreset,
  allowDownload: boolean,
): ExternalReviewAccess["permissions"] {
  const base: ExternalReviewAccess["permissions"] =
    preset === "approver"
      ? ["view", "comment", "approve"]
      : preset === "commenter"
        ? ["view", "comment"]
        : ["view"];
  return allowDownload ? [...base, "download"] : base;
}

export interface ProductionExternalReviewSectionProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canManage: boolean;
  readonly viewerAssignmentIds?: readonly string[];
}

export function ProductionExternalReviewSection({
  aggregate,
  execute,
  canManage,
  viewerAssignmentIds,
}: ProductionExternalReviewSectionProps) {
  const bt = useBilingual("ProductionReviewSurface");

  const submissions = useMemo<readonly ExternalReviewWizardSubmission[]>(() => {
    const deliverableById = new Map(
      aggregate.deliverables.map((entry) => [entry.id, entry] as const),
    );
    return aggregate.submissions.map((submission, index) => {
      const deliverable = deliverableById.get(submission.deliverableId);
      const label = deliverable?.type
        ? `${deliverable.type} · ${submission.id.slice(0, 8)}`
        : `${bt("제출본", "Submission")} ${index + 1} (${submission.id.slice(0, 8)})`;
      return { id: submission.id, label };
    });
  }, [aggregate.deliverables, aggregate.submissions, bt]);

  const handleCreate = async (input: ExternalReviewWizardInput): Promise<string> => {
    if (!canManage) {
      throw new Error(
        bt(
          "외부 검수 링크는 관리자 권한이 있어야 만들 수 있어요.",
          "Admin or owner access is required to create an external review link.",
        ),
      );
    }
    const creatorAssignmentId =
      viewerAssignmentIds?.[0]
      ?? aggregate.assignments.find((entry) => entry.status === "active")?.id
      ?? aggregate.assignments[0]?.id;
    if (!creatorAssignmentId) {
      throw new Error(
        bt("링크를 발급할 프로젝트 배정 정보를 찾지 못했어요.", "Could not find a project assignment for issuing the link."),
      );
    }
    const rawToken = `${globalThis.crypto?.randomUUID?.() ?? Date.now()}${globalThis.crypto?.randomUUID?.() ?? "token"}`.replaceAll("-", "");
    const reviewId = `external-review-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
    const tokenDigest = await sha256Hex(rawToken);
    const scope =
      aggregate.deliverables.find((entry) => entry.currentSubmissionId === input.submissionId)?.scope
      ?? { kind: "project" as const, id: aggregate.projectId, ancestors: [] };
    const access: ExternalReviewAccess = {
      id: reviewId,
      projectId: aggregate.projectId,
      scope,
      label: input.label,
      tokenDigest,
      submissionIds: [input.submissionId],
      permissions: permissionsForPreset(input.permission, input.allowDownload),
      watermark: true,
      expiresAt: new Date(Date.now() + input.expiresInDays * DAY_MS).toISOString(),
      status: "active",
      createdByAssignmentId: creatorAssignmentId,
      createdAt: new Date().toISOString(),
      lastAccessedAt: null,
      responses: [],
    };
    await execute(
      { type: "upsert-operations-record", record: { kind: "external-review-access", value: access } },
      bt("외부 검수 링크를 만들었어요.", "Created external review link."),
    );
    return `${globalThis.location?.origin ?? ""}/production/review/${encodeURIComponent(aggregate.projectId)}/${encodeURIComponent(reviewId)}?token=${encodeURIComponent(rawToken)}`;
  };

  return (
    <ProductionExternalReviewWizard
      submissions={submissions}
      onCreate={handleCreate}
    />
  );
}

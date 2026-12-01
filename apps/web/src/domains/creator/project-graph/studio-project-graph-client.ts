import { z } from "zod";
import { canonicalJson, reviewPenStrokesSchema, studioReviewTaskReferenceSchema, type StudioReviewTaskReference, type ReviewPolicyExpectation } from "@toonstudio/studio-project-model";

import { api } from "@/platform/api";
import { isAppApiError } from "@/platform/api-error";

import {
  compatibilityReportSchema,
  studioArtifactRecordSchema,
  studioBlobRegistrationSchema,
  studioCompatibilityApprovalSchema,
  studioProjectCreateResponseSchema,
  studioProjectRecordSchema,
  studioRestoreRevisionInputSchema,
  studioReviewCommentSchema,
  studioReviewRecordSchema,
  studioReviewSummarySchema,
  studioRevisionCommitResponseSchema,
  studioRevisionConflictBodySchema,
  studioRevisionConflictCopyResponseSchema,
  studioRevisionConflictDetailSchema,
  studioRevisionRecordSchema,
  type StudioArtifactBootstrapInput,
  type StudioBlobRegistration,
  type StudioBlobRegistrationInput,
  type StudioCompatibilityReportCreateInput,
  type StudioProjectBootstrapInput,
  type StudioProjectCreateResponse,
  type StudioProjectRecord,
  type StudioRestoreRevisionInput,
  type StudioReviewCommentCreateInput,
  type StudioReviewCreateInput,
  type StudioReviewRecord,
  type StudioReviewSummary,
  type StudioRevisionCommitInput,
  type StudioRevisionCommitResponse,
  type StudioRevisionConflictBody,
  type StudioRevisionConflictCopyResponse,
  type StudioRevisionConflictCurrent,
  type StudioRevisionConflictDetail,
  type StudioRevisionRecord,
  type CompatibilityReport,
} from "./studio-project-graph-contract";

export type {
  StudioArtifactRecord as StudioProjectArtifactRecord,
  StudioProjectRecord as StudioProjectGraphSnapshot,
  StudioRevisionRecord as StudioProjectRevisionRecord,
} from "./studio-project-graph-contract";

const BASE = "/studio-project-graph";
const MAX_PREFIX_LENGTH = 40;

function resourceId(value: string): string {
  return encodeURIComponent(value);
}

function mutationHeaders(idempotencyKey: string): HeadersInit {
  return { "Idempotency-Key": idempotencyKey };
}

function revisionMutationHeaders(
  currentHeadRevisionId: string,
  idempotencyKey: string,
): HeadersInit {
  return {
    "Idempotency-Key": idempotencyKey,
    "If-Match": `"${currentHeadRevisionId}"`,
  };
}

function entropy(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function safePrefix(prefix: string): string {
  const normalized = prefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, MAX_PREFIX_LENGTH);
  return normalized || "studio";
}

export function newStudioProjectGraphId(prefix: string): string {
  return `${safePrefix(prefix)}-${entropy()}`.slice(0, 160);
}

export function newStudioMutationKey(prefix = "studio-mutation"): string {
  return `${safePrefix(prefix)}:${entropy()}`.slice(0, 240);
}

// ── 실시간 협업 충돌 (409 studio_revision_conflict) ───────────────────────
// api 래퍼는 ky HTTPError 를 AppApiError 로 감싸므로, 409 본문은 원인 체인
// (AppApiError.cause → HTTPError.data)에서 꺼낸다. 본문이 없거나 형식이
// 다르면 타입드 오류를 만들지 않고 원래 오류를 그대로 던진다.

export class StudioRevisionConflictError extends Error {
  readonly code = "studio_revision_conflict" as const;
  readonly currentRevisionId: string;
  readonly current?: StudioRevisionConflictCurrent;

  constructor(detail: StudioRevisionConflictBody) {
    // 메시지는 플랫폼의 409 문구와 같게 둔다 — 이 오류를 모르는 호출부가
    // getApiErrorMessage 로 보여줘도 기존 충돌 문구 그대로 나온다.
    super("다른 곳에서 내용이 변경되었습니다. 최신 상태를 확인해 주세요.");
    this.name = "StudioRevisionConflictError";
    this.currentRevisionId = detail.currentRevisionId;
    if (detail.current !== undefined) this.current = detail.current;
  }
}

function studioRevisionConflictFromError(
  error: unknown,
): StudioRevisionConflictError | null {
  // ky HTTPError 는 response.status 와 미리 파싱한 data 를 갖는다. 클래스에
  // 직접 묶지 않고 구조로 읽으면 ky 판올림에도 같은 자리가 유지된다.
  // 진짜 판정은 zod 스키마(code 리터럴 + currentRevisionId)가 한다.
  const conflictBody = (value: unknown): unknown | null => {
    if (typeof value !== "object" || value === null) return null;
    const response = (value as { readonly response?: unknown }).response;
    if (typeof response !== "object" || response === null) return null;
    if ((response as { readonly status?: unknown }).status !== 409) return null;
    return (value as { readonly data?: unknown }).data ?? null;
  };

  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (isAppApiError(current)) {
      if (current.status !== 409 || current.code !== "studio_revision_conflict") return null;
      current = current.cause;
      continue;
    }
    const parsed = studioRevisionConflictBodySchema.safeParse(conflictBody(current));
    return parsed.success ? new StudioRevisionConflictError(parsed.data) : null;
  }
  return null;
}

/** 409 충돌이면 타입드 오류로, 그 외는 원래 오류 그대로 다시 던진다. */
function rethrowAsRevisionConflict(error: unknown): never {
  const conflict = studioRevisionConflictFromError(error);
  if (conflict) throw conflict;
  throw error;
}

export async function getStudioProject(
  projectId: string,
): Promise<StudioProjectRecord> {
  const body = await api.get<unknown>(`${BASE}/projects/${resourceId(projectId)}`);
  return studioProjectRecordSchema.parse(body);
}

export async function getStudioProjectByWork(
  workId: string,
  signal?: AbortSignal,
): Promise<StudioProjectRecord> {
  const path = `${BASE}/works/${resourceId(workId)}/project`;
  const body = signal ? await api.get<unknown>(path, { signal }) : await api.get<unknown>(path);
  return studioProjectRecordSchema.parse(body);
}

export async function createStudioProject(
  input: StudioProjectBootstrapInput,
  idempotencyKey = newStudioMutationKey("project-create"),
): Promise<StudioProjectCreateResponse> {
  const body = await api.post<unknown>(`${BASE}/projects`, input, {
    headers: mutationHeaders(idempotencyKey),
  });
  return studioProjectCreateResponseSchema.parse(body);
}

export async function createStudioArtifact(
  projectId: string,
  input: StudioArtifactBootstrapInput,
  idempotencyKey = newStudioMutationKey("artifact-create"),
): Promise<StudioProjectCreateResponse> {
  const body = await api.post<unknown>(
    `${BASE}/projects/${resourceId(projectId)}/artifacts`,
    input,
    { headers: mutationHeaders(idempotencyKey) },
  );
  return studioProjectCreateResponseSchema.parse(body);
}

export async function registerStudioBlob(
  projectId: string,
  input: StudioBlobRegistrationInput,
): Promise<StudioBlobRegistration> {
  const body = await api.post<unknown>(
    `${BASE}/projects/${resourceId(projectId)}/blobs`,
    input,
  );
  return studioBlobRegistrationSchema.parse(body);
}

export async function listStudioArtifactRevisions(
  artifactId: string,
  signal?: AbortSignal,
): Promise<readonly StudioRevisionRecord[]> {
  const path = `${BASE}/artifacts/${resourceId(artifactId)}/revisions`;
  const body = signal ? await api.get<unknown>(path, { signal }) : await api.get<unknown>(path);
  return Object.freeze(z.array(studioRevisionRecordSchema).parse(body));
}

export async function commitStudioRevision(
  artifactId: string,
  currentHeadRevisionId: string,
  input: StudioRevisionCommitInput,
  idempotencyKey = newStudioMutationKey("revision-commit"),
): Promise<StudioRevisionCommitResponse> {
  try {
    const body = await api.post<unknown>(
      `${BASE}/artifacts/${resourceId(artifactId)}/revisions`,
      input,
      { headers: revisionMutationHeaders(currentHeadRevisionId, idempotencyKey) },
    );
    return studioRevisionCommitResponseSchema.parse(body);
  } catch (error) {
    rethrowAsRevisionConflict(error);
  }
}

export async function restoreStudioRevision(
  artifactId: string,
  targetRevisionId: string,
  currentHeadRevisionId: string,
  rawInput: StudioRestoreRevisionInput,
  idempotencyKey = newStudioMutationKey("revision-restore"),
): Promise<StudioRevisionCommitResponse> {
  const input = studioRestoreRevisionInputSchema.parse(rawInput);
  try {
    const body = await api.post<unknown>(
      `${BASE}/artifacts/${resourceId(artifactId)}/revisions/${resourceId(targetRevisionId)}/restore`,
      input,
      { headers: revisionMutationHeaders(currentHeadRevisionId, idempotencyKey) },
    );
    return studioRevisionCommitResponseSchema.parse(body);
  } catch (error) {
    rethrowAsRevisionConflict(error);
  }
}

/**
 * 기준 리비전 이후 헤드가 어떻게 바뀌었는지 읽는다.
 * GET /studio-project-graph/artifacts/:artifactId/conflicts
 *   ?baseRevisionId=&currentRevisionId=
 */
export async function getStudioRevisionConflict(
  artifactId: string,
  baseRevisionId: string,
  currentRevisionId: string,
): Promise<StudioRevisionConflictDetail> {
  const body = await api.get<unknown>(
    `${BASE}/artifacts/${resourceId(artifactId)}/conflicts`,
    { params: { baseRevisionId, currentRevisionId } },
  );
  return studioRevisionConflictDetailSchema.parse(body);
}

/**
 * 밀린 저장을 헤드를 움직이지 않는 충돌 사본(체크포인트 분기)으로 저장한다.
 * POST /studio-project-graph/artifacts/:artifactId/conflict-copies
 * 본문은 커밋 본문 + conflictedHeadRevisionId, Idempotency-Key 필수.
 */
export async function saveStudioRevisionConflictCopy(
  artifactId: string,
  input: StudioRevisionCommitInput,
  conflictedHeadRevisionId: string,
  idempotencyKey = newStudioMutationKey("revision-conflict-copy"),
): Promise<StudioRevisionConflictCopyResponse> {
  const body = await api.post<unknown>(
    `${BASE}/artifacts/${resourceId(artifactId)}/conflict-copies`,
    { ...input, conflictedHeadRevisionId },
    { headers: mutationHeaders(idempotencyKey) },
  );
  return studioRevisionConflictCopyResponseSchema.parse(body);
}

export async function listStudioCompatibilityReports(
  projectId: string,
): Promise<readonly CompatibilityReport[]> {
  const body = await api.get<unknown>(
    `${BASE}/projects/${resourceId(projectId)}/compatibility-reports`,
  );
  return Object.freeze(z.array(compatibilityReportSchema).parse(body));
}

export async function createStudioCompatibilityReport(
  projectId: string,
  input: StudioCompatibilityReportCreateInput,
): Promise<CompatibilityReport> {
  const body = await api.post<unknown>(
    `${BASE}/projects/${resourceId(projectId)}/compatibility-reports`,
    input,
  );
  return compatibilityReportSchema.parse(body);
}

export async function approveStudioCompatibilityReport(
  reportId: string,
): Promise<{ readonly id: string; readonly approvedBy: string | null; readonly approvedAt: string | null }> {
  const body = await api.post<unknown>(
    `${BASE}/compatibility-reports/${resourceId(reportId)}/approve`,
  );
  return studioCompatibilityApprovalSchema.parse(body);
}

export async function listStudioReviews(
  artifactId: string,
): Promise<readonly StudioReviewSummary[]> {
  const body = await api.get<unknown>(
    `${BASE}/artifacts/${resourceId(artifactId)}/reviews`,
  );
  return Object.freeze(z.array(studioReviewSummarySchema).parse(body));
}

export async function getStudioReview(reviewId: string): Promise<StudioReviewRecord> {
  const body = await api.get<unknown>(`${BASE}/reviews/${resourceId(reviewId)}`);
  return studioReviewRecordSchema.parse(body);
}

const createdReviewSchema = z
  .object({
    id: z.string(),
    artifactId: z.string(),
    revisionId: z.string(),
    title: z.string(),
    status: z.literal("open"),
    reviewerIds: z.array(z.string()),
    createdAt: z.string(),
  })
  .strict();

export async function createStudioReview(
  artifactId: string,
  input: StudioReviewCreateInput,
) {
  const body = await api.post<unknown>(
    `${BASE}/artifacts/${resourceId(artifactId)}/reviews`,
    input,
  );
  return createdReviewSchema.parse(body);
}

// 펜 첨삭은 저장된 서버 응답을 공용 계약으로 검증하고 다시 읽는다.
const createdCommentSchema = z
  .object({
    id: z.string(),
    reviewId: z.string(),
    status: z.literal("open"),
    anchor: studioReviewCommentSchema.shape.anchor,
    createdAt: z.string(),
    strokes: reviewPenStrokesSchema.optional(),
  });

export async function createStudioReviewComment(
  reviewId: string,
  input: StudioReviewCommentCreateInput,
) {
  const expectedStrokes = reviewPenStrokesSchema.parse(input.strokes ?? []);
  const body = await api.post<unknown>(
    `${BASE}/reviews/${resourceId(reviewId)}/comments`,
    input,
  );
  const created = createdCommentSchema.parse(body);
  if (canonicalJson(created.strokes ?? []) !== canonicalJson(expectedStrokes)
    || (expectedStrokes.length > 0 && (created.id !== input.id || created.reviewId !== reviewId
      || canonicalJson(created.anchor) !== canonicalJson(studioReviewCommentSchema.shape.anchor.parse(input.anchor))))) {
    throw new Error("review_pen_receipt_mismatch");
  }
  return created;
}

const reviewDecisionSchema = z
  .object({
    id: z.string(),
    status: z.enum(["changes-requested", "approved", "rejected", "cancelled"]),
    decidedAt: z.string().nullable(),
    decidedBy: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strict();

export async function decideStudioReview(
  reviewId: string,
  status: "changes-requested" | "approved" | "rejected" | "cancelled",
  policyExpectation?: ReviewPolicyExpectation,
) {
  const body = await api.post<unknown>(
    `${BASE}/reviews/${resourceId(reviewId)}/decision`,
    { status, ...(policyExpectation ? { policyExpectation } : {}) },
  );
  return reviewDecisionSchema.parse(body);
}

const reviewCommentDecisionSchema = z
  .object({
    id: z.string(),
    status: z.enum(["resolved", "dismissed", "reopened", "open"]),
    resolutionRevisionId: z.string().nullable(),
    resolvedBy: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strict();

export async function resolveStudioReviewComment(
  commentId: string,
  resolutionRevisionId: string,
  status: "resolved" | "dismissed" = "resolved",
  resolutionSourceRef?: StudioReviewTaskReference["subject"],
) {
  const source = resolutionSourceRef === undefined ? undefined : studioReviewTaskReferenceSchema.shape.subject.parse(resolutionSourceRef);
  const body = await api.post<unknown>(
    `${BASE}/review-comments/${resourceId(commentId)}/resolve`,
    { resolutionRevisionId, status, ...(source ? { resolutionSourceRef: source } : {}) },
  );
  return reviewCommentDecisionSchema.parse(body);
}

export async function reopenStudioReviewComment(commentId: string) {
  const body = await api.post<unknown>(
    `${BASE}/review-comments/${resourceId(commentId)}/reopen`,
  );
  return reviewCommentDecisionSchema.parse(body);
}

// ── 리뷰 프리뷰 (비교 검수 렌더 URL 실연결) ─────────────────────────────
// 서버 계약: apps/api …/studio-review-preview.controller.ts
//   GET /studio-project-graph/reviews/:reviewId/previews?projectId&workId&artifactId&revisionId&rootGraphHash[&cursor]
// 검수에 고정된 리비전의 blob들을 30초 수명의 서명 URL로 돌려준다. 레거시 blob처럼
// v2 위치 참조가 없는 경우 서버는 200 + { ok: false, reason } 으로 답한다(에러가 아니다).

const studioReviewPreviewReadSchema = z.object({
  sha256: z.string(),
  ordinal: z.number().int().nonnegative(),
  mediaType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  byteLength: z.number().nonnegative(),
  url: z.string().url(),
  expiresAt: z.number(),
  mapping: z.unknown(),
});

const studioReviewPreviewResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    previews: z.array(studioReviewPreviewReadSchema),
    nextCursor: z.string().nullable(),
  }).passthrough(),
  z.object({
    ok: z.literal(false),
    reason: z.enum(["preview-unavailable", "closed", "version-mismatch"]),
  }).strict(),
]);

export type StudioReviewPreviewRead = z.infer<typeof studioReviewPreviewReadSchema>;
export type StudioReviewPreviewResult = z.infer<typeof studioReviewPreviewResultSchema>;

export interface StudioReviewPreviewSubjectInput {
  readonly projectId: string;
  readonly workId: string;
  readonly artifactId: string;
  readonly revisionId: string;
  readonly rootGraphHash: string;
}

export async function getStudioReviewPreviews(
  reviewId: string,
  subject: StudioReviewPreviewSubjectInput,
  cursor?: string | null,
): Promise<StudioReviewPreviewResult> {
  const query = new URLSearchParams({
    projectId: subject.projectId,
    workId: subject.workId,
    artifactId: subject.artifactId,
    revisionId: subject.revisionId,
    rootGraphHash: subject.rootGraphHash,
    ...(cursor ? { cursor } : {}),
  });
  const body = await api.get<unknown>(`${BASE}/reviews/${resourceId(reviewId)}/previews?${query.toString()}`);
  return studioReviewPreviewResultSchema.parse(body);
}

export const studioProjectGraphClientTestHelpers = Object.freeze({
  mutationHeaders,
  revisionMutationHeaders,
  resourceId,
  safePrefix,
  studioArtifactRecordSchema,
});

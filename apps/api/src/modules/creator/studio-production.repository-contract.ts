import { createHash } from "node:crypto";

import {
  StudioPersonalKitDocumentSchema,
  StudioProductionWorkspaceDocumentSchema,
} from "./studio-production.dto";

import type { db } from "../../platform/database";
import type { CreatorCollaborationAccess } from "./creator-collaboration.policy";
import type {
  CreateStudioReviewLinkInput,
  StudioPersonalKitDocument,
  StudioProductionWorkspaceDocument,
  StudioReviewFeedbackInput,
  StudioReviewLinkRole,
} from "./studio-production.dto";

export interface StudioProductionCapabilities {
  readonly view: boolean;
  readonly edit: boolean;
  readonly manageLinks: boolean;
  readonly manageRoles: boolean;
  readonly approve: boolean;
  readonly publish: boolean;
}

export interface StudioProductionWorkspaceSnapshot {
  readonly workId: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly capabilities: StudioProductionCapabilities;
  readonly document: StudioProductionWorkspaceDocument;
}

export interface StudioPersonalKitSnapshot {
  readonly revision: number;
  readonly updatedAt: string;
  readonly document: StudioPersonalKitDocument;
}

export interface StudioReviewLinkSummary {
  readonly id: string;
  readonly workId: string;
  readonly role: StudioReviewLinkRole;
  readonly pageIds: readonly string[];
  readonly watermark: boolean;
  readonly allowDownload: boolean;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface StudioCreatedReviewLink extends StudioReviewLinkSummary {
  /** Returned once. Only its SHA-256 digest is persisted. */
  readonly token: string;
}

export interface StudioExternalReviewPage {
  readonly id: string;
  readonly index: number;
  readonly source: string;
  readonly unavailable?: "owner-reexport-required";
}

export interface StudioExternalReviewFeedback {
  readonly id: string;
  readonly kind: "comment" | "approve" | "reject";
  readonly reviewerName: string;
  readonly anchor: { readonly pageId: string; readonly x?: number; readonly y?: number } | null;
  readonly body: string;
  readonly createdAt: string;
}

export interface StudioExternalReviewSnapshot {
  readonly link: Omit<StudioReviewLinkSummary, "workId" | "revokedAt" | "createdAt">;
  readonly work: {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly cover: string;
    readonly pages: readonly StudioExternalReviewPage[];
  };
  readonly feedback: readonly StudioExternalReviewFeedback[];
}

export interface StudioProductionRepository {
  getWorkspace(actorUserId: string, workId: string): Promise<StudioProductionWorkspaceSnapshot>;
  saveWorkspace(actorUserId: string, workId: string, baseRevision: number,
    document: StudioProductionWorkspaceDocument): Promise<StudioProductionWorkspaceSnapshot>;
  getPersonalKit(userId: string): Promise<StudioPersonalKitSnapshot>;
  savePersonalKit(userId: string, baseRevision: number,
    document: StudioPersonalKitDocument): Promise<StudioPersonalKitSnapshot>;
  listReviewLinks(actorUserId: string, workId: string): Promise<readonly StudioReviewLinkSummary[]>;
  createReviewLink(actorUserId: string, workId: string,
    input: CreateStudioReviewLinkInput): Promise<StudioCreatedReviewLink>;
  revokeReviewLink(actorUserId: string, workId: string,
    linkId: string): Promise<StudioReviewLinkSummary>;
  getExternalReview(token: string): Promise<StudioExternalReviewSnapshot>;
  addExternalReviewFeedback(token: string, input: StudioReviewFeedbackInput,
    reviewerUserId?: string): Promise<StudioExternalReviewFeedback>;
}

export class StudioProductionNotFoundError extends Error {
  constructor(readonly target: "work" | "review-link" | "user") {
    super(`studio_production_${target}_not_found`);
    this.name = "StudioProductionNotFoundError";
  }
}

export class StudioProductionForbiddenError extends Error {
  constructor(readonly operation:
    | "view"
    | "edit"
    | "manage-links"
    | "manage-roles"
    | "approve"
    | "publish"
    | "comment"
  ) {
    super(`studio_production_${operation}_forbidden`);
    this.name = "StudioProductionForbiddenError";
  }
}

export class StudioProductionRevisionConflictError extends Error {
  constructor(readonly currentRevision: number) {
    super("studio_production_revision_conflict");
    this.name = "StudioProductionRevisionConflictError";
  }
}

export class StudioReviewLinkUnavailableError extends Error {
  constructor(readonly reason: "invalid" | "expired" | "revoked") {
    super(`studio_review_link_${reason}`);
    this.name = "StudioReviewLinkUnavailableError";
  }
}

export class StudioProductionQuotaError extends Error {
  constructor(readonly quota: "review-links" | "feedback") {
    super(`studio_production_${quota}_quota`);
    this.name = "StudioProductionQuotaError";
  }
}

export class StudioProductionInvalidPageError extends Error {
  constructor(readonly pageId: string) {
    super("studio_production_invalid_page");
    this.name = "StudioProductionInvalidPageError";
  }
}

export type StudioProductionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface StudioProductionContext {
  readonly ownerUserId: string;
  readonly title: string;
  readonly pageSources: readonly string[];
  readonly document: unknown;
  readonly access: CreatorCollaborationAccess;
}

export function protectedProductionOperation(
  current: StudioProductionWorkspaceDocument,
  next: StudioProductionWorkspaceDocument,
): "manage-roles" | "approve" | "publish" | null {
  if (
    JSON.stringify(current.roleAssignments) !== JSON.stringify(next.roleAssignments)
    || JSON.stringify(current.members) !== JSON.stringify(next.members)
  ) {
    return "manage-roles";
  }
  const currentTasks = new Map(current.tasks.map((task) => [task.id, task] as const));
  const nextTasks = new Map(next.tasks.map((task) => [task.id, task] as const));
  for (const task of next.tasks) {
    const previousStage = currentTasks.get(task.id)?.stage ?? null;
    if (previousStage === task.stage) continue;
    if (previousStage === "publishing" || task.stage === "publishing") return "publish";
    if (previousStage === "approved" || task.stage === "approved") return "approve";
  }
  for (const task of current.tasks) {
    if (nextTasks.has(task.id)) continue;
    if (task.stage === "publishing") return "publish";
    if (task.stage === "approved") return "approve";
  }
  const currentReviews = new Map(current.reviews.map((review) => [review.id, review] as const));
  const nextReviews = new Map(next.reviews.map((review) => [review.id, review] as const));
  for (const review of next.reviews) {
    const previous = currentReviews.get(review.id);
    const approvalBoundaryChanged = !previous
      ? review.approvalRequired && review.status === "resolved"
      : (previous.status !== review.status || previous.approvalRequired !== review.approvalRequired)
        && (previous.approvalRequired || review.approvalRequired);
    if (approvalBoundaryChanged) return "approve";
  }
  if (current.reviews.some((review) => review.approvalRequired && !nextReviews.has(review.id))) {
    return "approve";
  }
  return null;
}

export function productionCapabilities(access: CreatorCollaborationAccess): StudioProductionCapabilities {
  return {
    view: access.view,
    edit: access.edit,
    manageLinks: access.manageMembers,
    manageRoles: access.manageMembers,
    approve: access.manageMembers,
    publish: access.manageMembers,
  };
}

export function hashStudioReviewToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function iso(value: Date): string {
  if (!Number.isFinite(value.getTime())) throw new Error("invalid production timestamp");
  return value.toISOString();
}

export function emptyProductionDocument(workId: string, title: string, now: Date): StudioProductionWorkspaceDocument {
  return StudioProductionWorkspaceDocumentSchema.parse({
    schemaVersion: 3,
    revision: 0,
    scopeKey: `work:${workId}`,
    title: title.trim() || "웹툰 제작 프로젝트",
    updatedAt: iso(now),
    tasks: [], reviews: [], hierarchy: [], roleAssignments: [], handoffs: [],
    versions: [], slides: [], members: [], inviteToken: null,
  });
}

export function emptyPersonalKit(now: Date): StudioPersonalKitDocument {
  return StudioPersonalKitDocumentSchema.parse({
    schemaVersion: 1,
    updatedAt: iso(now),
    workspaceProfiles: [],
    quickAccess: {},
    gestureMap: {
      twoFingerTap: "undo",
      threeFingerTap: "redo",
      longPress: "eyedropper",
    },
    penButtonMap: { primary: "radial-menu", eraserTip: "eraser" },
    touchPolicy: "pen-draw-touch-pan",
    favoriteRefs: [],
  });
}

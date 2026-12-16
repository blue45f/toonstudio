import { NotFoundException } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  deriveCriticalPathSchedule,
  derivePersonalProductionInbox,
  type ExternalReviewAccess,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import type { ProductionProjectRecord } from "../production-collaboration.repository";

export const MAX_EXTERNAL_REVIEW_RESPONSES = 1_000;
export const EXTERNAL_REVIEW_RESPONSE_WINDOW_MS = 10 * 60 * 1_000;
export const MAX_EXTERNAL_REVIEW_RESPONSES_PER_WINDOW = 60;

export function externalReviewTokenDigest(token: string): string {
  return `sha256:${createHash("sha256").update(token, "utf8").digest("hex")}`;
}

export function externalReviewTokenMatches(expectedDigest: string, token: string): boolean {
  const actual = Buffer.from(externalReviewTokenDigest(token), "utf8");
  const expected = Buffer.from(expectedDigest, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function requireExternalReviewAccess(
  aggregate: ProductionProjectAggregate,
  reviewId: string,
  token: string,
): ExternalReviewAccess {
  const access = (aggregate.externalReviewAccesses ?? []).find((entry) => entry.id === reviewId);
  if (
    !access
    || access.status !== "active"
    || !access.permissions.includes("view")
    || Date.parse(access.expiresAt) <= Date.now()
    || !externalReviewTokenMatches(access.tokenDigest, token)
  ) {
    throw new NotFoundException("유효한 외부 검수 링크를 찾을 수 없어요.");
  }
  return access;
}

export function externalReviewProjection(
  aggregate: ProductionProjectAggregate,
  access: ExternalReviewAccess,
) {
  const submissions = access.submissionIds.flatMap((submissionId) => {
    const submission = aggregate.submissions.find((entry) => entry.id === submissionId);
    if (!submission) return [];
    const deliverable = aggregate.deliverables.find((entry) => entry.id === submission.deliverableId) ?? null;
    return [{
      id: submission.id,
      status: submission.status,
      submittedAt: submission.submittedAt,
      revisionRef: submission.revisionRef,
      evidenceRefs: access.permissions.includes("download") ? submission.evidenceRefs : [],
      protectedEvidenceCount: access.permissions.includes("download") ? 0 : submission.evidenceRefs.length,
      deliverable: deliverable ? {
        id: deliverable.id,
        type: deliverable.type,
        expectedFormat: deliverable.expectedFormat,
        completionCriteria: deliverable.completionCriteria,
      } : null,
    }];
  });
  return Object.freeze({
    projectId: aggregate.projectId,
    projectTitle: aggregate.title,
    review: {
      id: access.id,
      label: access.label,
      watermark: access.watermark,
      permissions: access.permissions,
      expiresAt: access.expiresAt,
      responses: access.responses,
    },
    submissions: Object.freeze(submissions),
  });
}

export function projectCollaborationSummaries(records: readonly ProductionProjectRecord[]) {
  const now = Date.now();
  const closedStatuses = new Set(["approved", "done", "cancelled", "out-of-scope"]);
  const reviewStatuses = new Set(["internal-review", "external-review", "changes-requested", "conditionally-approved"]);
  const projects = records.map(({ aggregate, access }) => {
    const openTasks = aggregate.tasks.filter((task) => !closedStatuses.has(task.status));
    const publicationDueDates = openTasks
      .filter((task) => ["publication", "publish", "release"].some((key) => task.processKey.toLocaleLowerCase("en-US").includes(key)))
      .flatMap((task) => task.dueAt ? [Date.parse(task.dueAt)] : [])
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const criticalRiskCount = aggregate.risks.filter((risk) =>
      ["open", "mitigating"].includes(risk.status) && risk.probability * risk.impact >= 12).length;
    const overdueTaskCount = openTasks.filter((task) => Boolean(task.dueAt && Date.parse(task.dueAt) < now)).length;
    const blockedTaskCount = openTasks.filter((task) => task.status === "blocked" || task.status === "needs-input").length;
    const unassignedTaskCount = openTasks.filter((task) => task.assignmentIds.length === 0).length;
    const reviewTaskCount = openTasks.filter((task) => reviewStatuses.has(task.status)).length;
    const activeEpisodeCount = aggregate.episodes.filter((episode) => !["published", "cancelled"].includes(episode.state)).length;
    const readyBufferCount = aggregate.episodes.filter((episode) => episode.state === "publish-ready").length;
    const schedule = deriveCriticalPathSchedule(aggregate);
    const healthScore = Math.max(0, 100
      - Math.min(36, criticalRiskCount * 12)
      - Math.min(30, overdueTaskCount * 6)
      - Math.min(24, blockedTaskCount * 6)
      - Math.min(12, unassignedTaskCount * 3)
      - Math.min(10, reviewTaskCount * 2));
    return Object.freeze({
      projectId: aggregate.projectId,
      workId: aggregate.workId,
      title: aggregate.title,
      coverImageUrl: aggregate.coverImageUrl ?? null,
      collaborationModel: aggregate.collaborationModel,
      revision: aggregate.revision,
      updatedAt: aggregate.updatedAt,
      access,
      healthScore,
      activeEpisodeCount,
      readyBufferCount,
      criticalRiskCount,
      overdueTaskCount,
      blockedTaskCount,
      unassignedTaskCount,
      reviewTaskCount,
      nextReleaseAt: publicationDueDates[0] ? new Date(publicationDueDates[0]).toISOString() : null,
      forecastFinishAt: schedule.projectFinishAt,
      scheduleConfidencePercent: schedule.confidencePercent,
    });
  }).sort((left, right) => {
    if (left.healthScore !== right.healthScore) return left.healthScore - right.healthScore;
    const leftRelease = left.nextReleaseAt ? Date.parse(left.nextReleaseAt) : Number.MAX_SAFE_INTEGER;
    const rightRelease = right.nextReleaseAt ? Date.parse(right.nextReleaseAt) : Number.MAX_SAFE_INTEGER;
    if (leftRelease !== rightRelease) return leftRelease - rightRelease;
    return left.title.localeCompare(right.title, "ko-KR");
  });
  return Object.freeze({ projects: Object.freeze(projects) });
}

export function deriveActorPersonalInbox(
  records: readonly ProductionProjectRecord[],
  actorUserId: string,
) {
  const now = new Date();
  const buckets = [
    "dueToday",
    "inProgress",
    "review",
    "ready",
    "waitingInput",
    "blockingOthers",
  ] as const;
  const items = new Map<string, {
    readonly bucket: typeof buckets[number];
    readonly projectId: string;
    readonly projectTitle: string;
    readonly taskId: string;
    readonly taskTitle: string;
    readonly processKey: string;
    readonly status: string;
    readonly dueAt: string | null;
    readonly estimateHours: number | null;
    readonly episodeId: string | null;
  }>();
  for (const { aggregate } of records) {
    const partyIds = new Set(aggregate.parties
      .filter((party) => party.accountUserId === actorUserId)
      .map((party) => party.id));
    const assignments = aggregate.assignments.filter((assignment) =>
      partyIds.has(assignment.partyId) && assignment.status === "active");
    for (const assignment of assignments) {
      const inbox = derivePersonalProductionInbox(aggregate, assignment.id, now);
      for (const bucket of buckets) {
        for (const task of inbox[bucket]) {
          const episodeId = task.scope.kind === "episode"
            ? task.scope.id
            : task.scope.ancestors.find((ancestor) => ancestor.kind === "episode")?.id ?? null;
          items.set(`${bucket}:${aggregate.projectId}:${task.id}`, {
            bucket,
            projectId: aggregate.projectId,
            projectTitle: aggregate.title,
            taskId: task.id,
            taskTitle: task.title,
            processKey: task.processKey,
            status: task.status,
            dueAt: task.dueAt,
            estimateHours: task.estimateHours?.likely ?? null,
            episodeId,
          });
        }
      }
    }
  }
  const sorted = [...items.values()].sort((left, right) => {
    const bucketOrder = buckets.indexOf(left.bucket) - buckets.indexOf(right.bucket);
    if (bucketOrder !== 0) return bucketOrder;
    const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.MAX_SAFE_INTEGER;
    const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.MAX_SAFE_INTEGER;
    if (leftDue !== rightDue) return leftDue - rightDue;
    return left.taskTitle.localeCompare(right.taskTitle, "ko-KR");
  });
  const counts = Object.fromEntries(buckets.map((bucket) => [
    bucket,
    sorted.filter((item) => item.bucket === bucket).length,
  ]));
  return Object.freeze({ items: Object.freeze(sorted), counts: Object.freeze(counts) });
}

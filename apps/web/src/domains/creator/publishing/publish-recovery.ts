import {
  createDefaultCreatorPublicationDirective,
  normalizeCreatorPublicationDirective,
  readCreatorPublicationDirective,
  writeCreatorPublicationDirective,
  type CreatorPublicationDirective,
} from "@/shared/lib/creator-publication-contract";
import type { StudioDestructiveActionRequest } from "../workspace/destructive-action-preview";

import {
  getWork,
  updateWork,
  type UpdateWorkInput,
  type WorkDetail,
  type WorkSummary,
} from "@/platform/creator-client";
import { publishRecoveryText as text } from "./publish-recovery-i18n";

export class StudioPublishRecoveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudioPublishRecoveryError";
  }
}
export interface StudioPublishRecoveryDependencies {
  readonly loadWork?: (id: string, signal?: AbortSignal) => Promise<WorkDetail>;
  readonly updateWork?: (
    id: string,
    input: UpdateWorkInput,
    signal?: AbortSignal,
  ) => Promise<WorkSummary>;
}

export interface StudioPublishRecoveryResult {
  readonly work: WorkSummary;
  readonly directive: CreatorPublicationDirective;
  readonly doc: Record<string, unknown>;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
export function privateStudioPublicationDirective(
  value: unknown,
): CreatorPublicationDirective {
  const current = readCreatorPublicationDirective(value)
    ?? createDefaultCreatorPublicationDirective(browserTimeZone());
  return normalizeCreatorPublicationDirective({
    ...current,
    visibility: "private",
    mode: "immediate",
    scheduledAt: null,
    searchIndexing: false,
    publishedAt: null,
  });
}

function assertOwnedRevision(work: WorkDetail): number {
  if (!work.isOwner) {
    throw new StudioPublishRecoveryError(
      text("notOwner"),
    );
  }
  if (!Number.isSafeInteger(work.revision) || Number(work.revision) < 1) {
    throw new StudioPublishRecoveryError(
      text("noRevision"),
    );
  }
  return Number(work.revision);
}
export function studioPublishRecoveryRequest(input: {
  readonly title: string;
  readonly scheduled: boolean;
}): StudioDestructiveActionRequest {
  const title = input.title.trim().slice(0, 120) || text("untitled");
  return {
    id: input.scheduled
      ? "studio.work.cancel-publication-schedule"
      : "studio.work.make-private",
    title: input.scheduled ? text("scheduled.title") : text("public.title"),
    intro: input.scheduled
      ? text("scheduled.intro", { title })
      : text("public.intro", { title }),
    losses: input.scheduled
      ? [{ label: text("scheduled.loss") }]
      : [{ label: text("public.loss") }],
    gains: [text("gain")],
    reversibility: "document-untouched",
    undoNote: text("note"),
    confirmLabel: input.scheduled ? text("scheduled.confirm") : text("public.confirm"),
  };
}

export async function makeStudioPublishedWorkPrivate(input: {
  readonly workId: string;
  readonly signal?: AbortSignal;
  readonly dependencies?: StudioPublishRecoveryDependencies;
}): Promise<StudioPublishRecoveryResult> {
  const workId = input.workId.trim();
  if (!workId) {
    throw new StudioPublishRecoveryError(text("noWork"));
  }
  const load = input.dependencies?.loadWork ?? getWork;
  const update = input.dependencies?.updateWork ?? updateWork;
  const work = await load(workId, input.signal);
  const baseRevision = assertOwnedRevision(work);
  const directive = privateStudioPublicationDirective(work.doc);
  const doc = writeCreatorPublicationDirective(work.doc, directive);
  const saved = await update(
    workId,
    { status: "draft", doc, baseRevision },
    input.signal,
  );
  return Object.freeze({ work: saved, directive, doc });
}

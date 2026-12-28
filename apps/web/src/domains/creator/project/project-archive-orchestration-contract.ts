import type { MutableRefObject } from "react";

import type { StudioFilterMaskSurfaceArchiveDependencies } from "../filter/studio-filter-mask-surface-archive";
import type { StudioProjectSnapshot } from "../studio-project-snapshot";
import type { StudioWriterRoomDocument } from "../studio-writer-room";
import type {
  StudioVrmProjectArchiveAttestationPlan,
  StudioVrmProjectArchiveUseContextInput,
} from "../vrm/studio-vrm-license-product-gate";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioPublicationAnalyticsDocument } from "../workspace/publication-analytics";
import type { StudioReleaseSchedule } from "../workspace/release-schedule";
import type { StudioReleaseScheduleRuntime } from "../workspace/release-schedule-loader";

import type { StudioProjectDocumentSessionProvenance } from "./project-document-session";
import type { StudioProjectFile } from "./project-file";

export const MOBILE_PROJECT_ARCHIVE_LIMITS = Object.freeze({
  maxArchiveBytes: 80_000_000,
  maxAttachmentBytes: 32_000_000,
  maxTotalAttachmentBytes: 64_000_000,
  maxProjectBytes: 8_000_000,
});

export type StudioProjectArchiveStatus = {
  readonly failureDuring?: "open" | "export";
  readonly tone: "good" | "warn" | "bad";
  readonly text: string;
};

export interface StudioVrmArchiveCompletenessGateInput {
  readonly isComplete: boolean;
  readonly missing: readonly unknown[];
  readonly diagnostics: readonly {
    readonly code: string;
    readonly message: string;
  }[];
}

const STUDIO_VRM_ARCHIVE_DIAGNOSTIC_PREVIEW_COUNT = 3;
const STUDIO_VRM_ARCHIVE_DIAGNOSTIC_TEXT_CHARACTERS = 160;

function boundedStudioVrmArchiveDiagnosticText(value: string): string {
  const displaySafe = Array.from(value.normalize("NFKC"), (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f)
      ? " "
      : character;
  }).join("");
  return Array.from(displaySafe
    .replace(/\s+/gu, " ")
    .trim())
    .slice(0, STUDIO_VRM_ARCHIVE_DIAGNOSTIC_TEXT_CHARACTERS)
    .join("");
}

export class StudioProjectArchiveIncompleteVrmError extends Error {
  readonly code = "vrm-archive-incomplete" as const;
  readonly missingCount: number;

  constructor(missingCount: number, diagnosticSummary: string) {
    super(
      `VRM 원본 ${missingCount}개를 안전하게 포함할 수 없어 portable archive 내보내기를 중단했어요.`
      + (diagnosticSummary ? ` ${diagnosticSummary}` : ""),
    );
    this.name = "StudioProjectArchiveIncompleteVrmError";
    this.missingCount = missingCount;
  }
}

/** A portable project archive must never silently omit an attachment-backed VRM model. */
export function assertCompleteStudioVrmProjectArchive(
  result: StudioVrmArchiveCompletenessGateInput,
): void {
  if (result.isComplete && result.missing.length === 0) return;
  const previews = result.diagnostics
    .slice(0, STUDIO_VRM_ARCHIVE_DIAGNOSTIC_PREVIEW_COUNT)
    .map(({ code, message }) => {
      const boundedCode = boundedStudioVrmArchiveDiagnosticText(code);
      const boundedMessage = boundedStudioVrmArchiveDiagnosticText(message);
      return [boundedCode, boundedMessage].filter(Boolean).join(": ");
    })
    .filter(Boolean);
  const omittedCount = Math.max(0, result.diagnostics.length - previews.length);
  const diagnosticSummary = [
    previews.join(" / "),
    omittedCount > 0 ? `외 ${omittedCount}건` : "",
  ].filter(Boolean).join(" · ");
  throw new StudioProjectArchiveIncompleteVrmError(
    result.missing.length,
    diagnosticSummary,
  );
}

export interface StudioProjectArchiveOrchestrationInput {
  readonly workId: string | null;
  readonly remixId: string | null;
  readonly currentPageId: string;
  readonly title: string;
  readonly isMobile: boolean;
  readonly projectArchiveBusy: boolean;
  readonly sharedDocumentRevision: number | null;
  readonly projectDocumentSessionScopeKey: string;
  readonly revisionProjectGenerationRef: MutableRefObject<number>;
  readonly projectDocumentSessionRef:
    MutableRefObject<StudioProjectDocumentSessionProvenance | null>;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
  /** 사용자 백업 전용 경계. 복구가 먼저 만드는 현재 문서 checkpoint에는 적용하지 않는다. */
  readonly ensureProjectBackupAvailable: () => boolean;
  /** Commit accepted deferred ink before reading the generation used by the unchanged JSON cache. */
  readonly prepareDocumentForExport?: () => Promise<unknown>;
  readonly currentStudioProjectSnapshot: () => StudioProjectSnapshot;
  /**
   * Work-scoped raster reader/replay boundary. It is optional only for projects without a surface
   * ref; an archive containing one fails closed until the owning shared document supplies it.
   */
  readonly filterMaskSurfaceArchiveDependencies?:
    StudioFilterMaskSurfaceArchiveDependencies;
  readonly loadStudioReleaseScheduleRuntime:
    () => Promise<StudioReleaseScheduleRuntime>;
  readonly normalizeStudioPublicationAnalyticsDeferred:
    (value: unknown) => Promise<StudioPublicationAnalyticsDocument>;
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly applyStudioProjectSnapshot: (project: StudioProjectFile) => Promise<boolean>;
  readonly applyStudioProjectSnapshotWithPreparedDocuments: (
    project: StudioProjectFile,
    normalizeReleaseSchedule: (value: unknown) => StudioReleaseSchedule,
    normalizeWriterRoomDocument: (value: unknown) => StudioWriterRoomDocument,
    publicationAnalytics: StudioPublicationAnalyticsDocument
  ) => boolean;
  /**
   * Injectable typed product UI seam. The orchestration runtime never falls back to native
   * confirm/prompt dialogs; an absent presenter fails closed before archive materialization.
   */
  readonly requestStudioVrmProjectArchiveUseContext?: (
    plan: Extract<StudioVrmProjectArchiveAttestationPlan, { readonly ok: true }>
  ) => Promise<StudioVrmProjectArchiveUseContextInput | null>;
  readonly setProjectArchiveBusy: (busy: boolean) => void;
  readonly setProjectArchiveStatus: (
    status: StudioProjectArchiveStatus | null
  ) => void;
  readonly setError: (message: string | null) => void;
}

export function studioVrmArchiveAttestationInputMatchesPlan(
  input: StudioVrmProjectArchiveUseContextInput,
  plan: Extract<StudioVrmProjectArchiveAttestationPlan, { readonly ok: true }>,
): boolean {
  return plan.permittedActorBases.includes(
    input.avatarPermissionBasis as (typeof plan.permittedActorBases)[number],
  )
    && input.confirmedAttributionTexts.length === plan.exactAttributionTexts.length
    && input.confirmedAttributionTexts.every(
      (text, index) => text === plan.exactAttributionTexts[index],
    );
}

export interface StudioProjectArchiveOrchestration {
  readonly handleExportProject: () => Promise<void>;
  readonly handleExportProjectArchive: () => Promise<void>;
  readonly handleImportProject: (
    file: File,
    mutationTicket: StudioEditorMutationTicket
  ) => Promise<void | "scope-changed">;
  readonly handleImportProjectArchive: (
    file: File,
    mutationTicket: StudioEditorMutationTicket
  ) => Promise<void>;
}

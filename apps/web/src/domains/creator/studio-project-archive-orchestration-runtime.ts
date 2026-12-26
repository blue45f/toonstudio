import { summarizeStudioProjectArchiveAttachments } from "./project/project-archive-dependencies";
import { sanitizeStudioPublishFileStem } from "./publishing/release-package/settings";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioFilterMaskSurfaceArchiveDependencies } from "./filter/studio-filter-mask-surface-archive";
import type { StudioEditorMutationTicket } from "./workspace/editor-scope";
import type { StudioProjectDocumentSessionProvenance } from "./project/project-document-session";
import type { StudioProjectFile } from "./project/project-file";
import type { StudioProjectSnapshot } from "./studio-project-snapshot";
import type { StudioPublicationAnalyticsDocument } from "./workspace/publication-analytics";
import type { StudioReleaseSchedule } from "./workspace/release-schedule";
import type { StudioReleaseScheduleRuntime } from "./workspace/release-schedule-loader";
import type { StudioWriterRoomDocument } from "./studio-writer-room";
import type {
  StudioVrmProjectArchiveAttestationPlan, StudioVrmProjectArchiveUseContextInput,
} from "./vrm/studio-vrm-license-product-gate";
import type { MutableRefObject } from "react";
import { frozenStatus6Text } from "./status-i18n/studio-runtime-ops-status-i18n";
import { resolveStudioProjectArchiveErrorMessage } from "./status-i18n/studio-producer-error-i18n-project-archive";
import { resolveStudioVrmPaintLibraryErrorFromCause } from "./status-i18n/studio-producer-error-i18n-vrm-paint";

/** 프로젝트 불러오기 안내 문구를 현재 로케일로 해소한다 (훅 없이 동작하는 오케스트레이션 모듈용). */
function studioProjectArchiveImportCopy(ko: string, en: string): string {
  return translateBilingualPair("creator.studio.projectArchive", ko, en);
}

const MOBILE_PROJECT_ARCHIVE_LIMITS = Object.freeze({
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

interface StudioVrmArchiveCompletenessGateInput {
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

function studioVrmArchiveAttestationInputMatchesPlan(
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

/**
 * Project JSON/archive import and export is an explicit user action. Keeping the complete
 * orchestration in this intent-loaded runtime factory leaves the always-hot canvas coordinator
 * focused on editing while retaining the existing lazy module boundaries for codecs and 3D
 * libraries.
 */
export function createStudioProjectArchiveOrchestration({
  workId,
  remixId,
  currentPageId,
  title,
  isMobile,
  projectArchiveBusy,
  sharedDocumentRevision,
  projectDocumentSessionScopeKey,
  revisionProjectGenerationRef,
  projectDocumentSessionRef,
  ensureSharedDocumentAvailableForExport,
  ensureProjectBackupAvailable,
  prepareDocumentForExport,
  currentStudioProjectSnapshot,
  filterMaskSurfaceArchiveDependencies,
  loadStudioReleaseScheduleRuntime,
  normalizeStudioPublicationAnalyticsDeferred,
  captureStudioMutationTicket,
  canApplyStudioMutation,
  applyStudioProjectSnapshot,
  applyStudioProjectSnapshotWithPreparedDocuments,
  requestStudioVrmProjectArchiveUseContext,
  setProjectArchiveBusy,
  setProjectArchiveStatus,
  setError,
}: StudioProjectArchiveOrchestrationInput): StudioProjectArchiveOrchestration {
  async function handleExportProject() {
    if (!ensureSharedDocumentAvailableForExport() || !ensureProjectBackupAvailable()) return;
    try {
      const [
        { createStudioProjectDocumentEnvelope },
        { serializeCanonicalStudioDocumentEnvelope },
        {
          captureStudioProjectDocumentSession,
          planStudioProjectDocumentSessionExport,
        },
        { inspectStudioVrmTexturePaintJsonExport },
      ] = await Promise.all([
        import("./project/project-document"),
        import("./studio-document-envelope"),
        import("./project/project-document-session"),
        import( "./vrm/studio-vrm-texture-paint-project-library"),
      ]);
      await prepareDocumentForExport?.();
      if (!ensureProjectBackupAvailable()) return;
      const exportedAt = new Date().toISOString();
      const documentId = workId
        ? `work:${workId}`
        : remixId
          ? `remix:${remixId}`
          : `draft:${currentPageId}`;
      const exportGeneration = revisionProjectGenerationRef.current;
      const sessionExport = planStudioProjectDocumentSessionExport({
        session: projectDocumentSessionRef.current,
        scopeKey: projectDocumentSessionScopeKey,
        currentGeneration: exportGeneration,
        exportedAt,
        fallbackMetadata: {
          documentId,
          revision: sharedDocumentRevision ?? 0,
          createdAt: exportedAt,
          updatedAt: exportedAt,
        },
        readCurrentProject: currentStudioProjectSnapshot,
      });
      const texturePaintNotice =
        await inspectStudioVrmTexturePaintJsonExport(sessionExport.project);
      if (!ensureProjectBackupAvailable()) return;
      if (revisionProjectGenerationRef.current !== exportGeneration) {
        setError(frozenStatus6Text("studio.frozenStatus6.archiveOrch.drawingChanged", "그림이 바뀌어 이전 내용의 백업을 멈췄어요. 다시 시도해 주세요."));
        return;
      }
      const exportEnvelope = sessionExport.directEnvelope
        ?? createStudioProjectDocumentEnvelope(
          sessionExport.project,
          sessionExport.metadata,
          sessionExport.extensions
        );
      const serialized = serializeCanonicalStudioDocumentEnvelope(exportEnvelope);
      const blob = new Blob([serialized], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${title.trim() || "toonstudio-studio-project"}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      projectDocumentSessionRef.current = captureStudioProjectDocumentSession(
        exportEnvelope,
        projectDocumentSessionScopeKey,
        exportGeneration
      );
      if (texturePaintNotice) setProjectArchiveStatus(texturePaintNotice);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `프로젝트 JSON 내보내기: ${cause.message} 대용량 원본 자산은 무결성 archive를 이용해 주세요.`
          : frozenStatus6Text("studio.frozenStatus6.archiveOrch.jsonExportFailed", "프로젝트 JSON을 만들지 못했어요. 대용량 원본 자산은 무결성 archive를 이용해 주세요.")
      );
    }
  }

  async function handleExportProjectArchive() {
    if (!ensureSharedDocumentAvailableForExport() || !ensureProjectBackupAvailable()) return;
    if (projectArchiveBusy) return;
    const exportMutationTicket = captureStudioMutationTicket();
    if (!canApplyStudioMutation(exportMutationTicket)) return;
    setProjectArchiveBusy(true);
    setProjectArchiveStatus(null);
    let archiveExportController: AbortController | null = null;
    try {
      archiveExportController = new AbortController();
      const exportGeneration = revisionProjectGenerationRef.current;
      const { sourceProject, currentVrmProject } = await (await import("./scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-vrm-archive")).prepareStudioSixPassVrmArchiveSnapshot(currentStudioProjectSnapshot);
      const [
        { buildStudioProjectArchiveWithVerifiedBg3dModels },
        { prepareStudioReferenceBoardArchiveExport },
        {
          collectStudioVrmProjectArchiveReferences,
          prepareStudioVrmProjectArchiveExport,
          prepareStudioVrmProjectArchiveUseContextAttestation,
        },
        { createStudioVrmProjectArchiveUseContextReceipt },
        {
          prepareStudioVrmTexturePaintProjectArchiveExport,
          presentStudioVrmTexturePaintProjectArchiveExport,
        },
        {
          hasStudioFilterMaskSurfaceArchiveReferences,
          prepareStudioFilterMaskSurfaceArchiveExport,
        },
        {
          hasStudioLinked3dPassProjectArchiveReferences,
          prepareStudioLinked3dPassProjectArchiveExport,
        },
        { acquireStudioLinked3dPassProductAuthority },
        { parseStudioProjectFile },
        { downloadBlob },
      ] = await Promise.all([
        import( "./bg3d/studio-bg3d-project-library"),
        import("./workspace/reference-board-archive"),
        import( "./vrm/studio-vrm-project-library"),
        import( "./vrm/studio-vrm-license-product-gate"),
        import( "./vrm/studio-vrm-texture-paint-project-library"),
        import( "./filter/studio-filter-mask-surface-archive"),
        import("./workspace/linked-3d-pass-project-archive"),
        import("./workspace/linked-3d-pass-product-authority"),
        import("./project/project-file"),
        import("./export/studio-export"),
      ]);
      const sourceVrmFingerprint = JSON.stringify(
        collectStudioVrmProjectArchiveReferences(sourceProject).map((reference) => ({
          hash: reference.hash,
          pointer: reference.pointer,
          model: reference.model,
        })),
      );
      const attestationPlan = await prepareStudioVrmProjectArchiveUseContextAttestation(
        sourceProject,
      );
      if (!attestationPlan.ok) throw new Error(attestationPlan.message);
      if (
        !canApplyStudioMutation(exportMutationTicket)
        || revisionProjectGenerationRef.current !== exportGeneration
      ) {
        throw new Error("VRM archive 확인을 열기 전에 프로젝트 범위가 변경됐어요.");
      }
      let vrmUseContextReceipt = null;
      if (attestationPlan.modelCount > 0) {
        if (!requestStudioVrmProjectArchiveUseContext) {
          throw new Error(
            "VRM 원본 이용 맥락을 구조화해 확인할 Studio 승인 화면을 사용할 수 없어 portable archive 내보내기를 중단했어요.",
          );
        }
        const attestationInput = await requestStudioVrmProjectArchiveUseContext(attestationPlan);
        if (attestationInput === null) {
          setProjectArchiveStatus({
            tone: "warn",
            text: "VRM archive 내보내기를 취소했어요. 프로젝트와 원본 자산은 변경되지 않았어요.",
          });
          setError(null);
          return;
        }
        if (!studioVrmArchiveAttestationInputMatchesPlan(attestationInput, attestationPlan)) {
          throw new Error("VRM archive 이용 맥락 확인이 원본 고지와 일치하지 않아요.");
        }
        vrmUseContextReceipt = createStudioVrmProjectArchiveUseContextReceipt(attestationInput);
      }
      const currentVrmFingerprint = JSON.stringify(
        collectStudioVrmProjectArchiveReferences(currentVrmProject()).map(
          (reference) => ({
            hash: reference.hash,
            pointer: reference.pointer,
            model: reference.model,
          }),
        ),
      );
      if (
        !canApplyStudioMutation(exportMutationTicket)
        || revisionProjectGenerationRef.current !== exportGeneration
        || currentVrmFingerprint !== sourceVrmFingerprint
      ) {
        throw new Error("VRM archive 확인 중 프로젝트가 변경되어 오래된 내보내기를 취소했어요.");
      }
      // Fail before any other archive materializer touches bytes. Filter-mask projection is then
      // allowed to normalize the project, but its final snapshot must pass the same gate again so
      // the VRM attachments always cover the exact project that reaches project.json.
      let vrmArchive = await prepareStudioVrmProjectArchiveExport(
        sourceProject,
        {},
        vrmUseContextReceipt,
      );
      assertCompleteStudioVrmProjectArchive(vrmArchive);
      let project: unknown = sourceProject;
      if (hasStudioFilterMaskSurfaceArchiveReferences(sourceProject)) {
        if (!workId || !filterMaskSurfaceArchiveDependencies) {
          throw new Error(
            "공동 작품의 필터 마스크 원본을 확인할 수 없어 portable archive 내보내기를 중단했어요."
          );
        }
        const filterMaskArchive = await prepareStudioFilterMaskSurfaceArchiveExport({
          project: sourceProject,
          workId,
          generation: exportGeneration,
          signal: archiveExportController.signal,
          limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
          isCurrent: ({ workId: guardedWorkId, generation }) => (
            guardedWorkId === workId
            && generation === exportGeneration
            && revisionProjectGenerationRef.current === exportGeneration
          ),
        }, filterMaskSurfaceArchiveDependencies);
        project = filterMaskArchive.project;
      }
      if (project !== sourceProject) {
        vrmArchive = await prepareStudioVrmProjectArchiveExport(
          project,
          {},
          vrmUseContextReceipt,
        );
        assertCompleteStudioVrmProjectArchive(vrmArchive);
      }
      if (
        !canApplyStudioMutation(exportMutationTicket)
        || revisionProjectGenerationRef.current !== exportGeneration
      ) {
        throw new Error("프로젝트가 변경되어 오래된 archive 내보내기를 취소했어요.");
      }
      const referenceArchive = await prepareStudioReferenceBoardArchiveExport(project);
      const texturePaintAttachments =
        await prepareStudioVrmTexturePaintProjectArchiveExport({
          project,
          canonicalProject: project,
          limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
        });
      const { prepareStudioBundleWorkAssetArchiveExport } = await import("./catalog/studio-bundle-project-archive");
      const bundleWorkAttachments = await prepareStudioBundleWorkAssetArchiveExport({ project, workId, signal: archiveExportController.signal, limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined });
      const preparedAttachments = [
        ...bundleWorkAttachments,
        ...referenceArchive.attachments,
        ...vrmArchive.attachments,
        ...texturePaintAttachments,
      ];
      const consumedAttachmentBudget = summarizeStudioProjectArchiveAttachments(
        preparedAttachments,
      );
      const linked3dProject = parseStudioProjectFile(project);
      const linked3dPassAttachments = hasStudioLinked3dPassProjectArchiveReferences(linked3dProject)
        ? await prepareStudioLinked3dPassProjectArchiveExport({
            project: linked3dProject,
            authority: await acquireStudioLinked3dPassProductAuthority(),
            limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
            consumedAttachmentBytes: consumedAttachmentBudget.bytes,
            consumedAttachmentCount: consumedAttachmentBudget.count,
            signal: archiveExportController.signal,
            isCurrent: () => revisionProjectGenerationRef.current === exportGeneration,
          })
        : [];
      const { prepareStudioPsdSourceArchiveExport } = await import("./export/studio-psd-source-archive");
      const psdAttachments = await prepareStudioPsdSourceArchiveExport(linked3dProject);
      const result = await buildStudioProjectArchiveWithVerifiedBg3dModels({
        project: linked3dProject,
        attachments: [
          ...bundleWorkAttachments,
          ...psdAttachments,
          ...referenceArchive.attachments,
          ...vrmArchive.attachments,
          ...texturePaintAttachments,
          ...linked3dPassAttachments,
        ],
      }, {
        limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
        crc32ExecutionMode: "worker", signal: archiveExportController.signal,
      });
      const downloadVrmFingerprint = JSON.stringify(
        collectStudioVrmProjectArchiveReferences(currentVrmProject()).map(
          (reference) => ({
            hash: reference.hash,
            pointer: reference.pointer,
            model: reference.model,
          }),
        ),
      );
      if (
        !canApplyStudioMutation(exportMutationTicket)
        || revisionProjectGenerationRef.current !== exportGeneration
        || downloadVrmFingerprint !== sourceVrmFingerprint
      ) {
        throw new Error("프로젝트가 변경되어 오래된 archive 다운로드를 취소했어요.");
      }
      const warningCount = result.diagnostics.filter(
        (item) => item.severity === "warning"
      ).length;
      const fileName = `${sanitizeStudioPublishFileStem(title, {
        fallback: "toonstudio-studio-project",
      })}.toonproject.zip`;
      if (!ensureProjectBackupAvailable()) return;
      downloadBlob(result.blob, fileName);
      setProjectArchiveStatus(
        presentStudioVrmTexturePaintProjectArchiveExport({
          isSelfContained: result.isSelfContained,
          attachmentCount: result.manifest.attachments.length,
          warningCount,
          missingReferenceCount: referenceArchive.missing.length,
          missingVrmCount: vrmArchive.missing.length,
        })
      );
      setError(null);
    } catch (cause) {
      const message = resolveStudioVrmPaintLibraryErrorFromCause(cause) ?? resolveStudioProjectArchiveErrorMessage(cause, frozenStatus6Text("studio.frozenStatus6.archiveOrch.createFailed", "프로젝트 archive를 만들지 못했어요."));
      setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "export" });
      setError(message);
    } finally {
      archiveExportController?.abort();
      setProjectArchiveBusy(false);
    }
  }

  async function handleImportProject(
    file: File,
    mutationTicket: StudioEditorMutationTicket
  ): Promise<void | "scope-changed"> {
    try {
      if (!canApplyStudioMutation(mutationTicket)) return "scope-changed";
      const text = await file.text();
      const [
        { parseStudioProjectDocument },
        { captureStudioProjectDocumentSession },
        { auditStudioVrmTexturePaintJsonImport },
        { hasStudioLinked3dPassProjectArchiveReferences },
      ] = await Promise.all([
        import("./project/project-document"),
        import("./project/project-document-session"),
        import( "./vrm/studio-vrm-texture-paint-project-library"),
        import("./workspace/linked-3d-pass-project-archive"),
      ]);
      if (!canApplyStudioMutation(mutationTicket)) return "scope-changed";
      const loaded = await parseStudioProjectDocument(text, file.name);
      if (!canApplyStudioMutation(mutationTicket)) return "scope-changed";
      if (hasStudioLinked3dPassProjectArchiveReferences(loaded.project)) {
        throw new Error(
          "연결형 3D pass가 있는 프로젝트 JSON은 PNG 바이트를 포함하지 않아요. self-contained .toonproject.zip archive로 불러와 주세요.",
        );
      }
      const texturePaintPresentation =
        await auditStudioVrmTexturePaintJsonImport(loaded.project);
      if (!canApplyStudioMutation(mutationTicket)) return "scope-changed";
      if (!(await applyStudioProjectSnapshot(loaded.project))) return canApplyStudioMutation(mutationTicket) ? undefined : "scope-changed";
      projectDocumentSessionRef.current =
        loaded.source === "canonical-envelope"
          ? captureStudioProjectDocumentSession(
              loaded.envelope,
              projectDocumentSessionScopeKey,
              revisionProjectGenerationRef.current
            )
          : null;
      const migrated =
        loaded.source === "canonical-envelope" && loaded.receipt.migrated;
      const importNotice = texturePaintPresentation.notice;
      const importCompletionMessage = studioProjectArchiveImportCopy(
        migrated
          ? "이전 버전 프로젝트를 안전하게 변환해 불러왔어요."
          : "프로젝트 불러오기가 완료됐어요.",
        migrated
          ? "Safely converted and loaded a project from a previous version."
          : "The project has been loaded.",
      );
      setProjectArchiveStatus({
        tone: importNotice?.tone ?? "good",
        text: importNotice
          ? `${importCompletionMessage} ${importNotice.text}`
          : importCompletionMessage,
      });
      setError(null);
    } catch (error) {
      const message = resolveStudioVrmPaintLibraryErrorFromCause(error) ?? resolveStudioProjectArchiveErrorMessage(error, studioProjectArchiveImportCopy("프로젝트 파일을 읽는 도중 오류가 발생했어요.", "Something went wrong while reading the project file."));
      setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "open" });
      setError(message);
    }
  }

  async function handleImportProjectArchive(
    file: File,
    mutationTicket: StudioEditorMutationTicket
  ) {
    if (projectArchiveBusy) return;
    setProjectArchiveBusy(true);
    setProjectArchiveStatus(null);
    try {
      const [
        { importStudioProjectArchive },
        {
          installPreparedStudioBg3dProjectArchiveModelsAndApply,
          prepareStudioBg3dProjectArchiveImport,
        },
        {
          installPreparedStudioReferenceBoardArchiveImportAndApply,
          prepareStudioReferenceBoardArchiveImport,
        },
        {
          installPreparedStudioVrmProjectArchiveImportAndApply,
          restoreStudioVrmProjectArchiveImport,
        },
        {
          installPreparedStudioVrmTexturePaintProjectArchiveImportAndApply,
          prepareStudioVrmTexturePaintProjectArchiveImport,
          presentStudioVrmTexturePaintProjectArchiveImport,
        },
        {
          hasStudioLinked3dPassProjectArchiveReferences,
          restoreStudioLinked3dPassProjectArchiveImport,
        },
        { acquireStudioLinked3dPassProductAuthority },
        { runStudioProjectArchiveFinalInstallExclusive },
        { normalizeStudioReleaseSchedule },
        { normalizeStudioWriterRoomDocument },
      ] = await Promise.all([
        import("./project/project-archive"),
        import( "./bg3d/studio-bg3d-project-library"),
        import("./workspace/reference-board-archive"),
        import( "./vrm/studio-vrm-project-library"),
        import( "./vrm/studio-vrm-texture-paint-project-library"),
        import("./workspace/linked-3d-pass-project-archive"),
        import("./workspace/linked-3d-pass-product-authority"),
        import("./project/project-archive-final-install-lock"),
        loadStudioReleaseScheduleRuntime(),
        import("./studio-writer-room"),
      ]);
      const result = await importStudioProjectArchive(file, {
        rehydrateDataUrls: true,
        limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
      });
      if (!canApplyStudioMutation(mutationTicket)) return;
      const preparedReferences = await prepareStudioReferenceBoardArchiveImport(result);
      const restoredResult = {
        ...result,
        project: preparedReferences.project,
        canonicalProject: preparedReferences.canonicalProject,
      };
      const preparedVrmModels = await restoreStudioVrmProjectArchiveImport(restoredResult);
      if (!canApplyStudioMutation(mutationTicket)) return;
      const preparedTexturePaint = await prepareStudioVrmTexturePaintProjectArchiveImport({
        project: preparedVrmModels.project,
        canonicalProject: preparedVrmModels.canonicalProject,
        manifest: result.manifest,
        attachments: result.attachments,
      });
      if (!canApplyStudioMutation(mutationTicket)) return;
      const portableResult = {
        ...restoredResult,
        project: preparedVrmModels.project,
        canonicalProject: preparedVrmModels.canonicalProject,
      };
      const preparedBg3dModels = prepareStudioBg3dProjectArchiveImport(
        portableResult,
        {
          limits: isMobile ? MOBILE_PROJECT_ARCHIVE_LIMITS : undefined,
          verification: { profile: isMobile ? "mobile" : "desktop" },
        },
      );
      const publicationAnalyticsDocument =
        await normalizeStudioPublicationAnalyticsDeferred(
          portableResult.project.publicationAnalytics
        );
      if (!canApplyStudioMutation(mutationTicket)) return;
      let projectApplied = false;
      let vrmCommitCompleted = false;
      let vrmInstalledCount = 0;
      let vrmReusedCount = 0;
      let vrmUnresolvedCount = 0;
      let referenceInstalledCount = 0;
      let referenceReusedCount = 0;
      let referenceUnresolvedCount = 0;
      let background3dInstalledCount = 0;
      let restoredTexturePaint = preparedTexturePaint.status === "ready"
        ? {
            status: "ready" as const,
            sceneFingerprint: preparedTexturePaint.sceneFingerprint,
            installed: 0,
            reused: 0,
            diagnostics: [] as readonly [],
          }
        : {
            status: "unresolved" as const,
            sceneFingerprint: preparedTexturePaint.sceneFingerprint,
            installed: 0 as const,
            reused: 0 as const,
            diagnostics: preparedTexturePaint.diagnostics,
          };
      const installAndApply = async (project: StudioProjectFile) => {
        if (!canApplyStudioMutation(mutationTicket)) return false;
        const { installStudioPsdSourceArchive } = await import("./export/studio-psd-source-archive");
        await installStudioPsdSourceArchive(result);
        if (!canApplyStudioMutation(mutationTicket)) return false;
        const referenceCommit = await installPreparedStudioReferenceBoardArchiveImportAndApply(
          preparedReferences,
          project,
          async (preparedReferenceProject) => {
            if (!canApplyStudioMutation(mutationTicket)) return false;
            const textureCommit =
              await installPreparedStudioVrmTexturePaintProjectArchiveImportAndApply(
                preparedTexturePaint,
                preparedReferenceProject,
                async (preparedTextureProject) => {
                  if (!canApplyStudioMutation(mutationTicket)) return false;
                  const vrmCommit = await installPreparedStudioVrmProjectArchiveImportAndApply(
                    preparedVrmModels,
                    preparedTextureProject,
                    async (preparedVrmProject) => {
                      if (!canApplyStudioMutation(mutationTicket)) return false;
                      const bg3dCommit =
                        await installPreparedStudioBg3dProjectArchiveModelsAndApply(
                          preparedBg3dModels,
                          preparedVrmProject,
                          (preparedProject) => {
                            if (!canApplyStudioMutation(mutationTicket)) return false;
                            projectApplied = applyStudioProjectSnapshotWithPreparedDocuments(
                              preparedProject,
                              normalizeStudioReleaseSchedule,
                              normalizeStudioWriterRoomDocument,
                              publicationAnalyticsDocument,
                            );
                            return projectApplied;
                          },
                          { didApply: (value) => value !== false },
                        );
                      if (bg3dCommit.applyResult === false) return false;
                      background3dInstalledCount = bg3dCommit.records.length;
                      return bg3dCommit;
                    },
                    { didApply: (value) => value !== false },
                  );
                  if (vrmCommit.applyResult === false) return false;
                  vrmInstalledCount = vrmCommit.installed.length;
                  vrmReusedCount = vrmCommit.reused.length;
                  vrmUnresolvedCount = vrmCommit.unresolved.length;
                  vrmCommitCompleted = true;
                  return vrmCommit;
                },
                { didApply: (value) => value !== false },
              );
            if (textureCommit.applyResult === false) return false;
            restoredTexturePaint = textureCommit.status === "ready"
              ? {
                  status: "ready" as const,
                  sceneFingerprint: textureCommit.sceneFingerprint,
                  installed: textureCommit.installed,
                  reused: textureCommit.reused,
                  diagnostics: [] as readonly [],
                }
              : {
                  status: "unresolved" as const,
                  sceneFingerprint: textureCommit.sceneFingerprint,
                  installed: 0 as const,
                  reused: 0 as const,
                  diagnostics: textureCommit.diagnostics,
                };
            return textureCommit;
          },
          { didApply: (value) => value !== false },
        );
        if (referenceCommit.applyResult === false) return false;
        referenceInstalledCount = referenceCommit.installed.length;
        referenceReusedCount = referenceCommit.reused.length;
        referenceUnresolvedCount = referenceCommit.unresolved.length;
        return { records: [] as readonly [] };
      };
      const installed = await runStudioProjectArchiveFinalInstallExclusive(async () => {
        // Preparation is read-only and may run concurrently. Revalidate only after this import owns
        // the origin-wide final transaction, before any provisional library row or CAS owner exists.
        if (!canApplyStudioMutation(mutationTicket)) return false;
        return hasStudioLinked3dPassProjectArchiveReferences(portableResult.project)
          ? await restoreStudioLinked3dPassProjectArchiveImport({
              archive: {
                project: portableResult.project,
                attachments: result.attachments,
              },
              authority: await acquireStudioLinked3dPassProductAuthority(),
              apply: installAndApply,
            })
          : await installAndApply(portableResult.project);
      });
      if (!projectApplied || installed === false || !vrmCommitCompleted) return;
      const warningCount = result.diagnostics.filter(
        (item) => item.severity === "warning"
      ).length;
      const texturePaintArchivePresentation =
        presentStudioVrmTexturePaintProjectArchiveImport({
          isSelfContained: result.isSelfContained,
          attachmentCount: result.attachments.size,
          warningCount,
          referenceInstalled: referenceInstalledCount,
          referenceReused: referenceReusedCount,
          referenceUnresolved: referenceUnresolvedCount,
          vrmInstalled: vrmInstalledCount,
          vrmReused: vrmReusedCount,
          vrmUnresolved: vrmUnresolvedCount,
          background3dInstalled: background3dInstalledCount,
          texturePaint: restoredTexturePaint,
        });
      setProjectArchiveStatus(texturePaintArchivePresentation.notice);
      setError(null);
    } catch (cause) {
      const message = resolveStudioVrmPaintLibraryErrorFromCause(cause) ?? resolveStudioProjectArchiveErrorMessage(cause, frozenStatus6Text("studio.frozenStatus6.archiveOrch.readFailed", "프로젝트 archive를 읽지 못했어요."));
      setProjectArchiveStatus({ tone: "bad", text: message, failureDuring: "open" });
      setError(message);
    } finally {
      setProjectArchiveBusy(false);
    }
  }

  return {
    handleExportProject,
    handleExportProjectArchive,
    handleImportProject,
    handleImportProjectArchive,
  };
}

import { markedFramingOverviewLayout } from "./studio-stage-framing-export";
import { creditedStageShotArchivePngs, creditedStageShotArchivePsds, creditedStageShotFile, type StageShotFileFormat } from "./studio-stage-shot-file";

import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dShotBatchBuildOptions, StudioBg3dShotBatchContactSheet, StudioBg3dShotBatchContactSheetFallback } from "./studio-bg3d-shot-batch";
import type { StudioBg3dShotBatchProgress } from "./studio-bg3d-shot-batch-export-run";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import type { StudioBg3dShotBatchPlan } from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dShotBatchRecoverySession } from "./studio-bg3d-shot-batch-recovery-store";
import type { StudioBg3dShotBatchRuntime } from "./studio-bg3d-shot-batch-runtime-loader";
import type { StudioBg3dShotContactSheetImage } from "./studio-bg3d-shot-contact-sheet-contract";

const STUDIO_BG3D_SHOT_CONTACT_SHEET_PASS_PRIORITY: readonly StudioBg3dShotBatchPass[] = [
  "lt-composite", "beauty", "color", "tone", "main-line", "texture-line", "depth",
];

type BatchFileInput = Pick<StudioBg3dShotBatchRecoverySession, "images" | "skippedArtifacts" | "layeredPsds" | "psdFallbacks"> & {
  runtime: StudioBg3dShotBatchRuntime;
  batchPlan: StudioBg3dShotBatchPlan;
  currentDocument: StudioBg3dSceneDocument;
  batchSourceRevision: string;
  currentSceneFile?: StageShotFileFormat;
  markedFramingExport?: boolean;
  signal: AbortSignal;
  accumulatedArtifactBytes: number;
  assertRecoveryAccess: () => Promise<void>;
  setShotBatchProgress: (value: StudioBg3dShotBatchProgress) => void;
};

/** 콘택트 시트는 만들 수 있을 때만 넣는다. 원본 컷과 저작자 표기는 항상 보존한다. */
export async function createStudioBg3dShotBatchFile({
  runtime, batchPlan, currentDocument, batchSourceRevision, currentSceneFile, markedFramingExport, signal,
  images, skippedArtifacts, layeredPsds, psdFallbacks, accumulatedArtifactBytes, assertRecoveryAccess, setShotBatchProgress,
}: BatchFileInput) {
  const {
    STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES,
    buildStudioBg3dShotBatchArchiveInWorker, buildStudioBg3dShotContactSheetsInWorker, projectStudioBg3dShotBatchPlanForPublicArchive,
  } = runtime;
  let contactSheets: StudioBg3dShotBatchContactSheet[] = [];
  let contactSheetFallback: StudioBg3dShotBatchContactSheetFallback | undefined;
  if (batchPlan.includeContactSheet) {
    const imageByKey = new Map(images.map((image) => [
      `${image.shotId}:${image.pass ?? image.output ?? "beauty"}`,
      image,
    ] as const));
    const contactSources: StudioBg3dShotContactSheetImage[] = [];
    for (const shot of batchPlan.shots) {
      for (const pass of STUDIO_BG3D_SHOT_CONTACT_SHEET_PASS_PRIORITY) {
        const image = imageByKey.get(`${shot.shotId}:${pass}`);
        if (!image) continue;
        const { shotId, shotName, width, height, png } = image;
        contactSources.push({ shotId, shotName, width, height, png });
        break;
      }
    }
    if (contactSources.length !== batchPlan.shots.length) {
      contactSheetFallback = "source-unavailable";
    } else if (typeof Worker !== "function") {
      contactSheetFallback = "unavailable";
    } else {
      setShotBatchProgress({
        stage: "contact",
        completed: 0,
        total: contactSources.length,
        label: "콘택트 시트 준비",
      });
      try {
        const result = await buildStudioBg3dShotContactSheetsInWorker(
          contactSources,
          {
            layout: markedFramingExport ? markedFramingOverviewLayout(contactSources) : undefined,
            signal,
            timeoutMs: 120_000,
            onProgress: (progress) => setShotBatchProgress({
              stage: "contact",
              completed: progress.completedShots,
              total: progress.totalShots,
              label: `콘택트 시트 ${progress.completedSheets}/${progress.totalSheets}장`,
            }),
          },
        );
        const contactBytes = result.sheets.reduce((total, sheet) => total + sheet.png.size, 0);
        if (accumulatedArtifactBytes + contactBytes > STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES) {
          contactSheetFallback = "budget";
        } else {
          contactSheets = [...result.sheets];
        }
      } catch (cause) {
        if (cause instanceof Error && cause.name === "AbortError") throw cause;
        contactSheetFallback = cause instanceof Error && cause.name === "NotSupportedError"
          ? "unavailable"
          : "worker-failed";
      }
    }
  }

  await assertRecoveryAccess();
  let file: { blob: Blob; name: string; credit?: string };
  if (currentSceneFile) {
    file = await creditedStageShotFile(currentSceneFile, images, layeredPsds, currentDocument);
  } else {
    const creditedImages = await creditedStageShotArchivePngs(images, currentDocument, signal);
    const creditedContactSheets = await creditedStageShotArchivePngs(contactSheets, currentDocument, signal);
    const creditedLayeredPsds = await creditedStageShotArchivePsds(layeredPsds, currentDocument, signal);
    const archiveProgress = (completed: number, total: number) => setShotBatchProgress({ stage: "archive", completed, total, label: "ZIP 패키지 생성" });
    archiveProgress(0, creditedImages.length + creditedLayeredPsds.length + creditedContactSheets.length + 1);
    const archiveOptions: StudioBg3dShotBatchBuildOptions = {
      signal,
      manifest: {
        publicRenderPlan: await projectStudioBg3dShotBatchPlanForPublicArchive(batchPlan, {
          appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1,
          sourceRevision: batchSourceRevision,
        }),
        skippedArtifacts, psdFallbacks, ...(contactSheetFallback ? { contactSheetFallback } : {}),
      },
      layeredPsds: creditedLayeredPsds, contactSheets: creditedContactSheets,
      onProgress: progress => archiveProgress(progress.completedFiles, progress.totalFiles),
    };
    const archive = await buildStudioBg3dShotBatchArchiveInWorker(creditedImages, archiveOptions);
    file = { blob: archive, name: markedFramingExport
      ? `toonstudio-framing-${batchPlan.shots.length}.zip` : "toonstudio-3d-shot-passes.zip" };
  }
  return { file, contactSheet: contactSheets.length ? "included" as const : contactSheetFallback };
}

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { assertStudioDraftExportScope, countStudioPublicationDrafts } from "./studio-draft-export";
import { readStudioStageFromOriginals } from "../canvas/studio-stage-document-view";
import { projectStudioFilterMaskElementsForServerSave, projectStudioFilterMaskPagesForServerSave } from "../filter/studio-filter-mask-surface-projection";
import { serializeDocumentMaster, type DocumentMaster } from "../workspace/master-page";
import type { StudioPageSavePipelineDeps } from "../studio-page-save-pipeline";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/** The approved raster and the public draft policy use the same immutable authoring snapshot. */
export function prepareStudioSaveSnapshot(deps: Pick<StudioPageSavePipelineDeps, "pages" | "pagesHistoryRef" | "pagesHiRef" | "master" | "getCurrentMaster">) {
  const history = deps.pagesHistoryRef.current;
  const historyIndex = Math.max(0, Math.min(deps.pagesHiRef.current, Math.max(0, history.length - 1)));
  return {
    historyIndex,
    pages: history[historyIndex] ?? deps.pages,
    master: deps.master,
    stillCurrent: () => deps.pagesHistoryRef.current === history && deps.pagesHiRef.current === historyIndex
      && (!deps.getCurrentMaster || deps.getCurrentMaster() === deps.master),
  };
}

export const studioSaveSnapshotChangedMessage = (): string => translateBilingualPair(
  "studio.draftExport",
  "저장할 페이지나 공통 레이어가 바뀌었어요. 최신 원고를 확인하고 다시 저장해 주세요.",
  "The page or master layers changed. Review the latest manuscript and save again.",
);

type StudioSaveSnapshot = ReturnType<typeof prepareStudioSaveSnapshot>;
type StudioPublicationCaptureBindings = Pick<StudioPageSavePipelineDeps,
  "studioCrdtDocumentRef" | "sharedDocument" | "loadedWork" | "draftScope" | "captureReadyStageForPage" | "setCurrentPageId" | "effScale">;

/** Canonical pages stay intact. Only validated, explicitly chosen public draft IDs accompany the pixels. */
export async function captureStudioSavePublicationSnapshot(
  snapshot: StudioSaveSnapshot, deps: StudioPublicationCaptureBindings, status: "draft" | "published",
  saveScopeStillCurrent: () => boolean, mutationStillCurrent: () => boolean,
) {
  const assertSnapshotCurrent = () => {
    if (!snapshot.stillCurrent() || !mutationStillCurrent()) throw new Error(studioSaveSnapshotChangedMessage());
  };
  // Render-only Blob URLs never cross the canonical save boundary. Once a referenced immutable
  // mask is present in the exact CRDT raster registry, its inline fallback is redundant.
  const crdtDocument = deps.studioCrdtDocumentRef.current;
  const isDurableFilterMaskSurface = (surfaceId: string) =>
    (crdtDocument?.getRasterOperationLog(surfaceId) ?? null) !== null;
  const serverSavePages = projectStudioFilterMaskPagesForServerSave(snapshot.pages, isDurableFilterMaskSurface);
  const serverSaveMaster: DocumentMaster<El> = {
    ...snapshot.master,
    elements: projectStudioFilterMaskElementsForServerSave(snapshot.master.elements, isDurableFilterMaskSurface),
  };
  const serializedMaster = serializeDocumentMaster(serverSaveMaster);
  const { readStudioPublicDraftProjection, buildStudioPublicDraftProjection, assertStudioPublicDraftProjection, StudioPublicDraftProjectionError } =
    await import("@toonstudio/contracts/studio-public-draft-projection");
  const previous = readStudioPublicDraftProjection(deps.sharedDocument?.document.doc ?? deps.loadedWork?.doc);
  const publicSave = status === "published" || deps.sharedDocument?.document.status === "published" || deps.loadedWork?.status === "published";
  const requiresExactCapture = publicSave || previous !== null;
  // A legacy document with no drafts and no previous public policy needs no new reader fence.
  const requiresPolicy = previous !== null || (publicSave && countStudioPublicationDrafts(serverSavePages, serverSaveMaster.elements) > 0);
  assertSnapshotCurrent();
  if (requiresExactCapture && !deps.draftScope) throw new Error(translateBilingualPair(
    "studio.draftExport", "게시할 밑그림의 포함 여부를 확인하지 못했어요. 다시 저장해 주세요.",
    "The choice to include drafts could not be confirmed. Save again.",
  ));
  if (requiresExactCapture) assertStudioDraftExportScope(deps.draftScope);
  let publicDraftProjection: ReturnType<typeof buildStudioPublicDraftProjection> | undefined;
  try {
    if (requiresPolicy) publicDraftProjection = buildStudioPublicDraftProjection({ pagesList: serverSavePages, master: serializedMaster },
      deps.draftScope?.exclude ? "exclude" : "include", previous?.rasterOnly && deps.draftScope?.exclude ? { rasterOnly: true } : undefined);
  } catch (error) {
    if (!(error instanceof StudioPublicDraftProjectionError)) throw error;
    const { studioDraftProjectionNotice } = await import("./studio-draft-projection-notice");
    throw studioDraftProjectionNotice(error, snapshot.pages, snapshot.master.elements);
  }
  const pageImages: string[] = [];
  for (const page of snapshot.pages) {
    if (!saveScopeStillCurrent()) return null;
    assertSnapshotCurrent();
    deps.setCurrentPageId(page.id);
    let captureConfirmed = false;
    const stage = await deps.captureReadyStageForPage(page, deps.draftScope, (readyPage: PageState, readyMaster: DocumentMaster<El>) => {
      if (readyPage !== page || readyMaster !== snapshot.master) throw new Error(studioSaveSnapshotChangedMessage());
      captureConfirmed = true;
    });
    if (!saveScopeStillCurrent()) return null;
    assertSnapshotCurrent();
    if (requiresExactCapture && !captureConfirmed) throw new Error(studioSaveSnapshotChangedMessage());
    if (requiresExactCapture) assertStudioDraftExportScope(deps.draftScope);
    pageImages.push(readStudioStageFromOriginals(stage, 1, () => stage.toDataURL({ pixelRatio: 1 / deps.effScale })));
  }
  return {
    pageImages, serverSavePages, serializedMaster, publicDraftProjection,
    assertPayloadCurrent(document: unknown) {
      if (requiresExactCapture) assertSnapshotCurrent();
      if (publicDraftProjection) assertStudioPublicDraftProjection(document);
    },
  };
}

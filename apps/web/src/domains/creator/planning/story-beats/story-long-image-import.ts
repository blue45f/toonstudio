import "./story-production-i18n";
import { STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { inspectPanelSourceHeader, panelImportPixelLimit, readPanelSourceEnvironment } from "../../panel-detect/panel-source-image";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { storyDocumentContentKey } from "./story-document-validation";
import { storyImageFingerprint } from "./story-image-generation";
import { translateNow as t } from "@/shared/lib/i18n";
import { assertStoryImageRect, compareStoryLongImageOverlaps, mapStoryLongImageRect, planStoryLongImageWindows, STORY_LONG_IMAGE_LIMITS, type StoryLongImagePanel, type StoryLongImageSource, type StoryLongImageWindow } from "./story-long-image-plan";
import { cropStoryLongImageInWorker } from "./story-long-image-worker-client";
import { isStoryVisionSelectionCurrent, requestStoryVisionJson, type StoryVisionSelection } from "./story-vision-request";

const normalizedPanel = z.object({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1), width: z.number().finite().positive().max(1), height: z.number().finite().positive().max(1), description: z.string().trim().min(1).max(2_000) }).strict();
const windowResponse = z.object({ panels: z.array(normalizedPanel).max(100) }).strict();
export interface StoryLongImageCandidate {
  readonly inputFingerprint: string;
  readonly source: StoryLongImageSource;
  readonly selection: StoryVisionSelection;
  readonly panels: readonly (StoryLongImagePanel & { readonly dataUrl: string })[];
}
export function storyLongImageDocumentFingerprint(document: PlotrDocumentState): string { return storyImageFingerprint(storyDocumentContentKey(document)); }

export function parseStoryLongImageWindow(value: unknown, window: StoryLongImageWindow): readonly Omit<StoryLongImagePanel, "overlaps">[] {
  const response = windowResponse.safeParse(value);
  if (!response.success) throw new Error(t("storyProduction.theImageSplitResponseContainsInvalidCoordinatesOrDescriptions"));
  try { return response.data.panels.map((panel, index) => ({ id: `window-${window.index}-panel-${index}`, windowIndex: window.index,
    rect: mapStoryLongImageRect(window, panel), description: panel.description })); }
  catch { throw new Error(t("storyProduction.theImageSplitResponseContainsInvalidCoordinatesOrDescriptions")); }
}

function imageDataUrl(bytes: ArrayBuffer, mime: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal.removeEventListener("abort", abort);
    const abort = () => { reader.abort(); cleanup(); reject(new DOMException("Aborted", "AbortError")); };
    reader.onerror = () => { cleanup(); reject(new Error(t("storyProduction.cropEncodingFailed"))); };
    reader.onload = () => { cleanup(); if (signal.aborted) reject(new DOMException("Aborted", "AbortError")); else if (typeof reader.result === "string" && reader.result.startsWith(`data:${mime};base64,`)) resolve(reader.result); else reject(new Error(t("storyProduction.cropEncodingFailed"))); };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort(); else reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}

/** Worker는 고정된 프로토콜 오류를 내며 사용자 화면은 현재 언어로 설명한다. */
async function cropForReview(request: Parameters<typeof cropStoryLongImageInWorker>[0], signal: AbortSignal) {
  try { return await cropStoryLongImageInWorker(request, signal); }
  catch { signal.throwIfAborted(); throw new Error(t("storyProduction.cropFailed")); }
}

/** 실제 창 이미지로만 분석하고, 실제 PNG 크롭을 검토 후보로 돌려준다. 문서를 쓰지 않는다. */
export async function requestStoryLongImageImport(document: PlotrDocumentState, file: File, selection: StoryVisionSelection, signal: AbortSignal): Promise<StoryLongImageCandidate> {
  signal.throwIfAborted();
  if (!file.size || file.size > STORY_LONG_IMAGE_LIMITS.maxFileBytes) throw new Error(t("storyProduction.selectAPNGJPEGOrWebPManuscriptNoLarger"));
  const bytes = await file.arrayBuffer(); signal.throwIfAborted();
  const header = inspectPanelSourceHeader(bytes, file.type);
  if (header.width * header.height > panelImportPixelLimit(readPanelSourceEnvironment())) throw new Error(t("storyProduction.theManuscriptExceedsThisDeviceSImageLimit"));
  const source: StoryLongImageSource = { width: header.width, height: header.height, fileName: file.name.slice(0, 256), sha256: sha256HexPortable(new Uint8Array(bytes)) };
  const windows = planStoryLongImageWindows(source.width, source.height);
  const ensureCurrent = () => { signal.throwIfAborted(); if (!isStoryVisionSelectionCurrent(selection)) throw new Error(t("storyProduction.theAccountOrAIConfigurationChangedManuscriptAnalysisStopped")); };
  ensureCurrent();
  const prepared = await cropForReview({ version: 1, requestId: crypto.randomUUID(), mode: "analysis", file, width: source.width, height: source.height, rects: windows.map(({ left, top, width, height }) => ({ left, top, width, height })) }, signal);
  const panels: Omit<StoryLongImagePanel, "overlaps">[] = [];
  for (const [index, image] of prepared.entries()) {
    ensureCurrent(); const window = windows[index]; if (!window) throw new Error(t("storyProduction.invalidCropReceipt"));
    const result = await requestStoryVisionJson({ selection,
      system: "Identify visible comic panels in this actual image window. Return JSON {panels:[{x,y,width,height,description}]}. Coordinates are normalized 0..1 relative to this window, never the entire manuscript. Each rectangle must stay within the window. Include only visible panels, including partial panels at window edges; do not invent missing content or dialogue. Describe each visible scene briefly.",
      prompt: JSON.stringify({ sourceWindow: window, instruction: "Return panel rectangles and scene descriptions for review. Adjacent windows overlap; keep their local coordinates." }),
      images: [await imageDataUrl(image.bytes, image.mime, signal)],
    }, signal);
    ensureCurrent(); panels.push(...parseStoryLongImageWindow(result, window));
    if (panels.length > STORY_LONG_IMAGE_LIMITS.maxCrops) throw new Error(t("storyProduction.moreThan200SplitCandidatesWereReturnedAnalyzeSmaller"));
  }
  if (!panels.length) throw new Error(t("storyProduction.noSplitCandidatesWereFoundForReview"));
  ensureCurrent();
  const compared = compareStoryLongImageOverlaps(panels);
  const crops = await cropForReview({ version: 1, requestId: crypto.randomUUID(), mode: "crop", file, width: source.width, height: source.height, rects: compared.map((panel) => panel.rect) }, signal);
  const review: StoryLongImageCandidate["panels"][number][] = [];
  for (const [index, image] of crops.entries()) { ensureCurrent(); const panel = compared[index]; if (!panel) throw new Error(t("storyProduction.invalidCropReceipt")); review.push({ ...panel, dataUrl: await imageDataUrl(image.bytes, image.mime, signal) }); }
  ensureCurrent();
  return { inputFingerprint: storyLongImageDocumentFingerprint(document), source, selection: { ...selection }, panels: review };
}

export function appendStoryLongImageImport(document: PlotrDocumentState, candidate: StoryLongImageCandidate, selectedIds: readonly string[], overlapsReviewed: boolean, createId: () => string = () => `story-cut-${crypto.randomUUID()}`): PlotrDocumentState {
  if (!isStoryVisionSelectionCurrent(candidate.selection)) throw new Error(t("storyProduction.theAccountOrAIConfigurationChangedManuscriptAnalysisStopped"));
  if (storyLongImageDocumentFingerprint(document) !== candidate.inputFingerprint) throw new Error(t("storyProduction.theManuscriptChangedSplitCandidatesWereNotApplied"));
  if (!selectedIds.length || new Set(selectedIds).size !== selectedIds.length || selectedIds.some((id) => !candidate.panels.some((panel) => panel.id === id))) throw new Error(t("storyProduction.selectValidSplitCandidatesToApply"));
  const selected = candidate.panels.filter((panel) => selectedIds.includes(panel.id)).sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left || a.id.localeCompare(b.id));
  if (document.cuts.length + selected.length > 2_000) throw new Error(t("storyProduction.theResultWouldExceedThe2000PanelLimit"));
  if (!overlapsReviewed && selected.some((panel) => panel.overlaps.some((id) => selectedIds.includes(id)))) throw new Error(t("storyProduction.overlappingCandidatesAreSelectedTogetherReviewTheirOriginalCoordinates"));
  const ids = new Set(document.cuts.map((cut) => cut.id));
  const additions: PlotrCutCard[] = selected.map((panel, index) => {
    assertStoryImageRect(panel.rect, candidate.source.width, candidate.source.height);
    const decoded = decodeStoryOriginalRaster(panel.dataUrl);
    const header = inspectPanelSourceHeader(Uint8Array.from(decoded.bytes).buffer, decoded.mimeType);
    if (header.mimeType !== "image/png" || header.width !== panel.rect.width || header.height !== panel.rect.height) throw new Error(t("storyProduction.invalidCropReceipt"));
    const id = createId(); if (!id.trim() || id.length > 256 || ids.has(id)) throw new Error(t("storyProduction.invalidCropReceipt")); ids.add(id);
    const inputFingerprint = storyImageFingerprint({ source: candidate.source, rect: panel.rect });
    return { id, orderIndex: document.cuts.length + index, sceneTitle: `${t("storyProduction.importedPanel")} ${index + 1}`, actionSummary: panel.description,
      dialogues: [], cameraShot: "", cameraSide: "center", locationName: "", emotionBeat: "", tensionScore: 50, effectLine: "none", sfxText: "", referencedAssetIds: [], bubblesApplied: false,
      panelBorderEnabled: false, panelBorderWidthPx: 0, renderReady: true, compositionBrief: panel.description,
      generatedImage: { dataUrl: panel.dataUrl, width: panel.rect.width, height: panel.rect.height, model: "original-crop", prompt: "", createdAtIso: new Date().toISOString(), inputFingerprint, origin: "imported" },
      importSource: { ...candidate.source, rect: panel.rect },
    };
  });
  const next = { ...document, cuts: [...document.cuts, ...additions] };
  if (JSON.stringify(next).length > STORY_DOCUMENT_MAX_CHARS) throw new Error(t("storyProduction.importDocumentSizeLimit"));
  return next;
}

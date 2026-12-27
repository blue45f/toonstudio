import { ATTRIBUTED_STAGE_MODELS, findAttributedStageModel, matchesAttributedPropRights } from "../contracts/studio-bg3d-attributed-props";
import { injectPngRightsTextChunk } from "../export/studio-png-rights-chunk-codec";
import { studioBg3dDocumentRequiresSixPassReader } from "../contracts/studio-bg3d-six-pass-settings";
import { resolveStudioBg3dShotCaptureSize, STUDIO_BG3D_LT_CAPTURE_MIN_HEIGHT } from "./studio-bg3d-lt-capture-size";
import { resolveStudioBg3dAssistantInsertLineOverride, studioBg3dAssistantSceneStyle } from "./studio-bg3d-scene-assistant";
import { captureStudioBg3dShot, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dShotBatchImage, StudioBg3dShotBatchLayeredPsd } from "./studio-bg3d-shot-batch";
import type { createStudioBg3dShotBatchExportRunner, StudioBg3dShotBatchExportRunContext, StudioBg3dShotBatchProgress } from "./studio-bg3d-shot-batch-export-run";
import type { StudioBg3dShotBatchViewChange } from "./studio-bg3d-shot-batch-scene-owner";
import { STUDIO_BG3D_SHOT_PSD_MAX_CANVAS_PIXELS, STUDIO_BG3D_SHOT_PSD_MIME } from "./studio-bg3d-shot-psd-contract";
import { appendStageShotPsdCredit } from "./studio-stage-shot-psd-credit";
import { framingExportIssue, STAGE_FRAMING_EXPORT_HEIGHT } from "./studio-stage-framing-export";
import type { StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";

const CURRENT_SHOT = { id: "stage-current", name: "현재 장면" } as const;
export const STAGE_SHOT_PSD_HEIGHT = 1_080;
export type StageShotFileFormat = "beauty" | "lt-composite" | "psd";
export interface StageShotFileReceipt {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly credit?: string;
}
/** 실제 다운로드 파일과 캡처 크기에 대응하는 표시만 전달한다. */
export function stageShotFileReceipt(file: { readonly name: string; readonly credit?: string }, image: StudioBg3dShotBatchImage): StageShotFileReceipt {
  return { name: file.name, width: image.width, height: image.height, ...(file.credit ? { credit: file.credit } : {}) };
}
export type StageShotFileOutcome = StageShotFileReceipt | "cancelled" | "stopped" | StudioBg3dShotBatchViewChange;
export interface StageShotFileAction {
  readonly phase: "saving" | "cancelling" | "restoring";
  readonly cancel: () => void;
}
export interface StageShotFilePort {
  readonly exportCurrentSceneFile?: (format: StageShotFileFormat, signal: AbortSignal) => Promise<StageShotFileOutcome>;
}

export function stageShotCastReady(h: StudioStageCharacterCaptureHost) {
  const linked = h.sharedCharacters ?? [];
  const ids = new Set(linked.map(actor => actor.elementId));
  const captured = h.sharedCharacterCaptureElementIds ?? [];
  if (h.targetHasLinkedCharacters && h.sharedStageMutationKind !== "unlink"
    && (!h.includeSharedCharactersInCapture || !linked.length)) return false;
  return !h.includeSharedCharactersInCapture || (!h.sharedCharacterUnavailableCount && !h.sharedCharacterPreviewOmissionCount
    && ids.size === linked.length && ids.size === captured.length && new Set(captured).size === ids.size
    && captured.every(id => id.trim() && ids.has(id)));
}

/** 실제 렌더러가 보고한 비율로 PSD 예산을 먼저 적용한다. 그 뒤 타일 필요 여부는 공통 출력 검사에서 판정한다. */
export function stageShotPsdHeight(source: { width: number; height: number }, exportAspectRatio?: number | null,
  devicePixels = STUDIO_BG3D_SHOT_PSD_MAX_CANVAS_PIXELS) {
  const size = resolveStudioBg3dShotCaptureSize({
    sourceWidth: source.width, sourceHeight: source.height, exportAspectRatio,
    requestedHeight: STAGE_SHOT_PSD_HEIGHT, maxPixels: Math.min(devicePixels, STUDIO_BG3D_SHOT_PSD_MAX_CANVAS_PIXELS),
  });
  if (!size || size.height < STUDIO_BG3D_LT_CAPTURE_MIN_HEIGHT) {
    throw new Error("이 화면 비율의 PSD는 지원하지 않아요. 컷 비율을 바꿔 주세요.");
  }
  return size.height;
}

/** 배치 저장소가 검증하고 확정한 한 컷에서만 꺼낸다. PSD가 빠져도 합성 PNG로 대신 저장하지 않는다. */
export function selectStageShotFile(format: StageShotFileFormat, images: readonly StudioBg3dShotBatchImage[],
  psds: readonly StudioBg3dShotBatchLayeredPsd[]) {
  const image = images[0], psd = psds[0];
  if (images.length !== 1 || !image || image.shotId !== CURRENT_SHOT.id || !image.png.size || image.png.type !== "image/png"
    || image.pass !== (format === "psd" ? "lt-composite" : format) || psds.length !== (format === "psd" ? 1 : 0)) {
    throw new Error("요청한 장면의 출력 파일을 확인할 수 없어요.");
  }
  if (format === "psd") {
    if (!psd || psd.shotId !== image.shotId || psd.width !== image.width || psd.height !== image.height
      || !psd.psd.size || psd.psd.type !== STUDIO_BG3D_SHOT_PSD_MIME) {
      throw new Error("요청한 장면의 레이어 PSD를 확인할 수 없어요.");
    }
    return { name: "toonstudio-scene.psd", blob: psd.psd };
  }
  return { name: format === "beauty" ? "toonstudio-scene.png" : "toonstudio-scene-art.png", blob: image.png };
}

/** 배치한 모델의 출처를 모두 검증한 뒤 같은 원본은 한 번만 표시한다. */
function stageShotModelCredit(scene: StudioBg3dSceneDocument): string {
  const placedIds = new Set(scene.nodes.flatMap(node => node.kind === "model" ? [node.attachmentId] : []));
  const credits = new Map<string, string>();
  for (const item of scene.attachments) {
    if (!placedIds.has(item.id)) continue;
    const model = findAttributedStageModel(item.hash);
    if (!model && !ATTRIBUTED_STAGE_MODELS.some(asset => asset.provenance.attribution === item.rights.attribution)) continue;
    if (!model || item.byteSize !== model.byteSize || !matchesAttributedPropRights(item.rights, model)
      || (item.source !== "bundled" && item.source !== "local-library")) {
      throw new Error("배치한 3D 모델의 원본과 저작자 표시를 확인해 주세요.");
    }
    if (credits.has(model.sha256)) continue;
    // PNG tEXt는 Latin-1이므로 등록된 영문 출처만 쓴다. 원고의 자유 입력 문구는 복사하지 않는다.
    const { title, provenance, changesEn } = model;
    credits.set(model.sha256, [
      `3D model "${title}" by ${provenance.author} (${provenance.provider})`, provenance.sourceUrl,
      provenance.license, provenance.licenseUrl, changesEn,
    ].join(" | "));
  }
  return [...credits.values()].join("\n");
}

async function appendStageShotPngCredit(png: Blob, credit: string): Promise<Blob> {
  const bytes = injectPngRightsTextChunk(new Uint8Array(await png.arrayBuffer()), "Description", credit);
  return new Blob([Uint8Array.from(bytes)], { type: "image/png" });
}

/** 장면 전체의 라이선스 대신 개별 모델의 출처를 남긴다. 이미지 픽셀·레이어·알파는 그대로 둔다. */
export async function creditedStageShotFile(format: StageShotFileFormat, images: readonly StudioBg3dShotBatchImage[],
  psds: readonly StudioBg3dShotBatchLayeredPsd[], scene: StudioBg3dSceneDocument): Promise<{ name: string; blob: Blob; credit?: string }> {
  const file = selectStageShotFile(format, images, psds);
  const credit = stageShotModelCredit(scene);
  if (!credit) return file;
  const blob = format === "psd" ? await appendStageShotPsdCredit(file.blob, credit) : await appendStageShotPngCredit(file.blob, credit);
  return { name: file.name, blob, credit };
}

/** 묶음 PNG와 콘택트 시트에도 같은 공개 출처를 남긴다. */
export async function creditedStageShotPng(png: Blob, scene: StudioBg3dSceneDocument): Promise<Blob> {
  const credit = stageShotModelCredit(scene);
  return credit ? appendStageShotPngCredit(png, credit) : png;
}

export async function creditedStageShotArchivePngs<T extends { png: Blob }>(
  items: readonly T[], scene: StudioBg3dSceneDocument, signal?: AbortSignal,
): Promise<readonly T[]> {
  const credit = stageShotModelCredit(scene);
  if (!credit) return items;
  // 한 번에 한 컷씩 읽어서 대형 묶음의 PNG 바이트가 동시에 메모리에 올라오지 않게 한다.
  const result: T[] = [];
  for (const item of items) {
    signal?.throwIfAborted();
    result.push({ ...item, png: await appendStageShotPngCredit(item.png, credit) });
  }
  return result;
}

/** 복구용 PSD는 원본으로 두고 ZIP에 넣을 사본에만 XMP를 한 번 쓴다. */
export async function creditedStageShotArchivePsds(
  items: readonly StudioBg3dShotBatchLayeredPsd[], scene: StudioBg3dSceneDocument, signal?: AbortSignal,
): Promise<readonly StudioBg3dShotBatchLayeredPsd[]> {
  const credit = stageShotModelCredit(scene);
  if (!credit) return items;
  const result: StudioBg3dShotBatchLayeredPsd[] = [];
  for (const item of items) {
    signal?.throwIfAborted();
    result.push({ ...item, psd: await appendStageShotPsdCredit(item.psd, credit) });
  }
  return result;
}

/** 원고의 컷 목록·활성 컷과 분리한 촬영용 복제본. 원고에 넣을 때와 같은 작화 설정을 적용한다. */
function currentShot(source: StudioBg3dSceneDocument, operation: "insert" | "update", format: StageShotFileFormat) {
  const { shots: _shots, activeShotId: _active, ...scene } = source;
  const { line, tone } = scene.output;
  const override = operation === "update" || format === "beauty" ? null : resolveStudioBg3dAssistantInsertLineOverride(
    studioBg3dAssistantSceneStyle({ operation, ltLineSettings: line, ltToneSettings: tone }), line);
  // 편집기의 삽입 표시·미리보기와 같은 기준으로 원고의 투명 배경을 촬영 계획에도 고정한다.
  const output = {
    ...scene.output, line: override ? { ...line, ...override } : line,
    transparentBackground: scene.output.transparentBackground || scene.background.mode === "transparent",
  };
  return captureStudioBg3dShot({ ...scene, output }, CURRENT_SHOT, "camera");
}

export function createStageShotFileExport(
  ctx: StudioBg3dShotBatchExportRunContext,
  createRunner: typeof createStudioBg3dShotBatchExportRunner,
  operation: "insert" | "update",
  blocked: () => boolean,
) {
  return async (format: StageShotFileFormat, signal: AbortSignal): Promise<StageShotFileOutcome> => {
    if (signal.aborted) return "cancelled";
    if (!["beauty", "lt-composite", "psd"].includes(format) || blocked() || ctx.shotBatchBlockedReason
      || framingExportIssue(ctx) || ctx.captureInFlightRef.current || Boolean(ctx.shotBatchAbortRef.current)) return "stopped";
    if (ctx.pendingInitialCameraRef.current) {
      ctx.setError("카메라가 준비되면 장면을 다시 저장해 주세요.");
      return "stopped";
    }
    const source = ctx.readCurrentCanonicalSceneForShot();
    if (!source || studioBg3dDocumentRequiresSixPassReader(source)) return "stopped";
    if (source.nodes.some(node => node.kind === "model" && node.animation?.playing)) {
      ctx.setError("모델의 움직임을 멈춘 뒤 현재 장면을 저장해 주세요.");
      return "stopped";
    }
    const snapshot = currentShot(source, operation, format);
    if (!snapshot) {
      ctx.setError("현재 장면의 구도와 작화 설정을 확인할 수 없어요.");
      return "stopped";
    }
    let outcome: StageShotFileOutcome = "stopped";
    let controller: AbortController | null = null;
    let userCancelled = false;
    let progress: StudioBg3dShotBatchProgress | null = null;
    // 촬영 중에는 작업 영역이 inert라서 헤더만 조작할 수 있다. 헤더가 다음 촬영을 취소하지 않도록
    // 시작할 때 받은 컨트롤러와 연결하고, 접근 권한 변경으로 중단된 작업과 사용자의 취소를 구별한다.
    const publish = (value: StudioBg3dShotBatchProgress | null) => {
      progress = value;
      ctx.setShotBatchProgress(value && { ...value, sceneFile: {
        phase: typeof outcome === "object" ? "restoring" : userCancelled ? "cancelling" : "saving",
        cancel,
      } });
    };
    function cancel() {
      if (!controller || controller.signal.aborted || ctx.shotBatchAbortRef.current !== controller || typeof outcome === "object") return;
      userCancelled = true;
      controller.abort();
      if (!signal.aborted && progress) publish(progress);
    }
    const run = createRunner({
      ...ctx, currentSceneFile: format, markedFramingExport: true,
      setShotBatchProgress: publish, sceneFileCancelled: () => userCancelled,
      shotBatchSelectedIds: [CURRENT_SHOT.id],
      selectedShotBatchPasses: [format === "psd" ? "lt-composite" : format],
      shotBatchExportHeight: format === "psd" ? STAGE_SHOT_PSD_HEIGHT : STAGE_FRAMING_EXPORT_HEIGHT,
      shotBatchIncludeLayeredPsd: format === "psd", shotBatchIncludeContactSheet: false,
      readCurrentCanonicalSceneForShot: () => snapshot,
      onShotBatchViewChange: reason => { if (outcome === "stopped") outcome = reason; },
      setShotBatchRecoverySummary: summary => {
        if (!summary?.downloadRequested || !summary.sceneFile || summary.completedShots !== 1 || summary.totalShots !== 1) return;
        outcome = summary.sceneFile;
        if (!signal.aborted && progress) publish(progress);
      },
    })();
    // 배치는 첫 비동기 작업 전에 전용 컨트롤러를 등록한다. 취소 신호가 뒤의 다른 촬영으로 넘어가지 않게 한다.
    controller = ctx.shotBatchAbortRef.current;
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    try {
      await run;
      return (signal.aborted || userCancelled) && outcome === "stopped" ? "cancelled" : outcome;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  };
}

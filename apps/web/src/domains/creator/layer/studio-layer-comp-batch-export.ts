import { isStudioDraftExportInProgress, withStudioDraftExportScope, type StudioDraftExportScope } from "../export/studio-draft-export";
/**
 * 저장한 레이어 보기를 한꺼번에 내보낸다.
 *
 * 보기를 하나씩 원고에 잠깐 켜고, 무대에 다 그려지면 떠내고, 끝나면 걷는다. 실행 취소 단계는 남기지 않는다.
 */
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { findStudioStageDocument, readStudioStageDocumentOnly } from "../canvas/studio-stage-document-only";
import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { holdStudioScreenPictures } from "../render/studio-screen-picture-pool";
import { elementLabel } from "../workspace/element-label";
import { isEffectivelyHidden } from "./layers";
import { clearStudioLayerCompCaptureView, getRenderedStudioLayerCompCaptureView, getStudioLayerCompCaptureView, showStudioLayerCompCaptureView, type StudioLayerCompCaptureView } from "./studio-layer-comp-capture-view";
import { shouldApplyLayerMask } from "./studio-layer-mask";

import type { Stage } from "konva/lib/Stage";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioCaptureMissingImages } from "../workspace/capture-missing-images";
import type { StudioCaptureWaitOptions } from "../workspace/capture-readiness";
import type { StudioLayerComp } from "./studio-layer-comps";

export interface LayerCompBatchExportJob {
  readonly compId: string;
  readonly fileName: string;
  readonly compName: string;
}

interface Ref<Value> { readonly current: Value }

/** 내보내는 동안 쓰는 편집기의 상태와 기능. */
export interface LayerCompBatchExportHost {
  readonly editorMountedRef: Ref<boolean>;
  readonly currentPageIdRef: Ref<string>;
  readonly pagesHistoryRef: Ref<PageState[][]>;
  readonly pagesHiRef: Ref<number>;
  readonly captureCommitRef: Ref<{ readonly exporting: boolean; readonly timelapse: boolean }>;
  readonly documentSaveInFlightRef: Ref<boolean>;
  readonly preserveStudioViewBeforeCapture: () => void;
  /** 내보내는 중에는 GPU 화면이 문서를 맡지 않고, 격자와 안내선이 빠진다. */
  readonly setIsExporting: (isExporting: boolean) => void;
  readonly captureReadyStageForPage: (page: PageState, onReady: (page: PageState) => void, wait: StudioCaptureWaitOptions) => Promise<Stage>;
  readonly announce: (message: string) => void;
}

/** 보기 하나를 기다리는 시간(ms). 준비가 늦는 보기 하나 때문에 나머지까지 서 있지 않게 한다. */
const VIEW_WAIT = 30_000;
/** 획을 긋거나 원고를 고쳐서 멈춘 준비를 다시 시작하기까지(ms). */
const RETRY_PAUSE = 200;

/** 다음 화면까지 기다린다. 탭을 가리면 화면이 그려지지 않으므로 1초까지만 기다린다. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 1000);
    globalThis.requestAnimationFrame?.(() => { clearTimeout(timer); resolve(); });
  });
}

/** 획을 긋는 중이거나 그사이 원고를 고쳐서 멈췄는지. 잠깐 뒤에 다시 하면 된다. */
const isInterrupted = (error: unknown): boolean => error instanceof Error && "code" in error && (error.code === "pending-ink" || error.code === "stale-page");

function downloadPicture(fileName: string, dataUrl: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

const imageSources = (element: El): readonly string[] => {
  if (element.type !== "image") return [];
  return element.maskSrc && shouldApplyLayerMask(element) ? [element.src, element.maskSrc] : [element.src];
};

/** 이 보기에 보여야 하는데 오지 않은 그림의 이름을 더한다. */
function addMissingNames(page: PageState, missingImages: StudioCaptureMissingImages, names: Map<string, string>): void {
  const onPage = new Set<string>();
  for (const element of page.elements) {
    const keys = [element.id, ...imageSources(element)];
    for (const key of keys) onPage.add(key);
    if (!isEffectivelyHidden(element, page.groups ?? []) && keys.some((key) => missingImages.get(key))) names.set(element.id, elementLabel(element));
  }
  for (const [key, isMissing] of missingImages) if (isMissing && !onPage.has(key)) names.set(key, "마스터 페이지의 그림");
}

/**
 * 무대에 그린 문서를 원래 크기로 떠낸다. 화면의 배율과 관계없이 일반 내보내기와 크기가 같고, 격자나 선택 장식은 빠진다.
 *
 * 무대에 문서가 없으면 null이다. 그대로 떠내면 빈 종이가 나온다.
 */
export function captureStudioLayerCompImage(stage: Stage, page: PageState): string | null {
  const document = findStudioStageDocument(stage);
  if (!document) return null;
  const [width, height] = [studioPageCanvasWidth(page), page.canvasH];
  try {
    const url = readStudioStageDocumentOnly(stage, document, { paper: true }, () => readStudioStageInDocumentView(
      stage, { documentWidth: width, documentHeight: height, effectiveScale: 1 }, () => stage.toDataURL({ pixelRatio: 1, width, height }),
    ));
    // 캔버스가 너무 크면 브라우저는 오류 대신 빈 주소를 준다.
    return url.startsWith("data:image/") ? url : null;
  } catch {
    // 보정을 계산하지 못했거나 캔버스를 만들지 못했다. 이 보기만 빼고 나머지는 내보낸다.
    return null;
  }
}

/** 내보낸 뒤에 알릴 글. `asked`는 내보내려던 보기의 수, `reason`은 내보내지 못한 까닭, `missing`은 빠진 그림의 이름이다. */
export function describeLayerCompsBatchExport({ asked, exported, reason, missing }: {
  readonly asked: number; readonly exported: number; readonly reason: string | null; readonly missing: readonly string[];
}): string {
  const skipped = asked - exported;
  const names = [...new Set(missing)];
  return [
    `레이어 보기 ${exported}개를 내보냈어요.`,
    ...(skipped > 0 ? [reason ? `${skipped}개는 내보내지 않았어요. ${reason}` : `${skipped}개는 그림을 다 그리지 못해 내보내지 않았어요.`] : []),
    ...(missing.length > 0 ? [`그림 ${missing.length}개는 불러오지 못해 빠졌어요(${names.slice(0, 3).join(", ")}${names.length > 3 ? " 등" : ""}).`] : []),
  ].join(" ");
}

let isRunning = false;

/** 저장한 보기를 하나씩 켜서 내려받는다. 하나를 내보내지 못해도 나머지는 내보내고, 끝나면 결과를 알린다. */
export async function exportStudioLayerComps(
  jobs: readonly LayerCompBatchExportJob[], host: LayerCompBatchExportHost, download = downloadPicture,
): Promise<void> {
  if (isStudioDraftExportInProgress()) { host.announce("지금 하는 저장이나 내보내기가 끝난 뒤에 다시 눌러 주세요."); return; }
  return withStudioDraftExportScope(undefined, (draftScope) => runStudioLayerCompExport(jobs, host, download, draftScope));
}

async function runStudioLayerCompExport(
  jobs: readonly LayerCompBatchExportJob[], host: LayerCompBatchExportHost, download: typeof downloadPicture, draftScope: StudioDraftExportScope,
): Promise<void> {
  const pageId = host.currentPageIdRef.current;
  const page = host.pagesHistoryRef.current[host.pagesHiRef.current]?.find(({ id }) => id === pageId);
  const comps = new Map((page?.layerComps ?? []).map((comp) => [comp.id, comp]));
  if (comps.size === 0 || jobs.length === 0) return;
  if (isRunning || host.captureCommitRef.current.exporting || host.captureCommitRef.current.timelapse || host.documentSaveInFlightRef.current) {
    host.announce("지금 하는 저장이나 내보내기가 끝난 뒤에 다시 눌러 주세요.");
    return;
  }
  isRunning = true;
  let view: StudioLayerCompCaptureView | null = null;
  // 켜진 레이어의 큰 그림은 화면용으로 줄인 그림을 기다리느라 늦게 보인다. 내보내는 동안에는 원본으로 바로 보인다.
  const releaseScreenPictures = holdStudioScreenPictures();
  const missingImages: StudioCaptureMissingImages = new Map();
  /** `comp`를 켜고 무대에 다 그려지기를 기다린다. 다른 페이지를 열었으면 null이다. */
  const showOnStage = async (comp: StudioLayerComp): Promise<{ readonly stage: Stage; readonly shown: PageState } | null> => {
    const limit = Date.now() + VIEW_WAIT;
    for (;;) {
      const original = host.editorMountedRef.current && host.currentPageIdRef.current === pageId
        ? host.pagesHistoryRef.current[host.pagesHiRef.current]?.find(page => page.id === pageId) : null;
      if (!original) return null;
      const captureView = view = showStudioLayerCompCaptureView(original, comp);
      let shown = captureView.page;
      try {
        const stage = await host.captureReadyStageForPage(shown, (ready) => { shown = ready; }, {
          timeoutMs: Math.max(250, limit - Date.now()), nextFrame, missingImages, draftScope,
          layerCompProjection: {
            original, projected: shown,
            isCurrent: () => getStudioLayerCompCaptureView() === captureView,
            isRendered: () => getRenderedStudioLayerCompCaptureView() === captureView,
          },
        });
        return { stage, shown };
      } catch (error) {
        if (!isInterrupted(error) || Date.now() > limit) throw error;
        await new Promise((resolve) => { setTimeout(resolve, RETRY_PAUSE); });
      }
    }
  };
  const missing = new Map<string, string>();
  let exported = 0;
  let reason: string | null = null;
  try {
    host.preserveStudioViewBeforeCapture();
    host.setIsExporting(true);
    for (const { compId, fileName } of jobs) {
      const comp = comps.get(compId);
      if (!comp) continue;
      try {
        const ready = await showOnStage(comp);
        if (!ready) { reason ??= "내보내는 동안 다른 페이지를 열었어요."; break; }
        const dataUrl = captureStudioLayerCompImage(ready.stage, ready.shown);
        if (!dataUrl) continue;
        addMissingNames(ready.shown, missingImages, missing);
        download(fileName, dataUrl);
        exported += 1;
      } catch (error) {
        reason ??= error instanceof Error ? error.message : null;
      }
    }
  } finally {
    if (view) clearStudioLayerCompCaptureView(view);
    host.setIsExporting(false);
    // 되돌린 것이 그려진 뒤에 놓는다. 먼저 놓으면 다시 보이는 큰 그림이 화면용 그림을 기다리느라 깜박인다.
    await nextFrame();
    await nextFrame();
    releaseScreenPictures();
    isRunning = false;
  }
  host.announce(describeLayerCompsBatchExport({ asked: jobs.length, exported, reason, missing: [...missing.values()] }));
}

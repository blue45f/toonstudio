/**
 * 동반 창 내비게이터에 보일 작은 그림. 화면에 보이는 부분이 아니라 문서 전체다.
 */
import { findStudioStageDocument } from "../canvas/studio-stage-document-only";
import { readStudioStageInDocumentView, type StudioStageDocumentGeometry } from "../canvas/studio-stage-document-view";
import { projectStudioWorkAssetPageForReadOnlyPreview } from "../project/work-asset-render-projection";
import { snapshotStudioMountedRasterImagePresentations, waitForStudioRasterImagePresentations } from "../render/studio-raster-image-presentation";
import { hasPendingStudioScreenPictures } from "../render/studio-screen-picture-pool";

import type { PageState } from "../project/page-state";
import type { StudioWorkAssetHydratorRuntime } from "../project/work-asset-hydrator";
import type { captureStudioSkiaDocumentForExport } from "../render/studio-skia-document-export";
import type { SkiaDocumentRenderer } from "@toonstudio/studio-engine-skia";
import type { Stage } from "konva/lib/Stage";

export interface StudioCompanionNavigatorCanvasInput {
  readonly stage: Stage;
  readonly geometry: StudioStageDocumentGeometry;
  readonly page: PageState;
  /** 이 사람에게만 숨긴 레이어. */
  readonly localHiddenElementIds: ReadonlySet<string>;
  readonly workAssets: Pick<StudioWorkAssetHydratorRuntime, "get">;
  readonly frameTheme: "classic" | "soft" | "vivid";
  readonly maximumLongestEdge: number;
  readonly signal: AbortSignal;
}

/** 이만큼(ms) 쓰지 않으면 화면 밖 렌더러를 놓는다. */
const RENDERER_REST = 30_000;

/**
 * 문서를 화면 밖에서 그리는 렌더러.
 *
 * 원고를 고칠 때마다 새로 만들면 그림을 모두 다시 부르고, 버린 WebGL 문맥이 쌓여 편집 화면의 문맥을 밀어낼 수 있다. 하나를 돌려 쓴다.
 */
let kept: OffscreenDocument | null = null;
let offscreenTail: Promise<void> = Promise.resolve();
interface OffscreenDocument { readonly canvas: HTMLCanvasElement; renderer?: Promise<SkiaDocumentRenderer>; timer?: ReturnType<typeof setTimeout> }

function letGo(offscreen: OffscreenDocument): void {
  clearTimeout(offscreen.timer);
  if (kept === offscreen) kept = null;
  void offscreen.renderer?.then((renderer) => { renderer.dispose(); }, () => undefined);
}

/** 같은 렌더러의 present와 snapshot이 서로 덮지 않게, 문서를 떠내는 작업을 차례로 실행한다. */
function drawDocument(
  input: StudioCompanionNavigatorCanvasInput, scale: number, dependencies: Required<StudioCompanionNavigatorDependencies>,
): Promise<HTMLCanvasElement | null> {
  const job = offscreenTail.then(() => input.signal.aborted ? null : drawDocumentExclusive(input, scale, dependencies));
  offscreenTail = job.then(() => undefined, () => undefined);
  return job;
}

/** 종이 없이 문서만 `scale`배로 그린다. 그리지 못하면 null이다. */
async function drawDocumentExclusive(
  { page, localHiddenElementIds, workAssets, frameTheme, signal }: StudioCompanionNavigatorCanvasInput, scale: number,
  { capture, createRenderer, createCanvas }: Required<StudioCompanionNavigatorDependencies>,
): Promise<HTMLCanvasElement | null> {
  const offscreen = kept ??= { canvas: createCanvas() };
  clearTimeout(offscreen.timer);
  const readable = projectStudioWorkAssetPageForReadOnlyPreview({ page, hydrationRevision: 0, resolveState: (reference) => workAssets.get(reference) });
  // 종이는 무대의 것을 쓴다. 타임라인과 색 교정도 편집 화면처럼 지금 보이는 레이어를 그대로 그린다.
  const { animTimeline: _timeline, colorProof: _proof, ...shown } = readable;
  const result = await capture({
    page: {
      ...shown, paperGrainVisible: false,
      elements: shown.elements.map((element) => (localHiddenElementIds.has(element.id) ? { ...element, hidden: true } : element)),
    },
    exportScale: scale, transparent: true, frameTheme, signal,
  }, {
    createCanvas: () => offscreen.canvas,
    createRenderer: async (canvas) => {
      const { present, snapshotPng } = await (offscreen.renderer ??= createRenderer(canvas));
      return { present, snapshotPng, dispose: () => undefined };
    },
  });
  clearTimeout(offscreen.timer);
  if (result.status === "unavailable" && !signal.aborted) letGo(offscreen);
  else offscreen.timer = setTimeout(() => { letGo(offscreen); }, RENDERER_REST);
  return !signal.aborted && result.status === "captured" ? result.canvas : null;
}

interface StudioCompanionNavigatorDependencies {
  readonly capture?: typeof captureStudioSkiaDocumentForExport;
  readonly createRenderer?: (canvas: HTMLCanvasElement) => Promise<SkiaDocumentRenderer>;
  readonly createCanvas?: () => HTMLCanvasElement;
}

/** 긴 변이 `maximumLongestEdge`를 넘지 않는 문서 전체의 그림. 만들지 못하면 null이고, 동반 창은 앞의 그림을 그대로 둔다. */
export async function captureStudioCompanionNavigatorCanvas(
  input: StudioCompanionNavigatorCanvasInput, dependencies: StudioCompanionNavigatorDependencies = {},
): Promise<HTMLCanvasElement | null> {
  const { stage, geometry, maximumLongestEdge, signal } = input;
  if (signal.aborted) return null;
  // 아직 보이지 않는 그림이 있으면 빠진 채로 떠내지 않고, 모두 그려지기를 기다린다.
  if (hasPendingStudioScreenPictures()) {
    await waitForStudioRasterImagePresentations(snapshotStudioMountedRasterImagePresentations(), () => { stage.batchDraw(); }, signal);
  }
  if (signal.aborted) return null;
  const shownSize = () => {
    const [width, height] = [stage.width(), stage.height()];
    return { x: 0, y: 0, width, height, pixelRatio: Math.min(1, maximumLongestEdge / Math.max(1, width, height)) };
  };
  if (findStudioStageDocument(stage)) return readStudioStageInDocumentView(stage, geometry, () => stage.toCanvas(shownSize()));
  // GPU 화면이 문서를 맡는 동안 무대에는 종이만 있다. 문서를 화면 밖에서 따로 그려 얹는다. 편집 화면은 건드리지 않는다.
  const paper = stage.findOne(".bg")?.getLayer();
  if (!paper) return null;
  const picture = readStudioStageInDocumentView(stage, geometry, () => paper.toCanvas(shownSize()));
  const skia = await import("../render/studio-skia-document-export");
  const document = await drawDocument(input, picture.width / geometry.documentWidth, {
    capture: skia.captureStudioSkiaDocumentForExport, createRenderer: skia.createStudioSkiaDocumentExportRenderer,
    createCanvas: () => globalThis.document.createElement("canvas"), ...dependencies,
  });
  const context = !signal.aborted && document && picture.getContext("2d");
  if (!context) return null;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(document, 0, 0, picture.width, picture.height);
  return picture;
}

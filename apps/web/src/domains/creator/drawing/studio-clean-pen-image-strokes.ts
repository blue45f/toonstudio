import type { DrawEl, El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";
import { normalizeHexColor } from "../studio-color-utils";

export interface StudioCleanPenImageStroke {
  readonly points: readonly number[];
  readonly eraseWidth: number;
  readonly penWidth: number;
  readonly color: string;
}

export interface StudioCleanPenImageSource {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/** 임시 이미지 투영에서만 쓰는 두 획. 문서의 stroke/undo/CRDT 경로로 전달하지 않는다. */
export function studioCleanPenImageStrokeElements(
  stroke: StudioCleanPenImageStroke,
  index: number,
): readonly [DrawEl, DrawEl] {
  const color = normalizeHexColor(stroke.color);
  if (!color || !Number.isFinite(stroke.eraseWidth) || !Number.isFinite(stroke.penWidth)
    || stroke.penWidth <= 0 || stroke.eraseWidth <= stroke.penWidth
    || stroke.points.length < 4 || stroke.points.length % 2 !== 0
    || !stroke.points.every(Number.isFinite)) {
    throw new Error("Invalid clean pen stroke.");
  }
  const common = {
    type: "draw" as const, kind: "freehand" as const,
    points: [...stroke.points], pressures: Array.from({ length: stroke.points.length / 2 }, () => 1),
    opacity: 1, sampleSpacing: 1,
  };
  return [
    // 새 지우개는 현재 입력 규약을 명시한다. 모델 미지정 문서의 legacy 폭 보정은 그대로 둔다.
    { ...common, id: `clean-pen-erase-${index}`, mode: "eraser", brush: "standard-eraser", pressureModel: "linear-full-v1",
      stroke: "#000000", strokeWidth: stroke.eraseWidth },
    { ...common, id: `clean-pen-draw-${index}`, mode: "pen", brush: "pen", sampleSpacing: 0,
      pressureModel: "linear-residual-path-v3", paintModel: "layered-flow-v1",
      stroke: color, strokeWidth: stroke.penWidth },
  ];
}

export function studioCleanPenImagePage(
  source: StudioCleanPenImageSource,
  strokes: readonly StudioCleanPenImageStroke[],
  pageId: string,
): PageState {
  if (!Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height)
    || source.width < 1 || source.height < 1 || !source.src || !pageId) {
    throw new Error("Invalid clean pen source.");
  }
  // 필터·불투명도·그룹·마스크는 문서 결과 레이어에 한 번만 적용한다.
  const rawImage: Extract<El, { type: "image" }> = {
    id: "clean-pen-source", type: "image", src: source.src,
    x: 0, y: 0, width: source.width, height: source.height, rotation: 0, opacity: 1,
  };
  return {
    id: pageId, canvasH: source.height, bg: "#ffffff", bgGrad: null,
    hideMaster: true, paperGrainVisible: false,
    elements: [rawImage, ...strokes.flatMap((stroke, index) => studioCleanPenImageStrokeElements(stroke, index))],
  };
}

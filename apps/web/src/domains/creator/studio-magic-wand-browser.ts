/** Browser orchestration for the pure Magic Wand engine. */
import { loadFloodFillSourceImage } from "./workspace/flood-fill";
import {
  MAGIC_WAND_TOLERANCE_DEFAULT,
  MAGIC_WAND_TRACE_MAX_DIM,
  flipMagicWandRegion,
  flipNormalizedPoint,
  type MagicWandRegion,
} from "./studio-magic-wand";
import { runStudioMagicWandWorker } from "./selection/magic-wand-worker-client";
import {
  MAGNETIC_LASSO_FIELD_MAX_DIM,
  luminanceFieldFromRgba,
  type SelectionLuminanceField,
} from "./studio-selection-tools";

/** 마술봉 실행 백엔드. GPU 실패 시 CPU로 자동 전환하지 않는다. */
export type MagicWandBackend = "cpu-worker" | "webgpu";

/** 훑는 크기와 대상 그림의 원래 크기. */
export interface MagicWandTraceSize {
  readonly width: number;
  readonly height: number;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

/**
 * 이미지 src + 클릭 지점(표시 좌표 0..1, 요소가 flip 되어 있으면 표시된 그대로) → MagicWandRegion
 * (표시 좌표계로 되돌려진 채로 반환 — 그대로 addSelectionSubpath/PixelSelection 에 넣으면 된다).
 * @param opts.flipX/flipY 대상 이미지 요소의 좌우/상하 반전(ImageEl.flipped/flippedY) — 원본
 *   픽셀은 항상 비반전 상태로 저장되므로, 샘플 지점은 원본 좌표로 뒤집어 스캔하고 결과 폴리곤은
 *   다시 표시 좌표로 뒤집는다(buildSelectionMaskPlan 의 flipX/flipY 처리와 동일한 규약).
 * @param opts.closeGapPx 끊어진 선 사이로 새지 않게 막을 틈의 폭(원본 픽셀).
 * @param opts.drawBoundary 대상 그림 대신 훑을 경계(참조 선화)를 훑는 크기로 그려 돌려준다.
 * @param opts.backend 실행 백엔드(`"cpu-worker"` 기본, `"webgpu"`는 명시 선택 시에만 동적 로드하며 실패 시 CPU로 자동 폴백하지 않는다).
 * @param opts.contiguous 연결 영역만 선택할지 여부(기본 `true`; 현재 윤곽 추적 계약상 두 백엔드 모두 `true`만 지원).
 */
export async function magicWandScanFromImage(
  src: string,
  xRatio: number,
  yRatio: number,
  tolerance = MAGIC_WAND_TOLERANCE_DEFAULT,
  opts?: {
    maxTraceDim?: number;
    flipX?: boolean;
    flipY?: boolean;
    closeGapPx?: number;
    drawBoundary?: (size: MagicWandTraceSize) => Promise<Uint8ClampedArray>;
    backend?: MagicWandBackend;
    contiguous?: boolean;
    signal?: AbortSignal;
  },
): Promise<MagicWandRegion> {
  const img = await loadFloodFillSourceImage(src);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) throw new Error("이미지 크기를 확인할 수 없어요.");

  const maxDim = opts?.maxTraceDim ?? MAGIC_WAND_TRACE_MAX_DIM;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const traceW = Math.max(1, Math.round(naturalW * scale));
  const traceH = Math.max(1, Math.round(naturalH * scale));

  const readTarget = () => {
    const canvas = document.createElement("canvas");
    canvas.width = traceW;
    canvas.height = traceH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("캔버스를 만들 수 없어요.");
    ctx.imageSmoothingEnabled = false; // 다운스케일 시 색 경계가 번지지 않도록(허용 오차 매칭 안정화).
    ctx.drawImage(img, 0, 0, traceW, traceH);
    return ctx.getImageData(0, 0, traceW, traceH).data;
  };
  const data = opts?.drawBoundary
    ? await opts.drawBoundary({ width: traceW, height: traceH, naturalWidth: naturalW, naturalHeight: naturalH })
    : readTarget();
  const closeGapPx = opts?.closeGapPx ?? 0;

  const flipX = opts?.flipX ?? false;
  const flipY = opts?.flipY ?? false;
  const sampleP = flipNormalizedPoint({ x: xRatio, y: yRatio }, flipX, flipY);
  const startX = Math.min(traceW - 1, Math.max(0, Math.round(sampleP.x * traceW)));
  const startY = Math.min(traceH - 1, Math.max(0, Math.round(sampleP.y * traceH)));

  const backend = opts?.backend ?? "cpu-worker";
  const contiguous = opts?.contiguous ?? true;
  const closeGapRadius = closeGapPx > 0 ? Math.max(1, Math.ceil((closeGapPx * scale) / 2)) : 0;

  let region: MagicWandRegion;
  if (backend === "webgpu") {
    const { runStudioMagicWandWebGpu } = await import("./selection/magic-wand-webgpu");
    region = await runStudioMagicWandWebGpu(
      {
        data,
        w: traceW,
        h: traceH,
        startX,
        startY,
        tolerance,
        contiguous,
        ...(closeGapRadius > 0 ? { closeGapRadius } : null),
      },
      { signal: opts?.signal },
    );
  } else {
    if (!contiguous) {
      throw new RangeError("CPU Worker 마술봉은 연결 영역(contiguous=true)만 지원해요.");
    }
    // 플러드필+윤곽 추적(scanMagicWandRegionFromImageData)은 대형/스크린톤 이미지에서 0.5초+
    // 걸릴 수 있는 무거운 작업이라 Worker로 옮긴다. Worker를 사용할 수 없으면 선택을 실패로 닫고
    // 동일 요청을 main-thread에서 다시 실행하지 않는다.
    const result = await runStudioMagicWandWorker(
      {
        data,
        w: traceW,
        h: traceH,
        startX,
        startY,
        tolerance,
        // 반경 r은 폭 2r까지 막는다. 줄여서 훑어도 약속한 폭은 막도록 올림한다.
        ...(closeGapRadius > 0 ? { closeGapRadius } : null),
      },
      { executionMode: "worker", signal: opts?.signal },
    );
    region = result.region;
  }
  const displayRegion = flipMagicWandRegion(region, flipX, flipY);
  if (displayRegion.outer.length < 3) throw new Error("이 지점에서 선택할 영역을 찾지 못했어요.");
  return displayRegion;
}

/**
 * 이미지 src → 자석 올가미 휘도장(다운스케일, 표시 좌표계). 자석 올가미(2026-07-24)의 순수
 * 스냅 코어(snapLassoPointToEdge)에 주입할 픽셀 샘플러를 만든다.
 * @param opts.flipX/flipY 대상 이미지 요소의 좌우/상하 반전 — 캔버스 변환으로 표시된 모습
 *   그대로 그려서 휘도장 좌표축이 선택 정규화 좌표축과 항상 일치하게 한다.
 */
export async function sampleImageLuminanceField(
  src: string,
  opts?: { maxDim?: number; flipX?: boolean; flipY?: boolean },
): Promise<SelectionLuminanceField> {
  const img = await loadFloodFillSourceImage(src);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) throw new Error("이미지 크기를 확인할 수 없어요.");

  const maxDim = opts?.maxDim ?? MAGNETIC_LASSO_FIELD_MAX_DIM;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const fieldW = Math.max(1, Math.round(naturalW * scale));
  const fieldH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = fieldW;
  canvas.height = fieldH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들 수 없어요.");
  ctx.translate(opts?.flipX ? fieldW : 0, opts?.flipY ? fieldH : 0);
  ctx.scale(opts?.flipX ? -1 : 1, opts?.flipY ? -1 : 1);
  ctx.drawImage(img, 0, 0, fieldW, fieldH);
  const { data } = ctx.getImageData(0, 0, fieldW, fieldH);
  const field = luminanceFieldFromRgba(data, fieldW, fieldH);
  if (!field) throw new Error("이미지의 휘도장을 만들 수 없어요.");
  return field;
}

/**
 * Studio Content-Aware Fill — Photoshop "내용 인식 채우기" 대응, 실용적 근사 코어.
 *
 * ⚠️ Adobe PatchMatch(랜덤화 최근접 이웃 탐색 + 반복 전파)나 진짜 텍스처 합성은 스코프 밖이다.
 * 이 모듈은 명시적으로 단순화된 **타일 기반 근사**를 구현한다 — 선택 영역(구멍)을 작은 정사각
 * 타일 그리드로 나누고, 그리드 가장자리(항상 알려진 실제 픽셀)에서 안쪽으로 BFS 파동을 그리며
 * 각 타일마다 "이미 알려진 이웃 문맥과 SSD(제곱오차합)가 가장 작은" 후보 타일을 몇 개(전수탐색이
 * 아니라 8방향×반경 몇 단계로 미리 정의한 소수 후보)만 비교해 복사한다. 왜 이렇게 단순화했는지,
 * 어떤 장면에서 품질이 떨어지는지는 docs/design-content-aware-fill.md §5에 정직하게 적혀 있다 —
 * 이 파일의 알고리즘을 바꾸면 그 문서도 함께 갱신할 것.
 *
 * 2계층 구조(studio-heal-clone.ts와 동일한 관례):
 *   (A) 순수 타일 알고리즘 — StudioImageDataLike 입출력만 다룬다(캔버스/DOM 없음, 유닛 테스트 가능).
 *       외부에 노출하는 엔트리포인트는 contentAwareFillPixels 하나뿐 — 나머지는 전부 모듈 내부 헬퍼.
 *   (B) 캔버스 팩토리 orchestration — bakeHealCloneStrokeToCanvas와 동일 패턴으로 DOM은
 *       호출자(StudioPage.tsx의 createPixelEditCanvas)가 주입한다.
 *
 * 입력 규약: source(원본, 자연 해상도 RGBA)와 mask(studio-selection-tools.ts의
 * rasterizeSelectionMask 결과 — 흰색 알파 0..255 = 선택 강도, feather로 인한 부분 알파 포함)는
 * **반드시 같은 픽셀 크기**여야 한다(다르면 방어적으로 원본을 그대로 복제해 반환 — no-op). 둘 다 이
 * 함수가 변경하지 않는다(항상 새 버퍼를 반환 — heal-clone의 frozen 소스와 동일한 "입력 불변" 정신).
 *
 * 좌표/반전 규약: 이 모듈은 화면 반전(flipX/flipY)을 전혀 모른다 — buildSelectionMaskPlan이 이미
 * flipX/flipY를 반영해 원본(비반전) 픽셀 좌표로 마스크를 구운 상태로 넘어온다는 전제다(heal-clone의
 * dab 좌표, layer-mask의 브러시 좌표와 동일한 "호출부가 되반전해서 넘긴다" 규약).
 */
import {
  CONTENT_AWARE_FILL_TILE_PX_DEFAULT,
  CONTENT_AWARE_FILL_TILE_PX_RANGE,
} from "./content-aware-fill-contract";
import {
  MASK_ALPHA_EPS,
  computeContentAwareFillGrid,
  isTileKnownIdx,
  pickBestCandidateCore,
  tileRectPx,
  type FillGrid,
  type PxRect,
} from "./content-aware-fill-grid";

import type { StudioImageDataLike } from "../filter/filters";
import type { MaskCanvasLike, MaskCtx2DLike, MaskImageSource } from "../studio-selection-tools";

export {
  CONTENT_AWARE_FILL_TILE_PX_DEFAULT,
  CONTENT_AWARE_FILL_TILE_PX_RANGE,
} from "./content-aware-fill-contract";

// ---------------------------------------------------------------------------
// 상수
// ---------------------------------------------------------------------------

/** 타일 경계선 이음매 완화 밴드(로컬 px) — 이 폭 안의 픽셀만 3×3 평균으로 살짝 매끈하게 만든다. */
const SEAM_SMOOTH_BAND_PX = 1;

// ---------------------------------------------------------------------------
// 타입 · 내부 수치 헬퍼
// ---------------------------------------------------------------------------

export type ContentAwareFillOptions = {
  /** 타일 한 변 길이(원본 자연 px). 범위 밖 값은 클램프, 비유한은 기본값. */
  tilePx?: number;
};

/**
 * Cooperative main-thread options for large fills. Sync {@link contentAwareFillPixels} ignores
 * these — use {@link contentAwareFillPixelsAsync} / {@link bakeContentAwareFillToCanvasAsync}.
 */
export type ContentAwareFillAsyncOptions = ContentAwareFillOptions & {
  /** Yield between tile batches so UI input/paint can run. */
  yieldControl?: () => Promise<void>;
  /**
   * How many BFS tiles to process between yields. Default 48 — large enough to keep throughput,
   * small enough that a full-frame fill does not freeze the page for multi-second stretches.
   */
  yieldEveryTiles?: number;
};

/** Default tile batch size for cooperative content-aware fill. */
export const CONTENT_AWARE_FILL_YIELD_EVERY_TILES_DEFAULT = 48;

function clampNum(v: number, lo: number, hi: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return v < lo ? lo : v > hi ? hi : v;
}

/** 원본과 같은 크기의 독립된 복제본 — 입력을 절대 변경하지 않기 위한 클론. */
function cloneImageData(img: StudioImageDataLike): StudioImageDataLike {
  return { data: img.data.slice() as Uint8ClampedArray, width: img.width, height: img.height };
}

// ---------------------------------------------------------------------------
// (A-3) 타일 굽기 · 폴백 · 이음매 완화
// ---------------------------------------------------------------------------

/**
 * 후보 코어의 픽셀을 타깃 타일 위치에 복사 — 각 픽셀은 **그 픽셀 자신의** 원본 선택 알파만큼만
 * 원본과 블렌드된다(알파=1인 픽셀은 후보로 완전히 대체, feather로 인한 부분 알파는 자연스러운
 * 경계 블렌딩이 된다 — applySelectionAdjustToCanvas의 delete/adjust 합성과 동일한 알파 규약).
 * 타일 간 이음매를 여기서 완화하지 않는 이유(중요): "이미 확정된 이웃과 이번 타일 후보를 섞는" 방식은
 * 자칫 아직 채워지지 않은 원본(지워야 할) 픽셀을 그대로 남기는 회귀를 만들기 쉽다(초기 구현에서
 * 실제로 겪음 — 경계 바로 그 줄만 대체가 안 되는 버그). 그래서 "완전한 대체"를 여기서 보장하고,
 * 이음매 완화는 전부 끝난 뒤 smoothTileSeams 한 번의 후처리로 분리했다(아래 참고, §design도 동일 설명).
 */
function copyTileFill(
  work: Uint8ClampedArray,
  width: number,
  maskAlpha: Float32Array,
  rect: PxRect,
  candCore: PxRect
): void {
  for (let y = 0; y < rect.h; y += 1) {
    const ty = rect.y + y;
    const cy = candCore.y + y;
    for (let x = 0; x < rect.w; x += 1) {
      const tx = rect.x + x;
      const a = maskAlpha[ty * width + tx]!;
      if (a <= 0) continue;
      const cx = candCore.x + x;
      const tIdx = (ty * width + tx) * 4;
      const cIdx = (cy * width + cx) * 4;
      work[tIdx] = work[tIdx]! * (1 - a) + work[cIdx]! * a;
      work[tIdx + 1] = work[tIdx + 1]! * (1 - a) + work[cIdx + 1]! * a;
      work[tIdx + 2] = work[tIdx + 2]! * (1 - a) + work[cIdx + 2]! * a;
      work[tIdx + 3] = work[tIdx + 3]! * (1 - a) + work[cIdx + 3]! * a;
    }
  }
}

/** 마스크 알파>EPS 인 모든 픽셀(그리드 전체가 아니라 이미지 전체 기준)의 평균 RGB — 폴백 채움 색. */
function meanKnownColor(
  work: Uint8ClampedArray,
  width: number,
  height: number,
  maskAlpha: Float32Array
): { r: number; g: number; b: number } | null {
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let count = 0;
  const total = width * height;
  for (let i = 0; i < total; i += 1) {
    if (maskAlpha[i]! <= MASK_ALPHA_EPS) {
      const idx = i * 4;
      sr += work[idx]!;
      sg += work[idx + 1]!;
      sb += work[idx + 2]!;
      count += 1;
    }
  }
  return count > 0 ? { r: sr / count, g: sg / count, b: sb / count } : null;
}

/** rect 안의 선택된 픽셀만 단색으로 평탄하게 채운다(자체 알파 비율로 블렌드) — BFS 교착 폴백 전용. */
function flatFillRect(
  work: Uint8ClampedArray,
  width: number,
  maskAlpha: Float32Array,
  rect: PxRect,
  color: { r: number; g: number; b: number }
): void {
  for (let y = 0; y < rect.h; y += 1) {
    const ty = rect.y + y;
    for (let x = 0; x < rect.w; x += 1) {
      const tx = rect.x + x;
      const a = maskAlpha[ty * width + tx]!;
      if (a <= 0) continue;
      const idx = (ty * width + tx) * 4;
      work[idx] = work[idx]! * (1 - a) + color.r * a;
      work[idx + 1] = work[idx + 1]! * (1 - a) + color.g * a;
      work[idx + 2] = work[idx + 2]! * (1 - a) + color.b * a;
      work[idx + 3] = work[idx + 3]! * (1 - a) + 255 * a;
    }
  }
}

/**
 * 타일 경계선 완화 — 그리드 내부 경계선(로컬 좌표가 tilePx의 배수 근방)에 걸친 **선택된** 픽셀만
 * SEAM_SMOOTH_BAND_PX 폭으로 3×3 평균(이미지 경계는 클램프)과 원래 자기 알파 비율로 다시 블렌드한다.
 * 같은 패스 안에서 방금 평균 낸 값이 다시 재귀적으로 섞여 들어가는 편향을 막기 위해 항상 이전
 * 스냅샷에서 읽는다. 타일이 하나뿐이면(내부 경계선이 없음) 아무 일도 하지 않는다.
 * 단색 배경(§design 결정론 테스트)에서는 3×3 평균이 항상 같은 값이라 결과가 전혀 바뀌지 않는다.
 */
function smoothTileSeams(
  work: Uint8ClampedArray,
  width: number,
  height: number,
  maskAlpha: Float32Array,
  grid: FillGrid
): void {
  if (grid.cols <= 1 && grid.rows <= 1) return;
  const snapshot = work.slice();
  const band = SEAM_SMOOTH_BAND_PX;
  const tilePx = grid.tilePx;

  for (let y = grid.by; y < grid.by2; y += 1) {
    const localY = y - grid.by;
    const modY = localY % tilePx;
    const nearRowLine = modY < band || tilePx - modY <= band;
    for (let x = grid.bx; x < grid.bx2; x += 1) {
      const a = maskAlpha[y * width + x]!;
      if (a <= MASK_ALPHA_EPS) continue;
      const localX = x - grid.bx;
      const modX = localX % tilePx;
      const nearColLine = modX < band || tilePx - modX <= band;
      if (!nearRowLine && !nearColLine) continue;

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      let count = 0;
      for (let oy = -1; oy <= 1; oy += 1) {
        const ny = y + oy;
        if (ny < 0 || ny >= height) continue;
        for (let ox = -1; ox <= 1; ox += 1) {
          const nx = x + ox;
          if (nx < 0 || nx >= width) continue;
          const idx = (ny * width + nx) * 4;
          sr += snapshot[idx]!;
          sg += snapshot[idx + 1]!;
          sb += snapshot[idx + 2]!;
          sa += snapshot[idx + 3]!;
          count += 1;
        }
      }
      if (count === 0) continue;
      const idx = (y * width + x) * 4;
      work[idx] = work[idx]! * (1 - a) + (sr / count) * a;
      work[idx + 1] = work[idx + 1]! * (1 - a) + (sg / count) * a;
      work[idx + 2] = work[idx + 2]! * (1 - a) + (sb / count) * a;
      work[idx + 3] = work[idx + 3]! * (1 - a) + (sa / count) * a;
    }
  }
}

// ---------------------------------------------------------------------------
// (A-4) 엔트리포인트 — BFS 오케스트레이션
// ---------------------------------------------------------------------------

/**
 * 콘텐츠 인식 채우기 순수 코어 — source(RGBA, 원본 이미지 자연 해상도)와 mask(같은 크기, 알파=선택
 * 강도 0..255)를 받아 선택 영역을 주변 텍스처 근사로 채운 **새** StudioImageDataLike를 반환한다.
 * source/mask는 변경하지 않는다.
 *
 * 알고리즘 개요(§design에 전체 설명):
 *   1) 선택 알파 bbox + 패딩 한 타일 → 타일 그리드, 타일별 "구멍" 분류.
 *   2) 그리드 가장자리(패딩 덕분에 전부 비-구멍)에서 시작해 BFS로 안쪽 구멍 타일을 순서대로 처리 —
 *      이웃 타일 중 하나라도 "알려짐"이 된 구멍 타일만 큐에 들어간다(파동이 안쪽으로 전파).
 *   3) 각 타일마다 미리 정의된 8방향×반경 후보 중 문맥 가중 SSD가 최소인 것을 골라 그대로 복사.
 *   4) BFS로 끝내 닿지 못한 구멍 타일(고립된 선택 등, 정상 입력에선 드묾)은 평균색 폴백으로 채운다.
 *   5) 타일 경계선 근방만 가볍게 3×3 평균으로 이음매를 완화한다.
 *
 * width/height가 mask와 다르거나 비정상이면, 또는 선택 알파가 전부 0이면(채울 게 없음) source의
 * 복제본을 그대로 반환한다(no-op, 히스토리에 무의미한 변화를 남기지 않도록 호출부가 판단할 수 있게
 * `contentAwareFillHasWork`로 미리 확인하는 것을 권장 — 아래 참고).
 */
type ContentAwareFillRunState = {
  width: number;
  height: number;
  maskAlpha: Float32Array;
  grid: FillGrid;
  work: Uint8ClampedArray;
  queue: number[];
  tryEnqueue: (tc: number, tr: number) => void;
};

function prepareContentAwareFillRun(
  source: StudioImageDataLike,
  mask: StudioImageDataLike,
  opts?: ContentAwareFillOptions,
): ContentAwareFillRunState | { noop: StudioImageDataLike } {
  const width = source.width;
  const height = source.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { noop: cloneImageData(source) };
  }
  if (mask.width !== width || mask.height !== height) {
    return { noop: cloneImageData(source) };
  }

  const maskAlpha = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    maskAlpha[i] = mask.data[i * 4 + 3]! / 255;
  }

  const requestedTilePx = Math.round(
    clampNum(
      opts?.tilePx ?? CONTENT_AWARE_FILL_TILE_PX_DEFAULT,
      CONTENT_AWARE_FILL_TILE_PX_RANGE.min,
      CONTENT_AWARE_FILL_TILE_PX_RANGE.max,
      CONTENT_AWARE_FILL_TILE_PX_DEFAULT
    )
  );

  const grid = computeContentAwareFillGrid(maskAlpha, width, height, requestedTilePx);
  if (!grid) return { noop: cloneImageData(source) }; // 선택 없음 — 채울 게 없다.

  const work = source.data.slice() as Uint8ClampedArray;
  const total = grid.cols * grid.rows;
  const queued = new Uint8Array(total);
  const queue: number[] = [];

  const tryEnqueue = (tc: number, tr: number) => {
    if (tc < 0 || tr < 0 || tc >= grid.cols || tr >= grid.rows) return;
    const idx = tr * grid.cols + tc;
    if (grid.holeTile[idx] !== 1 || grid.filled[idx] === 1 || queued[idx] === 1) return;
    const ready =
      isTileKnownIdx(grid, tc - 1, tr) ||
      isTileKnownIdx(grid, tc + 1, tr) ||
      isTileKnownIdx(grid, tc, tr - 1) ||
      isTileKnownIdx(grid, tc, tr + 1);
    if (ready) {
      queued[idx] = 1;
      queue.push(idx);
    }
  };

  for (let tr = 0; tr < grid.rows; tr += 1) {
    for (let tc = 0; tc < grid.cols; tc += 1) tryEnqueue(tc, tr);
  }

  return { width, height, maskAlpha, grid, work, queue, tryEnqueue };
}

function processContentAwareFillTile(
  state: ContentAwareFillRunState,
  queueIndex: number,
): number {
  const { width, height, maskAlpha, grid, work, queue, tryEnqueue } = state;
  const idx = queue[queueIndex]!;
  const tc = idx % grid.cols;
  const tr = Math.floor(idx / grid.cols);
  const rect = tileRectPx(grid, tc, tr);
  const best = pickBestCandidateCore(work, width, height, maskAlpha, grid, rect);
  // 후보를 찾았을 때만 filled=1로 찍어야 미해결 타일이 잘못된 문맥 전파 없이 평균색 폴백에 걸린다.
  if (best) {
    copyTileFill(work, width, maskAlpha, rect, best);
    grid.filled[idx] = 1;
  }
  tryEnqueue(tc - 1, tr);
  tryEnqueue(tc + 1, tr);
  tryEnqueue(tc, tr - 1);
  tryEnqueue(tc, tr + 1);
  return queueIndex + 1;
}

function finalizeContentAwareFillRun(state: ContentAwareFillRunState): StudioImageDataLike {
  const { width, height, maskAlpha, grid, work } = state;
  const total = grid.cols * grid.rows;

  // 폴백 — BFS 프론티어가 닿지 못했거나(고립된 구멍) 후보를 못 찾은 타일을 평균색으로 마저 채운다.
  const remaining: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (grid.holeTile[i] === 1 && grid.filled[i] === 0) remaining.push(i);
  }
  if (remaining.length > 0) {
    const fallback = meanKnownColor(work, width, height, maskAlpha) ?? { r: 200, g: 200, b: 200 };
    for (const idx of remaining) {
      const tc = idx % grid.cols;
      const tr = Math.floor(idx / grid.cols);
      flatFillRect(work, width, maskAlpha, tileRectPx(grid, tc, tr), fallback);
      grid.filled[idx] = 1;
    }
  }

  smoothTileSeams(work, width, height, maskAlpha, grid);

  return { data: work, width, height };
}

export function contentAwareFillPixels(
  source: StudioImageDataLike,
  mask: StudioImageDataLike,
  opts?: ContentAwareFillOptions
): StudioImageDataLike {
  const prepared = prepareContentAwareFillRun(source, mask, opts);
  if ("noop" in prepared) return prepared.noop;

  let qi = 0;
  while (qi < prepared.queue.length) {
    qi = processContentAwareFillTile(prepared, qi);
  }

  return finalizeContentAwareFillRun(prepared);
}

/**
 * Same pixel result as {@link contentAwareFillPixels}, but yields between BFS tile batches so a
 * large selection fill does not monopolize the main thread for the entire run.
 */
export async function contentAwareFillPixelsAsync(
  source: StudioImageDataLike,
  mask: StudioImageDataLike,
  opts?: ContentAwareFillAsyncOptions,
): Promise<StudioImageDataLike> {
  const prepared = prepareContentAwareFillRun(source, mask, opts);
  if ("noop" in prepared) return prepared.noop;

  const yieldEvery = Math.max(
    1,
    Math.round(opts?.yieldEveryTiles ?? CONTENT_AWARE_FILL_YIELD_EVERY_TILES_DEFAULT),
  );
  const yieldControl = opts?.yieldControl;
  let qi = 0;
  let processed = 0;
  while (qi < prepared.queue.length) {
    qi = processContentAwareFillTile(prepared, qi);
    processed += 1;
    if (yieldControl && processed % yieldEvery === 0) {
      await yieldControl();
    }
  }

  return finalizeContentAwareFillRun(prepared);
}

/**
 * 실행 전 가드 — mask에 실제로 채울 알파(>0)가 하나라도 있는지만 빠르게 확인한다. StudioPage 쪽에서
 * "적용" 버튼 활성화 여부나 무의미한 캔버스 생성을 피하는 용도(isSelectionAdjustNoop과 같은 역할).
 */
export function contentAwareFillHasWork(mask: StudioImageDataLike): boolean {
  const total = mask.width * mask.height;
  for (let i = 0; i < total; i += 1) {
    if (mask.data[i * 4 + 3]! > 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// (B) 캔버스 팩토리 orchestration — bakeHealCloneStrokeToCanvas와 동일 관례
// ---------------------------------------------------------------------------

/**
 * studio-selection-tools.ts의 MaskCtx2DLike를 확장 — 픽셀을 읽고 쓰려면 get/putImageData가
 * 필요하다. studio-heal-clone.ts의 HealCloneCtx2DLike와 구조가 같지만, 그 모듈의 docstring이
 * 설명하듯 서로 다른 픽셀 편집 도구가 우연히 구조가 같다고 타입을 공유하지 않는 것이 이 파일들의
 * 관례라 여기서도 독립적으로 정의한다. StudioPage.tsx의 createPixelEditCanvas는 진짜
 * CanvasRenderingContext2D를 반환하므로 **수정 없이 그대로** 이 자리에 넘길 수 있다(구조적 호환).
 */
export type ContentAwareFillCtx2DLike = MaskCtx2DLike & {
  getImageData(sx: number, sy: number, sw: number, sh: number): StudioImageDataLike;
  putImageData(imageData: StudioImageDataLike, dx: number, dy: number): void;
};

/** 오프스크린 캔버스 팩토리 — DOM 의존부를 호출자(StudioPage)가 주입한다. */
export type ContentAwareFillCanvasFactory = (
  width: number,
  height: number
) => { canvas: MaskCanvasLike & MaskImageSource; ctx: ContentAwareFillCtx2DLike } | null;

/**
 * source(원본 이미지)+mask(rasterizeSelectionMask 결과)로 콘텐츠 인식 채우기를 실행해 결과 캔버스를
 * 만든다. applySelectionAdjustToCanvas/bakeHealCloneStrokeToCanvas와 동일한 "오프스크린 캔버스에
 * 그려 getImageData → 순수 계산 → putImageData" 관례 — 이 함수 자체는 알고리즘을 전혀 모르고
 * contentAwareFillPixels에 전부 위임한다. 캔버스 생성 순서: source용 1개 → mask용 1개 → 결과용 1개
 * (총 3개, 실패 시 그 시점에서 즉시 null).
 */
function prepareContentAwareFillCanvasBuffers(
  source: MaskImageSource,
  mask: MaskImageSource,
  width: number,
  height: number,
  createCanvas: ContentAwareFillCanvasFactory,
): { w: number; h: number; srcData: StudioImageDataLike; maskData: StudioImageDataLike } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));

  const srcCanvas = createCanvas(w, h);
  if (!srcCanvas) return null;
  srcCanvas.ctx.drawImage(source, 0, 0);

  const maskCanvas = createCanvas(w, h);
  if (!maskCanvas) return null;
  maskCanvas.ctx.drawImage(mask, 0, 0);

  return {
    w,
    h,
    srcData: srcCanvas.ctx.getImageData(0, 0, w, h),
    maskData: maskCanvas.ctx.getImageData(0, 0, w, h),
  };
}

export function bakeContentAwareFillToCanvas(
  source: MaskImageSource,
  mask: MaskImageSource,
  width: number,
  height: number,
  opts: ContentAwareFillOptions | undefined,
  createCanvas: ContentAwareFillCanvasFactory
): (MaskCanvasLike & MaskImageSource) | null {
  const buffers = prepareContentAwareFillCanvasBuffers(source, mask, width, height, createCanvas);
  if (!buffers) return null;

  const result = contentAwareFillPixels(buffers.srcData, buffers.maskData, opts);

  const out = createCanvas(buffers.w, buffers.h);
  if (!out) return null;
  out.ctx.putImageData(result, 0, 0);
  return out.canvas;
}

/**
 * Async bake path for StudioPage — cooperative tile yields + same pixel contract as the sync bake.
 */
export async function bakeContentAwareFillToCanvasAsync(
  source: MaskImageSource,
  mask: MaskImageSource,
  width: number,
  height: number,
  opts: ContentAwareFillAsyncOptions | undefined,
  createCanvas: ContentAwareFillCanvasFactory,
): Promise<(MaskCanvasLike & MaskImageSource) | null> {
  const buffers = prepareContentAwareFillCanvasBuffers(source, mask, width, height, createCanvas);
  if (!buffers) return null;

  const result = await contentAwareFillPixelsAsync(buffers.srcData, buffers.maskData, opts);

  const out = createCanvas(buffers.w, buffers.h);
  if (!out) return null;
  out.ctx.putImageData(result, 0, 0);
  return out.canvas;
}

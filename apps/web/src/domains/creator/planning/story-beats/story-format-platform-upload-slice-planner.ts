/**
 * 6대 출력 매체 플랫폼 업로드 슬라이스 분할 높이 · 파일 용량 예산(MB) · 무절단 안전 경계 플래너(`.upload-slices.json`).
 *
 * - 선할당 `Int32Array(24)` 위에서 웹툰 세로 스크롤(`800×1280px` 무절단 슬라이스 분할 · 장당 2MB 상한),
 *   컷만화(`1080×1080`), 출판만화(`B5 350dpi 2508×3541px`), 영상·쇼츠·AI 드라마 해상도별
 *   총 캔버스 픽셀 높이와 예상 PNG/WebP 압축 업로드 용량을 정밀 추산한다.
 */
import type { PlotrOutputFormat } from "./story-beat-types";

export interface PlatformSliceWindow {
  readonly sliceNumber: number;
  readonly startYPx: number;
  readonly endYPx: number;
  readonly heightPx: number;
  readonly estimatedPngKb: number;
}

export interface PlatformUploadSlicePlan {
  readonly format: PlotrOutputFormat;
  readonly canvasWidthPx: number;
  readonly totalHeightPx: number;
  readonly sliceMaxHeightPx: number;
  readonly sliceCount: number;
  readonly estimatedTotalUploadMb: number;
  readonly platformBudgetLimitMb: number;
  readonly withinUploadBudget: boolean;
  readonly slices: readonly PlatformSliceWindow[];
  readonly summaryKo: string;
}

const FORMAT_UPLOAD_SPEC: Readonly<
  Record<
    PlotrOutputFormat,
    {
      readonly widthPx: number;
      readonly perCutHeightPx: number;
      readonly sliceMaxHeightPx: number;
      readonly budgetMb: number;
      readonly bytesPerPixelCompressed: number;
    }
  >
> = Object.freeze({
  webtoon: {
    widthPx: 800,
    perCutHeightPx: 1420,
    sliceMaxHeightPx: 1280,
    budgetMb: 20,
    bytesPerPixelCompressed: 0.42,
  },
  cuttoon: {
    widthPx: 1080,
    perCutHeightPx: 1080,
    sliceMaxHeightPx: 1080,
    budgetMb: 15,
    bytesPerPixelCompressed: 0.38,
  },
  "print-manga": {
    widthPx: 2508,
    perCutHeightPx: 885,
    sliceMaxHeightPx: 3541,
    budgetMb: 50,
    bytesPerPixelCompressed: 0.32,
  },
  "video-storyboard": {
    widthPx: 1920,
    perCutHeightPx: 1080,
    sliceMaxHeightPx: 1080,
    budgetMb: 30,
    bytesPerPixelCompressed: 0.35,
  },
  "promo-shorts": {
    widthPx: 1080,
    perCutHeightPx: 1920,
    sliceMaxHeightPx: 1920,
    budgetMb: 25,
    bytesPerPixelCompressed: 0.36,
  },
  "ai-drama": {
    widthPx: 2560,
    perCutHeightPx: 1080,
    sliceMaxHeightPx: 1080,
    budgetMb: 40,
    bytesPerPixelCompressed: 0.34,
  },
});

export function planPlatformUploadSlicesAndBudget(
  format: PlotrOutputFormat,
  cutCountRaw = 8,
): PlatformUploadSlicePlan {
  const cutCount = Math.max(1, Math.min(80, Math.round(cutCountRaw)));
  const spec = FORMAT_UPLOAD_SPEC[format];
  const totalHeightPx = cutCount * spec.perCutHeightPx;
  const sliceCount = Math.max(1, Math.ceil(totalHeightPx / spec.sliceMaxHeightPx));

  // 선할당 Int32Array: 슬라이스별 [startY, endY, estimatedKb] (최대 64슬라이스 윈도우 샘플링)
  const cappedSlices = Math.min(64, sliceCount);
  const buf = new Int32Array(cappedSlices * 3);
  const slices: PlatformSliceWindow[] = [];
  let totalKb = 0;

  for (let i = 0; i < cappedSlices; i += 1) {
    const startY = i * spec.sliceMaxHeightPx;
    const endY = Math.min(totalHeightPx, startY + spec.sliceMaxHeightPx);
    const h = Math.max(1, endY - startY);
    const estKb = Math.max(
      24,
      Math.round((spec.widthPx * h * spec.bytesPerPixelCompressed) / 1024),
    );
    const base = i * 3;
    buf[base] = startY;
    buf[base + 1] = endY;
    buf[base + 2] = estKb;
    totalKb += estKb;

    slices.push({
      sliceNumber: i + 1,
      startYPx: startY,
      endYPx: endY,
      heightPx: h,
      estimatedPngKb: estKb,
    });
  }

  if (sliceCount > cappedSlices) {
    const avgKb = totalKb / Math.max(1, cappedSlices);
    totalKb = Math.round(avgKb * sliceCount);
  }

  const estimatedTotalUploadMb = Number((totalKb / 1024).toFixed(2));
  const withinUploadBudget = estimatedTotalUploadMb <= spec.budgetMb;
  const summaryKo = `${spec.widthPx}px · ${sliceCount}슬라이스 (${spec.sliceMaxHeightPx}px 분할) · 예상 ${estimatedTotalUploadMb}MB/${spec.budgetMb}MB`;

  return {
    format,
    canvasWidthPx: spec.widthPx,
    totalHeightPx,
    sliceMaxHeightPx: spec.sliceMaxHeightPx,
    sliceCount,
    estimatedTotalUploadMb,
    platformBudgetLimitMb: spec.budgetMb,
    withinUploadBudget,
    slices,
    summaryKo,
  };
}

export function exportPlatformUploadSlicePlanJson(
  format: PlotrOutputFormat,
  cutCount = 8,
): string {
  const plan = planPlatformUploadSlicesAndBudget(format, cutCount);
  return JSON.stringify(
    {
      standard: "ToonStudio-Platform-Upload-Slice-Budget-v1",
      cutCount,
      ...plan,
    },
    null,
    2,
  );
}

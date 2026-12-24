import { buildSelectionMaskPlan, paintSelectionMaskSteps, type PixelSelection } from "../studio-selection-tools";
import { loadFloodFillSourceImage } from "../workspace/flood-fill";

import { exactSelectionFromMask } from "./studio-selection-exact-mask";
import { shrinkMaskToSubject, type ShrinkTargetBackgroundMode } from "./studio-shrink-selection";

/** 이보다 큰 그림은 화면이 오래 멈추지 않도록 줄여서 계산한다. 1080×1920까지는 원본 픽셀 그대로다. */
const MAX_PIXELS = 2_097_152;

export interface ShrinkSelectionToArtInput {
  readonly src: string;
  readonly selection: PixelSelection;
  /** 끊어진 선에서 막을 틈의 폭(그림 픽셀). */
  readonly closeGapPx: number;
  readonly targetMode: ShrinkTargetBackgroundMode;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly signal?: AbortSignal;
}

export type ShrinkSelectionToArtResult =
  | { readonly kind: "fitted"; readonly selection: PixelSelection }
  /** 안쪽이 모두 배경이다. */
  | { readonly kind: "empty" }
  /** 줄일 배경이 없다. */
  | { readonly kind: "unchanged" };

/** 느슨하게 두른 선택을 작가의 그림에서 배경을 따라 줄여 외곽선에 맞춘다. 선택은 보이는 방향의 좌표다. */
export async function shrinkSelectionToArt({
  src, selection, closeGapPx, targetMode, flipX, flipY, signal,
}: ShrinkSelectionToArtInput): Promise<ShrinkSelectionToArtResult> {
  const image = await loadFloodFillSourceImage(src, signal);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error("이미지 크기를 확인할 수 없어요.");
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (naturalWidth * naturalHeight)));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("캔버스를 만들 수 없어요.");
  context.setTransform(flipX ? -1 : 1, 0, 0, flipY ? -1 : 1, flipX ? width : 0, flipY ? height : 0);
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  context.setTransform(1, 0, 0, 1, 0, 0);
  const plan = buildSelectionMaskPlan({ ...selection, featherPx: 0 }, width, height);
  if (!plan) return { kind: "empty" };
  paintSelectionMaskSteps(context, plan);
  const painted = context.getImageData(0, 0, width, height).data;
  canvas.width = 1;
  canvas.height = 1;
  const loose = new Uint8Array(width * height);
  let looseCount = 0;
  for (let index = 0; index < loose.length; index += 1) {
    if ((painted[index * 4 + 3]! >= 128) === selection.invert) continue;
    loose[index] = 255;
    looseCount += 1;
  }
  const { mask, selectedPixelCount } = shrinkMaskToSubject({ data, width, height }, loose, new Uint8Array(loose.length), {
    targetMode, closeGapRadius: Math.ceil((closeGapPx * scale) / 2),
  });
  if (selectedPixelCount === 0) return { kind: "empty" };
  if (selectedPixelCount >= looseCount) return { kind: "unchanged" };
  const fitted = exactSelectionFromMask({ width, height, alpha: new Uint8ClampedArray(mask) }, selection.featherPx);
  return fitted ? { kind: "fitted", selection: fitted } : { kind: "empty" };
}

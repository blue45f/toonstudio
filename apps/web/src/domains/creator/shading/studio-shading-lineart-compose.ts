/**
 * 자동 명암 "선화 참조"의 참조 합성(작업 해상도에서 바로).
 *
 * 고급 채우기의 composeStudioFillReferenceImage는 대상 자연 해상도 캔버스에 합성하고 PNG로 인코딩해 data URL을 돌려준다.
 * 자동 명암은 작업 해상도(긴 변 1024, 휴대 768)만 쓰므로 그 경로(전체 해상도 캔버스 → PNG → data URL → 다시 디코드 → 줄이기)는
 * 메인 스레드 시간과 메모리를 낭비한다. 여기서는 같은 행렬(studioFillLayerToTargetMatrix: 위치·배율·회전·반전)에 작업
 * 해상도 배율을 앞에 곱해 width×height 캔버스에 선화 레이어 하나만 그리고 getImageData로 바로 읽는다.
 * - 대상 픽셀은 그리지 않는다(고급 채우기 "참조" 범위도 대상을 빼고 합성한다). 대상의 자연 크기와 변형만 쓴다.
 * - 기울임(skew)은 옮기지 않는다. 기울인 레이어는 후보 단계에서 이미 뺐다(studio-shading-lineart-reference).
 * - 레이어 불투명도는 굽지 않는다. 선이 어디 있는지는 화면 불투명도와 상관없고, 굽으면 불투명도를 낮춘 스캔 선화의 흰
 *   바탕이 반투명이 되어 종이로 읽히지 않고 전부 벽이 된다(먹선 판정: studio-shading-lineart-barrier).
 * - 네트워크 요청은 없다(문서가 가진 data URL·blob만 그림 로더로 디코드한다). 취소 신호를 따른다.
 */
import {
  multiplyStudioFillAffine,
  studioFillAffineIsPixelAligned,
  studioFillLayerToTargetMatrix,
  type StudioFillReferenceLayer,
} from "../fill/fill-reference";
import { loadFloodFillSourceImage } from "../workspace/flood-fill";

import type { StudioImageDataLike } from "../filter/filters";

export interface StudioShadingLineArtComposeInput {
  /** 대상 레이어(변형만 쓴다). */
  readonly target: StudioFillReferenceLayer;
  /** 대상 원본의 자연 크기. */
  readonly targetNatural: { readonly width: number; readonly height: number };
  /** 그릴 선화 레이어. */
  readonly layer: StudioFillReferenceLayer;
  /** 작업 해상도(대상 자연 크기를 같은 비율로 줄인 크기). */
  readonly width: number;
  readonly height: number;
  readonly signal?: AbortSignal;
}

export type StudioShadingLineArtComposer = (input: StudioShadingLineArtComposeInput) => Promise<StudioImageDataLike>;

interface ComposeCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): CanvasRenderingContext2D | null;
}

export interface StudioShadingLineArtComposeDeps {
  readonly createCanvas?: (width: number, height: number) => ComposeCanvas | null;
  readonly loadImage?: (src: string, signal?: AbortSignal) => Promise<CanvasImageSource & { readonly naturalWidth?: number; readonly naturalHeight?: number; readonly width: number; readonly height: number }>;
}

function abortError(): DOMException {
  return new DOMException("선화 읽기를 취소했어요.", "AbortError");
}

function defaultCanvas(width: number, height: number): ComposeCanvas | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** 선화 레이어 하나를 대상 픽셀 공간의 작업 해상도(width×height)로 합성해 RGBA로 돌려준다. */
export async function composeStudioShadingLineArtReference(
  input: StudioShadingLineArtComposeInput,
  deps: StudioShadingLineArtComposeDeps = {},
): Promise<StudioImageDataLike> {
  const { target, targetNatural, layer, width, height, signal } = input;
  if (!(width >= 1 && height >= 1 && targetNatural.width >= 1 && targetNatural.height >= 1)) throw new Error("invalid-size");
  if (signal?.aborted) throw abortError();
  const image = await (deps.loadImage ?? loadFloodFillSourceImage)(layer.src, signal);
  if (signal?.aborted) throw abortError();
  const natural = { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
  if (!natural.width || !natural.height) throw new Error("unreadable");
  const canvas = (deps.createCanvas ?? defaultCanvas)(width, height);
  if (!canvas) throw new Error("no-canvas");
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no-canvas");
    const toWork = { a: width / targetNatural.width, b: 0, c: 0, d: height / targetNatural.height, e: 0, f: 0 };
    const matrix = multiplyStudioFillAffine(toWork, studioFillLayerToTargetMatrix(layer, natural, target, targetNatural));
    context.clearRect(0, 0, width, height);
    context.globalAlpha = 1;
    context.imageSmoothingEnabled = !studioFillAffineIsPixelAligned(matrix);
    if (context.imageSmoothingEnabled) context.imageSmoothingQuality = "high";
    context.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
    context.drawImage(image, 0, 0, natural.width, natural.height);
    context.setTransform(1, 0, 0, 1, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    if (signal?.aborted) throw abortError();
    return { data: pixels.data, width, height };
  } finally {
    // 작업 해상도라 작지만, 실패 경로에서도 바로 놓는다.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * 고른 그림(종이·천 사진, 스캔, 무늬)을 브러시 질감 타일로 만든다.
 *
 * 그림 가운데의 정사각형을 작은 회색 그림으로 줄이고 사방이 이어지게 다듬는다. 결과는 파일이 아니라 타일 값이라 획과
 * 브러시가 스스로 들고 다니며, 원본 그림은 저장하거나 보내지 않는다. 밝은 곳이 종이의 튀어나온 곳이라 색이 더 묻는다.
 *
 * - 이미 이어지는 무늬는 그대로 둔다. 무늬 한 장을 정확히 잘라 온 그림이 밀리거나 흐려지지 않는다.
 * - 이어지지 않으면 조명부터 고르게 한다. 종이의 결은 몇 % 차이인데 사진의 조명은 수십 %가 달라서, 그대로 두면 결 대신
 *   얼룩이 타일마다 되풀이된다. 그다음 무늬가 되풀이되는 자리에서 잘라 잇는다(`tileStudioGrainPicture`).
 * - 대비는 검정부터 흰색까지 편다. 어떤 그림을 골라도 «질감 진하기»가 같은 세기로 듣는다.
 */

import { probeImageBlob } from "../publishing/submission-archive/submission-image-probe";

import {
  STUDIO_GRAIN_LARGEST_TILE,
  STUDIO_GRAIN_PICTURE_SIZE,
  studioGrainPictureTiles,
  tileStudioGrainPicture,
} from "./studio-brush-grain-image-repeat";
import { averageStudioGray, encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";

import type { StudioBrushGrainPictureTile } from "./studio-brush-grain-tile";

/** 고른 그림의 가운데 정사각형. 밝기만 남기며, 넓이를 바꿔 가며 타일을 다시 만드는 동안만 쥐고 있는다. */
export interface StudioBrushGrainImage {
  readonly size: number;
  /** 0(검정)..255(흰색). */
  readonly luminance: Uint8Array;
}

/** 넓이를 25%까지 줄여도 타일을 자를 만큼의 칸이 남도록 푼다. 더 크면 넓이를 바꿀 때마다 느려진다. */
const LIMITS = { bytes: 16 * 1_024 * 1_024, pixels: 50_000_000, side: 16, decodedSide: 4 * STUDIO_GRAIN_PICTURE_SIZE } as const;
/** 무늬로 볼 수 있는 가장 작은 밝기 차이(0..255). 이보다 고르면 펴도 압축 잡음만 남는다. */
const MINIMUM_CONTRAST = 4;

/**
 * 질감을 만들지 못한 까닭: 빈 파일 · PNG/JPG/WebP가 아님 · 16MB 초과 · 16px 미만 · 5천만 화소 초과 · 브라우저가 풀지 못함 ·
 * 무늬가 없음.
 */
export type StudioBrushGrainImageErrorCode = "empty" | "type" | "bytes" | "small" | "pixels" | "decode" | "blank";

export class StudioBrushGrainImageError extends Error {
  readonly code: StudioBrushGrainImageErrorCode;

  constructor(code: StudioBrushGrainImageErrorCode, options?: ErrorOptions) {
    super(`질감 그림을 쓰지 못했다: ${code}`, options);
    this.name = "StudioBrushGrainImageError";
    this.code = code;
  }
}

export function studioBrushGrainImageErrorCode(error: unknown): StudioBrushGrainImageErrorCode {
  return error instanceof StudioBrushGrainImageError ? error.code : "decode";
}

export interface StudioBrushGrainDecodedSquare {
  readonly size: number;
  /** RGBA. */
  readonly data: Uint8ClampedArray;
}

/** 브라우저로 풀어 가운데 정사각형만 그린다. 사진에 적힌 회전은 브라우저가 이미 적용한다. */
async function decodeCentreSquare(file: File): Promise<StudioBrushGrainDecodedSquare> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height), size = Math.min(side, LIMITS.decodedSide);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new StudioBrushGrainImageError("decode");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    return { size, data: context.getImageData(0, 0, size, size).data };
  } finally {
    bitmap.close();
  }
}

export async function readStudioBrushGrainImage(
  file: File,
  decode: (file: File) => Promise<StudioBrushGrainDecodedSquare> = decodeCentreSquare,
): Promise<StudioBrushGrainImage> {
  if (file.size === 0) throw new StudioBrushGrainImageError("empty");
  if (file.size > LIMITS.bytes) throw new StudioBrushGrainImageError("bytes");
  const header = await probeImageBlob(file);
  if (!header.ok) throw new StudioBrushGrainImageError(header.failure === "unsupported" ? "type" : "decode");
  if (Math.min(header.width, header.height) < LIMITS.side) throw new StudioBrushGrainImageError("small");
  if (header.width * header.height > LIMITS.pixels) throw new StudioBrushGrainImageError("pixels");
  try {
    const { size, data } = await decode(file);
    return {
      size,
      // 투명한 곳은 흰 종이다.
      luminance: Uint8Array.from({ length: size * size }, (_, index) => {
        const at = index * 4, alpha = data[at + 3]! / 255;
        return Math.round((data[at]! * 0.2126 + data[at + 1]! * 0.7152 + data[at + 2]! * 0.0722) * alpha + 255 * (1 - alpha));
      }),
    };
  } catch (error) {
    throw error instanceof StudioBrushGrainImageError ? error : new StudioBrushGrainImageError("decode", { cause: error });
  }
}

/** 그림 전체에 걸친 밝기의 기울기와 휨을 나눠 없앤다. 여섯 식이 서로 직교해 세기를 하나씩 따로 구한다. */
function evenLighting(values: Float64Array, size: number): Float64Array {
  const flat = new Float64Array(size).fill(1), slope = flat.map((_, index) => index - (size - 1) / 2);
  const bend = slope.map((value) => value * value - (size * size - 1) / 12);
  const surface = new Float64Array(values.length);
  let mean = 0;
  for (const [across, down] of [[flat, flat], [slope, flat], [flat, slope], [bend, flat], [flat, bend], [slope, slope]] as const) {
    let match = 0, power = 0;
    for (let index = 0; index < values.length; index += 1) {
      const shape = across[index % size]! * down[Math.floor(index / size)]!;
      match += shape * values[index]!;
      power += shape * shape;
    }
    if (across === flat && down === flat) mean = match / power;
    for (let index = 0; index < values.length; index += 1) {
      surface[index] = surface[index]! + across[index % size]! * down[Math.floor(index / size)]! * match / power;
    }
  }
  return values.map((value, index) => value * mean / Math.max(surface[index]!, mean / 4, 1));
}

function stretchContrast(values: Float64Array): Float64Array {
  const sorted = Float64Array.from(values).sort();
  const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))]!;
  // 넓은 바탕에 작은 점만 있는 무늬는 양 끝 1%를 버리면 점까지 사라진다.
  const [low, high] = at(0.99) - at(0.01) >= MINIMUM_CONTRAST ? [at(0.01), at(0.99)] : [at(0), at(1)];
  if (high - low < MINIMUM_CONTRAST) throw new StudioBrushGrainImageError("blank");
  return values.map((value) => Math.min(255, Math.max(0, (value - low) / (high - low) * 255)));
}

/** `coverage`는 그림의 가운데에서 쓸 폭의 비율(0..1]이다. 작을수록 무늬가 크게 들어온다. */
export function makeStudioBrushGrainImageTile(image: StudioBrushGrainImage, coverage = 1): StudioBrushGrainPictureTile {
  const side = Math.max(LIMITS.side, Math.round(image.size * coverage)), start = Math.floor((image.size - side) / 2);
  const cropped = new Uint8Array(side * side);
  for (let row = 0; row < side; row += 1) {
    const from = (start + row) * image.size + start;
    cropped.set(image.luminance.subarray(from, from + side), row * side);
  }
  const shrunk = (size: number) => averageStudioGray(cropped, side, side, size, size);
  const size = Math.min(side, STUDIO_GRAIN_LARGEST_TILE), whole = shrunk(size);
  if (studioGrainPictureTiles(whole, size)) return encodeStudioBrushGrainPicture(size, size, stretchContrast(whole));
  const working = Math.min(side, STUDIO_GRAIN_PICTURE_SIZE), tile = tileStudioGrainPicture(evenLighting(shrunk(working), working), working);
  return encodeStudioBrushGrainPicture(tile.width, tile.height, stretchContrast(tile.values));
}

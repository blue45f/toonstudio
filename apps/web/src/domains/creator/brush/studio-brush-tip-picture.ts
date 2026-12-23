/**
 * 촉의 큰 그림 — 가져온 촉을 256칸까지 담는다.
 *
 * 칸마다 한 바이트인 `alphaMapBase64`는 64칸이 한계라 큰 붓에서 촉이 흐려진다. 여기서는 같은 촉을 질감 그림과 같은 형식
 * (`studio-brush-picture-codec`)으로 적는다. 이 형식을 모르는 편집기가 읽을 작은 그림은 `alphaMapBase64`에 함께 남긴다.
 *
 * 진하기 0..1을 밝기 128..255에 적는다. 이 형식에서 128은 "아무 물결도 없음"이라 빈 네모가 글자를 거의 쓰지 않는다. 도장은
 * 한자리에 수십 번 겹치므로, 빈 곳에 1/255만 남아도 획 둘레가 뿌옇게 된다. 그래서 작은 그림에서 비어 있는 칸은 큰 그림에서도 비운다.
 *
 * 저장된 획이 이 형식을 쓴다. 옮기는 식을 바꾸면 이미 그린 그림이 달라진다.
 */

import { decodeStudioBrushPictureValues } from "./studio-brush-picture-codec";

export interface StudioBrushTipPicture {
  /** 정사각 그림의 한 변(칸). */
  readonly size: number;
  /** base64. */
  readonly data: string;
}

/** 그림의 한 변과 글자 수의 한도. 푸는 시간과 획 하나의 저장 크기를 묶는다. */
export const STUDIO_BRUSH_TIP_PICTURE_LIMITS = { side: 256, characters: 5_464 } as const;
/** 빈 칸과 꽉 찬 칸의 밝기. */
export const STUDIO_BRUSH_TIP_PICTURE_TONES = { empty: 128, full: 255 } as const;

/** 읽을 수 없는 그림은 null이다. 부르는 쪽은 함께 적힌 작은 그림을 쓴다. */
export function normalizeStudioBrushTipPicture(value: unknown): StudioBrushTipPicture | null {
  if (typeof value !== "object" || value === null) return null;
  const { size, data } = value as Record<string, unknown>;
  return typeof size === "number" && Number.isSafeInteger(size) && size >= 1 && size <= STUDIO_BRUSH_TIP_PICTURE_LIMITS.side
    && typeof data === "string" && data.length % 4 === 0 && data.length <= STUDIO_BRUSH_TIP_PICTURE_LIMITS.characters
    && /^[A-Za-z0-9+/]+={0,2}$/u.test(data)
    ? { size, data }
    : null;
}

/** 칸마다의 진하기(0..1). `copy`는 함께 적힌 작은 그림의 바이트다. */
export function decodeStudioBrushTipPicture({ size, data }: StudioBrushTipPicture, copy: Uint8Array): Float32Array {
  const { empty, full } = STUDIO_BRUSH_TIP_PICTURE_TONES, side = Math.sqrt(copy.length);
  const cellOf = (at: number) => Math.floor(at * side / size);
  return Float32Array.from(decodeStudioBrushPictureValues({ width: size, height: size, data }), (tone, index) => (
    copy[cellOf(Math.floor(index / size)) * side + cellOf(index % size)] ? Math.min(1, Math.max(0, (tone - empty) / (full - empty))) : 0
  ));
}

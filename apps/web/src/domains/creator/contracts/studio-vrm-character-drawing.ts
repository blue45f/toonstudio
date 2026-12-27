import { isStudioVrmCharacterDrawing, type StudioVrmCharacterTone } from "@toonstudio/contracts/studio-vrm-scene-fields";

import type { CharacterMaterialOverrideV3 } from "./character-document/character-document";
import type { CharacterEyeHighlightLookV3 } from "./character-document/character-eye-highlight";
import type { CharacterGroomDocument } from "./character-document/character-groom-schema";
import type { CharacterSurfaceInkLayer, CharacterSurfaceInkStroke } from "./character-document/character-surface-ink-schema";

/** 메시 경로와 토폴로지는 획에 한 번만 쓴다. 일반 펜의 고정 접선·스킨 값만 생략한다. */
type SurfacePoint = readonly [
  primitive: number, triangle: number, u: number, v: number, w: number,
  nx: number, ny: number, nz: number, pressure: number, width: number,
];
export type StudioVrmInkPoint = SurfacePoint | readonly [
  ...SurfacePoint,
  tx: number, ty: number, tz: number, i0: number, i1: number, i2: number, i3: number,
  w0: number, w1: number, w2: number, w3: number,
];

interface DrawingStroke extends Omit<CharacterSurfaceInkStroke, "anchors"> {
  readonly anchors: readonly StudioVrmInkPoint[];
}

interface DrawingLayer extends Omit<CharacterSurfaceInkLayer, "strokes"> {
  readonly strokes: readonly DrawingStroke[];
}

/** 문서 원본과 독립적인 한 컷의 입체선. 파일 모델은 기기별 보관함 ID 대신 모델 해시를 쓴다. */
export interface StudioVrmCharacterDrawing {
  readonly version: 1;
  readonly modelKey: string;
  readonly groom: CharacterGroomDocument;
  readonly ink: readonly DrawingLayer[];
  readonly hairBase: string | null;
  readonly originalHair: { readonly baseColor: string; readonly rimColor: string } | null;
  readonly materials: readonly CharacterMaterialOverrideV3[];
  readonly outline: string | null;
  /** 그림이 없어도 작업실 재질을 복원한다. 가닥별 재질은 materials에 별도로 둔다. */
  readonly tone?: Partial<StudioVrmCharacterTone>;
  /** 이 컷에서 확정한 홍채색. null은 모델 본래의 눈색이며, 값이 없는 컷은 원본 편집값을 유지한다. */
  readonly irisColor?: string | null;
  /** 꺼 둔 값도 위치와 모양을 보존한다. 설정이 없으면 원래 눈만 그린다. */
  readonly eyeHighlight?: CharacterEyeHighlightLookV3;
}

export function isStudioVrmDrawingSnapshot(value: unknown, model: unknown): value is StudioVrmCharacterDrawing {
  return isStudioVrmCharacterDrawing(value, model);
}

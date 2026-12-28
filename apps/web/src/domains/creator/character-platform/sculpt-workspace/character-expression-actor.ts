import { createContext, useMemo } from "react";

import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "./character-binding-defaults";

import type { CharacterHostSnapshot } from "./character-sculpt-contract";

/** 예시 선반에는 배우가 없다. 작업실에서는 같은 ID를 다시 열어도 VRM 객체를 기준으로 사진을 구분한다. */
export interface CharacterExpressionActor {
  readonly vrm: object | null;
  readonly modelId: string | null;
  readonly original: boolean;
  readonly expressions: readonly string[];
}

export const ExpressionActor = createContext<CharacterExpressionActor | null>(null);

/** 포즈나 손을 조절할 때 표정 카드 전체를 다시 그리지 않도록 배우의 얼굴 정보만 구독한다. */
export function useExpressionActor({ vrm, modelId, original, expressions }: CharacterExpressionActor) {
  return useMemo(() => ({ vrm, modelId, original, expressions }), [vrm, modelId, original, expressions]);
}

/** 기본 예시에는 원본 헤어가 보인다. 얼굴이나 헤어를 바꾸면 눈과 입을 중심으로 새로 그린다. */
export function hasOriginalExpressionLook(snapshot: CharacterHostSnapshot): boolean {
  const face = snapshot.forgeFace;
  const base = CHARACTER_SHAPER_EMPTY_SNAPSHOT.forgeFace;
  return snapshot.hairStyle === "none" && !snapshot.hairReplaceOriginal
    && !snapshot.irisColor && !snapshot.customColors.body && !snapshot.customColors.hair
    && face.headWidth === base.headWidth && face.headHeight === base.headHeight && face.headDepth === base.headDepth
    && face.chinLength === base.chinLength && face.cheekVolume === base.cheekVolume
    && !Object.values(snapshot.semanticMorphs).some(weight => weight !== 0);
}

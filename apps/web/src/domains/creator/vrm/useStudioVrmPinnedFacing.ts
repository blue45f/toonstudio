import { useEffect, useRef } from "react";

import { turnStudioVrmIkConstraints } from "./studio-vrm-ik-constraints";

import type { StudioVrmPoserAfterIk } from "./StudioVrmPoserHost";

/**
 * 캐릭터를 돌리면 손 · 발 고정점도 함께 돌린다. 장면에 두고 몸만 돌리면 팔이 끌려가다 닿지 않게 되고, 그 뒤로 관절 편집이 모두 막힌다.
 * 실행 취소 · 불러오기처럼 고정점까지 바꾸는 변경은 저장된 고정점을 그대로 쓴다.
 */
export function useStudioVrmPinnedFacing({ ikConstraints, setIkConstraints, bodyRotation, poseTranslations }: Pick<
  StudioVrmPoserAfterIk, "ikConstraints" | "setIkConstraints" | "bodyRotation" | "poseTranslations"
>): void {
  const seen = useRef({ ikConstraints, bodyRotation });
  useEffect(() => {
    const before = seen.current;
    const turned = before.ikConstraints === ikConstraints && before.bodyRotation !== bodyRotation && ikConstraints.length > 0
      ? turnStudioVrmIkConstraints(ikConstraints, bodyRotation - before.bodyRotation, poseTranslations.root)
      : null;
    // 돌린 고정점이 화면에 오기 전에 몸이 또 돌아도 이어서 돌린다.
    seen.current = { ikConstraints: turned ?? ikConstraints, bodyRotation };
    if (turned) setIkConstraints(turned);
  }, [bodyRotation, ikConstraints, poseTranslations, setIkConstraints]);
}

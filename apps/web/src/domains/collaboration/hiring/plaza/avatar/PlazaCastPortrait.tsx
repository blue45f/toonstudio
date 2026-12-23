/**
 * 구인 광장 8종 직군 아키타입 ↔ 가상 스튜디오 Gemini/Flow 투명 캐스트 일러스트 매핑.
 * - 장식용 초상 메달리온(`alt=""`, `aria-hidden="true"`)으로만 사용해 스크린 리더 중복 낭독과 영어 모드 한글 누수를 막는다.
 * - `PlazaVirtualWorldLayer` 내부에서는 사용하지 않으며, 사람 카드·후보 펼침·내 상태 미리보기에서만 표시한다.
 */

import { memo, useState } from "react";

import type { PlazaAvatarArchetypeId } from "../plaza-types";

import { PLAZA_CAST_IDLE_URL } from "./plaza-cast-sprites";

export interface PlazaCastPortraitProps {
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly size?: number;
  readonly className?: string;
}

export const PlazaCastPortrait = memo(function PlazaCastPortrait({
  archetypeId,
  size = 44,
  className = "",
}: PlazaCastPortraitProps) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;

  return (
    <span
      aria-hidden="true"
      data-plaza-cast-portrait={archetypeId}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-panel ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={PLAZA_CAST_IDLE_URL[archetypeId]}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </span>
  );
});

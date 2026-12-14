import { Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  useAmbientAppearance,
  useAmbientPreferences,
  useReducedMotionPreference,
} from "./useAmbientEnvironment";

const AmbientBackdrop = lazyRetry(
  () => import("./AmbientBackdrop").then((module) => ({ default: module.AmbientBackdrop })),
  "AmbientBackdrop",
);

/**
 * 앱 셸에 마운트하는 날씨·계절 배경 호스트.
 *
 * - 화면 전체 색을 바꾸는 틴트 없이, 콘텐츠 뒤 캔버스 한 장에만 효과를 그린다.
 * - 강도 끔·움직임 줄이기·고대비에서는 엔진·렌더러·날씨를 불러오지 않는다.
 * - 경로별 끄기(작업 집중 화면)는 AppShell이 ambient-routes 규칙으로 판단해 마운트하지 않는다.
 *
 * AppShell에서 lazy + Suspense로 감싸 main의 형제로 마운트한다.
 */
export function AmbientExperienceHost() {
  const preferences = useAmbientPreferences();
  const reducedMotion = useReducedMotionPreference();
  const { tone, highContrast } = useAmbientAppearance();

  if (preferences.intensity === "off" || reducedMotion || highContrast) return null;
  return (
    <Suspense fallback={null}>
      <AmbientBackdrop preferences={preferences} tone={tone} />
    </Suspense>
  );
}

export default AmbientExperienceHost;

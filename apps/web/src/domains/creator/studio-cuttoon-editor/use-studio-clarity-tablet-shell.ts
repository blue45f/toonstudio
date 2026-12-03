import { useMediaQuery } from "@/shared/hooks/use-media-query";

/**
 * 그리기 편집기(clarity)의 태블릿 셸 판정.
 *
 * 공용 `useIsTablet`(768~1023)과 메뉴 막대 전환(1180)은 그대로 둔다. 이 판정은 편집기 루트의
 * `data-studio-drawing-clarity-tablet` 속성 하나에만 쓰인다.
 * - 폭 768~1023(높이 600 이상): 태블릿.
 * - 굵은 포인터(손가락·펜)이면서 폭 1366 이하·높이 600 이상: 아이패드 가로·아이패드 프로도 태블릿.
 * - 폭 767 이하(폰)와 높이 599 이하(가로 폰)는 언제나 아니다. 폰 셸은 따로 있다.
 * 터치 노트북처럼 잘못 잡히는 기기는 `override`로 덮어쓴다.
 */
export type StudioClarityTabletShellOverride = "auto" | "tablet" | "desktop";

export const STUDIO_CLARITY_TABLET_RANGE_QUERY = "(min-width: 768px) and (max-width: 1366px) and (min-height: 600px)";
export const STUDIO_CLARITY_TABLET_NARROW_QUERY = "(max-width: 1023px)";
export const STUDIO_CLARITY_TABLET_COARSE_QUERY = "(pointer: coarse)";

export interface StudioClarityTabletShellSignals {
  readonly inRange: boolean;
  readonly narrow: boolean;
  readonly coarse: boolean;
}

export function resolveStudioClarityTabletShell(
  signals: StudioClarityTabletShellSignals,
  override: StudioClarityTabletShellOverride = "auto",
): boolean {
  if (!signals.inRange) return false;
  if (override === "tablet") return true;
  if (override === "desktop") return false;
  return signals.narrow || signals.coarse;
}

export function useStudioClarityTabletShell(override: StudioClarityTabletShellOverride = "auto"): boolean {
  const inRange = useMediaQuery(STUDIO_CLARITY_TABLET_RANGE_QUERY);
  const narrow = useMediaQuery(STUDIO_CLARITY_TABLET_NARROW_QUERY);
  const coarse = useMediaQuery(STUDIO_CLARITY_TABLET_COARSE_QUERY);
  return resolveStudioClarityTabletShell({ inRange, narrow, coarse }, override);
}

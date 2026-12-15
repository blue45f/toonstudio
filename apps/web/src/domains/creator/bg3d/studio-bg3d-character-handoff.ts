import { CHARACTER_SHAPER_HANDOFF_SCHEMA } from "../character-platform/silhouette-audit/character-sculpt-unified-presets";

/**
 * 빠른 설정표에는 비율만 들어 있고 원고에 배치할 VRM 장면은 없다.
 * 실제 캐릭터는 현재 원고의 저장된 장면으로만 연결한다.
 */
export interface Bg3dCharacterHandoffSnapshot {
  readonly name: string;
  readonly metricHeightMeters: number;
  readonly headRatio: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 현재 라우트에서 명시적으로 받은 설정표만 표시한다. 탭 공용 저장소에는 작품 식별자가 없다. */
export function readPendingCharacterShaperHandoff(routeState: unknown): Bg3dCharacterHandoffSnapshot | null {
  if (!isRecord(routeState) || !isRecord(routeState.characterHandoff)) return null;
  const draft = routeState.characterHandoff;
  if (
    draft.schema !== CHARACTER_SHAPER_HANDOFF_SCHEMA
    || draft.source !== "toonstudio-internal-shaper"
    || draft.target !== "studio-bg3d-stage"
    || draft.targetRoute !== "/studio/bg3d"
    || typeof draft.characterName !== "string"
    || !isRecord(draft.proportions)
  ) return null;
  const name = draft.characterName.trim();
  const { headRatio } = draft.proportions;
  const { metricHeightMeters } = draft;
  if (
    !name || name.length > 120
    || typeof headRatio !== "number" || !Number.isFinite(headRatio) || headRatio < 5.5 || headRatio > 8.5
    || typeof metricHeightMeters !== "number" || !Number.isFinite(metricHeightMeters)
    || metricHeightMeters < 1.05 || metricHeightMeters > 2.05
  ) return null;
  return { name, metricHeightMeters, headRatio };
}

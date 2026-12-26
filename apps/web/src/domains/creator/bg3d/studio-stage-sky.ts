import type { StudioBg3dBackgroundSettings, StudioBg3dSkyPresetId } from "./studio-bg3d-scene-document";

type Color = readonly [number, number, number];
interface StageSky {
  readonly id: StudioBg3dSkyPresetId;
  readonly label: string;
  readonly description: string;
  readonly horizon: Color;
  readonly zenith: Color;
  readonly clearColor: string;
  readonly floor: string;
}

/** 외부 이미지 대신 원고에 저장하는 하늘 식별자로 지평선과 접지면을 함께 복원한다. */
export const STAGE_SKY_BY_ID = {
  apricot: { id: "apricot", label: "살구빛 저녁", description: "낮게 비치는 부드러운 석양과 살구빛 바닥이에요.",
    horizon: [249, 224, 197], zenith: [200, 213, 219], clearColor: "#f9e0c5", floor: "#e0bea9" },
  mist: { id: "mist", label: "아침 안개", description: "은은한 안개가 낀 연청색 하늘과 밝은 모래빛 바닥이에요.",
    horizon: [237, 239, 244], zenith: [192, 213, 231], clearColor: "#edeff4", floor: "#e1ccb7" },
  sage: { id: "sage", label: "정원의 오후", description: "연녹색 하늘에서 따뜻한 크림색 바닥으로 이어져요.",
    horizon: [255, 235, 217], zenith: [197, 219, 213], clearColor: "#ffebd9", floor: "#f3dfc5" },
  lilac: { id: "lilac", label: "보랏빛 여명", description: "차분한 보랏빛 하늘 아래 인물의 윤곽을 살려요.",
    horizon: [162, 147, 179], zenith: [54, 65, 112], clearColor: "#a293b3", floor: "#a395b7" },
  linen: { id: "linen", label: "햇살 든 실내", description: "부드러운 창가의 빛과 밝은 나무색 바닥이에요.",
    horizon: [255, 237, 218], zenith: [239, 209, 191], clearColor: "#ffedda", floor: "#e2c4a9" },
} as const satisfies Partial<Record<StudioBg3dSkyPresetId, StageSky>>;

export type StudioStageSkyId = keyof typeof STAGE_SKY_BY_ID;
export const STAGE_SKIES = Object.values(STAGE_SKY_BY_ID);

export function isStudioStageSky(id: StudioBg3dSkyPresetId): id is StudioStageSkyId {
  return Object.hasOwn(STAGE_SKY_BY_ID, id);
}

export function studioStageFog(scenery: StudioBg3dBackgroundSettings["stageScenery"]) {
  // 등대 자체 수면과 먼 섬 사이에서 안개가 먼저 흰색으로 닫히지 않도록 한다.
  return scenery === "coast" ? { fogNear: 14, fogFar: 55 } : { fogNear: 9.5, fogFar: 29 };
}

export function studioStageBackdrop(
  id: StudioStageSkyId,
  scenery?: StudioBg3dBackgroundSettings["stageScenery"],
  foregroundDepth = 0,
) {
  const color = STAGE_SKY_BY_ID[id].clearColor;
  const { fogNear, fogFar } = studioStageFog(scenery);
  // 원경의 안개 폭은 그대로 두고 장소의 가장 먼 면까지는 또렷하게 그린다.
  const offset = Number.isFinite(foregroundDepth) ? Math.max(0, foregroundDepth - fogNear) : 0;
  return {
    mode: "sky-preset" as const, skyPresetId: id, color,
    fogEnabled: true, fogColor: color, fogNear: fogNear + offset, fogFar: fogFar + offset,
  };
}

/** 바닥도 하늘과 같은 배경 레이어로 취급한다. 투명 출력이나 다른 배경 위에 덧그리지 않는다. */
export function studioStageFloor(
  background: StudioBg3dBackgroundSettings,
  id: StudioBg3dSkyPresetId,
  obscured: boolean,
): string | null {
  if (obscured || background.mode !== "sky-preset" || background.backplate?.enabled || !isStudioStageSky(id)) return null;
  return STAGE_SKY_BY_ID[id].floor;
}

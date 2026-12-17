import type { StudioCharacterAtlasClip, StudioCharacterFramePresentation, StudioCharacterSkin } from "./studio-virtual-space-character-skins";
import type { StudioVirtualSpaceFacing } from "./studio-virtual-space-model";

/**
 * 직접 고르는 항구 출연진 17명. 사무실 2D에서 같은 발 기준점·걷기 원화를 쓴다.
 * 순서는 저장된 아바타 번호와 묶여 있으니 새 사람은 끝에만 붙인다(앞 두 명 nia·junseo는 예전 키 그대로, 그림만 새것).
 */
export const STUDIO_CREW_KEYS = [
  "nia", "junseo", "pado", "meok", "byeot", "teo", "gak", "hoek", "dan", "pan", "gyeol", "mal", "ul", "bit", "kong", "chaek", "hang",
] as const;
export type StudioCrewKey = typeof STUDIO_CREW_KEYS[number];

export function isStudioCrewKey(key: string): key is StudioCrewKey {
  return STUDIO_CREW_KEYS.some((candidate) => candidate === key);
}

/** 버전 없는 새 폴더(scripts/build-virtual-studio-office-cast-harbor.py가 만든다). */
export const STUDIO_CREW_ASSET_ROOT = "/assets/virtual-studio/office-cast-harbor";

/**
 * 걷기 1152×768(128×192 칸 9열×4행) · 미리보기 384×144 · 작업 자세 512×576(4열×3행).
 * 작업 자세는 아직 없다. `<키>/work.webp`를 넣으면 렌더러가 그 시트로 앉히고, 없으면 의자 곁에 세운다.
 */
export function studioCrewSheetUrl(key: StudioCrewKey, sheet: "walk" | "work" | "preview"): string {
  return `${STUDIO_CREW_ASSET_ROOT}/${key}/${sheet}.webp`;
}

const CELL = { frameWidth: 128, frameHeight: 192 } as const;
const WALK_ATLAS = { width: 1152, height: 768, slicing: "rounded-grid", columns: 9, rows: 4 } as const;
const PRESENTATION: StudioCharacterFramePresentation = { originX: .5, originY: 188 / 192, displayHeightRatio: 1.04 };
const ROW = { down: 0, left: 1, right: 2, up: 3 } as const;

function crewSkin(key: StudioCrewKey, labelKo: string, labelEn: string): StudioCharacterSkin {
  const walk = studioCrewSheetUrl(key, "walk");
  const clip = (facing: StudioVirtualSpaceFacing): StudioCharacterAtlasClip => {
    const start = ROW[facing] * WALK_ATLAS.columns + 1;
    return { textureUrl: walk, ...CELL, atlas: WALK_ATLAS, start, end: start + 7,
      frameRate: 12, repeat: -1, distancePerCycle: 78, technique: "drawn", frames: Array(8).fill(PRESENTATION) };
  };
  return {
    key, labelKo, labelEn, selectionOnly: true, sharedMotionSheets: true,
    directional: { down: walk, left: walk, right: walk, up: walk },
    clips: { "walk-down": clip("down"), "walk-left": clip("left"), "walk-right": clip("right"), "walk-up": clip("up") },
    idleFrames: { down: 0, left: 9, right: 18, up: 27 }, idlePresentation: PRESENTATION,
  };
}

export const STUDIO_CREW_SKINS = [
  crewSkin("nia", "니아 · 사운드 디자이너", "Nia · Sound designer"),
  crewSkin("junseo", "준서 · 프로덕션 디자이너", "Junseo · Production designer"),
  crewSkin("pado", "파도 · 메인 작가", "Pado · Lead artist"),
  crewSkin("meok", "먹 · 스토리 작가", "Meok · Story writer"),
  crewSkin("byeot", "볕 · 채색", "Byeot · Colorist"),
  crewSkin("teo", "터 · 배경 작가", "Teo · Background artist"),
  crewSkin("gak", "각 · 3D 아티스트", "Gak · 3D artist"),
  crewSkin("hoek", "획 · 식자", "Hoek · Letterer"),
  crewSkin("dan", "단 · 편집자", "Dan · Editor"),
  crewSkin("pan", "판 · 프로듀서", "Pan · Producer"),
  crewSkin("gyeol", "결 · 선화", "Gyeol · Line artist"),
  crewSkin("mal", "말 · 번역", "Mal · Translator"),
  crewSkin("ul", "울 · 음향", "Ul · Sound recordist"),
  crewSkin("bit", "빛 · 홍보", "Bit · Promotion"),
  crewSkin("kong", "콩 · 막내 조수", "Kong · Studio assistant"),
  crewSkin("chaek", "책 · 자료 조사", "Chaek · Researcher"),
  crewSkin("hang", "항 · 항구 카페", "Hang · Harbor café"),
];

/** 홈 첫 화면 장면 릴의 장면 목록. 순서는 화면의 진행 막대 순서와 같다. */
export interface HomeSceneReelScene {
  readonly id: "draw" | "panel" | "story" | "finish";
  readonly label: { readonly ko: string; readonly en: string };
  /** 장면이 보이는 동안 헤드라인 아래에 놓이는 한 줄 약속. */
  readonly promise: { readonly ko: string; readonly en: string };
}

export const HOME_SCENE_REEL_SCENES: readonly HomeSceneReelScene[] = [
  {
    id: "draw",
    label: { ko: "그리기", en: "Draw" },
    promise: { ko: "새 원고에서 펜과 레이어로 첫 컷을 그려요.", en: "Start a new canvas and sketch your first panel with pens and layers." },
  },
  {
    id: "panel",
    label: { ko: "컷·말풍선", en: "Panels" },
    promise: { ko: "컷을 나누고 말풍선을 배치해요.", en: "Lay out panels and balloons on one canvas." },
  },
  {
    id: "story",
    label: { ko: "이야기", en: "Story" },
    promise: { ko: "글 한 줄로 콘티 초안을 잡아요.", en: "Turn one line into a storyboard draft." },
  },
  {
    id: "finish",
    label: { ko: "완성", en: "Finish" },
    promise: { ko: "연재 규격에 맞춰 내보내요.", en: "Export to the size your platform asks for." },
  },
];

/** 한 장면이 머무는 시간. 무대 장면마다 그리기가 3.6~4.5초에 끝나고 끝 그림을 잠깐 보여 준 뒤 넘어간다. */
export const HOME_SCENE_REEL_SCENE_MS = 5600;

/**
 * 첫 방문의 "첫 획" 한 번 길이. 1장면 그리기는 약 3.8초에 끝나고, 그 뒤 끝 그림에서 멈춘다(반복 없음, 5초 안).
 * 진행선도 이 길이로 한 번 차오른다.
 */
export const HOME_SCENE_REEL_ONCE_MS = 4200;

/** 첫 획을 이 세션에서 이미 보여 줬는지 적어 두는 sessionStorage 키. */
export const HOME_SCENE_REEL_FIRST_STROKE_KEY = "toonstudio-home-first-stroke";

/**
 * 메인 메뉴 그룹 제목 표 — 조립기가 메뉴바에 그룹을 놓는 순서와 그룹 라벨.
 *
 * 조립기(`studio-main-menu-groups.ts`)는 첫 화면부터 그려지는 메뉴바를 만들어 Studio 진입 그래프에 있다.
 * §15.3 적용 범위 표(`studio-main-menu-group-spec.ts`)는 그룹마다 행·메모·확장 항목까지 담은 큰 표라서,
 * 조립기가 실제로 읽는 id·라벨만 이 표로 따로 둔다. 적용 범위 표는 시험·빈틈 추적·메뉴바 안내 같은
 * 지연 표면이 계속 쓴다. 두 표의 순서와 라벨이 같다는 것은 `studio-main-menu-group-spec.test.ts`가 고정한다.
 */

export interface StudioMainMenuGroupTitle {
  readonly id: string;
  /** 메뉴바 한국어 라벨. */
  readonly labelKo: string;
  /** 로케일 키가 아직 없는 그룹의 영어권 라벨. */
  readonly labelEn?: string;
  /** 이름이 바뀐 그룹(draw → brush)이 기존 번역을 다시 쓰는 로케일 키. */
  readonly labelKey?: string;
}

export const STUDIO_MAIN_MENU_GROUP_TITLES: readonly StudioMainMenuGroupTitle[] = Object.freeze([
  { id: "file", labelKo: "파일" },
  { id: "edit", labelKo: "편집" },
  { id: "view", labelKo: "보기" },
  { id: "canvas", labelKo: "캔버스", labelEn: "Canvas" },
  { id: "layer", labelKo: "레이어", labelEn: "Layer" },
  { id: "select", labelKo: "선택", labelEn: "Select" },
  { id: "transform", labelKo: "변형", labelEn: "Transform" },
  { id: "brush", labelKo: "그리기", labelKey: "studio.mainMenu.group.draw.label" },
  { id: "filter", labelKo: "필터" },
  { id: "vector", labelKo: "벡터", labelEn: "Vector" },
  { id: "text", labelKo: "텍스트", labelEn: "Text" },
  { id: "comic", labelKo: "만화", labelEn: "Comic" },
  { id: "animation", labelKo: "애니메이션", labelEn: "Animation" },
  { id: "3d", labelKo: "3D", labelEn: "3D" },
  { id: "collaboration", labelKo: "협업", labelEn: "Collaboration" },
  { id: "window", labelKo: "창", labelEn: "Window" },
  { id: "ai", labelKo: "AI" },
  { id: "help", labelKo: "도움말" },
]);

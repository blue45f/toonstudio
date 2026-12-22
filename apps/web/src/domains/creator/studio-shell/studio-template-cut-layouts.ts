import type { SceneId } from "@/shared/components/scene/scene-media";

/** 원고 한 쪽을 100×100으로 본 칸 하나. clip은 칸 안쪽 좌표(%)로 자른 사선이다. */
export interface TemplateCut {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly clip?: string;
}

/** 원고 좌표로 둔 말풍선. */
export interface TemplateBalloon {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tail?: "left" | "right";
}

export interface TemplateCutLayout {
  readonly cuts: readonly TemplateCut[];
  readonly balloons?: readonly TemplateBalloon[];
  /** 위쪽 제목 줄이 있는 원고. */
  readonly titled?: boolean;
  readonly speedLines?: boolean;
  readonly scenes: readonly SceneId[];
}

const cut = (x: number, y: number, w: number, h: number, clip?: string): TemplateCut => (clip ? { x, y, w, h, clip } : { x, y, w, h });
const balloon = (x: number, y: number, w: number, h: number, tail?: "left" | "right"): TemplateBalloon => (tail ? { x, y, w, h, tail } : { x, y, w, h });

/**
 * 템플릿·쪽마다 다른 칸 배치. 칸 수는 카탈로그의 panelCount와 같아야 한다(시험이 지킨다).
 * 카탈로그는 칸 수와 원고 비율만 갖고 있어, 설명에 적힌 구성(와이드 도입·리액션·여백 등)에 맞춰 손으로 놓았다.
 */
const CUT_LAYOUTS: Readonly<Record<string, TemplateCutLayout>> = {
  "webtoon-vertical-episode/episode": {
    cuts: [cut(0, 0, 100, 18), cut(8, 21, 84, 11), cut(8, 34, 58, 9), cut(34, 45, 58, 9), cut(0, 57, 100, 13), cut(8, 73, 40, 9), cut(52, 73, 40, 9), cut(8, 85, 84, 13)],
    balloons: [balloon(56, 19, 34, 5, "left"), balloon(10, 82.5, 36, 5, "right")],
    scenes: ["courier", "desk", "harbor", "dusk"],
  },
  "webtoon-four-panel/comic": {
    cuts: [cut(6, 15, 42.5, 38.5), cut(51.5, 15, 42.5, 38.5), cut(6, 57, 42.5, 38.5), cut(51.5, 57, 42.5, 38.5)],
    balloons: [balloon(9, 17.5, 22, 9, "left"), balloon(69, 17.5, 22, 9, "right"), balloon(9, 59.5, 22, 9, "left")],
    titled: true,
    scenes: ["desk", "courier", "chase", "sunset"],
  },
  "webtoon-dialogue-scene/dialogue": {
    cuts: [cut(0, 0, 100, 17), cut(6, 22, 54, 13), cut(40, 38, 54, 13), cut(6, 54, 54, 13), cut(40, 70, 54, 11), cut(0, 85, 100, 15)],
    balloons: [balloon(50, 19, 46, 9, "left"), balloon(4, 35, 46, 9, "right"), balloon(50, 51, 46, 9, "left"), balloon(4, 67, 46, 9, "right"), balloon(28, 81, 44, 7)],
    scenes: ["sunset", "desk", "harbor", "dusk"],
  },
  "webtoon-action-sequence/action": {
    cuts: [
      cut(0, 0, 100, 17, "polygon(0 0, 100% 0, 100% 72%, 0 100%)"),
      cut(0, 14, 56, 17, "polygon(0 24%, 100% 6%, 74% 84%, 0 100%)"),
      cut(45, 13, 55, 17, "polygon(26% 10%, 100% 0, 100% 76%, 0 94%)"),
      cut(0, 28, 100, 32, "polygon(0 14%, 100% 0, 100% 86%, 0 100%)"),
      cut(0, 57, 100, 10, "polygon(0 48%, 100% 0, 100% 52%, 0 100%)"),
      cut(0, 64, 100, 10, "polygon(0 48%, 100% 0, 100% 52%, 0 100%)"),
      cut(0, 71, 100, 29, "polygon(0 18%, 100% 0, 100% 100%, 0 100%)"),
    ],
    speedLines: true,
    scenes: ["chase", "courier"],
  },
  "webtoon-romance-episode/romance": {
    cuts: [cut(22, 3, 56, 9), cut(0, 17, 100, 22), cut(56, 43, 36, 7), cut(8, 51, 36, 7), cut(0, 62, 100, 5), cut(30, 71, 40, 6), cut(58, 79, 32, 5), cut(0, 87, 100, 13)],
    balloons: [balloon(8, 43.5, 34, 4.5, "right")],
    scenes: ["sunset", "dusk", "harbor"],
  },
  "webtoon-page-comic/page-1": {
    cuts: [cut(6, 5, 88, 29), cut(6, 36, 52, 28), cut(60, 36, 34, 28), cut(6, 66, 34, 29), cut(42, 66, 52, 29)],
    balloons: [balloon(62, 8, 28, 8, "left"), balloon(9, 39, 22, 7, "right"), balloon(68, 69, 22, 7, "left")],
    scenes: ["harbor", "courier", "desk", "chase"],
  },
  "webtoon-page-comic/page-2": {
    cuts: [cut(6, 5, 36, 58), cut(44, 5, 50, 28), cut(44, 35, 50, 28), cut(6, 65, 58, 30), cut(66, 65, 28, 30)],
    balloons: [balloon(66, 8, 24, 7, "left")],
    scenes: ["courier", "desk", "dusk", "harbor"],
  },
  "webtoon-page-comic/page-3": {
    cuts: [cut(6, 5, 42, 24), cut(50, 5, 44, 24), cut(6, 31, 88, 18), cut(0, 51, 100, 49)],
    balloons: [balloon(64, 55, 28, 8, "left")],
    scenes: ["chase", "sunset", "desk", "harbor"],
  },
};

export function templateCutLayout(templateId: string, pageId: string): TemplateCutLayout | null {
  return CUT_LAYOUTS[`${templateId}/${pageId}`] ?? null;
}

/** 콘티 세 가지의 틀: 시간 축이 있는 장면 판, 그림 옆에 메모가 붙는 세로 콘티, 한 줄이 한 샷인 표. */
export type StoryboardForm = "timeline" | "notes" | "table";

const STORYBOARD_FORMS: Readonly<Record<string, StoryboardForm>> = {
  "storyboard-animatic": "timeline",
  "storyboard-webtoon-vertical": "notes",
  "storyboard-shot-list": "table",
};

export function templateStoryboardForm(templateId: string): StoryboardForm {
  return STORYBOARD_FORMS[templateId] ?? "timeline";
}

/** 목록 카드에 세울 쪽. 표지만으로는 구별되지 않는 발표 자료는 그 자료다운 쪽을 보여 준다. */
const FACE_PAGES: Readonly<Record<string, string>> = {
  "presentation-production-plan": "schedule",
  "presentation-world-bible": "map",
};

export function templateFacePageId(templateId: string): string | null {
  return FACE_PAGES[templateId] ?? null;
}

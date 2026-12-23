import { STUDIO_CANVAS_WIDTH } from "../canvas/studio-canvas-constants";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/**
 * 예제 프로젝트의 내용물(페이지 요소·완주 여정)의 단일 정본.
 *
 * 저장·시딩 오케스트레이션은 `studio-example-project-seed.ts`가 맡고, 이 모듈은
 * 순수 데이터와 여정 진행 상태(별도 스토리지 키)만 다룬다. 그래서 내용 변경은
 * 여기만 고치면 되고, 시딩된 뒤 사용자가 고친 원고는 다시 덮지 않는다.
 */

export const EXAMPLE_PROJECT_ID = "example-first-webtoon";
export const EXAMPLE_DOCUMENT_ID = "example-ep01";
export const EXAMPLE_PAGE_ID = "example-page-1";

export const EXAMPLE_PROJECT_TITLE = "예제 · 첫 웹툰 한 컷";
export const EXAMPLE_PROJECT_DESCRIPTION =
  "선화, 채색, 말풍선이 이미 들어 있는 연습용 예제예요. 마음껏 지우고 다시 그려 보세요. 원본이 망가질 걱정은 없어요.";
export const EXAMPLE_DOCUMENT_TITLE = "EP01 원고";

/** 예제 문서 규격. `readStudioLocalCanvasSeed`가 720×1200 → canvasH 1200으로 환산한다. */
export const EXAMPLE_DOCUMENT_WIDTH = STUDIO_CANVAS_WIDTH;
export const EXAMPLE_DOCUMENT_HEIGHT = 1200;
export const EXAMPLE_PAGE_CANVAS_H = 1200;

/** 에디터로 바로 들어가는 주소. 문서 기본 작업공간은 webtoon 종류의 첫 값(comic)이다. */
export const EXAMPLE_EDITOR_HREF =
  `/studio/p/${EXAMPLE_PROJECT_ID}/d/${EXAMPLE_DOCUMENT_ID}?workspace=comic`;

const INK = "#22252d";

/**
 * 예제 컷 그림. 다른 컷으로 바꿀 때는 여기만 고친다(위쪽 1/4이 빈 하늘인 그림이어야 한다).
 * `sky`는 구름 자리의 하늘색이다. 지우개는 색판까지 지우므로, 컷 바탕이 같은 색이어야
 * 구름을 지운 자리가 하늘로 이어지고 그림이 늦게 와도 빈 종이로 보이지 않는다.
 */
const EXAMPLE_CUT = { file: "first-panel", sky: "#f1d4a8" } as const;
const EXAMPLE_FRAME_BORDER = 4;
const EXAMPLE_ART_BASE = "/assets/studio/samples";

function artLayer(id: string, name: string, layer: "colour" | "ink"): El {
  return {
    id,
    type: "image",
    name,
    src: `${EXAMPLE_ART_BASE}/${EXAMPLE_CUT.file}-${layer}.webp`,
    x: 40,
    y: 40,
    width: STUDIO_CANVAS_WIDTH - 80,
    height: EXAMPLE_PAGE_CANVAS_H - 80,
    rotation: 0,
  };
}

function inkStroke(
  id: string,
  name: string,
  points: readonly number[],
  strokeWidth: number,
): El {
  return {
    id,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    name,
    points: [...points],
    stroke: INK,
    strokeWidth,
  };
}

function colourShape(
  id: string,
  name: string,
  kind: "rect" | "ellipse",
  points: readonly [number, number, number, number],
  fill: string,
): El {
  return {
    id,
    type: "draw",
    kind,
    mode: "pen",
    name,
    points: [...points],
    stroke: fill,
    strokeWidth: 2,
    fill,
  };
}

/**
 * 선화·채색·말풍선(대사)이 한 페이지에 함께 든 예제 페이지.
 * 인물과 배경은 색판·먹선 그림 두 장이고, 하늘의 해·구름·새는 바로 지우고 색을 바꿀 수
 * 있는 진짜 도형과 펜 획이다(여정의 "선화 한 획"·"채색 한 곳" 단계가 이것을 쓴다).
 * 요소 순서는 곧 z 순서다: 컷 틀 → 채색·선화 그림 → 해·구름·새 → 말풍선 → 안내 문구.
 * 고칠 도형이 먹선 그림보다 앞에 있어야 눌렀을 때 그림 대신 도형이 잡힌다.
 * 모든 좌표는 캔버스(720×1200) 안에 들어간다.
 */
export function buildExampleProjectPage(): PageState {
  const elements: El[] = [
    {
      id: "example-panel-1",
      type: "frame",
      name: "컷 틀",
      x: 40 - EXAMPLE_FRAME_BORDER,
      y: 40 - EXAMPLE_FRAME_BORDER,
      width: STUDIO_CANVAS_WIDTH - 80 + EXAMPLE_FRAME_BORDER * 2,
      height: EXAMPLE_PAGE_CANVAS_H - 80 + EXAMPLE_FRAME_BORDER * 2,
      bgColor: EXAMPLE_CUT.sky,
      stroke: INK,
      strokeWidth: EXAMPLE_FRAME_BORDER * 2,
    },
    artLayer("example-colour-art", "채색 · 인물과 배경", "colour"),
    artLayer("example-ink-art", "선화 · 인물과 배경", "ink"),
    colourShape("example-colour-sun", "채색 · 해", "ellipse", [556, 204, 648, 296], "#f2793d"),
    inkStroke("example-ink-cloud-1", "선화 · 구름", [
      432, 172, 420, 160, 424, 144, 442, 138, 458, 144, 462, 122, 484, 106, 510, 108,
      526, 126, 526, 138, 540, 122, 564, 124, 576, 140, 572, 154, 592, 152, 602, 164, 592, 174,
    ], 5),
    inkStroke("example-ink-cloud-2", "선화 · 구름 밑줄", [454, 186, 510, 190, 570, 186], 4),
    inkStroke("example-ink-bird-1", "선화 · 새 1", [440, 254, 452, 242, 462, 252, 474, 242, 486, 254], 4),
    inkStroke("example-ink-bird-2", "선화 · 새 2", [474, 294, 483, 285, 491, 293, 500, 285, 509, 294], 4),
    {
      id: "example-bubble-1",
      type: "bubble",
      variant: "speech",
      name: "말풍선 · 첫 대사",
      text: "안녕! 여기가 내 첫 컷이야.",
      x: 72,
      y: 92,
      width: 316,
      height: 118,
      fill: "#ffffff",
      textFill: INK,
      rotation: 0,
      tailDirection: "bottom",
      tailXRatio: 0.72,
      fontSize: 24,
      align: "center",
      stroke: INK,
      strokeWidth: 2,
    },
    {
      id: "example-caption-1",
      type: "text",
      name: "안내 문구",
      text: "예제예요. 지우고, 칠하고, 대사를 바꿔 보세요.",
      x: 70,
      y: 1168,
      width: 580,
      fontSize: 20,
      fill: "#3f5540",
      rotation: 0,
      align: "center",
    },
  ];
  return {
    id: EXAMPLE_PAGE_ID,
    canvasH: EXAMPLE_PAGE_CANVAS_H,
    bg: "#ffffff",
    bgGrad: null,
    name: EXAMPLE_DOCUMENT_TITLE,
    elements,
  };
}

/* ------------------------------------------------------------------ */
/* 완주 여정 체크리스트                                                  */
/* ------------------------------------------------------------------ */

export const EXAMPLE_JOURNEY_STORAGE_KEY = "toonspectrum:studio-example-journey:v1";

export interface ExampleJourneyStep {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly hintKo: string;
  readonly hintEn: string;
  readonly href: string;
}

export type ExampleJourneyStepId =
  | "open-example"
  | "touch-lineart"
  | "change-colour"
  | "edit-bubble"
  | "start-own-work"
  | "save-and-publish";

/** 여정 단계는 고정 순서다. 앞 단계 링크가 전부 실제 라우트/에디터 주소인지 테스트가 고정한다. */
export function exampleJourneySteps(editorHref: string = EXAMPLE_EDITOR_HREF): readonly ExampleJourneyStep[] {
  return Object.freeze([
    {
      id: "open-example",
      titleKo: "예제 프로젝트 열기",
      titleEn: "Open the example project",
      hintKo: "선화, 채색, 말풍선이 든 한 컷이 바로 열려요.",
      hintEn: "A finished panel with line art, colour and a speech balloon opens right away.",
      href: editorHref,
    },
    {
      id: "touch-lineart",
      titleKo: "선화 한 획 지우고 다시 긋기",
      titleEn: "Erase one line and redraw it",
      hintKo: "하늘의 구름 획 하나를 지우고 펜으로 다시 그어 보세요.",
      hintEn: "Erase one cloud line in the sky and draw it again with the pen.",
      href: editorHref,
    },
    {
      id: "change-colour",
      titleKo: "채색 한 곳 색 바꾸기",
      titleEn: "Change one colour",
      hintKo: "하늘의 해를 골라 다른 색으로 바꿔 보세요.",
      hintEn: "Pick the sun in the sky and change it to another colour.",
      href: editorHref,
    },
    {
      id: "edit-bubble",
      titleKo: "말풍선 대사 바꿔 보기",
      titleEn: "Rewrite the speech balloon",
      hintKo: "말풍선을 눌러 내 캐릭터의 첫 대사로 바꿔 보세요.",
      hintEn: "Tap the balloon and replace it with your character's first line.",
      href: editorHref,
    },
    {
      id: "start-own-work",
      titleKo: "내 작품 시작하기",
      titleEn: "Start your own work",
      hintKo: "익숙해졌으면 이야기부터·콘티부터·빈 캔버스 중 하나로 시작하세요.",
      hintEn: "When it feels familiar, start from a story, a storyboard, or a blank canvas.",
      href: "/create",
    },
    {
      id: "save-and-publish",
      titleKo: "저장하고 게시 준비하기",
      titleEn: "Save it and get ready to publish",
      hintKo: "라이브러리의 게시 준비 화면에서 저장·내보내기·게시를 확인하세요.",
      hintEn: "Check saving, export and publishing on the library's publish-ready screen.",
      href: "/studio?view=publications",
    },
  ]);
}

export const EXAMPLE_JOURNEY_STEP_IDS: readonly ExampleJourneyStepId[] = Object.freeze(
  exampleJourneySteps().map((step) => step.id as ExampleJourneyStepId),
);

export interface ExampleJourneyState {
  readonly doneIds: readonly ExampleJourneyStepId[];
  readonly dismissed: boolean;
  readonly updatedAt: string;
}

export interface ExampleJourneyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const EMPTY_JOURNEY: ExampleJourneyState = Object.freeze({
  doneIds: Object.freeze([]),
  dismissed: false,
  updatedAt: new Date(0).toISOString(),
});

function isStepId(value: unknown): value is ExampleJourneyStepId {
  return typeof value === "string"
    && (EXAMPLE_JOURNEY_STEP_IDS as readonly string[]).includes(value);
}

/** 깨진 저장값은 여정을 막지 않는다 — 빈 여정으로 읽고 다음 기록 때 정본으로 덮는다. */
export function readExampleJourney(storage: ExampleJourneyStorage): ExampleJourneyState {
  try {
    const raw = storage.getItem(EXAMPLE_JOURNEY_STORAGE_KEY);
    if (!raw) return EMPTY_JOURNEY;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return EMPTY_JOURNEY;
    const record = parsed as Record<string, unknown>;
    const doneIds = Array.isArray(record.doneIds)
      ? record.doneIds.filter(isStepId)
      : [];
    return Object.freeze({
      doneIds: Object.freeze([...new Set(doneIds)]),
      dismissed: record.dismissed === true,
      updatedAt: typeof record.updatedAt === "string" && Number.isFinite(Date.parse(record.updatedAt))
        ? record.updatedAt
        : EMPTY_JOURNEY.updatedAt,
    });
  } catch {
    return EMPTY_JOURNEY;
  }
}

function writeExampleJourney(
  storage: ExampleJourneyStorage,
  state: ExampleJourneyState,
): ExampleJourneyState {
  storage.setItem(EXAMPLE_JOURNEY_STORAGE_KEY, JSON.stringify({
    version: 1,
    doneIds: state.doneIds,
    dismissed: state.dismissed,
    updatedAt: state.updatedAt,
  }));
  return state;
}

export function toggleExampleJourneyStep(
  storage: ExampleJourneyStorage,
  stepId: ExampleJourneyStepId,
  options: { readonly at?: string } = {},
): ExampleJourneyState {
  const current = readExampleJourney(storage);
  const done = current.doneIds.includes(stepId);
  const doneIds = done
    ? current.doneIds.filter((id) => id !== stepId)
    : [...current.doneIds, stepId];
  // 단계 순서를 저장 순서가 아니라 정본 순서로 유지한다.
  const ordered = EXAMPLE_JOURNEY_STEP_IDS.filter((id) => doneIds.includes(id));
  return writeExampleJourney(storage, Object.freeze({
    doneIds: Object.freeze(ordered),
    dismissed: false,
    updatedAt: options.at ?? new Date().toISOString(),
  }));
}

export function setExampleJourneyDismissed(
  storage: ExampleJourneyStorage,
  dismissed: boolean,
  options: { readonly at?: string } = {},
): ExampleJourneyState {
  const current = readExampleJourney(storage);
  return writeExampleJourney(storage, Object.freeze({
    ...current,
    dismissed,
    updatedAt: options.at ?? new Date().toISOString(),
  }));
}

export function exampleJourneyProgress(state: ExampleJourneyState): {
  readonly done: number;
  readonly total: number;
  readonly ratio: number;
} {
  const total = EXAMPLE_JOURNEY_STEP_IDS.length;
  const done = state.doneIds.length;
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

import { STUDIO_CANVAS_WIDTH } from "../canvas/studio-canvas-constants";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";

/**
 * 연습용 샘플 원고(완성작)의 내용물 단일 정본.
 *
 * 빈 템플릿이 아니라 "완성된 원고의 구조를 뜯어보며 따라 그리는" 연습 재료다.
 * 한 회차 2페이지가 컷 틀 → 밑그림 → 채색 → 톤 → 선화 → 말풍선·대사 여섯 개
 * 레이어 그룹으로 분리돼 있어, 에디터 레이어 패널에서 그룹 단위로 켜고 끄며
 * 각 층이 완성 그림에 무엇을 더하는지 눈으로 확인할 수 있다.
 *
 * 컷 그림은 `public/assets/studio/samples/`의 색판·먹선·밑그림 세 장이고, 같은 자리에
 * 겹치면 완성 그림이 된다. 톤·효과선·말풍선은 편집기에서 바로 고칠 수 있는 도형이다.
 *
 * 라이선스: 외부 작품을 가져온 것이 아니라 ToonStudio 연습용으로 따로 만든
 * 원고다(SAMPLE_MANUSCRIPT_LICENSE_NOTICE).
 * 저장·시딩·연습 사본 생성은 `studio-sample-manuscript-seed.ts`가 맡는다.
 */

export const SAMPLE_PROJECT_ID = "sample-manuscript-trace";
export const SAMPLE_DOCUMENT_ID = "sample-manuscript-ep01";
export const SAMPLE_PAGE_IDS = Object.freeze(["sample-page-1", "sample-page-2"] as const);

export const SAMPLE_PROJECT_TITLE = "샘플 원고 · 비 오는 날의 우체통";
export const SAMPLE_PROJECT_DESCRIPTION =
  "완성된 원고 2페이지를 레이어, 톤, 말풍선 구조 그대로 열어 보는 연습용 샘플이에요. 원본은 구조를 확인하는 데 쓰고, 연습 사본을 만들어 그 위에 따라 그려 보세요.";
export const SAMPLE_DOCUMENT_TITLE = "EP01 비 오는 날의 우체통";

/** 연습 사본 프로젝트가 라이브러리에서 쓰는 templateId. 모드별로 분리해 기존 사본을 다시 찾을 수 있다. */
export const SAMPLE_PRACTICE_TEMPLATE_IDS = Object.freeze({
  trace: "sample-manuscript-practice-trace",
  study: "sample-manuscript-practice-study",
} as const);
export const SAMPLE_PRACTICE_PROJECT_ID_PREFIX = "sample-practice-";
export const SAMPLE_PRACTICE_TITLE = "연습 사본 · 샘플 원고 따라 그리기";
export const SAMPLE_PRACTICE_STUDY_TITLE = "복습 사본 · 샘플 원고 구조 뜯어보기";

export const SAMPLE_MANUSCRIPT_LICENSE_NOTICE =
  "ToonStudio가 연습용으로 만든 원고예요. 그림은 이미지 생성 도구로 그려 다듬었어요. 자유롭게 따라 그리세요.";

export const SAMPLE_DOCUMENT_WIDTH = STUDIO_CANVAS_WIDTH;
export const SAMPLE_DOCUMENT_HEIGHT = 1200;
export const SAMPLE_PAGE_CANVAS_H = 1200;

export const SAMPLE_EDITOR_HREF =
  `/studio/p/${SAMPLE_PROJECT_ID}/d/${SAMPLE_DOCUMENT_ID}?workspace=comic`;

export function samplePracticeEditorHref(projectId: string, documentId: string): string {
  return `/studio/p/${projectId}/d/${documentId}?workspace=comic`;
}

/* ------------------------------------------------------------------ */
/* 레이어 구조 가이드                                                     */
/* ------------------------------------------------------------------ */

export type SampleManuscriptLayerId = "frame" | "sketch" | "color" | "tone" | "ink" | "letter";

export interface SampleManuscriptLayerGuide {
  readonly id: SampleManuscriptLayerId;
  /** 페이지 안 레이어 그룹 id. 두 페이지가 같은 id를 쓴다(그룹은 페이지 소유). */
  readonly groupId: string;
  readonly groupName: string;
  readonly titleKo: string;
  readonly titleEn: string;
  /** 이 층이 완성 그림에서 하는 일. */
  readonly summaryKo: string;
  readonly summaryEn: string;
  /** 원본을 열었을 때 이 층에서 눈여겨볼 지점. */
  readonly lookKo: string;
  readonly lookEn: string;
  /** 연습 사본에서 직접 해 볼 따라 그리기 과제. */
  readonly missionKo: string;
  readonly missionEn: string;
}

/** 뒤(바닥) → 앞 순서. 페이지의 groups 배열과 요소 z 순서가 이 순서를 그대로 따른다. */
export const SAMPLE_MANUSCRIPT_LAYERS: readonly SampleManuscriptLayerGuide[] = Object.freeze([
  {
    id: "frame",
    groupId: "sample-g-frame",
    groupName: "컷 틀",
    titleKo: "컷 틀",
    titleEn: "Panel frames",
    summaryKo: "읽는 순서를 정하는 컷의 경계예요. 1페이지는 와이드 컷과 클로즈업 컷 두 개로, 2페이지는 한 컷으로 몰아줬어요.",
    summaryEn: "The panel borders that set the reading order. Page 1 pairs a wide shot with a close-up; page 2 commits to a single panel.",
    lookKo: "도입 컷(넓음)과 클로즈업 컷(얼굴 중심)의 크기 차이를 재 보세요. 중요한 장면일수록 컷이 커져요.",
    lookEn: "Measure the size gap between the wide establishing panel and the face close-up. Bigger moments get bigger panels.",
    missionKo: "연습 사본 빈 곳에 같은 비율로 컷 틀 두 개를 다시 배치해 보세요.",
    missionEn: "In your practice copy, lay out two frames at the same ratio in an empty spot.",
  },
  {
    id: "sketch",
    groupId: "sample-g-sketch",
    groupName: "밑그림 (러프)",
    titleKo: "밑그림 (러프)",
    titleEn: "Rough sketch",
    summaryKo: "연한 파란 선으로 구도만 잡은 단계예요. 얼굴의 동그라미와 십자 가이드를 여기서 정해요.",
    summaryEn: "Composition only, in pale blue. The face circle and its cross-guide are decided here.",
    lookKo: "채색과 톤 그룹을 꺼 보세요. 아래에 있던 파란 밑그림이 드러나고, 먹선이 그 위를 어떻게 따라갔는지 보여요.",
    lookEn: "Toggle the colour and tone groups off. The blue sketch underneath appears, and you can see how the ink followed it.",
    missionKo: "십자 가이드와 동그라미만으로 얼굴 위치를 내 연습 층에 다시 잡아 보세요.",
    missionEn: "On your practice layer, re-place the face using only a circle and a cross-guide.",
  },
  {
    id: "color",
    groupId: "sample-g-color",
    groupName: "채색",
    titleKo: "채색",
    titleEn: "Flat colour",
    summaryKo: "배경, 인물, 소품 순서로 면을 채운 단계예요. 선 없이 색 덩어리만으로도 장면이 읽히는지 확인하는 층이에요.",
    summaryEn: "Flats laid background → character → props. This layer checks that the scene reads as colour masses alone, no lines.",
    lookKo: "선화 그룹을 꺼 보세요. 빨간 우체통, 파란 우산, 주황 비옷이 색 면만으로도 구분돼요.",
    lookEn: "Toggle the ink group off. The red mailbox, blue umbrella and orange raincoat still read apart as colour alone.",
    missionKo: "내 연습 층에서 비옷 위에 다른 색을 칠해 보고 분위기가 어떻게 달라지는지 보세요.",
    missionEn: "On your practice layer, paint another colour over the raincoat and watch the mood shift.",
  },
  {
    id: "tone",
    groupId: "sample-g-tone",
    groupName: "톤",
    titleKo: "톤",
    titleEn: "Screentone",
    summaryKo: "점 패턴으로 그림자와 분위기를 얹는 층이에요. 하늘 끝, 젖은 바닥, 햇살에만 옅게 골라 썼어요.",
    summaryEn: "Dot patterns that add shadow and mood. Used lightly and selectively: the edge of the sky, the wet ground and the sunlight.",
    lookKo: "톤이 있는 곳과 없는 곳을 비교하세요. 전면에 깔지 않고 '어둡게 하고 싶은 곳'에만 얹는 게 요령이에요.",
    lookEn: "Compare toned and untoned areas. The trick is to lay tone only where you want weight, never wall-to-wall.",
    missionKo: "내 연습 층에 점들을 찍어 머리카락 아래 그림자를 직접 만들어 보세요.",
    missionEn: "On your practice layer, dot in a shadow under the hair yourself.",
  },
  {
    id: "ink",
    groupId: "sample-g-ink",
    groupName: "선화 (먹선)",
    titleKo: "선화 (먹선)",
    titleEn: "Ink lines",
    summaryKo: "밑그림을 따라 확정한 먹선과 효과선(빗줄기·놀람선)이에요. 외곽은 굵게, 얼굴 안쪽은 가늘게 굵기를 나눴어요.",
    summaryEn: "The committed ink over the sketch, plus effect lines (rain, surprise marks). Outer contours are thick; inner face lines stay thin.",
    lookKo: "머리카락 흐름선의 방향을 따라가 보세요. 선의 방향이 곧 머리카락이 자라는 방향이에요.",
    lookEn: "Follow the hair strokes. Stroke direction is hair-growth direction.",
    missionKo: "원본 위에 겹쳐 머리카락 한 가닥의 흐름선을 그대로 따라 그어 보세요.",
    missionEn: "Trace one strand of the hair flow line directly over the original.",
  },
  {
    id: "letter",
    groupId: "sample-g-letter",
    groupName: "말풍선 · 대사",
    titleKo: "말풍선 · 대사",
    titleEn: "Balloons & lettering",
    summaryKo: "말풍선, 대사, 효과음이 들어 있는 맨 앞 층이에요. 그림과 따로 있어서 대사를 고쳐도 그림은 그대로예요.",
    summaryEn: "Balloons, dialogue and SFX live on this front layer, separate from the art — edit words without touching the drawing.",
    lookKo: "말풍선 꼬리가 화자를 향하는지, 풍선이 얼굴을 가리지 않는 자리인지 확인하세요.",
    lookEn: "Check that each tail points at its speaker and that no balloon covers a face.",
    missionKo: "대사를 내 캐릭터의 문장으로 바꾼 새 말풍선을 연습 층에 얹어 보세요.",
    missionEn: "Add a new balloon on the practice layer with the line rewritten in your character's voice.",
  },
]);

export const SAMPLE_LAYER_GROUP_IDS: readonly string[] = Object.freeze(
  SAMPLE_MANUSCRIPT_LAYERS.map((layer) => layer.groupId),
);

export function sampleManuscriptLayerGroups(): LayerGroup[] {
  return SAMPLE_MANUSCRIPT_LAYERS.map((layer) => ({
    id: layer.groupId,
    name: layer.groupName,
    collapsed: false,
    hidden: false,
    locked: false,
  }));
}

/* ------------------------------------------------------------------ */
/* 원고 본문 (자체 제작)                                                  */
/* ------------------------------------------------------------------ */

const INK = "#22252d";
const PAPER = "#fdf8ef";
const SKETCH = "#7ea6d8";
const RAIN = "#eef5fa";
const SAMPLE_ART_BASE = "/assets/studio/samples";

type SampleCut = "rain-harbour" | "rain-letter" | "reply";
type SampleArtLayer = "sketch" | "colour" | "ink";

const ART_GROUP_IDS: Readonly<Record<SampleArtLayer, string>> = {
  sketch: "sample-g-sketch",
  colour: "sample-g-color",
  ink: "sample-g-ink",
};

interface CutBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PAGE1_CUT_A: CutBox = { x: 40, y: 40, width: 640, height: 500 };
const PAGE1_CUT_B: CutBox = { x: 40, y: 580, width: 640, height: 560 };
const PAGE2_CUT: CutBox = { x: 40, y: 40, width: 640, height: 1120 };

/** 컷 그림 한 겹. 같은 컷의 세 겹은 컷 틀과 똑같은 자리에 놓여야 선과 색이 맞물린다. */
function artEl(id: string, name: string, cut: SampleCut, layer: SampleArtLayer, box: CutBox): El {
  return {
    id, type: "image", name, src: `${SAMPLE_ART_BASE}/${cut}-${layer}.webp`,
    ...box, rotation: 0,
    ...(layer === "sketch" ? { opacity: 0.9 } : {}),
    groupId: ART_GROUP_IDS[layer],
  };
}

/** 컷 틀은 테두리를 안쪽으로 그리므로, 그림에 덮이지 않게 테두리 굵기만큼 바깥으로 넓힌다. */
const FRAME_BORDER = 4;

function frameEl(id: string, name: string, box: CutBox): El {
  return {
    id, type: "frame", name,
    x: box.x - FRAME_BORDER, y: box.y - FRAME_BORDER,
    width: box.width + FRAME_BORDER * 2, height: box.height + FRAME_BORDER * 2,
    bgColor: PAPER, stroke: INK, strokeWidth: FRAME_BORDER * 2,
    groupId: "sample-g-frame",
  };
}

function sketchStroke(id: string, name: string, points: readonly number[], strokeWidth = 3): El {
  return {
    id, type: "draw", kind: "freehand", mode: "pen", name,
    points: [...points], stroke: SKETCH, strokeWidth, opacity: 0.55,
    groupId: "sample-g-sketch",
  };
}

function toneShape(
  id: string,
  name: string,
  kind: "rect" | "ellipse",
  points: readonly [number, number, number, number],
  fg: string,
  fallbackFill: string,
  opacity: number,
): El {
  return {
    id, type: "draw", kind, mode: "pen", name,
    points: [...points], stroke: fallbackFill, strokeWidth: 1, fill: fallbackFill,
    pattern: { patternId: "dots", fg, scale: 1 },
    opacity,
    groupId: "sample-g-tone",
  };
}

function inkStroke(id: string, name: string, points: readonly number[], strokeWidth: number, stroke = INK): El {
  return {
    id, type: "draw", kind: "freehand", mode: "pen", name,
    points: [...points], stroke, strokeWidth,
    groupId: "sample-g-ink",
  };
}

function bubbleEl(
  id: string,
  name: string,
  variant: "speech" | "thought",
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  tailXRatio: number,
  fontSize = 23,
): El {
  return {
    id, type: "bubble", variant, name, text, x, y, width, height,
    fill: "#ffffff", textFill: INK, rotation: 0,
    tailDirection: "bottom", tailXRatio,
    fontSize, align: "center", stroke: INK, strokeWidth: 2,
    groupId: "sample-g-letter",
  };
}

function sfxText(id: string, text: string, x: number, y: number, fontSize: number, fill: string, rotation: number): El {
  return {
    id, type: "text", name: `효과음 · ${text}`, text, x, y,
    width: fontSize * text.length + 40, fontSize, fill, rotation, align: "center",
    groupId: "sample-g-letter",
  };
}

/** 동그라미 러프를 점열로 근사한다(밑그림 가이드용). */
function roughCircle(cx: number, cy: number, r: number): number[] {
  const points: number[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    points.push(Math.round(cx + Math.cos(angle) * r), Math.round(cy + Math.sin(angle) * r));
  }
  return points;
}

function buildSamplePage1(): PageState {
  const elements: El[] = [
    /* 컷 틀 */
    frameEl("sample-p1-frame-a", "컷 틀 · 1컷 (와이드)", PAGE1_CUT_A),
    frameEl("sample-p1-frame-b", "컷 틀 · 2컷 (클로즈업)", PAGE1_CUT_B),
    /* 밑그림 */
    sketchStroke("sample-p1-sketch-face", "밑그림 · 2컷 얼굴 동그라미", roughCircle(290, 800, 92)),
    sketchStroke("sample-p1-sketch-face-cross-v", "밑그림 · 2컷 얼굴 중심축", [326, 706, 322, 896], 2),
    sketchStroke("sample-p1-sketch-face-cross-h", "밑그림 · 2컷 눈높이 가이드", [204, 806, 384, 792], 2),
    artEl("sample-p1-sketch-a", "밑그림 · 1컷 비 오는 부두", "rain-harbour", "sketch", PAGE1_CUT_A),
    artEl("sample-p1-sketch-b", "밑그림 · 2컷 편지 넣기", "rain-letter", "sketch", PAGE1_CUT_B),
    /* 채색 */
    artEl("sample-p1-colour-a", "채색 · 1컷 비 오는 부두", "rain-harbour", "colour", PAGE1_CUT_A),
    artEl("sample-p1-colour-b", "채색 · 2컷 편지 넣기", "rain-letter", "colour", PAGE1_CUT_B),
    /* 톤 */
    toneShape("sample-p1-tone-cloud", "톤 · 1컷 비구름", "rect", [42, 42, 678, 104], "#1d2b3d", "#6f8294", 0.22),
    toneShape("sample-p1-tone-ground", "톤 · 1컷 젖은 바닥", "rect", [42, 484, 678, 538], "#1d2b3d", "#76828a", 0.22),
    toneShape("sample-p1-tone-coat", "톤 · 2컷 비옷 아래 그림자", "rect", [42, 1076, 678, 1138], "#4a1712", "#a5483a", 0.22),
    /* 선화 */
    artEl("sample-p1-ink-a", "선화 · 1컷 비 오는 부두", "rain-harbour", "ink", PAGE1_CUT_A),
    artEl("sample-p1-ink-b", "선화 · 2컷 편지 넣기", "rain-letter", "ink", PAGE1_CUT_B),
    inkStroke("sample-p1-ink-rain-1", "선화 · 빗줄기 1", [78, 142, 62, 198], 3, RAIN),
    inkStroke("sample-p1-ink-rain-2", "선화 · 빗줄기 2", [124, 210, 108, 266], 3, RAIN),
    inkStroke("sample-p1-ink-rain-3", "선화 · 빗줄기 3", [446, 168, 430, 224], 3, RAIN),
    inkStroke("sample-p1-ink-rain-4", "선화 · 빗줄기 4", [634, 172, 618, 228], 3, RAIN),
    inkStroke("sample-p1-ink-rain-5", "선화 · 빗줄기 5", [662, 246, 646, 302], 3, RAIN),
    inkStroke("sample-p1-ink-rain-6", "선화 · 빗줄기 6", [446, 778, 428, 842], 4, RAIN),
    inkStroke("sample-p1-ink-rain-7", "선화 · 빗줄기 7", [490, 846, 474, 902], 4, RAIN),
    /* 말풍선 · 대사 */
    bubbleEl("sample-p1-bubble-1", "말풍선 · 나레이션", "thought", "비 오는 날엔\n편지가 더 멀리 간다.", 420, 46, 256, 98, 0.12, 20),
    bubbleEl("sample-p1-bubble-2", "말풍선 · 주인공의 다짐", "speech", "넣었어…\n내일이면 닿겠지.", 420, 592, 250, 92, 0.16),
    sfxText("sample-p1-sfx-rain", "촤아아", 48, 76, 30, RAIN, -8),
  ];
  return {
    id: SAMPLE_PAGE_IDS[0],
    canvasH: SAMPLE_PAGE_CANVAS_H,
    bg: "#ffffff",
    bgGrad: null,
    name: "1페이지 · 우체통 앞",
    groups: sampleManuscriptLayerGroups(),
    elements,
  };
}

function buildSamplePage2(): PageState {
  const elements: El[] = [
    /* 컷 틀 */
    frameEl("sample-p2-frame", "컷 틀 · 답장 컷 (싱글)", PAGE2_CUT),
    /* 밑그림 */
    sketchStroke("sample-p2-sketch-face", "밑그림 · 얼굴 동그라미", roughCircle(352, 596, 112)),
    sketchStroke("sample-p2-sketch-face-cross-v", "밑그림 · 얼굴 세로 가이드", [366, 480, 380, 716], 2),
    sketchStroke("sample-p2-sketch-face-cross-h", "밑그림 · 눈높이 가이드", [238, 626, 466, 608], 2),
    artEl("sample-p2-sketch-art", "밑그림 · 답장을 읽는 아침", "reply", "sketch", PAGE2_CUT),
    /* 채색 */
    artEl("sample-p2-colour-art", "채색 · 답장을 읽는 아침", "reply", "colour", PAGE2_CUT),
    /* 톤 */
    toneShape("sample-p2-tone-sky", "톤 · 하늘 끝", "rect", [42, 42, 678, 84], "#2f6f95", "#a9d3e6", 0.3),
    toneShape("sample-p2-tone-sky-fade", "톤 · 하늘 끝 옅은 단", "rect", [42, 84, 678, 126], "#2f6f95", "#a9d3e6", 0.14),
    toneShape("sample-p2-tone-sun", "톤 · 햇살", "ellipse", [536, 196, 656, 316], "#e08e2b", "#f7d9a0", 0.6),
    toneShape("sample-p2-tone-ground", "톤 · 비옷 아래 그림자", "rect", [42, 1096, 678, 1158], "#4a1712", "#a5583f", 0.2),
    /* 선화 */
    artEl("sample-p2-ink-art", "선화 · 답장을 읽는 아침", "reply", "ink", PAGE2_CUT),
    inkStroke("sample-p2-ink-joy-1", "선화 · 놀람선 1", [360, 424, 360, 390], 5),
    inkStroke("sample-p2-ink-joy-2", "선화 · 놀람선 2", [262, 446, 246, 414], 5),
    inkStroke("sample-p2-ink-joy-3", "선화 · 놀람선 3", [312, 430, 304, 396], 5),
    inkStroke("sample-p2-ink-joy-4", "선화 · 놀람선 4", [408, 430, 416, 396], 5),
    inkStroke("sample-p2-ink-joy-5", "선화 · 놀람선 5", [458, 446, 474, 414], 5),
    inkStroke("sample-p2-ink-joy-6", "선화 · 놀람선 6", [498, 474, 522, 450], 5),
    inkStroke("sample-p2-ink-joy-7", "선화 · 놀람선 7", [524, 520, 556, 508], 5),
    /* 말풍선 · 대사 */
    bubbleEl("sample-p2-bubble-1", "말풍선 · 답장 도착", "speech", "답장이 왔어…!\n읽어 봐도 돼?", 196, 226, 300, 116, 0.55),
    sfxText("sample-p2-sfx-heart", "두근", 548, 566, 34, "#c2433a", 6),
  ];
  return {
    id: SAMPLE_PAGE_IDS[1],
    canvasH: SAMPLE_PAGE_CANVAS_H,
    bg: "#ffffff",
    bgGrad: null,
    name: "2페이지 · 답장이 온 날",
    groups: sampleManuscriptLayerGroups(),
    elements,
  };
}

/**
 * 완성 샘플 원고 2페이지. 요소 배열 순서는 곧 z 순서(뒤→앞)이며,
 * 같은 그룹의 요소는 연속 구간을 이룬다(레이어 엔진의 CONTIGUOUS 계약).
 */
export function buildSampleManuscriptPages(): PageState[] {
  return [buildSamplePage1(), buildSamplePage2()];
}

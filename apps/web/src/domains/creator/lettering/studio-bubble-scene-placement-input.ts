/**
 * 말풍선 자리 추천의 입력 — 선택한 컷과 그 컷에 이미 놓인 요소로 씬 배치 제안(studio-scene-placement-suggestion)의
 * 장면과 요청을 만들고, 고른 패치를 새 말풍선의 중심 좌표로 바꾼다.
 *
 * 인물은 알아보지 않는다. 그래서 화자(figures)는 비워 두고 위치를 지어내지 않는다. 대신 컷 안의 말풍선·글자·스티커와
 * 컷을 다 덮지 않는 그림을 이미 차지한 자리(occupied)로 넘겨, 제안이 그 자리를 피하게 한다. 컷의 60% 이상을 덮는
 * 그림은 배경으로 보고 뺀다(넣으면 들어갈 자리가 없어진다). 숨긴 요소와 보정 레이어 자리표시는 보지 않는다.
 * 회전은 무시하고 회전 전 사각형으로 계산한다.
 */
import type { El } from "../studio-element-model";

import type { StudioBubbleSpawnSize } from "./studio-bubble-spawn-size";
import type {
  BalloonScenePlacementRequest,
  ScenePlacementPatch,
  ScenePlacementRect,
  ScenePlacementScene,
} from "./studio-scene-placement-suggestion";

/** 자리 추천이 보는 컷 경계(페이지 좌표). 사선 컷은 감싸는 사각형을 쓴다. */
export interface BubbleScenePlacementFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 제안을 요청에 짝짓는 내부 식별자. 패널에 보이는 이름은 화면 언어에 맞춘 label로 따로 넘긴다. */
export const BUBBLE_SCENE_PLACEMENT_REQUEST_ID = "new-bubble";
/** 컷 넓이에서 이 비율 이상을 덮는 그림은 배경으로 본다. */
export const BUBBLE_SCENE_PLACEMENT_BACKGROUND_COVER_RATIO = 0.6;

const DEFAULT_TEXT_LINE_HEIGHT = 1.2;

function overlapArea(a: ScenePlacementRect, b: ScenePlacementRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function textBounds(el: Extract<El, { type: "text" }>): ScenePlacementRect {
  const lines = el.text.split(/\r?\n/u);
  const lineHeight = el.fontSize * (el.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT);
  const longest = Math.max(1, ...lines.map((line) => [...line].length));
  if (el.vertical) {
    return { x: el.x, y: el.y, w: Math.max(el.fontSize, lines.length * lineHeight), h: longest * el.fontSize };
  }
  return { x: el.x, y: el.y, w: Math.max(el.width, el.fontSize), h: Math.max(el.fontSize, lines.length * lineHeight) };
}

/** 컷 안에서 새 말풍선이 피해야 할 요소의 회전 전 사각형. 보지 않는 요소는 null. */
function occupiedBounds(el: El, panel: ScenePlacementRect): ScenePlacementRect | null {
  if (el.hidden) return null;
  switch (el.type) {
    case "bubble":
      return { x: el.x, y: el.y, w: el.width, h: el.height };
    case "text":
      return textBounds(el);
    case "sticker":
      return { x: el.x, y: el.y, w: el.fontSize, h: el.fontSize };
    case "image": {
      if (el.adjustmentLayer || el.filterPageComposite) return null;
      const rect = { x: el.x, y: el.y, w: el.width, h: el.height };
      const panelArea = panel.w * panel.h;
      const cover = panelArea > 0 ? overlapArea(rect, panel) / panelArea : 1;
      return cover >= BUBBLE_SCENE_PLACEMENT_BACKGROUND_COVER_RATIO ? null : rect;
    }
    default:
      return null;
  }
}

export function buildBubbleScenePlacementScene(
  frame: BubbleScenePlacementFrame,
  elements: readonly El[],
): ScenePlacementScene {
  const panel: ScenePlacementRect = { x: frame.x, y: frame.y, w: frame.width, h: frame.height };
  const occupied: ScenePlacementRect[] = [];
  for (const el of elements) {
    const bounds = occupiedBounds(el, panel);
    if (bounds && bounds.w > 0 && bounds.h > 0 && overlapArea(bounds, panel) > 0) occupied.push(bounds);
  }
  return { panel, figures: [], occupied };
}

export function buildBubbleScenePlacementRequest(
  size: StudioBubbleSpawnSize,
  sampleText: string,
  label?: string,
): BalloonScenePlacementRequest {
  const text = sampleText.trim();
  const shownLabel = label?.trim();
  return {
    id: BUBBLE_SCENE_PLACEMENT_REQUEST_ID,
    kind: "balloon",
    width: size.width,
    height: size.height,
    ...(shownLabel ? { label: shownLabel } : {}),
    ...(text ? { text } : {}),
  };
}

/** 패치는 후보의 왼쪽 위 좌표라서, addBubble이 받는 중심 좌표로 바꾼다. */
export function bubbleScenePlacementCenter(
  patch: Pick<ScenePlacementPatch, "x" | "y">,
  size: StudioBubbleSpawnSize,
): { readonly x: number; readonly y: number } {
  return { x: patch.x + size.width / 2, y: patch.y + size.height / 2 };
}

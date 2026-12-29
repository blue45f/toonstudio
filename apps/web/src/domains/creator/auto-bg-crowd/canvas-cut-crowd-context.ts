/**
 * 현재 캔버스 문서 요소에서 배경·군중 생성에 필요한 활성 컷 문맥을 추출한다.
 * - 활성 프레임(FrameEl): 선택된 컷 우선, 없으면 첫 대표 프레임
 * - 금지 영역: 숨겨지지 않은 말풍선(BubbleEl)·텍스트(TextEl) 바운딩 박스
 * - 주인공 영역: 인물/캐릭터 이미지 우선 추정, 없으면 표준 중앙 비율 사용
 */

import type { El, FrameEl, ImageEl, TextEl } from "../studio-element-model";

import { defaultProtagonistBox, defaultSpeechBubbles } from "./auto-bg-crowd-engine";
import { rectsIntersect, type CutRect } from "./auto-bg-crowd-crowd-layer";
import { clampNumber } from "./auto-bg-crowd-palettes";

export type ProtagonistSourceKind = "vrm" | "character" | "image" | "default";

export interface CanvasCutCrowdContextInput {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly elements?: readonly El[];
  readonly selectedId?: string | null;
  readonly marqueeIds?: readonly string[];
}

export interface CanvasCutCrowdContext {
  readonly width: number;
  readonly height: number;
  readonly placementWidth: number;
  readonly placementHeight: number;
  readonly originX: number;
  readonly originY: number;
  readonly activeFrameId: string | null;
  readonly hasLiveFrame: boolean;
  readonly protagonistBox: CutRect;
  readonly protagonistSource: ProtagonistSourceKind;
  readonly speechBubbleBoxes: readonly CutRect[];
  readonly usesFallbackDefaults: boolean;
  readonly sourceSummaryKo: string;
}

const MIN_FRAME_DIM = 40;
const MIN_SCENE_DIM = 160;
const MAX_SCENE_DIM = 4096;

const CHARACTER_NAME_PATTERN = /주인공|캐릭터|인물|포즈|아바타|character|hero|protagonist|portrait|vrm/iu;
const BACKGROUND_OR_CROWD_NAME_PATTERN = /배경|군중|엑스트라|스크린톤|원경|중경|전경|채우기|선화\s*배경/u;

function isElementVisible(el: El): boolean {
  return el.hidden !== true;
}

function isFrameElement(el: El): el is FrameEl & El {
  return el.type === "frame" && isElementVisible(el) && el.width > 0 && el.height > 0;
}

function clipRectToBounds(rect: CutRect, maxW: number, maxH: number): CutRect | null {
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(maxW, rect.x + rect.width);
  const y1 = Math.min(maxH, rect.y + rect.height);
  const width = x1 - x0;
  const height = y1 - y0;
  if (width <= 0 || height <= 0) return null;
  return {
    x: Math.round(x0),
    y: Math.round(y0),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

function estimateTextRect(el: TextEl): CutRect {
  const fontSize = Math.max(8, Number.isFinite(el.fontSize) ? el.fontSize : 20);
  const lineHeightFactor = el.lineHeight && el.lineHeight > 0 ? el.lineHeight : 1.25;
  const baseWidth = Math.max(fontSize, Number.isFinite(el.width) ? el.width : fontSize * 4);
  const rawLines = (el.text || " ").split(/\r?\n/u);

  if (el.vertical) {
    const maxChars = Math.max(1, ...rawLines.map((line) => Math.max(1, line.length)));
    const height = Math.max(fontSize * 1.2, maxChars * fontSize * 1.1);
    const width = Math.max(fontSize * lineHeightFactor, rawLines.length * fontSize * lineHeightFactor);
    return { x: el.x, y: el.y, width, height };
  }

  const charsPerLine = Math.max(1, Math.floor(baseWidth / Math.max(1, fontSize * 0.9)));
  const wrappedLines = rawLines.reduce(
    (sum, line) => sum + Math.max(1, Math.ceil(Math.max(1, line.length) / charsPerLine)),
    0,
  );
  const estimatedHeight = Math.max(fontSize * lineHeightFactor, wrappedLines * fontSize * lineHeightFactor);
  const height =
    el.flowEllipseHeight && el.flowEllipseHeight > 0
      ? Math.max(estimatedHeight, el.flowEllipseHeight)
      : estimatedHeight;
  return { x: el.x, y: el.y, width: baseWidth, height };
}

function getElementBounds(el: El): CutRect | null {
  if (el.type === "bubble") {
    if (!(el.width > 0 && el.height > 0)) return null;
    return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
  if (el.type === "text") {
    return estimateTextRect(el);
  }
  if (el.type === "image" || el.type === "frame") {
    if (!(el.width > 0 && el.height > 0)) return null;
    return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
  return null;
}

function selectActiveFrame(
  elements: readonly El[],
  selectedId: string | null,
  marqueeIds: readonly string[],
): (FrameEl & El) | null {
  const frames = elements.filter(isFrameElement);
  if (frames.length === 0) return null;

  const selectedSet = new Set<string>(marqueeIds);
  if (selectedId) selectedSet.add(selectedId);

  if (selectedSet.size > 0) {
    const directlySelected = frames.find((frame) => selectedSet.has(frame.id));
    if (directlySelected) return directlySelected;

    const selectedEl = elements.find(
      (el) => selectedSet.has(el.id) && isElementVisible(el) && el.type !== "frame",
    );
    if (selectedEl) {
      const selectedBounds = getElementBounds(selectedEl);
      if (selectedBounds) {
        const containingFrame = frames.find((frame) =>
          rectsIntersect({ x: frame.x, y: frame.y, width: frame.width, height: frame.height }, selectedBounds),
        );
        if (containingFrame) return containingFrame;
      }
    }
  }

  return frames.find((frame) => frame.width >= MIN_FRAME_DIM && frame.height >= MIN_FRAME_DIM) ?? frames[0] ?? null;
}

function isBackgroundOrCrowdImage(el: ImageEl & El, localRect: CutRect, cutW: number, cutH: number): boolean {
  if (el.bg3dScene) return true;
  if (el.layerRole === "tone" || el.layerRole === "lettering" || el.layerRole === "effect") return true;
  if (el.bg3dLtRole !== undefined) return true;
  if (typeof el.name === "string" && BACKGROUND_OR_CROWD_NAME_PATTERN.test(el.name)) return true;

  const isFullBleed =
    localRect.width >= cutW * 0.95 &&
    localRect.height >= cutH * 0.95 &&
    localRect.x <= Math.max(4, cutW * 0.03) &&
    localRect.y <= Math.max(4, cutH * 0.03);
  if (isFullBleed && (el.locked === true || el.noClip === true)) return true;
  return false;
}

interface ProtagonistCandidate {
  readonly rect: CutRect;
  readonly source: Exclude<ProtagonistSourceKind, "default">;
  readonly score: number;
}

function detectProtagonistBox(
  elements: readonly El[],
  originX: number,
  originY: number,
  cutW: number,
  cutH: number,
  selectedId: string | null,
): { readonly box: CutRect; readonly source: ProtagonistSourceKind } {
  const cutArea = Math.max(1, cutW * cutH);
  const candidates: ProtagonistCandidate[] = [];

  for (const el of elements) {
    if (el.type !== "image" || !isElementVisible(el)) continue;
    if (!(el.width > 0 && el.height > 0)) continue;
    const localRect = clipRectToBounds(
      { x: el.x - originX, y: el.y - originY, width: el.width, height: el.height },
      cutW,
      cutH,
    );
    if (!localRect) continue;
    if (isBackgroundOrCrowdImage(el, localRect, cutW, cutH)) continue;

    const areaRatio = (localRect.width * localRect.height) / cutArea;
    if (areaRatio < 0.03) continue;

    const hasVrm = Boolean(el.vrmScene);
    const hasCharacterPreset = Boolean(el.characterImagePreset);
    const hasCharacterName = typeof el.name === "string" && CHARACTER_NAME_PATTERN.test(el.name);
    const isFullBleed = localRect.width >= cutW * 0.96 && localRect.height >= cutH * 0.96;
    if (isFullBleed && !hasVrm && !hasCharacterPreset && !hasCharacterName) continue;

    let source: Exclude<ProtagonistSourceKind, "default"> = "image";
    let score = areaRatio * 20;
    if (hasVrm) {
      source = "vrm";
      score += 100;
    } else if (hasCharacterPreset || hasCharacterName) {
      source = "character";
      score += 75;
    }
    if (selectedId && el.id === selectedId) score += 25;
    if (localRect.height >= localRect.width * 0.85) score += 10;

    candidates.push({ rect: localRect, source, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best) {
    return { box: best.rect, source: best.source };
  }
  return { box: defaultProtagonistBox(cutW, cutH), source: "default" };
}

function collectForbiddenTextBoxes(
  elements: readonly El[],
  originX: number,
  originY: number,
  cutW: number,
  cutH: number,
): readonly CutRect[] {
  const boxes: CutRect[] = [];
  for (const el of elements) {
    if (!isElementVisible(el)) continue;
    if (el.type !== "bubble" && el.type !== "text") continue;
    const raw = getElementBounds(el);
    if (!raw) continue;
    const clipped = clipRectToBounds(
      { x: raw.x - originX, y: raw.y - originY, width: raw.width, height: raw.height },
      cutW,
      cutH,
    );
    if (clipped) boxes.push(clipped);
  }
  return Object.freeze(boxes);
}

function buildSummaryKo(
  hasLiveFrame: boolean,
  isSelectedFrame: boolean,
  width: number,
  height: number,
  protagonistSource: ProtagonistSourceKind,
  bubbleCount: number,
  usesFallbackDefaults: boolean,
): string {
  const scopeLabel = hasLiveFrame
    ? isSelectedFrame
      ? `선택 컷(${width}×${height})`
      : `대표 컷(${width}×${height})`
    : `전체 캔버스(${width}×${height})`;

  if (usesFallbackDefaults) {
    return `${scopeLabel} · 기본 구도 영역 사용`;
  }

  const heroLabel =
    protagonistSource === "vrm"
      ? "3D 인물 감지"
      : protagonistSource === "character"
        ? "캐릭터 감지"
        : protagonistSource === "image"
          ? "인물 추정 영역"
          : "기본 중앙 인물 영역";
  const bubbleLabel = bubbleCount > 0 ? `말풍선·텍스트 ${bubbleCount}개 회피` : "회피 말풍선 없음";
  return `${scopeLabel} · ${heroLabel} · ${bubbleLabel}`;
}

/** 캔버스 문서 요소에서 배경·군중 엔진용 컷 문맥을 계산한다. */
export function extractCanvasCutCrowdContext(
  input: CanvasCutCrowdContextInput,
): CanvasCutCrowdContext {
  const safeCanvasW = Math.round(clampNumber(input.canvasW || 720, MIN_SCENE_DIM, MAX_SCENE_DIM));
  const safeCanvasH = Math.round(clampNumber(input.canvasH || 1080, MIN_SCENE_DIM, MAX_SCENE_DIM));
  const elements = input.elements;

  if (!elements || elements.length === 0) {
    const fallbackBox = defaultProtagonistBox(safeCanvasW, safeCanvasH);
    const fallbackBubbles = defaultSpeechBubbles(safeCanvasW, safeCanvasH);
    return {
      width: safeCanvasW,
      height: safeCanvasH,
      placementWidth: safeCanvasW,
      placementHeight: safeCanvasH,
      originX: 0,
      originY: 0,
      activeFrameId: null,
      hasLiveFrame: false,
      protagonistBox: fallbackBox,
      protagonistSource: "default",
      speechBubbleBoxes: fallbackBubbles,
      usesFallbackDefaults: true,
      sourceSummaryKo: buildSummaryKo(false, false, safeCanvasW, safeCanvasH, "default", fallbackBubbles.length, true),
    };
  }

  const selectedId = input.selectedId ?? null;
  const marqueeIds = input.marqueeIds ?? [];
  const activeFrame = selectActiveFrame(elements, selectedId, marqueeIds);
  const hasLiveFrame = activeFrame !== null;
  const originX = activeFrame ? Math.round(activeFrame.x) : 0;
  const originY = activeFrame ? Math.round(activeFrame.y) : 0;
  const placementWidth = activeFrame ? Math.max(1, Math.round(activeFrame.width)) : safeCanvasW;
  const placementHeight = activeFrame ? Math.max(1, Math.round(activeFrame.height)) : safeCanvasH;
  const sceneW = Math.round(clampNumber(placementWidth, MIN_SCENE_DIM, MAX_SCENE_DIM));
  const sceneH = Math.round(clampNumber(placementHeight, MIN_SCENE_DIM, MAX_SCENE_DIM));

  const scaleX = sceneW / placementWidth;
  const scaleY = sceneH / placementHeight;

  const detectedHero = detectProtagonistBox(elements, originX, originY, placementWidth, placementHeight, selectedId);
  const rawBubbles = collectForbiddenTextBoxes(elements, originX, originY, placementWidth, placementHeight);

  const scaleRect = (rect: CutRect): CutRect => ({
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    width: Math.max(1, Math.round(rect.width * scaleX)),
    height: Math.max(1, Math.round(rect.height * scaleY)),
  });

  const protagonistBox =
    scaleX === 1 && scaleY === 1 ? detectedHero.box : scaleRect(detectedHero.box);
  const speechBubbleBoxes = Object.freeze(
    scaleX === 1 && scaleY === 1 ? [...rawBubbles] : rawBubbles.map(scaleRect),
  );

  const isSelectedFrame = Boolean(
    activeFrame && (activeFrame.id === selectedId || marqueeIds.includes(activeFrame.id)),
  );

  return {
    width: sceneW,
    height: sceneH,
    placementWidth,
    placementHeight,
    originX,
    originY,
    activeFrameId: activeFrame?.id ?? null,
    hasLiveFrame,
    protagonistBox,
    protagonistSource: detectedHero.source,
    speechBubbleBoxes,
    usesFallbackDefaults: false,
    sourceSummaryKo: buildSummaryKo(
      hasLiveFrame,
      isSelectedFrame,
      placementWidth,
      placementHeight,
      detectedHero.source,
      speechBubbleBoxes.length,
      false,
    ),
  };
}

/**
 * Studio Scenario Layout — 시나리오 자동 생성(장면 분할 결과)을 캔버스 컷 배치로 변환하는 순수 코어.
 *
 * studio-dialogue.ts의 parseDialogueScript/layoutDialogueBubbles를 그대로 재사용한다(대사 파싱·
 * 좌우 자동 배치 로직을 중복 구현하지 않는다) — 각 장면의 dialogue 필드는 기존 "대사 한 번에"
 * 말풍선 삽입 기능과 동일한 미니 문법("이름: 대사" / "(지문)")이다(studio-scenario-scenes.ts의
 * 프롬프트가 이 문법으로 응답하도록 모델에 지시한다).
 *
 * 프레임 배치는 StudioPage.addFrame()의 "가장 아래 프레임 다음에 이어붙이기" 정책을 여러 장면
 * 배치용으로 일반화한 것이다. 수동 배치는 원본 페이지의 비율로 옮기고 그 외 장면은
 * 대사량에 맞춰 높이를 정해 세로로 이어붙인다.
 *
 * Konva/DOM 의존 없음, 순수·결정적.
 */

import { layoutDialogueBubbles, parseDialogueScript, type DialogueBubbleSeed } from "../studio-dialogue";
import { normalizeScenarioBeatType, type ScenarioBeatType } from "../studio-story-beats";

import {
  COMIC_SCRIPT_PAGE_WIDTH,
  comicScriptFramesOverlap,
  isComicScriptFrame,
  type StudioComicScriptSource,
} from "../ai/studio-comic-script-source";
import type { StudioComicScenePlaceSnapshot } from "../ai/world/studio-comic-world-scene";
import type { StudioComicCoverText } from "../ai/studio-comic-session-context";
import type { StudioStoryBeat } from "../project/continuity";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";

const MARGIN = 24;
const MIN_FRAME_HEIGHT = 360;
const MAX_FRAME_HEIGHT = 900;
const BUBBLE_TOP_PAD = 32;
const BUBBLE_BOTTOM_PAD = 32;

export type ScenarioFrameRect = { x: number; y: number; width: number; height: number };

export interface ScenarioSceneInput {
  worldPlaceSnapshot?: StudioComicScenePlaceSnapshot;
  sourceScript?: StudioComicScriptSource;
  comicArtStyleId?: string;
  coverText?: StudioComicCoverText;
  beatType?: ScenarioBeatType;
  summary?: string;
  imagePrompt: string;
  dialogue: string;
  continuity?: Omit<StudioStoryBeat, "sceneId">;
}

export type ScenarioPanelAspect = "square" | "portrait" | "landscape";
export type ScenarioImageVariantCount = 1 | 2 | 4;
export type ScenarioImageQualityProfile = "draft" | "balanced" | "final";
export type ScenarioImageVariationStrategy = "subtle" | "directorial" | "coverage";

export interface ScenarioImageQualityFinding {
  readonly id: string;
  readonly severity: "review" | "info";
  readonly category:
    | "resolution"
    | "alpha"
    | "edge-clipping"
    | "contrast"
    | "exposure"
    | "semantic-unknown";
  readonly message: string;
}

export interface ScenarioImageQualityReport {
  readonly version: 1;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly opaqueCoverage: number;
  readonly edgeOccupancy: number;
  readonly meanLuminance: number;
  readonly contrast: number;
  readonly confidence: "measured";
  readonly findings: readonly ScenarioImageQualityFinding[];
  readonly analyzedAt: string;
}

export interface ScenarioImageRepairRecord {
  readonly version: 1;
  readonly target:
    | "identity"
    | "face"
    | "expression"
    | "hands"
    | "anatomy"
    | "costume"
    | "prop"
    | "background"
    | "lighting"
    | "composition"
    | "text-artifact"
    | "outpaint";
  readonly parentCandidateId: string;
  readonly maskFingerprint: string;
  readonly prompt: string;
  readonly provider: string;
  readonly model: string;
  readonly createdAt: string;
}

export interface ScenarioImageLayer {
  readonly id: string;
  readonly name: string;
  readonly role: "foreground" | "background" | "provider-layer";
  readonly imageDataUrl: string;
  readonly sourceCandidateId: string;
}

export interface ScenarioImageLayerManifest {
  readonly version: 1;
  readonly method: "provider-native" | "manual-mask" | "single-layer";
  readonly editable: boolean;
  readonly sourceCandidateId: string;
  readonly layers: readonly ScenarioImageLayer[];
  readonly createdAt: string;
  readonly limitation?: string;
}

export interface ScenarioImageCandidate {
  id: string;
  /** 같은 제작 실행·같은 변형으로 완성한 컷을 페이지 버전으로 묶는 식별자. */
  generationBatchId?: string;
  imageDataUrl: string;
  imageProvenance?: StudioPublishAiProvenance;
  inputFingerprint: string;
  createdAt: string;
  /** Provider-neutral review metadata; it never claims a model-side seed or unsupported control. */
  qualityProfile?: ScenarioImageQualityProfile;
  variationStrategy?: ScenarioImageVariationStrategy;
  variationLabel?: string;
  qualityReport?: ScenarioImageQualityReport;
  repair?: ScenarioImageRepairRecord;
  layerManifest?: ScenarioImageLayerManifest;
}

export function scenarioPanelAspect(width: number, height: number): ScenarioPanelAspect {
  if (height <= 0) return "square";
  const ratio = width / height;
  if (ratio > 1.2) return "landscape";
  if (ratio < 1 / 1.2) return "portrait";
  return "square";
}

export interface ScenarioPanelSeed {
  worldPlaceSnapshot?: StudioComicScenePlaceSnapshot;
  sourceScript?: StudioComicScriptSource;
  comicArtStyleId?: string;
  coverText?: StudioComicCoverText;
  frame: ScenarioFrameRect;
  bubbles: DialogueBubbleSeed[];
  beatType: ScenarioBeatType;
  summary: string;
  imagePrompt: string;
  /** 원본 미니 문법을 함께 보존해 미리보기 단계에서 사용자가 장면별 대사를 고치고 다시
   * 레이아웃할 수 있게 한다. bubbles만 남기면 화자 표기와 지문 문법을 복원할 수 없다. */
  dialogue: string;
  continuity?: Omit<StudioStoryBeat, "sceneId">;
  aspect: ScenarioPanelAspect;
}

export interface ScenarioPreviewItem extends ScenarioPanelSeed {
  /** 표지 글자는 제공자에게 보내지 않고 네이티브 텍스트로 적용한다. */
  coverText?: StudioComicCoverText;
  imageDataUrl?: string;
  imageError?: string;
  imageProvenance?: StudioPublishAiProvenance;
  imageCandidates?: ScenarioImageCandidate[];
  selectedImageCandidateId?: string;
  approvedImageCandidateId?: string;
  preferredVariantCount?: ScenarioImageVariantCount;
  preferredQualityProfile?: ScenarioImageQualityProfile;
  preferredVariationStrategy?: ScenarioImageVariationStrategy;
  qualityReport?: ScenarioImageQualityReport;
  layerManifest?: ScenarioImageLayerManifest;
  approvalRevision?: number;
}

/** 컷을 재배치할 때 좌표·말풍선은 새로 계산하고 검토한 그림과 이력은 그대로 전달한다. */
export type ScenarioReviewedArtwork = Pick<ScenarioPreviewItem,
  "imageDataUrl" | "imageError" | "imageProvenance" | "imageCandidates" | "selectedImageCandidateId"
  | "approvedImageCandidateId" | "qualityReport" | "layerManifest" | "approvalRevision" | "coverText" | "sourceScript" | "comicArtStyleId" | "worldPlaceSnapshot">;

export function scenarioReviewedArtwork(source: ScenarioReviewedArtwork = {}): ScenarioReviewedArtwork {
  return {
    ...(source.worldPlaceSnapshot ? { worldPlaceSnapshot: source.worldPlaceSnapshot } : {}),
    ...(source.coverText ? { coverText: source.coverText } : {}),
    ...(source.sourceScript ? { sourceScript: source.sourceScript } : {}),
    ...(source.comicArtStyleId ? { comicArtStyleId: source.comicArtStyleId } : {}),
    ...(source.imageDataUrl ? { imageDataUrl: source.imageDataUrl } : {}),
    ...(source.imageError ? { imageError: source.imageError } : {}),
    ...(source.imageProvenance ? { imageProvenance: source.imageProvenance } : {}),
    ...(source.imageCandidates?.length ? { imageCandidates: source.imageCandidates } : {}),
    ...(source.selectedImageCandidateId ? { selectedImageCandidateId: source.selectedImageCandidateId } : {}),
    ...(source.approvedImageCandidateId ? { approvedImageCandidateId: source.approvedImageCandidateId } : {}),
    ...(source.qualityReport ? { qualityReport: source.qualityReport } : {}),
    ...(source.layerManifest ? { layerManifest: source.layerManifest } : {}),
    ...(source.approvalRevision !== undefined ? { approvalRevision: source.approvalRevision } : {}),
  };
}

export type ScenarioGenerationPreferences = Pick<
  ScenarioPreviewItem,
  "preferredVariantCount" | "preferredQualityProfile" | "preferredVariationStrategy"
>;

type ScenarioGenerationPreferenceInput = {
  readonly preferredVariantCount?: ScenarioImageVariantCount | undefined;
  readonly preferredQualityProfile?: ScenarioImageQualityProfile | undefined;
  readonly preferredVariationStrategy?: ScenarioImageVariationStrategy | undefined;
};

export function scenarioGenerationPreferences(
  source: ScenarioGenerationPreferenceInput,
): ScenarioGenerationPreferences {
  return {
    ...(source.preferredVariantCount ? { preferredVariantCount: source.preferredVariantCount } : {}),
    ...(source.preferredQualityProfile ? { preferredQualityProfile: source.preferredQualityProfile } : {}),
    ...(source.preferredVariationStrategy ? { preferredVariationStrategy: source.preferredVariationStrategy } : {}),
  };
}

export function scenarioGenerationPreferencesFromHandoff(source: {
  readonly variants: ScenarioImageVariantCount;
  readonly qualityProfile?: ScenarioImageQualityProfile | undefined;
  readonly variationStrategy?: ScenarioImageVariationStrategy | undefined;
}): ScenarioGenerationPreferences {
  return scenarioGenerationPreferences({
    preferredVariantCount: source.variants,
    preferredQualityProfile: source.qualityProfile,
    preferredVariationStrategy: source.variationStrategy,
  });
}

export interface ScenarioLayoutResult {
  panels: ScenarioPanelSeed[];
  /** 마지막 패널 하단 + 여백까지 반영한 페이지 캔버스 높이(기존 canvasH보다 작아지지 않는다). */
  nextCanvasH: number;
}

/** 원고 생성과 편집기 재배치에서 같은 크기·위치의 말풍선을 사용한다. */
export function manualScenarioBubbles(frame: ScenarioFrameRect, dialogue: string): DialogueBubbleSeed[] | undefined {
  const bubbles = layoutDialogueBubbles(parseDialogueScript(dialogue), { canvasWidth: frame.width, startY: 0 });
  return bubbles.every(b => b.x >= 0 && b.width > 0 && b.x + b.width <= frame.width && b.y + b.height <= frame.height)
    ? bubbles : undefined;
}

type PanelPlacement = Pick<ScenarioPanelSeed, "frame" | "bubbles" | "aspect">;

/** 원본 단위로 검증하고 페이지 전체를 한 번만 축소한다. 대사 수정으로 컷이 넘치면
 * 해당 페이지 전체에 자동 배치를 적용해 인접한 컷이나 대사를 가리지 않는다. */
function manualPagePlacements(
  scenes: readonly ScenarioSceneInput[], start: number, originY: number, frameW: number,
): PanelPlacement[] {
  const page = scenes[start]?.sourceScript?.page;
  if (!page || !scenes[start]?.sourceScript?.manualFrame) return [];
  const scale = frameW / COMIC_SCRIPT_PAGE_WIDTH;
  const placements: PanelPlacement[] = [];
  const occupied: ScenarioFrameRect[] = [];
  for (let index = start; index < scenes.length; index++) {
    const scene = scenes[index];
    if (scene.sourceScript?.page !== page) break;
    const source = scene.sourceScript.manualFrame;
    if (scene.coverText || !isComicScriptFrame(source) || occupied.some(rect => comicScriptFramesOverlap(rect, source))) return [];
    const bubbles = manualScenarioBubbles(source, scene.dialogue);
    if (!bubbles) return [];
    occupied.push(source);
    const frame = {
      x: MARGIN + source.x * scale, y: originY + source.y * scale,
      width: source.width * scale, height: source.height * scale,
    };
    placements.push({
      frame,
      aspect: scenarioPanelAspect(source.width, source.height),
      bubbles: bubbles.map(b => ({
        ...b, x: frame.x + b.x * scale, y: frame.y + b.y * scale, width: b.width * scale, height: b.height * scale,
      })),
    });
  }
  return placements;
}

export function layoutScenarioPanels(
  existingFrames: readonly ScenarioFrameRect[],
  canvasW: number,
  canvasH: number,
  scenes: readonly ScenarioSceneInput[]
): ScenarioLayoutResult {
  const frameW = Math.max(1, canvasW - MARGIN * 2);
  const bottomFrame = existingFrames.reduce<ScenarioFrameRect | null>(
    (best, frame) => (!best || frame.y + frame.height > best.y + best.height ? frame : best),
    null,
  );
  let cursorY = bottomFrame ? bottomFrame.y + bottomFrame.height + MARGIN : MARGIN;
  const panels: ScenarioPanelSeed[] = [];

  let manualPage: PanelPlacement[] = [];
  let pageStart = 0;
  for (const [index, scene] of scenes.entries()) {
    if (index === 0 || scene.sourceScript?.page !== scenes[index - 1]?.sourceScript?.page) {
      pageStart = index;
      manualPage = manualPagePlacements(scenes, index, cursorY, frameW);
    }
    const placement = manualPage[index - pageStart] ?? automaticPlacement(scene, cursorY, frameW);
    panels.push({
      ...placement,
      beatType: normalizeScenarioBeatType(scene.beatType),
      summary:
        scene.summary?.trim()
        || scene.imagePrompt.trim()
        || scene.dialogue.trim().split("\n")[0]
        || "장면",
      imagePrompt: scene.imagePrompt,
      ...(scene.worldPlaceSnapshot ? { worldPlaceSnapshot: scene.worldPlaceSnapshot } : {}),
      ...(scene.sourceScript ? { sourceScript: scene.sourceScript } : {}),
      ...(scene.comicArtStyleId ? { comicArtStyleId: scene.comicArtStyleId } : {}),
      dialogue: scene.dialogue,
      ...(scene.continuity ? { continuity: scene.continuity } : {}),
      ...(scene.coverText ? { coverText: scene.coverText } : {}),
    });
    cursorY = Math.max(cursorY, placement.frame.y + placement.frame.height + MARGIN);
  }

  return { panels, nextCanvasH: Math.max(canvasH, cursorY) };
}

function automaticPlacement(scene: ScenarioSceneInput, cursorY: number, frameW: number): PanelPlacement {
  const lines = parseDialogueScript(scene.dialogue);
  const seedsAtOrigin = lines.length > 0
    ? layoutDialogueBubbles(lines, { canvasWidth: frameW, startY: 0 })
    : [];
  const bubbleStackHeight = seedsAtOrigin.reduce(
    (maximum, seed) => Math.max(maximum, seed.y + seed.height),
    0,
  );
  const height = scene.coverText ? Math.round(frameW * 1.5) : Math.min(
    scene.sourceScript ? Number.POSITIVE_INFINITY : MAX_FRAME_HEIGHT,
    Math.max(
      MIN_FRAME_HEIGHT,
      bubbleStackHeight > 0
        ? bubbleStackHeight + BUBBLE_TOP_PAD + BUBBLE_BOTTOM_PAD
        : MIN_FRAME_HEIGHT,
    ),
  );
  const frame: ScenarioFrameRect = {
    x: MARGIN,
    y: cursorY,
    width: frameW,
    height,
  };
  const bubbles: DialogueBubbleSeed[] = seedsAtOrigin.map((seed) => ({
    ...seed,
    x: seed.x + frame.x,
    y: seed.y + frame.y + BUBBLE_TOP_PAD,
  }));
  return { frame, bubbles, aspect: scenarioPanelAspect(frame.width, frame.height) };
}

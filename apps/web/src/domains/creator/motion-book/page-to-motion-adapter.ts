/**
 * 페이지 원고(PageState)·연재 역자산(serial-fg/bg/prop)을 가이드 뷰 시퀀스,
 * 2.5D 패럴랙스 컷 씬(MovingtoonCutScene), 모션 웹툰 회차(MotionEpisode)로 변환하는 순수 어댑터.
 */

import {
  computeDialoguePacingPlan,
  type AnimaticCutInput,
  type DialogueReadingRateConfig,
} from "../animatic/studio-animatic-pacing-shotlist";
import type {
  SerialReverseAssetMetadata,
  SerialReverseAssetRole,
} from "../assets/serial-reverse-asset-store";
import {
  clampCutDuration,
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";
import {
  PARALLAX_DEPTH_PLANE_PROFILES,
  type MovingtoonCutScene,
  type ParallaxDepthPlaneId,
  type ParallaxLayerInput,
  type Rect2D,
} from "../movingtoon-reels-studio/movingtoon-parallax-engine";
import type { PageState } from "../project/page-state";
import type { BubbleEl, FrameEl, ImageEl, TextEl } from "../studio-element-model";
import {
  clampPanelAndComputeMagnification,
  sortPanelsForDirection,
  type EpubProgressionDirection,
  type EpubRawPanelRegionInput,
  type GuidedViewRegionDescriptor,
} from "../wasm64/balloon-dag-epub-stylus-haptic/epub3-guided-view-packager";

export interface MotionBookSerialAssetInput
  extends Pick<SerialReverseAssetMetadata, "assetId" | "name" | "role" | "contentHash" | "palette"> {
  readonly episode?: string;
  readonly imageUrl?: string;
  readonly imageDataUrl?: string;
  readonly normalizedBounds?: Rect2D;
  readonly opacity?: number;
}

export interface MotionBookResolvedPlaneAsset {
  readonly planeId: ParallaxDepthPlaneId;
  readonly assetId?: string;
  readonly name: string;
  readonly role: SerialReverseAssetRole;
  readonly imageUrl?: string;
  readonly imageDataUrl?: string;
  readonly palette: readonly string[];
}

export const SERIAL_ROLE_TO_PARALLAX_PLANE: Readonly<
  Record<SerialReverseAssetRole, ParallaxDepthPlaneId>
> = Object.freeze({
  "serial-bg": "bg-sky",
  "serial-fg": "character",
  "serial-prop": "foreground-fx",
});

const DEFAULT_PLANE_BOUNDS: Readonly<Record<ParallaxDepthPlaneId, Rect2D>> = Object.freeze({
  "bg-sky": { x: -0.05, y: -0.04, width: 1.1, height: 1.08 },
  "mid-env": { x: -0.04, y: 0.16, width: 1.08, height: 0.86 },
  character: { x: 0.16, y: 0.18, width: 0.68, height: 0.68 },
  "foreground-fx": { x: 0.02, y: 0.06, width: 0.96, height: 0.88 },
  "speech-balloon": { x: 0.14, y: 0.16, width: 0.56, height: 0.14 },
});

const DEFAULT_PAGE_WIDTH_PX = 720;
const MIN_DIMENSION_PX = 16;

export interface AdaptPageToMotionBookInput {
  readonly page: PageState;
  readonly pageImageUrl?: string;
  readonly serialAssets?: readonly MotionBookSerialAssetInput[];
  readonly progressionDirection?: EpubProgressionDirection;
  readonly readingRateOverrides?: Partial<DialogueReadingRateConfig>;
  readonly episodeCode?: string;
  readonly titleKo?: string;
  readonly titleEn?: string;
}

export interface PageToMotionBookResult {
  readonly pageWidthPx: number;
  readonly pageHeightPx: number;
  readonly progressionDirection: EpubProgressionDirection;
  readonly pageImageUrl: string;
  readonly cutImageUrls: Readonly<Record<string, string>>;
  readonly rawPanels: readonly EpubRawPanelRegionInput[];
  readonly regions: readonly GuidedViewRegionDescriptor[];
  readonly cutHoldsMs: readonly number[];
  readonly scenes: readonly MovingtoonCutScene[];
  readonly resolvedAssetsByPlane: Readonly<
    Partial<Record<ParallaxDepthPlaneId, MotionBookResolvedPlaneAsset>>
  >;
  readonly motionEpisode: MotionEpisode;
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildPlaneLayer(
  planeId: ParallaxDepthPlaneId,
  titleKo: string,
  titleEn: string,
  normalizedBounds?: Rect2D,
  baseOpacity?: number,
): ParallaxLayerInput {
  const profile = PARALLAX_DEPTH_PLANE_PROFILES[planeId];
  return {
    planeId,
    titleKo,
    titleEn,
    normalizedBounds: normalizedBounds ?? DEFAULT_PLANE_BOUNDS[planeId],
    zDepthOverride: profile.zDepth,
    parallaxOverride: profile.parallaxFactor,
    ...(baseOpacity !== undefined ? { baseOpacity } : {}),
  };
}

/**
 * serial-fg / serial-bg / serial-prop 역할 자산을 2.5D 깊이 평면에 매핑한다.
 * 배경 자산이 2개 이상이면 첫 번째는 bg-sky(-2.0), 두 번째는 mid-env(-0.9)로 자동 배치한다.
 */
export function mapSerialAssetsToParallaxLayers(
  assets: readonly MotionBookSerialAssetInput[],
): {
  readonly layers: readonly ParallaxLayerInput[];
  readonly resolvedByPlane: Readonly<
    Partial<Record<ParallaxDepthPlaneId, MotionBookResolvedPlaneAsset>>
  >;
} {
  const layers: ParallaxLayerInput[] = [];
  const resolvedByPlane: Partial<Record<ParallaxDepthPlaneId, MotionBookResolvedPlaneAsset>> = {};
  const assignedPlanes = new Set<ParallaxDepthPlaneId>();

  for (const asset of assets) {
    let targetPlane = SERIAL_ROLE_TO_PARALLAX_PLANE[asset.role];
    if (asset.role === "serial-bg" && assignedPlanes.has("bg-sky") && !assignedPlanes.has("mid-env")) {
      targetPlane = "mid-env";
    }
    if (assignedPlanes.has(targetPlane)) continue;
    assignedPlanes.add(targetPlane);
    layers.push(
      buildPlaneLayer(
        targetPlane,
        asset.name,
        asset.name,
        asset.normalizedBounds,
        asset.opacity,
      ),
    );
    const resolvedImage = asset.imageDataUrl ?? asset.imageUrl;
    resolvedByPlane[targetPlane] = {
      planeId: targetPlane,
      assetId: asset.assetId,
      name: asset.name,
      role: asset.role,
      ...(resolvedImage ? { imageUrl: resolvedImage, imageDataUrl: resolvedImage } : {}),
      palette: asset.palette,
    };
  }

  return { layers, resolvedByPlane };
}

function isVisibleFrame(el: PageState["elements"][number]): el is FrameEl {
  return el.type === "frame" && !el.hidden && el.width > 0 && el.height > 0;
}

function isVisibleDialogue(el: PageState["elements"][number]): el is BubbleEl | TextEl {
  return (el.type === "bubble" || el.type === "text") && !el.hidden && el.text.trim().length > 0;
}

function isVisibleImage(el: PageState["elements"][number]): el is ImageEl {
  return el.type === "image" && !el.hidden && el.src.trim().length > 0 && el.width > 0 && el.height > 0;
}

function rectContainsCenter(
  outer: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  inner: { readonly x: number; readonly y: number; readonly width: number; readonly height?: number },
): boolean {
  const cx = inner.x + inner.width * 0.5;
  const cy = inner.y + (inner.height ?? 0) * 0.5;
  return (
    cx >= outer.x &&
    cx <= outer.x + outer.width &&
    cy >= outer.y &&
    cy <= outer.y + outer.height
  );
}

/** PageState에서 보이는 컷(frame) 목록을 추출하고, 프레임이 없으면 전체 쪽을 단일 컷으로 삼는다. */
export function extractPagePanels(
  page: PageState,
  progressionDirection: EpubProgressionDirection = "ltr",
): EpubRawPanelRegionInput[] {
  const pageWidthPx = Math.max(MIN_DIMENSION_PX, Math.round(page.canvasW ?? DEFAULT_PAGE_WIDTH_PX));
  const pageHeightPx = Math.max(MIN_DIMENSION_PX, Math.round(page.canvasH));
  const frames = page.elements.filter(isVisibleFrame);
  const rawPanels: EpubRawPanelRegionInput[] =
    frames.length > 0
      ? frames.map((frame) => ({
          id: frame.id,
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
          altSummaryKo: frame.storyBeat?.summary?.trim() || undefined,
        }))
      : [
          {
            id: `${page.id}-full`,
            x: 0,
            y: 0,
            width: pageWidthPx,
            height: pageHeightPx,
            altSummaryKo: page.name?.trim() || "전체 쪽",
          },
        ];
  return sortPanelsForDirection(rawPanels, progressionDirection);
}

/** PageState 컷·대사·역자산을 가이드 뷰 시퀀스, 2.5D 패럴랙스 씬, 모션 회차로 일괄 변환한다. */
export function adaptPageToMotionBook(input: AdaptPageToMotionBookInput): PageToMotionBookResult {
  const progressionDirection = input.progressionDirection ?? "ltr";
  const pageWidthPx = Math.max(MIN_DIMENSION_PX, Math.round(input.page.canvasW ?? DEFAULT_PAGE_WIDTH_PX));
  const pageHeightPx = Math.max(MIN_DIMENSION_PX, Math.round(input.page.canvasH));
  const rawPanels = extractPagePanels(input.page, progressionDirection);
  const dialogues = input.page.elements.filter(isVisibleDialogue);
  const images = input.page.elements.filter(isVisibleImage);

  const panelDialogues = rawPanels.map((panel) =>
    dialogues.filter((d) => rectContainsCenter(panel, { x: d.x, y: d.y, width: d.width, height: d.type === "bubble" ? d.height : 24 })),
  );
  // 프레임 밖에 놓인 대사는 첫 번째 컷으로 모아 누락되지 않게 한다.
  const assignedIds = new Set(panelDialogues.flatMap((group) => group.map((d) => d.id)));
  const unassigned = dialogues.filter((d) => !assignedIds.has(d.id));
  if (unassigned.length > 0 && panelDialogues[0]) {
    panelDialogues[0].push(...unassigned);
  }

  const animaticCuts: AnimaticCutInput[] = rawPanels.map((panel, index) => ({
    cutId: panel.id,
    shotNumber: String(index + 1).padStart(2, "0"),
    sceneLabel: input.page.name ?? input.page.id,
    shotSize: input.page.shotType ?? "MS",
    cameraMove: input.page.cameraAngle,
    characters: [],
    props: [],
    sfxTags: [],
    dialogues: (panelDialogues[index] ?? []).map((d) => ({ id: d.id, text: d.text.trim() })),
    beatPacing: "normal",
    currentHoldMs: 3000,
  }));
  const pacingPlan = computeDialoguePacingPlan(animaticCuts, input.readingRateOverrides);
  const cutHoldsMs = pacingPlan.entries.map((entry) => entry.recommendedMs);

  const serialMapped = mapSerialAssetsToParallaxLayers(input.serialAssets ?? []);
  const cutImageUrls: Record<string, string> = {};
  const regions: GuidedViewRegionDescriptor[] = [];
  const scenes: MovingtoonCutScene[] = [];
  const narrator: MotionCharacter = { id: "narrator", nameKo: "내레이션", nameEn: "Narrator", presetId: "narrator" };
  const motionCuts: MotionCut[] = [];

  for (let i = 0; i < rawPanels.length; i += 1) {
    const panel = rawPanels[i]!;
    const lines = panelDialogues[i] ?? [];
    const holdMs = cutHoldsMs[i] ?? 2400;
    const { viewportBox, targetMagnification } = clampPanelAndComputeMagnification(panel, pageWidthPx, pageHeightPx);
    const pctX = roundTo((viewportBox.x / pageWidthPx) * 100, 3);
    const pctY = roundTo((viewportBox.y / pageHeightPx) * 100, 3);
    const pctW = roundTo((viewportBox.width / pageWidthPx) * 100, 3);
    const pctH = roundTo((viewportBox.height / pageHeightPx) * 100, 3);
    const summaryText = lines[0]?.text.trim() || panel.altSummaryKo || `${i + 1}번 컷`;

    regions.push({
      ordinal: i + 1,
      pageRegionOrdinal: i + 1,
      pageItemId: input.page.id,
      pageXhtmlHref: `${input.page.id}.xhtml`,
      panelId: panel.id,
      viewportBox,
      mediaFragmentHref: `${input.page.id}.xhtml#xywh=percent:${pctX},${pctY},${pctW},${pctH}`,
      targetMagnification,
      altSummaryKo: summaryText,
    });

    const panelImage = images.find((img) => rectContainsCenter(panel, img)) ?? images[i];
    if (panelImage) cutImageUrls[panel.id] = panelImage.src;

    const layers: ParallaxLayerInput[] = [...serialMapped.layers];
    const hasPlane = (id: ParallaxDepthPlaneId) => layers.some((layer) => layer.planeId === id);
    if (!hasPlane("bg-sky")) {
      layers.push(buildPlaneLayer("bg-sky", input.page.name ? `${input.page.name} 배경` : "원경 배경", "Background sky"));
    }
    if (!hasPlane("mid-env")) {
      layers.push(
        buildPlaneLayer(
          "mid-env",
          panelImage?.name?.trim() || `${i + 1}번 컷 배경`,
          `Cut ${i + 1} mid environment`,
        ),
      );
    }
    if (!hasPlane("character")) {
      layers.push(buildPlaneLayer("character", `${i + 1}번 컷 주역`, `Cut ${i + 1} character`));
    }
    if (!hasPlane("foreground-fx")) {
      layers.push(buildPlaneLayer("foreground-fx", "전경 소품·효과", "Foreground prop & FX", undefined, 0.92));
    }
    if (lines.length > 0) {
      layers.push(buildPlaneLayer("speech-balloon", lines[0]!.text.trim().slice(0, 40), "Speech balloon"));
    }

    scenes.push({
      sceneId: `mb-${input.page.id}-${panel.id}`,
      episodeCode: input.episodeCode ?? input.page.name ?? input.page.id,
      titleKo: summaryText.slice(0, 48),
      titleEn: `Cut ${i + 1}`,
      durationSec: Math.max(0.5, roundTo(holdMs / 1000, 2)),
      focalLengthPx: 920,
      depthSeparationPx: 145,
      layers,
    });

    motionCuts.push({
      id: panel.id,
      imageUrl: cutImageUrls[panel.id] ?? input.pageImageUrl ?? "",
      altKo: summaryText,
      altEn: `Cut ${i + 1}`,
      direction: { ...defaultCutDirection(), durationSeconds: clampCutDuration(holdMs / 1000) },
      transitionIn: "cut",
      bgm: defaultCutBgmCue(),
      dialogues: lines.map((line, lineIdx) => ({
        id: line.id,
        text: line.text.trim(),
        characterId: narrator.id,
        startOffsetSeconds: lineIdx * 1.4,
      })),
    });
  }

  const pageImageUrl = input.pageImageUrl ?? images[0]?.src ?? "";
  return {
    pageWidthPx,
    pageHeightPx,
    progressionDirection,
    pageImageUrl,
    cutImageUrls,
    rawPanels,
    regions,
    cutHoldsMs,
    scenes,
    resolvedAssetsByPlane: serialMapped.resolvedByPlane,
    motionEpisode: {
      id: `motion-book-${input.page.id}`,
      titleKo: input.titleKo ?? input.page.name ?? "모션북 회차",
      titleEn: input.titleEn ?? "Motion Book Episode",
      characters: [narrator],
      cuts: motionCuts,
    },
  };
}

/** MotionEpisode 컷 배열을 세로 배치 PageState로 투영해 에디터에서 바로 가이드 뷰·패럴랙스를 연다. */
export function motionEpisodeToPageState(episode: MotionEpisode): PageState {
  const cutWidth = 680;
  const cutHeight = 420;
  const gap = 24;
  const pad = 20;
  const elements: PageState["elements"] = [];

  episode.cuts.forEach((cut, index) => {
    const y = pad + index * (cutHeight + gap);
    const frame: FrameEl = {
      id: cut.id,
      type: "frame",
      x: pad,
      y,
      width: cutWidth,
      height: cutHeight,
      storyBeat: { type: "setup", summary: cut.altKo },
    };
    elements.push(frame);
    if (cut.imageUrl.trim()) {
      const image: ImageEl = {
        id: `${cut.id}-img`,
        type: "image",
        src: cut.imageUrl,
        x: pad,
        y,
        width: cutWidth,
        height: cutHeight,
        rotation: 0,
      };
      elements.push(image);
    }
    cut.dialogues.forEach((line, lineIdx) => {
      if (!line.text.trim()) return;
      const bubble: BubbleEl = {
        id: line.id,
        type: "bubble",
        variant: "speech",
        text: line.text,
        x: pad + 32,
        y: y + 28 + lineIdx * 76,
        width: 320,
        height: 64,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      };
      elements.push(bubble);
    });
  });

  const totalHeight = Math.max(480, pad * 2 + episode.cuts.length * (cutHeight + gap));
  return {
    id: episode.id || "motion-episode",
    name: episode.titleKo || "모션 웹툰 회차",
    elements,
    bg: "#ffffff",
    bgGrad: null,
    canvasW: DEFAULT_PAGE_WIDTH_PX,
    canvasH: totalHeight,
  };
}

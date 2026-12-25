/**
 * Studio shipped insert — addSceneTemplate / addDialogueBubbles 가 호출하는
 * 단일 원자 API mutateComipoSnapshot. assembleComipoPage 와 동일한 per-frame
 * 태깅 + placeDecorInFrame 을 on/off-frame 모두에 적용한다.
 */

import { CANVAS_W } from "../studio-assets";
import {
  boundsOverlap,
  composeDialogueIntoFrames,
  composeSceneIntoFrame,
  seedCenterInFrame,
  seedsFitInsideFrame,
  unionSeedBounds,
} from "./quick-comic-compose";
import {
  applyIncrementalDecor,
  collectStudioDecorRefs,
  dialogueIncomingRefs,
  frameDecorHasNoPairwiseOverlap,
  incrementalPlaceInFrame,
  sceneIncomingRefs,
  type DecorRef,
  type StudioDecorElement,
} from "./quick-comic-incremental";
import { SCENE_TEMPLATES, type SceneSeed, type SceneSeedFrame } from "./scene-templates";
import { rectContainsPoint, type Rect } from "../selection/selection";

import type { PanelLayoutFrame } from "../canvas/panel-layouts";

export interface StyledPanelLayoutFrame extends PanelLayoutFrame {
  bg?: string;
  bgColor?: string;
  stroke?: string;
  strokeWidth?: number;
  dashStyle?: "solid" | "dashed";
}

export interface StudioCanvasSnapshot {
  frames: readonly StyledPanelLayoutFrame[];
  decor: readonly StudioDecorElement[];
}

export type ComipoInsertAction =
  | {
      kind: "scene";
      templateId: string;
      /** 지정 없으면 snapshot.frames 또는 가상 컷. */
      targetFrame?: PanelLayoutFrame;
      originY?: number;
      /** 현재 작업 영역에 가까운 기존 컷이 없을 때 originY에 새 컷을 만든다. */
      createFrameAtOrigin?: boolean;
    }
  | {
      kind: "dialogue";
      script: string;
      startY?: number;
      targetFrame?: PanelLayoutFrame;
    };

export type MutateComipoResult = { ok: false } | { ok: true; snapshot: StudioCanvasSnapshot };

const OFF_FRAME_HEIGHT = 480;
const OFF_FRAME_MARGIN = 24;
const OFF_DIALOGUE_FRAME_HEIGHT = 1200;

function findSceneTemplate(id: string) {
  return SCENE_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** Count of frame seeds authored in a scene template. */
export function sceneTemplateFrameCount(templateId: string): number {
  const scene = findSceneTemplate(templateId);
  if (!scene) return 0;
  return scene.build(0, 0).filter((seed) => seed.type === "frame").length;
}

/** Total height of a scene template composition, or the safe virtual-frame fallback. */
export function sceneTemplateInsertHeight(templateId: string): number {
  const scene = findSceneTemplate(templateId);
  if (!scene) return OFF_FRAME_HEIGHT;
  const raw = scene.build(0, 0);
  const rawFrames = raw.filter((seed): seed is SceneSeedFrame => seed.type === "frame");
  if (rawFrames.length === 0) return OFF_FRAME_HEIGHT;
  const bounds = unionSeedBounds(raw);
  if (!bounds || !Number.isFinite(bounds.h) || bounds.h <= 0) {
    return Math.max(1, rawFrames[0]!.height);
  }
  return Math.max(1, Math.ceil(bounds.y + bounds.h));
}

function frameToRect(frame: PanelLayoutFrame): Rect {
  return { x: frame.x, y: frame.y, w: frame.width, h: frame.height };
}

function distanceFromPointToFrame(frame: PanelLayoutFrame, x: number, y: number): number {
  const dx = Math.max(frame.x - x, 0, x - (frame.x + frame.width));
  const dy = Math.max(frame.y - y, 0, y - (frame.y + frame.height));
  return Math.hypot(dx, dy);
}

/** 뷰포트 중심이 들어가거나 가까이 있는 패널. 먼 화면의 첫 컷으로 점프하지 않는다. */
export function pickTargetPanelFrame(
  frames: readonly PanelLayoutFrame[],
  viewCenterX: number,
  viewCenterY: number,
  maxDistance = 160
): PanelLayoutFrame | null {
  if (frames.length === 0) return null;
  const hit = frames.find((f) => rectContainsPoint(frameToRect(f), viewCenterX, viewCenterY));
  if (hit) return hit;
  const nearest = [...frames]
    .map((frame) => ({ frame, distance: distanceFromPointToFrame(frame, viewCenterX, viewCenterY) }))
    .sort((a, b) => a.distance - b.distance || a.frame.y - b.frame.y || a.frame.x - b.frame.x)[0];
  return nearest && nearest.distance <= Math.max(0, maxDistance) ? nearest.frame : null;
}

function virtualInsertFrame(originY: number, canvasWidth = CANVAS_W): PanelLayoutFrame {
  const safeCanvasWidth = Math.max(1, Math.floor(canvasWidth));
  const margin = Math.min(OFF_FRAME_MARGIN, Math.max(0, Math.floor((safeCanvasWidth - 1) / 2)));
  return {
    x: margin,
    y: Math.max(OFF_FRAME_MARGIN, Math.round(originY)),
    width: Math.max(1, safeCanvasWidth - margin * 2),
    height: OFF_FRAME_HEIGHT,
  };
}

function virtualDialogueFrame(startY: number, canvasWidth = CANVAS_W): PanelLayoutFrame {
  const safeCanvasWidth = Math.max(1, Math.floor(canvasWidth));
  const margin = Math.min(OFF_FRAME_MARGIN, Math.max(0, Math.floor((safeCanvasWidth - 1) / 2)));
  return {
    x: margin,
    y: Math.max(OFF_FRAME_MARGIN, Math.round(startY)),
    width: Math.max(1, safeCanvasWidth - margin * 2),
    height: OFF_DIALOGUE_FRAME_HEIGHT,
  };
}

function clampFrameToCanvasWidth(
  frame: StyledPanelLayoutFrame,
  canvasWidth: number,
): StyledPanelLayoutFrame {
  if (!Number.isFinite(canvasWidth) || canvasWidth <= 0 || canvasWidth >= CANVAS_W) {
    return frame;
  }
  const safeCanvasWidth = Math.max(1, Math.floor(canvasWidth));
  const scaleX = safeCanvasWidth / CANVAS_W;
  const scaledLeft = Math.round(frame.x * scaleX);
  const scaledRight = Math.round((frame.x + frame.width) * scaleX);
  const x = Math.max(0, Math.min(safeCanvasWidth - 1, scaledLeft));
  const right = Math.min(safeCanvasWidth, Math.max(x + 1, scaledRight));
  const width = Math.max(1, Math.min(safeCanvasWidth - x, right - x));
  return { ...frame, x, width };
}

function sceneIncomingForFrame(
  templateId: string,
  frame: PanelLayoutFrame,
  hasDialogue: boolean
): DecorRef[] {
  const scene = findSceneTemplate(templateId);
  if (!scene) return [];
  const rawScene = scene.build(0, 0);
  const sceneForCompose = hasDialogue
    ? rawScene.filter((s) => s.type !== "frame" && s.type !== "bubble")
    : rawScene.filter((s) => s.type !== "frame");
  return sceneIncomingRefs(composeSceneIntoFrame(sceneForCompose, frame));
}

function incrementalPatchFromPlace(
  frame: PanelLayoutFrame,
  existing: readonly DecorRef[],
  incoming: readonly DecorRef[]
): ReturnType<typeof incrementalPlaceInFrame> | null {
  const result = incrementalPlaceInFrame(frame, existing, incoming);
  return result.composable ? result : null;
}

function decorPatchFromResult(result: NonNullable<ReturnType<typeof incrementalPatchFromPlace>>) {
  return {
    removedIds: result.removedIds,
    updates: result.refs.filter((r) => r.id).map((r) => ({ id: r.id!, seed: r.seed })),
    addedSeeds: result.addedSeeds,
  };
}

/** 모든 등록 프레임 + 가상 검사 프레임에서 decor 쌍별 겹침 없음. */
function assertSnapshotComposable(
  frames: readonly PanelLayoutFrame[],
  decor: readonly StudioDecorElement[],
  virtualChecks: readonly PanelLayoutFrame[] = []
): boolean {
  if (decor.length > 0 && frames.length === 0 && virtualChecks.length === 0) {
    return false;
  }
  for (const frame of frames) {
    const seeds = collectStudioDecorRefs(frame, decor).map((r) => r.seed);
    if (!frameDecorHasNoPairwiseOverlap(frame, seeds)) return false;
  }
  for (const frame of virtualChecks) {
    const seeds = collectStudioDecorRefs(frame, decor).map((r) => r.seed);
    if (!frameDecorHasNoPairwiseOverlap(frame, seeds)) return false;
  }
  return true;
}

function frameFromSceneSeed(seed: SceneSeedFrame): StyledPanelLayoutFrame {
  return {
    x: seed.x,
    y: seed.y,
    width: seed.width,
    height: seed.height,
    ...(seed.bg !== undefined ? { bg: seed.bg } : {}),
    ...(seed.bgColor !== undefined ? { bgColor: seed.bgColor } : {}),
    ...(seed.stroke !== undefined ? { stroke: seed.stroke } : {}),
    ...(seed.strokeWidth !== undefined ? { strokeWidth: seed.strokeWidth } : {}),
    ...(seed.dashStyle !== undefined ? { dashStyle: seed.dashStyle } : {}),
  };
}

function assignDecorToCreatedFrames(
  rawDecor: readonly SceneSeed[],
  createdFrames: readonly StyledPanelLayoutFrame[]
): { byFrame: SceneSeed[][]; orphans: SceneSeed[] } {
  const byFrame: SceneSeed[][] = createdFrames.map(() => []);
  const orphans: SceneSeed[] = [];
  for (const seed of rawDecor) {
    let bestIndex = -1;
    let bestArea = Infinity;
    for (let i = 0; i < createdFrames.length; i++) {
      const candidate = createdFrames[i]!;
      if (!seedCenterInFrame(seed, candidate)) continue;
      const area = candidate.width * candidate.height;
      if (area < bestArea) {
        bestArea = area;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) byFrame[bestIndex]!.push(seed);
    else orphans.push(seed);
  }
  return { byFrame, orphans };
}

function overlapsAnyFrame(
  candidates: readonly PanelLayoutFrame[],
  existing: readonly PanelLayoutFrame[]
): boolean {
  for (const a of candidates) {
    for (const b of existing) {
      if (
        boundsOverlap(
          { x: a.x, y: a.y, w: a.width, h: a.height },
          { x: b.x, y: b.y, w: b.width, h: b.height }
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

function mutateScene(
  snapshot: StudioCanvasSnapshot,
  templateId: string,
  createId: () => string,
  canvasWidth: number,
  targetFrame?: PanelLayoutFrame,
  originY = 80,
  createFrameAtOrigin = false
): MutateComipoResult {
  const scene = findSceneTemplate(templateId);
  if (!scene) return { ok: false };

  let frames: readonly StyledPanelLayoutFrame[] = snapshot.frames;
  let decor = snapshot.decor;
  const virtualChecks: PanelLayoutFrame[] = [];

  const rawZero = scene.build(0, 0);
  const rawZeroFrames = rawZero.filter((s): s is SceneSeedFrame => s.type === "frame");
  const isMultiFrameTemplate = rawZeroFrames.length > 1;

  let singleTargetFrame = isMultiFrameTemplate ? null : (targetFrame ?? null);
  if (!singleTargetFrame && !isMultiFrameTemplate && frames.length > 0 && !createFrameAtOrigin) {
    singleTargetFrame = [...frames].sort((a, b) => a.y - b.y || a.x - b.x)[0]!;
  }

  // 기존 단일 컷에 단일/무프레임 장면을 맞춰 넣는 경로
  if (singleTargetFrame) {
    const existing = collectStudioDecorRefs(singleTargetFrame, decor);
    const incoming = sceneIncomingForFrame(templateId, singleTargetFrame, false);
    const placed = incrementalPatchFromPlace(singleTargetFrame, existing, incoming);
    if (!placed) return { ok: false };

    decor = applyIncrementalDecor(decor, decorPatchFromResult(placed), createId);
    if (!assertSnapshotComposable(frames, decor)) return { ok: false };
    return { ok: true, snapshot: { frames, decor } };
  }

  // 새 컷(단일 또는 다중 컷)을 캔버스에 생성하는 경로
  const ox = canvasWidth > CANVAS_W ? Math.round((canvasWidth - CANVAS_W) / 2) : 0;
  let safeOriginY = Math.max(OFF_FRAME_MARGIN, Math.round(originY));

  if (rawZeroFrames.length === 0) {
    let frame = virtualInsertFrame(safeOriginY, canvasWidth);
    if (createFrameAtOrigin && frames.length > 0 && overlapsAnyFrame([frame], frames)) {
      const existingBottom = frames.reduce((bottom, f) => Math.max(bottom, f.y + f.height), 0);
      safeOriginY = Math.max(OFF_FRAME_MARGIN, Math.ceil(existingBottom + 40));
      frame = virtualInsertFrame(safeOriginY, canvasWidth);
    }
    virtualChecks.push(frame);
    if (createFrameAtOrigin || snapshot.frames.length === 0) {
      frames = [...frames, frame];
    }
    const existing = collectStudioDecorRefs(frame, decor);
    const incoming = sceneIncomingForFrame(templateId, frame, false);
    const placed = incrementalPatchFromPlace(frame, existing, incoming);
    if (!placed) return { ok: false };

    decor = applyIncrementalDecor(decor, decorPatchFromResult(placed), createId);
    if (!assertSnapshotComposable(frames, decor, virtualChecks)) return { ok: false };
    return { ok: true, snapshot: { frames, decor } };
  }

  // 새 컷(다중 컷 또는 createFrameAtOrigin 단일 컷)이 기존 컷과 겹치면 기존 컷 아래 여백으로 이동해 겹침을 방지한다.
  if ((isMultiFrameTemplate || createFrameAtOrigin) && frames.length > 0) {
    const previewFrames = scene
      .build(ox, safeOriginY)
      .filter((s): s is SceneSeedFrame => s.type === "frame")
      .map((seed) => clampFrameToCanvasWidth(frameFromSceneSeed(seed), canvasWidth));
    if (overlapsAnyFrame(previewFrames, frames)) {
      const existingBottom = frames.reduce((bottom, f) => Math.max(bottom, f.y + f.height), 0);
      safeOriginY = Math.max(OFF_FRAME_MARGIN, Math.ceil(existingBottom + 40));
    }
  }

  const raw = scene.build(ox, safeOriginY);
  const authoredFrames = raw
    .filter((s): s is SceneSeedFrame => s.type === "frame")
    .map(frameFromSceneSeed);
  const rawDecor = raw.filter((s) => s.type !== "frame");
  const { byFrame, orphans } = assignDecorToCreatedFrames(rawDecor, authoredFrames);
  const createdFrames = authoredFrames.map((frame) => clampFrameToCanvasWidth(frame, canvasWidth));

  for (let i = 0; i < createdFrames.length; i++) {
    const createdFrame = createdFrames[i]!;
    const frameDecor = byFrame[i]!;
    if (frameDecor.length === 0) continue;
    const fitted = seedsFitInsideFrame(frameDecor, createdFrame, 4)
      ? frameDecor
      : composeSceneIntoFrame(frameDecor, createdFrame);
    const existing = collectStudioDecorRefs(createdFrame, decor);
    const placed = incrementalPatchFromPlace(createdFrame, existing, sceneIncomingRefs(fitted));
    if (!placed) return { ok: false };
    decor = applyIncrementalDecor(decor, decorPatchFromResult(placed), createId);
  }

  if (orphans.length > 0) {
    const orphanBox = unionSeedBounds(orphans);
    if (!orphanBox) return { ok: false };
    const orphanPad = 20;
    const orphanX = Math.max(0, Math.min(OFF_FRAME_MARGIN, Math.floor(orphanBox.x - orphanPad)));
    const orphanY = Math.max(0, Math.floor(orphanBox.y - orphanPad));
    const orphanRight = Math.max(canvasWidth - OFF_FRAME_MARGIN, Math.ceil(orphanBox.x + orphanBox.w + orphanPad));
    const orphanVirtualFrame: PanelLayoutFrame = {
      x: orphanX,
      y: orphanY,
      width: Math.max(1, orphanRight - orphanX),
      height: Math.max(1, Math.ceil(orphanBox.y + orphanBox.h + orphanPad) - orphanY),
    };
    virtualChecks.push(orphanVirtualFrame);
    const existingOrphans = collectStudioDecorRefs(orphanVirtualFrame, decor).filter(
      (ref) => !createdFrames.some((created) => seedCenterInFrame(ref.seed, created))
    );
    const placedOrphans = incrementalPlaceInFrame(
      orphanVirtualFrame,
      existingOrphans,
      sceneIncomingRefs(orphans),
      { padding: 0 }
    );
    if (!placedOrphans.composable) return { ok: false };
    decor = applyIncrementalDecor(decor, decorPatchFromResult(placedOrphans), createId);
  }

  frames = [...frames, ...createdFrames];
  if (!assertSnapshotComposable(frames, decor, virtualChecks)) return { ok: false };

  return { ok: true, snapshot: { frames, decor } };
}

function mutateDialogue(
  snapshot: StudioCanvasSnapshot,
  script: string,
  createId: () => string,
  canvasWidth: number,
  startY = 80,
  targetFrame?: PanelLayoutFrame,
): MutateComipoResult {
  const trimmed = script.trim();
  if (!trimmed) return { ok: false };

  let frames = targetFrame ? [targetFrame] : [...snapshot.frames].sort((a, b) => a.y - b.y || a.x - b.x);
  let decor = snapshot.decor;
  let checkVirtual: PanelLayoutFrame | null = null;

  if (frames.length === 0) {
    const virtual = virtualDialogueFrame(startY, canvasWidth);
    checkVirtual = virtual;
    frames = [virtual];
  }

  const raw = composeDialogueIntoFrames(trimmed, frames, canvasWidth);
  if (raw.length === 0) return { ok: false };

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    const forFrame = raw.filter((_, idx) => idx % frames.length === i);
    if (forFrame.length === 0) continue;
    const existing = collectStudioDecorRefs(frame, decor);
    const placed = incrementalPatchFromPlace(frame, existing, dialogueIncomingRefs(forFrame));
    if (!placed) return { ok: false };
    decor = applyIncrementalDecor(decor, decorPatchFromResult(placed), createId);
  }

  const outFrames =
    snapshot.frames.length === 0 && checkVirtual ? [checkVirtual] : [...snapshot.frames];
  if (!assertSnapshotComposable(outFrames, decor)) return { ok: false };

  return { ok: true, snapshot: { frames: outFrames, decor } };
}

/**
 * addSceneTemplate / addDialogueBubbles 의 단일 shipped 진입점.
 * ok: false 이면 StudioPage 는 commit 하지 않는다.
 */
export function mutateComipoSnapshot(
  snapshot: StudioCanvasSnapshot,
  action: ComipoInsertAction,
  createId: () => string,
  canvasWidth = CANVAS_W
): MutateComipoResult {
  if (action.kind === "scene") {
    return mutateScene(
      snapshot,
      action.templateId,
      createId,
      canvasWidth,
      action.targetFrame,
      action.originY,
      action.createFrameAtOrigin
    );
  }
  return mutateDialogue(snapshot, action.script, createId, canvasWidth, action.startY, action.targetFrame);
}

/** 삽입 후 스냅샷이 프레임·가상 프레임 모두에서 쌍별 겹침 없는지(테스트·디버그). */
export function postInsertFramesComposable(
  frames: readonly PanelLayoutFrame[],
  decor: readonly StudioDecorElement[],
  virtualChecks: readonly PanelLayoutFrame[] = []
): boolean {
  return assertSnapshotComposable(frames, decor, virtualChecks);
}

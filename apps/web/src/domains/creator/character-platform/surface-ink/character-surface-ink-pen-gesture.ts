/**
 * 3D 펜선 펜 한 획(누르기 → 끌기 → 떼기)의 표본 모으기와 마무리(G03 D7 · D9). 포인터 이벤트 처리기와 문서 커밋은
 * 런타임 훅이 맡고, 이 모듈은 표면점 · 필압 · 대칭 획을 만든다.
 *
 * 가상 필압(D9): 필압이 없는 포인터(마우스 · 트랙패드 · 손가락)는 거리 솎기 전의 모든 포인터 이벤트로 화면 속도를
 * 재서 필압을 만들고, 획을 마칠 때 양끝을 줄인다. 필압을 주는 펜은 실제 값을 그대로 쓴다.
 */
import { mirrorCharacterSurfaceInkStroke } from "./character-surface-ink-mirror";
import { classifyCharacterSurfaceInkStrokeInScene } from "./character-surface-ink-part-classifier";
import {
  characterSurfaceAnchorFromIntersection,
  characterSurfaceAnchorPosition,
  characterSurfacePointerIntersection,
} from "./character-surface-ink-pointer";
import {
  applyCharacterInkEndTaper,
  characterInkUsesVirtualPressure,
  stepCharacterInkVirtualPressure,
} from "./character-surface-ink-pressure";

import type { CharacterSurfaceInkMirrorOutcome } from "./character-surface-ink-notices";
import type { CharacterInkPointerSample, CharacterInkPressureMode, CharacterInkVirtualPressureState } from "./character-surface-ink-pressure";
import type { CharacterSurfaceInkBvhRuntime } from "./character-surface-ink-bvh";
import type {
  CharacterSurfaceInkAnchor,
  CharacterSurfaceInkStroke,
  CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { Camera, Object3D, Scene } from "three";

/** 이웃 표면점 사이의 최소 거리(월드, 미터). 더 가까운 표본은 버린다. */
const SAMPLE_DISTANCE = 0.0025;
/** 한 획의 표면점 상한. */
const MAX_ANCHORS = 4_096;

type PartClassifierVrm = Parameters<typeof classifyCharacterSurfaceInkStrokeInScene>[2];

/** 펜이 표면을 찾는 장면. */
export interface CharacterSurfaceInkPenSurface {
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly camera: Camera;
  readonly modelRoot: Object3D | null;
  readonly modelKey: string;
}

export interface CharacterSurfaceInkPenGesture {
  readonly pointerId: number;
  /** 누를 때 고른 레이어. 떼는 순간 이 레이어에 저장한다. */
  readonly layerId: string;
  /** 누를 때 켜져 있던 좌우 대칭. */
  readonly symmetry: boolean;
  readonly meshId: string;
  readonly topologyRevision: string;
  /** 이 획에 가상 필압을 쓰는지(누르는 순간 한 번 정한다). */
  readonly virtualPressure: boolean;
  readonly anchors: CharacterSurfaceInkAnchor[];
  /** 남긴 표면점마다 그 순간의 화면 좌표(양끝 줄이기의 화면 거리). */
  readonly points: { readonly x: number; readonly y: number }[];
  pressure: CharacterInkVirtualPressureState | null;
}

export type CharacterSurfaceInkPenStep = "kept" | "skipped" | "topology-changed";

export type CharacterSurfaceInkPenOutcome =
  | { readonly kind: "too-short" }
  | { readonly kind: "no-id" }
  | {
    readonly kind: "ready";
    /** 한 번에(한 되돌리기 단계로) 저장할 획. 대칭이면 [원본, 대칭 획]. */
    readonly strokes: readonly CharacterSurfaceInkStroke[];
    readonly mirror: CharacterSurfaceInkMirrorOutcome;
    readonly anchorCount: number;
  };

export interface CharacterSurfaceInkPenFinishOptions {
  readonly scene: Scene;
  readonly modelRoot: Object3D | null;
  readonly modelKey: string;
  readonly vrm: PartClassifierVrm;
  readonly style: CharacterSurfaceInkStyle;
  /** 좌우 대칭이 켜져 있을 때 쓰는 BVH 런타임. 대칭이 켜져 있는데 null 이면 원본만 저장한다. */
  readonly runtime: CharacterSurfaceInkBvhRuntime | null;
  readonly nextId: () => string | null;
}

/**
 * 거리 솎기 전의 포인터 표본. 브라우저가 묶어 보낸 이벤트(`getCoalescedEvents`)가 있으면 그 하나하나를 쓴다 — 빠르게
 * 그을 때 속도가 더 정확해진다.
 */
function rawSamples(event: PointerEvent): readonly CharacterInkPointerSample[] {
  const coalesced = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
  const source: readonly PointerEvent[] = coalesced.length > 0 ? coalesced : [event];
  return source.map((item) => ({ x: item.clientX, y: item.clientY, timeStamp: item.timeStamp }));
}

/** 이 이벤트까지의 필압. 가상 필압이면 상태를 다음 표본으로 넘긴다. */
function advancePressure(gesture: Pick<CharacterSurfaceInkPenGesture, "virtualPressure" | "pressure">, event: PointerEvent): {
  readonly pressure: number;
  readonly state: CharacterInkVirtualPressureState | null;
} {
  if (!gesture.virtualPressure) return { pressure: event.pressure, state: null };
  let state = gesture.pressure;
  let pressure = state?.pressure ?? event.pressure;
  for (const sample of rawSamples(event)) {
    const step = stepCharacterInkVirtualPressure(state, sample);
    state = step.state;
    pressure = step.pressure;
  }
  return { pressure, state };
}

function anchorAt(event: PointerEvent, surface: CharacterSurfaceInkPenSurface, pressure: number): CharacterSurfaceInkAnchor | null {
  const hit = characterSurfacePointerIntersection(event, surface.canvas, surface.scene, surface.camera, surface.modelRoot);
  return hit ? characterSurfaceAnchorFromIntersection(hit, surface.modelKey, pressure) : null;
}

/** 누르는 순간. 캐릭터 표면을 찾지 못하면 null(카메라 조작에 이벤트를 넘긴다). */
export function beginCharacterSurfaceInkPen(
  event: PointerEvent,
  surface: CharacterSurfaceInkPenSurface,
  options: { readonly layerId: string; readonly symmetry: boolean; readonly pressureMode: CharacterInkPressureMode },
): CharacterSurfaceInkPenGesture | null {
  const virtualPressure = characterInkUsesVirtualPressure(options.pressureMode, event);
  const { pressure, state } = advancePressure({ virtualPressure, pressure: null }, event);
  const anchor = anchorAt(event, surface, pressure);
  if (!anchor) return null;
  return {
    pointerId: event.pointerId,
    layerId: options.layerId,
    symmetry: options.symmetry,
    meshId: anchor.meshAssetId,
    topologyRevision: anchor.topologyRevision,
    virtualPressure,
    anchors: [anchor],
    points: [{ x: event.clientX, y: event.clientY }],
    pressure: state,
  };
}

/** 끄는 동안 표본 하나. 같은 메시 위에서 충분히 움직였을 때만 표면점을 남긴다. */
export function extendCharacterSurfaceInkPen(
  gesture: CharacterSurfaceInkPenGesture,
  event: PointerEvent,
  surface: CharacterSurfaceInkPenSurface,
): CharacterSurfaceInkPenStep {
  // 필압 속도는 솎기 전에 잰다 — 버리는 표본의 움직임도 속도에 들어간다.
  const { pressure, state } = advancePressure(gesture, event);
  gesture.pressure = state;
  const anchor = anchorAt(event, surface, pressure);
  if (!anchor || anchor.meshAssetId !== gesture.meshId) return "skipped";
  if (anchor.topologyRevision !== gesture.topologyRevision) return "topology-changed";
  const previous = gesture.anchors.at(-1);
  if (previous) {
    const previousPosition = characterSurfaceAnchorPosition(previous, surface.scene);
    const nextPosition = characterSurfaceAnchorPosition(anchor, surface.scene);
    if (previousPosition && nextPosition && previousPosition.distanceTo(nextPosition) < SAMPLE_DISTANCE) return "skipped";
  }
  if (gesture.anchors.length >= MAX_ANCHORS) return "skipped";
  gesture.anchors.push(anchor);
  gesture.points.push({ x: event.clientX, y: event.clientY });
  return "kept";
}

/**
 * 떼는 순간. 표면점 · 필압을 마무리하고 저장할 획을 만든다(대칭이면 짝 식별자를 함께 단 두 획). 문서는 바꾸지 않는다.
 * 식별자는 원본 → 짝 → 대칭 획 순서로 만들고, 하나라도 못 만들면 아무것도 저장하지 않는다.
 */
export function completeCharacterSurfaceInkPen(
  gesture: CharacterSurfaceInkPenGesture,
  options: CharacterSurfaceInkPenFinishOptions,
): CharacterSurfaceInkPenOutcome {
  if (gesture.anchors.length < 2) return { kind: "too-short" };
  const strokeId = options.nextId();
  if (!strokeId) return { kind: "no-id" };
  // 가상 필압 양끝 줄이기는 짧은 기본 구간(화면 28 px, 바닥 0.25)만 쓴다. 스타일의 시작 · 끝 테이퍼가 리본에 한 번
  // 더 곱해지므로 구간을 길게 잡으면 끝이 지나치게 가늘어진다.
  const anchors = gesture.virtualPressure ? applyCharacterInkEndTaper(gesture.anchors, gesture.points) : gesture.anchors;
  const classify = (stroke: Pick<CharacterSurfaceInkStroke, "meshAssetId" | "anchors">) =>
    classifyCharacterSurfaceInkStrokeInScene(stroke, options.scene, options.vrm);
  const partScope = classify({ meshAssetId: gesture.meshId, anchors });
  const stroke: CharacterSurfaceInkStroke = Object.freeze({
    strokeId,
    meshAssetId: gesture.meshId,
    topologyRevision: gesture.topologyRevision,
    anchors: Object.freeze([...anchors]),
    style: Object.freeze({ ...options.style }),
    status: "valid",
    ...(partScope ? { partScope } : {}),
  });
  const anchorCount = stroke.anchors.length;
  if (!gesture.symmetry) return { kind: "ready", strokes: Object.freeze([stroke]), mirror: "none", anchorCount };
  if (!options.runtime) return { kind: "ready", strokes: Object.freeze([stroke]), mirror: "unavailable", anchorCount };
  const pairId = options.nextId();
  const mirrorId = pairId ? options.nextId() : null;
  if (!pairId || !mirrorId) return { kind: "no-id" };
  const result = mirrorCharacterSurfaceInkStroke(stroke, {
    scene: options.scene,
    modelRoot: options.modelRoot,
    modelKey: options.modelKey,
    runtime: options.runtime,
    strokeId: mirrorId,
    pairId,
    classify,
  });
  if (result.kind === "skipped") return { kind: "ready", strokes: Object.freeze([stroke]), mirror: result.reason, anchorCount };
  return {
    kind: "ready",
    strokes: Object.freeze([Object.freeze({ ...stroke, pairId }), result.stroke]),
    mirror: result.kind,
    anchorCount,
  };
}

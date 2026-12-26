/**
 * 3D 펜선 뷰포트 포인터 입력(G03). 그리기 모드가 켜져 있는 동안 캔버스에 캡처 단계 포인터 처리기를 달고, 고른 도구로
 * 펜 한 획 또는 지우개 한 번을 처리한다. 어느 쪽이든 떼는 순간 문서 커밋은 한 번이다(되돌리기 한 단계).
 * 떼기 없이 끝나는 경우(취소 · 포인터 캡처를 잃음 · 누른 채로 도구를 바꿈 · 둘째 손가락이 닿음 · 그리기 종료 · 모델
 * 바뀜)는 커밋하지 않고, 지우개 미리보기로 숨긴 리본을 모두 되돌린다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { characterCameraContacts } from "../sculpt-workspace/character-camera-contacts";
import { admitCharacterViewportContact, consumeCharacterViewportContact as consume } from "../sculpt-workspace/character-viewport-contacts";

import { characterSurfaceInkBvhLoader } from "./character-surface-ink-bvh";
import { beginCharacterSurfaceInkErase } from "./character-surface-ink-erase-gesture";
import { createCharacterSurfaceInkEraseCache } from "./character-surface-ink-erase-hit";
import { createCharacterSurfaceInkId } from "./character-surface-ink-ids";
import {
  addCharacterSurfaceInkStrokesToLayer,
  characterSurfaceInkLayerEditBlock,
  characterSurfaceInkStrokeAddBlock,
} from "./character-surface-ink-layers";
import { characterSurfaceInkNotices as notices } from "./character-surface-ink-notices";
import {
  beginCharacterSurfaceInkPen,
  completeCharacterSurfaceInkPen,
  extendCharacterSurfaceInkPen,
} from "./character-surface-ink-pen-gesture";

import type { CharacterSurfaceInkBvhRuntime } from "./character-surface-ink-bvh";
import type { CharacterSurfaceInkEraseMode } from "./character-surface-ink-erase";
import type { CharacterSurfaceInkEraseGesture } from "./character-surface-ink-erase-gesture";
import type { CharacterSurfaceInkEraseCache } from "./character-surface-ink-erase-hit";
import type { CharacterSurfaceInkPenGesture, CharacterSurfaceInkPenOutcome, CharacterSurfaceInkPenSurface } from "./character-surface-ink-pen-gesture";
import type { CharacterInkPressureMode } from "./character-surface-ink-pressure";
import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { RefObject } from "react";
import type { Object3D } from "three";

export type CharacterSurfaceInkTool = "pen" | "eraser";

/** 누르는 순간 읽는 도구 설정. */
export interface CharacterSurfaceInkCanvasTools {
  readonly tool: CharacterSurfaceInkTool;
  readonly eraseMode: CharacterSurfaceInkEraseMode;
  readonly eraseRadiusPx: number;
  readonly symmetry: boolean;
  readonly pressureMode: CharacterInkPressureMode;
  /** 활성 레이어. */
  readonly layerId: string;
}

export interface CharacterSurfaceInkCanvasInputOptions {
  readonly active: boolean;
  readonly editable: boolean;
  /** 고른 도구. 누른 채로 다른 도구로 바꾸면(단축키 등) 하던 획 · 지우기를 취소한다. */
  readonly tool: CharacterSurfaceInkTool;
  readonly h: StudioVrmPoserHost;
  readonly modelKey: string;
  /** 같은 모델의 다른 원고로 전환해도 입력을 시작한 저작 문서만 수정한다. */
  readonly readAuthoringSnapshot?: () => { readonly document: object };
  readonly documentRef: RefObject<CharacterSurfaceInkDocument>;
  readonly styleRef: RefObject<CharacterSurfaceInkStyle>;
  readonly toolsRef: RefObject<CharacterSurfaceInkCanvasTools>;
  /** 지금 그려진 펜선 그룹(지우개 미리보기가 리본을 숨긴다). */
  readonly inkGroupRef: RefObject<Object3D | null>;
  readonly commitDocument: (next: CharacterSurfaceInkDocument) => boolean;
  readonly notify: (notice: string | null) => void;
  readonly deactivate: () => void;
}

type CanvasGesture =
  | { readonly kind: "pen"; readonly gesture: CharacterSurfaceInkPenGesture }
  | { readonly kind: "erase"; readonly gesture: CharacterSurfaceInkEraseGesture; readonly mode: CharacterSurfaceInkEraseMode };

function penSavedNotice(outcome: Extract<CharacterSurfaceInkPenOutcome, { kind: "ready" }>): string {
  if (outcome.mirror === "mirrored") return notices.mirrored(outcome.anchorCount);
  if (outcome.mirror === "none") return notices.saved(outcome.anchorCount);
  return notices.mirror(outcome.mirror);
}

export function useCharacterSurfaceInkCanvasInput({
  active,
  editable,
  tool,
  h,
  modelKey,
  readAuthoringSnapshot,
  documentRef,
  styleRef,
  toolsRef,
  inkGroupRef,
  commitDocument,
  notify,
  deactivate,
}: CharacterSurfaceInkCanvasInputOptions) {
  const eraseCacheRef = useRef<CharacterSurfaceInkEraseCache | null>(null);
  const [inProgress, setInProgress] = useState(false);
  const cancelRef = useRef<((nextTool?: CharacterSurfaceInkTool) => boolean) | null>(null);
  const cancelInput = useCallback(() => cancelRef.current?.() ?? false, []);

  // 지우개 판정 사본은 모델마다 따로다. 모델이 바뀌거나 화면을 떠나면 버린다.
  useEffect(() => () => {
    eraseCacheRef.current?.dispose();
    eraseCacheRef.current = null;
  }, [modelKey]);

  useLayoutEffect(() => {
    if (!active || !editable) return;
    const capture = h.captureRef?.current;
    const canvas = capture?.gl?.domElement;
    const scene = capture?.scene;
    const camera = capture?.camera;
    if (!canvas || !scene || !camera) {
      notify(notices.sceneMissing());
      deactivate();
      return;
    }
    const modelRoot = h.vrm?.scene ?? null;
    const surface: CharacterSurfaceInkPenSurface = { canvas, scene, camera, modelRoot, modelKey };
    const invalidate = () => h.texturePaintInvalidateRef?.current?.();
    let current: CanvasGesture | null = null;
    let waiting: { gesture: CharacterSurfaceInkPenGesture; style: CharacterSurfaceInkStyle }[] = [];
    const readDocument = () => readAuthoringSnapshot?.().document ?? documentRef.current;
    let base: object | null = null;
    /** 진행 중인 획 · 지우기의 마지막 포인터 이벤트. */
    let latest: PointerEvent | null = null;
    let disposed = false;
    const updateProgress = () => {
      const busy = current !== null || waiting.length > 0;
      if (!current) latest = null;
      if (!busy) base = null;
      setInProgress(busy);
    };

    const release = (pointerId: number) => {
      try { canvas.releasePointerCapture?.(pointerId); } catch { /* 이미 풀린 캡처 */ }
    };

    const commitPen = (outcome: CharacterSurfaceInkPenOutcome, layerId: string) => {
      if (outcome.kind === "too-short") { notify(notices.tooShort()); return; }
      if (outcome.kind === "no-id") { notify(notices.idUnavailable()); return; }
      const document = documentRef.current;
      const block = characterSurfaceInkStrokeAddBlock(document, layerId, outcome.strokes);
      if (block) { notify(notices.strokeBlocked(block)); return; }
      try {
        if (commitDocument(addCharacterSurfaceInkStrokesToLayer(document, layerId, outcome.strokes))) notify(penSavedNotice(outcome));
      } catch (error) {
        notify(error instanceof Error ? error.message : notices.saveFailed());
      }
    };

    const completePen = (gesture: CharacterSurfaceInkPenGesture, runtime: CharacterSurfaceInkBvhRuntime | null, style = styleRef.current) => {
      commitPen(completeCharacterSurfaceInkPen(gesture, {
        scene,
        modelRoot,
        modelKey,
        vrm: h.vrm,
        style,
        runtime,
        nextId: () => createCharacterSurfaceInkId("ink"),
      }), gesture.layerId);
    };

    const finishPen = (gesture: CharacterSurfaceInkPenGesture) => {
      if (gesture.anchors.length < 2) { notify(notices.tooShort()); return; }
      if (!waiting.length && !gesture.symmetry) { completePen(gesture, null); return; }
      const runtime = characterSurfaceInkBvhLoader.peek();
      if (!waiting.length && runtime) { completePen(gesture, runtime); return; }
      // 대칭 계산을 기다리는 동안 다음 획도 순서대로 보관한다. 취소한 마지막 획은 뒤늦게 저장하지 않는다.
      const batch = waiting;
      batch.push({ gesture, style: styleRef.current });
      notify(notices.mirrorLoading());
      if (batch.length > 1) return;
      const settle = (loaded: CharacterSurfaceInkBvhRuntime | null) => {
        if (disposed || waiting !== batch) return;
        waiting = [];
        if (readDocument() === base) {
          for (const item of batch) completePen(item.gesture, loaded, item.style);
          // 먼저 뗀 획의 저장으로 바뀐 문서는 이어서 긋는 획의 유효한 시작점이다.
          base = readDocument();
        } else notify(notices.cancelled());
        updateProgress();
      };
      void characterSurfaceInkBvhLoader.load().then(settle, () => settle(null));
    };

    const finishErase = (gesture: CharacterSurfaceInkEraseGesture, mode: CharacterSurfaceInkEraseMode) => {
      const result = gesture.finish(documentRef.current, mode, () => createCharacterSurfaceInkId("ink"));
      invalidate();
      if (result.aborted) { notify(notices.eraseAborted(result.aborted)); return; }
      if (result.document === documentRef.current) { notify(notices.eraseNothing()); return; }
      try {
        if (commitDocument(result.document)) notify(notices.erased(result));
      } catch (error) {
        notify(error instanceof Error ? error.message : notices.saveFailed());
      }
    };

    const eraseCache = (runtime: CharacterSurfaceInkBvhRuntime): CharacterSurfaceInkEraseCache => {
      const cached = eraseCacheRef.current;
      if (cached && cached.runtime === runtime) return cached;
      cached?.dispose();
      const created = createCharacterSurfaceInkEraseCache(runtime);
      eraseCacheRef.current = created;
      return created;
    };

    const beginErase = (event: PointerEvent, tools: CharacterSurfaceInkCanvasTools): CanvasGesture | null => {
      const runtime = characterSurfaceInkBvhLoader.peek();
      if (!runtime) {
        notify(notices.eraserLoading());
        void characterSurfaceInkBvhLoader.load().catch(() => { if (!disposed) notify(notices.eraserUnavailable()); });
        return null;
      }
      const gesture = beginCharacterSurfaceInkErase(event.pointerId, {
        cache: eraseCache(runtime),
        scene,
        camera,
        modelRoot,
        modelKey,
        generation: h.captureSceneGeneration,
        document: documentRef.current,
        layerId: tools.layerId,
        radiusPx: tools.eraseRadiusPx,
        mirrorPairs: tools.symmetry,
        group: () => inkGroupRef.current,
      });
      const first = gesture?.sample(event, canvas.getBoundingClientRect());
      if (!gesture || !first?.touched) {
        // 캐릭터 밖에서 누른 것은 카메라 조작에 넘긴다(펜과 같은 규칙).
        gesture?.cancel();
        notify(notices.eraseNoSurface());
        return null;
      }
      if (first.previewChanged) invalidate();
      notify(tools.eraseMode === "partial" ? notices.erasingPartial() : notices.erasing());
      return { kind: "erase", gesture, mode: tools.eraseMode };
    };

    const beginPen = (event: PointerEvent, tools: CharacterSurfaceInkCanvasTools): CanvasGesture | null => {
      const gesture = beginCharacterSurfaceInkPen(event, surface, tools);
      notify(gesture ? notices.drawing() : notices.noSurface());
      return gesture ? { kind: "pen", gesture } : null;
    };

    /** 떼기 없이 끝낸다 — 커밋하지 않고, 지우개 미리보기로 숨긴 리본을 되돌린다. */
    const cancelGesture = (gesture: CanvasGesture, notice = gesture.kind === "erase" ? notices.eraseCancelled() : notices.cancelled()) => {
      if (gesture.kind === "erase") {
        gesture.gesture.cancel();
        invalidate();
      }
      notify(notice);
    };

    /** 획 · 지우기를 시작한다. 막힌 레이어거나 캐릭터 밖이면 가로채지 않는다 — 그 접촉은 카메라가 받는다. */
    const start = (event: PointerEvent) => {
      if (waiting.length && readDocument() !== base) {
        waiting.length = 0;
        waiting = [];
        updateProgress();
      }
      const tools = toolsRef.current;
      const block = characterSurfaceInkLayerEditBlock(documentRef.current, tools.layerId);
      if (block) {
        notify(notices.blocked(block, tools.tool === "eraser" ? "erase" : "draw"));
        return;
      }
      const next = tools.tool === "eraser" ? beginErase(event, tools) : beginPen(event, tools);
      if (!next) return;
      consume(event);
      canvas.setPointerCapture?.(event.pointerId);
      base = readDocument();
      current = next;
      latest = event;
      updateProgress();
      // 펜으로 긋는 동안 배경에 먼저 댄 손바닥이 화면을 돌리지 않게 한다.
      characterCameraContacts(canvas)?.release();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const gesture = current;
      const plan = admitCharacterViewportContact(canvas, gesture && latest, event);
      if (gesture && plan === "hand-over") {
        // 캡처는 풀지 않는다 — 첫 손가락도 캔버스에 묶인 채로 카메라가 이어받는다.
        current = null;
        cancelGesture(gesture, gesture.kind === "erase" ? notices.eraseSecondFinger() : notices.secondFinger());
        updateProgress();
      } else if (gesture && plan === "take-over") {
        current = null;
        release(gesture.gesture.pointerId);
        cancelGesture(gesture);
        updateProgress();
      }
      if (plan === "start" || plan === "take-over") start(event);
    };

    const onPointerMove = (event: PointerEvent) => {
      const gesture = current;
      if (!gesture || gesture.gesture.pointerId !== event.pointerId) return;
      latest = event;
      consume(event);
      if (gesture.kind === "erase") {
        if (gesture.gesture.sample(event, canvas.getBoundingClientRect()).previewChanged) invalidate();
        return;
      }
      if (extendCharacterSurfaceInkPen(gesture.gesture, event, surface) === "topology-changed") {
        current = null;
        release(event.pointerId);
        notify(notices.topologyChanged());
        updateProgress();
      }
    };

    const end = (event: PointerEvent, cancelled: boolean) => {
      const gesture = current;
      if (!gesture || gesture.gesture.pointerId !== event.pointerId) return;
      consume(event);
      current = null;
      release(event.pointerId);
      if (cancelled || readDocument() !== base) cancelGesture(gesture);
      else if (gesture.kind === "erase") finishErase(gesture.gesture, gesture.mode);
      else finishPen(gesture.gesture);
      updateProgress();
    };

    cancelRef.current = (nextTool) => {
      const gesture = current;
      if (gesture) {
        if (nextTool && (gesture.kind === "erase") === (nextTool === "eraser")) return false;
        current = null;
        release(gesture.gesture.pointerId);
        cancelGesture(gesture);
      } else {
        if (nextTool || !waiting.pop()) return false;
        if (!waiting.length) waiting = [];
        notify(notices.cancelled());
      }
      updateProgress();
      return true;
    };

    const onPointerUp = (event: PointerEvent) => end(event, false);
    const onPointerCancel = (event: PointerEvent) => end(event, true);
    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onPointerMove, true);
    canvas.addEventListener("pointerup", onPointerUp, true);
    canvas.addEventListener("pointercancel", onPointerCancel, true);
    // 캡처를 잃으면(다른 요소가 캡처를 가져가거나 창이 포커스를 잃는 등) 떼기가 오지 않을 수 있어 취소로 끝낸다. 정상으로
    // 뗀 뒤 브라우저가 보내는 캡처 해제는 이미 끝난 획이라 아무것도 하지 않는다.
    canvas.addEventListener("lostpointercapture", onPointerCancel, true);
    return () => {
      disposed = true;
      cancelRef.current = null;
      if (waiting.length) notify(notices.cancelled());
      waiting.length = 0;
      setInProgress(false);
      const gesture = current;
      current = null;
      if (gesture) {
        const pointerId = gesture.gesture.pointerId;
        if (canvas.hasPointerCapture?.(pointerId)) canvas.releasePointerCapture(pointerId);
        if (gesture.kind === "erase") {
          gesture.gesture.cancel();
          invalidate();
        }
      }
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointermove", onPointerMove, true);
      canvas.removeEventListener("pointerup", onPointerUp, true);
      canvas.removeEventListener("pointercancel", onPointerCancel, true);
      canvas.removeEventListener("lostpointercapture", onPointerCancel, true);
    };
  }, [active, commitDocument, deactivate, documentRef, editable, h.captureRef, h.captureSceneGeneration, h.texturePaintInvalidateRef, h.vrm, inkGroupRef, modelKey, notify, readAuthoringSnapshot, styleRef, toolsRef]);

  // 누른 채로 도구를 바꾸면(B · E 단축키, 다른 손가락으로 누른 도구 단추) 하던 획 · 지우기를 바로 취소한다 — 숨긴 리본이
  // 곧장 다시 보이고, 떼도 커밋하지 않는다. 처리기를 다는 효과보다 뒤에 둬서 같은 커밋에서 다시 단 처리기를 쓴다.
  useLayoutEffect(() => { cancelRef.current?.(tool); }, [tool]);
  return { cancelInput, inProgress };
}

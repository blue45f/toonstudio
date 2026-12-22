/**
 * 3D 펜선 뷰포트 포인터 입력(G03). 그리기 모드가 켜져 있는 동안 캔버스에 캡처 단계 포인터 처리기를 달고, 고른 도구로
 * 펜 한 획 또는 지우개 한 번을 처리한다. 어느 쪽이든 떼는 순간 문서 커밋은 한 번이다(되돌리기 한 단계).
 * 떼기 없이 끝나는 경우(취소 · 포인터 캡처를 잃음 · 누른 채로 도구를 바꿈 · 둘째 손가락이 닿음 · 그리기 종료 · 모델
 * 바뀜)는 커밋하지 않고, 지우개 미리보기로 숨긴 리본을 모두 되돌린다.
 */
import { useEffect, useRef } from "react";

import { characterSurfaceInkBvhLoader } from "./character-surface-ink-bvh";
import { notifyCharacterCameraTouch, planCharacterSurfaceInkContact } from "./character-surface-ink-contacts";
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

function consume(event: PointerEvent): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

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
  documentRef,
  styleRef,
  toolsRef,
  inkGroupRef,
  commitDocument,
  notify,
  deactivate,
}: CharacterSurfaceInkCanvasInputOptions): void {
  const eraseCacheRef = useRef<CharacterSurfaceInkEraseCache | null>(null);
  /** 진행 중인 획 · 지우기가 고른 도구와 다르면 취소한다(포인터 처리기가 달려 있는 동안만 있다). */
  const abortMismatchRef = useRef<((tool: CharacterSurfaceInkTool) => void) | null>(null);

  // 지우개 판정 사본은 모델마다 따로다. 모델이 바뀌거나 화면을 떠나면 버린다.
  useEffect(() => () => {
    eraseCacheRef.current?.dispose();
    eraseCacheRef.current = null;
  }, [modelKey]);

  useEffect(() => {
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
    /** 진행 중인 획 · 지우기의 마지막 포인터 이벤트. */
    let latest: PointerEvent | null = null;
    /** 카메라에 넘긴 채 아직 닿아 있는 손가락. */
    const cameraTouches = new Set<number>();
    /** 카메라 조작기에 접촉을 알리는 중. 우리가 보낸 이벤트는 펜선이 다시 받지 않는다. */
    let notifyingCamera = false;
    let disposed = false;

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

    const completePen = (gesture: CharacterSurfaceInkPenGesture, runtime: CharacterSurfaceInkBvhRuntime | null) => {
      commitPen(completeCharacterSurfaceInkPen(gesture, {
        scene,
        modelRoot,
        modelKey,
        vrm: h.vrm,
        style: styleRef.current,
        runtime,
        nextId: () => createCharacterSurfaceInkId("ink"),
      }), gesture.layerId);
    };

    const finishPen = (gesture: CharacterSurfaceInkPenGesture) => {
      if (gesture.anchors.length < 2) { notify(notices.tooShort()); return; }
      if (!gesture.symmetry) { completePen(gesture, null); return; }
      const runtime = characterSurfaceInkBvhLoader.peek();
      if (runtime) { completePen(gesture, runtime); return; }
      // 대칭을 켤 때 런타임을 미리 불러 두므로 여기까지 오는 일은 드물다. 불러오는 동안 그리기를 끝내거나 장면 · 모델이
      // 바뀌면 지난 처리기로는 커밋하지 않는다(편집 가능 여부 · 문서가 달라졌을 수 있다) — 획을 버렸다고 알린다.
      notify(notices.mirrorLoading());
      const settle = (loaded: CharacterSurfaceInkBvhRuntime | null) => {
        if (disposed) notify(notices.cancelled());
        else completePen(gesture, loaded);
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

    const notifyCamera = (type: "pointerdown" | "pointercancel", pointerId: number, at: PointerEvent) => {
      notifyingCamera = true;
      try { notifyCharacterCameraTouch(canvas, type, pointerId, at); } finally { notifyingCamera = false; }
    };

    /** 획 · 지우기를 시작한다. 막힌 레이어거나 캐릭터 밖이면 false — 그 접촉은 카메라가 받는다. */
    const start = (event: PointerEvent): boolean => {
      const tools = toolsRef.current;
      const block = characterSurfaceInkLayerEditBlock(documentRef.current, tools.layerId);
      if (block) {
        notify(notices.blocked(block, tools.tool === "eraser" ? "erase" : "draw"));
        return false;
      }
      const next = tools.tool === "eraser" ? beginErase(event, tools) : beginPen(event, tools);
      if (!next) return false;
      consume(event);
      canvas.setPointerCapture?.(event.pointerId);
      current = next;
      latest = event;
      if (event.pointerType === "touch") return true;
      // 펜으로 긋는 동안 배경에 먼저 댄 손바닥이 화면을 돌리지 않게, 카메라가 쥔 손가락을 거둔다.
      for (const pointerId of cameraTouches) notifyCamera("pointercancel", pointerId, event);
      cameraTouches.clear();
      return true;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (notifyingCamera || event.button !== 0) return;
      const touch = event.pointerType === "touch";
      // 첫 손가락이 새로 닿았으면 앞선 손가락은 모두 떨어졌다 — 떼기를 놓친 기록이 남아 그리기를 막지 않게 비운다.
      if (touch && event.isPrimary) cameraTouches.clear();
      const gesture = current;
      const plan = planCharacterSurfaceInkContact(gesture && latest, event, cameraTouches);
      if (plan === "ignore") { consume(event); return; }
      if (gesture && latest && plan === "hand-over") {
        // 캡처는 풀지 않는다 — 첫 손가락도 캔버스에 묶인 채로 카메라가 이어받는다.
        current = null;
        cancelGesture(gesture, gesture.kind === "erase" ? notices.eraseSecondFinger() : notices.secondFinger());
        cameraTouches.add(latest.pointerId);
        notifyCamera("pointerdown", latest.pointerId, latest);
      } else if (gesture && plan === "take-over") {
        current = null;
        release(gesture.gesture.pointerId);
        cancelGesture(gesture);
      }
      if ((plan === "start" || plan === "take-over") && start(event)) return;
      if (touch) cameraTouches.add(event.pointerId);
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
      }
    };

    const end = (event: PointerEvent, cancelled: boolean) => {
      const gesture = current;
      if (!gesture || gesture.gesture.pointerId !== event.pointerId) return;
      consume(event);
      current = null;
      release(event.pointerId);
      if (cancelled) cancelGesture(gesture);
      else if (gesture.kind === "erase") finishErase(gesture.gesture, gesture.mode);
      else finishPen(gesture.gesture);
    };

    abortMismatchRef.current = (nextTool) => {
      const gesture = current;
      if (!gesture || (gesture.kind === "erase") === (nextTool === "eraser")) return;
      current = null;
      release(gesture.gesture.pointerId);
      cancelGesture(gesture);
    };

    const onPointerUp = (event: PointerEvent) => { cameraTouches.delete(event.pointerId); end(event, false); };
    const onPointerCancel = (event: PointerEvent) => { cameraTouches.delete(event.pointerId); end(event, true); };
    const onLostCapture = (event: PointerEvent) => end(event, true);
    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onPointerMove, true);
    canvas.addEventListener("pointerup", onPointerUp, true);
    canvas.addEventListener("pointercancel", onPointerCancel, true);
    // 캡처를 잃으면(다른 요소가 캡처를 가져가거나 창이 포커스를 잃는 등) 떼기가 오지 않을 수 있어 취소로 끝낸다. 정상으로
    // 뗀 뒤 브라우저가 보내는 캡처 해제는 이미 끝난 획이라 아무것도 하지 않는다.
    canvas.addEventListener("lostpointercapture", onLostCapture, true);
    return () => {
      disposed = true;
      abortMismatchRef.current = null;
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
      canvas.removeEventListener("lostpointercapture", onLostCapture, true);
    };
  }, [active, commitDocument, deactivate, documentRef, editable, h.captureRef, h.captureSceneGeneration, h.texturePaintInvalidateRef, h.vrm, inkGroupRef, modelKey, notify, styleRef, toolsRef]);

  // 누른 채로 도구를 바꾸면(B · E 단축키, 다른 손가락으로 누른 도구 단추) 하던 획 · 지우기를 바로 취소한다 — 숨긴 리본이
  // 곧장 다시 보이고, 떼도 커밋하지 않는다. 처리기를 다는 효과보다 뒤에 둬서 같은 커밋에서 다시 단 처리기를 쓴다.
  useEffect(() => { abortMismatchRef.current?.(tool); }, [tool]);
}

// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Euler, Group, Object3D, Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
  resetStudioSpatialPoseBridgeForTests,
  STUDIO_SPATIAL_POSE_THROTTLE_MS,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import { computeStudioSpatialEntityTag16 } from "../live/studio-live-spatial-pose-interpolator";
import { gizmoDragSpaceIds } from "./studio-bg3d-scene-object-preview";
import { calculateStudioBg3dThreeWorldDeltaTransform } from "./studio-bg3d-three-hierarchy";
import sceneGraphSource from "./StudioBg3dEditorSceneGraph.tsx?raw";
import {
  computeStudioBg3dSceneObjectTag16,
  publishLocalStudioBg3dSceneObjectGizmoPose,
  publishLocalStudioBg3dSelectedSceneObjectGizmoPoses,
  STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS,
  StudioBg3dGizmoDragCleanup,
  type StudioBg3dCanonicalSceneEntityTransform,
  useStudioBg3dLiveSceneObjectGizmoSync,
} from "./useStudioBg3dLiveSceneObjectGizmoSync";

function createManualRafHarness(initialMs = 1_000) {
  let nowMs = initialMs;
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  const cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
    pending.delete(id);
  });
  return {
    get nowMs() { return nowMs; },
    setNowMs(next: number) { nowMs = next; },
    get pendingCount() { return pending.size; },
    rafSpy,
    cafSpy,
    advanceFrame(dtMs: number) {
      nowMs += dtMs;
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) cb(nowMs);
    },
    restore() {
      nowSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

const ID_Q = { x: 0, y: 0, z: 0, w: 1 } as const;
const qObj = (q: Quaternion) => ({ x: q.x, y: q.y, z: q.z, w: q.w });

function receiveObject(id: string, sequence: number, x: number) {
  act(() => dispatchRemoteStudioSpatialPose({
    kind: "gizmo-transform", actorId: 50, sequence, position: { x, y: 0, z: 0 },
    quaternion: ID_Q, scalarParam: computeStudioBg3dSceneObjectTag16(id),
  }));
}

function mountObjectPreviews() {
  const chair = new Group(), box = new Group();
  chair.position.x = 1;
  chair.rotation.y = 0.5;
  box.position.x = -1;
  const objects = new Map<string, Object3D>([["chair", chair], ["box", box]]);
  const dragging = new Set<string>();
  const invalidate = vi.fn();
  const initialProps: StudioBg3dCanonicalSceneEntityTransform[] = [
    { id: "chair", position: [1, 0, 0], rotation: [0, 0.5, 0] },
    { id: "box", position: [-1, 0, 0], rotation: [0, 0, 0] },
  ];
  const hook = renderHook((canonicalEntities: StudioBg3dCanonicalSceneEntityTransform[]) =>
    useStudioBg3dLiveSceneObjectGizmoSync({
      primitiveObjectsRef: { current: objects }, draggingEntityIdsRef: { current: dragging },
      canonicalEntities, invalidate, enabled: true,
    }), { initialProps });
  return { ...hook, chair, box, objects, dragging, invalidate };
}

afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("useStudioBg3dLiveSceneObjectGizmoSync", () => {
  it("상위 개체의 원격 미리보기가 만료돼도 다른 선택과 함께 움직인 자식은 실제 이동량만 반영한다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { chair, box, dragging, result, unmount } = mountObjectPreviews();
    try {
      const child = new Group(), parent = new Group();
      box.add(parent);
      parent.add(child);
      child.position.x = 1;
      const selection = new Set(["chair", "child"]);
      const parents = new Map([["child", "parent"], ["parent", "box"]]);
      const protectedIds = gizmoDragSpaceIds("chair", selection, parents);

      receiveObject("box", 1, 5);
      expect(box.position.x).toBe(5);
      act(() => result.current.cancelAndRestoreEntities(protectedIds));
      protectedIds.forEach(id => dragging.add(id));
      chair.updateWorldMatrix(true, false);
      child.updateWorldMatrix(true, false);
      const driver = chair.matrixWorld.clone();
      const target = child.matrixWorld.clone();
      expect(box.position.x).toBe(-1);
      expect(selection).toEqual(new Set(["chair", "child"]));

      receiveObject("box", 2, 9);
      expect(box.position.x).toBe(-1);
      act(() => { vi.advanceTimersByTime(2_100); });
      chair.position.x += 1;
      chair.updateWorldMatrix(true, false);
      parent.updateWorldMatrix(true, false);
      const moved = calculateStudioBg3dThreeWorldDeltaTransform({
        initialDriverWorldMatrix: driver, currentDriverWorldMatrix: chair.matrixWorld,
        initialTargetWorldMatrix: target, targetParentWorldMatrix: parent.matrixWorld,
      });
      expect(moved?.position).toEqual([2, 0, 0]);
      dragging.clear();
      receiveObject("box", 3, 4);
      expect(box.position.x).toBe(4);
    } finally {
      unmount();
    }
  });

  it("첫 개체가 선택과 다르거나 상위 개체가 중복돼도 각 좌표계를 한 번만 고정한다", () => {
    const parents = new Map([["a", "root"], ["b", "root"], ["root", "a"]]);
    expect(gizmoDragSpaceIds("a", new Set(["b"]), parents)).toEqual(new Set(["a", "b", "root"]));
  });

  it("함께 움직이던 소품 중 수신이 끊긴 것만 마지막 유효한 위치를 받은 지 2초 뒤 복원한다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { chair, box, unmount } = mountObjectPreviews();
    try {
      const timers = vi.getTimerCount();
      receiveObject("chair", 1, 3);
      receiveObject("box", 2, 5);
      act(() => { vi.advanceTimersByTime(1_500); });
      receiveObject("chair", 3, 8);
      receiveObject("box", -1, 11);
      expect(box.position.x).toBe(5);
      act(() => { vi.advanceTimersByTime(500); });
      expect(box.position.x).toBe(-1);
      expect(chair.position.x).toBe(8);
      expect(chair.rotation.y).toBeCloseTo(0);
      act(() => { vi.advanceTimersByTime(1_500); });
      expect(chair.position.x).toBe(1);
      expect(chair.rotation.y).toBeCloseTo(0.5);
      expect(vi.getTimerCount()).toBe(timers);
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it("만료된 소품의 움직임이 로컬 드래그·직접 수정·교체된 모델을 덮어쓰지 않는다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { chair, box, objects, dragging, unmount } = mountObjectPreviews();
    try {
      receiveObject("chair", 1, 3);
      receiveObject("box", 2, 5);
      dragging.add("box");
      box.position.x = -3;
      chair.position.x = 2;
      act(() => { vi.advanceTimersByTime(2_000); });
      expect(box.position.x).toBe(-3);
      expect(chair.position.x).toBe(2);
      expect(chair.rotation.y).toBeCloseTo(0.5);

      dragging.clear();
      receiveObject("box", 3, 6);
      const replacement = new Group();
      replacement.position.x = 6;
      objects.set("box", replacement);
      act(() => { vi.advanceTimersByTime(2_000); });
      expect(replacement.position.x).toBe(6);
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it("문서 배치를 확정하면 대기 중이던 프레임은 이후에 시작된 보간을 건드리지 않는다", () => {
    const raf = createManualRafHarness();
    const { chair, box, rerender, invalidate, unmount } = mountObjectPreviews();
    try {
      receiveObject("chair", 1, 4);
      receiveObject("chair", 2, 5);
      const lateFrame = raf.rafSpy.mock.calls.at(-1)?.[0];
      expect(lateFrame).toBeTypeOf("function");
      rerender([
        { id: "chair", position: [2, 0, 0], rotation: [0, 0.25, 0] },
        { id: "box", position: [-1, 0, 0], rotation: [0, 0, 0] },
      ]);
      expect(raf.pendingCount).toBe(0);
      receiveObject("box", 3, 6);
      receiveObject("box", 4, 7);
      invalidate.mockClear();
      act(() => { lateFrame?.(raf.nowMs + 30); });
      expect(invalidate).not.toHaveBeenCalled();
      expect(raf.pendingCount).toBe(1);
      act(() => raf.advanceFrame(16));
      expect(box.position.x).toBeGreaterThan(6);
      expect(chair.position.x).toBe(2);
      expect(chair.rotation.y).toBeCloseTo(0.25);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("동시 보간 한도를 넘으면 가장 오래된 소품을 원래 배치에 놓고 남은 타이머까지 정리한다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const objects = new Map<string, Object3D>();
    const { unmount } = renderHook(() => useStudioBg3dLiveSceneObjectGizmoSync({
      primitiveObjectsRef: { current: objects }, enabled: true, invalidate: vi.fn(),
    }));
    try {
      const timers = vi.getTimerCount();
      for (let index = 0; index <= STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS; index += 1) {
        const id = `entity-${index}`;
        objects.set(id, new Group());
        receiveObject(id, index + 1, index + 1);
      }
      expect(objects.get("entity-0")?.position.x).toBe(0);
      expect(objects.get("entity-1")?.position.x).toBe(2);
      expect(vi.getTimerCount()).toBe(timers + STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS);
      unmount();
      expect(objects.get("entity-1")?.position.x).toBe(0);
      expect(vi.getTimerCount()).toBe(timers);
    } finally {
      vi.useRealTimers();
    }
  });

  it("bg3d-object: 접두사 태그로 공유 VRM 캐릭터 태그와 충돌을 피하고 6-DOF 위치·완전 3D 쿼터니언을 발행한다", () => {
    const id = "prim-chair-01";
    const objTag = computeStudioBg3dSceneObjectTag16(id);
    expect(objTag).toBe(computeStudioSpatialEntityTag16(`bg3d-object:${id}`));
    expect(objTag).not.toBe(computeStudioSpatialEntityTag16(id));

    const obj = new Group();
    obj.position.set(15_000, -12_500, 3.25);
    const full3dQuat = new Quaternion().setFromEuler(new Euler(0.55, 1.1, -0.42, "XYZ"));
    obj.quaternion.copy(full3dQuat);

    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, 100)).toBe(false);

    const published: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      published.push({
        kind: input.kind,
        position: { ...input.position },
        quaternion: { ...input.quaternion },
        scalarParam: input.scalarParam,
      });
      return true;
    });

    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, 100)).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]?.kind).toBe("gizmo-transform");
    expect(published[0]?.position).toEqual({ x: 10_000, y: -10_000, z: 3.25 });
    expect(published[0]?.scalarParam).toBe(objTag);
    const pq = published[0]!.quaternion;
    expect(Math.abs(pq.x * full3dQuat.x + pq.y * full3dQuat.y + pq.z * full3dQuat.z + pq.w * full3dQuat.w)).toBeCloseTo(1, 6);

    // 33ms 스로틀 및 비유한·누락 입력 거부
    obj.position.set(1, 2, 3);
    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, 110)).toBe(false);
    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, 100 + STUDIO_SPATIAL_POSE_THROTTLE_MS)).toBe(true);
    obj.position.set(Number.NaN, 0, 0);
    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, obj, 300)).toBe(false);
    expect(publishLocalStudioBg3dSceneObjectGizmoPose("", obj, 350)).toBe(false);
    expect(publishLocalStudioBg3dSceneObjectGizmoPose(id, null, 400)).toBe(false);
    expect(published).toHaveLength(2);
  });

  it("원격 6-DOF gizmo-transform을 120Hz 수요 구동 보간으로 적용하고 로컬 드래그 중인 엔티티와 본인 에코는 스킵한다", () => {
    const boxA = new Group();
    const boxB = new Group();
    const boxC = new Group();
    const objects = new Map<string, Object3D>([["obj-a", boxA], ["obj-b", boxB], ["obj-c", boxC]]);
    const primitiveObjectsRef = { current: objects };
    const draggingEntityIdsRef: { current: ReadonlySet<string> } = { current: new Set() };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(1_000);
    const tagA = computeStudioBg3dSceneObjectTag16("obj-a");
    const tagB = computeStudioBg3dSceneObjectTag16("obj-b");
    const tagC = computeStudioBg3dSceneObjectTag16("obj-c");
    let renderCount = 0;

    const { unmount } = renderHook(() => {
      renderCount += 1;
      return useStudioBg3dLiveSceneObjectGizmoSync({
        primitiveObjectsRef, draggingEntityIdsRef, invalidate, enabled: true, localActorId: 10,
      });
    });

    const rot1 = new Quaternion().setFromEuler(new Euler(0.45, -0.7, 0.35, "XYZ"));
    const rot2 = new Quaternion().setFromEuler(new Euler(0.65, -0.5, 0.55, "XYZ"));
    const updateSpy = vi.spyOn(boxA, "updateMatrixWorld");

    try {
      // 본인 에코·공유 VRM 태그·다른 kind 무시
      act(() => {
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 10, sequence: 1, position: { x: 2, y: 1, z: -1 }, quaternion: qObj(rot1), scalarParam: tagA });
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 1, position: { x: 2, y: 1, z: -1 }, quaternion: qObj(rot1), scalarParam: computeStudioSpatialEntityTag16("obj-a") });
        dispatchRemoteStudioSpatialPose({ kind: "light-rig", actorId: 20, sequence: 2, position: { x: 0, y: 1, z: 0 }, quaternion: ID_Q, scalarParam: tagA });
      });
      expect(invalidate).not.toHaveBeenCalled();

      // 최초 원격 6-DOF 포즈 즉시 스냅(pitch/yaw/roll 모두 유지)
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 3, position: { x: 1.5, y: 2.25, z: -3.5 }, quaternion: qObj(rot1), scalarParam: tagA }));
      expect(boxA.position.toArray()).toEqual([1.5, 2.25, -3.5]);
      expect(Math.abs(boxA.quaternion.dot(rot1))).toBeCloseTo(1, 5);
      expect(updateSpy).toHaveBeenCalledWith(true);
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount).toBe(0);

      // 후속 샘플 rAF 보간 -> 유한 수렴 -> 유휴 rAF 0, 리렌더 0
      raf.setNowMs(1_300);
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 4, position: { x: 2.5, y: 2.75, z: -3.0 }, quaternion: qObj(rot2), scalarParam: tagA }));
      expect(raf.pendingCount).toBe(1);
      act(() => raf.advanceFrame(8));
      expect(boxA.position.x).toBeGreaterThan(1.5);
      expect(boxA.position.x).toBeLessThan(2.5);

      let ticks = 0;
      while (raf.pendingCount > 0 && ticks < 60) {
        act(() => raf.advanceFrame(16));
        ticks += 1;
      }
      expect(raf.pendingCount).toBe(0);
      expect(boxA.position.x).toBeCloseTo(2.5, 4);
      expect(boxA.position.y).toBeCloseTo(2.75, 4);
      expect(Math.abs(boxA.quaternion.dot(rot2))).toBeCloseTo(1, 4);
      expect(renderCount).toBe(1);

      // 다중 선택 로컬 드래그 중인 obj-a, obj-b 모두 스킵, 비드래그 obj-c는 정상 반영
      draggingEntityIdsRef.current = new Set(["obj-a", "obj-b"]);
      act(() => {
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 5, position: { x: 9, y: 9, z: 9 }, quaternion: ID_Q, scalarParam: tagA });
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 6, position: { x: 8, y: 8, z: 8 }, quaternion: ID_Q, scalarParam: tagB });
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 20, sequence: 7, position: { x: -4, y: 1, z: 2 }, quaternion: qObj(rot1), scalarParam: tagC });
      });
      expect(boxA.position.x).toBeCloseTo(2.5, 4);
      expect(boxB.position.toArray()).toEqual([0, 0, 0]);
      expect(boxC.position.toArray()).toEqual([-4, 1, 2]);
      expect(Math.abs(boxC.quaternion.dot(rot1))).toBeCloseTo(1, 5);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("LRU 16개 상한·visibilitychange 리셋·비활성 클린업·비-rAF 즉시 수렴 및 SceneGraph 배선을 검증한다", () => {
    const objects = new Map<string, Object3D>();
    for (let i = 0; i < STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS + 2; i += 1) {
      objects.set(`entity-${i}`, new Group());
    }
    const primitiveObjectsRef = { current: objects };
    const draggingEntityIdsRef: { current: ReadonlySet<string> } = { current: new Set() };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(3_000);

    const { rerender, unmount } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useStudioBg3dLiveSceneObjectGizmoSync({
          primitiveObjectsRef, draggingEntityIdsRef, invalidate, enabled, localActorId: 1,
        }),
      { initialProps: { enabled: true } },
    );

    const hiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
    const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");
    try {
      // 17개 엔티티 시드 -> 가장 오래된 entity-0 LRU 퇴거
      for (let i = 0; i < STUDIO_BG3D_SCENE_OBJECT_MAX_INTERPOLATORS + 1; i += 1) {
        act(() => dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform", actorId: 50, sequence: i + 1,
          position: { x: i, y: 0, z: 0 }, quaternion: ID_Q,
          scalarParam: computeStudioBg3dSceneObjectTag16(`entity-${i}`),
        }));
      }
      // 퇴거된 entity-0은 새 보간기로 즉시 스냅(rAF 0)
      raf.setNowMs(3_300);
      act(() => dispatchRemoteStudioSpatialPose({
        kind: "gizmo-transform", actorId: 50, sequence: 100,
        position: { x: 0.5, y: 0, z: 0 }, quaternion: ID_Q,
        scalarParam: computeStudioBg3dSceneObjectTag16("entity-0"),
      }));
      expect(raf.pendingCount).toBe(0);
      expect(objects.get("entity-0")!.position.x).toBeCloseTo(0.5, 5);

      // 최근 entity-16은 보간 유지 -> rAF 1건 예약
      raf.setNowMs(3_600);
      act(() => dispatchRemoteStudioSpatialPose({
        kind: "gizmo-transform", actorId: 50, sequence: 101,
        position: { x: 16.5, y: 0, z: 0 }, quaternion: ID_Q,
        scalarParam: computeStudioBg3dSceneObjectTag16("entity-16"),
      }));
      expect(raf.pendingCount).toBe(1);

      // visibilitychange 숨김 -> 전 보간기 리셋 + rAF 취소
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(1);

      // 복귀 후 첫 샘플 즉시 스냅, 비활성 전환 시 rAF 취소
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      act(() => dispatchRemoteStudioSpatialPose({
        kind: "gizmo-transform", actorId: 50, sequence: 102,
        position: { x: 17.0, y: 0, z: 0 }, quaternion: ID_Q,
        scalarParam: computeStudioBg3dSceneObjectTag16("entity-16"),
      }));
      expect(raf.pendingCount).toBe(0);

      raf.setNowMs(3_900);
      act(() => dispatchRemoteStudioSpatialPose({
        kind: "gizmo-transform", actorId: 50, sequence: 103,
        position: { x: 17.5, y: 0, z: 0 }, quaternion: ID_Q,
        scalarParam: computeStudioBg3dSceneObjectTag16("entity-16"),
      }));
      expect(raf.pendingCount).toBe(1);
      rerender({ enabled: false });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(2);

      // 비-rAF 환경 즉시 수렴
      rerender({ enabled: true });
      raf.restore();
      const origRaf = globalThis.requestAnimationFrame;
      (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = undefined;
      try {
        act(() => {
          dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 50, sequence: 104, position: { x: 2, y: 0, z: 0 }, quaternion: ID_Q, scalarParam: computeStudioBg3dSceneObjectTag16("entity-1") });
          dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 50, sequence: 105, position: { x: 3.25, y: 1.5, z: -2 }, quaternion: ID_Q, scalarParam: computeStudioBg3dSceneObjectTag16("entity-1") });
        });
        expect(objects.get("entity-1")!.position.toArray()).toEqual([3.25, 1.5, -2]);
      } finally {
        (globalThis as unknown as { requestAnimationFrame: typeof origRaf }).requestAnimationFrame = origRaf;
      }

      // SceneGraph 배선 검증: mainScenePresentationNode 단일 마운트(sceneContent 외부), onMouseDown 복원 선행, 언마운트 정리 리프
      const sceneContentStart = sceneGraphSource.indexOf("const sceneContent = (");
      const mainPresentationStart = sceneGraphSource.indexOf("const mainScenePresentationNode = (");
      const sceneContentBlock = sceneGraphSource.slice(sceneContentStart, mainPresentationStart);
      const mainPresentationBlock = sceneGraphSource.slice(mainPresentationStart);
      expect(sceneGraphSource.match(/<StudioBg3dSceneObjectLiveGizmoBridge\b/gu)).toHaveLength(1);
      expect(sceneContentBlock).not.toContain("<StudioBg3dSceneObjectLiveGizmoBridge");
      expect(mainPresentationBlock).toContain("<StudioBg3dSceneObjectLiveGizmoBridge");
      expect(sceneGraphSource).toContain("<StudioBg3dGizmoDragCleanup draggingEntityIdsRef={draggingEntityIdsRef} />");
      expect(sceneGraphSource).toContain('slot="key"');
      expect(sceneGraphSource).toContain('slot="fill"');
      expect(sceneGraphSource).toContain("publishLocalStudioBg3dSelectedSceneObjectGizmoPoses(");
      const mouseDownAt = sceneGraphSource.indexOf("onMouseDown={() =>");
      const restoreCallAt = sceneGraphSource.indexOf("cancelAndRestoreSelectedRef.current?.(", mouseDownAt);
      const firstObjUpdateAt = sceneGraphSource.indexOf("firstObj.updateWorldMatrix(true, false)", mouseDownAt);
      expect(restoreCallAt).toBeGreaterThan(mouseDownAt);
      expect(restoreCallAt).toBeLessThan(firstObjUpdateAt);
    } finally {
      if (hiddenDesc) Object.defineProperty(document, "hidden", hiddenDesc);
      else delete (document as unknown as Record<string, unknown>).hidden;
      if (visDesc) Object.defineProperty(document, "visibilityState", visDesc);
      else delete (document as unknown as Record<string, unknown>).visibilityState;
      unmount();
      raf.restore();
    }
  });

  it("M-11 회귀: 정본 커밋·드래그 전 복원·숨김/비활성/언마운트 복원·중도 언마운트 정리·이중 전송 자기 에코·다중 선택 발행을 검증한다", () => {
    const objA = new Group();
    const objB = new Group();
    objA.position.set(1, 0, 0);
    objA.rotation.set(0, 0.3, 0, "XYZ");
    objB.position.set(-2, 0.5, 1);
    objB.rotation.set(0.1, 0.2, 0, "XYZ");

    const objects = new Map<string, Object3D>([["obj-a", objA], ["obj-b", objB]]);
    const primitiveObjectsRef = { current: objects };
    const draggingEntityIdsRef: { current: ReadonlySet<string> } = { current: new Set() };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(5_000);
    const tagA = computeStudioBg3dSceneObjectTag16("obj-a");
    const tagB = computeStudioBg3dSceneObjectTag16("obj-b");

    const initialCanonical: StudioBg3dCanonicalSceneEntityTransform[] = [
      { id: "obj-a", position: [1, 0, 0], rotation: [0, 0.3, 0] },
      { id: "obj-b", position: [-2, 0.5, 1], rotation: [0.1, 0.2, 0] },
    ];

    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 301,
      sendBinaryPose: () => true,
    });
    const unregisterTscr = registerSpatialPoseTscrPublisher(() => true, 302);

    const { result, rerender, unmount } = renderHook(
      ({
        enabled,
        canonicalEntities,
      }: {
        enabled: boolean;
        canonicalEntities: readonly StudioBg3dCanonicalSceneEntityTransform[];
      }) =>
        useStudioBg3dLiveSceneObjectGizmoSync({
          primitiveObjectsRef,
          draggingEntityIdsRef,
          canonicalEntities,
          invalidate,
          enabled,
          localActorId: null,
        }),
      { initialProps: { enabled: true, canonicalEntities: initialCanonical } },
    );

    const hiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
    const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");
    try {
      // 1) 이중 전송 자기 에코 차단(localActorId: null이어도 브리지 등록 액터 301/302 스킵)
      act(() => {
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 301, sequence: 1, position: { x: 9, y: 9, z: 9 }, quaternion: ID_Q, scalarParam: tagA });
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 302, sequence: 2, position: { x: 8, y: 8, z: 8 }, quaternion: ID_Q, scalarParam: tagA });
      });
      expect(objA.position.toArray()).toEqual([1, 0, 0]);
      expect(invalidate).not.toHaveBeenCalled();

      // 2) 원격 미리보기 보간 중 동일 값의 새 canonicalEntities 참조는 rAF를 취소하지 않지만,
      //    정본 position/rotation 커밋은 보간을 즉시 취소하고 정본 변환을 재적용한다
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 1, position: { x: 5, y: 2, z: -1 }, quaternion: ID_Q, scalarParam: tagA }));
      raf.setNowMs(5_300);
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 2, position: { x: 6, y: 2, z: -1 }, quaternion: ID_Q, scalarParam: tagA }));
      expect(raf.pendingCount).toBe(1);
      expect(objA.position.x).toBeCloseTo(5, 4);

      rerender({
        enabled: true,
        canonicalEntities: [
          { id: "obj-a", position: [1, 0, 0], rotation: [0, 0.3, 0] },
          { id: "obj-b", position: [-2, 0.5, 1], rotation: [0.1, 0.2, 0] },
        ],
      });
      expect(raf.pendingCount).toBe(1);

      const committedCanonical: StudioBg3dCanonicalSceneEntityTransform[] = [
        { id: "obj-a", position: [2, 1, 0], rotation: [0.2, 0.4, 0.1] },
        { id: "obj-b", position: [-2, 0.5, 1], rotation: [0.1, 0.2, 0] },
      ];
      rerender({ enabled: true, canonicalEntities: committedCanonical });
      expect(raf.pendingCount).toBe(0);
      expect(objA.position.toArray()).toEqual([2, 1, 0]);
      expect(objA.rotation.x).toBeCloseTo(0.2, 5);
      expect(objA.rotation.y).toBeCloseTo(0.4, 5);
      expect(objA.rotation.z).toBeCloseTo(0.1, 5);

      // 3) 로컬 드래그 시작 직전 cancelAndRestoreEntities(selectedIds) 호출 시 미확정 원격 좌표를 정본으로 복원
      act(() => {
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 3, position: { x: 9.5, y: 4, z: 3 }, quaternion: ID_Q, scalarParam: tagA });
        dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 4, position: { x: -7, y: 3, z: 4 }, quaternion: ID_Q, scalarParam: tagB });
      });
      expect(objA.position.x).toBeCloseTo(9.5, 4);
      expect(objB.position.x).toBeCloseTo(-7, 4);

      act(() => result.current.cancelAndRestoreEntities(new Set(["obj-a"])));
      expect(objA.position.toArray()).toEqual([2, 1, 0]);
      expect(objA.rotation.y).toBeCloseTo(0.4, 5);
      expect(objB.position.x).toBeCloseTo(-7, 4);

      // 4) visibilitychange 숨김 시 남은 더티 엔티티(obj-b)도 정본으로 복원된다
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(objB.position.toArray()).toEqual([-2, 0.5, 1]);
      expect(objB.rotation.x).toBeCloseTo(0.1, 5);

      // 5) enabled=false 및 unmount 시에도 더티 미리보기가 정본으로 복원된다
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 5, position: { x: 11, y: 1, z: 1 }, quaternion: ID_Q, scalarParam: tagA }));
      expect(objA.position.x).toBeCloseTo(11, 4);
      rerender({ enabled: false, canonicalEntities: committedCanonical });
      expect(objA.position.toArray()).toEqual([2, 1, 0]);

      rerender({ enabled: true, canonicalEntities: committedCanonical });
      act(() => dispatchRemoteStudioSpatialPose({ kind: "gizmo-transform", actorId: 303, sequence: 6, position: { x: 12, y: 1, z: 1 }, quaternion: ID_Q, scalarParam: tagA }));
      expect(objA.position.x).toBeCloseTo(12, 4);
      unmount();
      expect(objA.position.toArray()).toEqual([2, 1, 0]);

      // 6) 드래그 도중 TransformControls 언마운트 시 StudioBg3dGizmoDragCleanup이 draggingEntityIdsRef를 비운다
      draggingEntityIdsRef.current = new Set(["obj-a", "obj-b"]);
      const cleanupView = render(<StudioBg3dGizmoDragCleanup draggingEntityIdsRef={draggingEntityIdsRef} />);
      expect(draggingEntityIdsRef.current.size).toBe(2);
      cleanupView.unmount();
      expect(draggingEntityIdsRef.current.size).toBe(0);

      // 7) 다중 선택 발행은 최대 4개까지 라운드로빈으로 전 엔티티를 고르게 발행한다
      unregisterWt();
      unregisterTscr();
      resetStudioSpatialPoseBridgeForTests();
      const publishedTags: number[] = [];
      registerSpatialPoseTscrPublisher((input) => {
        publishedTags.push(input.scalarParam);
        return true;
      }, 999);
      const multiMap = new Map<string, Object3D>();
      const multiIds = new Set<string>();
      for (let i = 0; i < 6; i += 1) {
        const g = new Group();
        g.position.set(i + 1, 0, 0);
        multiMap.set(`m-${i}`, g);
        multiIds.add(`m-${i}`);
      }
      for (let step = 0; step < 4; step += 1) {
        publishLocalStudioBg3dSelectedSceneObjectGizmoPoses(
          multiIds,
          "m-0",
          multiMap,
          multiMap.get("m-0"),
          1_000 + step * STUDIO_SPATIAL_POSE_THROTTLE_MS,
        );
      }
      expect(publishedTags).toEqual([
        computeStudioBg3dSceneObjectTag16("m-0"),
        computeStudioBg3dSceneObjectTag16("m-1"),
        computeStudioBg3dSceneObjectTag16("m-2"),
        computeStudioBg3dSceneObjectTag16("m-3"),
      ]);
    } finally {
      if (hiddenDesc) Object.defineProperty(document, "hidden", hiddenDesc);
      else delete (document as unknown as Record<string, unknown>).hidden;
      if (visDesc) Object.defineProperty(document, "visibilityState", visDesc);
      else delete (document as unknown as Record<string, unknown>).visibilityState;
      unregisterWt();
      unregisterTscr();
      raf.restore();
    }
  });
});

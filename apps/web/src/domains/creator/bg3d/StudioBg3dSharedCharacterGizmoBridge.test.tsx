// @vitest-environment jsdom
import { createRoot, extend } from "@react-three/fiber";
import { act } from "@testing-library/react";
import { createRef } from "react";
import { Euler, Group, Quaternion, Scene, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  resetStudioSpatialPoseBridgeForTests,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import { computeStudioSpatialEntityTag16 } from "../live/studio-live-spatial-pose-interpolator";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import {
  createStudioShared3dSceneSession,
  parseStudioShared3dCharacterStageTransform,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
  type StudioShared3dCharacterSource,
  type StudioShared3dCharacterTransformCommitHandler,
} from "../workspace/shared-3d-scene-bridge";
import { StudioBg3dSharedCharacterGizmoBridge } from "./StudioBg3dSharedCharacterGizmoBridge";
import { StudioBg3dSharedCharacterSceneContent } from "./StudioBg3dSharedCharacterSceneContent";

extend({ Group });

interface MockTransformControlsProps {
  readonly object: Group;
  readonly onChange?: () => void;
  readonly onMouseDown?: () => void;
  readonly onMouseUp?: () => void;
  readonly onBeforePointerDown?: () => void;
  readonly onBeforeDragCancel?: () => void;
  readonly onDragCancel?: () => void;
  readonly onDraggingChanged?: (dragging: boolean) => void;
}

const controlsHarness = vi.hoisted(() => ({
  latest: null as MockTransformControlsProps | null,
}));

vi.mock("./StudioBg3dAttachedTransformControls", () => ({
  StudioBg3dAttachedTransformControls: (props: MockTransformControlsProps) => {
    controlsHarness.latest = props;
    return null;
  },
}));

vi.mock("./StudioBg3dSharedVrmCharacter", () => ({
  default: ({ source }: { source: StudioShared3dCharacterSource }) => (
    <group name={source.elementId} position={source.stageTransform.position} rotation={[0, source.stageTransform.rotationY, 0]} />
  ),
}));
vi.mock("./StudioBg3dSharedCharacterContactShadow", () => ({
  default: ({ source }: { source: StudioShared3dCharacterSource }) => {
    const [x, y, z] = source.stageTransform.position;
    return <group name={`contact:${source.elementId}`} position={[x + 0.25, y, z]} />;
  },
}));

function makeCharacter(
  overrides: {
    elementId?: string;
    locked?: boolean;
    position?: [number, number, number];
    rotationY?: number;
  } = {},
): StudioShared3dCharacterSource {
  const [character] = createStudioShared3dSceneSession([
    {
      elementId: overrides.elementId ?? "lead-char",
      locked: overrides.locked,
      label: "주연",
      scene: createStudioVrmSceneDocument(),
      ...(overrides.position || overrides.rotationY !== undefined
        ? {
            stageTransform: {
              position: overrides.position ?? [0, 0, 0],
              rotationY: overrides.rotationY ?? 0,
            },
          }
        : {}),
    },
  ]).characters;
  return character!;
}

function previewRemoteDrag(elementId: string, sequence: number) {
  act(() => {
    dispatchRemoteStudioSpatialPose({
      kind: "gizmo-transform", actorId: 47, sequence,
      position: { x: 4, y: 1, z: 1 },
      quaternion: { x: 0, y: 1, z: 0, w: 0 },
      scalarParam: computeStudioSpatialEntityTag16(elementId),
    });
  });
}

async function mountCast() {
  const canvas = document.createElement("canvas"), scene = new Scene(), root = createRoot(canvas);
  const noop = () => undefined;
  const gl = {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, dispose: noop, forceContextLoss: noop,
    xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
  };
  await root.configure({
    gl, scene, size: { width: 320, height: 180, top: 0, left: 0 }, frameloop: "never", dpr: 1,
  });
  const friend = makeCharacter({ elementId: "friend", position: [-2, 0, 1] });
  const dragging = vi.fn();
  const commit = vi.fn<StudioShared3dCharacterTransformCommitHandler>(request => {
    const transform = parseStudioShared3dCharacterStageTransform(request.transform);
    if (!transform) throw new Error("허용 범위를 벗어난 배치");
    return {
      ok: true, changed: true, receipt: {
        kind: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
        version: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
        elementId: request.elementId, authority: "stage-override", transform,
        beforeSourceHash: friend.sourceHash, afterSourceHash: friend.sourceHash,
        beforeRuntimeKey: request.expectedRuntimeKey, afterRuntimeKey: request.expectedRuntimeKey,
      },
    };
  });
  async function render(lead: StudioShared3dCharacterSource, mode: "translate" | "rotate", selected = lead) {
    const selectedGroupRef = createRef<Group>();
    await act(async () => {
      root.render(<>
        <StudioBg3dSharedCharacterSceneContent characters={[lead, friend]} selectedElementId={selected.elementId}
          selectedGroupRef={selectedGroupRef} includeInCapture={false} contactShadows="all" groundingResults={{}}
          onGrounding={noop} onSelect={noop} onStatus={noop} surfaceRevision="floor" />
        <StudioBg3dSharedCharacterGizmoBridge character={selected} selectedGroupRef={selectedGroupRef} mode={mode}
          translationSnap={null} rotationSnap={Math.PI / 12} onDraggingChanged={dragging} onCommitTransform={commit} />
      </>);
    });
    if (!controlsHarness.latest) throw new Error("인물 조작 핸들이 없어요.");
    return controlsHarness.latest;
  }
  function position(name: string) {
    const object = scene.getObjectByName(name);
    if (!object) throw new Error(`장면에 ${name} 없음`);
    return object.getWorldPosition(new Vector3()).toArray();
  }
  return { canvas, friend, render, position, commit, dragging, unmount: () => act(async () => { root.unmount(); }) };
}

afterEach(() => {
  controlsHarness.latest = null;
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("StudioBg3dSharedCharacterGizmoBridge", () => {
  it.each([Math.PI, -Math.PI])("발밑을 중심으로 %s 라디안까지 회전하고 이동한 배치를 다시 연다", async yaw => {
    const cast = await mountCast();
    const lead = makeCharacter({ position: [1.123456, 0.250012, -2] });
    try {
      const rotate = await cast.render(lead, "rotate");
      act(() => {
        rotate.onMouseDown?.();
        rotate.object.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
        rotate.onChange?.();
      });
      const [x, y, z] = lead.stageTransform.position;
      expect(cast.position(lead.elementId)[0]).toBeCloseTo(x, 8);
      expect(cast.position(`contact:${lead.elementId}`)[0]).toBeCloseTo(x - 0.25, 8);
      expect(cast.position("friend")).toEqual([-2, 0, 1]);
      expect(cast.commit).not.toHaveBeenCalled();
      act(() => rotate.onMouseUp?.());
      expect(cast.commit.mock.calls[0]?.[0].transform).toEqual({ position: [x, y, z], rotationY: yaw });
      const move = await cast.render(makeCharacter({ position: [x, y, z], rotationY: yaw }), "translate");
      act(() => {
        move.onMouseDown?.();
        move.object.position.set(3, y, z);
        move.onChange?.();
      });
      expect(cast.position(lead.elementId)).toEqual([3, y, z]);
      expect(cast.commit).toHaveBeenCalledTimes(1);
      act(() => move.onMouseUp?.());
      expect(cast.commit).toHaveBeenCalledTimes(2);
      const saved = cast.commit.mock.calls[1]?.[0].transform;
      expect(saved).toEqual({ position: [3, y, z], rotationY: yaw });
      const [restored] = createStudioShared3dSceneSession([
        { elementId: lead.elementId, scene: lead.scene, stageTransform: saved },
      ]).characters;
      expect(restored.stageTransform).toEqual(saved);
      await cast.render(restored, "translate");
      expect(cast.position(lead.elementId)).toEqual([3, y, z]);
      expect(lead.stageTransform.rotationY).toBe(0);
    } finally { await cast.unmount(); }
  });

  it("같은 배치의 재렌더 중에는 미리보기를 유지하고 외부에서 확정한 새 배치가 오면 이전 드래그를 폐기한다", async () => {
    const cast = await mountCast();
    const lead = makeCharacter({ position: [1, 0, 2] });
    try {
      const controls = await cast.render(lead, "translate");
      act(() => {
        controls.onMouseDown?.();
        controls.object.position.set(15, 0, -2);
        controls.onChange?.();
      });
      await cast.render(makeCharacter({ position: [1, 0, 2] }), "translate");
      expect(cast.position(lead.elementId)).toEqual([10, 0, -2]);
      const updated = makeCharacter({ position: [-1, 0, 3] });
      const next = await cast.render(updated, "translate");
      act(() => controls.onMouseUp?.());
      expect(cast.commit).not.toHaveBeenCalled();
      expect(cast.position(lead.elementId)).toEqual([-1, 0, 3]);
      expect(next.object.position.toArray()).toEqual([-1, 0, 3]);
      expect(cast.dragging.mock.calls).toEqual([[true], [false]]);
    } finally { await cast.unmount(); }
  });

  it.each(["translate", "rotate"] as const)("원격 미리보기 다음에 %s 손잡이를 누르면 확정된 좌표에서 시작한다", async mode => {
    const cast = await mountCast();
    const lead = makeCharacter({ position: [1, 0.5, -2], rotationY: 0.25 });
    try {
      const controls = await cast.render(lead, mode);
      previewRemoteDrag(lead.elementId, 1);
      expect(controls.object.position.x).toBe(4);
      act(() => { controls.onMouseDown?.(); controls.onMouseUp?.(); });
      expect(cast.commit).not.toHaveBeenCalled();
      expect(controls.object.position.toArray()).toEqual([1, 0.5, -2]);
      expect(controls.object.rotation.y).toBe(0.25);

      previewRemoteDrag(lead.elementId, 2);
      expect(controls.object.position.x).toBe(4);
      // TransformControls는 mouseDown 콜백 전에 시작값부터 읽는다.
      act(() => { controls.onBeforePointerDown?.(); });
      expect(controls.object.position.toArray()).toEqual([1, 0.5, -2]);
      expect(controls.object.rotation.y).toBe(0.25);
      act(() => {
        controls.onMouseDown?.();
        if (mode === "rotate") controls.object.rotation.y += 0.5;
        else controls.object.position.x += 0.5;
        controls.onChange?.();
        controls.onMouseUp?.();
      });
      expect(cast.commit).toHaveBeenCalledTimes(1);
      expect(cast.commit.mock.calls[0]?.[0].transform).toEqual(mode === "rotate"
        ? { position: [1, 0.5, -2], rotationY: 0.75 }
        : { position: [1.5, 0.5, -2], rotationY: 0.25 });
    } finally { await cast.unmount(); }
  });

  it("확정 좌표를 보내지 않고 공동 편집을 취소하면 미리보기가 사라지고 다음 드래그는 남는다", async () => {
    const cast = await mountCast();
    const lead = makeCharacter({ position: [1, 0.5, -2], rotationY: 0.25 });
    try {
      const controls = await cast.render(lead, "translate");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      previewRemoteDrag(lead.elementId, 1);
      expect(controls.object.position.x).toBe(4);
      act(() => { vi.advanceTimersByTime(2_100); });
      expect(controls.object.position.toArray()).toEqual([1, 0.5, -2]);
      expect(controls.object.rotation.y).toBe(0.25);
      expect(cast.commit).not.toHaveBeenCalled();
      previewRemoteDrag(lead.elementId, 2);
      act(() => {
        controls.onMouseDown?.();
        controls.object.position.x += 0.5;
        controls.onChange?.();
        vi.advanceTimersByTime(2_100);
      });
      expect(controls.object.position.x).toBe(1.5);
      act(() => controls.onMouseUp?.());
      expect(cast.commit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      await cast.unmount();
    }
  });

  it("취소·거절·다른 인물 선택 시 실제 인물과 접지 그림자를 복원하고 늦은 손 떼기를 무시한다", async () => {
    const cast = await mountCast();
    const lead = makeCharacter({ position: [1, 0.5, -2] });
    try {
      const controls = await cast.render(lead, "translate");
      const drag = () => act(() => {
        controls.onDraggingChanged?.(true);
        controls.onMouseDown?.();
        controls.object.position.set(2, 0, 3);
        controls.onChange?.();
      });
      drag();
      expect(cast.position(lead.elementId)).toEqual([2, 0, 3]);
      expect(cast.position(`contact:${lead.elementId}`)).toEqual([2.25, 0, 3]);
      expect(lead.stageTransform.position).toEqual([1, 0.5, -2]);
      act(() => { controls.onDragCancel?.(); controls.onMouseUp?.(); });
      expect(cast.commit).not.toHaveBeenCalled();
      expect(cast.position(lead.elementId)).toEqual([1, 0.5, -2]);
      expect(cast.position(`contact:${lead.elementId}`)).toEqual([1.25, 0.5, -2]);
      expect(controls.object.position.toArray()).toEqual([1, 0.5, -2]);

      cast.commit.mockReturnValueOnce({ ok: false, code: "commit-rejected", message: "다른 작업 진행 중" });
      drag();
      act(() => controls.onMouseUp?.());
      expect(cast.position(lead.elementId)).toEqual([1, 0.5, -2]);
      expect(controls.object.position.toArray()).toEqual([1, 0.5, -2]);
      drag();
      const next = await cast.render(lead, "translate", cast.friend);
      expect(cast.position(lead.elementId)).toEqual([1, 0.5, -2]);
      expect(cast.dragging).toHaveBeenLastCalledWith(false);
      act(() => {
        next.onMouseDown?.();
        controls.onBeforeDragCancel?.();
        controls.onDragCancel?.();
        next.object.position.set(-3, 0, 1);
        next.onChange?.();
        controls.onMouseUp?.();
      });
      expect(cast.position("friend")).toEqual([-3, 0, 1]);
      expect(cast.commit).toHaveBeenCalledTimes(1);
      act(() => next.onDragCancel?.());
      expect(cast.position("friend")).toEqual([-2, 0, 1]);
    } finally { await cast.unmount(); }
  });

  it("드래그 중 onChange는 CRDT 커밋 없이 gizmo-transform 포즈만 발행하고, mouseUp에서 1회 권위 커밋한다", async () => {
    const canvas = document.createElement("canvas");
    const scene = new Scene();
    const root = createRoot(canvas);
    const noop = () => undefined;
    const gl = {
      domElement: canvas,
      render: noop,
      setSize: noop,
      setPixelRatio: noop,
      dispose: noop,
      forceContextLoss: noop,
      xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
    };
    await root.configure({
      gl,
      scene,
      size: { width: 320, height: 180, top: 0, left: 0 },
      // 화면 라이브러리의 자체 프레임을 끈다. 켜 두면 끝나지 않은 프레임이 다음 시험의 예약·취소 횟수에 섞인다.
      frameloop: "never",
      dpr: 1,
    });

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

    let nowMs = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    const onCommit = vi.fn(() => ({ ok: false as const, code: "commit-rejected" as const, message: "noop" }));
    const character = makeCharacter({ elementId: "lead-drag" });
    const expectedTag = computeStudioSpatialEntityTag16("lead-drag");

    try {
      await act(async () => {
        root.render(
          <StudioBg3dSharedCharacterGizmoBridge
            character={character}
            mode="translate"
            translationSnap={null}
            rotationSnap={null}
            localActorId={42}
            onCommitTransform={onCommit}
          />,
        );
      });

      const controls = controlsHarness.latest!;
      expect(controls).not.toBeNull();

      // 드래그 전 onChange는 포즈를 발행하지 않는다
      controls.object.position.set(1, 0, 2);
      act(() => controls.onChange?.());
      expect(published).toHaveLength(0);
      expect(onCommit).not.toHaveBeenCalled();

      // 드래그 시작 후 pointer-move onChange -> 휘발성 gizmo-transform 발행, onCommit 0건
      act(() => {
        controls.onMouseDown?.();
        controls.object.position.set(1.5, 0.25, -2.5);
        controls.onChange?.();
      });
      expect(published).toHaveLength(1);
      expect(published[0]?.kind).toBe("gizmo-transform");
      expect(published[0]?.scalarParam).toBe(expectedTag);
      expect(published[0]?.position).toEqual({ x: 1.5, y: 0.25, z: -2.5 });
      expect(onCommit).not.toHaveBeenCalled();

      // 33ms 경과 후 추가 이동 시 재발행, 여전히 onCommit 0건
      nowMs += 40;
      act(() => {
        controls.object.position.set(2.25, 0.25, -2.5);
        controls.onChange?.();
      });
      expect(published).toHaveLength(2);
      expect(onCommit).not.toHaveBeenCalled();

      // mouseUp에서 정확히 1회 권위 커밋 실행
      act(() => controls.onMouseUp?.());
      expect(onCommit).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("원격 gizmo-transform 미리보기를 프록시에 반영하고, 로컬 드래그·권위 placementHash 변경·잠금 시 즉시 중단한다", async () => {
    const canvas = document.createElement("canvas");
    const scene = new Scene();
    const root = createRoot(canvas);
    const noop = () => undefined;
    const gl = {
      domElement: canvas,
      render: noop,
      setSize: noop,
      setPixelRatio: noop,
      dispose: noop,
      forceContextLoss: noop,
      xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
    };
    await root.configure({
      gl,
      scene,
      size: { width: 320, height: 180, top: 0, left: 0 },
      frameloop: "never",
      dpr: 1,
    });

    let nowMs = 2_000;
    let nextRafId = 1;
    const pendingRaf = new Map<number, FrameRequestCallback>();
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      pendingRaf.set(id, cb);
      return id;
    });
    const cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id: number) => {
      pendingRaf.delete(id);
    });

    const initialChar = makeCharacter({ elementId: "lead-remote", position: [0, 0, 0], rotationY: 0 });
    const entityTag16 = computeStudioSpatialEntityTag16("lead-remote");
    const onCommit = vi.fn(() => ({ ok: false as const, code: "commit-rejected" as const, message: "noop" }));

    try {
      await act(async () => {
        root.render(
          <StudioBg3dSharedCharacterGizmoBridge
            character={initialChar}
            mode="translate"
            translationSnap={null}
            rotationSnap={null}
            localActorId={42}
            onCommitTransform={onCommit}
          />,
        );
      });

      const proxy = controlsHarness.latest!.object;
      const yawQ = new Quaternion().setFromEuler(new Euler(0.5, 0.8, -0.2, "YXZ"));

      // 원격 최초 스냅: 위치 클램프 + 수평 요 투영 반영
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 99,
          sequence: 1,
          position: { x: 12, y: 0.5, z: -3 },
          quaternion: { x: yawQ.x, y: yawQ.y, z: yawQ.z, w: yawQ.w },
          scalarParam: entityTag16,
        });
      });
      expect(proxy.position.x).toBeCloseTo(10, 4);
      expect(proxy.position.y).toBeCloseTo(0.5, 4);
      expect(proxy.position.z).toBeCloseTo(-3, 4);
      expect(proxy.rotation.x).toBe(0);
      expect(proxy.rotation.z).toBe(0);
      expect(proxy.rotation.y).toBeCloseTo(0.8, 4);
      expect(pendingRaf.size).toBe(0);

      // L1: 동일 변환 값으로 새 character 객체/튜플이 재렌더돼도 원격 미리보기 위치를 덮어쓰지 않는다
      await act(async () => {
        root.render(
          <StudioBg3dSharedCharacterGizmoBridge
            character={makeCharacter({ elementId: "lead-remote", position: [0, 0, 0], rotationY: 0 })}
            mode="translate"
            translationSnap={null}
            rotationSnap={null}
            localActorId={42}
            onCommitTransform={onCommit}
          />,
        );
      });
      expect(proxy.position.x).toBeCloseTo(10, 4);
      expect(proxy.rotation.y).toBeCloseTo(0.8, 4);

      // 보간 진행 중 placementHash 권위 커밋 -> 대기 rAF 즉시 취소 + 정본 위치 복원
      nowMs += 300;
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 99,
          sequence: 2,
          position: { x: 8, y: 0.5, z: -3 },
          quaternion: { x: yawQ.x, y: yawQ.y, z: yawQ.z, w: yawQ.w },
          scalarParam: entityTag16,
        });
      });
      expect(pendingRaf.size).toBe(1);

      const committedChar = makeCharacter({
        elementId: "lead-remote",
        position: [4, 0, -1],
        rotationY: 0.25,
      });
      await act(async () => {
        root.render(
          <StudioBg3dSharedCharacterGizmoBridge
            character={committedChar}
            mode="translate"
            translationSnap={null}
            rotationSnap={null}
            localActorId={42}
            onCommitTransform={onCommit}
          />,
        );
      });
      expect(cafSpy).toHaveBeenCalledTimes(1);
      expect(pendingRaf.size).toBe(0);
      expect(proxy.position.toArray()).toEqual([4, 0, -1]);
      expect(proxy.rotation.y).toBeCloseTo(0.25, 4);

      // 잠금(locked=true) 전환 시 컨트롤 언마운트 및 원격 수신 차단
      const lockedChar = makeCharacter({ elementId: "lead-remote", locked: true });
      await act(async () => {
        root.render(
          <StudioBg3dSharedCharacterGizmoBridge
            character={lockedChar}
            mode="translate"
            translationSnap={null}
            rotationSnap={null}
            localActorId={42}
            onCommitTransform={onCommit}
          />,
        );
      });
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 99,
          sequence: 3,
          position: { x: -5, y: 0, z: 0 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: entityTag16,
        });
      });
      expect(pendingRaf.size).toBe(0);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });
});

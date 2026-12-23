// @vitest-environment jsdom
import { createRoot, extend } from "@react-three/fiber";
import { act } from "@testing-library/react";
import { Euler, Group, Quaternion, Scene } from "three";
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
  type StudioShared3dCharacterSource,
} from "../workspace/shared-3d-scene-bridge";
import { StudioBg3dSharedCharacterGizmoBridge } from "./StudioBg3dSharedCharacterGizmoBridge";

extend({ Group });

interface MockTransformControlsProps {
  readonly object: Group;
  readonly onChange?: () => void;
  readonly onMouseDown?: () => void;
  readonly onMouseUp?: () => void;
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

afterEach(() => {
  controlsHarness.latest = null;
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("StudioBg3dSharedCharacterGizmoBridge", () => {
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

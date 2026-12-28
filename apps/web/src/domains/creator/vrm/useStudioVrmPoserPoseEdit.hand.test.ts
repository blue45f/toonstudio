import { describe, expect, it, vi } from "vitest";

import { createRestingHand, createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { useStudioVrmPoserPoseEdit } from "./useStudioVrmPoserPoseEdit";

import type { FingerRotationMap } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserFullHost } from "./StudioVrmPoserHost";

// Exercise registered hand commands only; the unrelated costume/physics effects
// are intentionally not mounted. Preserve React's other exports for dependencies.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect: vi.fn(),
    useRef: <T,>(initial: T) => ({ current: initial }),
  };
});

function hostFixture({
  initial = {},
  locked = [],
  available,
}: {
  initial?: FingerRotationMap;
  locked?: string[];
  available?: ReadonlySet<string>;
} = {}) {
  let state = { ...initial };
  const setFingerEdits = vi.fn((update: FingerRotationMap | ((previous: FingerRotationMap) => FingerRotationMap)) => {
    state = typeof update === "function" ? update(state) : update;
  });
  const host = {
    vrmRef: {
      current: available
        ? { humanoid: { getNormalizedBoneNode: (bone: string) => available.has(bone) ? {} : null } }
        : null,
    },
    lockedPoseBones: locked,
    documentLockedBonesRef: { current: [] },
    poseHandPolicyRef: { current: null },
    jointLimitsEnabled: false,
    setFingerEdits,
  } as unknown as StudioVrmPoserFullHost;
  useStudioVrmPoserPoseEdit(host);
  return { host, setFingerEdits, read: () => state };
}

describe("poser hand command integration", () => {
  it("한 마디 초기화는 고정 해제 후 그 마디만 지우고 손의 수동 편집을 한 번 기록한다", () => {
    const { host, read } = hostFixture({ initial: createRestingHand("left"), locked: ["leftIndexDistal"] });
    const recordHand = vi.fn();
    host.poseHandPolicyRef.current = { keptHands: new Set(), recordHand, recordPreset: vi.fn(), recordSnapshot: vi.fn() };
    const before = read();
    host.documentLockedBonesRef.current = ["leftIndexProximal"];
    host.resetEditableFingers("leftIndexProximal");
    host.resetEditableFingers("leftIndexDistal");
    expect(read()).toBe(before);
    host.documentLockedBonesRef.current = [];
    host.resetEditableFingers("leftIndexProximal");
    host.resetEditableFingers("leftIndexProximal");
    const expected = { ...before };
    delete expected.leftIndexProximal;
    expect(read()).toEqual(expected);
    expect(recordHand).toHaveBeenCalledExactlyOnceWith(before, expected, "left");
  });

  it("손 모양·개별 굽힘·양손 초기화는 원고의 고정점과 세션 잠금을 따로 보존한다", () => {
    const fixed: [number, number, number] = [0.11, 0.12, 0.31];
    const held: [number, number, number] = [0.14, 0.03, -0.45];
    const fixture = hostFixture({
      initial: { rightIndexProximal: fixed, leftMiddleIntermediate: held },
      locked: ["leftMiddleIntermediate"],
    });
    fixture.host.documentLockedBonesRef.current = ["rightIndexProximal"];
    fixture.host.applyHandPosePreset("right", "fist", "card");
    fixture.host.applyHandPosePreset("left", "open", "card");
    fixture.host.updateFingerCurl("right", 50, "index");
    fixture.host.updateFingerCurl("left", 24, "middle");
    const changed = fixture.read();
    expect(changed.rightIndexProximal).toEqual(fixed);
    expect(changed.leftMiddleIntermediate).toEqual(held);
    expect(changed.rightIndexDistal).toBeDefined();
    expect(changed.leftMiddleDistal).toBeDefined();
    fixture.host.resetEditableFingers();
    const remaining = fixture.read();
    expect(remaining).toEqual({ rightIndexProximal: fixed, leftMiddleIntermediate: held });
    fixture.host.resetEditableFingers();
    expect(fixture.read()).toBe(remaining);
    fixture.host.documentLockedBonesRef.current = [];
    fixture.host.resetEditableFingers();
    expect(fixture.read()).toEqual({ leftMiddleIntermediate: held });
    expect(changed.rightIndexDistal).toBeDefined();
  });

  it("같은 손을 다시 골라도 잠긴 손의 수정 이력을 추가하지 않는다", () => {
    const fixture = hostFixture();
    fixture.host.applyHandPosePreset("right", "point", "card");
    const before = fixture.read();
    fixture.host.documentLockedBonesRef.current = ["rightLittleIntermediate"];
    fixture.host.applyHandPosePreset("right", "point", "card");
    expect(fixture.read()).toBe(before);
  });

  it("preserves the opposite hand while applying all fifteen selected-hand joints", () => {
    const initial = createStudioVrmHandPose("left", "peace");
    const fixture = hostFixture({ initial });
    fixture.host.applyHandPosePreset("right", "holding");
    expect(fixture.read()).toEqual({ ...initial, ...createStudioVrmHandPose("right", "holding") });
  });

  it("keeps locked finger joints rather than replacing them with a preset", () => {
    const initial: FingerRotationMap = { rightIndexProximal: [0.1, 0.2, 0.3] };
    const fixture = hostFixture({ initial, locked: ["rightIndexProximal"] });
    fixture.host.applyHandPosePreset("right", "fist");
    expect(fixture.read().rightIndexProximal).toEqual(initial.rightIndexProximal);
    expect(fixture.read().rightMiddleProximal).toEqual(createStudioVrmHandPose("right", "fist").rightMiddleProximal);
  });

  it("ignores joints unavailable in the currently loaded humanoid", () => {
    const fixture = hostFixture({ available: new Set(["rightIndexProximal", "rightIndexIntermediate"]) });
    fixture.host.applyHandPosePreset("right", "point");
    expect(Object.keys(fixture.read()).sort()).toEqual(["rightIndexIntermediate", "rightIndexProximal"]);
  });

  it("makes no state update when every affected joint is missing or locked", () => {
    const missing = hostFixture({ available: new Set() });
    missing.host.applyHandPosePreset("right", "fist");
    expect(missing.setFingerEdits).not.toHaveBeenCalled();
    const locked = hostFixture({ locked: ["rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal"] });
    locked.host.updateFingerCurl("right", 45, "index");
    expect(locked.setFingerEdits).not.toHaveBeenCalled();
  });

  it("uses functional state updates so consecutive left/right commands do not overwrite each other", () => {
    const fixture = hostFixture();
    fixture.host.applyHandPosePreset("left", "open");
    fixture.host.applyHandPosePreset("right", "penGrip");
    expect(fixture.read()).toEqual({
      ...createStudioVrmHandPose("left", "open"),
      ...createStudioVrmHandPose("right", "penGrip"),
    });
  });

  it("does not leave the previous thumb metacarpal rotation after switching presets", () => {
    const fixture = hostFixture();
    fixture.host.applyHandPosePreset("right", "holding");
    fixture.host.applyHandPosePreset("right", "relaxed");
    expect(fixture.read()).toEqual(createStudioVrmHandPose("right", "relaxed"));
  });

  it("기본 손을 누르면 선택한 쪽만 바뀌고 잠근 관절과 반대 손의 직접 지정한 벌림이 남는다", () => {
    const initial: FingerRotationMap = { leftIndexProximal: [0.02, -0.15, -0.32], rightLittleProximal: [0, -0.09, 0.24] };
    const fixture = hostFixture({ initial, locked: ["rightLittleProximal"] });
    fixture.host.applyHandPosePreset("right", "relaxed", "card");
    expect(fixture.read()).toEqual({ ...createRestingHand("right"), ...initial });
  });

  it("연속된 프리셋과 수동 굽힘은 최신 손가락 벌림과 잠근 마디를 덮지 않는다", () => {
    const fixture = hostFixture({ locked: ["leftIndexDistal"], initial: { leftIndexDistal: [0, 0, -0.12] } });
    fixture.host.applyHandPosePreset("left", "peace");
    const spread = fixture.read().leftIndexProximal?.[1];
    expect(Math.abs(spread ?? 0)).toBeGreaterThan(0);
    fixture.host.updateFingerCurl("left", 30, "index");
    expect(fixture.read().leftIndexProximal?.[1]).toBe(spread);
    expect(fixture.read().leftIndexDistal).toEqual([0, 0, -0.12]);
    fixture.host.applyHandPosePreset("left", "fist");
    expect(fixture.read().leftIndexProximal?.[1]).toBeCloseTo(0);
  });

  it("leaves other fingers untouched during a single-finger curl and ignores non-finite input", () => {
    const initial = createStudioVrmHandPose("left", "peace");
    const fixture = hostFixture({ initial });
    fixture.host.updateFingerCurl("left", 35, "index");
    expect(fixture.read().leftMiddleProximal).toEqual(initial.leftMiddleProximal);
    expect(fixture.read().leftThumbMetacarpal).toEqual(initial.leftThumbMetacarpal);
    expect(fixture.read().leftIndexProximal).not.toEqual(initial.leftIndexProximal);
    const before = fixture.read();
    fixture.setFingerEdits.mockClear();
    fixture.host.updateFingerCurl("left", NaN);
    expect(fixture.read()).toBe(before);
    expect(fixture.setFingerEdits).not.toHaveBeenCalled();
  });
});

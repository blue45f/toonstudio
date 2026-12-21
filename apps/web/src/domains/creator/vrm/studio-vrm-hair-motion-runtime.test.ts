// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { DEFAULT_VRM_PHYSICS, PHYSICS_SETTLE_STEPS } from "./studio-vrm-physics";
import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import { useStudioVrmPoserRuntimeE } from "./useStudioVrmPoserRuntimeE";

it("탭과 무관하게 배율 변경만 한 번 정착하고, 장면 물리 재적용·되돌리기·실시간 미리보기에도 보존한다", () => {
  const joint = { bone: { name: "SB_Hair1_back_L2_02" }, settings: {
    stiffness: 0.5, gravityDir: new Vector3(0, -1, 0), gravityPower: 0.2, dragForce: 0.4,
  } };
  const vrm = { springBoneManager: { joints: [joint], reset: vi.fn() }, update: vi.fn() };
  const vrmRef = { current: vrm };
  const invalidateViewport = vi.fn();
  const base = createAvatarForgeState();
  const props = { hair: base.hair, physicsPreview: false };
  const hook = renderHook(({ hair, physicsPreview }) => useStudioVrmPoserRuntimeE(poserTestHost({
    open: true, vrm, vrmRef, invalidateViewport, physicsPreview, avatarForgeState: { ...base, hair },
    vrmPhysics: DEFAULT_VRM_PHYSICS, setVrmPhysics: vi.fn(), setPhysicsPreview: vi.fn(),
  })), { initialProps: props });
  expect(vrm.update).not.toHaveBeenCalled();
  const hair = { ...base.hair, motionDrag: 0.5, motionGravity: 1.25, motionStiffness: 0.75 };
  hook.rerender({ ...props, hair });
  expect(joint.settings).toMatchObject({ dragForce: 0.2, gravityPower: 0.25, stiffness: 0.375 });
  expect(invalidateViewport).toHaveBeenCalledOnce();
  expect(vrm.update).toHaveBeenCalledTimes(PHYSICS_SETTLE_STEPS);
  hook.rerender({ ...props, hair: { ...hair, baseColor: "#cc9966" } });
  expect(vrm.update).toHaveBeenCalledTimes(PHYSICS_SETTLE_STEPS);
  hook.result.current.updatePhysics({ stiffnessScale: 2, gravityScale: 0.5 });
  expect(joint.settings).toMatchObject({ dragForce: 0.2, gravityPower: 0.125, stiffness: 0.75 });
  hook.result.current.resetPhysics();
  hook.result.current.resettlePhysics();
  expect(joint.settings).toMatchObject({ dragForce: 0.2, gravityPower: 0.25, stiffness: 0.375 });
  hook.rerender(props);
  expect(joint.settings).toMatchObject({ dragForce: 0.4, gravityPower: 0.2, stiffness: 0.5 });
  vrm.update.mockClear();
  hook.rerender({ hair, physicsPreview: true });
  expect(joint.settings.dragForce).toBe(0.2);
  expect(vrm.update).not.toHaveBeenCalled();
  hook.unmount();
});

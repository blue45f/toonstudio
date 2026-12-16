import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import { describe, expect, it, vi } from "vitest";

import { useStudioVrmPoserInstall } from "./useStudioVrmPoserInstall";


describe("VRM 편집 세션", () => {
  it("일반 렌더에서는 잠금을 유지하고 모델 해제 시 세션 관절 잠금을 비운다", () => {
    const empty = () => ({ current: null });
    const setLockedPoseBones = vi.fn();
    const h = poserTestHost({
      lockedPoseBones: ["leftHand", "rightFoot"], setLockedPoseBones,
      vrmRef: empty(), modelLoadTargetIdRef: empty(), cutCameraRef: empty(), jointIkTransactionRef: empty(),
      jointIkRevisionRef: { current: 1 }, persistentIkReconcileRevisionRef: { current: 1 },
      persistentIkResolvedSignatureRef: { current: "" }, pendingPersistentIkCommandRef: empty(),
      vrmInstallGenerationRef: { current: 1 }, proportionRigRuntimeRef: empty(), proportionRigReceiptRef: empty(),
      proportionHeadMeasurementRef: empty(), proportionPoseReapplyRef: empty(), wardrobeXpbdCaptureSyncRef: { current: new Map() },
      avatarForgeFaceController: { release: vi.fn() },
      setIsViewportHandIkDragging: vi.fn(), setPersistentIkReconciling: vi.fn(), setIkConstraints: vi.fn(),
      setJointHandleInteracting: vi.fn(), setJointHandleSessionGeneration: vi.fn(), setProportionRigStatus: vi.fn(),
      setProportionRigMessage: vi.fn(), setProportionRigReceipt: vi.fn(), setProportionHeadMeasurement: vi.fn(),
      setWardrobeMetrics: vi.fn(), setPropRigMetrics: vi.fn(), setWardrobeSurfaceReceipts: vi.fn(), setInstalledModelId: vi.fn(), setVrm: vi.fn(),
    });
    useStudioVrmPoserInstall(h);
    expect(setLockedPoseBones).not.toHaveBeenCalled();
    h.clearCurrentVrm();
    expect(setLockedPoseBones).toHaveBeenCalledExactlyOnceWith([]);
  });
});

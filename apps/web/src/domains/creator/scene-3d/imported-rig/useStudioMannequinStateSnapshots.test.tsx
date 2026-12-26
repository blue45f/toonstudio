// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, type StudioMannequinPersistentPartner, type StudioMannequinPersistentState } from "../studio-mannequin-poses";
import { parseStudioMannequinImportedActorState } from "./studio-mannequin-imported-state";
import { useStudioMannequinStateSnapshots } from "./useStudioMannequinStateSnapshots";

afterEach(cleanup);
function actor(id: string) {
  const result = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1",
    model: { id, name: "직접 만든 모델.glb", mime: "model/gltf-binary", byteSize: 2000, hash: "sha256:" + "a".repeat(64),
      rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" },
    joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((joint, index) => [joint, "0/" + index])),
  });
  if (!result) throw new Error("Invalid test attachment"); return result;
}
function setup() {
  const base = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
  const partner: StudioMannequinPersistentPartner = { ...base, offset: [1, 0, 0], yawRad: 0 };
  const stateRef: { current: StudioMannequinPersistentState } = { current: { ...base, partner } };
  const partnerRef: { current: StudioMannequinPersistentPartner | null } = { current: partner }, revisionRef = { current: 0 };
  const resetPartnerHistory = vi.fn(), clearPoseHistory = vi.fn();
  const hook = renderHook(() => useStudioMannequinStateSnapshots({
    readSnapshot: () => stateRef.current, writeSnapshot: state => { stateRef.current = state; },
    readPartner: () => partnerRef.current, writePartner: partner => { partnerRef.current = partner; },
    markEdited: () => { revisionRef.current += 1; }, readRig: () => undefined, resetPartnerHistory, clearPoseHistory,
  }));
  return { ...hook, stateRef, partner, revisionRef, resetPartnerHistory, clearPoseHistory };
}
describe("모델 metadata의 정본 snapshot 수명", () => {
  it("같은 리그의 복원은 문서 이력을 유지하고, 다른 리그나 외부 상대 제거는 이전 문서 이력을 끊는다", () => {
    const s = setup(), lead = actor("lead"), partner = actor("partner");
    act(() => s.result.current.setImportedModels(undefined, false));
    expect(s.clearPoseHistory).not.toHaveBeenCalled();
    act(() => s.result.current.setImportedModels({ lead, partner }, false));
    expect(s.clearPoseHistory).toHaveBeenCalledTimes(1);
    act(() => s.result.current.setImportedModels({ lead: actor("lead"), partner: actor("partner") }, false));
    expect(s.clearPoseHistory).toHaveBeenCalledTimes(1);
    act(() => s.result.current.setImportedModels({ lead: actor("replacement"), partner }, true));
    expect(s.clearPoseHistory).toHaveBeenCalledTimes(2);
    act(() => s.result.current.commitDuoPartnerState(null, true));
    expect(s.clearPoseHistory).toHaveBeenCalledTimes(3);
    act(() => s.result.current.setImportedModels(undefined, false));
    expect(s.clearPoseHistory).toHaveBeenCalledTimes(4);
  });

  it("상대 인물을 지운 뒤 기본 인물을 다시 만들어도 옛 모델은 되살아나지 않고 주인공 모델은 유지된다", () => {
    const s = setup(), lead = actor("lead-model"), partner = actor("partner-model");
    act(() => { s.result.current.setImportedModels({ lead, partner }, true); });
    expect(s.stateRef.current.imported).toEqual({ lead, partner });
    act(() => { s.result.current.commitDuoPartnerState(null, true); });
    expect(s.result.current.importedModelsRef.current).toEqual({ lead });
    expect(s.stateRef.current.partner).toBeUndefined();
    act(() => { s.result.current.commitDuoPartnerState(s.partner, true); });
    expect(s.stateRef.current.imported).toEqual({ lead }); expect(s.revisionRef.current).toBe(3);
  });
  it("원자적 복원의 새 partner 모델은 non-null partner 적용에서 보존한다", () => {
    const s = setup(), partner = actor("restored-model");
    act(() => { s.result.current.setImportedModels({ partner }, false); s.result.current.commitDuoPartnerState(s.partner, false); });
    expect(s.stateRef.current.imported).toEqual({ partner }); expect(s.revisionRef.current).toBe(0);
    act(() => { s.result.current.commitDuoPartnerState(null, false); });
    expect(s.result.current.importedModelsRef.current).toBeUndefined(); expect(s.stateRef.current.imported).toBeUndefined();
  });
  it("명시적으로 상대 모델을 바꿀 때만 현재 pose를 보존하며 이전 모델의 history를 초기화한다", () => {
    const s = setup(), partner = actor("partner-model"), lead = actor("lead-model");
    act(() => { s.result.current.setImportedModels({ partner }, true); });
    expect(s.resetPartnerHistory).toHaveBeenCalledExactlyOnceWith(s.partner);
    expect(s.stateRef.current.partner).toEqual(s.partner);
    act(() => { s.result.current.setImportedModels({ lead, partner }, true); });
    expect(s.resetPartnerHistory).toHaveBeenCalledTimes(1);
    act(() => { s.result.current.setImportedModels({ lead, partner: actor("restored-partner") }, false); });
    expect(s.resetPartnerHistory).toHaveBeenCalledTimes(1);
    act(() => { s.result.current.setImportedModels({ lead }, true); });
    expect(s.resetPartnerHistory).toHaveBeenCalledTimes(2);
    expect(s.stateRef.current.partner).toEqual(s.partner);
  });
});

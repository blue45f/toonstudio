import { describe, expect, it } from "vitest";

import { STUDIO_MANNEQUIN_JOINT_IDS } from "../studio-mannequin-model";
import { parseStudioMannequinImportedJointPaths } from "./studio-mannequin-imported-paths";
import { parseStudioMannequinImportedActorState, parseStudioMannequinImportedState } from "./studio-mannequin-imported-state";

function fixture() {
  const joints = Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, "0/" + index]));
  const model = { id: "model-1", name: "직접 만든 테스트 모델.glb", mime: "model/gltf-binary", byteSize: 2_000_000,
    hash: "sha256:" + "a".repeat(64), rights: { status: "owned", commercialUse: true, attributionRequired: false }, source: "upload" };
  return { version: 1, model, joints, calibration: "canonical-rest-v1" };
}
describe("포저의 공개 모델 attachment와 관절 경로 직렬화", () => {
  it("정본 attachment와 17~19개 경로를 검증하고 양쪽 인물을 읽기 전용으로 보존한다", () => {
    const actor = parseStudioMannequinImportedActorState(fixture());
    expect(actor).not.toBeNull();
    const state = parseStudioMannequinImportedState({ lead: actor, partner: actor });
    expect(state?.lead?.model.hash).toBe("sha256:" + "a".repeat(64));
    expect(state?.partner?.joints.leftHand).toBe(fixture().joints.leftHand);
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state?.lead?.joints)).toBe(true);
  });
  it("개인 저장 key/URL이나 모르는 보정 버전을 문서 확장 필드로 받아들이지 않는다", () => {
    const valid = fixture();
    expect(parseStudioMannequinImportedActorState({ ...valid, storageId: "private-store-key" })).toBeNull();
    expect(parseStudioMannequinImportedActorState({ ...valid, url: "blob:private" })).toBeNull();
    expect(parseStudioMannequinImportedActorState({ ...valid, calibration: "unimplemented" })).toBeNull();
    expect(parseStudioMannequinImportedActorState({ ...valid, model: { ...valid.model, hash: "unverified" } })).toBeNull();
    expect(parseStudioMannequinImportedState({ lead: valid, extra: valid })).toBeNull();
  });
  it("누락·중복·비정규·과도한 경로는 거절하고 쇄골 두 개만 선택적으로 허용한다", () => {
    const { joints } = fixture();
    const { leftShoulder: _left, rightShoulder: _right, ...withoutShoulders } = joints;
    expect(parseStudioMannequinImportedJointPaths(withoutShoulders)).not.toBeNull();
    expect(parseStudioMannequinImportedJointPaths({ ...withoutShoulders, head: undefined })).toBeNull();
    expect(parseStudioMannequinImportedJointPaths({ ...joints, head: joints.pelvis })).toBeNull();
    expect(parseStudioMannequinImportedJointPaths({ ...joints, head: "00/1" })).toBeNull();
    expect(parseStudioMannequinImportedJointPaths({ ...joints, head: "1/".repeat(300) + "1" })).toBeNull();
  });
});

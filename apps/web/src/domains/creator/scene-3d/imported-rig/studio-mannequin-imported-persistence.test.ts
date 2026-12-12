import { describe, expect, it } from "vitest";

import { clampStudioMannequinFingerPose, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS } from "../studio-mannequin-model";
import {
  createStudioMannequinRestPose,
  encodeStudioMannequinShareHash,
  normalizeStudioMannequinPose,
  parseStudioMannequinShareHash,
  parseStudioMannequinState,
  serializeStudioMannequinState,
  STUDIO_MANNEQUIN_STATE_DOC_KIND,
  type StudioMannequinPersistentState,
} from "../studio-mannequin-poses";
import { importStudioMannequinStateWithDiagnostics, parseStudioMannequinShareHashWithDiagnostics } from "../studio-mannequin-semantic-persistence";
import { parseStudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

function actor() {
  const result = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1",
    model: { id: "model-1", name: "직접 만든 모델.glb", mime: "model/gltf-binary", byteSize: 2000, hash: "sha256:" + "a".repeat(64),
      rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" },
    joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, "0/" + index])),
  });
  if (!result) throw new Error("Invalid test attachment");
  return result;
}
function base(): StudioMannequinPersistentState { return { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() }; }

describe("정본 포저 문서의 가져온 모델 v4 계약", () => {
  it("기존 v1·v2·v3 문서 형식과 roundtrip을 유지한다", () => {
    const lead = base(), partner = { ...base(), offset: [1, 0, 0] as const, yawRad: 0 };
    for (const [version, state] of [[1, lead], [2, { ...lead, partner }], [3, { ...lead, rig: { cameraFovDeg: 40 } }]] as const) {
      const serialized = serializeStudioMannequinState(state);
      expect(JSON.parse(serialized).version).toBe(version);
      const restored = parseStudioMannequinState(serialized);
      expect(restored).not.toBeNull(); expect(restored?.imported).toBeUndefined();
      if (!restored) throw new Error("Legacy state did not restore");
      expect(serializeStudioMannequinState(restored)).toBe(serialized);
    }
  });
  it("v4에 실제 pose·양쪽 모델의 공개 권한·매핑을 보존하고 내부 key는 쓰지 않는다", () => {
    const model = actor(), state = { ...base(), partner: { ...base(), offset: [1, 0, 0] as const, yawRad: 0.2 }, imported: { lead: model, partner: model } };
    const serialized = serializeStudioMannequinState(state), restored = parseStudioMannequinState(serialized);
    expect(JSON.parse(serialized).version).toBe(4); expect(restored?.imported).toEqual(state.imported);
    expect(restored?.pose).toEqual(state.pose);
    const canonical = parseStudioMannequinState(serializeStudioMannequinState({ ...base(), partner: state.partner }));
    expect(canonical?.partner).toBeDefined();
    expect(restored?.partner).toEqual(canonical?.partner);
    expect(restored?.partner?.yawRad).toBeCloseTo(state.partner.yawRad, 15);
    expect(serialized).not.toMatch(/storageId|blob:|https?:/u);
    expect(restored?.imported?.lead?.model.rights.status).toBe("unknown");
  });
  it("한글 이름의 모델과 두 인형의 손을 파일과 공유 링크에서 함께 복원한다", () => {
    const model = actor();
    const previous = { ...base(), imported: { lead: model } };
    expect(serializeStudioMannequinState(previous)).toBe(
      JSON.stringify({ kind: STUDIO_MANNEQUIN_STATE_DOC_KIND, version: 4, ...previous }),
    );
    const hands = {
      fingerPose: clampStudioMannequinFingerPose({ left: { thumb: [30, 40, 50] } }),
      leftSplayDeg: { thumb: 20 }, rightSplayDeg: { index: -5 },
    };
    const state = {
      ...previous, hands,
      partner: { ...base(), offset: [1, 0, 0] as const, yawRad: 0, hands: { ...hands, leftSplayDeg: { ring: -17 } } },
      rig: { cameraFovDeg: 40 },
      imported: { lead: model, partner: model },
    };
    const json = serializeStudioMannequinState(state);
    const hash = encodeStudioMannequinShareHash(state);
    expect(parseStudioMannequinState(json)).toEqual(state);
    expect(parseStudioMannequinShareHash(hash)).toEqual(state);
    for (const entry of [importStudioMannequinStateWithDiagnostics(json), parseStudioMannequinShareHashWithDiagnostics(hash)]) {
      expect(entry).toMatchObject({ ok: true, sourceFormat: "state-v4", state });
    }
  });
  it("partner 없는 모델·매핑 안 된 쇄골 pose·24KiB 초과 문서는 거절한다", () => {
    const model = actor(), withoutShoulders = { ...model, joints: { ...model.joints } };
    delete withoutShoulders.joints.leftShoulder; delete withoutShoulders.joints.rightShoulder;
    expect(() => serializeStudioMannequinState({ ...base(), imported: { partner: model } })).toThrow();
    expect(() => serializeStudioMannequinState({ ...base(), pose: normalizeStudioMannequinPose({ joints: { leftShoulder: [0, 0, 0.2] } }), imported: { lead: withoutShoulders } })).toThrow();
    const valid = JSON.parse(serializeStudioMannequinState({ ...base(), imported: { lead: model } }));
    expect(parseStudioMannequinState({ ...valid, padding: "가".repeat(24 * 1024) })).toBeNull();
    expect(parseStudioMannequinState({ ...valid, imported: { lead: { ...valid.imported.lead, storageId: "private-key" } } })).toBeNull();
    expect(parseStudioMannequinState({ ...valid, imported: { partner: valid.imported.lead } })).toBeNull();
  });
});

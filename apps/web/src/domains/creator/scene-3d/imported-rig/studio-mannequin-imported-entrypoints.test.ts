import { describe, expect, it } from "vitest";

import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, STUDIO_MANNEQUIN_JOINT_IDS } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, parseStudioMannequinState, serializeStudioMannequinState, type StudioMannequinPersistentState } from "../studio-mannequin-poses";
import { importStudioMannequinStateWithDiagnostics, parseStudioMannequinShareHashWithDiagnostics } from "../studio-mannequin-semantic-persistence";
import { parseStudioMannequinImportedActorState, type StudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

function actor(role: "lead" | "partner"): StudioMannequinImportedActorState {
  const value = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1",
    model: { id: "model-" + role, name: role + "-owned-fixture.glb", mime: "model/gltf-binary", byteSize: 2000,
      hash: "sha256:" + (role === "lead" ? "a" : "b").repeat(64), source: "local-library",
      rights: { status: "unknown", commercialUse: false, attributionRequired: false } },
    joints: Object.fromEntries(STUDIO_MANNEQUIN_JOINT_IDS.map((id, index) => [id, "0/" + index])),
  });
  if (!value) throw new Error("The owned entrypoint fixture descriptor is invalid.");
  return value;
}

function importedState(duo: boolean): StudioMannequinPersistentState {
  const rest = createStudioMannequinRestPose();
  const partner: NonNullable<StudioMannequinPersistentState["partner"]> = {
    params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    pose: { ...rest, joints: { ...rest.joints, rightUpperArm: [0, 0, -Math.PI / 4] } },
    offset: [1, 0, 0], yawRad: 0.2,
  };
  return { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    pose: { ...rest, joints: { ...rest.joints, leftUpperArm: [0, 0, Math.PI / 4] }, pelvisOffset: [0.1, 0, 0] },
    rig: { cameraFovDeg: 40 }, ...(duo ? { partner } : {}),
    imported: { lead: actor("lead"), ...(duo ? { partner: actor("partner") } : {}) } };
}

function canonical(json: string): StudioMannequinPersistentState {
  const value = parseStudioMannequinState(json);
  if (!value) throw new Error("The canonical document fixture did not parse.");
  return value;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a document object.");
  return Object.fromEntries(Object.entries(value));
}

function entries(json: string) {
  // 기존 공유 코덱의 btoa 계약만 사용한다. 이 ASCII fixture로 UTF-8 지원을 주장하지 않는다.
  if ([...json].some(character => character.charCodeAt(0) > 127)) throw new Error("The share fixture must remain ASCII.");
  const options = { fallbackParams: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS };
  const file = importStudioMannequinStateWithDiagnostics(json, options);
  const shared = parseStudioMannequinShareHashWithDiagnostics("#mannequin=" + encodeURIComponent(btoa(json)), options);
  if (!shared) throw new Error("The existing mannequin share prefix was not recognized.");
  return [file, shared];
}

describe("가져온 모델 v4 문서의 실제 파일·공유 진입 계약", () => {
  it("단일·두 인물의 공개 모델과 rig 및 45도 포즈를 두 진입점에서 보존한다", () => {
    for (const duo of [false, true]) {
      const authored = importedState(duo), json = serializeStudioMannequinState(authored), expected = canonical(json);
      expect(authored.pose.joints.leftUpperArm?.[2]).toBe(Math.PI / 4);
      expect(record(JSON.parse(json)).version).toBe(4);
      for (const result of entries(json)) {
        expect(result).toMatchObject({ ok: true, sourceFormat: "state-v4" });
        if (!result.ok) throw new Error("A canonical v4 document was rejected: " + result.reason);
        expect(result.state).toEqual(expected);
        expect(result.state.imported).toEqual(authored.imported);
        expect(result.state.pose).toEqual(expected.pose);
        expect(result.state.partner).toEqual(expected.partner);
        expect(result.state.rig).toEqual(expected.rig);
        expect(serializeStudioMannequinState(result.state)).toBe(serializeStudioMannequinState(expected));
      }
    }
  });

  it("중복 관절 경로·private metadata와 미지원 v5를 기본 인형으로 바꾸지 않고 거절한다", () => {
    const document = record(JSON.parse(serializeStudioMannequinState(importedState(true))));
    const imported = record(document.imported), lead = record(imported.lead), joints = record(lead.joints);
    if (typeof joints.pelvis !== "string") throw new Error("The fixture pelvis mapping is absent.");
    const invalid = [
      { reason: "invalid-shape", document: { ...document, imported: { ...imported,
        lead: { ...lead, joints: { ...joints, head: joints.pelvis } } } } },
      { reason: "invalid-shape", document: { ...document, imported: { ...imported,
        lead: { ...lead, storageId: "private-model-storage-key" } } } },
      { reason: "unsupported-version", document: { ...document, version: 5 } },
    ];
    for (const value of invalid) {
      for (const result of entries(JSON.stringify(value.document))) {
        expect(result).toMatchObject({ ok: false, reason: value.reason });
        expect("state" in result).toBe(false);
      }
    }
  });

  it("기존 v1·v2·v3 파일과 공유 문서의 상태 및 왕복 형식을 유지한다", () => {
    const base: StudioMannequinPersistentState = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
    const cases: { version: number; state: StudioMannequinPersistentState }[] = [
      { version: 1, state: base },
      { version: 2, state: { ...base, partner: { ...base, offset: [1, 0, 0], yawRad: 0.2 } } },
      { version: 3, state: { ...base, rig: { cameraFovDeg: 40 } } },
    ];
    for (const value of cases) {
      const json = serializeStudioMannequinState(value.state), expected = canonical(json);
      expect(record(JSON.parse(json)).version).toBe(value.version);
      for (const result of entries(json)) {
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error("A supported legacy document was rejected: " + result.reason);
        expect(result.state).toEqual(expected);
        expect(result.state.imported).toBeUndefined();
        expect(serializeStudioMannequinState(result.state)).toBe(json);
      }
    }
  });
});

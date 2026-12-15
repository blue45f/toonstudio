import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import {
  createStudioShared3dSceneSession,
  inspectStudioShared3dCaptureReadiness,
} from "../workspace/shared-3d-scene-bridge";
import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { applyStudioVrmCostumeState, isStudioVrmCostumeStateApplied } from "./studio-vrm-costume-runtime";
import { isStudioVrmLinkedForgeApplied, needsStudioVrmLinkedForgeCheck } from "./studio-vrm-linked-appearance-check";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "./studio-vrm-scene-document";

function prepare(avatarForge: unknown, costume?: unknown) {
  const original = createStudioVrmSceneDocument();
  const scene = normalizeStudioVrmSceneDocument({
    ...original,
    appearance: { ...original.appearance, avatarForge, ...(costume !== undefined ? { costume } : {}) },
  });
  const session = createStudioShared3dSceneSession([{ elementId: "actor", scene }]);
  const [actor] = session.characters;
  if (!actor) throw new Error("원고 캐릭터를 읽지 못했어요.");
  return {
    actor,
    readiness: inspectStudioShared3dCaptureReadiness(session, { [actor.runtimeKey]: "ready" }),
  };
}

describe("공유 스테이지의 캐릭터 외형 검증", () => {
  it("기본 VRM에는 생성 헤어나 얼굴 조형을 요구하지 않는다", () => {
    const neutral = createAvatarForgeState();
    expect(needsStudioVrmLinkedForgeCheck(neutral)).toBe(false);
    expect(prepare(neutral).readiness.capturableElementIds).toEqual(["actor"]);
  });

  it("정본의 헤어 색상·가르마·얼굴 조형·의상 영역을 누락 없이 유지한다", () => {
    const neutral = createAvatarForgeState();
    const hair = {
      ...neutral.hair, style: "bob", frontPart: "front-see-through", frontTint: "#773322",
      shadowColor: "#48211f", accentMode: "streak", accentColor: "#ffaaff", gradientPosition: 0.4,
    };
    const costume = {
      version: 1, hidden: ["Coat"], recolor: { Shirt: "#efbc86" },
      regions: [{ key: "Shirt#m0", color: "#ffccee" }],
    };
    const { actor, readiness } = prepare({ ...neutral, hair, semanticFaceMorphs: { eyeSize: 0.4 } }, costume);
    expect(actor.scene.appearance.avatarForge).toMatchObject({ hair, semanticFaceMorphs: { eyeSize: 0.4 } });
    expect(actor.scene.appearance.costume).toEqual(costume);
    expect(actor.compatibility.previewOmissions).toEqual([]);
    expect(readiness.capturableElementIds).toEqual(["actor"]);
  });

  it.each([
    { hair: { style: "unknown" } },
    { hair: { shadowColor: "not-a-color" } },
    { hair: { unknownTint: "#eeaa44" } },
    { semanticFaceMorphs: { missing: 0.5 } },
    { legacyHipWidth: 1.1, hair: { style: "bob" } },
  ])("지원하지 않는 조형은 다른 외형이 유효해도 캡처하지 않는다 (%j)", (patch) => {
    const { actor, readiness } = prepare({ ...createAvatarForgeState(), ...patch });
    expect(actor.compatibility.previewOmissions.map((entry) => entry.code)).toEqual(["avatar-forge"]);
    expect(readiness.previewOnlyElementIds).toEqual(["actor"]);
  });

  it.each([
    { version: 2, hidden: ["Coat"], recolor: {} },
    { version: 1, hidden: ["Coat"], recolor: { Dress: "red" } },
    { version: 1, hidden: [], recolor: {}, regions: [{ key: "Jacket", color: "#112233" }] },
  ])("의상 파서에서 일부 값이 사라지면 미리보기로 제한한다 (%j)", (costume) => {
    const { actor, readiness } = prepare(createAvatarForgeState(), costume);
    expect(actor.compatibility.previewOmissions.map((entry) => entry.code)).toEqual(["costume"]);
    expect(readiness.capturableElementIds).toEqual([]);
  });

  it("실제 의상 메시의 가림·색상과 재질 번호를 대조하고 사라진 키를 거부한다", () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    const entries = [{ key: "Shirt", label: "셔츠", slot: "tops" as const, mesh }];
    const state = { hidden: ["Shirt"], recolor: { Shirt: "#884422" }, regions: { "Shirt#m0": { color: "#445599" } } };
    mesh.material.userData.__vrmCostumeRecolorApplied = true;
    expect(isStudioVrmCostumeStateApplied(entries, state)).toBe(false);
    applyStudioVrmCostumeState(entries, state);
    expect(isStudioVrmCostumeStateApplied(entries, state)).toBe(true);
    expect(isStudioVrmCostumeStateApplied(entries, { ...state, hidden: ["Missing"] })).toBe(false);
    expect(isStudioVrmCostumeStateApplied(entries, { ...state, regions: { "Shirt#m2": { color: "#445599" } } })).toBe(false);
    mesh.visible = true;
    expect(isStudioVrmCostumeStateApplied(entries, state)).toBe(false);
    mesh.visible = false;
    mesh.material.color.set("#ff0000");
    expect(isStudioVrmCostumeStateApplied(entries, state)).toBe(false);
  });

  it("준비 중인 루트의 실제 머리에 연결된 생성 메시와 원래 헤어의 숨김을 함께 검사한다", () => {
    const scene = new Group();
    const head = new Group();
    const hair = new Group();
    const portal = new Group();
    const original = new Mesh(new BoxGeometry());
    const part = new Mesh(new BoxGeometry());
    scene.visible = false;
    part.userData.toonstudioComponent = "hair";
    scene.add(head, original);
    head.add(portal);
    portal.add(hair);
    const neutral = createAvatarForgeState();
    const input = {
      scene, head, face: null, hair, hiddenHair: [original], rigRevision: 1, verifyMorphs: null,
      faceController: createStudioVrmAvatarForgeFaceController(),
      state: { ...neutral, hair: { ...neutral.hair, style: "bob" as const, replaceOriginal: true } },
    };
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(false);
    original.visible = false;
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(false);
    const noSeparateHair = { ...input, hiddenHair: [] };
    expect(isStudioVrmLinkedForgeApplied(noSeparateHair)).toBe(false);
    hair.add(part);
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(true);
    expect(isStudioVrmLinkedForgeApplied(noSeparateHair)).toBe(true);
    expect(isStudioVrmLinkedForgeApplied({ ...input, hiddenHair: null })).toBe(false);
    expect(isStudioVrmLinkedForgeApplied({
      ...noSeparateHair,
      state: { ...neutral, hair: { ...neutral.hair, style: "none", replaceOriginal: true } },
    })).toBe(false);
    original.visible = true;
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(false);
    original.visible = false;
    part.visible = false;
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(false);
    part.visible = true;
    scene.remove(head);
    expect(isStudioVrmLinkedForgeApplied(input)).toBe(false);
  });
});

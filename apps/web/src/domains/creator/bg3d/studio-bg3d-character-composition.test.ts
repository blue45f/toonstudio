import { describe, expect, it } from "vitest";

import { computeTdCameraCompositionTransform, TD_BONE_SLIDER_SPECS } from "../scene-3d/studio-3d-character-studio-suite";
import {
  buildStudioCharacterComposition, createStudioCharacterCompositionDraft,
  parseStudioCharacterCompositionDraft, resolveStudioCharacterCamera,
} from "./studio-bg3d-character-composition";

describe("캐릭터 조형의 실제 장면 데이터", () => {
  it.each(TD_BONE_SLIDER_SPECS)("$labelKo 조절이 생성 노드에 반영되고 기본 설정은 보존된다", ({ key }) => {
    const draft = createStudioCharacterCompositionDraft();
    const baseline = buildStudioCharacterComposition(draft);
    const adjusted = buildStudioCharacterComposition({ ...draft, body: { ...draft.body, [key]: 80 } });
    expect(adjusted).not.toEqual(baseline);
    expect(draft.body[key]).toBe(0);
    expect(new Set(adjusted.map((node) => node.id)).size).toBe(adjusted.length);
    for (const node of adjusted) {
      expect([...node.position, ...node.scale, ...node.rotation].every(Number.isFinite)).toBe(true);
      expect(node.scale.every((value) => value > 0)).toBe(true);
    }
  });

  it("설정한 색상·포즈·손 소품이 장면 파츠에 남는다", () => {
    const draft = createStudioCharacterCompositionDraft();
    const baseline = buildStudioCharacterComposition(draft);
    const changed = buildStudioCharacterComposition({
      ...draft, model: { ...draft.model, pose: "sword-guard", handProp: "rune-greatsword" },
      style: draft.style.map((part) => ({ ...part, mainColorHex: "#ee4433" })),
    });
    expect(changed.some((node) => node.color === "#ee4433")).toBe(true);
    expect(changed.length).toBeGreaterThan(baseline.length);
    expect(changed.find((node) => node.name === "Upper_Arm_R")?.rotation)
      .not.toEqual(baseline.find((node) => node.name === "Upper_Arm_R")?.rotation);
  });

  it("좌우 비대칭과 연결하지 않은 시선이 각각의 얼굴 노드에 반영된다", () => {
    const draft = createStudioCharacterCompositionDraft();
    const changed = buildStudioCharacterComposition({ ...draft, expression: {
      ...draft.expression, isAsymmetric: true, isDirectionLink: false,
      leftEyeIntensity: 100, rightEyeIntensity: 0, leftEyeGaze: "Left", rightEyeGaze: "Right",
    } });
    const left = changed.find((node) => node.name === "왼눈");
    const right = changed.find((node) => node.name === "오른눈");
    expect(left).toBeDefined(); expect(right).toBeDefined();
    expect(left?.scale[1]).toBeLessThan(right?.scale[1] ?? 0);
    expect(left?.position[0]).toBeLessThan(-0.045);
    expect(right?.position[0]).toBeGreaterThan(0.045);
  });

  it("북마크는 손상된 범위·중복 파츠·색상·시선을 거절한다", () => {
    const draft = createStudioCharacterCompositionDraft();
    expect(parseStudioCharacterCompositionDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
    expect(parseStudioCharacterCompositionDraft({ ...draft, body: { ...draft.body, headSize: 101 } })).toBeNull();
    expect(parseStudioCharacterCompositionDraft({ ...draft, model: { ...draft.model, headRatio: Number.NaN } })).toBeNull();
    expect(parseStudioCharacterCompositionDraft({ ...draft, style: draft.style.map(() => draft.style[0]) })).toBeNull();
    expect(parseStudioCharacterCompositionDraft({ ...draft, style: draft.style.map((part) => ({ ...part, mainColorHex: "url(secret)" })) })).toBeNull();
    expect(parseStudioCharacterCompositionDraft({ ...draft, expression: { ...draft.expression, leftEyeGaze: "invalid" } })).toBeNull();
  });

  it("카메라 합성은 구도·화각을 전달하고 클리핑 설정은 유지한다", () => {
    const transform = computeTdCameraCompositionTransform({ shotSize: "FullShot", angle: "LowAngle", position: "BackRight", lens: "WideAngle" });
    const camera = resolveStudioCharacterCamera(transform, { position: [9, 9, 9], target: [0, 0, 0], fovDegrees: 35, nearClip: 0.03, farClip: 500 });
    expect(camera.position).toEqual(transform.cameraPositionWorld);
    expect(camera.target).toEqual(transform.lookAtTargetWorld);
    expect(camera.fovDegrees).toBe(transform.fovDeg);
    expect(camera.nearClip).toBe(0.03);
    expect(camera.farClip).toBe(500);
    expect(camera.projection).toBe("perspective");
  });
});

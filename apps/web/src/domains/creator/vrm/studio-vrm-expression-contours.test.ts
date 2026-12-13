import { MToonMaterial, VRMExpression, VRMExpressionManager, VRMExpressionMorphTargetBind } from "@pixiv/three-vrm";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import { describe, expect, it, vi } from "vitest";

import { prepareStudioVrmExpressionContours } from "./studio-vrm-expression-contours";

const lids = ["eyeBlinkLeft", "eyeBlinkRight", "eyeSquint"];
const jaw = ["jawOpen", "mouthFunnel", "mouthPucker"];
function fixture() {
  const scene = new Group();
  const expressionManager = new VRMExpressionManager();
  function piece(name: string, targets: string[], x = 0.04) {
    const geometry = new BufferGeometry();
    const points = [x, 0.13, 0.05, x, 0.15, 0.05, -x, 0.14, 0.05, 0, 0.04, 0.02];
    if (name.startsWith("Eye_")) points.splice(6);
    geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = targets.map(key => {
      const attr = new Float32BufferAttribute(new Float32Array(points.length), 3);
      attr.name = "facs:" + key;
      for (let i = 0; i < attr.count; i++) attr.setY(i, -0.03);
      return attr;
    });
    const mesh = new Mesh(geometry, new MToonMaterial());
    mesh.name = "TS_" + name;
    scene.add(mesh);
    return mesh;
  }
  const head = piece("Head", [...lids, ...jaw]);
  const mouth = piece("Mouth", jaw);
  const lashes = piece("Lashes", lids);
  const brow = piece("Brow_L", lids);
  const brows = [brow, piece("Brow_R", lids)];
  const eye = piece("Eye_L", []);
  piece("Eye_R", [], -0.04);
  const body = piece("Body", []);
  function channel(name: string) {
    const expression = new VRMExpression(name);
    expressionManager.registerExpression(expression);
    return expression;
  }
  function bind(expression: VRMExpression, meshes: Mesh[], key: string, weight: number) {
    for (const mesh of meshes) {
      expression.addBind(new VRMExpressionMorphTargetBind({
        primitives: [mesh], index: mesh.morphTargetDictionary!["facs:" + key], weight,
      }));
    }
  }
  const blink = channel("blink");
  bind(blink, [head, lashes, ...brows], "eyeBlinkLeft", 1);
  bind(blink, [head, lashes, ...brows], "eyeBlinkRight", 1);
  bind(channel("happy"), [head, lashes, ...brows], "eyeSquint", 0.5);
  bind(channel("aa"), [head, mouth], "jawOpen", 0.82);
  const oh = channel("oh");
  bind(oh, [head, mouth], "jawOpen", 0.58);
  bind(oh, [head, mouth], "mouthFunnel", 0.68);
  bind(channel("surprised"), [head, mouth], "jawOpen", 0.52);
  for (const name of ["lookLeft", "lookRight", "lookUp", "lookDown"]) channel(name);
  const neutral = channel("neutral");
  const rotate = vi.fn();
  const vrm = {
    scene, expressionManager,
    meta: {
      metaVersion: "1" as const, version: "3.1.0-blazer-paint", authors: ["ToonStudio"], name: "표정 검사",
      copyrightInformation: "Original procedural webtoon hero avatar by ToonStudio", licenseUrl: "",
    },
    lookAt: { yaw: 4, pitch: 3, applier: { humanoid: {}, applyYawPitch: rotate } },
  };
  return { vrm, scene, head, body, eye, lashes, mouth, brow, neutral, rotate, manager: expressionManager };
}

describe("제작 캐릭터의 눈과 턱", () => {
  it("기본 자세와 원본을 유지하고 감는 눈의 피부를 안구 앞에 놓는다", () => {
    const { vrm, head, brow, lashes, manager, neutral } = fixture();
    const before = head.geometry.morphAttributes.position![0];
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(true);
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(false);
    expect(neutral.binds).toHaveLength(0);
    const eyelid = head.geometry.morphAttributes.position![0];
    expect(before.getY(1)).toBeCloseTo(-0.03, 6);
    expect(eyelid.getY(1)).toBe(0);
    expect(eyelid.getZ(1)).toBeGreaterThan(0);
    expect(eyelid.getY(3)).toBe(0);
    manager.setValue("blink", 1);
    manager.setValue("happy", 1);
    manager.update();
    expect(head.morphTargetInfluences?.slice(0, 3)).toEqual([1, 1, 0]);
    expect(lashes.morphTargetInfluences).toEqual([1, 1, 0]);
    expect(brow.morphTargetInfluences).toEqual([0, 0, 0]);
    expect(manager.getValue("happy")).toBe(1);
  });

  it("여러 모음의 턱 움직임을 한 번만 제한하고 원고의 수치와 약한 모음은 보존한다", () => {
    const { vrm, head, mouth, manager } = fixture();
    prepareStudioVrmExpressionContours(vrm);
    manager.setValue("aa", 0.6);
    manager.setValue("oh", 0.9);
    manager.setValue("surprised", 1);
    for (let frame = 0; frame < 3; frame++) {
      manager.update();
      const [open, funnel] = mouth.morphTargetInfluences!;
      expect(head.morphTargetInfluences?.slice(3)).toEqual(mouth.morphTargetInfluences);
      expect(open + 0.28 * funnel).toBeGreaterThan(0.7);
      expect(open + 0.28 * funnel).toBeLessThan(0.76);
      expect(manager.getValue("aa")).toBe(0.6);
      expect(manager.getValue("oh")).toBe(0.9);
    }
    manager.resetValues();
    manager.setValue("aa", 0.3);
    manager.update();
    expect(mouth.morphTargetInfluences?.[0]).toBeCloseTo(0.246);
  });

  it("빈 시선 채널을 본으로 전달하고 풀면 카메라 시선을 한 번만 복원한다", () => {
    const { vrm, manager, rotate } = fixture();
    prepareStudioVrmExpressionContours(vrm);
    manager.update();
    expect(rotate).not.toHaveBeenCalled();
    manager.setValue("lookLeft", 0.5);
    manager.setValue("lookRight", 0.25);
    manager.setValue("lookDown", 0.5);
    manager.update();
    expect(rotate).toHaveBeenCalledWith(26.5, 48);
    manager.resetValues();
    manager.update();
    manager.update();
    expect(rotate).toHaveBeenLastCalledWith(4, 3);
    expect(rotate).toHaveBeenCalledTimes(2);
  });

  it("피부의 원래 색과 질감을 유지하며 머리와 목에만 정점 음영을 넣는다", () => {
    const { vrm, head, eye, body } = fixture();
    const diffuse = head.material.color.clone();
    prepareStudioVrmExpressionContours(vrm);
    for (const skin of [head, body]) {
      const color = skin.geometry.attributes.color;
      expect(color.count).toBe(skin.geometry.attributes.position.count);
      expect(color.getY(3)).toBeLessThan(1);
      expect(skin.material.vertexColors).toBe(true);
      expect(skin.material.ignoreVertexColor).toBe(false);
      expect(skin.material.fragmentShader).toContain("diffuseColor.rgb *= vColor.rgb;");
      expect(skin.material.color.equals(diffuse)).toBe(true);
    }
    expect(eye.geometry.hasAttribute("color")).toBe(false);
  });

  it("다른 모델, 변경된 원본, 불완전한 모프에는 개입하지 않는다", () => {
    const { vrm, head, brow, scene, manager } = fixture();
    const original = head.geometry.morphAttributes.position![0];
    vrm.meta.authors = ["작가"];
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(false);
    vrm.meta.authors = ["ToonStudio"];
    vrm.meta.version = "custom";
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(false);
    vrm.meta.version = "3.0.0-hero-v3-ssot";
    scene.remove(brow);
    expect(prepareStudioVrmExpressionContours(vrm)).toBe(false);
    expect(head.geometry.morphAttributes.position![0]).toBe(original);
    expect(head.geometry.hasAttribute("color")).toBe(false);
    expect(manager.getExpression("lookUp")?.binds).toHaveLength(0);
  });
});

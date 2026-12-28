import { MToonMaterial } from "@pixiv/three-vrm";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { BackSide, Bone, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Scene, Texture } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { registerStudioBg3dManuscriptActor, renderStudioBg3dManuscriptColor, renderStudioBg3dStillColor } from "./studio-bg3d-manuscript-ink";

const request = { width: 2840, height: 2160, background: { color: "#ffffff", alpha: 1 }, includeDepth: false, manuscriptCastInk: true };
const resources = new Set<{ dispose(): void }>();
afterEach(() => { for (const item of resources) item.dispose(); resources.clear(); });

function outline(width = 0.0008) {
  const material = new MToonMaterial({ isOutline: true, side: BackSide, outlineWidthMode: "worldCoordinates", outlineWidthFactor: width });
  resources.add(material);
  return material;
}

function actor(scene: Scene, depth: number, materials: (MToonMaterial | MToonNodeMaterial)[]) {
  const root = new Group();
  const head = new Bone();
  head.position.z = -depth;
  const geometry = new BoxGeometry();
  resources.add(geometry);
  root.add(head, new Mesh(geometry, materials));
  scene.add(root);
  return { scene: root, humanoid: { getRawBoneNode: () => head }, materials };
}

describe("원고 색상 패스의 번들 배우 외곽선", () => {
  it("같은 구도의 배우별 깊이와 출력 높이에 맞추고 기존 두께와 세 배 상한을 지킨다", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(90, 1, 0.01, 100);
    const near = outline(), mid = outline(), far = outline(), thick = outline(0.003);
    registerStudioBg3dManuscriptActor(actor(scene, 0.3, [near]), "bundled");
    registerStudioBg3dManuscriptActor(actor(scene, 2, [mid, thick]), "bundled");
    registerStudioBg3dManuscriptActor(actor(scene, 10, [far]), "bundled");
    const version = mid.version;
    for (const height of [2160, 4320]) {
      renderStudioBg3dManuscriptColor({ render() {
        expect(near.outlineWidthFactor).toBe(0.0008);
        expect(thick.outlineWidthFactor).toBe(0.003);
        expect(mid.outlineWidthFactor * height / 4).toBeCloseTo(1.15);
        expect(far.outlineWidthFactor).toBe(0.0008 * 3);
        expect(mid.outlineWidthMode).toBe("worldCoordinates");
      } }, scene, camera, { ...request, height });
      expect(mid.outlineWidthFactor).toBe(0.0008);
      expect(far.outlineWidthFactor).toBe(0.0008);
      expect(mid.version).toBe(version);
    }
  });

  it("직교 줌에서는 거리와 관계없이 같은 두께로 그리고 실패 직후에도 유니폼과 텍스처를 복원한다", () => {
    const scene = new Scene();
    const camera = new OrthographicCamera(-3, 3, 3, -3, 0.01, 100);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    const a = outline(), b = outline(), mask = new Texture();
    resources.add(mask);
    a.outlineWidthMultiplyTexture = mask;
    a.uniformsNeedUpdate = false;
    b.uniformsNeedUpdate = true;
    registerStudioBg3dManuscriptActor(actor(scene, 0.25, [a]), "bundled");
    registerStudioBg3dManuscriptActor(actor(scene, 9, [b]), "bundled");
    const failure = new Error("색상 제출 실패");
    expect(() => renderStudioBg3dManuscriptColor({ render() {
      expect(a.outlineWidthFactor * request.height / 3).toBeCloseTo(1.15);
      expect(b.outlineWidthFactor).toBe(a.outlineWidthFactor);
      expect(a.outlineWidthMultiplyTexture).toBe(mask);
      throw failure;
    } }, scene, camera, request)).toThrow(failure);
    expect(a.outlineWidthFactor).toBe(0.0008);
    expect(b.outlineWidthFactor).toBe(0.0008);
    expect(a.uniformsNeedUpdate).toBe(false);
    expect(b.uniformsNeedUpdate).toBe(true);
    expect(a.outlineWidthMultiplyTexture).toBe(mask);
  });

  it("사용자 모델과 미등록 모델, 공용 재질, 몸체와 화면 좌표 선은 건드리지 않는다", () => {
    const scene = new Scene(), camera = new PerspectiveCamera(90);
    const shared = outline(), user = outline(), fake = outline(), extra = outline();
    const body = outline(), screen = outline(), disabled = outline(0), ink = outline();
    body.isOutline = false;
    screen.outlineWidthMode = "screenCoordinates";
    const model = actor(scene, 3, [shared, body, screen, disabled, ink]);
    registerStudioBg3dManuscriptActor(model, "bundled");
    const geometry = new BoxGeometry();
    resources.add(geometry);
    model.scene.add(new Mesh(geometry, extra));
    registerStudioBg3dManuscriptActor(actor(scene, 1, [shared, user]), "attachment");
    actor(scene, 2, [fake]).scene.userData.studioShared3dCharacterElementId = "주연";
    renderStudioBg3dManuscriptColor({ render() {
      expect(ink.outlineWidthFactor).toBe(0.0008 * 3);
      for (const other of [shared, user, fake, body, screen, extra]) expect(other.outlineWidthFactor).toBe(0.0008);
      expect(disabled.outlineWidthFactor).toBe(0);
    } }, scene, camera, request);
  });

  it.each([true, false])("다른 배우(표시 여부 %s)와 공유한 선은 그대로 두고 보이는 전용 선만 보완한다", visible => {
    const scene = new Scene(), camera = new PerspectiveCamera(90);
    const shared = outline(), first = outline(), second = outline();
    registerStudioBg3dManuscriptActor(actor(scene, 1, [shared, first]), "bundled");
    const other = actor(scene, 3, [shared, second]);
    other.scene.visible = visible;
    registerStudioBg3dManuscriptActor(other, "bundled");
    renderStudioBg3dManuscriptColor({ render() {
      expect(shared.outlineWidthFactor).toBe(0.0008);
      expect(first.outlineWidthFactor).toBeCloseTo(2 * 1.15 / request.height, 8);
      expect(second.outlineWidthFactor).toBe(visible ? 0.0008 * 3 : 0.0008);
    } }, scene, camera, request);
    expect([shared, first, second].map(material => material.outlineWidthFactor)).toEqual([0.0008, 0.0008, 0.0008]);
  });

  it("명시적 삽입 요청, 6패스 제외, 현재 마운트의 소유권이 모두 맞아야 보완한다", () => {
    const scene = new Scene(), camera = new PerspectiveCamera(90), material = outline();
    const model = actor(scene, 3, [material]);
    const old = registerStudioBg3dManuscriptActor(model, "bundled");
    const remove = registerStudioBg3dManuscriptActor(model, "bundled");
    old?.();
    const widths: number[] = [];
    const renderer = { render() { widths.push(material.outlineWidthFactor); } };
    renderStudioBg3dManuscriptColor(renderer, scene, camera, { ...request, manuscriptCastInk: false });
    renderStudioBg3dManuscriptColor(renderer, scene, camera, { ...request, includeDepth: true, includeSixPass: true });
    renderStudioBg3dManuscriptColor(renderer, scene, camera, request);
    remove?.();
    renderStudioBg3dManuscriptColor(renderer, scene, camera, request);
    expect(widths).toEqual([0.0008, 0.0008, 0.0008 * 3, 0.0008]);
  });
});

describe.each([
  ["WebGL", () => new MToonMaterial()],
  ["WebGPU", () => new MToonNodeMaterial()],
] as const)("장면에 배치한 %s 배우의 정지 화면", (_name, makeMaterial) => {
  it("배우마다 깊이를 적용하고, 숨은 반입 모델과 공유한 선은 제외하고, 다음 촬영의 굵기를 지킨다", () => {
    const scene = new Scene(), camera = new PerspectiveCamera(90);
    const ink = (width: number) => {
      const material = makeMaterial();
      resources.add(material);
      material.isOutline = true;
      material.outlineWidthMode = "worldCoordinates";
      material.outlineWidthFactor = width;
      return material;
    };
    const hair = ink(0.0008), skin = ink(0.0015), far = ink(0.0008), shared = ink(0.0008);
    const hidden = ink(0.0008), off = ink(0), user = ink(0.0008), screen = ink(0.0008);
    screen.outlineWidthMode = "screenCoordinates";
    const first = actor(scene, 1, [hair, hair, skin, shared, off, screen]);
    const group = new Group();
    group.add(first.scene);
    scene.add(group);
    const remove = registerStudioBg3dManuscriptActor(first, "bundled");
    registerStudioBg3dManuscriptActor(actor(scene, 3, [far]), "bundled");
    const imported = actor(scene, 1, [user, shared]);
    imported.scene.visible = false;
    registerStudioBg3dManuscriptActor(imported, "attachment");
    const other = actor(scene, 2, [hidden]);
    other.scene.visible = false;
    registerStudioBg3dManuscriptActor(other, "bundled");
    const version = hair.version;
    const failure = new Error("표시 실패");
    expect(() => renderStudioBg3dStillColor({ render() {
      expect(hair.outlineWidthFactor).toBeCloseTo(0.0024, 8);
      expect(skin.outlineWidthFactor).toBeCloseTo(0.00275, 8);
      expect(far.outlineWidthFactor).toBe(0.0008 * 3);
      for (const material of [shared, hidden, user, screen]) expect(material.outlineWidthFactor).toBe(0.0008);
      expect(off.outlineWidthFactor).toBe(0);
      throw failure;
    } }, scene, camera, 1000)).toThrow(failure);
    expect(hair.outlineWidthFactor).toBe(0.0008);
    expect(hair.version).toBe(version);
    expect(skin.outlineWidthFactor).toBe(0.0015);
    expect(far.outlineWidthFactor).toBe(0.0008);
    renderStudioBg3dManuscriptColor({ render() {
      expect(hair.outlineWidthFactor).toBeCloseTo(2 * 1.15 / request.height, 8);
    } }, scene, camera, request);
    remove?.();
    renderStudioBg3dStillColor({ render() { expect(hair.outlineWidthFactor).toBe(0.0008); } }, scene, camera, 1000);
  });
});

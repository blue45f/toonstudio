import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { assertStudioBg3dMaterialCapture } from "./studio-bg3d-material-capture-policy";
import { StudioBg3dMaterialCaptureError } from "./studio-bg3d-material-errors";
import { recoverStudioBg3dCaptureOrRethrow, resolveStudioBg3dInsertFailureMessage } from "./studio-bg3d-fallback-raster";
import { loadStudioBg3dMaterialImages, type StudioBg3dMaterialImageLoader } from "./studio-bg3d-material-images";
import { collectStudioBg3dMaterialSlots, readStudioBg3dMaterialSurfaceHit, resolveStudioBg3dMaterialMesh, stampStudioBg3dMaterialSources } from "./studio-bg3d-material-slots";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import { materialFixture, MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";

const disposals: (() => void)[] = [];
afterEach(() => { for (const dispose of disposals.splice(0).reverse()) dispose(); vi.restoreAllMocks(); });
function fixture() { const value = materialFixture(); disposals.push(value.dispose); return value; }
function mesh(root: THREE.Object3D, path: readonly number[]): THREE.Mesh {
  const value = resolveStudioBg3dMaterialMesh(root, path); if (!value) throw new Error("실제 메시 필요"); return value;
}
function standard(object: THREE.Mesh, slot = 0): THREE.MeshStandardMaterial {
  const value: THREE.Material | undefined = Array.isArray(object.material) ? object.material[slot] : object.material;
  if (!(value instanceof THREE.MeshStandardMaterial)) throw new Error("PBR 재질 필요"); return value;
}
async function cloned(f: ReturnType<typeof fixture>) { const value = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(value.dispose); return value; }
function apply(f: ReturnType<typeof fixture>, root: THREE.Object3D, definition: StudioBg3dMaterialDefinition) {
  const result = applyStudioBg3dSurfaceMaterials({ root, sourceRoot: f.a.root, attachmentHash: f.attachmentA.hash,
    editing: { version: 1, definitions: [definition] }, sources: f.sources, images: new Map() });
  disposals.push(result.dispose); return result;
}
describe("실제 Three 표면 재질 적용과 자원 소유권", () => {
  it("같은 GLTF 인덱스의 메시별 vertex-color 재질 변형을 유지하며 공유 값만 편집한다", async () => {
    const f = fixture(), plain = f.a.shared.clone(); disposals.push(() => plain.dispose());
    f.a.shared.vertexColors = true;
    f.a.multi.geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(f.a.multi.geometry.getAttribute("position").count * 3).fill(1), 3));
    f.a.single.material = plain;
    stampStudioBg3dMaterialSources(f.a.root, new Map([[f.a.shared, { materials: 0 }], [plain, { materials: 0 }], [f.a.distinct, { materials: 1 }]]));
    const row = collectStudioBg3dMaterialRows(f.document, f.sources)[0]; if (!row) throw new Error("재질 없음");
    const plan = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: row,
      definition: { ...row.definition, settings: { ...row.definition.settings, roughness: 0.35 } } });
    expect(plan.affectedNodeIds).toEqual(["first", "second"]);
    const clone = await cloned(f), definition = plan.document.materialEditing?.definitions[0]; if (!definition) throw new Error("공유 정의 없음");
    apply(f, clone.root, definition);
    expect(standard(mesh(clone.root, [0, 0]))).toMatchObject({ vertexColors: true, roughness: 0.35 });
    expect(standard(mesh(clone.root, [1]))).toMatchObject({ vertexColors: false, roughness: 0.35 });
  });
  it("공유 원본의 모든 슬롯에 조정값을 적용하고 복제본·원본·다른 재질의 소유권은 분리한다", async () => {
    const f = fixture(), clone = await cloned(f), sibling = await cloned(f);
    const definition = { ...f.target.definition, settings: { ...f.target.definition.settings, colorMode: "replace", color: "#112233", colorStrength: 1, roughness: 0.2, metalness: 0.7 } } satisfies StudioBg3dMaterialDefinition;
    const first = mesh(clone.root, [0, 0]), single = mesh(clone.root, [1]);
    const before = first.material, otherBefore = standard(first, 1);
    const application = apply(f, clone.root, definition);
    expect(application.appliedSlots).toBe(2);
    expect(standard(first)).toMatchObject({ roughness: 0.2, metalness: 0.7 });
    expect(standard(first).color.getHexString()).toBe("112233"); expect(standard(single).color.getHexString()).toBe("112233");
    expect(standard(first, 1)).toBe(otherBefore);
    expect(standard(mesh(sibling.root, [0, 0])).color.getHexString()).toBe("884422");
    expect(f.a.shared.color.getHexString()).toBe("884422");
    application.dispose(); expect(first.material).toBe(before);
  });
  it("선택한 슬롯의 고유 정의는 같은 메시의 다른 슬롯과 같은 원본을 쓰는 다른 메시를 바꾸지 않는다", async () => {
    const f = fixture(), clone = await cloned(f), single = mesh(clone.root, [1]), singleBefore = single.material;
    const definition = { ...f.target.definition, id: "local:1", settings: { ...f.target.definition.settings, roughness: 0.1 } };
    const application = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.a.root, attachmentHash: f.attachmentA.hash,
      bindings: [{ surfaceId: f.target.surfaceId, materialId: "local:1" }], editing: { version: 1, definitions: [definition] }, sources: f.sources, images: new Map() });
    disposals.push(application.dispose);
    expect(application.appliedSlots).toBe(1); expect(standard(mesh(clone.root, [0, 0])).roughness).toBe(0.1);
    expect(single.material).toBe(singleBefore);
  });
  it("기존 UV 행렬에 상대 변환을 합성하고 캐시 Texture·Source.version을 변경하지 않는다", async () => {
    const f = fixture(), texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    disposals.push(() => texture.dispose()); f.a.shared.map = texture;
    texture.matrixAutoUpdate = false; texture.matrix.set(1, 0.25, 0.2, 0, 2, 0.3, 0, 0, 1);
    const sourceMatrix = texture.matrix.clone(), sourceVersion = texture.source.version, textureVersion = texture.version;
    const clone = await cloned(f), definition = { ...f.target.definition, uv: { scaleX: 2, scaleY: 3, offsetX: 0.1, offsetY: -0.2, rotationDegrees: 30 } };
    const application = apply(f, clone.root, definition), applied = standard(mesh(clone.root, [0, 0])).map;
    if (!applied) throw new Error("적용한 텍스처 없음");
    const expected = sourceMatrix.clone().multiply(new THREE.Matrix3().setUvTransform(0.1, -0.2, 2, 3, Math.PI / 6, 0, 0));
    applied.matrix.elements.forEach((value, index) => expect(value).toBeCloseTo(expected.elements[index], 12));
    expect(applied).not.toBe(texture); expect(applied.source).not.toBe(texture.source); expect(applied.source.data).toBe(texture.source.data);
    expect(texture.matrix.equals(sourceMatrix)).toBe(true); expect(texture.source.version).toBe(sourceVersion); expect(texture.version).toBe(textureVersion);
    const originalDispose = vi.spyOn(texture, "dispose"), ownedDispose = vi.spyOn(applied, "dispose");
    application.dispose(); application.dispose();
    expect(ownedDispose).toHaveBeenCalledOnce(); expect(originalDispose).not.toHaveBeenCalled();
  });
  it("뒤쪽 표면 준비가 실패하면 앞쪽 준비 자원도 해제하고 실제 메시에는 일부 결과를 설치하지 않는다", async () => {
    const f = fixture(), clone = await cloned(f), first = mesh(clone.root, [0, 0]), second = mesh(clone.root, [1]);
    const before = [first.material, second.material], texture = new THREE.Texture(); disposals.push(() => texture.dispose());
    f.a.single.geometry.deleteAttribute("uv");
    const materialDispose = vi.spyOn(THREE.Material.prototype, "dispose"), textureDispose = vi.spyOn(THREE.Texture.prototype, "dispose");
    expect(() => applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.a.root, attachmentHash: f.attachmentA.hash,
      editing: { version: 1, definitions: [{ ...f.target.definition, image: MATERIAL_TEST_PNG }] }, sources: f.sources,
      images: new Map([[MATERIAL_TEST_PNG.dataUrl, texture]]) })).toThrow(/좌표/);
    expect(first.material).toBe(before[0]); expect(second.material).toBe(before[1]);
    expect(materialDispose).toHaveBeenCalledOnce(); expect(textureDispose).toHaveBeenCalledOnce();
    expect(materialDispose.mock.instances).not.toContain(f.a.shared); expect(textureDispose.mock.instances).not.toContain(texture);
  });
  it("재질 이름과 clone UUID가 바뀌어도 실제 클릭 face의 materialIndex와 메시 경로를 정확히 추출한다", async () => {
    const f = fixture(), clone = await cloned(f), owner = new THREE.Group(); owner.userData.studioBg3dEntityId = "first"; owner.add(clone.root);
    const target = mesh(clone.root, [0, 0]); target.name = "다른 이름";
    expect(target.uuid).not.toBe(f.a.multi.uuid);
    expect(readStudioBg3dMaterialSurfaceHit("first", { object: target, face: { materialIndex: 1 } })).toBe("mesh:0.0:slot:1");
    expect(readStudioBg3dMaterialSurfaceHit("second", { object: target, face: { materialIndex: 1 } })).toBeNull();
    expect(readStudioBg3dMaterialSurfaceHit("first", { object: target, face: null })).toBeNull();
    clone.root.visible = false;
    expect(readStudioBg3dMaterialSurfaceHit("first", { object: target, face: { materialIndex: 0 } })).toBeNull();
    expect(collectStudioBg3dMaterialSlots(f.a.root).map((slot) => slot.materialKey)).toEqual(["gltf:0", "gltf:1", "gltf:0"]);
  });
  it("중복 사용자 이미지는 한 번 로드하고 다음 이미지 실패 시 이미 확보한 텍스처를 해제한다", async () => {
    const f = fixture(), texture = new THREE.Texture(), dispose = vi.spyOn(texture, "dispose");
    const loader = vi.fn(async () => texture);
    const definition = { ...f.target.definition, image: MATERIAL_TEST_PNG };
    const resources = await loadStudioBg3dMaterialImages({ version: 1, definitions: [definition, { ...definition, id: "local:1" }] }, loader);
    expect(loader).toHaveBeenCalledOnce(); resources.dispose(); resources.dispose(); expect(dispose).toHaveBeenCalledOnce();
    const nextTexture = new THREE.Texture(), nextDispose = vi.spyOn(nextTexture, "dispose");
    const failing = vi.fn<StudioBg3dMaterialImageLoader>().mockResolvedValueOnce(nextTexture).mockRejectedValueOnce(new Error("decode failed"));
    await expect(loadStudioBg3dMaterialImages({ version: 1, definitions: [definition,
      { ...definition, id: "local:1", image: { ...MATERIAL_TEST_PNG, dataUrl: `${MATERIAL_TEST_PNG.dataUrl}other` } }] }, failing)).rejects.toThrow("decode failed");
    expect(nextDispose).toHaveBeenCalledOnce();
  });
});

describe("재질 편집 캡처 정책", () => {
  it("색·roughness·UV·투명도·양면·wireframe 편집은 실제 기하 패스로 출력한다", async () => {
    const f = fixture(), clone = await cloned(f), scene = new THREE.Scene(); scene.add(clone.root);
    const request = { width: 2, height: 2, includeDepth: true, background: { color: "#ffffff", alpha: 0 } };
    const application = apply(f, clone.root, { ...f.target.definition, settings: { ...f.target.definition.settings, roughness: 0.2 } });
    expect(() => assertStudioBg3dMaterialCapture(scene, request)).not.toThrow();
    const edited = standard(mesh(clone.root, [0, 0]));
    for (const patch of [{ transparent: true }, { opacity: 0.5 }, { alphaTest: 0.1 }, { side: THREE.DoubleSide }, { wireframe: true }, { alphaMap: new THREE.Texture() }]) {
      Object.assign(edited, { transparent: false, opacity: 1, alphaTest: 0, side: THREE.FrontSide, wireframe: false, alphaMap: null }, patch);
      expect(() => assertStudioBg3dMaterialCapture(scene, request)).not.toThrow();
      expect(() => assertStudioBg3dMaterialCapture(scene, { ...request, includeDepth: false })).not.toThrow();
      if ("alphaMap" in patch && patch.alphaMap instanceof THREE.Texture) patch.alphaMap.dispose();
    }
    edited.alphaHash = true;
    expect(() => assertStudioBg3dMaterialCapture(scene, request)).toThrow(StudioBg3dMaterialCaptureError);
    clone.root.visible = false; expect(() => assertStudioBg3dMaterialCapture(scene, request)).not.toThrow();
    application.dispose(); clone.root.visible = true;
    expect(() => assertStudioBg3dMaterialCapture(scene, request)).not.toThrow();
  });
  it("미지원 패스 오류는 일반 DOM fallback으로 삼키지 않고 사용자에게 실제 제한을 전달한다", () => {
    const error = new StudioBg3dMaterialCaptureError();
    expect(() => recoverStudioBg3dCaptureOrRethrow(error, { width: 2, height: 2, viewportHost: null,
      background: { color: "#ffffff", alpha: 0 }, aborted: false, sixPassLocked: false })).toThrow(error);
    expect(resolveStudioBg3dInsertFailureMessage(error, "raster", false)).toBe(error.message);
  });
});

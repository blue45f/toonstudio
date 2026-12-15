import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dMaterialUvTransform } from "./studio-bg3d-scene-document";
import { applyStudioBg3dMaterialUvTransform, resolveStudioBg3dUvPaintPoint } from "./studio-bg3d-material-uv-runtime";
import { copyStudioBg3dMaterialSettings, readStudioBg3dMaterialClipboard } from "./studio-bg3d-material-clipboard";

const uv: StudioBg3dMaterialUvTransform = { scale: [2, 3], offset: [-0.15, 0.2], rotationDegrees: 30 };

describe("객체별 재질 UV 정본", () => {
  afterEach(disposeSceneGlbFixtures);
  it("기존 문서 bytes는 유지하고 선택적 UV를 저장·재열기·재질 복사에서도 보존한다", async () => {
    const { runtime } = await createSceneGlbFixture();
    const document = runtime.current.document;
    const original = serializeStudioBg3dSceneDocument(document);
    if (original === null) throw new Error("기존 문서를 직렬화하지 못했어요.");
    expect(original).not.toContain("uvTransform");
    expect(serializeStudioBg3dSceneDocument(parseStudioBg3dSceneDocument(original))).toBe(original);
    const materialOverride = { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, uvTransform: uv };
    const changed = { ...document, nodes: document.nodes.map(node => node.kind === "model" ? { ...node, materialOverride } : node) };
    const serialized = serializeStudioBg3dSceneDocument(changed);
    if (serialized === null) throw new Error("UV 문서를 직렬화하지 못했어요.");
    const decoded = parseStudioBg3dSceneDocument(serialized);
    expect(decoded?.nodes.find(node => node.kind === "model")?.materialOverride?.uvTransform).toEqual(uv);
    expect(copyStudioBg3dMaterialSettings(materialOverride)).toBe(true);
    const copied = readStudioBg3dMaterialClipboard();
    expect(copied?.uvTransform).toEqual(uv); expect(copied?.uvTransform).not.toBe(uv);
    expect(Object.isFrozen(copied?.uvTransform?.scale)).toBe(true);
    for (const invalid of [{ ...uv, scale: [-1, 1] }, { ...uv, scale: [0, 1] }, { ...uv, offset: [0, Infinity] }, { ...uv, rotationDegrees: 361 }, { ...uv, sourceUrl: "https://example.invalid/image" }]) {
      expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...changed, nodes: changed.nodes.map(node => node.kind === "model" ? { ...node, materialOverride: { ...materialOverride, uvTransform: invalid } } : node) }))).toBeNull();
    }
  });

  it("공유 이미지·Source·원본 UV·형제 재질을 그대로 두고 모든 2D 채널을 독립 변환한다", async () => {
    const texture = new THREE.DataTexture(new Uint8Array([12, 23, 34, 255]), 1, 1);
    texture.offset.set(0.12, -0.3); texture.repeat.set(0.7, 1.2); texture.rotation = 0.4; texture.channel = 1;
    const original = { matrix: texture.matrix.clone(), repeat: texture.repeat.clone(), version: texture.version, sourceVersion: texture.source.version };
    const material = new THREE.MeshStandardMaterial({ map: texture, roughnessMap: texture, normalMap: texture });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const one = await createStudioBg3dEditableThreeClone(mesh), sibling = await createStudioBg3dEditableThreeClone(mesh);
    const editable = (one.root as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const siblingMaterial = (sibling.root as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const restore = applyStudioBg3dMaterialUvTransform(one.root, uv), transformed = editable.map;
    if (!transformed) throw Error("UV 텍스처 필요");
    const dispose = vi.spyOn(transformed, "dispose"), sourceDispose = vi.spyOn(texture, "dispose");
    const expected = new THREE.Matrix3().setUvTransform(uv.offset[0], uv.offset[1], uv.scale[0], uv.scale[1], THREE.MathUtils.degToRad(uv.rotationDegrees), 0.5, 0.5)
      .multiply(new THREE.Matrix3().setUvTransform(texture.offset.x, texture.offset.y, texture.repeat.x, texture.repeat.y, texture.rotation, texture.center.x, texture.center.y));
    expect(transformed).not.toBe(texture); expect(transformed.source).not.toBe(texture.source); expect(transformed.image).toBe(texture.image);
    expect(transformed.matrix).toEqual(expected); expect(transformed.channel).toBe(1); expect(transformed.matrixAutoUpdate).toBe(false);
    expect(editable.roughnessMap).toBe(transformed); expect(editable.normalMap).toBe(transformed); expect(siblingMaterial.map).toBe(texture);
    expect(texture.matrix).toEqual(original.matrix); expect(texture.repeat).toEqual(original.repeat);
    expect(texture.version).toBe(original.version); expect(texture.source.version).toBe(original.sourceVersion);
    restore(); restore(); expect(editable.map).toBe(texture); expect(dispose).toHaveBeenCalledTimes(1); expect(sourceDispose).not.toHaveBeenCalled();
    one.dispose(); sibling.dispose(); material.dispose(); mesh.geometry.dispose(); texture.dispose();
  });

  it("수동 UV 행렬은 유지하고 환경 맵은 변환하지 않으며 새 재질 교체를 cleanup이 덮지 않는다", () => {
    const texture = new THREE.Texture(); texture.matrixAutoUpdate = false; texture.matrix.set(2, 0.3, 0.2, 0.1, 1, -0.2, 0, 0, 1);
    const environment = new THREE.CubeTexture(), material = new THREE.MeshStandardMaterial({ map: texture, envMap: environment });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material), matrix = texture.matrix.clone();
    const release = applyStudioBg3dMaterialUvTransform(mesh, { scale: [1, 1], offset: [0, 0], rotationDegrees: 0 });
    expect(material.map?.matrix).toEqual(matrix); expect(material.envMap).toBe(environment);
    const next = new THREE.Texture(); material.map = next; release(); expect(material.map).toBe(next);
    expect(() => applyStudioBg3dMaterialUvTransform(mesh, { ...uv, scale: [0, 1] })).toThrow(/범위/u);
    texture.dispose(); next.dispose(); environment.dispose(); material.dispose(); mesh.geometry.dispose();
  });

  it("UV 편집 후 표면 페인트가 보이는 텍스처 좌표와 같은 위치·반복·채널을 쓴다", () => {
    const map = new THREE.Texture(); map.wrapS = THREE.RepeatWrapping; map.wrapT = THREE.RepeatWrapping;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map }));
    const release = applyStudioBg3dMaterialUvTransform(mesh, { scale: [2, 2], offset: [0.1, 0.2], rotationDegrees: 0 });
    const hit = new THREE.Vector2(0.8, 0.4), point = resolveStudioBg3dUvPaintPoint({ object: mesh, uv: hit });
    expect(point?.x).toBeCloseTo(0.2); expect(point?.y).toBeCloseTo(0.5); expect(hit.toArray()).toEqual([0.8, 0.4]);
    if (mesh.material.map) mesh.material.map.channel = 1;
    expect(resolveStudioBg3dUvPaintPoint({ object: mesh, uv: hit })).toBeNull();
    expect(resolveStudioBg3dUvPaintPoint({ object: mesh, uv: hit, uv1: hit })?.toArray()).toEqual(point?.toArray());
    release(); mesh.material.dispose(); mesh.geometry.dispose(); map.dispose();
  });
});

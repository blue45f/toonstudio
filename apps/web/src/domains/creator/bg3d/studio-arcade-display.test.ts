import { readFileSync } from "node:fs";
import {
  Box3, ClampToEdgeWrapping, DataTexture, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, NearestFilter, Raycaster, RepeatWrapping,
  SRGBColorSpace, Vector3, type BufferGeometry, type Object3D,
} from "three";
import { expect, it, vi } from "vitest";

import { createStudioBg3dImplicitMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import { collectStudioBg3dMaterialSlots } from "./studio-bg3d-material-slots";
import { STUDIO_ARCADE_CABINET } from "./studio-catalog-prop-surface";
import { lightArcadeDisplay } from "./studio-arcade-display";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";

const bytes = readFileSync(new URL("../../../../public/assets/3d/arcade_game_cabinet.glb", import.meta.url));
const screen = "Arcade_CRTGlass", title = "Arcade_LitMarquee";

async function cabinet(materialBackend: "webgl" | "webgpu") {
  const loader = await createStudioBg3dGltfLoader({ materialBackend });
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error(name);
  const geometry: BufferGeometry = mesh.geometry, material: MeshStandardMaterial = mesh.material;
  return { mesh, geometry, material };
}

/** 둥근 모서리를 뺀 원본 앞판의 실측 좌표. -Z에서 기기를 보면 왼쪽이 로컬 +X다. */
function pixel(root: Object3D, name: string, x: number, y: number) {
  const { mesh, material } = part(root, name);
  const [w, h, dx, dy] = name === screen ? [96, 68, 0.519, 0.369] : [122, 24, 0.609, 0.119];
  const eye = mesh.localToWorld(new Vector3((0.5 - x / (w - 1)) * dx, (0.5 - y / (h - 1)) * dy, -0.45));
  const hit = new Raycaster(eye, new Vector3(0, 0, 1).transformDirection(mesh.matrixWorld)).intersectObject(root)[0];
  if (!hit?.uv || hit.object !== mesh || !(material.map instanceof DataTexture)) throw new Error(name + " 앞면이 가려졌습니다.");
  const { width, height, data } = material.map.image;
  if (!(data instanceof Uint8Array)) throw new Error("표시판에 색상 데이터가 없습니다.");
  const i = 4 * (Math.floor(hit.uv.y * height) * width + Math.floor(hit.uv.x * width));
  return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
}

it.each(["webgl", "webgpu"] as const)("%s의 기울어진 화면과 간판을 정면에서 바로 읽는다", async backend => {
  const root = (await cabinet(backend)).clone(true);
  const bounds = new Box3().setFromObject(root, true);
  const restore = lightArcadeDisplay(root);
  root.updateMatrixWorld(true);
  expect(new Box3().setFromObject(root, true)).toEqual(bounds);
  const { material } = part(root, screen);
  expect(part(root, title).material).toBe(material);
  expect(material.map).toBeInstanceOf(DataTexture);
  expect(material.emissiveMap).toBe(material.map);
  expect(material.map).toMatchObject({
    image: { width: 128, height: 96 }, colorSpace: SRGBColorSpace, flipY: false,
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: NearestFilter,
  });
  expect(material.emissiveIntensity).toBeGreaterThan(0.6);
  expect(material.emissiveIntensity + material.color.r).toBeLessThan(1);
  expect(material.roughness).toBe(1);
  expect(pixel(root, screen, 46, 21)).toBe(0xfff7c9); // 달
  expect(pixel(root, screen, 57, 31)).toBe(0x110f30); // 고양이
  expect(pixel(root, screen, 8, 30)).toBe(0xffee9b); // 창문
  expect(pixel(root, title, 35, 3)).toBe(0xffee9b); // 별
  expect(pixel(root, title, 65, 3)).toBe(0x96fffa); // 밤
  expect(pixel(root, title, 37, 18)).toBe(0xffee9b); // ㄹ 아래쪽 왼편
  expect(pixel(root, title, 55, 18)).toBe(0x281353);
  restore?.();
});

it("원본과 다른 복제본을 보존하고 표시용 자원만 한 번 해제한 뒤 다시 붙인다", async () => {
  const source = await cabinet("webgl");
  const root = source.clone(true), sibling = source.clone(true);
  const original = part(source, title), crt = part(source, screen), button = part(root, "Arcade_ActionButton_1_1");
  expect(button.material).toBe(original.material);
  const uv = original.geometry.getAttribute("uv").array.slice();
  const borrowed = [original.material, original.geometry, crt.material, crt.geometry].map(resource => vi.spyOn(resource, "dispose"));
  const restore = lightArcadeDisplay(root);
  const first = part(root, title), display = part(root, screen), image = first.material.map;
  if (!restore || !image) throw new Error("게임기의 표시 자원이 없습니다.");
  const owned = [first.geometry, display.geometry, first.material, image].map(resource => vi.spyOn(resource, "dispose"));
  expect(first.geometry).not.toBe(original.geometry);
  expect(first.material).not.toBe(original.material);
  expect(part(root, "Arcade_CoinLight_1").material).toBe(original.material);
  expect(original.material.map).toBeNull();
  expect(original.material.emissiveIntensity).toBeCloseTo(4.5);
  expect(original.geometry.getAttribute("uv").array).toEqual(uv);
  expect(part(source, screen).material.map).toBeNull();
  expect(lightArcadeDisplay(root)).toBeUndefined();
  expect(part(root, title).geometry).toBe(first.geometry);
  expect(part(root, screen).material.map).toBe(image);
  expect(part(sibling, title).material).toBe(original.material);
  const releaseSibling = lightArcadeDisplay(sibling);
  const siblingImage = part(sibling, title).material.map;
  if (!releaseSibling || !siblingImage) throw new Error("두 번째 복제본의 화면이 없습니다.");
  const disposeSiblingImage = vi.spyOn(siblingImage, "dispose");
  expect(siblingImage).not.toBe(image);
  restore();
  expect(part(root, screen).geometry).toBe(crt.geometry);
  expect(part(root, screen).material).toBe(crt.material);
  expect(part(root, title).geometry).toBe(original.geometry);
  expect(part(root, title).material).toBe(original.material);
  expect(part(sibling, screen).material.map).toBe(siblingImage);
  expect(disposeSiblingImage).not.toHaveBeenCalled();
  const releaseAgain = lightArcadeDisplay(root);
  restore();
  expect(part(root, screen).material.map).toBeInstanceOf(DataTexture);
  expect(part(root, screen).material.map).not.toBe(image);
  releaseAgain?.();
  releaseSibling();
  expect(disposeSiblingImage).toHaveBeenCalledTimes(1);
  for (const dispose of owned) expect(dispose).toHaveBeenCalledTimes(1);
  for (const dispose of borrowed) expect(dispose).not.toHaveBeenCalled();
});

it("장식이 붙은 뒤 사용자가 바꾼 화면 재질은 해제 시에도 보존한다", async () => {
  const root = (await cabinet("webgl")).clone(true);
  const crt = part(root, screen);
  const restore = lightArcadeDisplay(root);
  expect(crt.mesh.material).not.toBe(crt.material);
  const replacement = new MeshStandardMaterial();
  crt.mesh.material = replacement;
  restore?.();
  expect(crt.mesh.material).toBe(replacement);
  expect(crt.mesh.geometry).toBe(crt.geometry);
  replacement.dispose();
});

it("교체한 화면만 원래의 파란 발광을 빼고, 다른 면의 재질과 직접 설정한 발광·반복은 보존한다", async () => {
  const sourceRoot = await cabinet("webgl");
  const root = sourceRoot.clone(true), original = part(sourceRoot, screen);
  const slots = collectStudioBg3dMaterialSlots(sourceRoot);
  const crt = slots.find(slot => slot.mesh.name === screen), sign = slots.find(slot => slot.mesh.name === title);
  if (!crt || !sign) throw new Error("게임기 표면 누락");
  const { surfaceId } = crt;
  const hash = "sha256:" + STUDIO_ARCADE_CABINET.sha256;
  const image = new DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1);
  image.wrapS = image.wrapT = RepeatWrapping;
  function apply(attachmentHash: string, materialKey: string, adjust = false) {
    const base = createStudioBg3dImplicitMaterialDefinition({ attachmentHash, materialKey });
    const definition = { ...base, image: MATERIAL_TEST_PNG, ...(adjust ? {
      uv: { ...base.uv, scaleX: 2 },
      settings: { ...base.settings, emissiveIntensity: 0.43, emissiveColor: "#112233" },
    } : {}) };
    return applyStudioBg3dSurfaceMaterials({
      root, sourceRoot, attachmentHash, sources: new Map([[attachmentHash, sourceRoot]]),
      images: new Map([[MATERIAL_TEST_PNG.dataUrl, image]]), editing: { version: 1, definitions: [definition] },
      bindings: [{ surfaceId, materialId: definition.id }],
    });
  }
  const foreign = apply("sha256:" + "a".repeat(64), crt.materialKey);
  expect(part(root, screen).geometry).toBe(original.geometry);
  expect(part(root, screen).material.emissive).toEqual(original.material.emissive);
  foreign.dispose();

  const first = apply(hash, crt.materialKey);
  const edited = part(root, screen);
  expect(edited.geometry).not.toBe(original.geometry);
  expect(edited.material.map?.wrapS).toBe(ClampToEdgeWrapping);
  expect(edited.material.color.getHex()).toBe(0xffffff);
  expect(edited.material.emissive.getHex()).toBe(0);
  const release = vi.spyOn(edited.geometry, "dispose");
  first.dispose();
  first.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(part(root, screen).geometry).toBe(original.geometry);
  expect(part(root, screen).material).toBe(original.material);
  expect(image.wrapS).toBe(RepeatWrapping);

  const custom = apply(hash, crt.materialKey, true);
  const { material } = part(root, screen);
  expect(material.emissiveIntensity).toBeCloseTo(0.43);
  expect(material.emissive.getHex()).toBe(0x112233);
  expect(material.map?.wrapS).toBe(RepeatWrapping);
  expect(material.map?.matrix.elements[0]).toBe(2);
  custom.dispose();

  const borrowed = apply(hash, sign.materialKey);
  const marquee = part(sourceRoot, title).material;
  expect(part(root, screen).material.emissiveIntensity).toBe(marquee.emissiveIntensity);
  expect(part(root, screen).material.color).toEqual(marquee.color);
  borrowed.dispose();
  image.dispose();
});

it("앞면 정보가 맞지 않으면 두 판 모두 원래 상태를 유지한다", async () => {
  const root = await cabinet("webgl");
  const crt = part(root, screen), sign = part(root, title);
  sign.geometry.deleteAttribute("normal");
  expect(lightArcadeDisplay(root)).toBeUndefined();
  expect(part(root, screen).geometry).toBe(crt.geometry);
  expect(part(root, screen).material).toBe(crt.material);
  expect(part(root, title).material).toBe(sign.material);
});

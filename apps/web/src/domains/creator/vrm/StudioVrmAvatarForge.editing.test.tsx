// @vitest-environment jsdom
import { MToonMaterial, type VRM } from "@pixiv/three-vrm";
import { cleanup, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCharacterHairThumbnail } from "../character-platform/sculpt-workspace/character-hair-thumbnail-source";
import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { addAvatarForgeHairParts, disposeAvatarForgeObject } from "./studio-vrm-avatar-forge-hair-object";
import { createStudioVrmHairMToonMaterials, STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY } from "./studio-vrm-custom-part-material";
import { readStudioVrmHairPreviewSource } from "./studio-vrm-hair-preview-source";


const drawCard = vi.hoisted(() => vi.fn(async () => "blob:thumbnail"));
vi.mock("../character-platform/sculpt-workspace/character-sculpt-hair-thumbnail", () => ({ renderCharacterHairThumbnail: drawCard }));
vi.mock("@react-three/fiber", () => ({ createPortal: () => null }));
vi.mock("./studio-vrm-avatar-forge-hair-object", async (original) => {
  const actual = await original<typeof import("./studio-vrm-avatar-forge-hair-object")>();
  return { ...actual, addAvatarForgeHairParts: vi.fn(actual.addAvatarForgeHairParts), disposeAvatarForgeObject: vi.fn(actual.disposeAvatarForgeObject) };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("셰이퍼 얼굴·헤어 표면의 수명", () => {
  it("그라데이션과 염색에서 재질을 유지하고 윤기가 달라진 텍스처만 바꾼다", () => {
    const scene = new THREE.Group(), head = new THREE.Bone();
    scene.add(head);
    const getHead = (name: string) => name === "head" ? head : null;
    const vrm = { scene, humanoid: { getRawBoneNode: getHead, getNormalizedBoneNode: getHead } } as unknown as VRM;
    const controller = createStudioVrmAvatarForgeFaceController();
    const state = createAvatarForgeState("pop-twin");
    const draw = (hair: typeof state.hair) => (
      <StudioVrmAvatarForge vrm={vrm} state={{ ...state, hair }} rigRevision={0} faceController={controller} />
    );
    const view = render(draw(state.hair));
    const result = vi.mocked(addAvatarForgeHairParts).mock.results[0];
    const layers = vi.mocked(addAvatarForgeHairParts).mock.calls[0][5]?.layers;
    if (result?.type !== "return" || !result.value || !layers?.length) throw new Error("헤어 편집 표면이 없습니다.");
    const { mesh, outline } = result.value;
    const original = mesh.material, originalOutline = outline.material;
    const geometry = mesh.geometry, edge = outline.geometry;
    const release = [geometry, edge].map(buffer => vi.spyOn(buffer, "dispose"));
    const normal = geometry.getAttribute("normal");
    const color = geometry.getAttribute("color");
    if (!(normal instanceof THREE.BufferAttribute && color instanceof THREE.BufferAttribute)) throw new Error("헤어 속성이 없습니다.");
    const normalVersion = normal.version, colorVersion = color.version;
    const before = color.array.slice();
    const textures = [original.map, original.normalMap, original.matcapTexture];
    const releaseTextures = textures.map(texture => {
      if (!texture) throw new Error("헤어 텍스처가 없습니다.");
      return vi.spyOn(texture, "dispose");
    });
    original.wireframe = true;
    originalOutline.visible = false;
    for (const gradientPosition of [0.18, 0.42, 0.73]) view.rerender(draw({ ...state.hair, gradientPosition, gradientSoftness: 0.24 }));
    expect(mesh.material).toBe(original);
    expect(outline.material).toBe(originalOutline);
    expect(mesh.material.wireframe).toBe(true);
    expect(outline.material.visible).toBe(false);
    original.wireframe = false;
    originalOutline.visible = true;
    expect(color.version).toBe(colorVersion + 3);
    expect(color.array.some((v, i) => v !== before[i])).toBe(true);
    for (const dispose of releaseTextures) expect(dispose).not.toHaveBeenCalled();
    view.rerender(draw(state.hair));
    expect(color.array.every((v, i) => v === before[i])).toBe(true);

    scene.userData[STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY] = { rimColor: null, rimIntensity: 0 };
    const palette = { ...state.hair, baseColor: "#192840", tipColor: "#2a919e", shadowColor: "#101432" };
    const version = original.version;
    view.rerender(draw(palette));
    expect(mesh.material).toBe(original);
    expect(outline.material).toBe(originalOutline);
    expect(original.version).toBe(version);
    expect(original.map).toBe(textures[0]);
    expect(original.normalMap).toBe(textures[1]);
    expect(original.matcapTexture).toBe(textures[2]);
    expect(color.array.some((v, i) => v !== before[i])).toBe(true);
    for (const dispose of releaseTextures) expect(dispose).not.toHaveBeenCalled();

    const dyed = { ...palette, shine: 0.91 };
    view.rerender(draw(dyed));
    const expected = createStudioVrmHairMToonMaterials(dyed);
    try {
      expect(mesh.material).toBe(original);
      expect(outline.material).toBe(originalOutline);
      expect(original.version).toBe(version);
      expect(original.map === textures[0]).toBe(false);
      expect(original.normalMap).toBe(textures[1]);
      expect(original.matcapTexture === textures[2]).toBe(false);
      expect(releaseTextures.map(spy => spy.mock.calls.length)).toEqual([1, 0, 1]);
      expect(mesh.material.matcapFactor.equals(expected.main.matcapFactor)).toBe(true);
      expect(mesh.material.parametricRimColorFactor.equals(expected.main.parametricRimColorFactor)).toBe(true);
      expect(mesh.material.shadeColorFactor.equals(expected.main.shadeColorFactor)).toBe(true);
      expect(outline.material.outlineColorFactor.equals(expected.outline.outlineColorFactor)).toBe(true);
    } finally {
      expected.main.dispose();
      expected.outline.dispose();
      expected.ownedTextures.forEach(texture => texture.dispose());
    }
    scene.userData[STUDIO_VRM_ACTIVE_MATERIAL_FX_KEY] = { rimColor: "#b669a8", rimIntensity: 0.35 };
    view.rerender(draw({ ...dyed, tipColor: "#dbb351" }));
    expect(mesh.material.parametricRimColorFactor.getHexString()).toBe("b669a8");
    expect(mesh.material.rimLightingMixFactor).toBe(0.35);
    expect(addAvatarForgeHairParts).toHaveBeenCalledOnce();
    expect(mesh.geometry).toBe(geometry);
    expect(outline.geometry).toBe(edge);
    expect(geometry.getAttribute("normal")).toBe(normal);
    expect(normal.version).toBe(normalVersion);
    for (const dispose of release) expect(dispose).not.toHaveBeenCalled();
    const releaseMaterial = vi.spyOn(mesh.material, "dispose");
    view.unmount();
    expect(layers).toHaveLength(0);
    for (const dispose of [...release, ...releaseTextures, releaseMaterial]) expect(dispose).toHaveBeenCalledOnce();
  });

  it("원래 헤어의 임시 숨김이 첫 염색의 명암을 바꾸지 않고 원래 감춘 머리는 제외한다", () => {
    const scene = new THREE.Group(), head = new THREE.Bone();
    scene.add(head);
    const authored = new THREE.Mesh(new THREE.BufferGeometry(), new MToonMaterial({ shadingToonyFactor: 0.89 }));
    authored.name = authored.material.name = "Hair";
    const hidden = new THREE.Mesh(new THREE.BufferGeometry(), new MToonMaterial({ shadingToonyFactor: 0.61 }));
    hidden.name = hidden.material.name = "HairFront";
    hidden.visible = false;
    scene.add(authored, hidden);
    const getHead = (name: string) => name === "head" ? head : null;
    const vrm = { scene, humanoid: { getRawBoneNode: getHead, getNormalizedBoneNode: getHead } } as unknown as VRM;
    const controller = createStudioVrmAvatarForgeFaceController();
    const state = createAvatarForgeState("pop-twin");
    const draw = (baseColor: string) => (
      <StudioVrmAvatarForge vrm={vrm} state={{ ...state, hair: { ...state.hair, replaceOriginal: true, baseColor } }}
        rigRevision={0} faceController={controller} />
    );
    const view = render(draw("#59243e"));
    const result = vi.mocked(addAvatarForgeHairParts).mock.results[0];
    if (result?.type !== "return" || !result.value) throw new Error("헤어 편집 표면이 없습니다.");
    const { mesh } = result.value;
    const first = mesh.material;
    expect(first.shadingToonyFactor).toBe(0.89);
    expect(authored.visible).toBe(false);
    view.rerender(draw("#a1467f"));
    expect(mesh.material === first).toBe(true);
    expect(mesh.material.shadingToonyFactor).toBe(0.89);
    view.unmount();
    expect(authored.visible).toBe(true);
    expect(hidden.visible).toBe(false);
    for (const hair of [authored, hidden]) {
      hair.geometry.dispose();
      hair.material.dispose();
    }
  });

  it("앞머리 드래그는 정점만 교체하고 썸네일은 최종 확정 때 한 번 발행한다", async () => {
    vi.stubGlobal("WebGL2RenderingContext", class {});
    const scene = new THREE.Group();
    const head = new THREE.Bone();
    scene.add(head);
    const getHead = (name: string) => name === "head" ? head : null;
    const vrm = { scene, humanoid: { getRawBoneNode: getHead, getNormalizedBoneNode: getHead } } as unknown as VRM;
    const controller = createStudioVrmAvatarForgeFaceController();
    const defaults = createAvatarForgeState();
    const original = { ...defaults.hair, style: "bob" as const };
    const cardSpec = { kind: "hair" as const, style: original.style, bangStyle: original.bangStyle, baseColor: original.baseColor,
      tipColor: original.tipColor, length: original.length, volume: original.volume };
    function SelectedCard() {
      const ref = useRef<HTMLSpanElement>(null);
      useCharacterHairThumbnail(cardSpec, true, ref);
      return <span ref={ref} />;
    }
    const draw = (fringe: number, committed: number, baseColor = original.baseColor) => <>
      <StudioVrmAvatarForge vrm={vrm} rigRevision={0} faceController={controller}
        state={{ ...defaults, hair: { ...original, fringe, baseColor } }} thumbnailHair={{ ...original, fringe: committed, baseColor }} />
      <SelectedCard />
    </>;
    const currentMesh = (name: string) => {
      const group = vi.mocked(addAvatarForgeHairParts).mock.lastCall?.[0];
      const mesh = group?.getObjectByName(name);
      if (!(mesh instanceof THREE.Mesh)) throw new Error("편집 중인 헤어 메시가 없습니다.");
      return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    };
    const main = "ToonStudioAvatarForgeHair_AuthoredMerged";
    const outline = "ToonStudioAvatarForgeHairOutline_AuthoredMerged";
    const view = render(draw(original.fringe, original.fringe));
    const start = currentMesh(main);
    const materials = [start.material, currentMesh(outline).material];
    const releaseMaterials = materials.map(material => vi.spyOn(material, "dispose"));
    if (!start.material.map) throw new Error("헤어 결 텍스처가 없습니다.");
    const releaseMap = vi.spyOn(start.material.map, "dispose");
    const releaseGeometry = vi.spyOn(start.geometry, "dispose");
    await waitFor(() => expect(drawCard).toHaveBeenCalled());
    drawCard.mockClear();
    const revision = readStudioVrmHairPreviewSource().revision;
    for (const fringe of [0.82, 0.9, 1.09, original.fringe]) {
      view.rerender(draw(fringe, original.fringe));
      expect(currentMesh(main).material).toBe(materials[0]);
      expect(currentMesh(outline).material).toBe(materials[1]);
      expect(readStudioVrmHairPreviewSource().revision).toBe(revision);
    }
    expect(drawCard).not.toHaveBeenCalled();
    expect(currentMesh(main).geometry).not.toBe(start.geometry);
    expect(releaseGeometry).toHaveBeenCalledOnce();
    expect(releaseMap).not.toHaveBeenCalled();
    for (const release of releaseMaterials) expect(release).not.toHaveBeenCalled();
    view.rerender(draw(1.09, 1.09));
    expect(readStudioVrmHairPreviewSource().revision).toBe(revision + 1);
    expect(readStudioVrmHairPreviewSource().hair?.fringe).toBe(1.09);
    await waitFor(() => expect(drawCard).toHaveBeenCalledTimes(1));
    view.rerender(draw(1.09, 1.09, "#a45492"));
    expect(currentMesh(main).material).toBe(materials[0]);
    expect(currentMesh(outline).material).toBe(materials[1]);
    for (const release of releaseMaterials) expect(release).not.toHaveBeenCalled();
    expect(releaseMap).not.toHaveBeenCalled();
    view.unmount();
    for (const release of releaseMaterials) expect(release).toHaveBeenCalledOnce();
    expect(releaseMap).toHaveBeenCalledOnce();
  });

  it("얼굴 편집 중 헤어 버퍼와 썸네일을 유지하고 헤어 교체 때 한 번 폐기한다", () => {
    const head = new THREE.Bone();
    const scene = new THREE.Group();
    scene.add(head);
    const getBone = (name: string) => name === "head" ? head : null;
    const vrm = { scene, humanoid: { getRawBoneNode: getBone, getNormalizedBoneNode: getBone } } as unknown as VRM;
    const controller = createStudioVrmAvatarForgeFaceController();
    const start = createAvatarForgeState();
    const initial = { ...start, hair: { ...start.hair, style: "bob" as const } };
    const draw = (state: typeof start) => <StudioVrmAvatarForge vrm={vrm} rigRevision={0} faceController={controller} state={state} />;
    const view = render(draw(initial));
    const first = vi.mocked(addAvatarForgeHairParts).mock.calls[0][0];
    const mesh = first.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged");
    if (!(mesh instanceof THREE.Mesh)) throw new Error("첫 헤어 메시가 없습니다.");
    const disposeGeometry = vi.spyOn(mesh.geometry, "dispose");
    const previewRevision = readStudioVrmHairPreviewSource().revision;

    for (const headWidth of [0.92, 0.97, 1.06, 1.12]) {
      view.rerender(draw({ ...initial, face: { ...initial.face, headWidth } }));
    }
    expect(controller.getSnapshot().status).toBe("applied");
    expect(addAvatarForgeHairParts).toHaveBeenCalledTimes(1);
    expect(disposeGeometry).not.toHaveBeenCalled();
    expect(readStudioVrmHairPreviewSource().revision).toBe(previewRevision);

    const blush = { id: "blush" as const, color: "#dd9988", enabled: true, intensity: 0.5 };
    view.rerender(draw({ ...initial, faceAccents: [blush] }));
    expect(addAvatarForgeHairParts).toHaveBeenCalledTimes(1);
    expect(disposeGeometry).not.toHaveBeenCalled();

    view.rerender(draw({ ...initial, hair: { ...initial.hair, replaceOriginal: !initial.hair.replaceOriginal } }));
    expect(readStudioVrmHairPreviewSource().hair?.replaceOriginal).toBe(!initial.hair.replaceOriginal);
    expect(readStudioVrmHairPreviewSource().revision).toBeGreaterThan(previewRevision);
    expect(addAvatarForgeHairParts).toHaveBeenCalledTimes(1);
    const next = { ...initial, hair: { ...initial.hair, style: "short" as const } };
    view.rerender(draw(next));
    expect(addAvatarForgeHairParts).toHaveBeenCalledTimes(2);
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    const last = vi.mocked(addAvatarForgeHairParts).mock.calls[1][0];
    view.unmount();
    expect(disposeAvatarForgeObject).toHaveBeenCalledWith(last, expect.objectContaining({ main: expect.any(THREE.Material) }));
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCharacterHairThumbnail } from "../character-shaper/character-hair-thumbnail-source";
import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { addAvatarForgeHairParts, disposeAvatarForgeObject } from "./studio-vrm-avatar-forge-hair-object";
import { readStudioVrmHairPreviewSource } from "./studio-vrm-hair-preview-source";

import type { VRM } from "@pixiv/three-vrm";

const drawCard = vi.hoisted(() => vi.fn(async () => "blob:thumbnail"));
vi.mock("../character-shaper/character-shaper-hair-thumbnail", () => ({ renderCharacterHairThumbnail: drawCard }));
vi.mock("@react-three/fiber", () => ({ createPortal: () => null }));
vi.mock("./studio-vrm-avatar-forge-hair-object", async (original) => {
  const actual = await original<typeof import("./studio-vrm-avatar-forge-hair-object")>();
  return { ...actual, addAvatarForgeHairParts: vi.fn(actual.addAvatarForgeHairParts), disposeAvatarForgeObject: vi.fn(actual.disposeAvatarForgeObject) };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("셰이퍼 얼굴·헤어 표면의 수명", () => {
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
    expect(currentMesh(main).material).not.toBe(materials[0]);
    for (const release of releaseMaterials) expect(release).toHaveBeenCalledOnce();
    expect(releaseMap).toHaveBeenCalledOnce();
    const finalRelease = vi.spyOn(currentMesh(main).material, "dispose");
    view.unmount();
    expect(finalRelease).toHaveBeenCalledOnce();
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

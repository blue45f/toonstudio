// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createStudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { resolveStudioBg3dMaterialMesh } from "./studio-bg3d-material-slots";
import { useStudioBg3dModelSurfaceMaterials } from "./useStudioBg3dModelSurfaceMaterials";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import * as alphaShadows from "./studio-bg3d-alpha-shadows";
import * as texturePaint from "./studio-bg3d-glb-texture-paint-three";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, type StudioBg3dModelTexturePaint } from "./studio-bg3d-scene-document-types";
import { reopenStageActors } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { STAGE_GELATO } from "./studio-stage-character-props";

const disposals: (() => void)[] = [];
afterEach(() => { cleanup(); for (const dispose of disposals.splice(0).reverse()) dispose(); vi.restoreAllMocks(); });
describe("뷰포트 재질 준비·복원", () => {
  it("사건 메모는 재개방한 원고의 해시를 따르고 재질·직접 채색을 덮지 않는다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    const entry = STUDIO_STAGE_TRIPO_SET_PACK.find(item => item.id === "tripo-stage-detective-office");
    const model = f.models[0];
    if (!entry || !model) throw new Error("탐정 사무실 누락");
    const [instance] = reopenStageActors([{ ...model, modelId: entry.id }], [entry]);
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const rendering: StudioBg3dMaterialRendering = { editing: undefined, sources: f.sources, images: new Map(),
      status: "ready", attachmentHashes: new Map([[instance.modelId, "sha256:" + entry.sha256]]) };
    const input: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0] = { clone, sourceRoot: f.a.root, instance, rendering };
    const view = renderHook((props: typeof input) => useStudioBg3dModelSurfaceMaterials(props), { initialProps: input });
    const getNote = () => clone.root.getObjectByName("사건 메모");
    const first = getNote();
    if (!(first instanceof THREE.Mesh) || !(first.material instanceof THREE.MeshStandardMaterial)) throw new Error("사건 메모 누락");
    const geometry = vi.spyOn(first.geometry, "dispose"), material = vi.spyOn(first.material, "dispose");
    view.rerender({ ...input, instance: { ...instance, position: [1, 2, 3], rotation: [0, 0.8, 0] } });
    expect(getNote()).toBe(first);
    view.rerender({ ...input, instance: { ...instance, materialOverride: { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, opacityMultiplier: 0.5 } } });
    expect(getNote()).toBeUndefined();
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    const editing = { version: 1, definitions: [f.target.definition] } as const;
    view.rerender({ ...input, rendering: { ...rendering, editing } });
    expect(getNote()).toBeDefined();
    view.rerender({ ...input, rendering: { ...rendering, editing }, instance: { ...instance,
      materialSlots: [{ surfaceId: f.target.surfaceId, materialId: f.target.definition.id }] } });
    expect(view.result.current).toBe("ready");
    expect(getNote()).toBeUndefined();
    vi.spyOn(texturePaint, "applyStudioBg3dGlbTexturePaint").mockReturnValue({
      appliedTargetKeys: ["mesh-0"], resolutionCapped: false, seamBleedTargetCount: 0, dispose: vi.fn(),
    });
    view.rerender({ ...input, instance: { ...instance, modelTexturePaint: { version: 1, targets: [{ targetKey: "mesh-0",
      paint: { version: 1, strokes: [{ color: "#ee0044", size: 0.04, opacity: 1, points: [[0.3, 0.4]] }] } }] } } });
    expect(view.result.current).toBe("ready");
    expect(getNote()).toBeUndefined();
    view.rerender(input);
    expect(getNote()).toBeDefined();
    expect(f.a.root.getObjectByName("사건 메모")).toBeUndefined();
    view.unmount();
    expect(getNote()).toBeUndefined();
  });

  it("같은 젤라토의 바닥 배치에만 받침을 더하고 손에 들면 원본을 보존한 채 회수한다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    const model = f.models[0];
    if (!model) throw new Error("모델 없음");
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const original = f.a.root.children.length;
    const input: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0] = {
      clone, sourceRoot: f.a.root, instance: { ...model, position: [0, 0, 0], rotation: [0, 0, 0] },
      rendering: { editing: undefined, sources: f.sources, images: new Map(), status: "ready",
        attachmentHashes: new Map([[model.modelId, "sha256:" + STAGE_GELATO.sha256]]) },
    };
    const view = renderHook((props: typeof input) => useStudioBg3dModelSurfaceMaterials(props), { initialProps: input });
    const stand = clone.root.children[original];
    if (!(stand instanceof THREE.Mesh) || !(stand.material instanceof THREE.MeshStandardMaterial)) {
      throw new Error("받침이 없습니다.");
    }
    const geometry = vi.spyOn(stand.geometry, "dispose"), material = vi.spyOn(stand.material, "dispose");
    view.rerender({ ...input, instance: { ...input.instance, position: [1, 0, -1], rotation: [0, 1, 0] } });
    expect(clone.root.children[original]).toBe(stand);
    view.rerender({ ...input, instance: { ...input.instance, parentId: "actor", handGrip: { side: "left", before: [] } } });
    expect(clone.root.children).toHaveLength(original);
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    view.rerender(input);
    expect(clone.root.children).toHaveLength(original + 1);
    expect(f.a.root.children).toHaveLength(original);
    view.unmount();
    expect(clone.root.children).toHaveLength(original);
  });

  it("다른 모델의 연결 변경은 건너뛰고 내 해시·복제본·선화가 바뀔 때 현재 그림자만 정리한다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    f.a.shared.transparent = true;
    const instance = f.models[0]; if (!instance) throw new Error("모델 없음");
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const other = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(other.dispose);
    const target = resolveStudioBg3dMaterialMesh(clone.root, [1]), replacement = resolveStudioBg3dMaterialMesh(other.root, [1]);
    if (!target || !replacement) throw new Error("모델 표면 없음");
    const apply = vi.spyOn(clone, "applyMaterialOverride");
    const rendering: StudioBg3dMaterialRendering = { editing: undefined, sources: f.sources,
      attachmentHashes: new Map([[instance.modelId, f.attachmentA.hash]]), images: new Map(), status: "ready" };
    const input: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0] = { clone, sourceRoot: f.a.root, instance, rendering };
    const view = renderHook((props: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0]) =>
      useStudioBg3dModelSurfaceMaterials(props), { initialProps: input });
    const first = target.customDepthMaterial;
    if (!first) throw new Error("투명 재질 그림자가 없습니다.");
    const released = vi.spyOn(first, "dispose");
    const hashes = new Map(rendering.attachmentHashes); hashes.set("other-model", f.attachmentB.hash);
    view.rerender({ ...input, rendering: { ...rendering, sources: new Map(f.sources), attachmentHashes: hashes, images: new Map() } });
    expect(apply).toHaveBeenCalledOnce();
    expect(target.customDepthMaterial).toBe(first);
    const changed = { ...rendering, attachmentHashes: new Map([[instance.modelId, f.attachmentB.hash]]) };
    view.rerender({ ...input, rendering: changed });
    expect(apply).toHaveBeenCalledTimes(2);
    expect(released).toHaveBeenCalledOnce();
    expect(target.customDepthMaterial).not.toBe(first);
    view.rerender({ ...input, rendering: changed, clone: other });
    expect(target.customDepthMaterial).toBeUndefined();
    const current = replacement.customDepthMaterial;
    if (!current) throw new Error("새 모델의 그림자가 없습니다.");
    const dispose = vi.spyOn(current, "dispose");
    view.rerender({ ...input, rendering: changed, clone: other, lineArt: true });
    expect(dispose).toHaveBeenCalledOnce();
    view.rerender({ ...input, rendering: changed, clone: other, lineArt: false });
    expect(replacement.customDepthMaterial).toBeDefined();
    view.unmount();
    expect(replacement.customDepthMaterial).toBeUndefined();
    expect(released).toHaveBeenCalledOnce();
  });

  it("표면 획 추가는 기존 페인트를 갱신하고 제거할 때만 밑재질과 그림자를 다시 만든다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    const instance = f.models[0]; if (!instance) throw new Error("모델 없음");
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const apply = vi.spyOn(clone, "applyMaterialOverride");
    const shadows = vi.spyOn(alphaShadows, "installStudioBg3dAlphaShadows");
    const stroke = (x: number): StudioBg3dModelTexturePaint => ({ version: 1, targets: [{ targetKey: "mesh-0",
      paint: { version: 1, strokes: [{ color: "#ff0000", size: 0.04, opacity: 1, points: [[x, 0.5]] }] } }] });
    const dispose = vi.fn(), update = vi.fn((paint: StudioBg3dModelTexturePaint | null | undefined) => Boolean(paint));
    const paint = vi.spyOn(texturePaint, "applyStudioBg3dGlbTexturePaint").mockReturnValue({
      appliedTargetKeys: ["mesh-0"], resolutionCapped: false, seamBleedTargetCount: 0, dispose, update,
    });
    const view = renderHook<string, { layer?: StudioBg3dModelTexturePaint }>(({ layer }) =>
      useStudioBg3dModelSurfaceMaterials({ clone, sourceRoot: f.a.root, instance: { ...instance, modelTexturePaint: layer } }),
    { initialProps: { layer: stroke(0.4) } });
    const next = stroke(0.5);
    view.rerender({ layer: next });
    expect(view.result.current).toBe("ready");
    expect(update).toHaveBeenCalledWith(next);
    expect(dispose).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledOnce();
    expect(shadows).toHaveBeenCalledOnce();
    view.rerender({});
    expect(view.result.current).toBe("ready");
    expect(dispose).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(shadows).toHaveBeenCalledTimes(2);
    expect(paint).toHaveBeenCalledOnce();
    view.unmount();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("이미지 준비 전 ready를 내지 않고 실제 표면에 적용한 뒤 ready, 실패·unmount 시 원래 재질로 복원한다", async () => {
    const f = materialFixture(); disposals.push(f.dispose);
    const clone = await createStudioBg3dEditableThreeClone(f.a.root); disposals.push(clone.dispose);
    const target = resolveStudioBg3dMaterialMesh(clone.root, [0, 0]); if (!target) throw new Error("clone 표면 없음");
    const before = target.material, instance = f.models[0]; if (!instance) throw new Error("모델 없음");
    const definition = { ...f.target.definition, settings: { ...f.target.definition.settings, colorMode: "replace", color: "#123456", colorStrength: 1 } } satisfies typeof f.target.definition;
    const ready: StudioBg3dMaterialRendering = { editing: { version: 1, definitions: [definition] }, sources: f.sources,
      attachmentHashes: new Map([[instance.modelId, f.attachmentA.hash]]), images: new Map(), status: "ready" };
    const view = renderHook(({ rendering }: { rendering: StudioBg3dMaterialRendering }) =>
      useStudioBg3dModelSurfaceMaterials({ clone, sourceRoot: f.a.root, instance, rendering }),
    { initialProps: { rendering: { ...ready, status: "pending" } } });
    expect(view.result.current).toBe("pending"); expect(target.material).toBe(before);
    view.rerender({ rendering: ready }); expect(view.result.current).toBe("ready");
    const material: THREE.Material | undefined = Array.isArray(target.material) ? target.material[0] : target.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error("실제 적용한 PBR 재질 없음");
    expect(material.color.getHexString()).toBe("123456");
    const release = vi.spyOn(material, "dispose");
    view.rerender({ rendering: { ...ready, attachmentHashes: new Map(ready.attachmentHashes) } });
    expect(release).not.toHaveBeenCalled();
    view.rerender({ rendering: { ...ready, attachmentHashes: new Map() } });
    expect(view.result.current).toBe("failed"); expect(target.material).toBe(before);
    expect(release).toHaveBeenCalledOnce();
    view.rerender({ rendering: ready }); expect(view.result.current).toBe("ready");
    view.rerender({ rendering: { ...ready, status: "failed" } });
    expect(view.result.current).toBe("failed"); expect(target.material).toBe(before);
    view.rerender({ rendering: ready }); expect(view.result.current).toBe("ready");
    view.unmount(); expect(target.material).toBe(before);
    expect(release).toHaveBeenCalledOnce();
    expect(f.a.shared.color.getHexString()).toBe("884422");
  });
});

// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createStudioBg3dEditableThreeClone, loadVerifiedStudioBg3dGlbWithThree } from "../workspace/background-3d-model";
import { MATERIAL_TEST_PNG, materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import * as materialImages from "./studio-bg3d-material-images";
import { STUDIO_ARCADE_CABINET } from "./studio-catalog-prop-surface";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import { normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { buildStudioBg3dSceneGlbGraph } from "./studio-bg3d-scene-glb-graph";
import { resolveStudioBg3dMaterialMesh } from "./studio-bg3d-material-slots";
import { useStudioBg3dModelSurfaceMaterials } from "./useStudioBg3dModelSurfaceMaterials";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import * as alphaShadows from "./studio-bg3d-alpha-shadows";
import * as texturePaint from "./studio-bg3d-glb-texture-paint-three";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, type StudioBg3dModelTexturePaint } from "./studio-bg3d-scene-document-types";
import { reopenStageActors } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { STAGE_GELATO } from "./studio-stage-character-props";
import { stageConeStandWorldMatrix } from "./studio-stage-cone-stand";

const disposals: (() => void)[] = [];
afterEach(() => { cleanup(); for (const dispose of disposals.splice(0).reverse()) dispose(); vi.restoreAllMocks(); });

function arcadeSurface(root: THREE.Object3D, name = "Arcade_CRTGlass") {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) throw new Error(name);
  const material: THREE.MeshStandardMaterial = mesh.material;
  return material;
}

describe("뷰포트 재질 준비·복원", () => {
  it("게임기 장식은 미편집 복제본에만 붙고 화면 고유 재질과 이미지는 원고 재개방·GLB 내보내기에 남는다", async () => {
    const { assetUrl, sha256, byteLength } = STUDIO_ARCADE_CABINET;
    const file = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../public", assetUrl));
    // jsdom 검증기가 실제 WebCrypto의 ArrayBuffer를 같은 영역의 값으로 판정하게 한다.
    vi.stubGlobal("ArrayBuffer", file.buffer.constructor);
    vi.stubGlobal("crypto", webcrypto);
    disposals.push(() => vi.unstubAllGlobals());
    const sourceBytes = Uint8Array.from(file);
    const verified = await validateStudioBg3dGlb(sourceBytes, {
      profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      declared: { byteSize: byteLength, sha256, mimeType: "model/gltf-binary" },
      cumulative: { usedBytes: 0, maximumBytes: 100_000_000 },
    });
    if (!verified.ok) throw new Error(verified.code);
    const hash = verified.verifiedSha256;
    const attachment = normalizeStudioBg3dGlbAttachment({ id: "arcade", name: "게임기.glb", hash, byteSize: byteLength,
      source: "local-library", mime: "model/gltf-binary", rights: { status: "owned", commercialUse: true, attributionRequired: false } });
    if (!attachment) throw new Error("게임기 첨부 누락");
    const instance: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0]["instance"] = {
      id: "cabinet", modelId: "stored-arcade", name: "게임기", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    };
    const { document } = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: [instance],
      attachmentByStorageModelId: new Map([[instance.modelId, attachment]]) });
    const load = async () => {
      const result = await loadVerifiedStudioBg3dGlbWithThree(verified, document.budgets);
      if (!result.ok) throw new Error(result.code);
      disposals.push(result.dispose);
      const clone = await createStudioBg3dEditableThreeClone(result.root);
      disposals.push(clone.dispose);
      return { ...result, clone, sources: new Map([[hash, result.root]]) };
    };
    const original = await load();
    const rows = collectStudioBg3dMaterialRows(document, original.sources);
    const crt = rows.find(row => row.slot.mesh.name === "Arcade_CRTGlass");
    if (!crt) throw new Error("게임기 화면 누락");
    expect(crt.slot.materialKey).toBe("gltf:4");
    expect(rows.find(row => row.slot.mesh.name === "Arcade_LitMarquee")?.slot.materialKey).toBe("gltf:0");
    const rendering: StudioBg3dMaterialRendering = { status: "ready", editing: undefined, sources: original.sources,
      attachmentHashes: new Map([[instance.modelId, hash]]), images: new Map() };
    const input: Parameters<typeof useStudioBg3dModelSurfaceMaterials>[0] = { clone: original.clone, sourceRoot: original.root, instance, rendering };
    const view = renderHook((props: typeof input) => useStudioBg3dModelSurfaceMaterials(props), { initialProps: input });
    const atlas = arcadeSurface(original.clone.root).map;
    if (!(atlas instanceof THREE.DataTexture)) throw new Error("표시용 그림 누락");
    const release = vi.spyOn(atlas, "dispose");
    expect(arcadeSurface(original.root).map).toBeNull();
    expect(arcadeSurface(original.root, "Arcade_LitMarquee")).toBe(arcadeSurface(original.root, "Arcade_ActionButton_1_1"));
    view.rerender({ ...input, instance: { ...instance, materialOverride: { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
      colorMode: "replace", color: "#335577", colorStrength: 1 } } });
    expect(arcadeSurface(original.clone.root).map).toBeNull();
    expect(arcadeSurface(original.clone.root).color.getHexString()).toBe("335577");
    expect(release).toHaveBeenCalledOnce();
    view.rerender({ ...input, rendering: { ...rendering, attachmentHashes: new Map() } });
    expect(arcadeSurface(original.clone.root).map).toBeNull();
    view.rerender(input);
    expect(arcadeSurface(original.clone.root).map).toBeInstanceOf(THREE.DataTexture);
    const previous = arcadeSurface(original.clone.root).map;
    if (!previous) throw new Error("교체 전 간판이 없어요.");
    const retire = vi.spyOn(previous, "dispose");

    const unique = planStudioBg3dMaterialEdit(document, original.sources, { type: "unique", target: crt });
    const target = collectStudioBg3dMaterialRows(unique.document, original.sources).find(row => row.key === crt.key);
    if (!target) throw new Error("고유화한 표면 누락");
    const edited = planStudioBg3dMaterialEdit(unique.document, original.sources, { type: "edit", target,
      definition: { ...target.definition, image: MATERIAL_TEST_PNG,
        settings: { ...target.definition.settings, colorMode: "replace", color: "#335577", colorStrength: 1 } } });
    view.rerender({ ...input, rendering: { ...rendering, status: "pending", editing: edited.document.materialEditing } });
    expect(view.result.current).toBe("pending");
    expect(arcadeSurface(original.clone.root).map).toBe(previous);
    expect(arcadeSurface(original.clone.root, "Arcade_LitMarquee").map).toBe(previous);
    expect(retire).not.toHaveBeenCalled();
    const saved = serializeStudioBg3dSceneDocument(edited.document);
    const reopened = saved && parseStudioBg3dSceneDocument(saved);
    if (!reopened) throw new Error("편집한 원고 재개방 실패");
    const [restored] = hydrateStudioBg3dDocumentToRuntime({ document: reopened,
      storageModelIdByAttachmentId: new Map([[attachment.id, "reloaded-arcade"]]) }).customModels;
    if (!restored) throw new Error("재개방한 게임기 누락");
    expect(restored.materialSlots).toEqual([{ surfaceId: crt.surfaceId, materialId: unique.selectedMaterialId }]);
    const fresh = await load();
    // jsdom에 없는 PNG 디코딩만 대체하고 저장된 이미지 연결과 내보내기 그래프는 그대로 사용한다.
    const loadImages = materialImages.loadStudioBg3dMaterialImages;
    vi.spyOn(materialImages, "loadStudioBg3dMaterialImages").mockImplementation(editing => loadImages(editing, async image => {
      expect(image).toEqual(MATERIAL_TEST_PNG);
      return new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    }));
    const images = await materialImages.loadStudioBg3dMaterialImages(reopened.materialEditing);
    disposals.push(images.dispose);
    view.rerender({ clone: fresh.clone, sourceRoot: fresh.root, instance: restored, rendering: { ...rendering,
      attachmentHashes: new Map([[restored.modelId, hash]]), sources: fresh.sources, editing: reopened.materialEditing, images: images.textures } });
    expect(view.result.current).toBe("ready");
    expect(release).toHaveBeenCalledOnce();
    expect(retire).toHaveBeenCalledOnce();
    expect(arcadeSurface(original.clone.root).map).toBeNull();
    const graph = await buildStudioBg3dSceneGlbGraph({ document: reopened, modelRoots: new Map([[attachment.id,
      { root: fresh.root, animations: fresh.animations, sourceBytes }]]) });
    if (!graph.ok) throw new Error(`${graph.code}:${graph.reason}`);
    disposals.push(graph.dispose);
    for (const root of [fresh.clone.root, graph.scene]) {
      const material = arcadeSurface(root);
      expect(material.color.getHexString()).toBe("335577");
      expect(material.map?.image).toMatchObject({ width: 1, height: 1, data: new Uint8Array([255, 0, 0, 255]) });
      expect(material.emissiveMap).toBeNull();
      expect(material.emissive.getHex()).toBe(0);
      const screen = root.getObjectByName("Arcade_CRTGlass");
      if (!(screen instanceof THREE.Mesh)) throw Error("CRT 표면 누락");
      const geometry: THREE.BufferGeometry = screen.geometry;
      const { position, uv, normal } = geometry.attributes;
      let count = 0;
      for (let i = 0; i < uv.count; i++) {
        if (normal.getZ(i) >= -0.999 || position.getZ(i) >= 0) continue;
        expect(uv.getX(i)).toBeCloseTo(position.getX(i) > 0 ? 0 : 1, 6);
        expect(uv.getY(i)).toBeCloseTo(position.getY(i) > 0 ? 0 : 1, 6);
        count++;
      }
      expect(count).toBe(4);
      // CRT만 바꿔도 간판 장식은 유지된다. 버튼은 간판과 같은 원본을 쓰지만 그림 대상이 아니다.
      const marquee = root.getObjectByName("Arcade_LitMarquee");
      if (!(marquee instanceof THREE.Mesh)) throw Error("간판 표면 누락");
      const panel: THREE.Material = marquee.material;
      if (!(panel instanceof THREE.MeshStandardMaterial || panel instanceof THREE.MeshBasicMaterial)) throw Error("간판 재질 누락");
      expect(panel.map?.image).toMatchObject({ width: 128, height: 96 });
      expect(panel.map).not.toBe(material.map);
      expect(arcadeSurface(root, "Arcade_ActionButton_1_1").map).toBeNull();
    }
    view.unmount();
    expect(arcadeSurface(fresh.root).map).toBeNull();
    expect(arcadeSurface(fresh.clone.root).map).toBeNull();
  });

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
    const child: typeof input.instance = { ...input.instance, parentId: "pivot", position: [0, -1, 0] };
    const moveParent = (height: number, tilt: number) => {
      const coneStandWorld = stageConeStandWorldMatrix("sha256:" + STAGE_GELATO.sha256, child,
        () => ({ id: "pivot", position: [0, height, 0], rotation: [tilt, 0, 0], scale: [1, 1, 1] }));
      view.rerender({ ...input, instance: child, coneStandWorld });
    };
    moveParent(1, 0);
    expect(clone.root.children[original]).toBe(stand);
    view.rerender({ ...input, instance: { ...input.instance, parentId: "actor", handGrip: { side: "left", before: [] } } });
    expect(clone.root.children).toHaveLength(original);
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    view.rerender(input);
    expect(clone.root.children).toHaveLength(original + 1);
    moveParent(1.5, 0);
    expect(clone.root.children).toHaveLength(original);
    moveParent(1, 0);
    expect(clone.root.children).toHaveLength(original + 1);
    moveParent(1, 0.3);
    expect(clone.root.children).toHaveLength(original);
    moveParent(1, 0);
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
    const pending = { ...ready, status: "pending" } as const;
    view.rerender({ rendering: pending });
    expect(view.result.current).toBe("pending");
    expect(release).not.toHaveBeenCalled();
    expect(Array.isArray(target.material) && target.material[0]).toBe(material);
    // 같은 해시라도 원본 집합을 새로 연결하면 이전 세션의 재질은 남기지 않는다.
    view.rerender({ rendering: { ...pending, sources: new Map(f.sources) } });
    expect(view.result.current).toBe("pending");
    expect(target.material).toBe(before);
    expect(release).toHaveBeenCalledOnce();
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

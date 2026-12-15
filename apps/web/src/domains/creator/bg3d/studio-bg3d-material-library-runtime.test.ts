import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dEditableThreeClone, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { exportStudioHybridDccMeshGlb } from "../hybrid-dcc/studio-hybrid-dcc-glb-export";
import { hashStudioEditableMesh } from "../studio-editable-half-edge-mesh";
import { admitStoredBg3dModelForRenderingV12, createStudioBg3dModelAttachment, revalidateStoredBg3dModelForRendering, saveVerifiedBg3dModelV12 } from "./bg3d-model-library";
import { createPersonalMaterialFixture } from "./studio-bg3d-material-library.test-fixture";
import { applyStudioBg3dPersonalMaterial, type StudioBg3dMaterialLibraryRuntime } from "./studio-bg3d-material-library-runtime";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { readStudioBg3dMaterialEditorScene, type StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import * as loader from "./studio-bg3d-model-library-loader";
import * as admission from "./studio-bg3d-model-runtime-admission";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { inheritStudioBg3dModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import * as images from "./studio-bg3d-material-images";
import { MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import { writeStudioBg3dPrimitiveEditMaterialGlb } from "./studio-bg3d-primitive-edit-material";
import { convertStudioBg3dPrimitiveToEditableMesh } from "./studio-bg3d-primitive-edit-mesh";
import { normalizeStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { buildStudioBg3dSceneGlbGraph, type StudioBg3dSceneGlbModelRoot } from "./studio-bg3d-scene-glb-graph";
import { disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

const disposals: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const dispose of disposals.splice(0).reverse()) await dispose(); disposeSceneGlbFixtures(); vi.restoreAllMocks(); });
function material(root: THREE.Object3D): THREE.MeshStandardMaterial {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse(object => { if (!found && object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) found = object.material; });
  if (!found) throw new Error("실제 PBR 재질 필요"); return found;
}
async function fixture() {
  const f = await createPersonalMaterialFixture(); disposals.push(f.dispose);
  const quality = f.source.host.deviceQuality;
  if (!quality) throw new Error("원본 fixture의 실제 렌더 품질 설정이 필요해요.");
  const mesh = convertStudioBg3dPrimitiveToEditableMesh(f.source.primitive); if (!mesh.ok) throw new Error(mesh.detail);
  const raw = exportStudioHybridDccMeshGlb({ assetId: "target-model", sourceRevision: 1, sourceHash: hashStudioEditableMesh(mesh.value.mesh), mesh: mesh.value.mesh });
  if (!raw.ok) throw new Error("다른 프로젝트 모델 exporter 필요");
  const exported = writeStudioBg3dPrimitiveEditMaterialGlb(raw.bytes, "#aa8844");
  if (!exported.ok) throw new Error("다른 프로젝트 모델 GLB 필요");
  const target = await saveVerifiedBg3dModelV12({ file: new File([Uint8Array.from(exported.bytes).buffer], "다른 모델.glb", { type: f.record.mime }),
    rights: f.record.rights, ingress: { kind: "studio-generated", modelFileExport: "allowed" } }, { authority: f.authority, executionBackend: "direct" });
  vi.spyOn(loader, "admitStoredBg3dModelForRenderingV12").mockImplementation((id, options) =>
    admitStoredBg3dModelForRenderingV12(id, { ...options, authority: f.authority, executionBackend: "direct" }));
  const attachment = createStudioBg3dModelAttachment(target, { attachmentId: "target-attachment" });
  const attachments = new Map([[target.id, attachment]]), storageIds = new Map([[attachment.id, target.id]]);
  const models: BgCustomModelInstance[] = [{ id: "target-model", name: "선택 모델", modelId: target.id,
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }];
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: models,
    baseDocument: { ...f.source.runtime.current.document, attachments: [], nodes: [] }, attachmentByStorageModelId: attachments }).document;
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { revision: 1, document, primitives: [], customModels: models } };
  const cache = new Map<string, admission.StudioBg3dModelRootCacheEntry>();
  const cached = await admission.admitAndCacheStudioBg3dModel({ record: target, document, quality,
    cumulativeUsedBytes: 0, renderer: null, materialBackend: "webgl", cache, pending: new Map(), isActive: () => true });
  disposals.push(() => { for (const entry of new Set(cache.values())) entry.dispose(); });
  const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const replace = vi.fn<StudioBg3dMaterialEditorContext["replace"]>(mutation => {
    live.current = { revision: live.current.revision + 1, primitives: [...(mutation.primitives ?? live.current.primitives)],
      customModels: [...(mutation.customModels ?? live.current.customModels)], document: normalizeStudioBg3dSceneDocument(mutation.document ?? live.current.document) };
    return live.current;
  });
  const commit = vi.fn<StudioBg3dMaterialEditorContext["commitHistory"]>((primitives, customModels, next, before, options) => {
    commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }), ...options });
  });
  const context: StudioBg3dMaterialEditorContext = { live, cache, attachments, selectedIds: new Set(["target-model"]), materialBackend: "webgl",
    ready: true, cacheRevision: 0, sessionKey: "second-project", isBlocked: () => false, isCurrent: () => true,
    replace, commitHistory: commit, markPending: vi.fn(), selectEntity: vi.fn() };
  const runtime: StudioBg3dMaterialLibraryRuntime = { renderer: null, quality, cache, attachments, storageIds, notify: vi.fn() };
  const saved = await f.save();
  const apply = () => f.repository.withSource("user:one", saved.id, source => applyStudioBg3dPersonalMaterial(context, runtime, source));
  return { ...f, target, cached, live, context, runtime, history, replace, commit, saved, apply };
}

describe("다른 프로젝트에 개인 재질의 실제 원본을 적용", () => {
  it("실제 GLB를 불러와 원본 의존성만 추가하고 모든 슬롯을 한 명령으로 적용하여 undo/redo·재열기·Three·GLB에 보존한다", async () => {
    const f = await fixture(), before = serializeStudioBg3dSceneDocument(f.live.current.document);
    await f.apply();
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.replace).toHaveBeenCalledOnce();
    expect(f.live.current.document.attachments).toHaveLength(2); expect(f.live.current.document.nodes).toHaveLength(1);
    expect(f.live.current.customModels).toHaveLength(1); expect(f.runtime.cache.size).toBe(2);
    const after = serializeStudioBg3dSceneDocument(f.live.current.document), scene = readStudioBg3dMaterialEditorScene(f.context);
    expect(scene.missingSources).toBe(false); expect(scene.rows.every(row => row.definition.settings.color === "#2369ab")).toBe(true);
    const clone = await createStudioBg3dEditableThreeClone(f.cached.root); disposals.push(clone.dispose);
    const node = scene.document.nodes[0]; if (!node || node.kind !== "model") throw new Error("선택 모델 정본 필요");
    const applied = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot: f.cached.root, attachmentHash: f.target.contentHash,
      instance: node, bindings: node.materialSlots, editing: scene.document.materialEditing, sources: scene.sources, images: new Map() });
    disposals.push(applied.dispose);
    expect(material(clone.root).color.getHexString()).toBe("2369ab"); expect(material(clone.root)).toMatchObject({ roughness: 0.25, metalness: 0.4 });
    expect(material(f.cached.root).color.getHexString()).toBe("aa8844");
    const roots = new Map<string, StudioBg3dSceneGlbModelRoot>();
    for (const entry of f.runtime.cache.values()) {
      const attachment = f.runtime.attachments.get(entry.record.id); if (!attachment) throw new Error("GLB 원본 첨부 필요");
      roots.set(attachment.id, { root: entry.root, animations: entry.animations, sourceBytes: new Uint8Array(await entry.record.blob.arrayBuffer()) });
    }
    const graph = await buildStudioBg3dSceneGlbGraph({ document: scene.document, modelRoots: roots });
    if (!graph.ok) throw new Error(`${graph.code}:${graph.reason}`); disposals.push(graph.dispose);
    expect(material(graph.scene).color.getHexString()).toBe("2369ab");
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: scene.document, storageModelIdByAttachmentId: f.runtime.storageIds });
    expect(reopened.ok).toBe(true); expect(reopened.customModels[0]?.materialSlots).toEqual(f.live.current.customModels[0]?.materialSlots);
    const undo = stepStudioBg3dCommandHistory(f.history, "undo"); if (!undo) throw new Error("undo 필요"); f.replace(undo.state);
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).toBe(before);
    const redo = stepStudioBg3dCommandHistory(f.history, "redo"); if (!redo) throw new Error("redo 필요"); f.replace(redo.state);
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).toBe(after);
  });
  it("같은 개인 재질을 다시 적용해도 이전 적용과 공유 ID를 섞지 않고 새 local ID를 발급한다", async () => {
    const f = await fixture(); await f.apply(); await f.apply();
    expect(f.live.current.customModels[0]?.materialSlots?.[0]?.materialId).toBe("local:2");
    expect(f.commit).toHaveBeenCalledTimes(2); expect(f.live.current.document.attachments).toHaveLength(2);
    expect(f.runtime.cache.size).toBe(2);
  });
  it("같은 검증 원본의 별도 저장 ID는 기존 attachment를 재사용하되 별도 출처의 같은 bytes는 거부한다", async () => {
    const f = await fixture(), loaded = f.source.entry;
    if (!loaded) throw new Error("실제 GLB 원본 필요");
    const aliasRecord = { ...f.record, id: "runtime-source-alias", sourceRestriction: inheritStudioBg3dModelSourceRestriction(f.record) };
    const aliasAttachment = createStudioBg3dModelAttachment(aliasRecord, { attachmentId: "runtime-alias-attachment" });
    // 이 원본 root의 disposal owner는 f.source다. 별도 ID는 같은 verified GLB의 scene cache binding만 나타낸다.
    const alias: admission.StudioBg3dModelRootCacheEntry = { ...loaded, record: aliasRecord, admittedProfiles: new Set(loaded.admittedProfiles),
      dispose: () => ({ geometries: 0, materials: 0, textures: 0, renderTargets: 0, imageBitmaps: 0 }) };
    const key = studioBg3dModelCacheKey(aliasRecord.id, "webgl");
    f.cached.dispose(); f.runtime.cache.clear(); f.runtime.cache.set(key, alias);
    f.runtime.attachments.clear(); f.runtime.attachments.set(aliasRecord.id, aliasAttachment);
    f.runtime.storageIds.clear(); f.runtime.storageIds.set(aliasAttachment.id, aliasRecord.id);
    vi.mocked(loader.admitStoredBg3dModelForRenderingV12).mockImplementation((_id, options) =>
      revalidateStoredBg3dModelForRendering(aliasRecord, { ...options, executionBackend: "direct" }));
    const models = f.live.current.customModels.map(model => ({ ...model, modelId: aliasRecord.id }));
    const document = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: models,
      baseDocument: f.live.current.document, attachmentByStorageModelId: f.runtime.attachments }).document;
    f.live.current = { ...f.live.current, document, customModels: models };
    resetStudioBg3dCommandHistory(f.history, createStudioBg3dHistorySnapshot(f.live.current));
    await f.apply();
    expect(f.live.current.document.attachments).toHaveLength(1); expect(f.runtime.cache.size).toBe(1);
    expect(f.runtime.storageIds.get(aliasAttachment.id)).toBe(aliasRecord.id); expect(f.commit).toHaveBeenCalledOnce();
    const before = f.live.current;
    f.runtime.cache.set(key, { ...alias, record: { ...aliasRecord, sourceRestriction: { ...aliasRecord.sourceRestriction,
      origin: { kind: "studio-generated", recordId: "separate-origin", sha256: aliasRecord.contentHash } } } });
    await expect(f.apply()).rejects.toThrow(/원본 출처/);
    expect(f.live.current).toBe(before); expect(f.commit).toHaveBeenCalledOnce();
    f.runtime.storageIds.delete(aliasAttachment.id);
    await expect(f.apply()).rejects.toThrow(/저장소 연결/); expect(f.live.current).toBe(before);
  });
  it("대상이 잠겼거나 history 게시가 실패하면 임시 원본만 해제하고 장면·캐시·첨부 연결을 원상 유지한다", async () => {
    const f = await fixture(); f.live.current = { ...f.live.current, customModels: f.live.current.customModels.map(model => ({ ...model, locked: true })) };
    const before = f.live.current, originalAdmission = admission.admitAndCacheStudioBg3dModel;
    const disposed = vi.fn<() => void>();
    vi.spyOn(admission, "admitAndCacheStudioBg3dModel").mockImplementation(async args => {
      const entry = await originalAdmission(args), dispose = entry.dispose;
      vi.spyOn(entry, "dispose").mockImplementation(() => { disposed(); return dispose(); }); return entry;
    });
    await expect(f.apply()).rejects.toThrow(/잠겨/);
    expect(f.live.current).toBe(before); expect(f.commit).not.toHaveBeenCalled(); expect(disposed).toHaveBeenCalledOnce();
    expect(f.runtime.cache.size).toBe(1); expect(f.runtime.attachments.size).toBe(1); expect(f.runtime.storageIds.size).toBe(1);
    f.live.current = { ...f.live.current, customModels: f.live.current.customModels.map(model => ({ ...model, locked: false })) };
    const unlocked = f.live.current; disposed.mockClear(); f.commit.mockImplementationOnce(() => { throw Error("history 실패"); });
    await expect(f.apply()).rejects.toThrow(/history 실패/);
    expect(f.live.current).toBe(unlocked); expect(disposed).toHaveBeenCalledOnce();
    expect(f.runtime.cache.size).toBe(1); expect(f.runtime.attachments.size).toBe(1); expect(f.runtime.storageIds.size).toBe(1);
  });
  it("권리나 현재 작업 잠금이 다르면 준비·history·정본을 변경하지 않는다", async () => {
    const f = await fixture(), before = f.live.current;
    await f.repository.withSource("user:one", f.saved.id, async source => {
      await expect(applyStudioBg3dPersonalMaterial({ ...f.context, isBlocked: () => true }, f.runtime, source)).rejects.toThrow(/다른 작업/);
      await expect(applyStudioBg3dPersonalMaterial(f.context, f.runtime,
        { ...source, record: { ...source.record, rights: { status: "unknown", commercialUse: false, attributionRequired: false } } })).rejects.toThrow(/연결/);
    });
    expect(f.live.current).toBe(before); expect(f.commit).not.toHaveBeenCalled(); expect(f.runtime.cache.size).toBe(1);
  });
  it("저장한 사용자 이미지 해독이 실패하면 새로운 원본·표면·history를 설치하기 전에 중단한다", async () => {
    const f = await fixture(), before = f.live.current;
    vi.spyOn(images, "loadStudioBg3dMaterialImages").mockRejectedValueOnce(Error("이미지 손상"));
    await f.repository.withSource("user:one", f.saved.id, async source => {
      await expect(applyStudioBg3dPersonalMaterial(f.context, f.runtime, { ...source,
        entry: { ...source.entry, definition: { ...source.entry.definition, image: MATERIAL_TEST_PNG } } })).rejects.toThrow(/이미지 손상/);
    });
    expect(f.live.current).toBe(before); expect(f.commit).not.toHaveBeenCalled(); expect(f.runtime.cache.size).toBe(1);
    expect(f.runtime.attachments.size).toBe(1); expect(f.runtime.storageIds.size).toBe(1);
  });
});

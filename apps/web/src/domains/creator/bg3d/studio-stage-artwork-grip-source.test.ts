// @vitest-environment node
import { Group, Mesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import { createStudioArtworkPropFile } from "../lift3d/studio-lift3d-prop-file";
import { discImage } from "../lift3d/studio-lift3d.test-fixture";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioGeneric3dClassification } from "../workspace/generic-3d-workflow-metadata";
import { openStudioLocalDatabase, type StudioLocalDatabase } from "../workspace/local-database";
import {
  importVerifiedBg3dModelsAtomicallyV12, listBg3dModelLibraryEntriesV12, prepareVerifiedBg3dModelRecord,
} from "./bg3d-model-library";
import { deriveStudioBg3dGlbValidationPolicy, resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { disposeSharedStudioBg3dValidationWorker } from "./studio-bg3d-glb-validation-worker-client";
import { StudioBg3dValidationWorkerTestFixture } from "./studio-bg3d-glb-validation-worker.test-fixture";
import { studioBg3dPlacementIngress } from "./studio-bg3d-import-placement";
import { planStudioBg3dImportBindings, resolveStudioBg3dImportDimensions } from "./studio-bg3d-import-source-binding";
import { createStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import {
  admitAndCacheStudioBg3dModel, disposeStudioBg3dModelCache, type StudioBg3dModelRootCacheEntry,
} from "./studio-bg3d-model-runtime-admission";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { readSessionModelSource } from "./studio-bg3d-session-model-storage";
import { readStageArtworkGripSource } from "./studio-stage-artwork-grip-source";

const storage = vi.hoisted((): { authority: StudioBg3dLibrariesAuthority | null } => ({ authority: null }));
vi.mock("./studio-bg3d-libraries-sqlite-opfs-authority", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-bg3d-libraries-sqlite-opfs-authority")>(),
  getStudioBg3dLibrariesAuthority() {
    if (!storage.authority) throw new Error("임시 원본을 보관함에서 다시 읽으면 안 됩니다.");
    return storage.authority;
  },
}));

let database: StudioLocalDatabase | undefined;
const cache = new Map<string, StudioBg3dModelRootCacheEntry>();
beforeEach(() => { vi.stubGlobal("Worker", StudioBg3dValidationWorkerTestFixture); });
afterEach(async () => {
  disposeStudioBg3dModelCache(cache);
  disposeSharedStudioBg3dValidationWorker();
  vi.unstubAllGlobals();
  storage.authority = null;
  await database?.close();
  database = undefined;
});

async function openLibrary() {
  const db = await openStudioLocalDatabase({ vfs: "memory", memoryFilename: "artwork-" + crypto.randomUUID() + ".sqlite3" });
  database = db;
  const assets = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem() });
  storage.authority = createStudioBg3dLibrariesAuthority({
    acquireDatabase: async () => db, acquireAssetStore: async () => assets,
    allowNonDurableAssetStoreForTests: true, runExclusive: task => task(),
  });
}

/** 실제 반입용 파일·권리 선언·메시를 사용한다. 임시 경로는 영구 저장소 없이 같은 검증을 거친다. */
async function fixture(kind: "stored" | "session" | "external" = "session", status: "owned" | "public-domain" | "unknown" = "owned") {
  const built = liftStudioImageTo3dGlb(discImage(32), { subject: "prop", targetHeight: 0.18, resolution: 32 }, { name: "손거울" });
  if (!built.ok) throw new Error(built.detail);
  const rights = { status, commercialUse: status === "public-domain" };
  const generated = createStudioArtworkPropFile(built.value.glb, rights);
  const file = kind === "external" ? new File([generated], generated.name, { type: generated.type }) : generated;
  const placement = kind === "external" ? undefined : { source: "studio-generated", classification: "prop" } as const;
  const item = { file, rights, ingress: studioBg3dPlacementIngress(placement, file, rights) };
  const document = createDefaultStudioBg3dSceneDocument();
  const quality = resolveStudioBg3dDeviceQuality({
    document, mode: "edit", preference: "desktop",
    signals: { cssWidth: 1440, cssHeight: 900, devicePixelRatio: 1, pointer: "fine", saveData: false, deviceMemoryGb: 8, hardwareConcurrency: 8 },
  });
  const policy = deriveStudioBg3dGlbValidationPolicy(document, quality);
  if (kind === "stored") await openLibrary();
  const record = kind === "stored"
    ? (await importVerifiedBg3dModelsAtomicallyV12([item], policy))[0]
    : await prepareVerifiedBg3dModelRecord(item, policy);
  if (!record) throw new Error("소품 원본 등록 실패");
  const host = {
    modelRootCacheRef: { current: cache }, materialBackend: "webgl" as const,
    attachmentByStorageModelIdRef: { current: new Map<string, StudioBg3dModelAttachment>() },
    storageModelIdByAttachmentIdRef: { current: new Map<string, string>() },
    genericModelClassifications: new Map<string, StudioGeneric3dClassification>(),
    modelLibraryStatus: "ready" as const, modelLibrary: kind === "stored" ? await listBg3dModelLibraryEntriesV12() : [],
  };
  const plan = await planStudioBg3dImportBindings({
    ctx: host, records: [record], formats: ["glb"], placements: [placement],
    sessionPolicy: kind === "stored" ? undefined : policy, assertCurrent: () => undefined,
  });
  const binding = plan.bindings[0];
  if (!binding) throw new Error("원고 첨부 연결 실패");
  const entry = await admitAndCacheStudioBg3dModel({
    record, document, quality, cumulativeUsedBytes: 0, renderer: null, materialBackend: host.materialBackend,
    cache, pending: new Map(), isActive: () => true,
  });
  const { attachment, scale } = resolveStudioBg3dImportDimensions(binding, entry, plan.nextAttachmentByStorageId);
  plan.assertBindingsCurrent();
  host.attachmentByStorageModelIdRef.current = plan.nextAttachmentByStorageId;
  host.storageModelIdByAttachmentIdRef.current = plan.nextStorageIdByAttachment;
  const model = createBgCustomModelInstance(record.id, 0, scale);
  const key = studioBg3dModelCacheKey(record.id, host.materialBackend);
  return { host, model, attachment, entry, key, record, read: () => readStageArtworkGripSource(host, model) };
}

describe("무대에서 손에 드는 원화 소품의 원본 확인", () => {
  it("보관함에 등록한 원화의 실제 메시와 미터 배율을 읽고 손 부모와 수동 크기를 유지한다", async () => {
    const { host, model, attachment, entry, record, read } = await fixture("stored", "public-domain");
    expect(readSessionModelSource(attachment, record.id)).toBeUndefined();
    const source = read();
    expect(source?.hash).toBe(record.contentHash);
    expect(source?.mesh).toBe(entry.root.children[0]);
    expect(source?.scale).toEqual(model.scale);
    expect(source?.normalizationScale).toBe(entry.normalizationScale);
    expect((source?.scale[0] ?? 0) * entry.root.scale.x).toBeCloseTo(1);
    const held = { ...model, parentId: "actor", handGrip: { side: "right" as const, before: [] } };
    held.scale = [0.25, 0.25, 0.25];
    expect(readStageArtworkGripSource(host, held)?.mesh).toBe(source?.mesh);
    expect(held.scale).toEqual([0.25, 0.25, 0.25]);
    host.modelLibrary = [];
    expect(read()).toBeNull();
    expect(readStageArtworkGripSource({ ...host, modelLibraryStatus: "idle" }, held)?.hash).toBe(record.contentHash);
  });

  it.each(["owned", "unknown"] as const)("임시 원화의 장면 사용과 파일 반출 권리를 구분한다 (%s)", async status => {
    const { attachment, entry, key, record, read } = await fixture("session", status);
    expect(readSessionModelSource(attachment, record.id)).toBe(record);
    expect(read()?.mesh).toBe(entry.root.children[0]);
    expect(record.sourceRestriction?.modelFileExport).toBe(status === "owned" ? "allowed" : "unknown");
    expect(record.rights.commercialUse).toBe(false);
    cache.set(key, { ...entry, record: { ...record } });
    expect(read()).toBeNull();
  });

  it("같은 파일명·바이트·형상·권리를 가진 외부 GLB를 원고에서 만든 원본으로 인정하지 않는다", async () => {
    const { record, attachment, read } = await fixture("external");
    expect(attachment.metricPolicy).toBe("authored-metres");
    expect(record.sourceRestriction?.origin?.kind).toBe("user-file");
    expect(read()).toBeNull();
  });

  it("반대 방향 연결이 누락·중복되거나 해시·권리·용도·캐시 소유권이 달라지면 거부한다", async () => {
    const { host, attachment, model, record, read } = await fixture();
    const forward = host.attachmentByStorageModelIdRef.current, reverse = host.storageModelIdByAttachmentIdRef.current;
    reverse.delete(attachment.id);
    expect(read()).toBeNull();
    reverse.set(attachment.id, record.id);
    reverse.set("other", record.id);
    expect(read()).toBeNull();
    reverse.delete("other");
    forward.set("other", attachment);
    expect(read()).toBeNull();
    forward.delete("other");
    const unlisted = { ...host, modelLibraryStatus: "idle" as const };
    for (const changed of [
      { ...attachment, hash: "sha256:" + "a".repeat(64) },
      { ...attachment, byteSize: record.byteSize + 1 },
      { ...attachment, rights: { ...record.rights, commercialUse: true } },
      { ...attachment, source: "bundled" as const },
      { ...attachment, metricPolicy: undefined },
    ]) {
      forward.set(record.id, changed);
      expect(readStageArtworkGripSource(unlisted, model)).toBeNull();
    }
    forward.set(record.id, attachment);
    expect(readStageArtworkGripSource({ ...host, materialBackend: "webgpu" }, model)).toBeNull();
    expect(readStageArtworkGripSource({ ...host, isMaterialBackendCurrent: () => false }, model)).toBeNull();
    expect(readStageArtworkGripSource({ ...host, recoveryScope: {
      durability: "durable", authUserId: "other",
    } }, model)).toBeNull();
    host.genericModelClassifications.set(record.id, "character");
    expect(read()).toBeNull();
    host.genericModelClassifications.clear();
    expect(read()?.hash).toBe(record.contentHash);
  });

  it("원본을 가리키는 파생본과 다른 해시의 출처, 형태가 바뀐 캐시는 제외한다", async () => {
    const { entry, key, record, read } = await fixture("stored");
    const restriction = record.sourceRestriction;
    if (!restriction?.origin) throw new Error("원본 출처 누락");
    expect(read()?.hash).toBe(record.contentHash);
    for (const sourceRestriction of [
      { ...restriction, parent: { recordId: "parent", sha256: record.contentHash } },
      { ...restriction, origin: { ...restriction.origin, recordId: "other" } },
      { ...restriction, origin: { ...restriction.origin, sha256: `sha256:${"a".repeat(64)}` as const } },
    ]) {
      cache.set(key, { ...entry, record: { ...record, sourceRestriction } });
      expect(read()).toBeNull();
    }
    cache.set(key, entry);
    const mesh = entry.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("원화 메시 누락");
    mesh.rotation.y = Math.PI;
    expect(read()).toBeNull();
    mesh.rotation.y = 0;
    expect(read()?.mesh).toBe(mesh);
    new Group().add(entry.root);
    expect(read()).toBeNull();
    entry.root.removeFromParent();
    expect(read()?.mesh).toBe(mesh);
    const uv = mesh.geometry.getAttribute("uv");
    uv.setX(0, 1 - uv.getX(0));
    uv.needsUpdate = true;
    expect(read()).toBeNull();
  });
});

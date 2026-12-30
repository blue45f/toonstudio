import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compensateImportedBg3dModelsIfCreationMatchesV12, deleteStoredBg3dModelV12, getStoredBg3dModelV12,
} from "./bg3d-model-library";
import { listBg3dTemplatesV12, saveBg3dTemplateV12 } from "./bg3d-template-library";
import { STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE, STUDIO_BG3D_LIBRARY_MANIFEST_KEYS } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { createPersonalMaterialFixture } from "./studio-bg3d-material-library.test-fixture";
import { disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { createStagePropTemplateLibrary, verifyStagePropTemplateSources } from "./studio-stage-prop-template-storage";
import type { StudioBg3dPropSelection } from "./studio-bg3d-object-clipboard-ports";

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dispose of disposals.splice(0).reverse()) await dispose();
  disposeSceneGlbFixtures();
});
const owner = "user:one/work:desk";
const other = "user:two/work:desk";
const propRefs = STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE + ":propTemplates";
const modelRefs = STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE + ":models";
const operation = { signal: new AbortController().signal, isCurrent: () => true };
async function fixture() {
  const f = await createPersonalMaterialFixture();
  disposals.push(f.dispose);
  const scene = f.source.runtime.current.document;
  const attachment = scene.attachments[0];
  const model = scene.nodes.find(node => node.kind === "model");
  if (!model || !attachment) throw new Error("소품 원본 필요");
  const document = { ...scene, nodes: [{ ...model, stagePlacement: { ...model.transform, ownerId: "room", sceneId: "cafe" } }] };
  const sources = new Map([[attachment.id, f.record]]);
  const selection: StudioBg3dPropSelection = { document, isCurrent: () => true, prepare: async () => sources };
  const library = createStagePropTemplateLibrary(f.authority);
  const save = (account = owner, name = "  책상  A  ") => library.save(account, name, selection, operation);
  return { ...f, scene, selection, sources, library, saveProps: save };
}

describe("내 소품 조합의 실제 SQLite 저장과 OPFS 참조", () => {
  it("장면 템플릿과 재질함을 유지하며 조합만 따로 읽고 기존 모델 바이트와 권리를 재사용한다", async () => {
    const f = await fixture(), { authority } = f;
    const full = await saveBg3dTemplateV12({ id: "all", name: "책상 A", createdAt: 1, document: f.scene }, { authority });
    const material = await f.save();
    const before = await Promise.all([authority.readManifest("models"), authority.readManifest("materials"), authority.readManifest("templates")]);
    const files = (await f.assets.list()).map(asset => asset.hash);
    const [entry] = await f.saveProps();
    if (!entry) throw new Error("저장된 조합 필요");
    const reopened = createStagePropTemplateLibrary(authority);
    expect(entry.name).toBe("책상 A");
    expect(entry.document.nodes).toEqual(f.scene.nodes.filter(node => node.kind === "model"));
    expect(f.selection.document.nodes[0]).toHaveProperty("stagePlacement.ownerId", "room");
    expect(entry.document.attachments).toEqual(f.scene.attachments);
    expect(await reopened.read(owner, entry.id)).toEqual(entry);
    expect(await reopened.list(other)).toEqual([]);
    expect(await reopened.list("user:one/work:other")).toEqual([]);
    await expect(reopened.read(other, entry.id)).rejects.toMatchObject({ code: "missing" });
    await expect(reopened.remove(other, entry.id, operation)).rejects.toMatchObject({ code: "missing" });
    expect(await listBg3dTemplatesV12({ authority })).toEqual(full);
    expect(await f.repository.list("user:one")).toEqual([material]);
    expect((await getStoredBg3dModelV12(f.record.id, { authority }))?.contentHash).toBe(f.record.contentHash);
    expect(await Promise.all([authority.readManifest("models"), authority.readManifest("materials"), authority.readManifest("templates")])).toEqual(before);
    expect((await f.assets.list()).map(asset => asset.hash)).toEqual(files);
    expect(await f.assets.ownerRefs(propRefs)).toEqual([f.record.contentHash]);
  });

  it("다른 창에서 중복 이름을 동시에 저장해도 하나만 남기고 계정 간 중복은 허용한다", async () => {
    const f = await fixture();
    const result = await Promise.allSettled([f.saveProps(), createStagePropTemplateLibrary(f.authority).save(owner, "책상 ａ", f.selection, operation)]);
    expect(result.filter(value => value.status === "fulfilled")).toHaveLength(1);
    expect(result.find(value => value.status === "rejected")).toMatchObject({ reason: { code: "duplicate" } });
    expect(await f.library.list(owner)).toHaveLength(1);
    await expect(f.saveProps(other)).resolves.toHaveLength(1);
    await expect(f.saveProps(owner, "   ")).rejects.toMatchObject({ code: "name" });
  });

  it("마지막 참조를 삭제할 때까지 원본 삭제와 가져오기 보상을 차단하고 다른 보관함을 보존한다", async () => {
    const f = await fixture(), { authority } = f;
    const [first] = await f.saveProps(), [second] = await f.saveProps(other);
    if (!first || !second) throw new Error("두 계정의 조합 필요");
    const before = await authority.readManifest("models");
    await expect(deleteStoredBg3dModelV12(f.record.id, { authority })).rejects.toThrow(/내 소품 조합/);
    expect(await compensateImportedBg3dModelsIfCreationMatchesV12(f.disposition, { authority })).toBe(false);
    await f.library.remove(owner, first.id, operation);
    expect(await authority.readManifest("models")).toBe(before);
    expect(await f.assets.ownerRefs(propRefs)).toEqual([f.record.contentHash]);
    await expect(deleteStoredBg3dModelV12(f.record.id, { authority })).rejects.toThrow(/내 소품 조합/);
    await f.library.remove(other, second.id, operation);
    expect(await f.assets.ownerRefs(propRefs)).toEqual([]);
    expect(await f.assets.ownerRefs(modelRefs)).toEqual([f.record.contentHash]);
    await deleteStoredBg3dModelV12(f.record.id, { authority });
    await expect(f.saveProps()).rejects.toMatchObject({ code: "source" });
    expect(await f.library.list(owner)).toEqual([]);
  });

  it("권리나 출처가 바뀌면 새 첨부 ID가 유효하더라도 배치를 거부한다", async () => {
    const f = await fixture(), [entry] = await f.saveProps();
    if (!entry || !f.record.sourceRestriction) throw new Error("원본 제한 필요");
    expect(() => verifyStagePropTemplateSources(entry, new Map([["changed", f.record]]))).not.toThrow();
    for (const value of [
      { ...f.record, rights: { ...f.record.rights, commercialUse: false } },
      { ...f.record, sourceRestriction: { ...f.record.sourceRestriction, modelFileExport: "unknown" as const } },
    ]) {
      expect(() => verifyStagePropTemplateSources(entry, new Map([["changed", value]]))).toThrow("source");
      const prepare = async () => new Map([...f.sources.keys()].map(id => [id, value]));
      await expect(f.library.save(owner, "변조", { ...f.selection, prepare }, operation)).rejects.toMatchObject({ code: "source" });
    }
    expect(await f.library.list(owner)).toEqual([entry]);
  });

  it("세션 변경과 SQLite 쓰기 실패는 참조를 남기지 않고 같은 이름으로 재시도할 수 있다", async () => {
    const f = await fixture();
    let valid = true;
    await expect(f.library.save(owner, "책상 A", {
      ...f.selection, isCurrent: () => valid, prepare: async () => { valid = false; return f.sources; },
    }, operation)).rejects.toMatchObject({ code: "changed" });
    vi.spyOn(f.database, "kvSet").mockRejectedValueOnce(new Error("쓰기 실패"));
    await expect(f.saveProps()).rejects.toThrow();
    expect(await f.library.list(owner)).toEqual([]);
    expect(await f.assets.ownerRefs(propRefs)).toEqual([]);
    expect(await f.assets.ownerRefs(modelRefs)).toEqual([f.record.contentHash]);
    const [entry] = await f.saveProps();
    if (!entry) throw new Error("재시도 성공 필요");
    vi.spyOn(f.database, "kvSet").mockRejectedValueOnce(new Error("삭제 실패"));
    await expect(f.library.remove(owner, entry.id, operation)).rejects.toThrow();
    expect(await f.library.list(owner)).toEqual([entry]);
    expect(await f.assets.ownerRefs(propRefs)).toEqual([f.record.contentHash]);
  });

  it("손상된 조합은 빈 목록으로 덮어쓰지 않고 모델도 삭제하지 않는다", async () => {
    const f = await fixture(), { authority } = f;
    const before = await authority.readManifest("models");
    await f.database.kvSet(STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE, STUDIO_BG3D_LIBRARY_MANIFEST_KEYS.propTemplates, "{broken");
    await expect(f.library.list(owner)).rejects.toMatchObject({ code: "corrupt" });
    await expect(f.saveProps()).rejects.toMatchObject({ code: "corrupt" });
    await expect(deleteStoredBg3dModelV12(f.record.id, { authority })).rejects.toThrow();
    expect(await authority.readManifest("propTemplates")).toBe("{broken");
    expect(await authority.readManifest("models")).toBe(before);
    expect(await f.assets.ownerRefs(modelRefs)).toEqual([f.record.contentHash]);
  });
});

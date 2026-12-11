// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../generative/__tests__/layered-stage-storage-fixture";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { createInitialWorkbenchState, type WorkbenchRasterLayer } from "../generative/layered-stage-canvas-engine";
import { exportWorkbenchToLayeredPsd, importLayeredPsdIntoWorkbench, loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb } from "../generative/layered-stage-storage-and-psd";
import { createEasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { assertEasyComicArtworkDestination, createEasyComicLayeredDocument, hasEasyComicArtworkReceipt } from "./easy-comic-layered-document";
import { EasyComicConflictError, type EasyComicHandoff } from "./easy-comic-project-model";
import { acknowledgeEasyComicArtwork, applyEasyComicArtworkResult, listEasyComicPendingResults, listEasyComicProjects, loadEasyComicAsset, loadEasyComicProject, readEasyComicArtworkHandoff, stageEasyComicArtworkHandoff } from "./easy-comic-project-storage";

import { readEasyComicLibrary, saveEasyComicProject as saveLibrary, type EasyComicLibraryStorage } from "./easy-comic-project-library";
import { validateEasyComicProject } from "./easy-comic-project-schema";
import { createEasyComicLibraryController } from "./easy-comic-project-controller";
import type { EasyComicProject } from "./easy-comic-catalog";

const rows = new Map<string, string>();
const storage: EasyComicLibraryStorage = {
  getItem: key => rows.get(key) ?? null, setItem: (key, value) => { rows.set(key, value); },
};
const access = { storage };
async function saveEasyComicProject(actorId: string | null, project: EasyComicProject, revision: string | null) {
  const { entry } = await saveLibrary(actorId, project, "", revision === null ? null : Number(revision), () => true, storage);
  return { ...entry, revision: String(entry.revision) };
}
beforeEach(() => { rows.clear(); vi.stubGlobal("indexedDB", new IDBFactory()); vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("Blob", NodeBlob); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const image = () => createEasyComicArtworkAsset(new Blob([Uint8Array.from(atob(LAYERED_TEST_PNG), (part) => part.charCodeAt(0))], { type: "image/png" }));
async function staged(direction: EasyComicHandoff["direction"] = "to-comic") {
  const project = createStarterEasyComicProject("four-cut-grid");
  const saved = await saveEasyComicProject("actor-a", project, null);
  const asset = await image();
  const id = crypto.randomUUID();
  const panel = project.panels[1];
  if (!panel) throw new Error("두 번째 컷 fixture가 필요해요.");
  const packet: EasyComicHandoff = { schemaVersion: 1, id, actorId: "actor-a", direction, documentId: `easy-comic-cut-${id}`,
    origin: { handoffId: id, projectId: project.id, panelId: panel.id, projectRevision: saved.revision },
    assetId: asset.id, status: "pending", createdAtIso: new Date().toISOString() };
  await stageEasyComicArtworkHandoff(packet, asset, access);
  return { project, saved, asset, packet };
}

describe("쉬운 웹툰의 영속 원고 인계", () => {
  it("다른 작품을 편집한 뒤 원본을 다시 열면 원래 판본에 대기 그림을 한 번만 적용한다", async () => {
    const source = await staged();
    const controller = createEasyComicLibraryController({ actorId: "actor-a", storage, isCurrent: () => true });
    controller.activate();
    try {
      await controller.load();
      expect(controller.getSnapshot().project.id).toBe(source.project.id);
      expect(await controller.newProject()).toBe(true);
      const otherId = controller.getSnapshot().project.id;
      controller.editProject(project => ({ ...project, title: "전환 직전의 다른 작품" }));
      expect(await controller.openProject(source.project.id)).toBe(true);
      const reopened = controller.getSnapshot();
      expect(reopened.revision).toBe(Number(source.saved.revision));
      expect(reopened.dirty).toBe(false);
      expect((await readEasyComicLibrary("actor-a", () => true, storage)).activeProjectId).toBe(source.project.id);
      expect((await loadEasyComicProject("actor-a", otherId, access))?.saved.project.title).toBe("전환 직전의 다른 작품");
      expect(await controller.applyArtwork(source.packet.id, reopened.project)).toBe(true);
      const applied = controller.getSnapshot();
      expect(applied.revision).toBe(Number(source.saved.revision) + 1);
      expect(applied.project.panels[1]?.artwork?.assetId).toBe(source.asset.id);
      expect(await controller.openProject(otherId)).toBe(true);
      expect(await controller.openProject(source.project.id)).toBe(true);
      expect(controller.getSnapshot().entries).toEqual(applied.entries);
      expect(await listEasyComicPendingResults("actor-a", source.project.id, access)).toEqual([]);
    } finally { controller.dispose(); }
  });

  it("다른 작품을 보는 사이 원본이 수정되면 최신 판본을 열고 이전 그림의 적용을 거절한다", async () => {
    const source = await staged();
    const controller = createEasyComicLibraryController({ actorId: "actor-a", storage, isCurrent: () => true });
    controller.activate();
    try {
      await controller.load();
      expect(await controller.newProject()).toBe(true);
      const latest = await saveEasyComicProject("actor-a", { ...source.project, title: "다른 탭에서 수정" }, source.saved.revision);
      expect(await controller.openProject(source.project.id)).toBe(true);
      const reopened = controller.getSnapshot();
      expect(reopened.revision).toBe(Number(latest.revision));
      expect(reopened.project).toEqual(latest.project);
      await expect(controller.applyArtwork(source.packet.id, reopened.project)).rejects.toBeInstanceOf(EasyComicConflictError);
      expect((await loadEasyComicProject("actor-a", source.project.id, access))?.saved.project).toEqual(latest.project);
      expect((await listEasyComicPendingResults("actor-a", source.project.id, access)).map(packet => packet.id)).toEqual([source.packet.id]);
    } finally { controller.dispose(); }
  });

  it("보관함과 IndexedDB를 다시 열어 이미지 바이트·대사·출연진·다른 컷을 그대로 다시 읽고 중복 재시도를 막는다", async () => {
    const source = await staged();
    const applied = await applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, source.saved.revision, access);
    const reopened = await loadEasyComicProject("actor-a", source.project.id, access);
    expect(reopened?.saved.project).toEqual(applied.entry.project);
    expect(reopened?.saved.revision).toBe(String(applied.entry.revision));
    expect(reopened?.saved.appliedHandoffIds).toEqual([source.packet.id]);
    expect(reopened?.assets[0]?.bytes).toEqual(source.asset.bytes);
    expect(reopened?.saved.project.panels[1]?.bubble).toEqual(source.project.panels[1]?.bubble);
    expect(reopened?.saved.project.panels[1]?.cast).toEqual(source.project.panels[1]?.cast);
    expect(reopened?.saved.project.panels.filter((_, index) => index !== 1)).toEqual(source.project.panels.filter((_, index) => index !== 1));
    expect(applied.entry.appliedHandoffIds).toEqual([source.packet.id]);
    const retry = await applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, source.saved.revision, access);
    expect(retry.entry).toEqual(applied.entry);
    expect((await readEasyComicArtworkHandoff("actor-a", source.packet.id, access)).packet.status).toBe("applied");
    expect(await listEasyComicPendingResults("actor-a", source.project.id, access)).toEqual([]);
  });

  it("반환 그림을 실행 취소하고 다시 저장해도 처리한 영수증을 유지하고 다른 작품은 바뀌지 않는다", async () => {
    const source = await staged();
    const other = createStarterEasyComicProject();
    await saveEasyComicProject("actor-a", other, null);
    const controller = createEasyComicLibraryController({ actorId: "actor-a", initialProjectId: source.project.id,
      storage, isCurrent: () => true });
    controller.activate();
    try {
      await controller.load();
      const original = controller.getSnapshot().project;
      expect(original.id).toBe(source.project.id);
      expect(await controller.applyArtwork(source.packet.id, original)).toBe(true);
      expect(controller.getSnapshot().project.panels[1]?.artwork?.assetId).toBe(source.asset.id);
      controller.undo();
      expect(await controller.save()).toBe(true);
      const restored = await loadEasyComicProject("actor-a", source.project.id, access);
      expect(restored?.saved.project).toEqual(original);
      expect(restored?.saved.appliedHandoffIds).toEqual([source.packet.id]);
      expect(await listEasyComicPendingResults("actor-a", source.project.id, access)).toEqual([]);
      expect((await loadEasyComicProject("actor-a", other.id, access))?.saved.project).toEqual(other);
      controller.redo();
      expect(await controller.save()).toBe(true);
      expect((await loadEasyComicProject("actor-a", source.project.id, access))?.assets[0]?.bytes).toEqual(source.asset.bytes);
    } finally { controller.dispose(); }
  });

  it("동시에 저장한 두 탭 중 한 쪽만 CAS를 통과하고 다른 쪽 내용을 덮지 않는다", async () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const saved = await saveEasyComicProject("actor-a", project, null);
    const writes = await Promise.allSettled([
      saveEasyComicProject("actor-a", { ...project, title: "첫 탭" }, saved.revision),
      saveEasyComicProject("actor-a", { ...project, title: "둘째 탭" }, saved.revision),
    ]);
    expect(writes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(writes.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = writes.find((result) => result.status === "rejected");
    if (rejected?.status === "rejected") expect(rejected.reason).toMatchObject({ code: "conflict" });
  });

  it("반환 준비 후 대사·컷이 바뀌면 최신 프로젝트와 pending 그림 모두 보존한다", async () => {
    const source = await staged();
    const edited = { ...source.project, panels: source.project.panels.map((panel, index) => index === 0 ? { ...panel, bubble: { ...panel.bubble, text: "다른 탭에서 고친 대사" } } : panel) };
    const newer = await saveEasyComicProject("actor-a", edited, source.saved.revision);
    await expect(applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, newer.revision, access)).rejects.toBeInstanceOf(EasyComicConflictError);
    expect((await loadEasyComicProject("actor-a", source.project.id, access))?.saved.project).toEqual(validateEasyComicProject(edited));
    expect((await readEasyComicArtworkHandoff("actor-a", source.packet.id, access)).packet.status).toBe("pending");
  });

  it("SQLite 쓰기 실패는 원본 프로젝트와 미적용 그림을 그대로 남긴다", async () => {
    const source = await staged();
    const fail = vi.spyOn(storage, "setItem").mockImplementationOnce(() => { throw new DOMException("공간 부족", "QuotaExceededError"); });
    await expect(applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, source.saved.revision, access))
      .rejects.toMatchObject({ code: "unavailable" });
    fail.mockRestore();
    expect((await readEasyComicLibrary("actor-a", () => true, storage)).entries[0]?.revision).toBe(1);
    expect((await loadEasyComicProject("actor-a", source.project.id, access))?.saved.project).toEqual(source.project);
    expect((await readEasyComicArtworkHandoff("actor-a", source.packet.id, access)).packet.status).toBe("pending");
  });

  it("전송 큐 ACK가 실패해도 SQLite 원고와 영수증이 함께 남아 재시도에 중복 반영되지 않는다", async () => {
    const source = await staged();
    const original = IDBObjectStore.prototype.put;
    const write = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value: unknown, recordKey?: IDBValidKey) {
      if (this.name === "handoffs") throw new DOMException("공간 부족", "QuotaExceededError");
      return original.call(this, value, recordKey);
    });
    const result = await applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, source.saved.revision, access);
    expect(result.acknowledged).toBe(false);
    write.mockRestore();
    const committed = (await readEasyComicLibrary("actor-a", () => true, storage)).entries[0];
    expect(committed?.appliedHandoffIds).toEqual([source.packet.id]);
    expect(committed?.project.panels[1]?.artwork?.assetId).toBe(source.asset.id);
    expect((await readEasyComicArtworkHandoff("actor-a", source.packet.id, access)).packet.status).toBe("applied");
    expect(await listEasyComicPendingResults("actor-a", source.project.id, access)).toEqual([]);
    const retry = await applyEasyComicArtworkResult("actor-a", source.project.id, source.packet.id, source.saved.revision, access);
    expect(retry.entry).toEqual(committed);
    expect((await loadEasyComicAsset("actor-a", source.asset.id)).bytes).toEqual(source.asset.bytes);
  });

  it("다른 계정과 guest라는 계정도 로그인하지 않은 작업과 분리한다", async () => {
    const source = await staged();
    expect(await loadEasyComicProject("actor-b", source.project.id, access)).toBeNull();
    await expect(readEasyComicArtworkHandoff("actor-b", source.packet.id, access)).rejects.toThrow();
    await saveEasyComicProject(null, source.project, null);
    await saveEasyComicProject("guest", { ...source.project, title: "guest 계정 작품" }, null);
    expect((await loadEasyComicProject(null, source.project.id, access))?.saved.project.title).toBe(source.project.title);
    expect((await listEasyComicProjects("guest", access))[0]?.project.title).toBe("guest 계정 작품");
  });

  it("컷 전용 원고가 저장되고 ACK 전에 종료되어도 receipt로 중복 레이어 삽입을 막는다", async () => {
    const source = await staged("to-artwork");
    const empty = { ...createInitialWorkbenchState(2, 2), documentId: source.packet.documentId };
    const raster: WorkbenchRasterLayer = { kind: "raster", id: "decoded-source", parentId: null, name: "원본", stage: "coloring", visible: true,
      opacity: 1, blendMode: "normal", x: 0, y: 0, width: 2, height: 2, rgba: new Uint8Array(16).fill(255), characterId: null, commercialRights: null };
    const destination = createEasyComicLayeredDocument(empty, source.packet, source.asset, raster, "actor-a");
    await saveWorkbenchToLocalDb(destination, "actor-a");
    const reopened = await loadWorkbenchFromLocalDb("actor-a", destination.documentId);
    if (!reopened) throw new Error("저장된 원고가 필요해요.");
    expect(hasEasyComicArtworkReceipt(reopened, source.packet)).toBe(true);
    const retried = createEasyComicLayeredDocument(reopened, source.packet, source.asset, raster, "actor-a");
    expect(retried).toBe(reopened);
    expect(retried.layers).toHaveLength(5);
    await acknowledgeEasyComicArtwork("actor-a", source.packet.id, destination.documentId);
    expect((await readEasyComicArtworkHandoff("actor-a", source.packet.id, access)).packet.status).toBe("applied");
    expect(await loadWorkbenchFromLocalDb("actor-a")).toBeNull();
    const replaced = importLayeredPsdIntoWorkbench(reopened, exportWorkbenchToLayeredPsd(createInitialWorkbenchState(2, 2)), "다른 원고.psd");
    expect(replaced.easyComicOrigin).toBeUndefined();
    expect(() => assertEasyComicArtworkDestination(replaced, { ...source.packet, status: "applied" }, "actor-a")).toThrow(/이미 저장/u);
  });
});

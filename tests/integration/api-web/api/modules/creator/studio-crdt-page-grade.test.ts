import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { assertStudioAuthoringReader } from "../../../../../../apps/api/src/modules/creator/studio-authoring-reader";
import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-bg3d-reader-fence";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { asStudioCrdtDocumentHost } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document-host";
import { reconcileStudioCrdtSceneGraphHistory } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-history";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { createStudioCrdtTransitionPublisher } from "../../../../../../apps/web/src/domains/creator/studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { StudioCrdtSceneGraphRuntime } from "../../../../../../apps/web/src/domains/creator/live/StudioLiveCollaborationProvider";
import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { El } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const WORK = "work-page-grade";
const READER = "studio-crdt-page-grade-v1";
const OLD_READERS = STUDIO_CRDT_READER_CAPABILITIES.filter((reader) => reader !== READER);
const required = { requiredReaderCapabilities: [READER] };
const GRADE = { brightness: 1.2, contrast: 0.8, saturation: 1.5, hue: -30, sepia: 0.2, grayscale: 0, vignette: 0.4 };
const page = (extra: Partial<PageState> = {}): PageState => ({ id: "page-1", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080, ...extra });

const documents: { destroy: () => void }[] = [];
/** 옛 편집기가 만든 공유 기록. 그 편집기는 색보정이 있어도 적지 않았다. */
function sharedByOldEditor(): StudioCrdtDocument {
  const document = new StudioCrdtDocument();
  documents.push(document);
  publishStudioCrdtSceneGraphDiff(document, [], [page()]);
  return document;
}
/** 저장본을 먼저 읽고 공유 기록을 합친 원고. 다른 편집기가 여는 순서와 같다. */
const opened = (document: StudioCrdtDocument, saved: readonly PageState[]) => reconcileStudioCrdtSceneGraphPages<El, PageState>(
  saved, document.getStrokes(), document.getSceneElements(), document.getPages(), document.getLayerGroups(),
).pages;
/** 같은 원고를 열어 둔 다른 편집기. 페이지가 바뀌었다는 알림을 받을 때만 화면을 고친다. */
function partner(document: StudioCrdtDocument, screen: readonly PageState[]): { receive: () => readonly PageState[] } {
  const remote = new StudioCrdtDocument(document.encodeStateAsUpdate());
  documents.push(remote);
  let pages = opened(remote, screen);
  remote.subscribeChanges((change) => {
    if (change.changedPageIds.size > 0) pages = opened(remote, pages);
  });
  return { receive: () => { remote.applyUpdate(document.encodeStateAsUpdate()); return pages; } };
}
/** 서버가 저장본에 공유 기록을 합쳐 다시 저장하는 원고. */
function savedAgain(document: StudioCrdtDocument, saved: readonly PageState[]): unknown {
  const doc = new Y.Doc();
  documents.push(doc);
  Y.applyUpdate(doc, document.encodeStateAsUpdate());
  expect(hasValidStudioCrdtRootSchema(doc)).toBe(true);
  return materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: saved }, doc });
}

afterEach(async () => {
  for (const document of documents.splice(0)) document.destroy();
  await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy()));
});

describe("함께 편집하는 페이지의 색보정", () => {
  it("색보정이 한 번도 적힌 적 없는 공유 기록을 열어도 저장본의 색보정이 남는다", () => {
    const document = sharedByOldEditor(), saved = [page({ grade: GRADE })];
    expect(opened(document, saved)).toEqual(saved);
    expect(savedAgain(document, saved)).toEqual({ version: 2, pagesList: saved });

    publishStudioCrdtSceneGraphDiff(document, [page()], [page({ name: "2화" })]);
    const renamed = [page({ name: "2화", grade: GRADE })];
    expect(opened(document, saved)).toEqual(renamed);
    expect(savedAgain(document, saved)).toEqual({ version: 2, pagesList: renamed });
  });

  it("연결될 때 되돌리기 기록의 모든 칸을 다시 맞춰도 저장본의 색보정이 남는다", () => {
    const document = sharedByOldEditor(), dark = { ...GRADE, brightness: 0.6 };
    const history = [[page({ grade: GRADE })], [page({ grade: dark })], [page({ grade: dark, note: "메모" })]];
    const frontier = { strokes: document.getStrokes(), sceneElements: document.getSceneElements(), pages: document.getPages(true), layerGroups: document.getLayerGroups() };
    expect(reconcileStudioCrdtSceneGraphHistory<El, PageState>(history, 2, frontier, null).history).toEqual(history);
  });

  it("저장본에만 있던 색보정을 초기화해도 상대와 저장본에서 사라지고, 지우기 전의 저장본으로 다시 열어도 되살아나지 않는다", () => {
    const document = sharedByOldEditor(), saved = [page({ grade: GRADE })], other = partner(document, saved);
    expect(other.receive()).toEqual(saved);
    publishStudioCrdtSceneGraphDiff(document, saved, [page({ grade: undefined })]);
    expect(other.receive()).toEqual([page()]);
    expect(opened(document, saved)).toEqual([page()]);
    expect(savedAgain(document, saved)).toEqual({ version: 2, pagesList: [page()] });

    publishStudioCrdtSceneGraphDiff(document, [page()], [page({ name: "2화" })]);
    expect(opened(document, saved)).toEqual([page({ name: "2화" })]);
    expect(savedAgain(document, saved)).toEqual({ version: 2, pagesList: [page({ name: "2화" })] });
  });

  it("처음 준 색보정을 되돌리면 상대에게서도 사라지고, 다시 실행하면 돌아온다", () => {
    const document = sharedByOldEditor(), reportError = vi.fn();
    const runtime = { publish: publishStudioCrdtSceneGraphDiff } as unknown as StudioCrdtSceneGraphRuntime;
    const publisher = createStudioCrdtTransitionPublisher({
      actorId: "writer", automaticRasterPublicationEnabled: false, getDocument: () => document, getRuntime: () => runtime, reportError, reportNotice: vi.fn(),
    });
    const plain = [page()], graded = [page({ grade: GRADE })], other = partner(document, plain);
    expect(publisher.publishSceneTransition(plain, graded)).toBe(true);
    expect(other.receive()).toEqual(graded);
    expect(publisher.publishHistoryTransition(graded, plain)).toBe(true);
    expect(other.receive()).toEqual(plain);
    expect(savedAgain(document, graded)).toEqual({ version: 2, pagesList: plain });
    expect(publisher.publishHistoryTransition(plain, graded)).toBe(true);
    expect(other.receive()).toEqual(graded);
    expect(reportError).not.toHaveBeenCalled();
  });

  it("색보정을 쓴 적 없는 페이지에는 색보정 칸을 새로 적지 않는다", () => {
    const document = sharedByOldEditor();
    publishStudioCrdtSceneGraphDiff(document, [page()], [page({ name: "2화" }), page({ id: "page-2" })]);
    for (const id of ["page-1", "page-2"]) {
      const written = [...asStudioCrdtDocumentHost(document).doc.getMap(`studio-page:${id}`).keys()];
      expect(written).toContain("prop:bg");
      expect(written.filter((key) => key.endsWith(":grade"))).toEqual([]);
    }
    expect(studioCrdtBg3dReaderMetadata(document)).toEqual({});
  });
});

describe("색보정을 모르는 옛 편집기", () => {
  it("모르는 칸이 하나라도 있으면 그 페이지를 통째로 읽지 못한다", () => {
    const document = sharedByOldEditor();
    expect(document.getPages().map(({ id }) => id)).toEqual(["page-1"]);
    // 지금 편집기가 모르는 칸으로 대신 확인한다. 옛 편집기에는 색보정이 그런 칸이다.
    asStudioCrdtDocumentHost(document).doc.getMap("studio-page:page-1").set("prop:later", GRADE);
    expect(document.getPages()).toEqual([]);
  });

  it("공유 기록에 색보정이 적힌 뒤에는 읽을 줄 아는 편집기와만 주고받고, 지운 뒤에도 그 조건을 지킨다", async () => {
    const local = sharedByOldEditor(), remote = new StudioCrdtDocument();
    documents.push(remote);
    const api = service(new MemoryStudioCrdtRepository());
    const write = (readerCapabilities?: readonly string[]) =>
      api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(), readerCapabilities });
    const receive = async () => {
      const sync = await api.syncBytes(WORK, remote.encodeStateVector(), STUDIO_CRDT_READER_CAPABILITIES);
      const application = { isActive: () => true, apply: vi.fn(() => remote.applyUpdate(sync.update)) };
      expect(sync).toMatchObject(required);
      expect(() => applyStudioCrdtBg3dReaderUpdate(remote, sync.update, {}, WORK, true, application)).toThrow("최신 편집기");
      expect(application.apply).not.toHaveBeenCalled();
      await applyStudioCrdtBg3dReaderUpdate(remote, sync.update, sync, WORK, true, application);
      return opened(remote, []);
    };
    await write(OLD_READERS);
    expect((await api.syncBytes(WORK, null, OLD_READERS)).requiredReaderCapabilities).toBeUndefined();

    publishStudioCrdtSceneGraphDiff(local, [page()], [page({ grade: GRADE })]);
    expect(studioCrdtBg3dReaderMetadata(local)).toMatchObject(required);
    await expect(write(OLD_READERS)).rejects.toMatchObject(required);
    await write(STUDIO_CRDT_READER_CAPABILITIES);
    await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
    expect(await receive()).toEqual([page({ grade: GRADE })]);

    publishStudioCrdtSceneGraphDiff(local, [page({ grade: GRADE })], [page()]);
    await write(STUDIO_CRDT_READER_CAPABILITIES);
    await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
    expect(await receive()).toEqual([page()]);
  });

  it("로컬에서만 색보정한 페이지의 이름을 서버가 바꾸면 색보정 요구 없이도 이름을 받는다", () => {
    const local = sharedByOldEditor(), server = new StudioCrdtDocument(local.encodeStateAsUpdate());
    documents.push(server);
    publishStudioCrdtSceneGraphDiff(local, [page()], [page({ grade: GRADE })]);
    publishStudioCrdtSceneGraphDiff(server, [page()], [page({ name: "2화" })]);
    const bytes = server.encodeStateAsUpdate(local.encodeStateVector());
    expect(applyStudioCrdtBg3dReaderUpdate(local, bytes, {}, WORK, true,
      { isActive: () => true, apply: () => local.applyUpdate(bytes) })).toBeNull();
    expect(opened(local, [])).toEqual([page({ name: "2화", grade: GRADE })]);
  });

  it("초기화 표시만 있는 기록도 옛 편집기와 교환하지 않되 색보정 저장본은 열린다", async () => {
    const document = sharedByOldEditor();
    publishStudioCrdtSceneGraphDiff(document, [page({ grade: GRADE })], [page()]);
    const api = service(new MemoryStudioCrdtRepository());
    const update = document.encodeStateAsUpdate();
    const write = (readerCapabilities: readonly string[]) => api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: update, readerCapabilities });
    await expect(write(OLD_READERS)).rejects.toMatchObject(required);
    await write(STUDIO_CRDT_READER_CAPABILITIES);
    await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
    expect(studioCrdtBg3dReaderMetadata(document)).toMatchObject(required);
    const remote = sharedByOldEditor();
    const application = { isActive: () => true, apply: () => remote.applyUpdate(update) };
    expect(() => applyStudioCrdtBg3dReaderUpdate(remote, update, {}, WORK, true, application)).toThrow("최신 편집기");
    // 저장본의 색보정은 처음부터 모든 편집기가 읽고 그렸다.
    expect(() => assertStudioAuthoringReader({ pagesList: [page({ grade: GRADE })] }, OLD_READERS)).not.toThrow();
  });
});

import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { asStudioCrdtDocumentHost } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document-host";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { createStudioCrdtTransitionPublisher } from "../../../../../../apps/web/src/domains/creator/studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher";

import type { StudioCrdtSceneGraphRuntime } from "../../../../../../apps/web/src/domains/creator/live/StudioLiveCollaborationProvider";
import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { El } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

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

afterEach(() => {
  for (const document of documents.splice(0)) document.destroy();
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
  });
});

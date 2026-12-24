// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDocumentAndLayerToolsSlice, type DocumentAndLayerToolsSliceDeps } from "../cuttoon-editor/slices/useDocumentAndLayerToolsSlice";
import { setStudioDestructiveConfirmPresenter, type StudioDestructiveActionRequest, type StudioDestructiveAnswer } from "../workspace/destructive-action-preview";
import { isExcludingStudioDrafts, setStudioDraftExportChoice } from "./studio-draft-export";

import type { DrawEl } from "../studio-element-model";
import type { StudioPageSavePipelineDeps } from "../studio-page-save-pipeline";

const { saves } = vi.hoisted(() => ({ saves: [] as { status: string; withoutDrafts: boolean }[] }));
// 저장 과정은 다른 확인을 모두 지난 뒤 저장할 페이지를 들고 묻는다. 그 순서는 저장 과정의 시험이 본다.
vi.mock("../studio-page-save-pipeline", () => ({
  runStudioPageSavePipeline: async (status: string, { pages, askAboutDrafts }: StudioPageSavePipelineDeps) => {
    const save = async () => { saves.push({ status, withoutDrafts: isExcludingStudioDrafts() }); };
    await (askAboutDrafts ? askAboutDrafts(pages, save) : save());
  },
}));

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const draftPage = { id: "first", canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [], elements: [stroke("sketch", { layerRole: "rough" }), stroke("ink")] };
const inkedPage = { ...draftPage, elements: [stroke("ink")] };

function slice(known: Record<string, unknown> = {}): unknown {
  return new Proxy(known, {
    get: (target, key) => (key in target ? target[key as string] : (target[key as string] = Object.assign(vi.fn(), { current: null }))),
  });
}

function handleSave(pages: readonly object[], master: readonly object[] = [], sharedDocument: object | null = null, loadedWork: object | null = null) {
  const deps = new Proxy({
    props: { studioRoute: { projectId: null, documentId: null }, remixId: null },
    editorNavigationCrdtSlice: slice({
      pages, activePage: pages[0], activePageIndex: 0, master: { elements: master }, workId: "work", studioAuthUserId: "owner", editorMountedRef: { current: true }, currentStudioDocumentScopeRef: { current: { workId: "work", authScopeKey: "owner" } }, sharedDocument, settleAdvancedFillRef: { current: vi.fn() },
      t: (_key: string, fallback: string) => fallback,
    }),
    artboardMacroSlice: slice({ elements: [], groups: [], loadedWork }),
    workspacePanelsSlice: slice({ menu: null, pendingSaveIntent: null }),
    fillSelectionStateSlice: slice({ pixelSel: null }),
    companionLayerSelectionSlice: slice({ selected: null }),
  } as Record<string, unknown>, { get: (target, key) => (key in target ? target[key as string] : (target[key as string] = slice())) }) as unknown as DocumentAndLayerToolsSliceDeps;
  const { result } = renderHook(() => useDocumentAndLayerToolsSlice(deps));
  return result.current.handleSave;
}

let asked: StudioDestructiveActionRequest[] = [];
const answerWith = (value: StudioDestructiveAnswer) => setStudioDestructiveConfirmPresenter((request) => { asked.push(request); return value; });
beforeEach(() => { asked = []; saves.length = 0; });
afterEach(() => {
  setStudioDestructiveConfirmPresenter(null);
  setStudioDraftExportChoice("ask");
});

describe("게시할 때의 밑그림", () => {
  it.each([[true, "밑그림 빼고 게시하기"], [false, "밑그림과 함께 게시하기"]])("밑그림이 보이면 묻고 답대로 페이지를 찍는다 (빼기: %s)", async (exclude, label) => {
    answerWith(exclude);
    await handleSave([draftPage])("published");
    expect(asked).toHaveLength(1);
    expect([asked[0]!.confirmLabel, asked[0]!.cancelLabel]).toContain(label);
    expect(saves).toEqual([{ status: "published", withoutDrafts: exclude }]);
    expect(isExcludingStudioDrafts()).toBe(false);
  });

  it("고르지 않고 창을 닫으면 게시하지 않는다", async () => {
    answerWith("dismissed");
    await handleSave([draftPage])("published");
    expect(asked).toHaveLength(1);
    expect(saves).toEqual([]);
  });

  it("공개된 작품은 소유자와 공동 편집자 모두 저장 전에 묻는다", async () => {
    answerWith(true);
    const live = (role: string, status = "published") => ({ role, document: { status } });
    await handleSave([draftPage], [], live("editor"))("draft");
    expect(asked.map(({ confirmLabel }) => confirmLabel)).toEqual(["밑그림 빼고 저장하기"]);
    expect(asked[0]!.intro).toContain("저장하면 독자에게 바로 보여요");
    await handleSave([draftPage], [], live("editor", "draft"))("draft");
    await handleSave([draftPage], [], live("owner"))("draft");
    await handleSave([draftPage], [], null, { status: "published" })("draft");
    expect(asked).toHaveLength(3);
    expect(saves).toEqual([{ status: "draft", withoutDrafts: true }, { status: "draft", withoutDrafts: false }, { status: "draft", withoutDrafts: true }, { status: "draft", withoutDrafts: true }]);
  });

  it("전체 페이지 공통 요소의 밑그림은 숨긴 페이지라도 공개 원본 자료에 들어갈 수 있어 묻는다", async () => {
    answerWith(true);
    const shared = [stroke("shared-sketch", { layerRole: "rough" })];
    await handleSave([{ ...inkedPage, hideMaster: true }], shared)("published");
    expect(asked).toHaveLength(1);
    await handleSave([inkedPage], shared)("published");
    expect(asked).toHaveLength(2);
  });

  it.each(["include", "exclude"] as const)("공동 편집자는 소유자가 정한 공개 범위(%s)를 바꾸지 않는다", async (choice) => {
    answerWith(true);
    const doc = { pagesList: [draftPage], publicDraftProjection: { version: 1, choice,
      pages: [{ pageId: draftPage.id, excludedElementIds: choice === "exclude" ? ["sketch"] : [] }], masterExcludedElementIds: [] } };
    await handleSave([draftPage], [], { role: "editor", document: { status: "published", doc } })("draft");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.intro).toContain("작품 소유자");
    expect(asked[0]!.cancelLabel).toBe("저장하지 않기");
    expect(saves).toEqual([{ status: "draft", withoutDrafts: choice === "exclude" }]);
  });

  it("초안 저장이나 밑그림이 없는 게시에서는 묻지 않는다", async () => {
    answerWith(true);
    await handleSave([draftPage])("draft");
    await handleSave([inkedPage])("published");
    expect(asked).toHaveLength(0);
    expect(saves).toEqual([{ status: "draft", withoutDrafts: false }, { status: "published", withoutDrafts: false }]);
  });
});

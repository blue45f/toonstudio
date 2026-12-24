// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDocumentAndLayerToolsSlice, type DocumentAndLayerToolsSliceDeps } from "../cuttoon-editor/slices/useDocumentAndLayerToolsSlice";
import { setStudioDestructiveConfirmPresenter, type StudioDestructiveActionRequest, type StudioDestructiveAnswer } from "../workspace/destructive-action-preview";
import { isExcludingStudioDrafts, setStudioDraftExportChoice } from "./studio-draft-export";

import type { DrawEl } from "../studio-element-model";

const { saves } = vi.hoisted(() => ({ saves: [] as { status: string; withoutDrafts: boolean }[] }));
vi.mock("../studio-page-save-pipeline", () => ({
  runStudioPageSavePipeline: async (status: string) => { saves.push({ status, withoutDrafts: isExcludingStudioDrafts() }); },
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

function handleSave(pages: readonly object[]) {
  const deps = new Proxy({
    props: { studioRoute: { projectId: null, documentId: null }, remixId: null },
    editorNavigationCrdtSlice: slice({
      pages, activePage: pages[0], activePageIndex: 0, master: { elements: [] }, workId: "work", settleAdvancedFillRef: { current: vi.fn() },
      t: (_key: string, fallback: string) => fallback,
    }),
    artboardMacroSlice: slice({ elements: [], groups: [] }),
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

  it("초안 저장이나 밑그림이 없는 게시에서는 묻지 않는다", async () => {
    answerWith(true);
    await handleSave([draftPage])("draft");
    await handleSave([inkedPage])("published");
    expect(asked).toHaveLength(0);
    expect(saves).toEqual([{ status: "draft", withoutDrafts: false }, { status: "published", withoutDrafts: false }]);
  });
});

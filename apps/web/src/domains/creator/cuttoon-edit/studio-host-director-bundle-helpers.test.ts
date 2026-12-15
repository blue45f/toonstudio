import { describe, expect, it, vi } from "vitest";

import {
  applySingleSlot,
  applyUnifiedSelection,
  createOrchestratorSession,
  orchestrateOneLineSceneBundles,
  resolveActiveOrchestratorView,
} from "../oneline-multi-advisor-chain/oneline-orchestrator-engine";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { isCameraAngleId, isShotTypeId } from "../canvas/panel-shot-tags";
import {
  DIRECTOR_ELEMENT_NAME_PREFIX,
  planOneLineDirectorPageUpdate,
  runStudioApplyOneLineDirectorBundle,
} from "./studio-host-director-bundle-helpers";

function createTestPage(id: string, elements: El[] = []): PageState {
  return {
    id,
    name: id,
    canvasH: 1200,
    bg: "#ffffff",
    bgGrad: null,
    note: "기존 작가 메모",
    elements,
  };
}

function buildAppliedOrchestrator(dialogue = "거기 서! 이대로 지나갈 수 없어!", slotOnly?: "camera" | "balloon") {
  const orchestration = orchestrateOneLineSceneBundles({
    dialogue,
    scenarioId: "chase-standoff",
  });
  const baseSession = createOrchestratorSession(
    orchestration.unifiedBundles[1].slotIndices,
    orchestration.unifiedBundles,
  );
  const session = slotOnly
    ? applySingleSlot(baseSession, slotOnly, orchestration)
    : applyUnifiedSelection(baseSession, orchestration);
  const view = resolveActiveOrchestratorView(orchestration, session);
  return { view, session };
}

describe("studio-host-director-bundle-helpers", () => {
  it("4대 연출 일괄 적용 시 말풍선·효과음·큐 노트·샷/앵글 태그를 커밋하고 OPFS 변경 표시 후 모달을 닫는다", () => {
    const existingStroke: El = {
      id: "draw-existing",
      type: "draw",
      name: "기존 선화",
      points: [10, 10, 120, 120],
      stroke: "#111111",
      strokeWidth: 4,
    };
    const initialPages = [createTestPage("p1", [existingStroke])];
    const pagesHistoryRef = { current: [initialPages] };
    const pagesHiRef = { current: 0 };
    const currentPageIdRef = { current: "p1" };

    const callOrder: string[] = [];
    const markStudioDocumentChanged = vi.fn(() => {
      callOrder.push("markDirty");
      return true;
    });
    const commitPages = vi.fn((nextPages: PageState[]) => {
      callOrder.push("commitPages");
      pagesHistoryRef.current = [...pagesHistoryRef.current.slice(0, pagesHiRef.current + 1), nextPages];
      pagesHiRef.current = pagesHistoryRef.current.length - 1;
      return true;
    });
    const setSelectedId = vi.fn();
    const setTool = vi.fn();
    const setStatusNotice = vi.fn();
    const announceDrawingShortcut = vi.fn();
    const setError = vi.fn();
    const setAiSuperSuiteOpen = vi.fn();

    const { view, session } = buildAppliedOrchestrator();

    runStudioApplyOneLineDirectorBundle({
      view,
      session,
      canvasWidth: 800,
      pages: initialPages,
      pagesHistoryRef,
      pagesHiRef,
      currentPageId: "p1",
      currentPageIdRef,
      activePageMutationLocked: false,
      masterEditMode: false,
      markStudioDocumentChanged,
      commitPages,
      setSelectedId,
      setTool,
      setStatusNotice,
      announceDrawingShortcut,
      setError,
      setAiSuperSuiteOpen,
    });

    expect(callOrder).toEqual(["markDirty", "commitPages"]);
    expect(commitPages).toHaveBeenCalledTimes(1);
    const updatedPage = pagesHistoryRef.current[pagesHiRef.current]![0]!;
    expect(updatedPage.elements.some((el) => el.id === "draw-existing")).toBe(true);

    const directorElements = updatedPage.elements.filter((el) => el.name?.startsWith(DIRECTOR_ELEMENT_NAME_PREFIX));
    expect(directorElements.some((el) => el.type === "bubble")).toBe(true);
    expect(directorElements.some((el) => el.name === "4대 연출 효과음" && el.type === "text")).toBe(true);
    expect(directorElements.some((el) => el.name === "4대 연출 큐 노트" && el.type === "text")).toBe(true);

    expect(isShotTypeId(updatedPage.shotType)).toBe(true);
    expect(isCameraAngleId(updatedPage.cameraAngle)).toBe(true);
    expect(updatedPage.note).toContain("기존 작가 메모");
    expect(updatedPage.note).toContain("[4대 원라인 연출]");

    expect(setSelectedId).toHaveBeenCalledTimes(1);
    expect(setTool).toHaveBeenCalledWith("select");
    expect(setError).toHaveBeenCalledWith(null);
    expect(setStatusNotice).toHaveBeenCalledTimes(1);
    expect(announceDrawingShortcut).toHaveBeenCalledTimes(1);
    expect(setAiSuperSuiteOpen).toHaveBeenCalledWith(false);

    // Undo / Redo 라운드트립 확인
    pagesHiRef.current -= 1;
    expect(pagesHistoryRef.current[pagesHiRef.current]![0]!.elements).toEqual([existingStroke]);
    pagesHiRef.current += 1;
    expect(pagesHistoryRef.current[pagesHiRef.current]![0]!.elements.length).toBeGreaterThan(1);
  });

  it("재적용 시 기존 4대 연출 요소를 중복 추가하지 않고 교체한다", () => {
    const page = createTestPage("p1");
    const first = buildAppliedOrchestrator("그날 들었던 목소리가 맴돈다.");
    const pass1 = planOneLineDirectorPageUpdate(page, first.view, first.session, 800);
    const second = buildAppliedOrchestrator("지금 문을 열면 다신 못 돌아가!");
    const pass2 = planOneLineDirectorPageUpdate(pass1.nextPage, second.view, second.session, 800);

    const sfxCount = pass2.nextPage.elements.filter((el) => el.name === "4대 연출 효과음").length;
    const noteCount = pass2.nextPage.elements.filter((el) => el.name === "4대 연출 큐 노트").length;
    expect(sfxCount).toBe(1);
    expect(noteCount).toBe(1);
    expect(pass2.nextPage.note?.match(/\[4대 원라인 연출\]/g)?.length).toBe(1);
  });

  it("개별 슬롯 적용 시 해당 요소만 반영하고 모달을 열어 둔다", () => {
    const initialPages = [createTestPage("p1")];
    const pagesHistoryRef = { current: [initialPages] };
    const pagesHiRef = { current: 0 };
    const setAiSuperSuiteOpen = vi.fn();
    const { view, session } = buildAppliedOrchestrator("조금만 기다려 줄래?", "camera");

    runStudioApplyOneLineDirectorBundle({
      view,
      session,
      canvasWidth: 800,
      pages: initialPages,
      pagesHistoryRef,
      pagesHiRef,
      currentPageId: "p1",
      currentPageIdRef: { current: "p1" },
      activePageMutationLocked: false,
      masterEditMode: false,
      markStudioDocumentChanged: () => true,
      commitPages: (nextPages) => {
        pagesHistoryRef.current = [initialPages, nextPages];
        pagesHiRef.current = 1;
        return true;
      },
      setSelectedId: vi.fn(),
      setTool: vi.fn(),
      setStatusNotice: vi.fn(),
      announceDrawingShortcut: vi.fn(),
      setError: vi.fn(),
      setAiSuperSuiteOpen,
    });

    const updated = pagesHistoryRef.current[1]![0]!;
    expect(isShotTypeId(updated.shotType)).toBe(true);
    expect(updated.elements.some((el) => el.name === "4대 연출 큐 노트")).toBe(true);
    expect(updated.elements.some((el) => el.type === "bubble")).toBe(false);
    expect(setAiSuperSuiteOpen).not.toHaveBeenCalled();
  });

  it("잠긴 페이지나 마스터 편집 모드에서는 에러를 기록하고 예외를 던져 실패 상태를 알린다", () => {
    const initialPages = [createTestPage("p1")];
    const setError = vi.fn();
    const commitPages = vi.fn(() => true);
    const setAiSuperSuiteOpen = vi.fn();
    const { view, session } = buildAppliedOrchestrator();

    expect(() =>
      runStudioApplyOneLineDirectorBundle({
        view,
        session,
        canvasWidth: 800,
        pages: initialPages,
        pagesHistoryRef: { current: [initialPages] },
        pagesHiRef: { current: 0 },
        currentPageId: "p1",
        currentPageIdRef: { current: "p1" },
        activePageMutationLocked: true,
        masterEditMode: false,
        markStudioDocumentChanged: () => true,
        commitPages,
        setSelectedId: vi.fn(),
        setTool: vi.fn(),
        setStatusNotice: vi.fn(),
        announceDrawingShortcut: vi.fn(),
        setError,
        setAiSuperSuiteOpen,
      }),
    ).toThrow("잠긴 페이지");

    expect(commitPages).not.toHaveBeenCalled();
    expect(setAiSuperSuiteOpen).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith("잠긴 페이지에는 4대 원라인 연출을 적용할 수 없어요.");
  });
});

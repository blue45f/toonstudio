import { describe, expect, it, vi } from "vitest";

import { runStudioOpenQuickAccessPalette } from "../cuttoon-edit/studio-host-workspace-helpers";
import { DEFAULT_STUDIO_QUICK_ACCESS_STATE, STUDIO_QUICK_ACCESS_MAX_COMMANDS } from "../studio-quick-access";
import * as integration from "../studio-quick-access-integration";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { studioSearchQuickPinId, studioSearchQuickPinState } from "./studio-search-quick-pin";
import type { StudioSearchQuickPinOwner } from "./use-studio-search-quick-pin";

describe("검색 명령과 빠른 액세스의 대응", () => {
  it("등록된 모든 명령이 동작별로 한 번씩 대응한다", () => {
    const ids = STUDIO_COMMAND_CATALOG.flatMap(({ id }) => studioSearchQuickPinId(id) ?? []);
    expect(ids.sort()).toEqual([...integration.STUDIO_QUICK_ACCESS_COMMAND_IDS].sort());
    for (const id of ids) expect(integration.resolveStudioQuickAccessExecutionIntent(id)).toBeTruthy();
    expect(studioSearchQuickPinId("transform.pixel-selection")).toBe("transform");
    expect(studioSearchQuickPinId("edit.delete-selection")).toBe("delete");
    expect(studioSearchQuickPinId("text.add-balloon")).toBe("add-bubble");
    expect(studioSearchQuickPinId("view.fit-width")).toBe("fit-canvas");
    expect(studioSearchQuickPinId("file.save-draft")).toBe("save");
    expect(studioSearchQuickPinId("window.tool-properties")).toBe("properties");
  });

  it("다른 변형·선택 영역 내용 삭제·공개·임의 ID는 고정하지 않는다", () => {
    for (const id of ["tool.transform", "edit.clear-selection", "file.publish", "pen", "constructor", "__proto__"]) {
      expect(studioSearchQuickPinId(id)).toBeNull();
    }
  });

  it("사용자 세트가 가득 찼거나 읽기 전용이면 중복·누락 명령과 구분한다", () => {
    const owner: StudioSearchQuickPinOwner = {
      token: Symbol(), state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, busy: false, readOnly: false,
      availability: { pen: true, delete: true, duplicate: false },
      catalog: integration.buildStudioQuickAccessCommandCatalog({ pen: true, delete: true }),
      prepare: vi.fn(), persist: vi.fn(),
    };
    expect(studioSearchQuickPinState(owner, "pen")).toBe("pinned");
    expect(studioSearchQuickPinState(owner, "duplicate")).toBe("locked");
    expect(studioSearchQuickPinState(owner, "delete")).toBe("ready");
    expect(studioSearchQuickPinState({ ...owner, catalog: [] }, "delete")).toBe("unsupported");
    expect(studioSearchQuickPinState({ ...owner, readOnly: true }, "delete")).toBe("read-only");
    expect(studioSearchQuickPinState({ ...owner, busy: true }, "delete")).toBe("busy");
    expect(studioSearchQuickPinState(owner, "constructor")).toBe("unsupported");
    const state = {
      ...DEFAULT_STUDIO_QUICK_ACCESS_STATE,
      sets: [{
        id: DEFAULT_STUDIO_QUICK_ACCESS_STATE.activeSetId, name: "세트",
        commandIds: Array.from({ length: STUDIO_QUICK_ACCESS_MAX_COMMANDS }, (_, index) => `custom-${index}`),
      }],
    };
    expect(studioSearchQuickPinState({ ...owner, state }, "delete")).toBe("full");
  });
});

function loadFixture() {
  const runtime = {
    ...integration,
    loadStudioQuickAccessState: vi.fn<typeof integration.loadStudioQuickAccessState>().mockResolvedValue({
      state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, authority: "sqlite-opfs", failure: null,
    }),
  };
  const options = {
    currentWorkspaceOwnerScope: "guest", quickAccessIntegration: null, quickAccessState: null,
    quickAccessLoadedOwnerScopeRef: { current: null }, quickAccessLoadEpochRef: { current: 0 },
    quickAccessOwnerScopeRef: { current: "guest" }, quickAccessIntegrationRef: { current: null },
    quickAccessPersistenceWarningRef: { current: false },
    loadStudioQuickAccessIntegration: vi.fn(async () => runtime),
    setQuickAccessPaletteLoading: vi.fn(), setQuickAccessIntegration: vi.fn(), setQuickAccessState: vi.fn(),
    announceDrawingShortcut: vi.fn(), loadFailedMessage: "설정을 읽지 못했어요.",
  };
  return { runtime, options };
}

describe("검색에서 요청한 빠른 액세스 설정 읽기", () => {
  it("현재 세트를 한 번 읽고 이미 불러온 세트에는 기존 팔레트를 바로 연다", async () => {
    const { runtime, options } = loadFixture();
    await expect(runStudioOpenQuickAccessPalette(options)).resolves.toBe(true);
    expect(runtime.loadStudioQuickAccessState).toHaveBeenCalledWith("guest");
    expect(options.setQuickAccessState).toHaveBeenCalledWith(DEFAULT_STUDIO_QUICK_ACCESS_STATE);
    expect(options.announceDrawingShortcut).not.toHaveBeenCalled();
    const show = vi.fn();
    await runStudioOpenQuickAccessPalette({
      ...options, quickAccessIntegration: runtime, quickAccessState: DEFAULT_STUDIO_QUICK_ACCESS_STATE,
      showLoadedStudioQuickAccessPalette: show,
    });
    expect(show).toHaveBeenCalledOnce();
    expect(runtime.loadStudioQuickAccessState).toHaveBeenCalledOnce();
  });

  it("설정을 읽지 못하면 검색 고정은 기본값을 덮어쓰지 않고 팔레트의 세션 모드는 유지한다", async () => {
    const { runtime, options } = loadFixture();
    runtime.loadStudioQuickAccessState.mockResolvedValue({
      state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, authority: "memory-only", failure: "read-failed",
    });
    await expect(runStudioOpenQuickAccessPalette(options)).resolves.toBe(false);
    expect(options.setQuickAccessState).not.toHaveBeenCalled();
    expect(options.quickAccessLoadedOwnerScopeRef.current).toBeNull();
    expect(options.setQuickAccessPaletteLoading).toHaveBeenLastCalledWith(false);
    const show = vi.fn();
    await runStudioOpenQuickAccessPalette({ ...options, showLoadedStudioQuickAccessPalette: show });
    expect(show).toHaveBeenCalledOnce();
    expect(options.quickAccessPersistenceWarningRef.current).toBe(true);
  });

  it("설정을 읽는 사이 계정이 바뀌면 앞선 결과를 버린다", async () => {
    const { runtime, options } = loadFixture();
    runtime.loadStudioQuickAccessState.mockImplementationOnce(async () => {
      options.quickAccessOwnerScopeRef.current = "owner-0123456789abcdef";
      return { state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, authority: "sqlite-opfs", failure: null };
    });
    await expect(runStudioOpenQuickAccessPalette(options)).resolves.toBe(false);
    expect(options.setQuickAccessIntegration).not.toHaveBeenCalled();
    expect(options.setQuickAccessState).not.toHaveBeenCalled();
    expect(options.quickAccessLoadedOwnerScopeRef.current).toBeNull();
  });
});

// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./command-palette";

import * as searchClient from "@/platform/search-client";
import { useI18n } from "@/shared/lib/i18n";
import {
  resetStudioCommandSearchBridgeForTests,
  subscribeStudioCommandExecutionFromPalette,
  subscribeStudioCommandSearchFromAppShell,
} from "@/shared/lib/studio-command-search-bridge";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mockPush = vi.fn();
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
vi.mock("@/shared/navigation/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
vi.mock("@/shared/fx", () => ({
  playSfx: vi.fn(),
  getAudioState: () => ({ sfxEnabled: true, bgmEnabled: false, muted: false, volume: 0.55, bgmVolume: 0.48 }),
  setSfxEnabled: vi.fn(),
  setBgmEnabled: vi.fn(),
}));

/** 다 불러온 편집기. 메뉴 명령만 바로 실행할 수 있고, 설정 칸은 편집기 검색에서만 열 수 있다. */
function openEditor(runnable: readonly string[]) {
  const execute = vi.fn(() => true);
  const openEditorSearch = vi.fn();
  subscribeStudioCommandExecutionFromPalette({
    inspect: ({ commandId }) => ({ status: runnable.includes(commandId) ? "executable" : "unbound" }),
    execute,
  });
  subscribeStudioCommandSearchFromAppShell(openEditorSearch);
  return { execute, openEditorSearch };
}

async function searchFor(query: string) {
  const onOpenChange = vi.fn();
  render(<CommandPalette open onOpenChange={onOpenChange} />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
  // 도움말·편집기 기능 찾기는 늦게 불러온다. 첫 결과가 나올 때까지 기다린다.
  await screen.findAllByRole("option", {}, { timeout: 20_000 });
  return onOpenChange;
}

const list = () => screen.getByRole("listbox").textContent ?? "";

describe("원고 편집기 안에서 연 명령 검색", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    mockPush.mockReset();
    resetStudioCommandSearchBridgeForTests();
    window.history.replaceState({}, "", "/studio/canvas");
    vi.spyOn(searchClient, "fetchSearchResponse")
      .mockResolvedValue({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] });
  });

  afterEach(() => {
    cleanup();
    resetStudioCommandSearchBridgeForTests();
    act(() => useI18n.setState({ lang: "ko" }));
    window.history.replaceState({}, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it.each(["/", "/studio/p/mock/overview", "/studio/work/demo/brush-lab"])(
    "%s 에서 고른 지우개는 키 입력을 흉내 내지 않고 지우개로 연다",
    async path => {
      window.history.replaceState({}, "", path);
      const onKey = vi.fn();
      window.addEventListener("keydown", onKey);
      try {
        const onOpenChange = await searchFor("/지우개");
        const eraser = await screen.findByRole("option", { name: /^지우개/ }, { timeout: 20_000 });
        expect(eraser.dataset.value).toBe("tool-eraser");
        expect(screen.queryByRole("option", { name: /SKP/ })).toBeNull();
        fireEvent.click(eraser);
        expect(onKey).not.toHaveBeenCalled();
        expect(mockPush).toHaveBeenCalledExactlyOnceWith("/studio/canvas?startTool=draw&openTool=eraser");
        expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
      } finally {
        window.removeEventListener("keydown", onKey);
      }
    }, 30_000,
  );

  it("열리는 중인 원고에서 새 원고로 이탈하지 않고 준비가 끝나면 같은 결과로 다시 시도한다", async () => {
    window.history.replaceState({}, "", "/studio/p/demo/d/page");
    const onOpenChange = await searchFor("/지우개");
    const row = await screen.findByRole("option", { name: /^지우개/ });
    fireEvent.click(row);
    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    const { execute } = openEditor(["tool.eraser"]);
    execute.mockReturnValueOnce(false);
    fireEvent.click(row);
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(row);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("편집기 기능 실행이 거절되면 같은 이름으로 기능 위치를 보여 준다", async () => {
    const { execute, openEditorSearch } = openEditor(["file.checkpoints"]);
    execute.mockReturnValueOnce(false);
    const onOpenChange = await searchFor("저장 기록");
    fireEvent.click(await screen.findByRole("option", { name: /^저장 기록/ }, { timeout: 20_000 }));
    expect(openEditorSearch).toHaveBeenCalledExactlyOnceWith({ scope: "all", query: expect.stringContaining("저장 기록") });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("쓸 수 있는 메뉴 명령을 «불러오는 중»이라고 막지 않고 고르면 바로 실행한다", async () => {
    const { execute, openEditorSearch } = openEditor(["file.checkpoints"]);
    const onOpenChange = await searchFor("저장 기록");
    const row = await screen.findByRole("option", { name: /^저장 기록/ }, { timeout: 20_000 });
    expect(list()).not.toMatch(/현 문서 불가|바로 사용 불가|불러오는 중/);

    expect(row.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ commandId: "file.checkpoints" }));
    expect(openEditorSearch).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  }, 30_000);

  it("설정 칸이나 지금 못 쓰는 기능은 그 이름으로 편집기 검색을 열어 이유까지 보게 한다", async () => {
    const { execute, openEditorSearch } = openEditor([]);
    const onOpenChange = await searchFor("필압 곡선");
    const row = await screen.findByRole("option", { name: /필압·기울기 곡선/ }, { timeout: 20_000 });

    fireEvent.click(row);
    expect(openEditorSearch).toHaveBeenCalledExactlyOnceWith({ scope: "all", query: "필압·기울기 곡선" });
    expect(execute).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  }, 30_000);

  it("위에 이미 나온 도구와 같은 명령은 되풀이하지 않는다", async () => {
    openEditor(["file.timelapse", "file.export"]);
    await searchFor("타임랩스");
    // 편집기 기능 결과가 도착한 뒤에 센다.
    await vi.waitFor(() => expect(list()).toContain("소재 마켓에서"), { timeout: 20_000 });
    expect(screen.getAllByRole("option", { name: /그리기 과정 타임랩스/ })).toHaveLength(1);
  }, 30_000);

  it("영어 화면에서는 이름과 위치를 영어로 보여 주고 편집기 검색도 영어 이름으로 연다", async () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { openEditorSearch } = openEditor([]);
    await searchFor("pressure and tilt");
    const row = await screen.findByRole("option", { name: /^Pressure and tilt curve/i }, { timeout: 20_000 });
    expect(screen.getByText("Manuscript editor features")).toBeTruthy();
    expect(row.textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(row);
    expect(openEditorSearch).toHaveBeenCalledExactlyOnceWith({
      scope: "all",
      query: expect.stringMatching(/^Pressure and tilt curve/i),
    });
  }, 30_000);

  it("편집기를 아직 불러오는 중이면 기다렸다가 다시 찾으라고 알린다", async () => {
    await searchFor("저장 기록");
    await screen.findByText(/원고 편집기를 아직 불러오는 중이라/, {}, { timeout: 20_000 });
  }, 30_000);
});

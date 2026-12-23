// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as Dialog from "@radix-ui/react-dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./command-palette";
import { CommandPaletteHost } from "./command-palette-host";
import * as searchClient from "@/platform/search-client";
import { studioCommandEventBus } from "@/shared/architecture/studio-command-event-bus";
import {
  resetStudioCommandSearchBridgeForTests,
  subscribeStudioCommandExecutionFromPalette,
} from "@/shared/lib/studio-command-search-bridge";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";
import { PALETTE_STUDIO_TOOLS } from "./command-palette-data";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mockPush = vi.fn();
vi.mock("@/shared/navigation/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/shared/fx", () => ({
  playSfx: vi.fn(),
  getAudioState: () => ({
    sfxEnabled: true,
    bgmEnabled: false,
    muted: false,
    volume: 0.55,
    bgmVolume: 0.48,
  }),
  setSfxEnabled: vi.fn(),
  setBgmEnabled: vi.fn(),
}));

describe("CommandPalette", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    mockPush.mockReset();
    useUi.setState({ commandPaletteOpen: false });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("open이 false일 때는 DOM에 렌더링되지 않는다", () => {
    render(<CommandPalette open={false} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("open이 true일 때 다이얼로그와 검색 입력창, 카테고리 탭, 푸터 키보드 힌트를 렌더링한다", () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByPlaceholderText(/작품 제목, 작가, 기능 명령, 스튜디오 도구 검색/)).toBeDefined();

    // 탭 확인
    expect(screen.getByRole("tab", { name: /전체/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /작품/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /명령어/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /스튜디오/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /페이지/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /단축키/ })).toBeDefined();

    // 키보드 가이드 확인
    expect(screen.getByText("분류 전환")).toBeDefined();
    expect(screen.getByText("접두사 필터")).toBeDefined();
  });

  it.each(["", "webtoon", "#", "?"])("영어 화면의 고정 문구에 한글이 남지 않는다(검색어 '%s')", async (query) => {
    useI18n.setState({ lang: "en" });
    try {
      render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
      await act(async () => { fireEvent.change(screen.getByRole("combobox"), { target: { value: query } }); });
      const headings = [...document.querySelectorAll("[cmdk-group-heading]")].map((heading) => heading.textContent);
      expect(headings.length).toBeGreaterThan(0);
      expect(headings.join(" ")).not.toMatch(/[가-힣]/u);
      // 도구의 이름과 설명은 아직 한국어 자료로만 온다. 그 자료를 뺀 나머지를 본다.
      const toolCopy = PALETTE_STUDIO_TOOLS.flatMap((tool) => [tool.name, tool.tip, ...(tool.competitorAliases ?? []).map((alias) => alias.term)]);
      const leftovers: string[] = [];
      const walker = document.createTreeWalker(screen.getByRole("dialog"), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent?.trim() ?? "";
        const aiPrompt = walker.currentNode.parentElement?.textContent?.startsWith("Prepared AI prompt");
        if (/[가-힣]/u.test(text) && !toolCopy.includes(text) && !aiPrompt) leftovers.push(text);
      }
      expect(leftovers).toEqual([]);
    } finally { act(() => useI18n.setState({ lang: "ko" })); }
  });

  it("카테고리 탭 클릭 시 해당 모드로 필터링된다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    const commandTab = screen.getByRole("tab", { name: /명령어/ });
    await act(async () => {
      fireEvent.click(commandTab);
    });

    // 명령어 항목들이 노출되는지 확인
    await waitFor(() => {
      expect(screen.getAllByText("효과음(SFX) 켜고 끄기").length).toBeGreaterThan(0);
      expect(screen.getByText("현재 페이지 링크 복사")).toBeDefined();
    });
  });

  it("방향키 초점 이동 후 내부 Tab은 보존하고 모달 경계에서만 순환한다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    const allTab = screen.getByRole("tab", { name: "전체" });
    const titlesTab = screen.getByRole("tab", { name: /작품/ });
    allTab.focus();
    fireEvent.keyDown(allTab, { key: "ArrowRight" });

    await waitFor(() => {
      expect(titlesTab.getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(titlesTab);
    });

    // 선택 상태는 초점보다 먼저 바뀔 수 있다. 실제 rAF 초점 이동 뒤 키보드 계약을 확인한다.
    const interiorBackward = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    expect(fireEvent(titlesTab, interiorBackward)).toBe(true);
    expect(interiorBackward.defaultPrevented).toBe(false);

    // 빈 작품 범위에서는 활성 탭이 마지막 Tab 대상이므로 앞으로 이동하면 모달 첫 입력창으로 순환한다.
    const first = screen.getByRole("combobox");
    const forwardBoundary = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    expect(fireEvent(titlesTab, forwardBoundary)).toBe(false);
    expect(forwardBoundary.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backwardBoundary = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    expect(fireEvent(first, backwardBoundary)).toBe(false);
    expect(backwardBoundary.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(titlesTab);

    first.focus();
    const interiorForward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    expect(fireEvent(first, interiorForward)).toBe(true);
    expect(interiorForward.defaultPrevented).toBe(false);
    expect(titlesTab.getAttribute("aria-selected")).toBe("true");
  });

  it("접두사(>) 입력 시 명령어 모드로 자동 전환된다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/작품 제목, 작가, 기능 명령/);
    await act(async () => {
      fireEvent.input(input, { target: { value: ">링크" } });
      fireEvent.change(input, { target: { value: ">링크" } });
    });

    await waitFor(() => {
      expect(screen.getAllByText("현재 페이지 링크 복사").length).toBeGreaterThan(0);
    });
  });

  it("접두사(/) 입력 시 스튜디오 도구 모드로 자동 전환된다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/작품 제목, 작가, 기능 명령/);
    await act(async () => {
      fireEvent.input(input, { target: { value: "/펜" } });
      fireEvent.change(input, { target: { value: "/펜" } });
    });

    await waitFor(() => {
      expect(screen.getAllByText("G펜 / 잉크 브러시").length).toBeGreaterThan(0);
    });
  });

  it("닫기 버튼 클릭 시 onOpenChange(false)를 호출하며 44x44px 터치 타깃을 갖는다", () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={onOpenChange} />);

    const closeBtn = screen.getByRole("button", { name: /close|닫기/i });
    expect(closeBtn.className).toContain("size-11");
    fireEvent.click(closeBtn);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ["퍼펫 워프", "퍼펫 워프 (관절 포즈 변형)", "csp", "/studio/canvas"],
    ["Liquify", "액화 / 유동화 브러시", "photoshop", "/studio/canvas"],
    ["단면 컷어웨이", "3D 단면 컷어웨이 (벽면 절단)", "sketchup", "/studio/bg3d"],
    ["QuickShape", "퀵셰이프 (스마트 도형 보정)", "procreate", "/studio/canvas"],
  ])("경쟁 앱 용어 '%s' 검색 시 대응 기능이 최상단에 매칭되고 Enter로 정본 라우트에 진입한다", async (query, expectedName, expectedVendor, expectedHref) => {
    const onOpenChange = vi.fn();
    window.history.replaceState({}, "", "/");
    render(<CommandPalette open={true} onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: query } });
      fireEvent.change(input, { target: { value: query } });
    });

    await waitFor(() => {
      expect(screen.getAllByText(expectedName).length).toBeGreaterThan(0);
    });
    expect(document.querySelector(`[data-competitor-vendor="${expectedVendor}"]`)).not.toBeNull();

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(expectedHref);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it.each([
    ["컬러드롭", "페인트 버킷 (채우기)", "tool.fill"],
    ["/쉐이퍼", "3D 캐릭터 작업실", "insert.character-3d"],
  ])("열린 원고에서 %s 검색 후 Enter를 누르면 %s을 즉시 실행한다", async (query, name, commandId) => {
    const onOpenChange = vi.fn();
    const executedCommands: string[] = [];
    resetStudioCommandSearchBridgeForTests();
    const unsubscribe = subscribeStudioCommandExecutionFromPalette({
      inspect: (req) => ({ status: "executable", label: req.label }),
      execute: (req) => {
        executedCommands.push(req.commandId);
        return true;
      },
    });
    window.history.replaceState({}, "", "/studio/work/demo");
    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.input(input, { target: { value: query } });
        fireEvent.change(input, { target: { value: query } });
      });

      await waitFor(() => {
        expect(screen.getAllByText(name).length).toBeGreaterThan(0);
      });

      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      await waitFor(() => {
        expect(executedCommands).toEqual([commandId]);
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
      expect(mockPush).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetStudioCommandSearchBridgeForTests();
      window.history.replaceState({}, "", "/");
    }
  });

  it("편집 캔버스(/studio/work/demo)에서 비활성(disabled) 명령은 이유만 안내하고 실행·이탈하지 않는다", async () => {
    const onOpenChange = vi.fn();
    const executeSpy = vi.fn(() => true);
    resetStudioCommandSearchBridgeForTests();
    const unsubscribe = subscribeStudioCommandExecutionFromPalette({
      inspect: () => ({ status: "disabled", reason: "이미지 레이어를 먼저 선택하세요." }),
      execute: executeSpy,
    });
    window.history.replaceState({}, "", "/studio/work/demo");
    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.input(input, { target: { value: "렌즈 블러" } });
        fireEvent.change(input, { target: { value: "렌즈 블러" } });
      });

      await waitFor(() => {
        expect(screen.getAllByText("렌즈 블러 (피사계 심도 흐림)").length).toBeGreaterThan(0);
      });

      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      expect(executeSpy).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
    } finally {
      unsubscribe();
      resetStudioCommandSearchBridgeForTests();
      window.history.replaceState({}, "", "/");
    }
  });

  it("단축키 탭 선택 또는 '?' 접두사 입력 시 단축키 항목을 렌더링하고 '단축키' 접두사 배지를 표시한다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    const shortcutTab = screen.getByRole("tab", { name: /단축키/ });
    await act(async () => {
      fireEvent.click(shortcutTab);
    });

    await waitFor(() => {
      expect(screen.getByText(/스튜디오 캔버스 단축키 \(\d+\)/)).toBeDefined();
      expect(screen.getByRole("option", { name: /G펜 \/ 잉크 브러시.*B$/u })).toBeDefined();
    });
    // 페이지 이동과 명령에는 받아 주는 키가 없으므로 단축키로 가르치지 않는다.
    expect(screen.queryByRole("option", { name: /내 작업|효과음\(SFX\)/u })).toBeNull();

    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: "?지우개" } });
      fireEvent.change(input, { target: { value: "?지우개" } });
    });

    await waitFor(() => {
      const prefixPill = screen.getByText((_text, el) => el?.tagName === "SPAN" && el.textContent === "?단축키");
      expect(prefixPill).toBeDefined();
      expect(screen.getByRole("option", { name: /^지우개.*E$/u })).toBeDefined();
      expect(screen.queryByRole("option", { name: /G펜/u })).toBeNull();
    });
    expect(screen.queryByText("통합 검색 결과 열기")).toBeNull();
  });

  it("'#' 접두사 입력 시에만 '태그' 배지를 표시하고 강좌·도움말 전용 검색어에서는 빈 결과 안내를 숨긴다", async () => {
    vi.spyOn(searchClient, "fetchSearchResponse").mockResolvedValue({
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    });

    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");

    await act(async () => {
      fireEvent.input(input, { target: { value: "#로판" } });
      fireEvent.change(input, { target: { value: "#로판" } });
    });
    const tagPill = screen.getByText((_text, el) => el?.tagName === "SPAN" && el.textContent === "#태그");
    expect(tagPill).toBeDefined();

    await act(async () => {
      fireEvent.input(input, { target: { value: "아이레벨" } });
      fireEvent.change(input, { target: { value: "아이레벨" } });
    });

    await waitFor(() => {
      expect(screen.getByText(/강좌 \(\d+\)/)).toBeDefined();
      expect(screen.getByText("아이레벨과 소실점으로 공간 설계하기")).toBeDefined();
    }, { timeout: 3000 });
    expect(screen.queryByText("통합 검색 결과 열기")).toBeNull();
  });

  it("한글 IME 조합 중 Enter는 라이브 명령을 실행하지 않고, 중복 Enter는 단일 실행만 허용한다", async () => {
    const onOpenChange = vi.fn();
    const executeSpy = vi.fn(() => true);
    resetStudioCommandSearchBridgeForTests();
    const unsubscribe = subscribeStudioCommandExecutionFromPalette({
      inspect: (req) => ({ status: "executable", label: req.label }),
      execute: executeSpy,
    });
    window.history.replaceState({}, "", "/studio/work/demo");
    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.input(input, { target: { value: "클리핑" } });
        fireEvent.change(input, { target: { value: "클리핑" } });
      });

      await waitFor(() => {
        expect(screen.getAllByText("아래 레이어에 클리핑").length).toBeGreaterThan(0);
      });

      // 1) IME 조합 시작 후 Enter는 실행을 차단해야 한다.
      await act(async () => {
        fireEvent.compositionStart(input);
        fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      });
      expect(executeSpy).not.toHaveBeenCalled();

      // 2) compositionend 직후 동일 틱 Enter 역시 조합 확정용이므로 차단되어야 한다.
      await act(async () => {
        fireEvent.compositionEnd(input);
        fireEvent.keyDown(input, { key: "Enter" });
      });
      expect(executeSpy).not.toHaveBeenCalled();

      // 다음 틱 이후 정상 Enter를 연속 2회 눌러도 claimExecution 가드로 단 1회만 실행된다.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        fireEvent.keyDown(input, { key: "Enter" });
        fireEvent.keyDown(input, { key: "Enter" });
      });

      expect(executeSpy).toHaveBeenCalledTimes(1);
      expect(executeSpy).toHaveBeenCalledWith(expect.objectContaining({ commandId: "layer.clipping-mask" }));
      expect(mockPush).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetStudioCommandSearchBridgeForTests();
      window.history.replaceState({}, "", "/");
    }
  });

  it("접두사(>) 검색어가 일치하지 않아도 무한 로딩에 빠지지 않고 빈 상태 안내를 표시한다", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: ">없는명령어xyz" } });
      fireEvent.change(input, { target: { value: ">없는명령어xyz" } });
    });

    await waitFor(() => {
      expect(screen.getByText("통합 검색 결과 열기")).toBeDefined();
    }, { timeout: 2000 });
  });

  it("'#' 접두사 입력 시 태그 전용 탐색 섹션을 제공하고 전체 모드 추천 블록을 숨긴다", async () => {
    vi.spyOn(searchClient, "fetchSearchResponse").mockResolvedValue({
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    });
    const onOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: "#힐링" } });
      fireEvent.change(input, { target: { value: "#힐링" } });
    });

    expect(screen.getByText("#힐링 태그로 작품 탐색")).toBeDefined();
    expect(screen.queryByText("인기 탐색 태그")).toBeNull();
  });

  it.each([">", "@", "/", "#", "?"])("%s 접두사 뒤에도 범위 탭 선택이 검색어를 보존하며 적용된다", async (prefix) => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: `${prefix}레이어` } });
    const pagesTab = screen.getByRole("tab", { name: /페이지/ });
    fireEvent.click(pagesTab);

    expect(input.getAttribute("value")).toBe("레이어");
    expect(pagesTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(pagesTab.id);
    fireEvent.keyDown(pagesTab, { key: "ArrowLeft" });
    await waitFor(() => {
      const studioTab = screen.getByRole("tab", { name: /스튜디오/ });
      expect(studioTab.getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(studioTab);
    });
    expect(input.getAttribute("value")).toBe("레이어");
  });

  it("작품 검색 실패를 현재 검색창에서 같은 검색어로 다시 시도한다", async () => {
    const search = vi.spyOn(searchClient, "fetchSearchResponse")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] });
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "@복구확인" } });
    await waitFor(() => expect(screen.getByRole("alert")).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "다시 검색" }));
    await waitFor(() => {
      expect(search).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).toBeNull();
    });
    expect(input.getAttribute("value")).toBe("@복구확인");
    expect(search.mock.calls[0]?.[0]).toBe(search.mock.calls[1]?.[0]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("좁은 범위의 빈 결과에서 검색어를 유지하고 전체 범위로 넓힌다", async () => {
    vi.spyOn(searchClient, "fetchSearchResponse")
      .mockResolvedValue({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] });
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: ">없는명령어xyz" } });
    const widen = await screen.findByRole("button", { name: "전체 범위에서 찾기" });
    fireEvent.click(widen);
    expect(input.getAttribute("value")).toBe("없는명령어xyz");
    expect(screen.getByRole("tab", { name: "전체" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(input);
  });

  it("작품 검색 API 실패 시 빈 결과로 숨기지 않고 오류 알림을 표시한다", async () => {
    vi.spyOn(searchClient, "fetchSearchResponse").mockRejectedValue(new Error("network down"));
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: "@네트워크오류테스트" } });
      fireEvent.change(input, { target: { value: "@네트워크오류테스트" } });
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("작품 검색 서버에 잠시 연결하지 못했어요.");
    }, { timeout: 2000 });
  });
});

describe("CommandPaletteHost", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    useUi.setState({ commandPaletteOpen: false });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Cmd+K 단축키 입력 시 팔레트 열림 상태가 토글된다", () => {
    render(<CommandPaletteHost />);

    expect(useUi.getState().commandPaletteOpen).toBe(false);

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(true);

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(false);
  });

  it("Cmd+Shift+K / Ctrl+Shift+K 입력은 소재 검색 팔레트에 양보하고 전역 팔레트를 열지 않는다", () => {
    render(<CommandPaletteHost />);

    fireEvent.keyDown(window, { key: "k", metaKey: true, shiftKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(false);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true, shiftKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(false);
  });

  it("F1 단축키 입력 시 전역 커맨드 팔레트가 토글된다", () => {
    window.history.replaceState({}, "", "/");
    render(<CommandPaletteHost />);

    expect(useUi.getState().commandPaletteOpen).toBe(false);
    fireEvent.keyDown(window, { key: "F1" });
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    fireEvent.keyDown(window, { key: "F1" });
    expect(useUi.getState().commandPaletteOpen).toBe(false);
  });

  it("브라우저 뒤로가기(popstate) 발생 시 열린 팔레트를 닫는다", () => {
    render(<CommandPaletteHost />);

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(true);

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(useUi.getState().commandPaletteOpen).toBe(false);
  });

  it("입력창 밖에서 '/' 키 입력 시 팔레트가 열린다", () => {
    render(<CommandPaletteHost />);

    expect(useUi.getState().commandPaletteOpen).toBe(false);

    fireEvent.keyDown(document.body, { key: "/" });
    expect(useUi.getState().commandPaletteOpen).toBe(true);
  });

  it("input 요소 안에서 '/' 키 입력 시에는 팔레트가 열리지 않는다", () => {
    render(
      <div>
        <CommandPaletteHost />
        <input data-testid="test-input" />
      </div>
    );

    const input = screen.getByTestId("test-input");
    fireEvent.keyDown(input, { key: "/" });

    expect(useUi.getState().commandPaletteOpen).toBe(false);
  });

  it("검색어 입력 후 Escape로 닫고 검색을 연 버튼에 초점을 복원한다", async () => {
    render(<>
      <button type="button" onClick={() => useUi.getState().openCommandPalette()}>도구 검색</button>
      <CommandPaletteHost />
    </>);
    const trigger = screen.getByRole("button", { name: "도구 검색" });
    trigger.focus();
    fireEvent.click(trigger);
    const input = await screen.findByRole("combobox");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "브러시" } });

    fireEvent.keyDown(input, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useUi.getState().commandPaletteOpen).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("범위 탭과 닫기 버튼에서도 종료 후 매번 사용한 검색 버튼으로 돌아간다", async () => {
    render(<>
      <button type="button" onClick={() => useUi.getState().openCommandPalette()}>헤더 검색</button>
      <button type="button" onClick={() => useUi.getState().openCommandPalette()}>홈 검색</button>
      <CommandPaletteHost />
    </>);
    const headerTrigger = screen.getByRole("button", { name: "헤더 검색" });
    headerTrigger.focus();
    fireEvent.click(headerTrigger);
    await screen.findByRole("combobox");
    const tab = screen.getByRole("tab", { name: "전체" });
    tab.focus();
    fireEvent.keyDown(tab, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(headerTrigger));

    const homeTrigger = screen.getByRole("button", { name: "홈 검색" });
    homeTrigger.focus();
    fireEvent.click(homeTrigger);
    await screen.findByRole("combobox");
    fireEvent.click(screen.getByRole("button", { name: /close|닫기/i }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(homeTrigger));
  });

  it("한글 조합 중의 Escape는 검색창을 닫지 않는다", async () => {
    render(<CommandPaletteHost />);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByRole("combobox");

    fireEvent.keyDown(input, { key: "Escape", isComposing: true });

    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab과 Shift+Tab은 검색 모달의 끝과 처음에서만 순환한다", async () => {
    render(<>
      <button type="button">배경 작업</button>
      <CommandPaletteHost />
    </>);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const dialog = await screen.findByRole("dialog");
    const first = screen.getByRole("combobox");
    const buttons = dialog.querySelectorAll<HTMLButtonElement>("button");
    const last = buttons[buttons.length - 1];
    last.focus();
    const forward = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    fireEvent(last, forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    fireEvent(first, backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    first.focus();
    const withinDialog = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    fireEvent(first, withinDialog);
    expect(withinDialog.defaultPrevented).toBe(false);
  });

  it("다음 모달이 열린 뒤 검색이 닫혀도 새 모달의 초점을 가로채지 않는다", async () => {
    function frame(nextOpen = false) {
      return <>
        <button type="button" onClick={() => useUi.getState().openCommandPalette()}>검색 열기</button>
        <CommandPaletteHost />
        <Dialog.Root open={nextOpen}>
          <Dialog.Portal><Dialog.Content aria-describedby={undefined}>
            <Dialog.Title>다음 작업</Dialog.Title>
            <button type="button">다음 작업 실행</button>
          </Dialog.Content></Dialog.Portal>
        </Dialog.Root>
      </>;
    }
    const view = render(frame());
    const trigger = screen.getByRole("button", { name: "검색 열기" });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole("combobox");
    view.rerender(frame(true));
    const nextAction = screen.getByRole("button", { name: "다음 작업 실행" });
    expect(document.activeElement).toBe(nextAction);

    await act(async () => {
      useUi.getState().closeCommandPalette();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(nextAction);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

describe("CommandPalette AI 자연어 의도 라우터", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    mockPush.mockReset();
    useUi.setState({ commandPaletteOpen: false });
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    resetStudioCommandSearchBridgeForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("접두사 범위를 전체로 바꾼 뒤 작품 검색을 재시도해도 AI 우선 실행을 유지한다", async () => {
    const search = vi.spyOn(searchClient, "fetchSearchResponse")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] });
    const query = "가상 스튜디오 팀 회의실 들어가기";
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: `>${query}` } });
    expect(screen.queryByTestId("command-palette-ai-intent-heading")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "전체" }));
    expect(input.getAttribute("value")).toBe(query);
    await screen.findByRole("alert");
    expect(screen.getByTestId("command-palette-ai-intent-virtual-studio-meeting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 검색" }));
    await waitFor(() => {
      expect(search).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).toBeNull();
    });
    expect(screen.getByRole("dialog").querySelector(".command-palette-empty")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/studio/space?zone=stage"));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ["캐릭터와 3D 배경 한 화면에 놓기", "stage-3d-background-character", "/studio/bg3d"],
    ["가상 스튜디오 팀 회의실 들어가기", "virtual-studio-meeting", "/studio/space?zone=stage"],
    ["만화 펜선/수채화 시작", "draw-webtoon-panels", "/studio/canvas"],
    ["크레딧 소모 계산하기", "credit-subscription-forecast", "/studio/ai-lab#ai-credit-playbook"],
  ])("자연어 목표 '%s' 입력 시 AI 빠른 실행이 최우선 매칭되고 Enter로 '%s'(%s)에 진입한다", async (query, expectedNodeId, expectedHref) => {
    const onOpenChange = vi.fn();
    const routedEvents: string[] = [];
    const executedEvents: string[] = [];
    const unsubRouted = studioCommandEventBus.on("intent:routed", (payload) => routedEvents.push(payload.intentId));
    const unsubExecuted = studioCommandEventBus.on("intent:executed", (payload) => executedEvents.push(payload.route));

    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.input(input, { target: { value: query } });
        fireEvent.change(input, { target: { value: query } });
      });

      await waitFor(() => {
        expect(screen.getByTestId("command-palette-ai-intent-heading")).toBeTruthy();
        expect(screen.getByTestId(`command-palette-ai-intent-${expectedNodeId}`)).toBeTruthy();
      });

      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith(expectedHref);
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
      expect(routedEvents).toContain(expectedNodeId);
      expect(executedEvents).toContain(expectedHref);
    } finally {
      unsubRouted();
      unsubExecuted();
    }
  });

  it("빈 검색어 상태의 1클릭 AI 빠른 실행 칩으로 방음 부스에 즉시 입장한다", async () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={onOpenChange} />);

    const chip = screen.getByTestId("command-palette-quick-workflow-soundproof-focus-booth");
    expect(chip.className).toContain("min-h-11");
    await act(async () => {
      fireEvent.click(chip);
    });

    expect(mockPush).toHaveBeenCalledWith("/studio/space?zone=desk");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("열린 스튜디오 작업 화면에서 자연어 의도를 실행하면 경로 이탈 없이 라이브 명령을 직접 트리거한다", async () => {
    const onOpenChange = vi.fn();
    const executedCommands: string[] = [];
    const unsubscribe = subscribeStudioCommandExecutionFromPalette({
      inspect: (req) => ({ status: "executable", label: req.label }),
      execute: (req) => {
        executedCommands.push(req.commandId);
        return true;
      },
    });
    window.history.replaceState({}, "", "/studio/work/demo");

    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      const input = screen.getByRole("combobox");
      await act(async () => {
        fireEvent.input(input, { target: { value: "만화 펜선/수채화 시작" } });
        fireEvent.change(input, { target: { value: "만화 펜선/수채화 시작" } });
      });

      const aiItem = await screen.findByTestId("command-palette-ai-intent-draw-webtoon-panels");
      await act(async () => {
        fireEvent.click(aiItem);
      });

      expect(executedCommands).toContain("tool.pen");
      expect(mockPush).not.toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      unsubscribe();
    }
  });

  it("빈 팔레트의 5단계 공정 원클릭 핸드오프 칩 클릭 시 Command Bus와 라우터가 즉시 연동된다", async () => {
    const onOpenChange = vi.fn();
    const handoffs: string[] = [];
    const unsub = studioCommandEventBus.on("pipeline:handoff-requested", (ev) => {
      handoffs.push(`${ev.handoffId}:${ev.route}`);
    });

    try {
      render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
      expect(screen.getByTestId("command-palette-pipeline-handoffs")).toBeTruthy();

      const preflightChip = screen.getByTestId("command-palette-handoff-open-publish-preflight");
      expect(preflightChip.textContent).toContain("출고 준비 열기");
      expect(preflightChip.className).toContain("min-h-11");

      await act(async () => {
        fireEvent.click(preflightChip);
      });

      expect(handoffs).toEqual(["open-publish-preflight:/studio/publish"]);
      expect(mockPush).toHaveBeenCalledWith("/studio/publish");
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      unsub();
    }
  });

  it.each([
    ["현재 컷을 3D 스테이지로 보내기", "stage-3d-background-character", "/studio/bg3d"],
    ["3D 렌더 결과를 현재 작화 레이어에 얹기", "draw-webtoon-panels", "/studio/canvas"],
    ["식자 공정으로 이동", "comic-panel-layout", "/studio/comic"],
    ["출고 준비 열기", "auto-deadline-preflight", "/studio/publish"],
    ["출고 프리플라이트 열기", "auto-deadline-preflight", "/studio/publish"],
  ])("공정 핸드오프 자연어 '%s' 입력 시 '%s'(%s)로 즉시 연결된다", async (query, expectedNodeId, expectedHref) => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.input(input, { target: { value: query } });
      fireEvent.change(input, { target: { value: query } });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`command-palette-ai-intent-${expectedNodeId}`)).toBeTruthy();
    });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(expectedHref);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });
});

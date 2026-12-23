// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHUNK_RELOAD_FLAG } from "../../shared/lib/chunk-load-recovery";
import { consumeStudioProgrammaticReloadAllowance } from "../../shared/lib/programmatic-reload";
import { useI18n } from "../../shared/lib/i18n";
import { classifyRuntimeError } from "../../platform/browser/runtime-error-classification";

import { ErrorBoundary } from "./error-boundary";
import { RuntimeRecoveryPanel } from "./RuntimeRecoveryPanel";

function FailedChunk(): never {
  throw new TypeError("Failed to fetch dynamically imported module");
}

const reload = vi.fn();
let pathname = "/";

beforeEach(() => {
  sessionStorage.clear();
  reload.mockReset();
  pathname = "/";
  useI18n.setState({ lang: "ko" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // Keep real React/DOM lifecycle behavior while intercepting jsdom's non-configurable navigation.
  const browserWindow = window;
  vi.stubGlobal("window", new Proxy(browserWindow, {
    get(target, key) {
      return key === "location" ? { reload, pathname } : Reflect.get(target, key, target);
    },
  }));
});

afterEach(() => {
  cleanup();
  consumeStudioProgrammaticReloadAllowance();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
});

function renderFailedChunk() {
  return render(<ErrorBoundary><FailedChunk /></ErrorBoundary>);
}

describe("ErrorBoundary chunk recovery with durable reload guards", () => {
  it("홈으로 이동할 수 있는 일반 오류에서만 재시도와 홈 안내를 현재 언어로 표시한다", () => {
    const props = { analysis: classifyRuntimeError(new Error("render")), reloading: false, onRetry: reload, onBrowserHelp: vi.fn() };
    const view = render(<RuntimeRecoveryPanel {...props} studio={false} />);
    expect(screen.getByText("다시 시도하거나 홈으로 이동해 주세요.")).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Try again or go back home.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");

    view.rerender(<RuntimeRecoveryPanel {...props} studio />);
    expect(screen.queryByText("Try again or go back home.")).toBeNull();
    expect(screen.getByRole("link", { name: "My work" }).getAttribute("href")).toBe("/studio");
  });

  it("청크 자동 복구 실패 안내를 언어 전환과 함께 갱신한다", () => {
    const analysis = classifyRuntimeError(new TypeError("Failed to fetch dynamically imported module"));
    render(<RuntimeRecoveryPanel analysis={analysis} reloading={false} studio={false} onRetry={reload} onBrowserHelp={vi.fn()} />);
    expect(screen.getByText("자동으로 복구하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.")).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Automatic recovery failed. Check your network connection and try again.")).toBeTruthy();
    expect(screen.queryByText("Try again or go back home.")).toBeNull();
  });

  it("호환성 복구 안내도 언어 변경을 따라가고 분석기의 한국어 본문을 직접 노출하지 않는다", () => {
    const analysis = classifyRuntimeError(new TypeError("WebGL is not supported in this browser"));
    render(<RuntimeRecoveryPanel analysis={analysis} reloading={false} studio onRetry={reload} onBrowserHelp={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "브라우저 기능을 확인해 주세요" })).toBeTruthy();
    expect(screen.getByText(/브라우저를 업데이트하거나 다른 브라우저에서 열어 주세요/u)).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByRole("heading", { name: "Check your browser support" })).toBeTruthy();
    expect(screen.getByText("This browser cannot use the graphics or web features needed. Update your browser or open this page in another browser.")).toBeTruthy();
    expect(screen.queryByText(analysis.message)).toBeNull();
    expect(screen.getByRole("button", { name: "Browser update guide" })).toBeTruthy();
  });

  it.each([
    "Unable to preload CSS for /assets/StudioDrawingClarityBar.css",
    "Loading CSS chunk command-palette failed.",
  ])("편집 중 스타일 청크 실패는 비상 저장을 끊는 자동 리로드 없이 수동 복구를 제공한다: %s", async (message) => {
    pathname = "/studio/p/project/d/document";
    function FailedStyles(): never {
      throw new Error(message);
    }
    const first = render(<ErrorBoundary><FailedStyles /></ErrorBoundary>);
    expect(await screen.findByRole("heading", { name: "작업 화면을 불러오지 못했어요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "내 작업으로" }).getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("button", { name: "새로고침" })).toBeTruthy();
    expect(screen.getByText(/저장하지 않은 변경 사항/)).toBeTruthy();
    expect(screen.getByText("현재 화면은 자동으로 새로고침하지 않았어요.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(false);
    first.unmount();
    render(<ErrorBoundary><FailedStyles /></ErrorBoundary>);
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
    expect(reload).toHaveBeenCalledOnce();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(true);
  });

  it("preserves recovery controls across repeated mounts when storage is readable but full", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    });

    for (let mount = 0; mount < 3; mount += 1) {
      const view = renderFailedChunk();
      await screen.findByRole("heading", { name: "작업 화면을 불러오지 못했어요" });
      expect(screen.getByRole("alert").textContent).toContain("자동으로 복구하지 못했어요");
      expect(screen.getByRole("button", { name: "새로고침" })).toBeDefined();
      expect(screen.getByRole("link", { name: "홈으로" }).getAttribute("href")).toBe("/");
      expect(screen.queryByRole("status")).toBeNull();
      expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
      expect(reload).not.toHaveBeenCalled();
      expect(consumeStudioProgrammaticReloadAllowance()).toBe(false);
      view.unmount();
    }
  });

  it("still allows the user's explicit reload when guard storage is full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    });
    renderFailedChunk();
    fireEvent.click(screen.getByRole("button", { name: "새로고침" }));

    expect(reload).toHaveBeenCalledOnce();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(true);
    expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
  });

  it("reloads once after recording the guard and shows recovery controls on the next mount", () => {
    const first = renderFailedChunk();
    expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBe("1");
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("새로고침하는 중");
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(true);
    first.unmount();

    renderFailedChunk();
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByRole("button", { name: "새로고침" })).toBeDefined();
    expect(reload).toHaveBeenCalledOnce();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(false);
  });

  it("does not reload if ownership is stored but writing the global guard fails", () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === CHUNK_RELOAD_FLAG) throw new DOMException("Storage is full", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    renderFailedChunk();

    expect(screen.getByRole("alert")).toBeDefined();
    expect(reload).not.toHaveBeenCalled();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(false);
  });

  it("does not auto-reload or consume the reload guard while navigator.onLine is false", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderFailedChunk();

    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByRole("button", { name: "새로고침" })).toBeDefined();
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(false);
  });

  it("provides a Home link and programmatic reload allowance on network errors", () => {
    function NetworkFail(): never {
      throw new TypeError("Failed to fetch");
    }
    render(<ErrorBoundary><NetworkFail /></ErrorBoundary>);

    const homeLink = screen.getByRole("link", { name: "홈으로" });
    expect(homeLink.getAttribute("href")).toBe("/");
    expect(homeLink.className).toContain("min-h-11");

    const retryButton = screen.getByRole("button", { name: "연결 재시도" });
    expect(retryButton.className).toContain("min-h-11");
    fireEvent.click(retryButton);
    expect(reload).toHaveBeenCalledOnce();
    expect(consumeStudioProgrammaticReloadAllowance()).toBe(true);
  });

  it("tucks compatibility details inside a collapsed disclosure and formats missing features in Korean", async () => {
    function CompatFail(): never {
      throw new TypeError("WebGL is not supported in this browser");
    }
    render(<ErrorBoundary><CompatFail /></ErrorBoundary>);

    const summary = await screen.findByText("기술 세부 정보");
    expect(summary.closest("details")?.open).toBe(false);
    expect((await screen.findAllByText(/3D 그래픽 가속\(WebGL\)/u)).length).toBeGreaterThanOrEqual(1);
    // 안내 창이 열려 있는 동안 뒤 화면은 보조 기술에서 숨는다. 창을 닫아야 뒤 단추에 닿는다.
    await screen.findByRole("dialog", { name: "최신 브라우저 업데이트가 필요해요" });
    fireEvent.click(await screen.findByRole("button", { name: "닫기" }));
    const updateButton = await screen.findByRole("button", { name: "브라우저 업데이트 안내 보기" });
    expect(updateButton.className).toContain("min-h-11");
  });

  it("localizes non-studio brand text and exposes 44px /offline-draw/ escape and error summary copy on network/chunk errors", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const analysis = classifyRuntimeError(new TypeError("Failed to fetch"));
    const { container } = render(
      <RuntimeRecoveryPanel analysis={analysis} reloading={false} studio={false} onRetry={reload} onBrowserHelp={vi.fn()} />,
    );

    expect(screen.getByText("툰스튜디오")).toBeTruthy();
    const offlineLink = screen.getByRole("link", { name: "오프라인 그림판 열기" });
    expect(offlineLink.getAttribute("href")).toBe("/offline-draw/");
    expect(offlineLink.className).toContain("min-h-11");

    const copyButton = screen.getByRole("button", { name: "오류 요약 복사" });
    expect(copyButton.className).toContain("min-h-11");
    await act(async () => {
      fireEvent.click(copyButton);
    });
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0]?.[0]).toContain("type: network");
    expect(screen.getByRole("button", { name: "오류 요약 복사됨" })).toBeTruthy();

    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("ToonStudio")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open offline sketchpad" }).getAttribute("href")).toBe("/offline-draw/");
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});

describe("ErrorBoundary recovery guidance loading", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("./browser-compat/browser-compat-modal", () => ({
      BrowserCompatModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => isOpen
        ? <button type="button" onClick={onClose}>Close browser guidance</button>
        : null,
    }));
  });

  afterEach(() => {
    vi.doUnmock("./RuntimeRecoveryPanel");
    vi.doUnmock("./browser-compat/browser-compat-modal");
  });

  async function loadBoundary() {
    const pending = Promise.withResolvers<{ RuntimeRecoveryPanel: typeof RuntimeRecoveryPanel }>();
    const loadPanel = vi.fn(() => pending.promise);
    vi.doMock("./RuntimeRecoveryPanel", loadPanel);
    const { ErrorBoundary: Boundary } = await import("./error-boundary");
    const { consumeStudioProgrammaticReloadAllowance: consumeAllowance } = await import("../../shared/lib/programmatic-reload");
    const { useI18n: isolatedI18n } = await import("../../shared/lib/i18n");
    return { Boundary, pending, loadPanel, consumeAllowance, isolatedI18n };
  }

  it("keeps healthy renders eager-free and exposes actions before the full guidance arrives", async () => {
    const { Boundary, pending, loadPanel, consumeAllowance } = await loadBoundary();
    const view = render(<Boundary><p>Healthy screen</p></Boundary>);
    expect(screen.getByText("Healthy screen")).toBeTruthy();
    expect(loadPanel).not.toHaveBeenCalled();
    function NetworkFail(): never { throw new TypeError("Failed to fetch"); }
    view.rerender(<Boundary><NetworkFail /></Boundary>);
    await waitFor(() => expect(loadPanel).toHaveBeenCalledOnce());
    const deferredAlert = screen.getByRole("alert");
    expect(deferredAlert.textContent).toContain("아래 동작은 지금 사용할 수 있어요");
    expect(deferredAlert.className).toContain("[word-break:keep-all]");
    expect(screen.getByRole("link", { name: "홈으로" }).getAttribute("href")).toBe("/");
    const retry = screen.getByRole("button", { name: "연결 재시도" });
    expect(retry.className).toContain("min-h-11");
    expect(retry.className).toContain("min-w-11");
    expect(retry.className).toContain("focus-visible:outline");
    expect(reload).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({ RuntimeRecoveryPanel }); await vi.dynamicImportSettled(); });
    expect(screen.getByRole("heading", { name: "연결을 확인해 주세요" })).toBeTruthy();
    expect(screen.queryByText(/아래 동작은 지금 사용할 수 있어요/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "연결 재시도" }));
    expect(reload).toHaveBeenCalledOnce();
    expect(consumeAllowance()).toBe(true);
  });

  it.each([
    { message: "Failed to fetch", action: "연결 재시도", compatibility: false },
    { message: "WebGL is not supported in this browser", action: "새로고침", compatibility: true },
  ])("preserves studio recovery when guidance itself fails: $message", async ({ message, action, compatibility }) => {
    pathname = "/studio/p/project/d/document";
    const { Boundary, pending, loadPanel, consumeAllowance, isolatedI18n } = await loadBoundary();
    function Fail(): never { throw new TypeError(message); }
    render(<Boundary><Fail /></Boundary>);
    await waitFor(() => expect(loadPanel).toHaveBeenCalledOnce());
    await act(async () => { pending.reject(new TypeError("Recovery chunk unavailable")); await vi.dynamicImportSettled(); });
    expect(screen.getByRole("alert").textContent).toContain("복구 안내를 불러오지 못했어요");
    expect(screen.getByText(/저장하지 않은 변경 사항/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: "내 작업으로" }).getAttribute("href")).toBe("/studio");
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(CHUNK_RELOAD_FLAG)).toBeNull();
    if (compatibility) {
      fireEvent.click(screen.getByRole("button", { name: "Close browser guidance" }));
      fireEvent.click(screen.getByRole("button", { name: "브라우저 업데이트 안내 보기" }));
      expect(screen.getByRole("button", { name: "Close browser guidance" })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect(reload).toHaveBeenCalledOnce();
    expect(consumeAllowance()).toBe(true);
    act(() => isolatedI18n.setState({ lang: "en" }));
    expect(screen.getByText("Recovery guidance could not load. Check your connection and try again.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My work" }).getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("button", { name: compatibility ? "Refresh" : "Retry connection" })).toBeTruthy();
  });

  it.each(["retry", "route"])("ignores guidance that arrives after %s restores healthy content", async (recovery) => {
    const { Boundary, pending, loadPanel, consumeAllowance } = await loadBoundary();
    let failing = true;
    function Screen() {
      if (failing) throw new Error("Render failed");
      return <p>Recovered screen</p>;
    }
    const view = render(<Boundary resetKey="before"><Screen /></Boundary>);
    await waitFor(() => expect(loadPanel).toHaveBeenCalledOnce());
    failing = false;
    if (recovery === "retry") fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    else view.rerender(<Boundary resetKey="after"><Screen /></Boundary>);
    expect(screen.getByText("Recovered screen")).toBeTruthy();
    await act(async () => { pending.resolve({ RuntimeRecoveryPanel }); await vi.dynamicImportSettled(); });
    expect(screen.getByText("Recovered screen")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    expect(consumeAllowance()).toBe(false);
  });
});

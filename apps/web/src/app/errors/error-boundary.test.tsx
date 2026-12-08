// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  ])("편집 중 스타일 청크 실패는 비상 저장을 끊는 자동 리로드 없이 수동 복구를 제공한다: %s", (message) => {
    pathname = "/studio/p/project/d/document";
    function FailedStyles(): never {
      throw new Error(message);
    }
    const first = render(<ErrorBoundary><FailedStyles /></ErrorBoundary>);
    expect(screen.getByRole("heading", { name: "작업 화면을 불러오지 못했어요" })).toBeTruthy();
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

  it("preserves recovery controls across repeated mounts when storage is readable but full", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    });

    for (let mount = 0; mount < 3; mount += 1) {
      const view = renderFailedChunk();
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
    const updateButton = screen.getByRole("button", { name: "브라우저 업데이트 안내 보기" });
    expect(updateButton.className).toContain("min-h-11");
  });
});

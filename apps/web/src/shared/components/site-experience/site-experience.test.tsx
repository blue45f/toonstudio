// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";

import { SiteExperienceFrame } from "./SiteExperienceFrame";
import { SiteNextSteps } from "./SiteNextSteps";
import { SiteConnectionNotice } from "./SiteConnectionNotice";
import { setPwaOfflinePulseActive } from "@/shared/pwa/pwa-offline-pulse-state";
import { EXPERIENCE_MODE_KEY } from "./site-experience-model";
import { PublicSiteAppearanceToggle } from "../public-site-appearance-toggle";
import { RouteScrollRestoration } from "@/app/RouteScrollRestoration";
import { useTheme } from "@/shared/lib/theme";

vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }) }));
vi.mock("@/domains/creator/project/workspace-route", () => ({
  isStudioRoutePathname: (path: string) => path === "/studio" || path.startsWith("/studio/"),
  shouldPreserveStudioRouteLifecycle: () => true,
}));

const originalTheme = useTheme.getState().resolvedTheme;
beforeEach(() => {
  useTheme.setState({ resolvedTheme: "dark" });
  localStorage.clear();
  if (!HTMLElement.prototype.scrollTo) Object.defineProperty(HTMLElement.prototype, "scrollTo", { value: () => undefined, configurable: true, writable: true });
  vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useTheme.setState({ resolvedTheme: originalTheme }); });

function frame(path = "/calendar") {
  return render(<MemoryRouter initialEntries={[path]}><SiteExperienceFrame enabled>
    <PublicSiteAppearanceToggle locale="ko" /><SiteNextSteps /><SiteConnectionNotice />
  </SiteExperienceFrame></MemoryRouter>);
}

describe("non-studio experience controls", () => {
  it("starts calm by default without mounting hidden 0x0 ambient scene nodes, and mounts decorative artwork outside the a11y tree in vivid mode", async () => {
    const result = frame();
    expect(result.container.querySelector('[data-site-experience="calm"]')).not.toBeNull();
    expect(result.container.querySelector(".site-experience-ambient")).toBeNull();
    expect(result.container.querySelector(".site-theme-scene")).toBeNull();
    expect(screen.getAllByRole("button", { name: "차분한 화면" }).every((button) => button.getAttribute("aria-pressed") === "true")).toBe(true);

    fireEvent.click(screen.getAllByRole("button", { name: "차분한 화면" })[0]);
    await waitFor(() => expect(result.container.querySelector(".site-experience-ambient")).not.toBeNull());
    const ambient = result.container.querySelector(".site-experience-ambient");
    expect(ambient?.getAttribute("aria-hidden")).toBe("true");
    expect(ambient?.querySelectorAll(".site-theme-art")).toHaveLength(6);
    expect(ambient?.querySelector(".site-theme-art--constellation")).not.toBeNull();
    const scene = ambient?.querySelector<HTMLImageElement>(".site-theme-scene");
    expect(scene?.getAttribute("src")).toMatch(/^\/brand\/theme-scenes\/.+\.svg$/u);
    expect(scene?.getAttribute("alt")).toBe("");
    expect(scene?.getAttribute("data-theme-scene")).toBeTruthy();
  });
  it("데이터 절약과 고대비에서 배경을 내리고 저장한 화면 모드는 유지한다", async () => {
    const connection = Object.assign(new EventTarget(), { saveData: true });
    const removed = vi.spyOn(connection, "removeEventListener");
    vi.stubGlobal("navigator", { ...navigator, connection });
    localStorage.setItem(EXPERIENCE_MODE_KEY, "vivid");
    const result = frame("/community");
    const backdrop = () => result.container.querySelector(".site-experience-ambient");
    const save = (enabled: boolean) => {
      act(() => {
        connection.saveData = enabled;
        connection.dispatchEvent(new Event("change"));
      });
    };

    expect(backdrop()).toBeNull();
    expect(screen.getByRole("navigation", { name: "다음 작업" })).toBeTruthy();
    save(false);
    await waitFor(() => expect(backdrop()).not.toBeNull());
    save(true);
    expect(backdrop()).toBeNull();
    act(() => useTheme.setState({ resolvedTheme: "contrast" }));
    save(false);
    expect(backdrop()).toBeNull();
    act(() => useTheme.setState({ resolvedTheme: "light" }));
    await waitFor(() => expect(backdrop()).not.toBeNull());
    expect(localStorage.getItem(EXPERIENCE_MODE_KEY)).toBe("vivid");
    result.unmount();
    expect(removed).toHaveBeenCalledWith("change", expect.any(Function));
  });
  it("toggles the actual context, persists it, and restores it on remount", () => {
    const first = frame();
    const buttons = screen.getAllByRole("button", { name: "차분한 화면" });
    fireEvent.click(buttons[0]);
    expect(first.container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
    expect(localStorage.getItem(EXPERIENCE_MODE_KEY)).toBe("vivid");
    expect(buttons.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true);
    first.unmount();
    expect(frame().container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
  });
  it("keeps the current session usable when writes throw", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    const result = frame();
    fireEvent.click(screen.getAllByRole("button", { name: "차분한 화면" })[0]);
    expect(result.container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
  });
  it("mounts no wrapper or storage effects on disabled editor surfaces", () => {
    const access = vi.spyOn(Storage.prototype, "getItem");
    const result = render(<SiteExperienceFrame enabled={false}><p>editor child</p></SiteExperienceFrame>);
    expect(result.container.querySelector("[data-site-experience]")).toBeNull();
    expect(screen.getByText("editor child")).not.toBeNull();
    expect(access).not.toHaveBeenCalled();
  });
  it("limits next actions to known public destinations without a second step rail", () => {
    frame("/community");
    // 현재 위치는 헤더 주 메뉴 한 곳에서만 표시한다(단계 표시 줄 제거).
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
    const next = screen.getByRole("navigation", { name: "다음 작업" });
    expect(Array.from(next.querySelectorAll("a")).map((link) => link.getAttribute("href"))).toEqual(["/discover", "/learn", "/market"]);
    // 글자 링크만: 그림·번호 머리표·체험 데모·화면 효과 단추를 다시 쌓지 않는다.
    expect(next.querySelector("img")).toBeNull();
    expect(next.textContent).not.toMatch(/0[1-9] ·|FROM INSPIRATION/u);
    expect(document.querySelector('[data-testid="atelier-workbench"]')).toBeNull();
    expect(Array.from(next.querySelectorAll("a")).map((link) => link.textContent)).toEqual(["작품 찾기", "배우기", "소재 고르기"]);
  });
  it("does not render next-activity promotions in a purchase or publication flow", () => {
    frame("/market/publish");
    expect(screen.queryByRole("navigation", { name: "다음 작업" })).toBeNull();
  });
  it("announces offline and online changes without reloading the document", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    frame();
    online.mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByRole("status").textContent).toMatch(/연결/);
    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    expect(screen.getByRole("status").textContent).toBe("");
  });
  it("오프라인에서 PwaConnectionPulse가 활성화돼 있으면 중복 연결 배너를 숨긴다", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const pulse = document.createElement("div");
    pulse.className = "pwa-pulse";
    pulse.dataset.state = "offline";
    document.body.appendChild(pulse);
    try {
      const { container } = frame();
      expect(container.querySelector(".site-connection-status")?.textContent).toBe("");
    } finally {
      pulse.remove();
      online.mockRestore();
    }
  });
  it("MutationObserver 없이 PwaConnectionPulse 상태 구독만으로 중복 배너를 숨기고 되살린다", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const observeSpy = vi.spyOn(MutationObserver.prototype, "observe");
    try {
      const { container } = frame();
      expect(observeSpy).not.toHaveBeenCalledWith(
        document.body,
        expect.objectContaining({ subtree: true }),
      );
      expect(container.querySelector(".site-connection-status")?.textContent).toMatch(/연결/);

      act(() => setPwaOfflinePulseActive(true));
      expect(container.querySelector(".site-connection-status")?.textContent).toBe("");

      act(() => setPwaOfflinePulseActive(false));
      expect(container.querySelector(".site-connection-status")?.textContent).toMatch(/연결/);
    } finally {
      setPwaOfflinePulseActive(false);
      online.mockRestore();
    }
  });
});

function NavigationHarness() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><RouteScrollRestoration /><main id="main-content" tabIndex={-1}>
    <p>{location.pathname}</p>
    <button type="button" onClick={() => navigate("/research")}>forward</button>
    <button type="button" onClick={() => navigate(-1)}>back</button>
    <button type="button" onClick={() => navigate("?q=한글")}>filter</button>
  </main></>;
}

describe("history restoration", () => {
  it("restores POP position but does not reset same-page filters", () => {
    let y = 0;
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
    vi.spyOn(window, "scrollX", "get").mockReturnValue(0);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(5000);
    vi.spyOn(window, "scrollTo").mockImplementation((options?: ScrollToOptions | number) => { if (options && typeof options === "object") y = options.top ?? 0; });
    render(<MemoryRouter initialEntries={["/calendar"]}><NavigationHarness /></MemoryRouter>);
    y = 640; fireEvent.scroll(window);
    fireEvent.click(screen.getByRole("button", { name: "forward" }));
    expect(y).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(y).toBe(640);
    fireEvent.click(screen.getByRole("button", { name: "filter" }));
    expect(y).toBe(640);
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppearanceDialogHost } from "./AppearanceDialogHost";
import { AppearanceSettings } from "./AppearanceSettings";
import { AppearanceTrigger } from "./AppearanceTrigger";

import { useAppearanceDialog } from "@/shared/lib/appearance-dialog-store";
import { setAppearanceScope, useTheme } from "@/shared/lib/theme";

vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }) }));
beforeEach(() => {
  useAppearanceDialog.getState().close();
  localStorage.clear();
  useTheme.setState({ preference: "dark", studioPreference: "inherit", systemDark: true, systemContrast: false, storageAvailable: true });
  setAppearanceScope("site");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("appearance controls", () => {
  it("exposes grouped signature, classic and accessibility presets with independent Studio preferences", () => {
    const result = render(<AppearanceSettings />);
    expect(screen.getAllByRole("radio")).toHaveLength(10);
    expect(screen.getAllByRole("heading", { name: "홈 경험" })).toHaveLength(1);
    const ids = Array.from(result.container.querySelectorAll<HTMLElement>("[id]"), (element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(screen.getByText("현재 적용")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "시그니처 테마" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "클래식 작업실" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "접근성" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "오로라" })).toBeTruthy();
    const scenes = Array.from(result.container.querySelectorAll<HTMLImageElement>(".appearance-preview-scene"));
    expect(scenes).toHaveLength(9);
    expect(new Set(scenes.map((scene) => scene.getAttribute("src"))).size).toBe(9);
    expect(scenes.every((scene) => /^\/brand\/theme-scenes\/.+\.svg$/u.test(scene.getAttribute("src") ?? ""))).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "미드나이트" }));
    expect(useTheme.getState().preference).toBe("midnight");
    fireEvent.click(screen.getByRole("button", { name: "스튜디오" }));
    expect(screen.getAllByRole("radio")).toHaveLength(11);
    fireEvent.click(screen.getByRole("radio", { name: "페이퍼" }));
    expect(useTheme.getState().studioPreference).toBe("light");
    expect(useTheme.getState().preference).toBe("midnight");
    fireEvent.click(screen.getByRole("button", { name: "기본값 복원" }));
    expect(useTheme.getState().studioPreference).toBe("inherit");
    expect(useTheme.getState().preference).toBe("midnight");
  });
  it("survives a parent menu unmount and restores its launcher", async () => {
    function Fixture({ menu }: { menu: boolean }) {
      return <><button type="button" aria-controls="project-menu">프로젝트 센터</button>
        {menu && <div role="dialog" aria-label="프로젝트" id="project-menu"><AppearanceTrigger scope="studio" /></div>}
        <AppearanceDialogHost /></>;
    }
    const view = render(<Fixture menu />);
    const launcher = screen.getByRole("button", { name: "프로젝트 센터" });
    fireEvent.click(screen.getByRole("button", { name: "디자인 테마" }));
    view.rerender(<Fixture menu={false} />);
    expect(await screen.findByRole("dialog", { name: "디자인 테마" }, { timeout: 3_000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "세피아" }));
    expect(useTheme.getState().studioPreference).toBe("sepia");
    fireEvent.click(screen.getByRole("button", { name: "테마 설정 닫기" }));
    await waitFor(() => expect(document.activeElement).toBe(launcher));
  });

  it("warns when preferences cannot be stored", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    render(<AppearanceSettings />);
    fireEvent.click(screen.getByRole("radio", { name: "세피아" }));
    expect(screen.getByRole("status").textContent).toContain("이번 세션");
  });
  it("opens a labeled dialog, applies a preset and returns keyboard focus", async () => {
    render(<><AppearanceTrigger scope="studio" /><AppearanceDialogHost /></>);
    const trigger = screen.getByRole("button", { name: "디자인 테마" });
    trigger.focus(); fireEvent.click(trigger);
    expect(await screen.findByRole("dialog", { name: "디자인 테마" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "그래파이트" }));
    expect(useTheme.getState().studioPreference).toBe("graphite");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "테마 설정 닫기" })); });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("links aria-controls to appearance-settings-dialog and marks only the clicked trigger as aria-expanded=true", async () => {
    render(
      <>
        <AppearanceTrigger scope="site" className="header-trigger" />
        <AppearanceTrigger scope="site" className="floating-trigger" />
        <AppearanceDialogHost />
      </>,
    );
    const triggers = screen.getAllByRole("button", { name: "디자인 테마" });
    expect(triggers).toHaveLength(2);
    const [headerTrigger, floatingTrigger] = triggers;

    expect(headerTrigger?.getAttribute("aria-controls")).toBe("appearance-settings-dialog");
    expect(floatingTrigger?.getAttribute("aria-controls")).toBe("appearance-settings-dialog");
    expect(headerTrigger?.getAttribute("aria-expanded")).toBe("false");
    expect(floatingTrigger?.getAttribute("aria-expanded")).toBe("false");

    floatingTrigger?.focus();
    fireEvent.click(floatingTrigger!);

    const dialog = await screen.findByRole("dialog", { name: "디자인 테마" });
    expect(dialog.id).toBe("appearance-settings-dialog");
    expect(floatingTrigger?.getAttribute("aria-expanded")).toBe("true");
    expect(headerTrigger?.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a one-click sync control when Studio diverges from the site theme and hides broken preview art safely", () => {
    const result = render(<AppearanceSettings />);
    expect(screen.queryByTestId("appearance-scope-sync-notice")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "스튜디오" }));
    fireEvent.click(screen.getByRole("radio", { name: "페이퍼" }));
    expect(screen.getByTestId("appearance-scope-sync-notice")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 테마 하나로 맞추기" }));
    expect(useTheme.getState().studioPreference).toBe("inherit");
    expect(screen.queryByTestId("appearance-scope-sync-notice")).toBeNull();

    const firstPreview = result.container.querySelector<HTMLImageElement>(".appearance-preview-scene");
    expect(firstPreview).toBeTruthy();
    if (firstPreview) fireEvent.error(firstPreview);
    expect(result.container.querySelectorAll(".appearance-preview-scene")).toHaveLength(8);
  });

  it("changes only the selected Studio scope from Site settings", () => {
    useTheme.getState().setPreference("light");
    useTheme.getState().setStudioPreference("dark");
    render(<AppearanceSettings />);
    fireEvent.click(screen.getByRole("button", { name: "스튜디오" }));
    fireEvent.click(screen.getByRole("button", { name: "밝은 화면으로 전환" }));
    expect(useTheme.getState().studioPreference).toBe("light");
    expect(useTheme.getState().preference).toBe("light");
    expect(screen.getByRole("button", { name: "어두운 화면으로 전환" })).toBeTruthy();
  });

  it("preserves an explicit Studio theme when changing Site brightness from Studio", () => {
    useTheme.getState().setPreference("light");
    useTheme.getState().setStudioPreference("graphite");
    setAppearanceScope("studio");
    render(<AppearanceSettings initialScope="studio" />);
    fireEvent.click(screen.getByRole("button", { name: "사이트" }));
    fireEvent.click(screen.getByRole("button", { name: "어두운 화면으로 전환" }));
    expect(useTheme.getState().preference).toBe("dark");
    expect(useTheme.getState().studioPreference).toBe("graphite");
    expect(useTheme.getState().resolvedTheme).toBe("graphite");
  });

  it("exposes the active theme in AppearanceTrigger tooltip and toggles brightness in one click", () => {
    render(<><AppearanceTrigger scope="site" /><AppearanceSettings /></>);
    const trigger = screen.getByRole("button", { name: "디자인 테마" });
    expect(trigger.getAttribute("title")).toContain("잉크");
    expect(trigger.getAttribute("data-active-theme")).toBe("dark");

    fireEvent.click(screen.getByTestId("appearance-quick-brightness-toggle"));
    expect(useTheme.getState().resolvedTheme).toBe("light");
    expect(useTheme.getState().studioPreference).toBe("inherit");
    expect(trigger.getAttribute("title")).toContain("페이퍼");
    expect(trigger.getAttribute("data-active-theme")).toBe("light");
  });
});

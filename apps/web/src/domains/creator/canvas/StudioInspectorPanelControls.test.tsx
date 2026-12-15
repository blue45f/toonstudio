// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createStudioInspectorTabA11y } from "../inspector/inspector-tab-a11y";
import { resetStudioInspectorPanelStoreForTests } from "../inspector/inspector-panel-preferences";
import { StudioInspectorNavigator } from "../inspector/StudioInspectorNavigator";

import type { StudioInspectorLayout } from "../studio-inspector-layout";

const TAB_A11Y = createStudioInspectorTabA11y("panel-controls");

beforeEach(() => {
  resetStudioInspectorPanelStoreForTests();
});

afterEach(() => {
  cleanup();
  resetStudioInspectorPanelStoreForTests();
});

function NavigatorHarness() {
  const [layout, setLayout] = useState<StudioInspectorLayout>({
    primary: "properties",
    image: "retouch",
    document: "canvas",
  });
  return (
    <StudioInspectorNavigator
      layout={layout}
      tabA11y={TAB_A11Y}
      selectedType="image"
      selectionLabel="이미지"
      selectionCount={1}
      drawing={false}
      layerCount={12}
      onChange={setLayout}
    />
  );
}

describe("Studio Inspector panel controls", () => {
  it("pins only the specialist route and exposes a clear live status", () => {
    render(<NavigatorHarness />);

    const pin = screen.getByRole("button", { name: "현재 전문 탭 고정" });
    expect(pin.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(pin);

    expect(
      screen.getByRole("button", { name: "선택에 따라 전문 탭 다시 전환" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("전문 탭 고정");
    expect(status.textContent).toContain(
      "선택이 바뀌어도 이미지 전문 탭을 그대로 둬요",
    );
  });

  it("lets artists hide inactive primary tabs while protecting the active tab", () => {
    render(<NavigatorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "작업 패널 구성" }));

    const options = screen.getByRole("dialog", { name: "작업 패널 구성" });
    const activeToggle = within(options).getByRole("button", {
      name: "선택 항목 탭 숨기기",
    });
    expect((activeToggle as HTMLButtonElement).disabled).toBe(true);
    expect(activeToggle.getAttribute("title")).toBe(
      "지금 열려 있는 탭은 다른 탭으로 옮긴 뒤 숨길 수 있어요.",
    );

    fireEvent.click(within(options).getByRole("button", { name: "페이지 탭 숨기기" }));
    expect(screen.queryByRole("tab", { name: "페이지" })).toBeNull();
    expect(
      within(options).getByRole("button", { name: "페이지 탭 표시하기" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("switches to an icon-only primary rail without changing accessible tab names", () => {
    render(<NavigatorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "작업 패널 구성" }));

    const compact = screen.getByRole("button", { name: /탭 이름을 아이콘으로 접기/u });
    fireEvent.click(compact);

    expect(compact.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("tab", { name: "선택 항목" })).toBeTruthy();
    expect(
      screen.getByRole("tablist", { name: "스튜디오 설정" })
        .getAttribute("data-studio-inspector-primary-tabs-compact"),
    ).toBe("true");
  });

  it("restores all panel chrome preferences with one reset action", () => {
    render(<NavigatorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "현재 전문 탭 고정" }));
    fireEvent.click(screen.getByRole("button", { name: "작업 패널 구성" }));
    const options = screen.getByRole("dialog", { name: "작업 패널 구성" });
    fireEvent.click(within(options).getByRole("button", { name: "레이어 탭 숨기기" }));
    fireEvent.click(within(options).getByRole("button", { name: /탭 이름을 아이콘으로 접기/u }));

    fireEvent.click(within(options).getByRole("button", { name: "패널 기본값 복원" }));

    expect(
      screen.getByRole("button", { name: "현재 전문 탭 고정" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(screen.getByRole("tab", { name: "레이어" })).toBeTruthy();
    expect(
      screen.getByRole("tablist", { name: "스튜디오 설정" })
        .getAttribute("data-studio-inspector-primary-tabs-compact"),
    ).toBeNull();
  });

  it("opens configuration as a bounded non-modal popover and dismisses it outside", () => {
    render(<NavigatorHarness />);
    const trigger = screen.getByRole("button", { name: "작업 패널 구성" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");

    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "작업 패널 구성" });
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    expect(
      dialog.getAttribute("data-studio-inspector-panel-options-surface"),
    ).toBe("popover");
    expect(
      within(dialog).getByRole("button", { name: "작업 패널 구성 닫기" }),
    ).toBeTruthy();

    fireEvent.pointerDown(document.body);
    expect(
      screen.queryByRole("dialog", { name: "작업 패널 구성" }),
    ).toBeNull();
  });
});

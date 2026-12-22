// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";
import { resetStudioInspectorPanelState } from "./inspector-panel-preferences";
import { StudioInspectorNavigator } from "./StudioInspectorNavigator";
import { subscribeStudioCommandSearchRequests } from "../studio-help-center-channel";

afterEach(() => { cleanup(); resetStudioInspectorPanelState(); });

function renderSheet() {
  const onChange = vi.fn();
  render(
    <StudioInspectorNavigator
      layout={{ primary: "layers", image: "quick", document: "canvas" }} tabA11y={createStudioInspectorTabA11y("sheet")}
      selectedType={null} selectionLabel={null} drawing layerCount={0} onChange={onChange} onRequestClose={vi.fn()}
      mobileSheetHandle={<span>손잡이</span>}
    />,
  );
  return onChange;
}

describe("폰 작업 패널 시트의 머리", () => {
  it("머리에는 `…`와 닫기만 두고, 옮긴 기능은 이름이 보이는 줄로 그대로 쓴다", () => {
    const seen: unknown[] = [];
    const stop = subscribeStudioCommandSearchRequests((request) => seen.push(request));
    const onChange = renderSheet();
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["작업 패널 구성", "설정 닫기"]);

    const open = () => { fireEvent.click(screen.getByRole("button", { name: "작업 패널 구성" })); return screen.getByRole("dialog", { name: "작업 패널 구성" }); };
    let menu = open();
    const pin = within(menu).getByRole("button", { name: "현재 전문 탭 고정" });
    expect(pin.textContent).toContain("현재 전문 탭 고정");
    fireEvent.click(pin);
    expect(within(menu).getByRole("button", { name: "선택에 따라 전문 탭 다시 전환" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(menu).getByRole("button", { name: "기능·설정 찾기" }));
    expect(seen).toEqual([{ scope: "inspector" }]);
    expect(screen.queryByRole("dialog")).toBeNull();

    menu = open();
    expect(menu.querySelector("details")?.open).toBe(false);
    expect(within(menu).getByRole("button", { name: /탭 이름을 아이콘으로 접기/u })).toBeTruthy();
    fireEvent.click(within(menu).getByRole("button", { name: "현재 도구 설정 · 설정 열기" }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ primary: "properties" });
    stop();
  });
});

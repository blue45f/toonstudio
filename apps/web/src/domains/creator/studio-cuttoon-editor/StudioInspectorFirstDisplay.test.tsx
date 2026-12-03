// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lazy, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioInspectorFirstDisplay } from "./StudioInspectorFirstDisplay";

vi.mock("./StudioCommandSearchStandby", () => ({
  StudioCommandSearchStandby: () => <span data-testid="search-standby" />,
}));

afterEach(cleanup);

function Selection() {
  const [value, setValue] = useState("");
  return <input aria-label="레이어 검색" value={value} onChange={(event) => setValue(event.currentTarget.value)} />;
}

describe("StudioInspectorFirstDisplay", () => {
  it("간편 화면에서는 레이어가 열릴 때 처음 로드하고 재개방 때 선택을 유지한다", async () => {
    const load = vi.fn(async () => ({ default: Selection }));
    const Inspector = lazy(load);
    const pane = (open: boolean) => <div hidden={!open}>
      <StudioInspectorFirstDisplay compact layersOpen={open}><Inspector /></StudioInspectorFirstDisplay>
    </div>;
    const view = render(pane(false));
    expect(load).not.toHaveBeenCalled();
    view.rerender(pane(true));
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "선화" } });
    view.rerender(pane(false));
    expect(screen.queryByRole("textbox")).toBeNull();
    view.rerender(pane(true));
    expect(screen.getByDisplayValue("선화")).toBe(input);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("모바일·통합 편집 화면은 레이어 탭을 열지 않아도 도크와 명령을 마운트한다", () => {
    render(<StudioInspectorFirstDisplay compact={false} layersOpen={false}><Selection /></StudioInspectorFirstDisplay>);
    expect(screen.getByRole("textbox")).toBeTruthy();
    // 인스펙터 안의 검색 호스트가 바로 있으니 대기 호스트는 두지 않는다.
    expect(screen.queryByTestId("search-standby")).toBeNull();
  });

  it("간편 화면은 인스펙터를 열기 전에도 F1·⌘K를 받을 대기 검색 호스트를 둔다", async () => {
    const load = vi.fn(async () => ({ default: Selection }));
    const Inspector = lazy(load);
    const view = render(<StudioInspectorFirstDisplay compact layersOpen={false}><Inspector /></StudioInspectorFirstDisplay>);
    expect(await screen.findByTestId("search-standby")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
    // 레이어를 열어 인스펙터가 붙어도 대기 호스트는 그대로 둔다(인스펙터 호스트에 스스로 양보).
    view.rerender(<StudioInspectorFirstDisplay compact layersOpen><Inspector /></StudioInspectorFirstDisplay>);
    await screen.findByRole("textbox");
    expect(screen.getByTestId("search-standby")).toBeTruthy();
  });
});

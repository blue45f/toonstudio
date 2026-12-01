// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lazy, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioInspectorFirstDisplay } from "./StudioInspectorFirstDisplay";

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
  });
});

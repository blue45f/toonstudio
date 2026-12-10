// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioCanvasOnlyKey } from "./use-studio-canvas-only-key";

function Harness({ enter }: { readonly enter: () => void }) {
  useStudioCanvasOnlyKey("`", enter);
  return (
    <div>
      <button type="button" data-testid="plain">도구</button>
      <div role="menubar" aria-label="메뉴">
        <button type="button" role="menuitem" data-testid="menubar-item">파일</button>
      </div>
      <div role="menu">
        <button type="button" role="menuitem" data-testid="menu-item">열기</button>
      </div>
      <input data-testid="field" />
    </div>
  );
}

function pressBacktick(target: Element) {
  const event = new KeyboardEvent("keydown", { key: "`", code: "Backquote", bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

afterEach(cleanup);

describe("캔버스만 보기 키(`)", () => {
  it("크롬의 일반 단추에 초점이 있으면 켠다", () => {
    const enter = vi.fn();
    const { getByTestId } = render(<Harness enter={enter} />);
    const event = pressBacktick(getByTestId("plain"));
    expect(enter).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it("메뉴 막대(role=menubar) 안에 초점이 있으면 켜지 않는다", () => {
    const enter = vi.fn();
    const { getByTestId } = render(<Harness enter={enter} />);
    const event = pressBacktick(getByTestId("menubar-item"));
    expect(enter).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("메뉴·입력 칸에서도 켜지 않는다", () => {
    const enter = vi.fn();
    const { getByTestId } = render(<Harness enter={enter} />);
    pressBacktick(getByTestId("menu-item"));
    pressBacktick(getByTestId("field"));
    expect(enter).not.toHaveBeenCalled();
  });
});

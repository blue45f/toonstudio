// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioProductionBiblePanel } from "./StudioProductionBiblePanel";
import {
  addStudioProductionBibleEntry,
  createEmptyStudioProductionBible,
} from "./workspace/production-bible";

afterEach(cleanup);

/** 다시 그린 뒤 예약됐을 수 있는 초점 이동까지 흘려보낸다. */
async function flushAnimationFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("작품 설정집의 초점", () => {
  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();
    const shared = {
      open: true,
      bible: addStudioProductionBibleEntry(createEmptyStudioProductionBible(), {
        id: "location-rooftop",
        kind: "location",
        name: "학교 옥상",
      }),
      onChange: vi.fn(),
    };
    const view = render(<StudioProductionBiblePanel {...shared} onClose={() => firstClose()} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
    const name = screen.getByRole("textbox", { name: "이름" });
    name.focus();

    view.rerender(<StudioProductionBiblePanel {...shared} onClose={() => secondClose()} />);
    await flushAnimationFrame();
    expect(document.activeElement).toBe(name);

    fireEvent.keyDown(name, { key: "Escape" });
    expect(secondClose).toHaveBeenCalledOnce();
    expect(firstClose).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioPublicationOperationsPanel } from "./StudioPublicationOperationsPanel";
import { createEmptyStudioPublicationAnalyticsDocument } from "./workspace/publication-analytics";
import { createEmptyStudioReleaseSchedule } from "./workspace/release-schedule";

afterEach(cleanup);

/** 다시 그린 뒤 예약됐을 수 있는 초점 이동까지 흘려보낸다. */
async function flushAnimationFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("게시 운영 대장의 초점", () => {
  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();
    const shared = {
      open: true,
      schedule: createEmptyStudioReleaseSchedule(),
      onScheduleChange: vi.fn(),
      analyticsDocument: createEmptyStudioPublicationAnalyticsDocument(),
      onAnalyticsDocumentChange: vi.fn(),
    };
    const view = render(<StudioPublicationOperationsPanel {...shared} onClose={() => firstClose()} />);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "게시 운영 대장 닫기" }))
    );
    // 글을 적는 칸은 두 번째 탭(성과 분석)에 있다.
    fireEvent.click(screen.getAllByRole("tab")[1]);
    const csv = screen.getByRole("textbox", { name: "분석 CSV 텍스트" });
    csv.focus();

    view.rerender(<StudioPublicationOperationsPanel {...shared} onClose={() => secondClose()} />);
    await flushAnimationFrame();
    expect(document.activeElement).toBe(csv);

    fireEvent.keyDown(csv, { key: "Escape" });
    expect(secondClose).toHaveBeenCalledOnce();
    expect(firstClose).not.toHaveBeenCalled();
  });
});

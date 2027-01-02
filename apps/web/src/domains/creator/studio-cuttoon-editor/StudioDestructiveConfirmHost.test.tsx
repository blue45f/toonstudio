// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  chooseStudioAction,
  confirmStudioDestructiveAction,
  resetStudioDestructiveActionLedger,
} from "../workspace/destructive-action-preview";
import {
  studioDeletePageRequest,
  studioDeleteProductionBibleEntryRequest,
  studioExportSplitChoiceRequest,
} from "../workspace/destructive-command-catalog";
import { StudioDestructiveConfirmHost } from "../workspace/StudioDestructiveConfirmHost";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetStudioDestructiveActionLedger();
});

/** 다이얼로그가 실제로 열릴 때까지 마이크로태스크를 흘려보낸다. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("StudioDestructiveConfirmHost", () => {
  it("replaces the browser dialog with an on-canvas preview of the exact loss", async () => {
    render(<StudioDestructiveConfirmHost />);
    const answer = confirmStudioDestructiveAction(
      studioDeletePageRequest({ pageNumber: 3, elementCount: 12 }),
    );
    await flush();
    await screen.findByText("3페이지 삭제", {}, { timeout: 4000 });

    const dialog = document.querySelector("[data-studio-destructive-confirm]");
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("role")).toBe("alertdialog");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText("3페이지 삭제")).toBeTruthy();
    expect(screen.getByText("3페이지")).toBeTruthy();
    expect(screen.getByText("요소 12개가 함께 사라져요")).toBeTruthy();
    expect(screen.getByText("실행 취소 가능")).toBeTruthy();

    fireEvent.click(
      document.querySelector("[data-studio-destructive-confirm-button]") as HTMLElement,
    );
    await expect(answer).resolves.toBe(true);
    expect(document.querySelector("[data-studio-destructive-confirm]")).toBeNull();
  });

  it("declines on cancel without running anything", async () => {
    render(<StudioDestructiveConfirmHost />);
    // 자체 저장소를 쓰는 사이드카 — 통합 저널을 지나지 않아 여전히 되돌릴 수 없다.
    const answer = confirmStudioDestructiveAction(
      studioDeleteProductionBibleEntryRequest("소품 목록"),
    );
    await flush();

    expect(await screen.findByText("되돌릴 수 없음")).toBeTruthy();
    fireEvent.click(
      document.querySelector("[data-studio-destructive-cancel]") as HTMLElement,
    );
    await expect(answer).resolves.toBe(false);
  });

  it("names both outcomes when cancelling is a second action", async () => {
    render(<StudioDestructiveConfirmHost />);
    const answer = confirmStudioDestructiveAction(
      studioExportSplitChoiceRequest({
        scale: 3,
        maxCanvasDimLabel: "16,384",
        partCount: 4,
        fittingScale: 2,
      }),
    );
    await flush();

    expect(await screen.findByText("4개 파일로 나눠 저장")).toBeTruthy();
    expect(screen.getByText("2×로 낮춰 한 파일")).toBeTruthy();
    // 문서를 건드리지 않는 명령에 손실 블록을 띄우지 않는다.
    expect(document.querySelector("[data-studio-destructive-losses]")).toBeNull();

    fireEvent.click(
      document.querySelector("[data-studio-destructive-cancel]") as HTMLElement,
    );
    await expect(answer).resolves.toBe(false);
  });

  it.each([
    ["Esc", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
    ["바깥 누르기", () => fireEvent.click(document.querySelector("[data-studio-modal-backdrop]")!)],
    ["셋째 단추", () => fireEvent.click(screen.getByRole("button", { name: "저장하지 않기" }))],
  ])("두 단추가 모두 저장이면 %s로 닫을 때 어느 쪽도 하지 않는다", async (_name, close) => {
    // jsdom은 자리를 재지 않아 모든 단추를 보이지 않는 것으로 본다.
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList);
    render(<StudioDestructiveConfirmHost />);
    const choice = chooseStudioAction(studioExportSplitChoiceRequest({ scale: 3, maxCanvasDimLabel: "16,384", partCount: 4, fittingScale: 2 }));
    await flush();
    await screen.findByText("4개 파일로 나눠 저장");
    // 창이 뜨자마자 Enter를 눌러도 저장되지 않게, 처음 초점은 아무것도 하지 않는 단추에 있다.
    expect(document.activeElement?.textContent).toBe("저장하지 않기");
    act(() => { close(); });
    await expect(choice).resolves.toBeNull();
    expect(document.querySelector("[data-studio-destructive-confirm]")).toBeNull();
  });

  it("두 단추로 고른 것은 그대로 돌려준다", async () => {
    render(<StudioDestructiveConfirmHost />);
    const request = studioExportSplitChoiceRequest({ scale: 3, maxCanvasDimLabel: "16,384", partCount: 4, fittingScale: 2 });
    for (const [label, expected] of [["2×로 낮춰 한 파일", "cancel"], ["4개 파일로 나눠 저장", "confirm"]] as const) {
      const choice = chooseStudioAction(request);
      await flush();
      fireEvent.click(await screen.findByRole("button", { name: label }));
      await expect(choice).resolves.toBe(expected);
    }
  });

  it("serializes overlapping approvals instead of silently dropping the later one", async () => {
    render(<StudioDestructiveConfirmHost />);
    const first = confirmStudioDestructiveAction(
      studioDeletePageRequest({ pageNumber: 1 }),
    );
    const second = confirmStudioDestructiveAction(
      studioDeletePageRequest({ pageNumber: 2 }),
    );
    await flush();

    expect(await screen.findByText("1페이지 삭제")).toBeTruthy();
    expect(screen.getByText("뒤에 1건 대기")).toBeTruthy();

    fireEvent.click(
      document.querySelector("[data-studio-destructive-cancel]") as HTMLElement,
    );
    await expect(first).resolves.toBe(false);
    await flush();

    expect(await screen.findByText("2페이지 삭제")).toBeTruthy();
    fireEvent.click(
      document.querySelector("[data-studio-destructive-confirm-button]") as HTMLElement,
    );
    await expect(second).resolves.toBe(true);
  });

  it("closes pending approvals when the host unmounts so no caller stalls forever", async () => {
    const view = render(<StudioDestructiveConfirmHost />);
    const answer = confirmStudioDestructiveAction(
      studioDeletePageRequest({ pageNumber: 5 }),
    );
    await flush();
    await screen.findByRole("alertdialog");
    expect(document.querySelector("[data-studio-destructive-confirm]")).not.toBeNull();

    view.unmount();
    await expect(answer).resolves.toBe(false);
  });
});

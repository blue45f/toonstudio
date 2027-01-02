// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioRevisionConflictDialog } from "./StudioRevisionConflictDialog";
import type { RevisionConflictView } from "./studio-revision-conflict-model";

function conflictFixture(): RevisionConflictView {
  return {
    mine: {
      revisionId: "revision-old",
      kind: "checkpoint",
      authorName: "나",
      createdAt: "2026-12-01T03:00:00.000Z",
      message: "검수 전 상태",
      changeSummary: ["버전 복원 · 1화 원고"],
    },
    theirs: {
      revisionId: "revision-new-head",
      kind: "checkpoint",
      authorName: "김희준",
      createdAt: "2026-12-01T03:03:00.000Z",
      message: "상대 체크포인트",
      changeSummary: [
        "상대(김희준)가 12:03에 체크포인트를 저장했어요",
        "변경 3건",
      ],
    },
    changesSinceBase: [
      "12:01 · 김희준 · 캔버스 편집",
      "12:02 · 김희준 · 레이어 이름 변경",
      "12:03 · 김희준 · 텍스트 편집",
    ],
    baseRevisionId: "revision-old-head",
    currentRevisionId: "revision-new-head",
  };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("StudioRevisionConflictDialog", () => {
  it("renders both sides and calls each action handler", () => {
    const handlers = {
      onKeepMine: vi.fn(),
      onKeepTheirs: vi.fn(),
      onSaveCopyOnly: vi.fn(),
      onClose: vi.fn(),
    };
    render(
      <StudioRevisionConflictDialog
        open
        conflict={conflictFixture()}
        busy={null}
        {...handlers}
        locale="ko"
      />,
    );

    expect(screen.getByRole("alertdialog", { name: "동시에 편집한 내용이 있어요" })).toBeTruthy();
    expect(screen.getByText(/아무것도 덮어쓰지 않았어요/u)).toBeTruthy();
    expect(screen.getByText("내 변경")).toBeTruthy();
    expect(screen.getByText("상대 변경")).toBeTruthy();
    expect(screen.getByText("버전 복원 · 1화 원고")).toBeTruthy();
    expect(screen.getByText("상대(김희준)가 12:03에 체크포인트를 저장했어요")).toBeTruthy();
    expect(screen.getByText("12:01 · 김희준 · 캔버스 편집")).toBeTruthy();
    expect(screen.getByText("검수 전 상태")).toBeTruthy();
    expect(screen.getByText("상대 체크포인트")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "내 변경으로 다시 저장" }));
    expect(handlers.onKeepMine).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "충돌 사본만 저장" }));
    expect(handlers.onSaveCopyOnly).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "상대 변경 유지하고 다시 불러오기" }));
    expect(handlers.onKeepTheirs).toHaveBeenCalledTimes(1);
  });

  it("does not render when closed", () => {
    render(
      <StudioRevisionConflictDialog
        open={false}
        conflict={conflictFixture()}
        busy={null}
        onKeepMine={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSaveCopyOnly={vi.fn()}
        onClose={vi.fn()}
        locale="ko"
      />,
    );

    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("hides the save-copy button when actions excludes it", () => {
    render(
      <StudioRevisionConflictDialog
        open
        conflict={conflictFixture()}
        busy={null}
        actions={["keep-mine", "keep-theirs"]}
        onKeepMine={vi.fn()}
        onKeepTheirs={vi.fn()}
        onClose={vi.fn()}
        locale="ko"
      />,
    );

    expect(screen.queryByRole("button", { name: "충돌 사본만 저장" })).toBeNull();
    expect(screen.getByRole("button", { name: "내 변경으로 다시 저장" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "상대 변경 유지하고 다시 불러오기" })).toBeTruthy();
  });

  it("focuses the dialog on open and closes on Escape and the close button", () => {
    const onClose = vi.fn();
    render(
      <StudioRevisionConflictDialog
        open
        conflict={conflictFixture()}
        busy={null}
        onKeepMine={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSaveCopyOnly={vi.fn()}
        onClose={onClose}
        locale="ko"
      />,
    );

    expect(screen.getByRole("alertdialog").contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows a loading state on the busy action and disables the others", () => {
    render(
      <StudioRevisionConflictDialog
        open
        conflict={conflictFixture()}
        busy="keep-mine"
        onKeepMine={vi.fn()}
        onKeepTheirs={vi.fn()}
        onSaveCopyOnly={vi.fn()}
        onClose={vi.fn()}
        locale="ko"
      />,
    );

    expect(screen.getByRole("button", { name: "처리하는 중…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "충돌 사본만 저장" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "상대 변경 유지하고 다시 불러오기" })).toHaveProperty("disabled", true);
  });

  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const conflict = conflictFixture();
    const panel = (onClose: () => void) => (
      <StudioRevisionConflictDialog
        open
        conflict={conflict}
        busy={null}
        onKeepMine={() => undefined}
        onKeepTheirs={() => undefined}
        onSaveCopyOnly={() => undefined}
        onClose={() => onClose()}
        locale="ko"
      />
    );
    const { rerender } = render(panel(firstClose));
    await waitFor(() => expect(screen.getByRole("alertdialog").contains(document.activeElement)).toBe(true));

    const control = screen.getByRole("button", { name: "충돌 사본만 저장" });
    control.focus();
    expect(document.activeElement).toBe(control);

    rerender(panel(latestClose));
    // 여는 효과가 다시 돌았다면 이 프레임까지는 초점을 가져간다.
    await act(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    }));
    expect(document.activeElement).toBe(control);

    fireEvent.keyDown(control, { key: "Escape" });
    expect(latestClose).toHaveBeenCalledTimes(1);
    expect(firstClose).not.toHaveBeenCalled();
  });
});

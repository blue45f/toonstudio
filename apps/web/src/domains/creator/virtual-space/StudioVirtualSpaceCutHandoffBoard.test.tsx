// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SpaceCutReviewPin } from "./crdt/studio-virtual-space-yjs-doc";
import { StudioVirtualSpaceCutHandoffBoard } from "./StudioVirtualSpaceCutHandoffBoard";
import { createSpaceCutHandoffItem, type SpaceCutHandoffItem } from "./studio-virtual-space-cut-handoff";

afterEach(cleanup);

const SAMPLE_HANDOFFS: readonly SpaceCutHandoffItem[] = [
  {
    id: "h-1",
    episodeLabel: "EP.05",
    cutLabel: "#12컷",
    fromStage: "line",
    toStage: "color",
    assigneeName: "홍작가",
    note: "역광 그림자 분리 완료",
    urgent: true,
    status: "waiting",
    authorSessionId: "s-1",
    authorName: "박선화",
    updatedAt: 5_000,
  },
  {
    id: "h-2",
    episodeLabel: "EP.05",
    cutLabel: "#19컷",
    fromStage: "lettering",
    toStage: "review",
    assigneeName: "편집부",
    note: "식자 폰트 크기 검수 요청",
    urgent: false,
    status: "in-progress",
    authorSessionId: "s-2",
    authorName: "한식자",
    updatedAt: 4_000,
  },
  {
    id: "h-3",
    episodeLabel: "EP.05",
    cutLabel: "#20컷",
    fromStage: "line",
    toStage: "color",
    assigneeName: "채색팀",
    note: "배경 톤 맞춤 요청",
    urgent: false,
    status: "waiting",
    authorSessionId: "s-1",
    authorName: "박선화",
    updatedAt: 3_500,
  },
  {
    id: "h-4",
    episodeLabel: "EP.05",
    cutLabel: "#21컷",
    fromStage: "line",
    toStage: "color",
    assigneeName: "채색팀",
    note: "이펙트 레이어 분리",
    urgent: false,
    status: "waiting",
    authorSessionId: "s-1",
    authorName: "박선화",
    updatedAt: 3_200,
  },
];

const SAMPLE_PINS: readonly SpaceCutReviewPin[] = [
  {
    id: "pin-1",
    cutId: "#12컷",
    x: 42,
    y: 68,
    comment: "말풍선 꼬리 방향 수정 필요",
    status: "open",
    authorSessionId: "s-3",
    authorName: "김피디",
    createdAt: 3_000,
  },
];

describe("StudioVirtualSpaceCutHandoffBoard", () => {
  it("방향키와 Home·End로 필터를 선택하고 활성 패널의 이름과 초점을 갱신한다", () => {
    render(
      <StudioVirtualSpaceCutHandoffBoard
        cutHandoffs={SAMPLE_HANDOFFS}
        reviewPins={SAMPLE_PINS}
        canEdit={false}
        selfDisplayName="홍작가"
        onCreateHandoff={vi.fn()}
        onAcceptHandoff={vi.fn()}
        onAdvanceHandoff={vi.fn()}
        onRemoveHandoff={vi.fn()}
        onToggleReviewPin={vi.fn()}
      />,
    );

    const all = screen.getByRole("tab", { name: "전체" });
    const mine = screen.getByRole("tab", { name: "내 작업 (1)" });
    const pins = screen.getByRole("tab", { name: "검수 핀 (1)" });
    const panel = screen.getByRole("tabpanel", { name: "전체" });
    expect(all.tabIndex).toBe(0);
    expect(mine.tabIndex).toBe(-1);
    expect(all.getAttribute("aria-controls")).toBe(panel.id);

    all.focus();
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(document.activeElement).toBe(mine);
    expect(mine.getAttribute("aria-selected")).toBe("true");
    expect(all.tabIndex).toBe(-1);
    expect(mine.tabIndex).toBe(0);
    expect(screen.getByRole("tabpanel", { name: "내 작업 (1)" })).toBe(panel);
    expect(screen.queryByText("EP.05 · #19컷")).toBeNull();

    fireEvent.keyDown(mine, { key: "End" });
    expect(document.activeElement).toBe(pins);
    expect(screen.getByRole("tabpanel", { name: "검수 핀 (1)" })).toBe(panel);
    expect(screen.getByText("말풍선 꼬리 방향 수정 필요")).toBeTruthy();

    fireEvent.keyDown(pins, { key: "ArrowRight" });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(all, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(pins);
    fireEvent.keyDown(pins, { key: "Home" });
    expect(document.activeElement).toBe(all);
    expect(screen.getByRole("tabpanel", { name: "전체" })).toBe(panel);
  });

  it("shows bottleneck alert, applies 1-click preset, filters My Cuts, guards Korean IME Enter, and triggers callbacks", () => {
    const onCreateHandoff = vi.fn();
    const onAcceptHandoff = vi.fn();
    const onAdvanceHandoff = vi.fn();
    const onRemoveHandoff = vi.fn();
    const onToggleReviewPin = vi.fn();
    const onMoveToRoom = vi.fn();
    const onShareToChat = vi.fn();

    render(
      <StudioVirtualSpaceCutHandoffBoard
        cutHandoffs={SAMPLE_HANDOFFS}
        reviewPins={SAMPLE_PINS}
        canEdit={true}
        selfDisplayName="홍작가"
        onCreateHandoff={onCreateHandoff}
        onAcceptHandoff={onAcceptHandoff}
        onAdvanceHandoff={onAdvanceHandoff}
        onRemoveHandoff={onRemoveHandoff}
        onToggleReviewPin={onToggleReviewPin}
        onMoveToRoom={onMoveToRoom}
        onShareToChat={onShareToChat}
      />,
    );

    expect(screen.getByTestId("space-cut-bottleneck-alert").textContent).toContain("채색 대기 3건");
    fireEvent.click(screen.getByRole("button", { name: "병목 작업실 바로 이동" }));
    expect(onMoveToRoom).toHaveBeenCalledWith("hq-color-lab");

    fireEvent.click(screen.getByRole("tab", { name: "내 작업 (1)" }));
    expect(screen.getByText("EP.05 · #12컷")).toBeTruthy();
    expect(screen.queryByText("EP.05 · #19컷")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "전체" }));

    fireEvent.click(screen.getByTestId("handoff-preset-line-clean"));
    const cutInput = screen.getByLabelText("컷 번호 입력");
    const noteInput = screen.getByLabelText("한 줄 인계 메모") as HTMLInputElement;
    expect(noteInput.value).toContain("인물 선화");

    fireEvent.change(cutInput, { target: { value: "24" } });
    fireEvent.keyDown(noteInput, { key: "Enter", isComposing: true });
    expect(onCreateHandoff).not.toHaveBeenCalled();

    fireEvent.keyDown(noteInput, { key: "Enter", isComposing: false });
    expect(onCreateHandoff).toHaveBeenCalledTimes(1);
    expect(onCreateHandoff.mock.calls[0]?.[0]).toMatchObject({
      cutLabel: "24",
      fromStage: "line",
      toStage: "color",
    });

    fireEvent.click(screen.getByRole("button", { name: "#12컷 수락" }));
    expect(onAcceptHandoff).toHaveBeenCalledWith("h-1");

    fireEvent.click(screen.getByRole("button", { name: "#12컷 다음 공정 넘기기" }));
    expect(onAdvanceHandoff).toHaveBeenCalledWith("h-1");

    fireEvent.click(screen.getByRole("button", { name: "#12컷 채팅 호출" }));
    expect(onShareToChat).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("tab", { name: "검수 핀 (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "#12컷 해결 완료" }));
    expect(onToggleReviewPin).toHaveBeenCalledWith("pin-1");
  });
  it("filters cuts instantaneously by search query and clears completed handoffs in one click", () => {
    const onClearCompleted = vi.fn();
    const withDone: readonly SpaceCutHandoffItem[] = [
      ...SAMPLE_HANDOFFS,
      {
        id: "h-done",
        episodeLabel: "EP.05",
        cutLabel: "#01컷",
        fromStage: "review",
        toStage: "done",
        assigneeName: "편집부",
        note: "마감 완료",
        urgent: false,
        status: "done",
        authorSessionId: "s-9",
        authorName: "김피디",
        updatedAt: 1_000,
      },
    ];

    render(
      <StudioVirtualSpaceCutHandoffBoard
        cutHandoffs={withDone}
        reviewPins={SAMPLE_PINS}
        canEdit={true}
        selfDisplayName="홍작가"
        onCreateHandoff={vi.fn()}
        onAcceptHandoff={vi.fn()}
        onAdvanceHandoff={vi.fn()}
        onRemoveHandoff={vi.fn()}
        onToggleReviewPin={vi.fn()}
        onClearCompleted={onClearCompleted}
      />,
    );

    const searchInput = screen.getByTestId("space-cut-search-input");
    fireEvent.change(searchInput, { target: { value: "19 식자" } });
    expect(screen.getByText("EP.05 · #19컷")).toBeTruthy();
    expect(screen.queryByText("EP.05 · #12컷")).toBeNull();

    fireEvent.keyDown(searchInput, { key: "Escape", isComposing: false });
    expect(screen.getByText("EP.05 · #12컷")).toBeTruthy();

    expect(screen.getByTestId("space-cut-copy-brief-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("space-cut-clear-done-btn"));
    expect(onClearCompleted).toHaveBeenCalledOnce();
  });

  it("장기 체류 SLA 배지를 표시하고 검수 핀 탭에서 직접 핀 등록 및 인계 생성을 실행한다", () => {
    const nowMs = 1_700_000_000_000;
    const staleItem = createSpaceCutHandoffItem({ id: "h-stale", episodeLabel: "EP.12", cutLabel: "#07", fromStage: "line", toStage: "color", authorSessionId: "u1", authorName: "선화", now: nowMs - 150 * 60 * 1_000 })!;
    const onCreateHandoff = vi.fn();
    const onAddReviewPin = vi.fn();
    render(
      <StudioVirtualSpaceCutHandoffBoard
        cutHandoffs={[staleItem]}
        reviewPins={[{ id: "pin-1", cutId: "#07컷", x: 0.4, y: 0.6, comment: "어깨 명암 경계 자연스럽게", status: "open", authorSessionId: "pd", authorName: "PD", createdAt: nowMs - 10_000 }]}
        canEdit selfDisplayName="PD" nowMs={nowMs}
        onCreateHandoff={onCreateHandoff} onAcceptHandoff={vi.fn()} onAdvanceHandoff={vi.fn()} onRemoveHandoff={vi.fn()} onToggleReviewPin={vi.fn()} onAddReviewPin={onAddReviewPin}
      />,
    );
    expect(screen.getByTestId("space-cut-stale-summary").textContent).toContain("2시간+ 체류 1건");
    expect(screen.getByTestId("cut-elapsed-h-stale").textContent).toBe("2시간 경과");
    fireEvent.click(screen.getByRole("tab", { name: /검수 핀/u }));
    fireEvent.change(screen.getByLabelText("검수 핀 컷 번호"), { target: { value: "#19컷" } });
    fireEvent.change(screen.getByLabelText("검수 핀 코멘트"), { target: { value: "말풍선 꼬리 방향 수정" } });
    fireEvent.submit(screen.getByTestId("space-review-pin-form"));
    expect(onAddReviewPin).toHaveBeenCalledWith({ cutId: "#19컷", x: 0.5, y: 0.5, comment: "말풍선 꼬리 방향 수정" });
    fireEvent.click(screen.getByTestId("review-pin-to-handoff-pin-1"));
    expect(onCreateHandoff).toHaveBeenCalledWith(expect.objectContaining({ cutLabel: "#07컷", fromStage: "review", toStage: "line", note: "어깨 명암 경계 자연스럽게", urgent: true }));
  });
});

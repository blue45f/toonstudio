// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SpaceCutReviewPin } from "./crdt/studio-virtual-space-yjs-doc";
import { StudioVirtualSpaceCutHandoffBoard } from "./StudioVirtualSpaceCutHandoffBoard";
import type { SpaceCutHandoffItem } from "./studio-virtual-space-cut-handoff";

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
});

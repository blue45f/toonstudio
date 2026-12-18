// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioVirtualSpaceChatMessage } from "../studio-virtual-space-chat";
import { SpaceChatPanel } from "./SpaceChatPanel";

const messages: StudioVirtualSpaceChatMessage[] = [
  { id: "m1", sessionId: "peer-1", displayName: "민준", scope: "nearby", text: "안녕하세요!", at: 1, self: false },
  { id: "m2", sessionId: "self", displayName: "나", scope: "all", text: "모두 반가워요", at: 2, self: true },
];

function renderPanel(overrides: Partial<ComponentProps<typeof SpaceChatPanel>> = {}) {
  const props = {
    messages: [] as readonly StudioVirtualSpaceChatMessage[],
    typingNames: [] as readonly string[],
    open: false,
    onOpenChange: vi.fn(),
    onSend: vi.fn(),
    onTyping: vi.fn(),
    onReturnFocus: vi.fn(),
    ...overrides,
  };
  const view = render(<SpaceChatPanel {...props} />);
  return { props, view };
}

describe("SpaceChatPanel", () => {
  afterEach(() => cleanup());

  it("닫힌 상태에서는 최근 말을 미리 보여 주고 열기 버튼을 제공한다", () => {
    const { props } = renderPanel({ messages });
    expect(screen.getByText("안녕하세요!")).toBeTruthy();
    expect(screen.getByText("모두 반가워요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "말 걸기 · 말풍선 채팅 열기" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(true);
  });

  it("열린 상태에서는 로그에 보낸 범위 배지와 함께 메시지를 보여 준다", () => {
    renderPanel({ messages, open: true });
    const log = screen.getByRole("log", { name: "채팅 기록" });
    expect(log.textContent).toContain("민준");
    expect(log.textContent).toContain("안녕하세요!");
    expect(log.textContent).toContain("전체");
  });

  it("입력하면 타이핑을 알리고, 전송하면 범위와 함께 보내고 입력을 비운다", () => {
    const { props } = renderPanel({ open: true });
    const input = screen.getByRole("textbox", { name: "채팅 입력" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "가까이 와 보세요" } });
    expect(props.onTyping).toHaveBeenCalledWith("nearby", true);
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.submit(input.closest("form")!);
    expect(props.onSend).toHaveBeenCalledWith("all", "가까이 와 보세요");
    expect(input.value).toBe("");
    expect(props.onTyping).toHaveBeenCalledWith("all", false);
  });

  it("연결 실패로 전송이 거부되면 문구를 남겨 다시 보낼 수 있다", () => {
    const onSend = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPanel({ open: true, onSend });
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "채팅 입력" });
    fireEvent.change(input, { target: { value: "다시 보낼 검수 메모" } });
    fireEvent.submit(input.closest("form")!);
    expect(input.value).toBe("다시 보낼 검수 메모");
    fireEvent.submit(input.closest("form")!);
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(input.value).toBe("");
  });

  it("빈 입력은 전송 버튼이 비활성화되고 전송되지 않는다", () => {
    const { props } = renderPanel({ open: true });
    const send = screen.getByRole("button", { name: "보내기" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    const input = screen.getByRole("textbox", { name: "채팅 입력" });
    fireEvent.submit(input.closest("form")!);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("Esc로 닫으면 타이핑을 끄고 포커스 반환 콜백을 부른다", () => {
    const { props } = renderPanel({ open: true });
    const input = screen.getByRole("textbox", { name: "채팅 입력" });
    fireEvent.change(input, { target: { value: "쓰는 중" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(props.onTyping).toHaveBeenCalledWith("nearby", false);
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onReturnFocus).toHaveBeenCalled();
  });

  it("입력 중 표시 줄은 상대 이름을 보여 준다", () => {
    renderPanel({ open: true, typingNames: ["민준"] });
    expect(screen.getByRole("status").textContent).toContain("민준 님이 입력 중");
  });

  it("입력 길이는 말풍선 상한으로 제한된다", () => {
    renderPanel({ open: true });
    const input = screen.getByRole("textbox", { name: "채팅 입력" }) as HTMLInputElement;
    expect(input.maxLength).toBe(140);
  });

  it("oVice 메시지 고정(Pin)·@here/@all 멘션 칩·채팅 내역 CSV 내보내기를 지원한다", () => {
    const onExportCsv = vi.fn();
    const { props } = renderPanel({ messages, open: true, onExportCsv });

    fireEvent.click(screen.getByRole("button", { name: "민준 메시지 고정" }));
    const pinnedRegion = screen.getByRole("region", { name: "고정된 메시지" });
    expect(pinnedRegion.textContent).toContain("안녕하세요!");
    fireEvent.click(screen.getByRole("button", { name: "고정 해제 · 고정 메시지 해제" }));
    expect(screen.queryByRole("region", { name: "고정된 메시지" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "@all 전체 멘션 넣기" }));
    const input = screen.getByRole("textbox", { name: "채팅 입력" }) as HTMLInputElement;
    expect(input.value).toBe("@all ");
    expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "채팅 내역 CSV 내보내기" }));
    expect(onExportCsv).toHaveBeenCalledOnce();
    const csv = onExportCsv.mock.calls[0]?.[0] as string;
    expect(csv).toContain("id,at,displayName,scope,text");
    expect(csv).toContain('"민준"');
    expect(csv).toContain('"안녕하세요!"');
    expect(props.onTyping).toHaveBeenCalled();
  });
  it("공정 호출 태그 칩 삽입, 한글 조합 중 Esc 보호, 채팅 내 컷·공정 감지 방 이동 및 인계 등록을 지원한다", () => {
    const onJumpToStageRoom = vi.fn();
    const onCaptureCutHandoff = vi.fn();
    const cutMessages: StudioVirtualSpaceChatMessage[] = [
      {
        id: "m-cut",
        sessionId: "peer-2",
        displayName: "박선화",
        scope: "all",
        text: "[긴급] EP.08 #18컷 선화 → 채색 밑색 부탁드려요",
        at: 10,
        self: false,
      },
    ];
    const { props } = renderPanel({
      messages: cutMessages,
      open: true,
      onJumpToStageRoom,
      onCaptureCutHandoff,
    });

    const input = screen.getByRole("textbox", { name: "채팅 입력" }) as HTMLInputElement;
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(props.onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("chat-stage-tag-color"));
    expect(input.value).toBe("[채색] ");
    expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("chat-jump-room-m-cut"));
    expect(onJumpToStageRoom).toHaveBeenCalledWith("hq-color-lab");

    fireEvent.click(screen.getByTestId("chat-capture-handoff-m-cut"));
    expect(onCaptureCutHandoff).toHaveBeenCalledOnce();
    expect(onCaptureCutHandoff.mock.calls[0]?.[0]).toMatchObject({
      episodeLabel: "EP.08",
      cutLabel: "#18컷",
      fromStage: "line",
      toStage: "color",
      urgent: true,
    });
  });

  it("hideClosedTrigger가 켜져 있으면 닫힘 상태에서 중복 말 걸기 버튼을 숨긴다", () => {
    renderPanel({ open: false, messages: [], hideClosedTrigger: true });
    expect(screen.queryByRole("button", { name: /말 걸기/u })).toBeNull();
  });
});

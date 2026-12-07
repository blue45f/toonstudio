// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaTalkComposer } from "./PlazaTalkComposer";
import type { PlazaTalkComposerProps } from "./PlazaTalkComposer";
import { plazaText } from "./plaza-copy";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";

const originalAnnounce = usePlazaStore.getState().announce;
const announce = vi.fn(originalAnnounce);

function composerProps(): PlazaTalkComposerProps {
  return {
    scope: "all",
    actor: { userId: "writer", displayName: "작가" },
    liveness: "live",
    primaryId: null,
    onSend: vi.fn(),
  };
}

beforeEach(() => {
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
  announce.mockReset().mockImplementation(originalAnnounce);
  usePlazaStore.setState({ announce });
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
});

afterEach(() => {
  cleanup();
  usePlazaStore.setState({ announce: originalAnnounce });
  resetPlazaStore();
  vi.unstubAllGlobals();
});

describe("광장 대화 초안 수신", () => {
  it("StrictMode에서 시작 초안을 한 번만 받고 다시 그려도 편집한 입력을 보존한다", () => {
    const props = composerProps();
    usePlazaStore.getState().setTalkDraft({
      text: "@하린 님, 같이 작업할까요?",
      targetId: "p1",
      targetProvenance: "server",
    });
    const view = render(<StrictMode><PlazaTalkComposer {...props} /></StrictMode>);
    const input = screen.getByRole("textbox", { name: plazaText("ko", "tab.talk") });
    expect(input).toHaveProperty("value", "@하린 님, 같이 작업할까요?");
    expect(document.activeElement).toBe(input);
    expect(announce).toHaveBeenCalledExactlyOnceWith(plazaText("ko", "talk.publicAll"));
    expect(usePlazaStore.getState().talkDraft).toBeNull();

    fireEvent.change(input, { target: { value: "직접 고친 내용" } });
    view.rerender(<StrictMode><PlazaTalkComposer {...props} scope="post" onSend={vi.fn()} /></StrictMode>);
    expect(input).toHaveProperty("value", "직접 고친 내용");
    expect(announce).toHaveBeenCalledTimes(1);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("마운트를 유지한 채 저장소 초기화와 새 초안을 함께 받아도 같은 nonce의 새 요청을 놓치지 않는다", () => {
    const props = composerProps();
    usePlazaStore.getState().setTalkDraft({
      text: "처음 초안",
      targetId: "p1",
      targetProvenance: "server",
    });
    const firstNonce = usePlazaStore.getState().talkDraft?.nonce;
    const view = render(<StrictMode><PlazaTalkComposer {...props} /></StrictMode>);
    const input = screen.getByRole("textbox", { name: plazaText("ko", "tab.talk") });
    expect(input).toHaveProperty("value", "처음 초안");
    fireEvent.change(input, { target: { value: "" } });

    act(() => {
      resetPlazaStore();
      usePlazaStore.getState().setTalkDraft({
        text: "초기화 뒤 새 초안",
        targetId: "p2",
        targetProvenance: "server",
      });
      expect(usePlazaStore.getState().talkDraft?.nonce).toBe(firstNonce);
    });
    expect(input).toHaveProperty("value", "초기화 뒤 새 초안");
    expect(usePlazaStore.getState().talkDraft).toBeNull();
    view.rerender(<StrictMode><PlazaTalkComposer {...props} onSend={vi.fn()} /></StrictMode>);
    expect(announce).toHaveBeenCalledTimes(2);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("작성 중 받은 새 초안은 확인할 때까지 덮어쓰거나 전송하지 않는다", () => {
    const props = composerProps();
    const view = render(<PlazaTalkComposer {...props} />);
    const input = screen.getByRole("textbox", { name: plazaText("ko", "tab.talk") });
    fireEvent.change(input, { target: { value: "쓰고 있던 문장" } });

    act(() => usePlazaStore.getState().setTalkDraft({
      text: "새 작업 초안",
      targetId: "p2",
      targetProvenance: "server",
    }));
    view.rerender(<PlazaTalkComposer {...props} scope="post" onSend={vi.fn()} />);
    expect(input).toHaveProperty("value", "쓰고 있던 문장");
    expect(announce).not.toHaveBeenCalled();
    expect(props.onSend).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: plazaText("ko", "talk.draftInsert") }));
    expect(input).toHaveProperty("value", "새 작업 초안");
    expect(announce).toHaveBeenCalledExactlyOnceWith(plazaText("ko", "talk.public"));
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("button", { name: plazaText("ko", "talk.draftInsert") })).toBeNull();

    fireEvent.change(input, { target: { value: "" } });
    act(() => usePlazaStore.getState().setTalkDraft({
      text: "다음 초안",
      targetId: null,
      targetProvenance: null,
    }));
    expect(input).toHaveProperty("value", "다음 초안");
    expect(announce).toHaveBeenCalledTimes(2);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("한글 IME 조합 중(keyCode 229 / isComposing) Enter는 조기 전송하지 않고 조합 완료 Enter에서만 전송한다", () => {
    const props = composerProps();
    render(<PlazaTalkComposer {...props} />);
    const input = screen.getByRole("textbox", { name: plazaText("ko", "tab.talk") }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "마감 시간 조율 가능해요" } });

    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(props.onSend).not.toHaveBeenCalled();
    expect(input.value).toBe("마감 시간 조율 가능해요");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onSend).toHaveBeenCalledExactlyOnceWith("마감 시간 조율 가능해요", "작가");
    expect(input.value).toBe("");
  });
});

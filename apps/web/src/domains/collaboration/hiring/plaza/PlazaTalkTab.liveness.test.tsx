// @vitest-environment jsdom
/**
 * 대화 탭은 셸의 연결 상태(liveness) 하나만 따른다. 상태 줄이 "불러오는 중·응답 없음"을 말하는 동안
 * 대화 탭이 따로 "불러오는 중"·"서버에 문제가 생겼어요"를 겹쳐 말하지 않는다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlazaTalkTab } from "./PlazaTalkTab";
import { resetPlazaStore } from "./plaza-store";
import type { PlazaLiveness } from "./plaza-types";
import type { UsePlazaMessagesResult } from "./use-plaza-messages";

const reload = vi.fn();
let talk: UsePlazaMessagesResult;
vi.mock("./use-plaza-messages", () => ({ usePlazaMessages: () => talk }));
vi.mock("../CreatorMeetingDeviceTest", () => ({ DeviceTest: () => null }));

function talkResult(status: UsePlazaMessagesResult["status"]): UsePlazaMessagesResult {
  return { status, messages: [], atLimit: false, reload, send: vi.fn(), resend: vi.fn(), discard: vi.fn() };
}

function renderTab(liveness: PlazaLiveness) {
  return render(<PlazaTalkTab posts={[]} selectedPostId={null} actor={{ userId: "u-1", displayName: "하린" }} liveness={liveness} streamEvents={[]} primaryId={null} people={[]} />);
}

const text = () => screen.getByTestId("plaza-talk-tab").textContent ?? "";

beforeEach(() => {
  resetPlazaStore();
  reload.mockReset();
});
afterEach(() => cleanup());

describe("대화 탭의 상태 글은 셸의 연결 상태 하나를 따른다", () => {
  it("광장을 불러오는 중이면 대화 탭은 따로 '불러오는 중'을 말하지 않는다", () => {
    talk = talkResult("loading");
    renderTab("loading");
    expect(text()).not.toContain("광장을 불러오는 중");
    expect(text()).not.toContain("서버에 문제가 생겼어요");
  });

  it("광장 서버가 응답하지 않으면 입력 줄이 한 번만 말하고, 대화 탭의 서버 오류·다시 시도는 없다", () => {
    talk = talkResult("error");
    renderTab("down");
    expect(text().split("광장 서버가 응답하지 않아요").length - 1).toBe(1);
    expect(text()).not.toContain("서버에 문제가 생겼어요");
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(text()).not.toContain("아직 대화가 없어요");
  });

  it("광장은 멀쩡한데 대화만 못 불러왔을 때만 그 자리에 오류와 [다시 시도]", () => {
    talk = talkResult("error");
    renderTab("live");
    expect(screen.getByRole("alert").textContent).toContain("서버에 문제가 생겼어요");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("광장이 살아 있고 대화가 비었으면 빈 대화 문장과 원클릭 초안 시작 칩을 보여 주고 클릭 시 전송 없이 입력창만 채운다", () => {
    talk = talkResult("ready");
    renderTab("polling");
    expect(text()).toContain("아직 대화가 없어요");
    expect(screen.getByTestId("plaza-talk-empty-cafe")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plaza-talk-starter-ink"));
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(input.value.trim().length).toBeGreaterThan(0);
    expect(talk.send).not.toHaveBeenCalled();
  });
});

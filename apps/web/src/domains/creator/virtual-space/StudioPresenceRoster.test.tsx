// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudioPresenceRoster } from "./StudioPresenceRoster";

afterEach(cleanup);

describe("StudioPresenceRoster", () => {
  it("세션 밖에서는 접속 신호를 숨기고 연결 상태 오해를 만들지 않는다", () => {
    render(
      <StudioPresenceRoster
        sessionActive={false}
        exposures={[]}
        displayNames={new Map()}
        selfSessionId="me"
      />,
    );
    expect(screen.getByText("함께 보기 세션이 아니면 서로의 접속 상태를 보여주지 않아요.")).toBeTruthy();
    expect(screen.queryByText("연결됨")).toBeNull();
    expect(screen.queryByText("연결 끊김")).toBeNull();
  });

  it("연결이 끊긴 참여자나 집중(roster-only) 참여자에게 온라인 점이나 허위 실시간 연결 표기를 붙이지 않는다", () => {
    const { container } = render(
      <StudioPresenceRoster
        sessionActive
        selfSessionId="me"
        displayNames={
          new Map([
            ["me", "방장"],
            ["peer-focus", "집중작가"],
            ["peer-off", "오프작가"],
          ])
        }
        exposures={[
          {
            sessionId: "me",
            visible: true,
            rosterOnly: false,
            showOnlineDot: true,
            showLiveCursor: true,
            showTyping: true,
            status: "available",
            replyExpectation: "live",
            suppressNudge: false,
            note: null,
          },
          {
            sessionId: "peer-focus",
            visible: true,
            rosterOnly: true,
            showOnlineDot: false,
            showLiveCursor: false,
            showTyping: false,
            status: "focusing",
            replyExpectation: "do-not-expect",
            suppressNudge: true,
            note: { ko: "지금 답을 기대하지 마세요.", en: "Do not expect a reply right now." },
          },
          {
            sessionId: "peer-off",
            visible: true,
            rosterOnly: false,
            showOnlineDot: true,
            showLiveCursor: true,
            showTyping: true,
            status: "available",
            replyExpectation: "live",
            suppressNudge: false,
            note: null,
          },
        ]}
        connectionStates={
          new Map([
            ["me", "connected"],
            ["peer-focus", "connected"],
            ["peer-off", "disconnected"],
          ])
        }
      />,
    );

    expect(screen.queryByText("오프작가")).toBeNull();
    expect(screen.queryByText("연결 끊김")).toBeNull();
    expect(screen.getAllByText("연결됨")).toHaveLength(1);
    expect(container.querySelectorAll(".studio-vspace-presence-roster__dot")).toHaveLength(1);
    expect(screen.getByText("집중작가")).toBeTruthy();
  });
});

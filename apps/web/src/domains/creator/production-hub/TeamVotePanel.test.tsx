// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TeamVotePanel } from "./TeamVotePanel";

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("TeamVotePanel 새 투표 폼", () => {
  it("주제 입력에서 Enter로 투표를 열 수 있다", () => {
    render(<TeamVotePanel projectId="p1" episodeId="e1" currentUserId="u1" canEdit />);
    fireEvent.change(screen.getByLabelText(/주제/), { target: { value: "표지 시안 결정" } });
    fireEvent.change(screen.getByLabelText(/직접 입력 선택지/), { target: { value: "시안 A\n시안 B" } });
    fireEvent.submit(screen.getByLabelText(/주제/).closest("form")!);
    expect(screen.getByRole("heading", { name: "표지 시안 결정" })).toBeTruthy();
  });

  it("주제가 비면 네이티브 말풍선 대신 오류를 보여주고 주제 입력으로 포커스를 옮긴다", () => {
    render(<TeamVotePanel projectId="p1" episodeId="e1" currentUserId="u1" canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "투표 열기" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/주제/));
  });

  it("선택지가 부족하면 오류를 보여주고 선택지 입력으로 포커스를 옮기며, 고치면 오류가 사라진다", () => {
    render(<TeamVotePanel projectId="p1" episodeId="e1" currentUserId="u1" canEdit />);
    fireEvent.change(screen.getByLabelText(/주제/), { target: { value: "표지 시안 결정" } });
    fireEvent.click(screen.getByRole("button", { name: "투표 열기" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/직접 입력 선택지/));
    fireEvent.change(screen.getByLabelText(/직접 입력 선택지/), { target: { value: "시안 A\n시안 B" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

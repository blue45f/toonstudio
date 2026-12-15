// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  listStudioTeamTrash,
  permanentlyDeleteStudioTeamTrashWork,
  restoreStudioTeamTrashWork,
} from "./studio-team-trash-api";
import { StudioTeamTrashPanel } from "./StudioTeamTrashPanel";

vi.mock("./studio-team-trash-api", async (load) => {
  const actual = await load<typeof import("./studio-team-trash-api")>();
  return {
    ...actual,
    listStudioTeamTrash: vi.fn(),
    restoreStudioTeamTrashWork: vi.fn(),
    permanentlyDeleteStudioTeamTrashWork: vi.fn(),
  };
});

const mockedList = vi.mocked(listStudioTeamTrash);
const mockedRestore = vi.mocked(restoreStudioTeamTrashWork);
const mockedPermanent = vi.mocked(permanentlyDeleteStudioTeamTrashWork);

describe("StudioTeamTrashPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedList.mockResolvedValue({
      items: [
        {
          workId: "work-1",
          title: "버려진 초안",
          deletedBy: "user-1",
          deletedAt: "2026-12-01T10:00:00.000Z",
          purgeAt: "2026-12-31T10:00:00.000Z",
          daysLeft: 30,
        },
      ],
      retentionDays: 30,
    });
    mockedRestore.mockResolvedValue({ workId: "work-1", title: "버려진 초안", restored: true });
    mockedPermanent.mockResolvedValue({ workId: "work-1", deleted: true });
  });

  afterEach(() => {
    cleanup();
  });

  it("30일 정책 배너와 항목의 완전 삭제일·남은 일수를 보여준다", async () => {
    render(<StudioTeamTrashPanel />);
    expect(await screen.findByText("버려진 초안")).toBeTruthy();
    expect(screen.getByText(/30일 뒤 자동으로 완전히 삭제돼요/)).toBeTruthy();
    expect(screen.getByText(/30일 남았어요/)).toBeTruthy();
    expect(screen.getByText(/2026년 12월 31일/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "“버려진 초안” 완전 삭제" })).toBeTruthy();
  });

  it("복원 버튼은 서버 API를 부르고 목록을 다시 불러온다", async () => {
    render(<StudioTeamTrashPanel />);
    await screen.findByText("버려진 초안");
    fireEvent.click(screen.getByRole("button", { name: "복원" }));
    await waitFor(() => expect(mockedRestore).toHaveBeenCalledWith("work-1"));
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
  });

  it("완전 삭제는 두 번 눌러야 실행된다", async () => {
    render(<StudioTeamTrashPanel />);
    await screen.findByText("버려진 초안");
    const deleteButton = screen.getByRole("button", { name: "“버려진 초안” 완전 삭제" });
    fireEvent.click(deleteButton);
    expect(mockedPermanent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "“버려진 초안” 완전 삭제 확인" }));
    await waitFor(() => expect(mockedPermanent).toHaveBeenCalledWith("work-1"));
  });

  it("서버 휴지통이 비면 빈 상태를 보여준다", async () => {
    mockedList.mockResolvedValue({ items: [], retentionDays: 30 });
    render(<StudioTeamTrashPanel />);
    expect(await screen.findByText(/서버 휴지통이 비어 있어요/)).toBeTruthy();
  });

  it("불러오기에 실패하면 오류와 다시 시도를 보여준다", async () => {
    mockedList.mockRejectedValue(new Error("network down"));
    render(<StudioTeamTrashPanel />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(mockedList).toHaveBeenCalledTimes(2));
  });
});

// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecruitingPage } from "./RecruitingBoardPage";

import { collaborationClient } from "@/platform/collaboration-client";
import { readCollaborationOnboarding, saveCollaborationOnboarding } from "@/shared/lib/collaboration-onboarding";
import { useApp } from "@/shared/lib/store";

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { list: vi.fn(), applications: vi.fn(), applicationStatus: vi.fn() },
}));
vi.mock("@/shared/components/TeamAreaNavigation", () => ({ TeamAreaNavigation: () => <nav aria-label="team-area-mock" /> }));
vi.mock("./HiringWorkspacePage", () => ({ HiringWorkspacePage: () => <p>workspace-panel</p> }));

const client = vi.mocked(collaborationClient);
const app = (id: string, status: string, name: string) => ({ id, postId: "p1", userId: `u-${id}`, applicantName: name, status, createdAt: "2026-12-01T00:00:00Z", message: "", contact: "c", portfolioUrl: "" });

function renderAt(path = "/team/recruiting") {
  return render(<MemoryRouter initialEntries={[path]}><RecruitingPage /></MemoryRouter>);
}

describe("RecruitingBoardPage", () => {
  beforeEach(() => {
    useApp.setState({ userId: "owner-1" } as never);
    client.list.mockResolvedValue({ items: [{ id: "p1", title: "선화 보조" }], nextCursor: null, hasMore: false, canModerate: false } as never);
    client.applications.mockResolvedValue([app("a1", "submitted", "가람"), app("a2", "withdrawn", "나래")] as never);
    client.applicationStatus.mockResolvedValue(undefined as never);
  });
  afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); useApp.setState({ userId: null } as never); });

  it("lays out the five contract stages and locks withdrawn cards", async () => {
    renderAt();
    const column = await screen.findByRole("region", { name: "지원 철회" });
    for (const name of ["지원 접수", "협의 중", "합류 확정", "미선정"]) expect(screen.getByRole("region", { name })).toBeTruthy();
    expect(within(column).getByRole("button", { name: /^나래 ·/ }).getAttribute("aria-pressed")).toBeNull();
    expect(client.list).toHaveBeenCalledWith({ view: "mine" }, expect.anything());
  });

  it("moves a card with the keyboard and can undo it with the same save call", async () => {
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    expect(grip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    expect(screen.getByRole("region", { name: "협의 중" }).className).toContain("is-over");
    fireEvent.keyDown(grip, { key: " " });
    await waitFor(() => expect(client.applicationStatus).toHaveBeenCalledWith("p1", "a1", "shortlisted"));
    expect(within(screen.getByRole("region", { name: "협의 중" })).getByRole("button", { name: /^가람 ·/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(client.applicationStatus).toHaveBeenLastCalledWith("p1", "a1", "submitted"));
    expect(within(screen.getByRole("region", { name: "지원 접수" })).getByRole("button", { name: /^가람 ·/ })).toBeTruthy();
  });

  it("cancels a pick with Escape without saving", async () => {
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: "Escape" });
    expect(grip.getAttribute("aria-pressed")).toBe("false");
    expect(client.applicationStatus).not.toHaveBeenCalled();
  });

  it("puts the card back when the save fails", async () => {
    client.applicationStatus.mockRejectedValueOnce(new Error("no"));
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: " " });
    await screen.findByRole("alert");
    expect(within(screen.getByRole("region", { name: "지원 접수" })).getByRole("button", { name: /^가람 ·/ })).toBeTruthy();
  });

  it("asks guests to log in with one button and keeps old panels on ?panel=", async () => {
    useApp.setState({ userId: null } as never);
    renderAt();
    expect(screen.getByRole("button", { name: /로그인/ })).toBeTruthy();
    cleanup();
    renderAt("/team/recruiting?panel=resumes");
    expect(screen.getByText("workspace-panel")).toBeTruthy();
  });

  it.each(["?room=room-2", "?q=artist", "?blocked=blocked"])("preserves direct legacy room/filter links (%s)", (query) => {
    renderAt(`/team/recruiting${query}`);
    expect(screen.getByText("workspace-panel")).toBeTruthy();
    expect(client.list).not.toHaveBeenCalled();
  });

  it("alerts and can retry if all per-post application reads fail instead of claiming there are none", async () => {
    client.applications.mockRejectedValueOnce(new Error("post unavailable"));
    renderAt();
    expect((await screen.findByRole("alert")).textContent).toContain("일부 지원서를 표시하지 못했어요.");
    expect(screen.queryByText("아직 받은 지원이 없어요")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(await screen.findByRole("button", { name: /^가람 ·/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retains successful post cards and visibly labels a partial result", async () => {
    client.list.mockResolvedValueOnce({ items: [{ id: "p1", title: "선화 보조" }, { id: "p2", title: "채색" }], nextCursor: null, hasMore: false, canModerate: false } as never);
    client.applications.mockResolvedValueOnce([app("a1", "submitted", "가람")] as never);
    client.applications.mockRejectedValueOnce(new Error("one post denied"));
    renderAt();
    expect(await screen.findByRole("button", { name: /^가람 ·/ })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("일부 지원서를 표시하지 못했어요.");
  });

  it("blocks overlapping card moves and undo until save completes; rollback applies to one save", async () => {
    let rejectMove: (error: Error) => void = () => {};
    client.applicationStatus.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectMove = reject; }));
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: " " });
    const pendingGrip = within(screen.getByRole("region", { name: "협의 중" })).getByRole("button", { name: /^가람 ·/ });
    expect(pendingGrip.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    fireEvent.keyDown(pendingGrip, { key: " " });
    fireEvent.keyDown(pendingGrip, { key: "ArrowRight" });
    fireEvent.keyDown(pendingGrip, { key: " " });
    expect(client.applicationStatus).toHaveBeenCalledTimes(1);
    await act(async () => { rejectMove(new Error("no save")); });
    expect(within(screen.getByRole("region", { name: "지원 접수" })).getByRole("button", { name: /^가람 ·/ })).toBeTruthy();
  });

  it("clears only the confirmed selected application's onboarding handoff on Undo", async () => {
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: " " });
    const button = await screen.findByRole("button", { name: "되돌리기" });
    expect(readCollaborationOnboarding(sessionStorage)?.applicationId).toBe("a1");
    client.applicationStatus.mockRejectedValueOnce(new Error("can't undo yet"));
    fireEvent.click(button);
    await screen.findByRole("alert");
    expect(readCollaborationOnboarding(sessionStorage)?.applicationId).toBe("a1");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(readCollaborationOnboarding(sessionStorage)).toBeNull());
    expect(client.applicationStatus).toHaveBeenLastCalledWith("p1", "a1", "submitted");
  });

  it("does not clear a different existing handoff when moving away from selected", async () => {
    client.applications.mockResolvedValueOnce([app("a1", "selected", "가람")] as never);
    saveCollaborationOnboarding(sessionStorage, { postId: "p2", applicationId: "a2", candidateUserId: "u-a2", candidateName: "다른 지원자", candidateContact: "contact" });
    renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowLeft" });
    fireEvent.keyDown(grip, { key: " " });
    await screen.findByRole("button", { name: "되돌리기" });
    expect(readCollaborationOnboarding(sessionStorage)?.applicationId).toBe("a2");
  });

  it("clears the pending card settle timer when unmounting right after a move", async () => {
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const setSpy = vi.spyOn(window, "setTimeout");
    const { unmount } = renderAt();
    const grip = await screen.findByRole("button", { name: /^가람 ·/ });
    setSpy.mockClear();
    clearSpy.mockClear();
    fireEvent.keyDown(grip, { key: " " });
    fireEvent.keyDown(grip, { key: "ArrowRight" });
    fireEvent.keyDown(grip, { key: " " });
    const settleCalls = setSpy.mock.calls.flatMap((call, idx) => (call[1] === 260 ? [setSpy.mock.results[idx]?.value] : []));
    expect(settleCalls).toHaveLength(1);
    const settleTimerId = settleCalls[0];
    unmount();
    expect(clearSpy).toHaveBeenCalledWith(settleTimerId);
  });
});

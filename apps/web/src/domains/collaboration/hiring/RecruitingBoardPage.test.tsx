// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecruitingPage } from "./RecruitingBoardPage";

import { collaborationClient } from "@/platform/collaboration-client";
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
  afterEach(() => { cleanup(); vi.clearAllMocks(); useApp.setState({ userId: null } as never); });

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
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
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
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollaborationBoardPage } from "./CollaborationBoardPage";

import type { CollaborationList } from "../../../../../packages/core/src/collaboration";

const list = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<CollaborationList>>());

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { list, save: vi.fn(async () => undefined) },
}));

function renderBoard() {
  return render(
    <MemoryRouter initialEntries={["/collaborate"]}>
      <CollaborationBoardPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  list.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("구인·의뢰 게시판 상태", () => {
  it("목록을 못 불러오면 막다른 안내 대신 재시도와 작성 예시를 함께 보여 준다", async () => {
    list.mockRejectedValueOnce(new Error("offline"));
    list.mockResolvedValueOnce({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "공고 목록을 지금 불러올 수 없어요" })).toBeTruthy();
    const templateHrefs = within(alert).getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href): href is string => typeof href === "string" && href.startsWith("/collaborate/new"));
    expect(templateHrefs).toEqual([
      "/collaborate/new?template=ink",
      "/collaborate/new?template=background",
      "/collaborate/new?template=team",
    ]);

    fireEvent.click(within(alert).getByRole("button", { name: "다시 불러오기" }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("공고가 없으면 첫 공고 작성과 작성 예시 링크를 안내한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "첫 공고 작성하기" }).getAttribute("href")).toBe("/collaborate/new");
    expect(screen.getByRole("link", { name: "배경 작업 의뢰" }).getAttribute("href")).toBe("/collaborate/new?template=background");
  });

  it("사람을 찾는 곳에서 제작 관리로 이어지는 동선을 제공한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "제작 관리" }).getAttribute("href")).toBe("/production");
  });

  it("첫 화면에 노출된 웹툰 공정별 어시스턴트·파트너 원클릭 필터 칩으로 분야별 공고를 즉시 필터링한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    const chipGroup = screen.getByRole("group", { name: "웹툰 공정별 어시스턴트·파트너 원클릭 필터" });
    expect(chipGroup).toBeTruthy();
    expect(screen.getByText("팀원 모집·협업")).toBeTruthy();
    const vcsBar = screen.getByTestId("collaborate-rea-interactive-vcs-sla-bar");
    expect(vcsBar.closest("details")?.querySelector("summary")?.textContent).toContain("협업 버전·검수 방식 안내");
    expect(Boolean(chipGroup.compareDocumentPosition(vcsBar) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(vcsBar.textContent).not.toMatch(/Anchorpoint|Perforce|Diversion|Unity VCS|Magma|SyncSketch|Ziflow/iu);
    fireEvent.click(screen.getByTestId("collaborate-rea-vcs-diversion-branch"));
    expect(screen.getByTestId("collaborate-rea-active-vcs-summary").textContent).toContain(
      "구성 미리보기: 작업자별 스냅샷 분기·병합",
    );
    expect(screen.getByTestId("collaborate-rea-active-vcs-summary").textContent).toContain("실제 편집 권한은 프로젝트의 계정·직군·공정 정책을 따라요.");

    fireEvent.click(within(chipGroup).getByRole("button", { name: "선화·펜선" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "ink" }, expect.any(AbortSignal)));

    fireEvent.click(within(chipGroup).getByRole("button", { name: "3D·배경" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "background" }, expect.any(AbortSignal)));

    fireEvent.click(within(chipGroup).getByRole("button", { name: "전체" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({}, expect.any(AbortSignal)));
  });

  it("?view=plaza 또는 #plaza 진입 시 로그인 없이 실시간 글로벌 소싱 광장을 즉시 열고 활성화한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    render(
      <MemoryRouter initialEntries={["/collaborate?view=plaza"]}>
        <CollaborationBoardPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("collab-plaza-focus-banner")).toBeTruthy();
    expect(screen.getByTestId("collab-view-tab-plaza").getAttribute("aria-pressed")).toBe("true");
    const plazaDetails = screen.getByTestId("collab-suite-disclosure-recruitment-plaza") as HTMLDetailsElement;
    expect(plazaDetails.open).toBe(true);
    expect(screen.getByTestId("plaza-spatial-floor-canvas")).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledWith({}, expect.any(AbortSignal)));
  });
});


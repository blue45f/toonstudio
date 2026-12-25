// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getStudioTeam,
  getStudioTeamActivity,
  getStudioTeamInvitations,
  inviteStudioTeamMember,
  removeStudioTeamMember,
  respondToStudioTeamInvitation,
  updateStudioTeamMemberRole,
  type StudioTeamSnapshot,
} from "../workspace/team-client";
import { StudioTeamPanel, type StudioTeamPanelProps } from "../StudioTeamPanel";

import StudioShareAndInviteDialog from "./StudioShareAndInviteDialog";

vi.mock("../workspace/team-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../workspace/team-client")>(),
  getStudioTeam: vi.fn(),
  getStudioTeamActivity: vi.fn(),
  getStudioTeamInvitations: vi.fn(),
  inviteStudioTeamMember: vi.fn(),
  removeStudioTeamMember: vi.fn(),
  respondToStudioTeamInvitation: vi.fn(),
  updateStudioTeamMemberRole: vi.fn(),
}));
vi.mock("../live/StudioLiveCollaborationPanel", () => ({ StudioLiveCollaborationPanel: () => null }));
vi.mock("../StudioSharedWorksPanel", () => ({ StudioSharedWorksPanel: () => null }));

function teamSnapshot(role: "owner" | "viewer" = "owner"): StudioTeamSnapshot {
  const manageMembers = role === "owner";
  return {
    workId: "current-work",
    viewer: {
      userId: "current-account",
      role,
      status: "active",
      capabilities: { view: true, comment: manageMembers, edit: manageMembers, manageMembers, respondInvite: false },
    },
    members: [{ userId: "current-account", name: "실제 서버 응답 팀원", image: "", role, status: "active", isOwner: manageMembers }],
  };
}

type TeamContext = Pick<StudioTeamPanelProps, "loggedIn" | "authScopeKey" | "workId">;
type ShareWorkflowContext = Partial<TeamContext> & { triggerLabel?: string };

function ShareWorkflow({
  loggedIn = false,
  authScopeKey = null,
  workId = null,
  triggerLabel = "공유 시작",
  steps,
  restoreFocus,
}: ShareWorkflowContext & { steps: string[]; restoreFocus: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [shareOpen, setShareOpen] = useState(true);
  const [teamOpen, setTeamOpen] = useState(false);
  return (
    <MemoryRouter initialEntries={["/studio"]}>
      <button ref={trigger} type="button" onClick={() => setShareOpen(true)}>{triggerLabel}</button>
      {shareOpen ? (
        <StudioShareAndInviteDialog
          documentTitle="현재 작업 원고"
          openCommentCount={3}
          returnFocus={() => { restoreFocus(); return trigger.current; }}
          onClose={() => { steps.push("close"); setShareOpen(false); }}
          onOpenTeamPanel={() => { steps.push("team"); setTeamOpen(true); }}
          onOpenComments={() => steps.push("comments")}
          onOpenExport={() => steps.push("export")}
        />
      ) : null}
      {teamOpen ? (
        <StudioTeamPanel
          open
          loggedIn={loggedIn}
          authScopeKey={authScopeKey}
          workId={workId}
          onClose={() => setTeamOpen(false)}
        />
      ) : null}
    </MemoryRouter>
  );
}

function renderWorkflow(context: ShareWorkflowContext = {}) {
  const steps: string[] = [];
  const restoreFocus = vi.fn();
  return { ...render(<ShareWorkflow {...context} steps={steps} restoreFocus={restoreFocus} />), steps, restoreFocus };
}

function openTeamPanel() {
  fireEvent.click(screen.getByRole("button", { name: "팀원과 권한 관리" }));
}

function expectNoMembershipWrites() {
  expect(inviteStudioTeamMember).not.toHaveBeenCalled();
  expect(removeStudioTeamMember).not.toHaveBeenCalled();
  expect(updateStudioTeamMemberRole).not.toHaveBeenCalled();
  expect(respondToStudioTeamInvitation).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getStudioTeam).mockResolvedValue(teamSnapshot());
  vi.mocked(getStudioTeamActivity).mockResolvedValue([]);
  vi.mocked(getStudioTeamInvitations).mockResolvedValue([]);
});
afterEach(cleanup);

describe("원고 공유창에서 실제 팀 작업 공간으로 진입", () => {
  it("데모 링크·초대 폼·참여자·성공 표시 없이 실제 작업 진입만 제공한다", () => {
    renderWorkflow();
    const dialog = screen.getByTestId("studio-share-invite-dialog");
    expect(within(dialog).getByText("현재 작업 원고")).toBeTruthy();
    expect(within(dialog).getByText("현재 열린 댓글 3건")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "협업 관제실" }).getAttribute("href")).toBe("/production");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).queryByRole("radiogroup")).toBeNull();
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(within(dialog).queryByTestId("studio-share-copy-team-link")).toBeNull();
    expect(within(dialog).queryByTestId("studio-share-send-invite")).toBeNull();
    expect(dialog.textContent).not.toMatch(/@minseo|@hyunwoo|워터마크|무로그인|복사됨/);
    expect(getStudioTeam).not.toHaveBeenCalled();
    expectNoMembershipWrites();
  });

  it.each([
    { triggerLabel: "공유 시작", closeWith: "button" },
    { triggerLabel: "더보기 · 도구와 도움말", closeWith: "escape" },
  ])("$triggerLabel에서 팀 패널에 초점을 넘기고 닫으면 원래 트리거로 돌아온다", async ({ triggerLabel, closeWith }) => {
    const { steps, restoreFocus } = renderWorkflow({ triggerLabel });
    const trigger = screen.getByRole("button", { name: triggerLabel });
    openTeamPanel();
    expect(steps).toEqual(["close", "team"]);
    expect(screen.queryByTestId("studio-share-invite-dialog")).toBeNull();
    const teamPanel = screen.getByTestId("studio-team-panel");
    expect(within(teamPanel).getByText("로그인이 필요해요")).toBeTruthy();
    const close = screen.getByRole("button", { name: "팀 작업 공간 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    expect(restoreFocus).toHaveBeenCalledTimes(1);

    // jsdom에는 레이아웃이 없으므로 실제 표시된 팀 패널 버튼의 가시성만 제공한다.
    for (const button of within(teamPanel).getAllByRole("button")) {
      Object.defineProperty(button, "offsetParent", { configurable: true, get: () => teamPanel });
    }
    const people = within(teamPanel).getByRole("button", { name: "사람·권한" });
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(people);
    fireEvent.keyDown(people, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    expect(teamPanel.contains(document.activeElement)).toBe(true);

    if (closeWith === "escape") fireEvent.keyDown(close, { key: "Escape" });
    else fireEvent.click(close);
    expect(screen.queryByTestId("studio-team-panel")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(restoreFocus).toHaveBeenCalledTimes(1);
    expect(getStudioTeam).not.toHaveBeenCalled();
    expect(getStudioTeamInvitations).not.toHaveBeenCalled();
    expectNoMembershipWrites();
  });

  it("미저장 원고는 기존 저장 안내와 초대함으로 연결하고 팀원을 자동 초대하지 않는다", async () => {
    renderWorkflow({ loggedIn: true, authScopeKey: "current-account" });
    openTeamPanel();
    expect(await screen.findByText("작품을 먼저 저장해 주세요")).toBeTruthy();
    await waitFor(() => expect(getStudioTeamInvitations).toHaveBeenCalledWith(20, expect.any(AbortSignal)));
    expect(screen.queryByLabelText("이름, 이메일 또는 사용자 ID")).toBeNull();
    expect(getStudioTeam).not.toHaveBeenCalled();
    expectNoMembershipWrites();
  });

  it("현재 계정과 원고의 서버 팀 상태를 읽고 열람자에게 초대·권한 변경을 제공하지 않는다", async () => {
    vi.mocked(getStudioTeam).mockResolvedValue(teamSnapshot("viewer"));
    renderWorkflow({ loggedIn: true, authScopeKey: "current-account", workId: "current-work" });
    openTeamPanel();
    expect(await screen.findByText("소유자와 내 정보")).toBeTruthy();
    expect(screen.getByText("실제 서버 응답 팀원")).toBeTruthy();
    expect(getStudioTeam).toHaveBeenCalledWith("current-work", expect.any(AbortSignal));
    expect(screen.queryByLabelText("이름, 이메일 또는 사용자 ID")).toBeNull();
    expect(screen.queryByRole("button", { name: /^초대$/ })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expectNoMembershipWrites();
  });

  it("팀 조회 실패는 기존 오류와 다시 시도를 보여주고 참여자나 성공 상태를 만들지 않는다", async () => {
    vi.mocked(getStudioTeam).mockRejectedValue(new Error("연결을 확인해 주세요."));
    renderWorkflow({ loggedIn: true, authScopeKey: "current-account", workId: "current-work" });
    openTeamPanel();
    expect(await screen.findByText("팀 정보를 열지 못했어요")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("연결을 확인해 주세요.");
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
    expect(screen.queryByText("실제 서버 응답 팀원")).toBeNull();
    expect(screen.queryByLabelText("이름, 이메일 또는 사용자 ID")).toBeNull();
    expectNoMembershipWrites();
  });

  it("실제 관리 패널의 초대 요청이 실패하면 입력을 보존하고 성공을 표시하지 않는다", async () => {
    vi.mocked(inviteStudioTeamMember).mockRejectedValue(new Error("초대 요청을 처리하지 못했어요."));
    renderWorkflow({ loggedIn: true, authScopeKey: "current-account", workId: "current-work" });
    openTeamPanel();
    const input = await screen.findByLabelText("이름, 이메일 또는 사용자 ID");
    expectNoMembershipWrites();
    fireEvent.change(input, { target: { value: "fixture-account" } });
    fireEvent.click(screen.getByRole("button", { name: /^초대$/ }));
    expect(await screen.findByText("초대 요청을 처리하지 못했어요.")).toBeTruthy();
    expect(inviteStudioTeamMember).toHaveBeenCalledWith("current-work", { userId: "fixture-account", role: "editor" });
    expect((input as HTMLInputElement).value).toBe("fixture-account");
    expect(screen.queryByText("팀 초대를 보냈어요.")).toBeNull();
    expect(screen.queryByText("fixture-account")).toBeNull();
  });

  it.each(["close", "escape", "backdrop"] as const)("%s 취소는 팀 패널을 열지 않고 원래 공유 버튼으로 초점을 돌린다", async (method) => {
    const { steps, restoreFocus } = renderWorkflow();
    const dialog = screen.getByTestId("studio-share-invite-dialog");
    if (method === "escape") fireEvent.keyDown(dialog, { key: "Escape" });
    else if (method === "backdrop") {
      const backdrop = dialog.parentElement;
      if (!backdrop) throw new Error("공유창 배경이 없습니다.");
      fireEvent.pointerDown(backdrop);
    } else fireEvent.click(screen.getByRole("button", { name: "공유·초대 창 닫기" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "공유 시작" })));
    expect(steps).toEqual(["close"]);
    expect(restoreFocus).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("studio-team-panel")).toBeNull();
    expectNoMembershipWrites();
  });

  it.each([["핀 댓글 열기", "comments"], ["출고 규격 열기", "export"]])("%s도 공유창을 먼저 닫은 뒤 기존 작업 경로를 연다", (label, destination) => {
    const { steps, restoreFocus } = renderWorkflow();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(steps).toEqual(["close", destination]);
    expect(screen.queryByTestId("studio-share-invite-dialog")).toBeNull();
    expect(restoreFocus).not.toHaveBeenCalled();
    expectNoMembershipWrites();
  });

  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const nextClose = vi.fn();
    const firstReturnFocus = vi.fn(() => null);
    const nextReturnFocus = vi.fn(() => null);
    const view = (onClose: () => void, returnFocus: () => HTMLElement | null) => (
      <MemoryRouter>
        <StudioShareAndInviteDialog
          documentTitle="현재 작업 원고"
          openCommentCount={3}
          returnFocus={() => returnFocus()}
          onClose={() => onClose()}
          onOpenTeamPanel={vi.fn()}
          onOpenComments={vi.fn()}
          onOpenExport={vi.fn()}
        />
      </MemoryRouter>
    );
    const { rerender } = render(view(firstClose, firstReturnFocus));
    const opened = screen.getByRole("button", { name: "공유·초대 창 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(opened));

    const control = screen.getByTestId("studio-share-open-team-panel");
    control.focus();
    expect(document.activeElement).toBe(control);
    rerender(view(nextClose, nextReturnFocus));
    await act(async () => {
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
    });
    expect(document.activeElement).toBe(control);

    fireEvent.keyDown(control, { key: "Escape" });
    expect(nextClose).toHaveBeenCalledTimes(1);
    expect(firstClose).not.toHaveBeenCalled();
    await waitFor(() => expect(nextReturnFocus).toHaveBeenCalledTimes(1));
    expect(firstReturnFocus).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { initialOperationPolicy, resolveOperationPolicy } from "@toonstudio/contracts/operation-policy";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FREE_USAGE_POLICY } from "@toonstudio/contracts/production-workspace";
import { TeamWorkspacePage } from "./TeamWorkspacePage";
import { TeamWorkspaceJoinPage } from "./TeamWorkspaceJoinPage";
import { saveCollaborationOnboarding } from "@/shared/lib/collaboration-onboarding";
import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const mocks = vi.hoisted(() => ({ userId: "owner" as string | null,
  list: vi.fn(), detail: vi.fn(), usage: vi.fn(), create: vi.fn(), command: vi.fn(), accept: vi.fn(), preview: vi.fn(), projects: vi.fn(), operation: vi.fn(), projectInvite: vi.fn(), team: vi.fn() }));
vi.mock("@/shared/lib/store", () => ({ useApp: () => mocks.userId }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_error: unknown, fallback: string) => fallback }));
vi.mock("./team-workspace-api", () => ({ getEffectiveOperationPolicy: mocks.operation, listTeamWorkspaces: mocks.list, getTeamWorkspace: mocks.detail,
  getTeamUsage: mocks.usage, createTeamWorkspace: mocks.create, commandTeamWorkspace: mocks.command, acceptTeamInvite: mocks.accept, previewTeamInvite: mocks.preview }));
vi.mock("./production-dashboard-api", () => ({ listProductionProjects: mocks.projects }));
vi.mock("../workspace/team-client", () => ({ inviteStudioTeamMember: mocks.projectInvite, getStudioTeam: mocks.team }));
const workspace = { id: "team-a", name: "비공개 검수 팀", ownerUserId: "owner", role: "owner", revision: 3,
  createdAt: "2026-09-22T00:00:00Z", projectCount: 1, memberCount: 1, pendingInvites: 0 };
function App({ path = "/production/workspaces" }: { path?: string }) {
  return <MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/production/workspaces" element={<TeamWorkspacePage />} />
    <Route path="/production/workspaces/join" element={<TeamWorkspaceJoinPage />} />
    <Route path="/production/workspaces/:workspaceId" element={<TeamWorkspacePage />} />
    <Route path="/team/people" element={<TeamWorkspacePage />} />
    <Route path="/team/people/join" element={<TeamWorkspaceJoinPage />} />
    <Route path="/team/people/:workspaceId" element={<TeamWorkspacePage />} />
    <Route path="/studio/p/:projectId/space" element={<p>project-space-destination</p>} />
    <Route path="/team" element={<p>team-lobby-destination</p>} />
    <Route path="/collaborate/workspace" element={<p>interview-waiting-destination</p>} />
    <Route path="/team/recruiting" element={<p>interview-waiting-destination</p>} />
  </Routes></MemoryRouter>;
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.userId = "owner"; sessionStorage.clear(); localStorage.clear(); setStudioUiExperienceLevel("simple");
  mocks.operation.mockResolvedValue(resolveOperationPolicy({ revision: 0, draft: initialOperationPolicy(), updatedAt: "2026-09-22T00:00:00Z" }, null, new Date()));
  mocks.list.mockResolvedValue({ workspaces: [workspace] });
  mocks.detail.mockResolvedValue({ workspace, projects: [{ id: "project-a", workId: "work-a", title: "검수 원고" }],
    members: [{ userId: "owner", displayName: "소유자", role: "owner", joinedAt: workspace.createdAt }], invites: [] });
  mocks.usage.mockResolvedValue({ policy: FREE_USAGE_POLICY, workspaceId: workspace.id, operationMode: "free", policyRevision: 0,
    counters: { ownedWorkspaces: 1, projects: 1, members: 1, pendingInvites: 0 },
    originalStorage: { status: "not-instrumented", usedBytes: null }, externalAiEnabled: false,
    meteredProvidersEnabled: false, nextDailyResetAt: "2026-09-22T15:00:00Z" });
  mocks.projects.mockResolvedValue({ projects: [] });
  mocks.team.mockImplementation(async (workId: string) => ({ workId,
    viewer: { userId: "owner", role: "owner", status: "active", capabilities: { view: true, comment: true, edit: true, manageMembers: true, respondInvite: false } },
    members: [{ userId: "owner", name: "소유자", image: "", role: "owner", status: "active", isOwner: true }] }));
  // 이 스위트는 조각 취급 자체를 검증한다 — 미리보기는 기본적으로 닿지 않는 상태로 둔다.
  mocks.preview.mockRejectedValue(new Error("미리보기를 사용할 수 없습니다."));
});
afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); setStudioUiExperienceLevel("simple"); window.history.replaceState({}, "", "/"); useI18n.getState().setLang("ko"); });
describe("free team workspace UI", () => {
  it("does not fetch private team data when signed out", () => {
    mocks.userId = null; render(<App />);
    expect(screen.getByRole("heading", { name: "로그인하면 팀을 만들 수 있어요" })).toBeTruthy();
    // 로그인 전에도 역할을 사람의 말로 설명하고 초대 코드·샘플로 이어 준다.
    expect(screen.getByRole("heading", { name: "역할별로 할 수 있는 일" })).toBeTruthy();
    expect(screen.getByText("팀 소속만으로는 원고를 열 수 없어요")).toBeTruthy();
    openMore();
    expect(screen.getByRole("menuitem", { name: "초대 코드로 참여" }).getAttribute("href")).toBe("/team/people/join");
    expect(screen.getByRole("menuitem", { name: "샘플 팀 권한 둘러보기" }).getAttribute("href")).toBe("/production/projects/sample-project/settings");
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("creates a real team through the API without a checkout step", async () => {
    mocks.create.mockResolvedValue({ workspaceId: "team-a", revision: 0 });
    render(<App />); await screen.findByText("비공개 검수 팀");
    fireEvent.change(screen.getByLabelText("새 워크스페이스 이름"), { target: { value: "새 작업 팀" } });
    fireEvent.click(screen.getByRole("button", { name: "워크스페이스 만들기" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("새 작업 팀"));
    // 생성 후 상세 화면의 사용량 카드까지 비동기 로드가 이어지므로 기본 1초보다 여유를 둔다.
    await screen.findByRole("heading", { name: "사용량과 공통 이용 한도" }, { timeout: 10_000 });
    expect(screen.queryByText("Pro 업그레이드")).toBeNull();
    expect(screen.getByText(/측정하지 않은 사용량을 0으로 표시하지/)).toBeTruthy();
  });
  it("shows workspace-card skeletons in the list while the first load is pending", async () => {
    let resolveList!: (value: unknown) => void;
    mocks.list.mockImplementation(() => new Promise((resolve) => { resolveList = resolve; }));
    render(<App />);
    // 로딩 안내는 status 문구가 맡고, 목록 자리에는 실제 카드와 같은 크기의 스켈레톤이 앉는다.
    expect(screen.getByRole("status").textContent).toContain("워크스페이스를 불러오는 중이에요.");
    expect(screen.getAllByTestId("workspace-list-skeleton-card")).toHaveLength(2);
    expect(screen.queryByText(/아직 참여한 팀이 없어요/)).toBeNull();
    resolveList({ workspaces: [workspace] });
    await screen.findByText("비공개 검수 팀");
    expect(screen.queryByTestId("workspace-list-skeleton-card")).toBeNull();
  });
  it("shows detail-card skeletons while a workspace detail is pending", async () => {
    let resolveDetail!: (value: unknown) => void;
    mocks.detail.mockImplementation(() => new Promise((resolve) => { resolveDetail = resolve; }));
    render(<App path="/production/workspaces/team-a" />);
    expect(screen.getByTestId("workspace-detail-skeleton")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "구성원 초대" })).toBeNull();
    // 상세 조회는 목록·정책 조회가 끝난 뒤에 시작되므로 호출 시점까지 기다린다.
    await waitFor(() => expect(mocks.detail).toHaveBeenCalledWith("team-a"));
    resolveDetail({ workspace, projects: [{ id: "project-a", workId: "work-a", title: "검수 원고" }],
      members: [{ userId: "owner", displayName: "소유자", role: "owner", joinedAt: workspace.createdAt }], invites: [] });
    await screen.findByRole("heading", { name: "구성원 초대" });
    expect(screen.queryByTestId("workspace-detail-skeleton")).toBeNull();
  });
  it("passes a pinned revision on invite and accurately says email was not sent", async () => {
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "artist@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "artist@example.test", role: "member" }));
    await screen.findByText(/이메일은 보내지 않았어요/);
    const value = (screen.getByLabelText("새 초대 링크") as HTMLInputElement).value;
    expect(value).toContain("#invite=");
    expect(value).toContain("entry=team-lobby");
  });
  it("prefills the real workspace invite from a least-privileged production role preset", async () => {
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    render(<App path="/production/workspaces/team-a?rolePreset=external-reviewer" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    expect(screen.getByRole("button", { name: "외부 검토자" }).getAttribute("aria-pressed")).toBe("true");
    // C-7: 외부 검토자 프리셋은 게스트(링크) 티어로 매핑되고, 서버에는 워크스페이스 역할 "guest"로 전송된다.
    expect((screen.getByLabelText("초대 역할") as HTMLSelectElement).value).toBe("guest-link");
    expect(screen.getByText(/원본 다운로드/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "reviewer@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "reviewer@example.test", role: "guest" }));
  });
  it("offers six role tiers and maps editor/commenter/viewer to the member server role", async () => {
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    const select = screen.getByLabelText("초대 역할") as HTMLSelectElement;
    const options = [...select.options].map((option) => option.value);
    expect(options).toEqual(expect.arrayContaining(["admin", "editor", "commenter", "viewer", "guest-link"]));
    // 검수자(코멘트만) 티어는 워크스페이스 서버에 member 로 등록된다.
    fireEvent.change(select, { target: { value: "commenter" } });
    expect(screen.getByText(/워크스페이스 서버에 '구성원' 역할로 등록돼요/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "reviewer@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "reviewer@example.test", role: "member" }));
    expect(mocks.projectInvite).not.toHaveBeenCalled();
  });
  it("invites project access together with the team invite using the tier's project role", async () => {
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    mocks.projectInvite.mockResolvedValue(undefined);
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "artist@example.test" } });
    fireEvent.change(screen.getByLabelText("초대 역할"), { target: { value: "viewer" } });
    fireEvent.change(screen.getByLabelText("작품 권한 함께 부여(선택)"), { target: { value: "work-a" } });
    // 티어 기본값(viewer)이 작품 역할에 미리 채워진다.
    expect((screen.getByLabelText("작품 역할(작품 서버에서 적용)") as HTMLSelectElement).value).toBe("viewer");
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "artist@example.test", role: "member" }));
    await waitFor(() => expect(mocks.projectInvite).toHaveBeenCalledWith("work-a", { identity: "artist@example.test", role: "viewer" }));
    await screen.findByText(/팀 초대와 작품 권한 초대를 함께 만들었어요/);
  });
  it("reports partial success when the team invite succeeds but the project invite fails", async () => {
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    mocks.projectInvite.mockRejectedValue(new Error("project invite failed"));
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "artist@example.test" } });
    fireEvent.change(screen.getByLabelText("작품 권한 함께 부여(선택)"), { target: { value: "work-a" } });
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "artist@example.test", role: "member" }));
    await screen.findByText(/팀 초대는 만들었지만 작품 권한 초대는 보내지 못했어요/);
  });
  it("adds a project-space hint without changing the authoritative invite command", async () => {    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });
    fireEvent.change(screen.getByLabelText("초대받을 이메일"), { target: { value: "artist@example.test" } });
    fireEvent.change(screen.getByLabelText("수락 후 입장 안내"), { target: { value: "project-space" } });
    fireEvent.change(screen.getByLabelText("입장할 프로젝트"), { target: { value: "work-a" } });
    fireEvent.click(screen.getByRole("button", { name: "초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, { type: "invite", email: "artist@example.test", role: "member" }));
    const value = (await screen.findByLabelText("새 초대 링크") as HTMLInputElement).value;
    expect(value).toContain("entry=project-space");
    expect(value).toContain("project=work-a");
  });
  it("continues a selected applicant through team invite, project access, and first task", async () => {
    saveCollaborationOnboarding(sessionStorage, {
      postId: "post-a",
      applicationId: "application-a",
      candidateUserId: "candidate-a",
      candidateName: "지원자",
      candidateContact: "candidate@example.test",
    });
    mocks.command.mockResolvedValue({ workspaceId: "team-a", revision: 4, invitationId: "invite-a", token: "a".repeat(43), delivery: "manual-link" });
    mocks.projectInvite.mockResolvedValue({});

    render(<App path="/team/people/team-a?onboard=application-a" />);

    await screen.findByRole("heading", { name: "지원자 님 프로젝트 합류" });
    expect((screen.getByLabelText("초대 이메일") as HTMLInputElement).value).toBe("candidate@example.test");
    expect((screen.getByLabelText("대상 작품") as HTMLSelectElement).value).toBe("work-a");
    expect((screen.getByLabelText("작품 권한") as HTMLSelectElement).value).toBe("editor");

    fireEvent.click(screen.getByRole("button", { name: "1. 팀 초대 링크 만들기" }));
    await waitFor(() => expect(mocks.command).toHaveBeenCalledWith("team-a", 3, {
      type: "invite",
      email: "candidate@example.test",
      role: "member",
    }));
    const invitation = (await screen.findByLabelText("새 초대 링크") as HTMLInputElement).value;
    expect(invitation).toContain("/team/people/join#invite=");
    expect(invitation).toContain("entry=project-space");

    fireEvent.click(screen.getByRole("button", { name: "2. 작품 권한 초대" }));
    await waitFor(() => expect(mocks.projectInvite).toHaveBeenCalledWith("work-a", {
      identity: "candidate-a",
      role: "editor",
    }));
    expect(await screen.findByRole("button", { name: "2. 작품 권한 초대 완료" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "3. 첫 작업 배정" }).getAttribute("href"))
      .toBe("/production/projects/project-a/production");
  });

  it("shows each member's per-project access next to their team membership", async () => {
    mocks.detail.mockResolvedValue({ workspace, projects: [{ id: "project-a", workId: "work-a", title: "검수 원고" }],
      members: [{ userId: "owner", displayName: "소유자", role: "owner", joinedAt: workspace.createdAt },
        { userId: "guest-1", displayName: "외주 채색", role: "guest", joinedAt: workspace.createdAt }], invites: [] });
    mocks.team.mockImplementation(async (workId: string) => ({ workId,
      viewer: { userId: "owner", role: "owner", status: "active", capabilities: { view: true, comment: true, edit: true, manageMembers: true, respondInvite: false } },
      members: [{ userId: "owner", name: "소유자", image: "", role: "owner", status: "active", isOwner: true },
        { userId: "guest-1", name: "외주 채색", image: "", role: "editor", status: "active", isOwner: false }] }));
    render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "구성원별 작품 접근 범위" });
    await waitFor(() => expect(mocks.team).toHaveBeenCalledWith("work-a", expect.anything()));
    const rows = await screen.findAllByTestId("member-work-access-row");
    expect(rows).toHaveLength(2);
    // 팀 소속(게스트)과 작품 권한(편집자·접근 중)이 한 행 안에서 구분되어 보인다.
    expect(rows[1].textContent).toContain("팀 소속: 게스트");
    expect(rows[1].textContent).toContain("작품 접근 1/1개");
    expect(rows[1].textContent).toContain("작품 권한: 편집자");
    expect(rows[1].textContent).toContain("접근 중");
    expect(rows[0].textContent).toContain("작품 권한: 작품 소유자");
  });
  it("does not render private team state after switching to signed out", async () => {
    const view = render(<App path="/production/workspaces/team-a" />);
    await screen.findByRole("heading", { name: "비공개 검수 팀" });
    mocks.userId = null; view.rerender(<App path="/production/workspaces/team-a" />);
    expect(screen.queryByText("비공개 검수 팀")).toBeNull();
    expect(screen.queryByText("검수 원고")).toBeNull();
  });
  it("removes an invitation fragment before accepting and never puts it in a query", async () => {
    window.history.replaceState({}, "", `/production/workspaces/join#invite=${"b".repeat(43)}`);
    mocks.accept.mockResolvedValue({ workspaceId: "team-a", revision: 4 });
    render(<App path="/production/workspaces/join" />);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(window.location.search).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "초대 수락하기" }));
    await waitFor(() => expect(mocks.accept).toHaveBeenCalledWith("b".repeat(43)));
    await screen.findByText("team-lobby-destination");
  });

  it("does not show the local-only workload simulator, competitor names or unverified lead-time numbers", () => {
    mocks.userId = null;
    const view = render(<App />);
    // 아무 데이터에도 연결되지 않은 모의 토글과 근거 없는 수치(18h·1.5화·28%)를 걷었다.
    expect(screen.queryByTestId("team-workspace-rea-bottleneck-bar")).toBeNull();
    const text = view.container.textContent ?? "";
    for (const name of ["Linear Cycles", "Asana", "Kitsu", "ShotGrid", "시뮬레이터", "18h", "28%"]) {
      expect(text).not.toContain(name);
    }
    expect(screen.getByRole("heading", { name: "사람·권한 관리" })).toBeTruthy();
  });

  it("keeps the signed-out team page free of Hangul in English", () => {
    useI18n.getState().setLang("en");
    mocks.userId = null;
    const view = render(<App />);
    expect(screen.getByRole("heading", { name: "People & access" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    // 협업 영역 탭(TeamAreaNavigation)은 공용 셸 몫이라 이 화면 본문만 본다.
    const nav = view.container.querySelector('nav[aria-label="협업 영역"]');
    const body = [...(view.container.querySelector("[data-creator-workflow]")?.children[0]?.children ?? [])].filter((node) => node !== nav);
    expect(body.length).toBeGreaterThan(1);
    expect(body.map((node) => node.textContent ?? "").join(" ")).not.toMatch(/[가-힣]/u);
  });

  it("syncs density without remounting, softens active filter/preset chips, moves hero below invite work area, and keeps zero nested details", async () => {
    render(<App path="/team/people/team-a" />);
    await screen.findByRole("heading", { name: "구성원 초대" });

    const root = screen.getByTestId("team-workspace-root");
    const renameDisclosure = screen.getByTestId("team-rename-disclosure") as HTMLDetailsElement;
    const renameSummary = renameDisclosure.querySelector("summary");
    const renameChevron = renameDisclosure.querySelector("summary svg");
    const inviteSection = document.getElementById("team-invite");
    const heroAnchors = root.querySelectorAll("[data-page-extra-anchor]");
    const heroAnchor = heroAnchors[heroAnchors.length - 1];

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(renameDisclosure.open).toBe(false);
    expect(renameDisclosure.className).toContain("group/team-invite");
    expect(renameSummary?.className).toContain("min-h-11");
    expect(renameChevron?.getAttribute("class")).toContain("group-open/team-invite:rotate-180");
    expect(renameChevron?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    expect(inviteSection).toBeTruthy();
    expect(heroAnchor).toBeTruthy();
    expect(
      inviteSection!.compareDocumentPosition(heroAnchor!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const activeRoleFilter = screen.getByTestId("team-member-role-filter-all");
    expect(activeRoleFilter.getAttribute("aria-pressed")).toBe("true");
    expect(activeRoleFilter.className).toContain("border-accent/60");
    expect(activeRoleFilter.className).toContain("bg-accent-soft");
    expect(activeRoleFilter.className).toContain("text-accent");
    expect(activeRoleFilter.className).not.toContain("text-on-accent");
    expect(activeRoleFilter.className).toContain("min-h-11");

    const activePreset = screen.getByTestId("team-invite-preset-invite-story-writer");
    expect(activePreset.getAttribute("aria-pressed")).toBe("true");
    expect(activePreset.className).toContain("border-accent/60");
    expect(activePreset.className).toContain("bg-accent-soft");
    expect(activePreset.className).toContain("text-accent");
    expect(activePreset.className).not.toContain("text-on-accent");
    expect(activePreset.className).toContain("min-h-11");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("team-rename-disclosure")).toBe(renameDisclosure);
    expect(renameDisclosure.open).toBe(true);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(screen.getByTestId("team-rename-disclosure")).toBe(renameDisclosure);
    expect(renameDisclosure.open).toBe(false);
  });

  it("syncs the button-backed role guide disclosure with density while preserving zero nested details around TeamAccessGuide", async () => {
    render(<App path="/team/people" />);
    await screen.findByText("비공개 검수 팀");

    const root = screen.getByTestId("team-workspace-root");
    const guideBtn = screen.getByTestId("team-role-guide-toggle");
    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(guideBtn.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("team-role-guide-toggle")).toBe(guideBtn);
    expect(guideBtn.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(guideBtn.getAttribute("aria-expanded")).toBe("false");
  });
});

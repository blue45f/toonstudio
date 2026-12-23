// @vitest-environment jsdom

import { initialOperationPolicy, resolveOperationPolicy } from "@toonstudio/contracts/operation-policy";
import { FREE_USAGE_POLICY } from "@toonstudio/contracts/production-workspace";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamWorkspacePage } from "./TeamWorkspacePage";
import {
  buildTeamWorkspaceCsv,
  escapeTeamWorkspaceCsvCell,
  parseMemberRoleFilterParam,
} from "./team-workspace-csv";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

vi.mock("@/shared/lib/store", () => ({ useApp: () => "owner" }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_e: unknown, fb: string) => fb }));
vi.mock("./production-dashboard-api", () => ({ listProductionProjects: vi.fn().mockResolvedValue({ projects: [] }) }));
vi.mock("../workspace/team-client", () => ({
  inviteStudioTeamMember: vi.fn(),
  getStudioTeam: vi.fn().mockResolvedValue({
    workId: "work-a",
    viewer: {
      userId: "owner",
      role: "owner",
      status: "active",
      capabilities: { view: true, comment: true, edit: true, manageMembers: true, respondInvite: false },
    },
    members: [],
  }),
}));
vi.mock("./team-workspace-api", () => ({
  getEffectiveOperationPolicy: vi.fn().mockResolvedValue(
    resolveOperationPolicy({ revision: 0, draft: initialOperationPolicy(), updatedAt: "2026-10-01T00:00:00Z" }, null, new Date()),
  ),
  listTeamWorkspaces: vi.fn().mockResolvedValue({
    workspaces: [
      {
        id: "team-a",
        name: "제작 1팀",
        ownerUserId: "owner",
        role: "owner",
        revision: 1,
        createdAt: "2026-10-01T00:00:00Z",
        projectCount: 1,
        memberCount: 2,
        pendingInvites: 0,
      },
    ],
  }),
  getTeamWorkspace: vi.fn().mockResolvedValue({
    workspace: {
      id: "team-a",
      name: "제작 1팀",
      ownerUserId: "owner",
      role: "owner",
      revision: 1,
      createdAt: "2026-10-01T00:00:00Z",
      projectCount: 1,
      memberCount: 2,
      pendingInvites: 0,
    },
    projects: [],
    members: [
      { userId: "owner", displayName: "팀장", role: "owner", joinedAt: "2026-10-01T00:00:00Z" },
      { userId: "guest-1", displayName: "외부검수", role: "guest", joinedAt: "2026-10-02T00:00:00Z" },
    ],
    invites: [],
  }),
  getTeamUsage: vi.fn().mockResolvedValue({
    policy: FREE_USAGE_POLICY,
    workspaceId: "team-a",
    operationMode: "free",
    policyRevision: 0,
    counters: { ownedWorkspaces: 1, projects: 1, members: 2, pendingInvites: 0 },
    originalStorage: { status: "not-instrumented", usedBytes: null },
    externalAiEnabled: false,
    meteredProvidersEnabled: false,
    nextDailyResetAt: "2026-12-07T00:00:00Z",
  }),
  createTeamWorkspace: vi.fn(),
  commandTeamWorkspace: vi.fn(),
  acceptTeamInvite: vi.fn(),
  previewTeamInvite: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("TeamWorkspacePage role filter & CSV export", () => {
  it("parses memberRole query param and escapes CSV formula prefixes", () => {
    expect(parseMemberRoleFilterParam("guest")).toBe("guest");
    expect(parseMemberRoleFilterParam("unknown")).toBe("all");
    expect(escapeTeamWorkspaceCsvCell("@danger")).toBe("'@danger");

    const csv = buildTeamWorkspaceCsv(
      [
        {
          id: "team-a",
          name: "=수식팀",
          ownerUserId: "owner",
          role: "owner",
          revision: 1,
          createdAt: "2026-10-01T00:00:00Z",
          projectCount: 1,
          memberCount: 2,
          pendingInvites: 0,
        },
      ],
      null,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=수식팀");
  });

  it("filters members by role without remounting and exports CSV", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:team-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/team/people/team-a?memberRole=guest"]}>
        <Routes>
          <Route path="/team/people/:workspaceId" element={<TeamWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("외부검수")).toBeTruthy();
    expect(screen.queryByText("팀장")).toBeNull();

    openMore();
    const exportBtn = screen.getByRole("menuitem", { name: "팀·구성원 현황 CSV" });
    expect(exportBtn.className).toContain("more-menu__item");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});

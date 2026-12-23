// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OrganizationHomePage } from "./OrganizationHomePage";
import {
  buildOrganizationHomeCsv,
  escapeOrganizationCsvCell,
  parseOrgMemberRoleFilterParam,
} from "./organization-home-csv";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

vi.mock("@/shared/lib/store", () => ({ useApp: () => "owner" }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_e: unknown, fb: string) => fb }));
vi.mock("./team-workspace-api", () => ({
  listTeamWorkspaces: vi.fn().mockResolvedValue({ workspaces: [] }),
  getTeamWorkspace: vi.fn(),
  getTeamAuditLog: vi.fn(),
}));
vi.mock("./organization-api", () => ({
  listOrganizations: vi.fn().mockResolvedValue({
    organizations: [
      {
        id: "org-1",
        name: "희준 스튜디오",
        kind: "studio",
        description: "웹툰 제작",
        ownerUserId: "owner",
        revision: 1,
        role: "owner",
        createdAt: "2026-10-01T00:00:00Z",
        updatedAt: "2026-10-01T00:00:00Z",
        memberCount: 2,
        pendingInvites: 0,
        linkedWorkspaceCount: 0,
      },
    ],
  }),
  getOrganization: vi.fn().mockResolvedValue({
    organization: {
      id: "org-1",
      name: "희준 스튜디오",
      kind: "studio",
      description: "웹툰 제작",
      ownerUserId: "owner",
      revision: 1,
      role: "owner",
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
      memberCount: 2,
      pendingInvites: 0,
      linkedWorkspaceCount: 0,
    },
    members: [
      { userId: "owner", displayName: "희준", role: "owner", joinedAt: "2026-10-01T00:00:00Z" },
      { userId: "mgr", displayName: "운영매니저", role: "manager", joinedAt: "2026-10-02T00:00:00Z" },
    ],
    invites: [],
    notices: [],
    linkedWorkspaceIds: [],
  }),
  createOrganization: vi.fn(),
  commandOrganization: vi.fn(),
  previewOrganizationInvite: vi.fn(),
  acceptOrganizationInvite: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("OrganizationHomePage member role filter & CSV export", () => {
  it("parses memberRole query param and escapes CSV formula prefixes", () => {
    expect(parseOrgMemberRoleFilterParam("manager")).toBe("manager");
    expect(parseOrgMemberRoleFilterParam("invalid")).toBe("all");
    expect(escapeOrganizationCsvCell("=ORG()")).toBe("'=ORG()");

    const csv = buildOrganizationHomeCsv(
      [
        {
          id: "org-1",
          name: "+스튜디오",
          kind: "studio",
          description: "",
          ownerUserId: "owner",
          revision: 1,
          role: "owner",
          createdAt: "2026-10-01T00:00:00Z",
          updatedAt: "2026-10-01T00:00:00Z",
          memberCount: 1,
          pendingInvites: 0,
          linkedWorkspaceCount: 0,
        },
      ],
      null,
      [],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'+스튜디오");
  });

  it("filters organization members by role query param and triggers CSV download", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:org-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/team/organization?screen=members&memberRole=manager"]}>
        <Routes>
          <Route path="/team/organization" element={<OrganizationHomePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("운영매니저")).toBeTruthy();
    expect(screen.queryByText("희준")).toBeNull();

    openMore();
    const exportBtn = screen.getByRole("menuitem", { name: "조직·팀 현황 CSV" });
    expect(exportBtn.className).toContain("more-menu__item");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});

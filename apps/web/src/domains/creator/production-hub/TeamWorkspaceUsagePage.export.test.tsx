// @vitest-environment jsdom

import { FREE_USAGE_POLICY } from "@toonstudio/contracts/production-workspace";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamWorkspaceUsagePage } from "./TeamWorkspaceUsagePage";
import {
  buildTeamWorkspaceUsageCsv,
  escapeTeamUsageCsvCell,
  parseUsageGaugeScopeParam,
} from "./team-workspace-usage-csv";

vi.mock("@/shared/lib/store", () => ({ useApp: () => "owner-1" }));
vi.mock("./team-workspace-api", () => ({
  getTeamWorkspace: vi.fn().mockResolvedValue({
    workspace: {
      id: "ws-1",
      name: "스튜디오 알파",
      ownerUserId: "owner-1",
      role: "owner",
      revision: 1,
      createdAt: "2026-10-01T00:00:00Z",
      projectCount: 2,
      memberCount: 3,
      pendingInvites: 0,
    },
    projects: [],
    members: [],
    invites: [],
  }),
  getTeamUsage: vi.fn().mockResolvedValue({
    policy: FREE_USAGE_POLICY,
    workspaceId: "ws-1",
    operationMode: "free",
    policyRevision: 1,
    counters: { ownedWorkspaces: 1, projects: 2, members: 3, pendingInvites: 0 },
    originalStorage: { status: "not-instrumented", usedBytes: null },
    externalAiEnabled: false,
    meteredProvidersEnabled: false,
    nextDailyResetAt: "2026-12-07T00:00:00Z",
  }),
}));

afterEach(() => {
  cleanup();
});

describe("TeamWorkspaceUsagePage scope deep-link & CSV export", () => {
  it("parses scope query param and escapes CSV formula cells with UTF-8 BOM", () => {
    expect(parseUsageGaugeScopeParam("reached")).toBe("reached");
    expect(parseUsageGaugeScopeParam("available")).toBe("available");
    expect(parseUsageGaugeScopeParam("invalid")).toBe("all");
    expect(escapeTeamUsageCsvCell("-100")).toBe("'-100");

    const csv = buildTeamWorkspaceUsageCsv("=위험팀명", {
      policy: FREE_USAGE_POLICY,
      workspaceId: "ws-1",
      operationMode: "free",
      policyRevision: 1,
      counters: { ownedWorkspaces: 1, projects: 2, members: 3, pendingInvites: 0 },
      originalStorage: { status: "not-instrumented", usedBytes: null },
      externalAiEnabled: false,
      meteredProvidersEnabled: false,
      nextDailyResetAt: "2026-12-07T00:00:00Z",
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험팀명");
  });

  it("renders scope filter pills and triggers usage CSV download", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:usage-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/team/people/ws-1/usage?scope=available"]}>
        <Routes>
          <Route path="/team/people/:workspaceId/usage" element={<TeamWorkspaceUsagePage />} />
        </Routes>
      </MemoryRouter>,
    );

    const filter = await screen.findByRole("button", { name: /사용량 상태 필터$/u });
    expect(filter.textContent).toBe("여유 있음");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const exportBtn = screen.getByRole("menuitem", { name: "사용량·한도 CSV" });
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});

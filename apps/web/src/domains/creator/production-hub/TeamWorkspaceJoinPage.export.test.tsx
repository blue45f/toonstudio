// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamWorkspaceJoinPage } from "./TeamWorkspaceJoinPage";
import { buildTeamJoinReadinessCsv, escapeTeamJoinCsvCell } from "./team-workspace-join-csv";

vi.mock("@/shared/lib/store", () => ({ useApp: () => "user-1" }));
vi.mock("./team-workspace-api", () => ({
  acceptTeamInvite: vi.fn(),
  previewTeamInvite: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("TeamWorkspaceJoinPage export & readiness CSV", () => {
  it("prepends UTF-8 BOM, neutralizes formula prefixes, and never includes secret invite tokens", () => {
    expect(escapeTeamJoinCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    const csv = buildTeamJoinReadinessCsv({
      signedIn: true,
      tokenReady: true,
      entryKind: "team-lobby",
      preview: {
        workspaceId: "ws-1",
        workspaceName: "+웹툰제작팀",
        role: "member",
        inviterName: "@PD",
        expiresAt: "2026-12-31T00:00:00Z",
        alreadyMember: false,
        alreadyAccepted: false,
      },
      onboardingPresetLabel: null,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'+웹툰제작팀");
    expect(csv).toContain("'@PD");
    expect(csv).toContain("입력됨(비공개)");
  });

  it("renders copy and CSV export controls on the join sheet", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:join-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/team/people/join"]}>
        <Routes>
          <Route path="/team/people/join" element={<TeamWorkspaceJoinPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "합류 시트 주소 복사" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "합류 준비 점검 CSV" }));
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});

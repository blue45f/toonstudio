// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMyProfile, type MeProfile } from "@/platform/me-client";
import { normalizeCreatorRoleProfile } from "@/shared/lib/creator-role-contract";
import { useApp } from "@/shared/lib/store";

import { RoleWorkspaceSettingsPage } from "./RoleWorkspaceSettingsPage";
import { buildRoleProfileCsv } from "./role-profile-csv";

vi.mock("@/platform/me-client", () => ({
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
  subscribeMyProfile: vi.fn(() => () => undefined),
}));

vi.mock("./CreatorRoleProfileEditor", () => ({
  CreatorRoleProfileEditor: ({
    value,
    onChange,
  }: {
    value: { primaryRole: string };
    onChange: (next: { primaryRole: string }) => void;
  }) => (
    <div data-testid="role-editor-mock">
      <span>{value.primaryRole}</span>
      <button type="button" onClick={() => onChange({ ...value, primaryRole: "background" })}>
        직무 변경
      </button>
    </div>
  ),
}));

vi.mock("@/domains/creator/public/role-personalization", () => ({
  StudioLibraryPersonalizePanels: () => <div />,
}));

const seedProfile: MeProfile = {
  id: "u-role-1",
  name: "작가",
  bio: "",
  image: null,
  avatar: null,
  email: null,
  regionSettings: null,
  creatorRoleProfile: normalizeCreatorRoleProfile({
    primaryRole: "story",
    secondaryRoles: ["assistant"],
    specialties: ["dialogue"],
  }),
};

beforeEach(() => {
  vi.mocked(getMyProfile).mockReset();
  useApp.setState({ userId: "u-role-1" });
  vi.mocked(getMyProfile).mockResolvedValue(seedProfile);
});

afterEach(() => {
  cleanup();
  useApp.setState({ userId: null });
  vi.restoreAllMocks();
});

describe("RoleWorkspaceSettingsPage discard unsaved edits & CSV export", () => {
  it("reverts unsaved role edits without extra network calls and builds UTF-8 BOM CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/role"]}>
        <RoleWorkspaceSettingsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("story")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "직무 변경" }));
    expect(screen.getByText("background")).toBeTruthy();

    fireEvent.click(screen.getByTestId("role-profile-discard"));
    expect(screen.getByText("story")).toBeTruthy();
    expect(getMyProfile).toHaveBeenCalledTimes(1);

    const csv = buildRoleProfileCsv(seedProfile.creatorRoleProfile, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("primaryRole,story");
    expect(csv).toContain("specialties,dialogue");
  });
});

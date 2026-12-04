// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { CollaborationBoardPage } from "./CollaborationBoardPage";

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: {
    list: vi.fn().mockResolvedValue({ items: [], hasMore: false, nextCursor: null, canModerate: false }),
    save: vi.fn(),
  },
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (s: { userId: string | null }) => unknown) => selector({ userId: null }),
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav data-testid="mock-subnav" />,
}));

vi.mock("./hiring/MmorpgRecruitmentPlazaPanel", () => ({
  MmorpgRecruitmentPlazaPanel: () => <div data-testid="mock-plaza" />,
}));

describe("CollaborationBoardPage active filter chips and shareable URL", () => {
  it("renders removable filter chips for active URL filters and copies filtered URL", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/collaborate?role=background&payType=paid&q=판타지"]}>
        <CollaborationBoardPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("collab-active-filter-bar")).toBeTruthy();
    expect(screen.getByTestId("collab-clear-chip-role")).toBeTruthy();
    expect(screen.getByTestId("collab-clear-chip-payType")).toBeTruthy();
    expect(screen.getByTestId("collab-clear-chip-q")).toBeTruthy();

    fireEvent.click(screen.getByTestId("collab-copy-filter-link"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("role=background");

    fireEvent.click(screen.getByTestId("collab-clear-chip-role"));
    expect(screen.queryByTestId("collab-clear-chip-role")).toBeNull();
    expect(screen.getByTestId("collab-clear-chip-payType")).toBeTruthy();
  });
});

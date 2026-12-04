// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { PublishCenterPage } from "./PublishCenterPage";

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (s: { userId: string | null }) => unknown) => selector({ userId: "creator-1" }),
}));

vi.mock("@/domains/creator/public/production-projects", () => ({
  getProductionProject: vi.fn().mockResolvedValue({
    aggregate: { projectId: "proj-alpha", title: "별빛 아틀리에", episodes: [] },
  }),
}));

vi.mock("@/domains/creator/public/episode-stage", () => ({
  representativeEpisodeStage: () => ({ states: [] }),
}));

vi.mock("./use-integration-catalog", () => ({
  useIntegrationCatalog: () => ({
    loading: false,
    error: null,
    refresh: vi.fn(),
    catalog: {
      providers: [
        {
          id: "external-webtoon-platforms",
          name: "외부 웹툰 플랫폼",
          category: "publishing",
          status: "manual",
          summary: "JSON 메타데이터 전달",
          statusReason: "수동 업로드",
        },
      ],
    },
  }),
}));

vi.mock("./SerialCenterOverview", () => ({
  SerialCenterOverview: () => <div data-testid="mock-serial-overview" />,
}));

vi.mock("@/shared/components/publish-surface-guide", () => ({
  PublishSurfaceGuide: () => <div data-testid="mock-surface-guide" />,
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav data-testid="mock-subnav" />,
}));

describe("PublishCenterPage live readiness checklist", () => {
  it("tracks live readiness count across project, title, valid http/https URL, and channels", async () => {
    const validTargetUrl = ["https:", "", "example.org", "title", "starlight"].join("/");
    render(
      <MemoryRouter initialEntries={["/publish?projectId=proj-alpha&step=details"]}>
        <PublishCenterPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("publish-readiness-item-project").getAttribute("data-ready")).toBe("true");
    });
    expect(screen.getByTestId("publish-readiness-item-title").getAttribute("data-ready")).toBe("true");
    expect(screen.getByTestId("publish-readiness-item-url").getAttribute("data-ready")).toBe("false");
    expect(screen.getByTestId("publish-readiness-progress").textContent).toContain("3 / 4");
    expect(screen.getByTestId("publish-jump-incomplete")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("작품 대표 주소"), {
      target: { value: validTargetUrl },
    });

    await waitFor(() => {
      expect(screen.getByTestId("publish-readiness-progress").textContent).toContain("4 / 4");
    });
    expect(screen.queryByTestId("publish-jump-incomplete")).toBeNull();
  });
});

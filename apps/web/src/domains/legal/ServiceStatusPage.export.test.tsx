// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildServiceStatusCsv,
  parseServiceStatusFilterParam,
  parseServiceStatusQueryParam,
} from "./service-status-csv";
import { ServiceStatusPage } from "./ServiceStatusPage";

import type { ServiceCapabilitySnapshot } from "@/platform/service-capability-state";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  state: {} as ServiceCapabilitySnapshot,
}));

vi.mock("@/platform/service-capability-state", () => ({
  requestServiceCapabilityRefresh: mocks.refresh,
  useServiceCapabilityState: () => mocks.state,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));

beforeEach(() => {
  mocks.state = {
    status: "degraded",
    checking: false,
    lastError: null,
    nextProbeAt: null,
    recoveredAt: null,
    report: {
      status: "degraded",
      incidentId: "inc_1",
      retryAfterSeconds: 30,
      checkedAt: "2026-12-01T00:00:00.000Z",
      capabilities: {
        publicCatalog: "available",
        authSession: "degraded",
        communityRead: "unavailable",
        communityWrite: "unavailable",
        marketplaceRead: "unavailable",
        studioLocalEditing: "available",
        studioProjectRead: "unavailable",
        studioCloudSave: "unavailable",
        realtimeCollaboration: "unavailable",
        publishing: "unavailable",
        serverAi: "degraded",
      },
    },
  };
});

afterEach(cleanup);

describe("ServiceStatusPage CSV & URL filter", () => {
  it("parses state/query params and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseServiceStatusFilterParam("available")).toBe("available");
    expect(parseServiceStatusFilterParam("invalid")).toBe("all");
    expect(parseServiceStatusQueryParam("  로컬  ")).toBe("로컬");

    const csv = buildServiceStatusCsv(
      [{ key: "k1", label: "=LOCAL()", state: "정상", description: "@DESC" }],
      "2026-12-01T00:00:00.000Z",
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=LOCAL()");
    expect(csv).toContain("'@DESC");
  });

  it("filters capabilities via ?state=available and keeps copy/CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/status?state=available"]}>
        <ServiceStatusPage />
      </MemoryRouter>,
    );

    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /상태 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /상태 CSV/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(11);
  });
});

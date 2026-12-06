// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../admin/public/admin-client";
import { CollaborationModerationPage } from "./CollaborationModerationPage";
import {
  buildCollaborationModerationCsv,
  parseModerationVisibilityFilter,
} from "./collaboration-moderation-csv";

import type { CollaborationReport } from "../../../../../packages/core/src/collaboration";

import { collaborationClient } from "@/platform/collaboration-client";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null, status: "unauthenticated" }),
}));

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: {
    reports: vi.fn(),
    moderate: vi.fn(async () => undefined),
  },
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="mod-location">{location.pathname}{location.search}</output>;
}

const SAMPLE_REPORTS: CollaborationReport[] = [
  {
    postId: "post-10",
    title: "무상 테스트 과다 요구 공고",
    reason: "계약 전 20컷 무상 샘플 요구",
    hidden: false,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    postId: "post-11",
    title: "연락처 공개 유도 공고",
    reason: "외부 개인 연락처 기재 유도",
    hidden: true,
    createdAt: "2026-12-02T11:00:00.000Z",
  },
];

describe("CollaborationModerationPage report filters and audit CSV", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses visibility filters and builds formula-safe UTF-8 BOM audit CSV", () => {
    expect(parseModerationVisibilityFilter("visible")).toBe("visible");
    expect(parseModerationVisibilityFilter("hidden")).toBe("hidden");
    expect(parseModerationVisibilityFilter("other")).toBe("all");

    const csv = buildCollaborationModerationCsv([
      { ...SAMPLE_REPORTS[0]!, reason: "=위험수식 사유" },
    ]);
    expect(csv.startsWith("\uFEFFpostId,title,visibility,createdAt,reason\r\n")).toBe(true);
    expect(csv).toContain("'=위험수식 사유");
  });

  it("filters moderator reports via ?q= and ?visibility= and exports audit CSV", async () => {
    vi.mocked(collaborationClient.reports).mockResolvedValueOnce(SAMPLE_REPORTS);

    render(
      <MemoryRouter initialEntries={["/collaborate/moderation"]}>
        <AdminGateOverrideProvider
          value={{
            gate: {
              kind: "admin",
              me: { id: "admin-1", name: "운영자", email: null, role: "admin" },
            },
            uid: "admin-1",
          }}
        >
          <CollaborationModerationPage />
        </AdminGateOverrideProvider>
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("무상 테스트 과다 요구 공고")).toBeTruthy();
    expect(screen.getByText("연락처 공개 유도 공고")).toBeTruthy();

    const visSelect = screen.getByTestId("collab-mod-visibility-filter");
    expect(visSelect.className).toContain("min-h-11");
    fireEvent.change(visSelect, { target: { value: "hidden" } });
    expect(screen.queryByText("무상 테스트 과다 요구 공고")).toBeNull();
    expect(screen.getByText("연락처 공개 유도 공고")).toBeTruthy();
    expect(screen.getByTestId("mod-location").textContent).toContain("visibility=hidden");

    fireEvent.click(screen.getByTestId("collab-mod-filter-reset"));
    expect(screen.getByText("무상 테스트 과다 요구 공고")).toBeTruthy();

    fireEvent.change(screen.getByTestId("collab-mod-search"), { target: { value: "무상" } });
    expect(screen.getByText("무상 테스트 과다 요구 공고")).toBeTruthy();
    expect(screen.queryByText("연락처 공개 유도 공고")).toBeNull();

    const exportBtn = screen.getByTestId("collab-mod-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mod-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});

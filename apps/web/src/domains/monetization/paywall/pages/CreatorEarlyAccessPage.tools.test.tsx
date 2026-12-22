// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EarlyAccessPolicy } from "../models/paywall-model";
import { CreatorEarlyAccessPage } from "./CreatorEarlyAccessPage";
import { buildEarlyAccessPoliciesCsv } from "./early-access-policies-csv";

const policiesMock = vi.hoisted(() => ({
  current: [] as EarlyAccessPolicy[],
}));
const upsertMock = vi.hoisted(() => vi.fn());

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "creator-1" } },
    ready: true,
    status: "authenticated",
  }),
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
  getLang: () => "ko",
  registerI18nLocaleEntries: vi.fn(),
  registerI18nEnglishSourceEntries: vi.fn(),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("../models/paywall-store", () => ({
  listEarlyAccessPolicies: () => policiesMock.current,
  getEarlyAccessPolicy: (titleId: string) => policiesMock.current.find((policy) => policy.titleId === titleId) ?? null,
  subscribePaywallStore: () => () => {},
  upsertEarlyAccessPolicy: upsertMock,
  deleteEarlyAccessPolicy: vi.fn(),
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/creator/early-access");
  policiesMock.current = [
    {
      id: "p1",
      creatorId: "creator-1",
      titleId: "star-blade",
      titleName: "별빛 검객",
      enabled: true,
      earlyAccessDays: 21,
      previewCutCount: 5,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    },
    {
      id: "p2",
      creatorId: "creator-1",
      titleId: "paused-work",
      titleName: "휴재 작품",
      enabled: false,
      earlyAccessDays: 7,
      previewCutCount: 3,
      createdAt: "2026-10-02T00:00:00.000Z",
      updatedAt: "2026-10-02T00:00:00.000Z",
    },
  ];
});

afterEach(() => {
  cleanup();
  upsertMock.mockReset();
  vi.restoreAllMocks();
});

describe("CreatorEarlyAccessPage presets, edit-in-form, router-free filter & CSV", () => {
  it("renders without Router wrapper, applies day presets, loads policy into form, filters policies, and builds CSV", () => {
    render(<CreatorEarlyAccessPage />);

    fireEvent.click(screen.getByTestId("eap-filter-enabled"));
    expect(screen.getByTestId("eap-card-star-blade")).toBeTruthy();
    expect(screen.queryByTestId("eap-card-paused-work")).toBeNull();
    expect(window.location.search).toContain("eapFilter=enabled");

    fireEvent.click(screen.getByTestId("eap-load-form-star-blade"));
    expect((screen.getByLabelText("paywall.creatorPage.titleNameLabel") as HTMLInputElement).value).toBe("별빛 검객");
    expect((screen.getByLabelText("paywall.creatorPage.titleIdLabel") as HTMLInputElement).value).toBe("star-blade");
    expect((screen.getByTestId("eap-preview-cuts-input") as HTMLInputElement).value).toBe("5");

    fireEvent.click(screen.getByTestId("eap-preset-days-30"));
    fireEvent.click(screen.getByRole("button", { name: "paywall.creatorPage.save" }));
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ titleId: "star-blade", earlyAccessDays: 30, previewCutCount: 5 }),
    );

    const csv = buildEarlyAccessPoliciesCsv(policiesMock.current, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("star-blade,별빛 검객,21,5,활성");
  });
});

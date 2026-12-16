// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACTIVITY_POINT_POLICIES,
  MEMBERSHIP_PLAN_POLICIES,
} from "@toonstudio/contracts/membership-wallet";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildMembershipPolicyCsv,
  filterMembershipPlans,
  parseMembershipPlanFilterParam,
} from "./membership-policy-csv";
import { MembershipPolicyPage } from "./MembershipPolicyPage";

vi.mock("./membership/use-membership-data", () => ({
  useMembershipData: () => ({
    catalog: null,
    catalogStatus: "ready",
    retryCatalog: vi.fn(),
    overview: null,
    overviewStatus: "idle",
    retryOverview: vi.fn(),
  }),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (s: { userId: string | null }) => unknown) =>
    selector({ userId: null }),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

describe("MembershipPolicyPage ?plan= deep-link filter & policy CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses plan filter params and builds UTF-8 BOM formula-safe CSV", () => {
    expect(parseMembershipPlanFilterParam("pro")).toBe("pro");
    expect(parseMembershipPlanFilterParam("unknown")).toBe("all");

    const plans = Object.values(MEMBERSHIP_PLAN_POLICIES);
    expect(filterMembershipPlans(plans, "team")).toHaveLength(1);

    const csv = buildMembershipPolicyCsv(
      [{ ...plans[0]!, label: "=FreePlan" }],
      Object.values(ACTIVITY_POINT_POLICIES),
      365,
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=FreePlan");
    expect(csv).toContain("365일");
  });

  it("restores ?plan=pro from URL, copies policy link, and triggers 44px CSV export", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:membership");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/membership?tab=limits&plan=pro"]}>
        <MembershipPolicyPage />
      </MemoryRouter>,
    );

    const proChip = screen.getByTestId("membership-plan-filter-pro");
    expect(proChip.getAttribute("aria-pressed")).toBe("true");
    expect(proChip.className).toContain("min-h-11");

    const copyBtn = screen.getByTestId("membership-copy-link");
    const exportBtn = screen.getByTestId("membership-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("plan=pro");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});

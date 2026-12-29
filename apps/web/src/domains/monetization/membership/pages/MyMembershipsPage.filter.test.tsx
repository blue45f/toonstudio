// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import type { MembershipSubscription } from "../models/membership-model";
import { MyMembershipsPage } from "./MyMembershipsPage";
import { buildMyMembershipsCsv } from "./membership-subscriptions-csv";

const mocks = vi.hoisted(() => ({
  subscriptions: [] as MembershipSubscription[],
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "fan-1", name: "독자" } },
    ready: true,
    status: "authenticated",
  }),
}));

vi.mock("../models/membership-store", () => ({
  listSubscriptionsByMember: () => mocks.subscriptions,
  subscribeMembershipStore: () => () => {},
}));

vi.mock("../components/MyMembershipCard", () => ({
  MyMembershipCard: ({ subscription }: { subscription: MembershipSubscription }) => (
    <div data-testid={`sub-card-${subscription.id}`}>{subscription.creatorId}</div>
  ),
}));

function LocationOut() {
  return <output data-testid="memberships-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
  mocks.subscriptions = [
    {
      id: "sub-1",
      tierId: "tier-gold",
      creatorId: "creator-moon",
      memberId: "fan-1",
      status: "active",
      monthlyPriceKrw: 5000,
      startedAt: "2026-10-01T00:00:00.000Z",
      currentPeriodEnd: "2026-12-31T00:00:00.000Z",
      cancelledAt: null,
    },
    {
      id: "sub-2",
      tierId: "tier-basic",
      creatorId: "creator-sun",
      memberId: "fan-1",
      status: "cancelled",
      monthlyPriceKrw: 3000,
      startedAt: "2026-09-01T00:00:00.000Z",
      currentPeriodEnd: "2026-11-01T00:00:00.000Z",
      cancelledAt: "2026-10-15T00:00:00.000Z",
    },
  ];
});

afterEach(() => {
  cleanup();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MyMembershipsPage recurring summary, URL filters & CSV ledger", () => {
  it("computes active recurring spend, syncs status/search filters with URL, and exports UTF-8 BOM CSV", () => {
    render(
      <MemoryRouter initialEntries={["/memberships"]}>
        <MyMembershipsPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("my-memberships-summary").textContent).toContain("5,000원");
    expect(screen.getByTestId("sub-card-sub-1")).toBeTruthy();
    expect(screen.getByTestId("sub-card-sub-2")).toBeTruthy();

    fireEvent.click(screen.getByTestId("my-memberships-filter-active"));
    expect(screen.getByTestId("memberships-url").textContent).toBe("?status=active");
    expect(screen.getByTestId("sub-card-sub-1")).toBeTruthy();
    expect(screen.queryByTestId("sub-card-sub-2")).toBeNull();

    fireEvent.click(screen.getByTestId("my-memberships-filter-all"));
    fireEvent.change(screen.getByTestId("my-memberships-search"), {
      target: { value: "creator-sun" },
    });
    expect(screen.queryByTestId("sub-card-sub-1")).toBeNull();
    expect(screen.getByTestId("sub-card-sub-2")).toBeTruthy();

    const csv = buildMyMembershipsCsv(mocks.subscriptions, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("sub-1,creator-moon,tier-gold,active,5000");
  });

  it("syncs telemetry disclosure open state across simple/expert density without unmounting HUD", () => {
    render(
      <MemoryRouter initialEntries={["/memberships"]}>
        <MyMembershipsPage />
      </MemoryRouter>,
    );

    const summary = screen.getByTestId("my-memberships-summary");
    const disclosure = screen.getByTestId("my-memberships-telemetry-disclosure") as HTMLDetailsElement;
    const hudBefore = screen.getByTestId("my-memberships-telemetry-hud");

    expect(summary.closest("details")).toBeNull();
    expect(summary.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(disclosure.open).toBe(false);
    expect(disclosure.className).toContain("group/my-memberships-hud");
    expect(disclosure.contains(hudBefore)).toBe(true);
    expect(disclosure.querySelector("[data-surface-telemetry-fold]")).toBeNull();

    for (const key of ["all", "active", "cancelled", "expired"] as const) {
      const btn = screen.getByTestId(`my-memberships-filter-${key}`);
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("tabular-nums");
      expect(btn.className).not.toContain("bg-accent text-on-accent");
    }

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(disclosure.open).toBe(true);
    expect(screen.getByTestId("my-memberships-telemetry-hud")).toBe(hudBefore);
    expect(disclosure.contains(hudBefore)).toBe(true);
    expect(disclosure.querySelector("[data-surface-telemetry-fold]")).toBeNull();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(disclosure.open).toBe(false);
    expect(screen.getByTestId("my-memberships-telemetry-hud")).toBe(hudBefore);
    expect(disclosure.contains(hudBefore)).toBe(true);
  });

  it("stops speech briefing and resets HUD state when disclosure closes or density switches to simple", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    render(
      <MemoryRouter initialEntries={["/memberships"]}>
        <MyMembershipsPage />
      </MemoryRouter>,
    );

    const disclosure = screen.getByTestId("my-memberships-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("my-memberships-audio-btn");

    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(speak).toHaveBeenCalledTimes(1);
    cancel.mockClear();

    disclosure.open = false;
    fireEvent(disclosure, new Event("toggle"));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    cancel.mockClear();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(disclosure.open).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");
  });
});

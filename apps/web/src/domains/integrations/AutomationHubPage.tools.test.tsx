// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { IntegrationRecipeTemplate } from "./integration-platform-types";
import { AutomationHubPage } from "./AutomationHubPage";
import { buildAutomationRecipesCsv } from "./automation-recipes-csv";

const templates: readonly IntegrationRecipeTemplate[] = [
  {
    id: "review-sync",
    name: "검수 일정 동기화",
    trigger: "review.requested",
    actions: ["calendar.create"],
  },
  {
    id: "publish-alert",
    name: "회차 공개 알림",
    trigger: "episode.published",
    actions: ["message.send"],
  },
];

const validateRecipe = vi.hoisted(() => vi.fn());

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => "creator-auto",
  listeners: new Set(),
}));

vi.mock("./integration-platform-client", () => ({
  integrationPlatformClient: {
    catalog: vi.fn(async () => ({
      generatedAt: "2026-11-01T00:00:00.000Z",
      providers: [],
      categories: [],
    })),
    recipes: vi.fn(async () => ({
      events: [],
      actions: [],
      templates,
    })),
    validateRecipe,
  },
}));

function LocationOut() {
  return <output data-testid="automation-url">{useLocation().search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  validateRecipe.mockResolvedValue({
    valid: true,
    executable: true,
    errors: [],
    warnings: [],
    recipeDigest: "sha-ok",
    plan: [],
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("AutomationHubPage batch validation, URL filter & CSV export", () => {
  it("filters recipes with URL sync, validates all visible recipes, and builds UTF-8 BOM CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/automation"]}>
        <AutomationHubPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(await screen.findByDisplayValue("검수 일정 동기화")).toBeTruthy();
    expect(screen.getByDisplayValue("회차 공개 알림")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "전체 검증" }));
    await waitFor(() => expect(validateRecipe).toHaveBeenCalledTimes(2));
    expect((await screen.findByText(/2개 레시피 검증 완료/u)).getAttribute("role")).toBe("status");

    fireEvent.change(screen.getByTestId("automation-recipe-search"), {
      target: { value: "회차 공개" },
    });
    expect(screen.getByTestId("automation-url").textContent).toContain("q=");
    expect(screen.queryByDisplayValue("검수 일정 동기화")).toBeNull();
    expect(screen.getByDisplayValue("회차 공개 알림")).toBeTruthy();

    const csv = buildAutomationRecipesCsv(
      [{ id: "r1", name: "검수 일정 동기화", trigger: "review.requested", enabled: true, actions: [{ type: "calendar.create", providerId: "google" }] }],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("r1,검수 일정 동기화,review.requested,true,calendar.create:google");
  });
});

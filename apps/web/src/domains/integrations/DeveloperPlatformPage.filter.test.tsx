// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeveloperPlatformPage } from "./DeveloperPlatformPage";
import { buildDeveloperContractCsv } from "./developer-contract-csv";

const mocks = vi.hoisted(() => ({
  developerManifest: vi.fn(),
}));

vi.mock("./integration-platform-client", () => ({
  integrationPlatformClient: mocks,
}));

vi.mock("@/platform/api", () => ({
  getApiErrorMessage: async (_reason: unknown, fallback: string) => fallback,
}));

const manifestFixture = {
  schema: "toonstudio.developer/v1",
  providers: 4,
  scopes: ["catalog:read", "project:write"],
  events: ["episode.published", "asset.verified"],
  actions: ["catalog.list", "publish.prepare"],
  webhook: { version: "2026-10", signature: "hmac-sha256" },
  safety: { rawFilesRequireStrongGrant: true },
};

function LocationOut() {
  return <output data-testid="dev-url">{useLocation().search}</output>;
}

beforeEach(() => {
  mocks.developerManifest.mockReset();
  mocks.developerManifest.mockResolvedValue(manifestFixture);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DeveloperPlatformPage URL contract search, cURL copy & CSV export", () => {
  it("filters scopes/events/actions via URL query, copies cURL command, and exports UTF-8 BOM CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/developers"]}>
        <DeveloperPlatformPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(await screen.findByText("catalog:read")).toBeTruthy();
    expect(screen.getByText("project:write")).toBeTruthy();

    fireEvent.change(screen.getByTestId("developer-contract-search"), {
      target: { value: "episode" },
    });
    expect(screen.getByTestId("dev-url").textContent).toContain("q=episode");
    expect(screen.getByText("episode.published")).toBeTruthy();
    expect(screen.queryByText("project:write")).toBeNull();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "cURL 명령 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/api/integrations/developer-manifest");

    const csv = buildDeveloperContractCsv(manifestFixture, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("scope,catalog:read,oauth");
    expect(csv).toContain("event,episode.published,webhook");
  });
});

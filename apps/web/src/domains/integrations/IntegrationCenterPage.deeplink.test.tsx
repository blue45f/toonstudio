// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationCatalogResponse } from "./integration-platform-types";
import { useToastStore } from "@/shared/lib/toast-store";

import { IntegrationCenterPage } from "./IntegrationCenterPage";
import { buildIntegrationProvidersCsv } from "./integration-providers-csv";

const catalogState = vi.hoisted(() => ({
  value: null as IntegrationCatalogResponse | null,
}));

vi.mock("./use-integration-catalog", () => ({
  useIntegrationCatalog: () => ({
    catalog: catalogState.value,
    error: null,
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("./IntegrationRuntimeWorkbench", () => ({
  IntegrationRuntimeWorkbench: () => <div>런타임 작업대</div>,
}));

const catalog: IntegrationCatalogResponse = {
  generatedAt: "2026-11-01T00:00:00.000Z",
  categories: ["storage", "publishing"],
  providers: [
    {
      id: "r2-storage",
      name: "클라우드 저장소",
      category: "storage",
      summary: "오브젝트 보관",
      capabilities: ["업로드"],
      connectionMode: "API",
      activation: "manual",
      configured: true,
      executable: true,
      status: "ready",
      statusReason: "활성",
    },
    {
      id: "pending-feed",
      name: "외부 피드 승인대기",
      category: "publishing",
      summary: "승인 필요 채널",
      capabilities: ["피드"],
      connectionMode: "OAuth",
      activation: "manual",
      configured: false,
      executable: false,
      status: "approval-required",
      statusReason: "대기",
    },
  ],
};

function LocationOut() {
  return <output data-testid="integrations-url">{useLocation().search}</output>;
}

beforeEach(() => {
  catalogState.value = catalog;
  useToastStore.setState({ toasts: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function copyLink() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
}

describe("IntegrationCenterPage URL deep-linking, executable toggle & CSV inventory", () => {
  it("hydrates execOnly/status from URL, copies filtered link, and exports UTF-8 BOM CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/settings/integrations?execOnly=1"]}>
        <IntegrationCenterPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByText("클라우드 저장소")).toBeTruthy();
    expect(screen.queryByText("외부 피드 승인대기")).toBeNull();

    copyLink();
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("execOnly=1");

    fireEvent.click(screen.getByTestId("integration-exec-only-toggle"));
    expect(screen.getByText("외부 피드 승인대기")).toBeTruthy();
    expect(screen.getByTestId("integrations-url").textContent).toBe("");

    const csv = buildIntegrationProvidersCsv(catalog.providers, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("r2-storage,클라우드 저장소,storage,ready,API,true");
  });
  it("keeps the draft when only the view changes and handles new URL filters", () => {
    render(
      <MemoryRouter initialEntries={["/settings/integrations?q=클라우드"]}>
        <IntegrationCenterPage />
        <Link to="/settings/integrations?view=guide">guide</Link>
        <Link to="/settings/integrations?view=providers">providers</Link>
        <Link to="/settings/integrations?q=외부">external</Link>
      </MemoryRouter>,
    );
    const inputName = { name: "연동 검색" };
    expect(screen.getByRole<HTMLInputElement>("textbox", inputName).value).toBe("클라우드");
    fireEvent.click(screen.getByRole("link", { name: "guide" }));
    fireEvent.click(screen.getByRole("link", { name: "providers" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", inputName).value).toBe("클라우드");
    fireEvent.click(screen.getByRole("link", { name: "external" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", inputName).value).toBe("외부");
  });
  it.each(["missing", "rejected"])("offers manual copy when clipboard is %s", async (mode) => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: mode === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
      });
      render(<MemoryRouter initialEntries={["/settings/integrations?execOnly=1"]}><IntegrationCenterPage /></MemoryRouter>);
      copyLink();
      await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toEqual(["복사하지 못했어요. 브라우저 주소를 직접 복사해 주세요."]));
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildIntegrationsFormatCsv,
  parseIntegrationsClientParam,
  parseIntegrationsTabParam,
} from "./integrations-guide-csv";
import {
  AGENT_SKILL_SNIPPET,
  INTEGRATION_HERO_KPIS,
  INTEGRATION_RELATED_LINKS,
  MCP_CLIENT_SNIPPETS,
  PLUGIN_FORMAT_SPECS,
} from "./integrations-guide-data";
import { IntegrationsGuidePage } from "./IntegrationsGuidePage";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("IntegrationsGuidePage CSV & URL sync", () => {
  it("exposes 49 MCP tools, valid verify-plugin manifest path, and TOONSTUDIO_ZERO_BILL_GUARD on all client snippets", () => {
    const mcpKpi = INTEGRATION_HERO_KPIS.find((item) => item.id === "mcp-tools");
    expect(mcpKpi?.value).toEqual({ ko: "49종", en: "49" });
    expect(AGENT_SKILL_SNIPPET.code).toContain(
      "node tools/toonstudio-mcp/cli.mjs verify-plugin tools/toonstudio-mcp/plugin.json",
    );
    expect(AGENT_SKILL_SNIPPET.note.en).not.toMatch(/[가-힣]/u);
    for (const snippet of MCP_CLIENT_SNIPPETS) {
      expect(snippet.code).toContain('"TOONSTUDIO_ZERO_BILL_GUARD": "1"');
      expect(snippet.note.en).not.toMatch(/[가-힣]/u);
    }
    const mcpLink = INTEGRATION_RELATED_LINKS.find((item) => item.href === "/studio/mcp");
    expect(mcpLink?.caption.ko).toContain("49종");
    expect(mcpLink?.caption.en).toContain("49 tools");
    expect(mcpLink?.caption.en).not.toMatch(/[가-힣]/u);
  });

  it("parses tab/client params and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseIntegrationsTabParam("plugins")).toBe("plugins");
    expect(parseIntegrationsTabParam("invalid")).toBe("mcp");
    expect(parseIntegrationsClientParam("cursor")).toBe("cursor");
    expect(parseIntegrationsClientParam("invalid")).toBe("claude-desktop");

    const injected = [
      {
        ...PLUGIN_FORMAT_SPECS[0]!,
        format: { ko: "=PSD()", en: "@PSD()" },
      },
    ];
    const koCsv = buildIntegrationsFormatCsv(injected, true);
    expect(koCsv.startsWith("\uFEFF")).toBe(true);
    expect(koCsv).toContain("'=PSD()");

    const enCsv = buildIntegrationsFormatCsv(injected, false);
    expect(enCsv).toContain("'@PSD()");
    expect(enCsv).not.toMatch(/[가-힣]/u);
  });

  it("hydrates ?tab=plugins and keeps zero Hangul in English mode", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <MemoryRouter initialEntries={["/integrations?tab=plugins"]}>
        <IntegrationsGuidePage />
      </MemoryRouter>,
    );

    expect(screen.getByText("VRM 1.0")).toBeTruthy();
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Copy guide link" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Export roundtrip CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    const type = within(screen.getByRole("group", { name: "Integration guide categories" })).getByRole("button");
    fireEvent.keyDown(type, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Skills? & (user )?CLI/i }));
    expect(screen.getByTestId("copy-snippet-cli-quickstart")).toBeTruthy();
  });
});

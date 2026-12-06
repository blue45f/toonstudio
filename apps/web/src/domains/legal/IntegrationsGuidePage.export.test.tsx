// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildIntegrationsFormatCsv,
  parseIntegrationsClientParam,
  parseIntegrationsTabParam,
} from "./integrations-guide-csv";
import { PLUGIN_FORMAT_SPECS } from "./integrations-guide-data";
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
    expect(screen.getByTestId("integrations-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("integrations-export-csv").className).toContain("min-h-11");
    expect(container.textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByRole("tab", { name: /Skills & CLI/i }));
    expect(screen.getByTestId("copy-snippet-cli-quickstart")).toBeTruthy();
  });
});

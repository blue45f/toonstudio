// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { planStudioImport } from "../workspace/import-compatibility";
import { ImportCompatibilityVisualBar } from "./ImportCompatibilityVisualBar";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("ImportCompatibilityVisualBar", () => {
  it("renders format routing lanes, preservation ratio for selected PSD, and plays preflight tone", () => {
    const item = planStudioImport([{ name: "episode.psd", sizeBytes: 1024, mimeType: "image/vnd.adobe.photoshop" }]).items[0]!;
    render(<ImportCompatibilityVisualBar item={item} />);

    const bar = screen.getByTestId("import-compatibility-visual-bar");
    expect(bar.textContent).toContain(".psd");
    expect(bar.textContent).toContain("보존 비율");

    const toneBtn = screen.getByTestId("import-preflight-tone-btn");
    expect(toneBtn.className).toContain("min-h-11");
    fireEvent.click(toneBtn);
    expect(toneBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("emits zero Hangul in English locale", () => {
    useI18n.getState().setLang("en");
    const item = planStudioImport([{ name: "scene.ora", sizeBytes: 512, mimeType: "image/openraster" }]).items[0]!;
    const { container } = render(<ImportCompatibilityVisualBar item={item} />);

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreatorEcosystemPage } from "./CreatorEcosystemPage";
import { CreatorMultiFormatAndRightsPanel } from "./CreatorMultiFormatAndRightsPanel";
import { MULTIFORMAT_SAMPLE_MANUSCRIPTS } from "./creator-multiformat-rights-model";

afterEach(cleanup);

describe("CreatorMultiFormatAndRightsPanel", () => {
  it("renders all 4 platform format previews and Rights BOM X-Ray credit sheet", async () => {
    const onReplace = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <CreatorMultiFormatAndRightsPanel
        sourceJson={MULTIFORMAT_SAMPLE_MANUSCRIPTS.mixedReview.json}
        onReplaceSourceJson={onReplace}
      />,
    );

    expect(screen.getByTestId("multiformat-card-naver-vertical")).toBeTruthy();
    expect(screen.getByTestId("multiformat-card-kakao-page")).toBeTruthy();
    expect(screen.getByTestId("multiformat-card-social-4cut")).toBeTruthy();
    expect(screen.getByTestId("multiformat-card-print-a4")).toBeTruthy();

    expect(screen.getByTestId("rights-xray-item-tex-brick-sample").textContent).toContain("NC·GPL 충돌");
    expect(screen.getByTestId("rights-credit-sheet-preview").textContent).toContain("Pretendard 본문체");

    fireEvent.click(screen.getByTestId("multiformat-social-ratio-1:1"));
    expect(screen.getByTestId("multiformat-card-social-4cut").textContent).toContain("1080×1080");

    fireEvent.click(screen.getByTestId("rights-copy-txt-btn"));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
  });

  it("mounts directly inside CreatorEcosystemPage#ecosystem-preflight without adding conflicting textbox roles", () => {
    window.history.replaceState(null, "", "/#ecosystem-preflight");
    render(
      <MemoryRouter>
        <CreatorEcosystemPage />
      </MemoryRouter>,
    );

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe("ecosystem-preflight");
    expect(within(panel).getByRole("textbox")).toBeTruthy();
    expect(within(panel).getByTestId("ecosystem-multiformat-rights-panel")).toBeTruthy();

    fireEvent.click(within(panel).getByTestId("multiformat-load-clean-sample-btn"));
    expect(within(panel).getByTestId("rights-credit-sheet-preview").textContent).toContain("별빛 카페의 약속");
  });
});

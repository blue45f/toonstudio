// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

import { MarketResourceVisualPassport } from "./MarketResourceVisualPassport";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

const SAMPLE_BRUSH: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  packageId: "original/brush/ink-pen",
  name: "G-Pen Master",
  description: "Crisp comic ink nib",
  kind: "brush",
  resourceVersion: "1.2.0",
  minimumStudioVersion: "0.1.0",
  tags: ["ink"],
  license: "toonspectrum-standard",
  attributionText: "",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d", "webgpu"] },
  entries: [
    {
      id: "brush/gpen",
      kind: "brush",
      name: "G-Pen",
      delivery: {
        mode: "builtin-ref",
        runtimeRef: "studio-brush:starter-ink",
        byteSize: 0,
        sha256: "a".repeat(64),
      },
    },
  ],
  id: "423e4567-e89b-42d3-a456-426614174000",
  manifestHash: "b".repeat(64),
  manifestByteSize: 512,
  publisher: {
    id: "323e4567-e89b-42d3-a456-426614174000",
    name: "Studio Nib",
    avatar: null,
  },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-20T00:00:00.000Z",
  isOwner: false,
  access: "free",
};

describe("MarketResourceVisualPassport", () => {
  it("renders 4-pillar visual passport and triggers audio spec brief", () => {
    render(
      <MarketResourceVisualPassport
        record={SAMPLE_BRUSH}
        installState="installed-current"
        kindLabel="브러시"
        licenseLabel="표준 사용권"
      />,
    );

    const passport = screen.getByTestId("market-resource-visual-passport");
    expect(passport.textContent).toContain("상업 연재 호환");
    expect(passport.textContent).toContain("AI 미포함");
    expect(passport.textContent).toContain("CANVAS2D · WEBGPU");
    expect(passport.textContent).toContain("v1.2.0");

    const btn = screen.getByTestId("market-passport-audition-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("emits zero Hangul in English locale", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <MarketResourceVisualPassport
        record={SAMPLE_BRUSH}
        installState="no-verified-receipt"
        kindLabel="Brush"
        licenseLabel="Standard"
      />,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});

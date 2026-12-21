// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { diagnoseStudioInAppBrowser } from "@/platform/browser/in-app-browser";
import { useI18n } from "@/shared/lib/i18n";

import { ImmersiveSpatialVisualHud } from "./ImmersiveSpatialVisualHud";
import type { StudioImmersiveCapabilitySnapshot } from "./studio-immersive-capabilities";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

const READY_SNAPSHOT: StudioImmersiveCapabilitySnapshot = {
  inspectedAt: 1700000000000,
  readiness: "ready",
  webgl2: "supported",
  webgpu: "supported",
  webxr: "supported",
  immersiveAr: "supported",
  immersiveVr: "supported",
  localFiles: "supported",
  storageApi: "supported",
  storagePersisted: true,
  secureContext: true,
  touchPoints: 5,
  inAppBrowser: diagnoseStudioInAppBrowser({}),
  warnings: [],
};

describe("ImmersiveSpatialVisualHud", () => {
  it("reflects live capability readiness and steps through L-C-R spatial audio panning", () => {
    render(<ImmersiveSpatialVisualHud capabilities={READY_SNAPSHOT} />);

    const hud = screen.getByTestId("immersive-spatial-visual-hud");
    expect(hud.textContent).toContain("2D · 3D · XR 전 구간 활성");

    const panBtn = screen.getByTestId("immersive-spatial-audio-btn");
    expect(panBtn.className).toContain("min-h-11");
    expect(panBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(panBtn);
    expect(panBtn.getAttribute("aria-pressed")).toBe("true");
    expect(panBtn.textContent).toContain("LEFT");

    fireEvent.click(panBtn);
    expect(panBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("emits zero Hangul in English locale", () => {
    useI18n.getState().setLang("en");
    const { container } = render(<ImmersiveSpatialVisualHud capabilities={null} />);

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});

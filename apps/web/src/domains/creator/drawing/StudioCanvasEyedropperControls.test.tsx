// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { StudioCanvasEyedropperControls } from "./StudioCanvasEyedropperControls";
import { StudioCanvasEyedropperProvider } from "./StudioCanvasEyedropperProvider";
import { eyedropperSampled, eyedropperScope } from "./studio-canvas-eyedropper-test-fixture";
import { useStudioCanvasEyedropper } from "./useStudioCanvasEyedropper";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("mounted eyedropper settings", () => {
  it("sends source, circular average and actual secondary slot choices to the canvas request", async () => {
    const scope = eyedropperScope();
    const sampled = vi.fn(async () => eyedropperSampled());
    const primary = vi.fn(), secondary = vi.fn();
    function Harness() {
      const eyedropper = useStudioCanvasEyedropper({
        readScope: () => scope, active: true, setActive: vi.fn(), applyPrimary: primary, applySecondary: secondary,
        rememberColor: vi.fn(), revokeRasterHandoff: vi.fn(),
      }, sampled);
      return (
        <StudioCanvasEyedropperProvider value={eyedropper}>
          <StudioCanvasEyedropperControls recentColors={["#aabbcc"]} onToggle={() => undefined} />
          <button type="button" onClick={() => { void eyedropper.pick({ x: 20, y: 20 }); }}>Capture</button>
        </StudioCanvasEyedropperProvider>
      );
    }
    const view = render(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: /^현재 레이어/u }));
    fireEvent.click(screen.getByRole("button", { name: /^3×3$/u }));
    fireEvent.click(screen.getByRole("radio", { name: /^보조 색에 채집/u }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Capture$/u })));
    expect(sampled).toHaveBeenCalledWith(expect.objectContaining({
      settings: expect.objectContaining({ reference: "active-layer", averageRadius: 1, target: "secondary" }),
    }));
    expect(secondary).toHaveBeenCalledExactlyOnceWith("#0044cc");
    expect(primary).not.toHaveBeenCalled();
    expect(view.container.querySelector("[data-studio-eyedropper-status]")?.getAttribute("data-studio-eyedropper-status")).toBe("sampled");
    expect(view.container.querySelector("[data-studio-eyedropper-status]")?.getAttribute("aria-busy")).toBe("false");
  });

  it("translates the always-mounted completion feedback without changing status identifiers", async () => {
    useI18n.getState().setLang("en");
    const scope = eyedropperScope();
    function Harness() {
      const eyedropper = useStudioCanvasEyedropper({
        readScope: () => scope, active: true, setActive: vi.fn(), applyPrimary: vi.fn(), applySecondary: vi.fn(),
        rememberColor: vi.fn(), revokeRasterHandoff: vi.fn(),
      }, async () => ({ status: "empty", reason: "active-layer-hidden" }));
      return <StudioCanvasEyedropperProvider value={eyedropper}>
        <button type="button" onClick={() => { void eyedropper.pick({ x: 20, y: 20 }); }}>Capture</button>
      </StudioCanvasEyedropperProvider>;
    }
    const view = render(<Harness />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Capture$/u })));
    const status = view.container.querySelector("[data-studio-eyedropper-status]");
    expect(status?.getAttribute("data-studio-eyedropper-status")).toBe("empty");
    expect(status?.getAttribute("data-studio-eyedropper-request")).toBe("1");
    expect(status?.textContent).toBe("No color was sampled because the active layer is hidden.");
  });
});

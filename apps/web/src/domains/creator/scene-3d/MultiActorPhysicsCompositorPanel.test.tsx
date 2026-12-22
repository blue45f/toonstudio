// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import { MultiActorPhysicsCompositorPanel } from "./MultiActorPhysicsCompositorPanel";
import type { StudioPoserPageChrome } from "./poser/studio-mannequin-poser-contracts";
import { StudioPoserPage } from "./StudioPoserPage";

vi.mock("./StudioMannequinPoserPanel", () => ({
  StudioMannequinPoserPanel: ({ pageChrome }: { pageChrome: StudioPoserPageChrome }) => (
    <div data-testid="poser-panel">
      {pageChrome.tools.map((tool) => <div key={tool.id}>{tool.lazy ? null : tool.content}</div>)}
      <span data-testid="studio-poser-engine-status" data-engine-state="ready" />
    </div>
  ),
}));

const readyGuest: SessionContextValue = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("MultiActorPhysicsCompositorPanel & StudioPoserPage integration", () => {
  it("renders dual SVG stage views, switches 2-actor presets, updates proportion/physics/lighting, and never writes localStorage", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const onApplyPrimaryProportion = vi.fn();

    render(
      <MemoryRouter>
        <MultiActorPhysicsCompositorPanel
          isKo
          onApplyPrimaryProportion={onApplyPrimaryProportion}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("multi-actor-topdown-svg")).toBeTruthy();
    expect(screen.getByTestId("multi-actor-elevation-svg")).toBeTruthy();
    expect(screen.getByTestId("multi-actor-collision-badge").textContent).toContain("충돌 0건");

    // 2-actor preset switch to cafe-table attaches grounded table + tabletop mug with 0 collisions
    fireEvent.click(screen.getByTestId("interaction-preset-cafe-table"));
    expect(screen.getByTestId("interaction-preset-cafe-table").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("stage-prop-box-prop-cafe-table")).toBeTruthy();
    expect(screen.getByTestId("stage-prop-box-prop-cafe-mug")).toBeTruthy();
    expect(screen.getByTestId("multi-actor-collision-badge").textContent).toContain("충돌 0건");

    // Proportion slider updates head count readout and forwards callback
    fireEvent.change(screen.getByTestId("actor-headcount-slider"), { target: { value: "8.0" } });
    expect(screen.getByTestId("selected-actor-proportion-readout").textContent).toContain("8.0등신");
    expect(onApplyPrimaryProportion).toHaveBeenCalledWith(
      expect.objectContaining({ headCount: 8.0, heightCm: expect.any(Number) }),
    );

    // Wind slider changes spring chain displacement live
    const beforeDisp = Number(screen.getByTestId("spring-chain-hair").getAttribute("data-tip-displacement"));
    fireEvent.change(screen.getByTestId("spring-wind-speed-slider"), { target: { value: "16" } });
    const afterDisp = Number(screen.getByTestId("spring-chain-hair").getAttribute("data-tip-displacement"));
    expect(afterDisp).toBeGreaterThan(beforeDisp);

    // Lighting mood switcher updates 3-point readout and SVG stage atmosphere/beam/cast-shadow/rim-arc
    const beforeBackdrop = screen.getByTestId("lighting-atmosphere-backdrop").getAttribute("data-lighting-mood");
    expect(beforeBackdrop).toBe("morning-sun");
    const beforeShadowCx = screen.getByTestId("elevation-cast-shadow-actor-1").getAttribute("cx");
    const beforeBeamPoints = screen.getByTestId("lighting-key-beam-cone").getAttribute("points");
    expect(screen.getByTestId("actor-rim-arc-actor-1")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lighting-mood-sunset-backlight"));
    expect(screen.getByTestId("multi-actor-lighting-readout").textContent).toContain("노을 역광");
    expect(screen.getByTestId("multi-actor-lighting-readout").textContent).toContain("3200K");
    expect(screen.getByTestId("lighting-atmosphere-backdrop").getAttribute("data-lighting-mood")).toBe("sunset-backlight");
    expect(screen.getByTestId("lighting-key-beam-cone").getAttribute("points")).not.toBe(beforeBeamPoints);
    expect(screen.getByTestId("elevation-cast-shadow-actor-1").getAttribute("cx")).not.toBe(beforeShadowCx);

    fireEvent.click(screen.getByTestId("lighting-mood-night-neon"));
    expect(screen.getByTestId("lighting-atmosphere-backdrop").getAttribute("data-lighting-mood")).toBe("night-neon");
    expect(screen.getByTestId("actor-rim-arc-actor-1").getAttribute("data-rim-side")).toBe("right");

    // Muscle & joint anatomy guide toggle
    expect(screen.queryByTestId("anatomy-guide-overlay-actor-1")).toBeNull();
    fireEvent.click(screen.getByTestId("toggle-anatomy-guide-btn"));
    expect(screen.getByTestId("anatomy-guide-overlay-actor-1")).toBeTruthy();

    // Navigation links to /studio/easy-comic and /studio/bg3d
    expect(screen.getByTestId("multi-actor-link-easy-comic").getAttribute("href")).toBe("/studio/easy-comic");
    expect(screen.getByTestId("multi-actor-link-bg3d").getAttribute("href")).toBe("/studio/bg3d");

    // JSON export button updates accessible status
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId("export-stage-json-btn"));
    expect(screen.getByTestId("multi-actor-export-status").textContent).toContain("SpringBone");
    anchorClickSpy.mockRestore();

    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("manages 1~4 cast members, prop snap slots, and 30s/60s/120s croquis timer inside disclosure drawers", () => {
    vi.useFakeTimers();

    render(
      <MemoryRouter>
        <MultiActorPhysicsCompositorPanel isKo />
      </MemoryRouter>,
    );

    // Add up to 4 actors cleanly with 0 collisions
    fireEvent.click(screen.getByTestId("add-stage-actor-btn"));
    fireEvent.click(screen.getByTestId("add-stage-actor-btn"));
    expect(screen.getByTestId("select-stage-actor-actor-4")).toBeTruthy();
    expect(screen.getByTestId("add-stage-actor-btn")).toHaveProperty("disabled", true);
    expect(screen.getByTestId("multi-actor-collision-badge").textContent).toContain("충돌 0건");

    // Attach a 3D prop on rightHand snap slot
    fireEvent.change(screen.getByTestId("prop-catalog-select"), { target: { value: "practice-blade" } });
    fireEvent.change(screen.getByTestId("prop-snap-slot-select"), { target: { value: "rightHand" } });
    fireEvent.click(screen.getByTestId("attach-stage-prop-btn"));
    expect(screen.getByTestId("multi-actor-collision-badge").textContent).toContain("충돌 0건");

    // Croquis timer 30s countdown + reset
    fireEvent.click(screen.getByTestId("croquis-preset-30s"));
    expect(screen.getByTestId("croquis-timer-clock").textContent).toBe("00:30");
    fireEvent.click(screen.getByTestId("croquis-timer-toggle-btn"));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("croquis-timer-clock").textContent).toBe("00:27");
    fireEvent.click(screen.getByTestId("croquis-timer-reset-btn"));
    expect(screen.getByTestId("croquis-timer-clock").textContent).toBe("00:30");

    // SpringBone export preview renders glTF/VRM schema
    expect(screen.getByTestId("springbone-export-preview").textContent).toContain(
      "gltf-vrm-springbone/1.0",
    );
  });

  it("renders zero Hangul when switched to English locale and mounts live inside StudioPoserPage", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/studio/poser"]}>
        <Routes>
          <Route
            path="/studio/poser"
            element={
              <SessionContext value={readyGuest}>
                <StudioPoserPage />
              </SessionContext>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const compositor = screen.getByTestId("multi-actor-physics-compositor");
    expect(compositor).toBeTruthy();
    expect(compositor.textContent).not.toMatch(/[가-힣]/u);
  });
});

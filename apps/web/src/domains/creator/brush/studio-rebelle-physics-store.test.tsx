// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import {
  DEFAULT_STUDIO_REBELLE_ENVIRONMENT,
  getStudioRebelleEnvironment,
  resetStudioRebelleEnvironmentForTests,
  setStudioRebelleEnvironment,
  triggerStudioWetPaperDryPulse,
  triggerStudioWetPaperRewetPulse,
} from "./studio-rebelle-physics-store";
import { applyStudioTactilePhysicalReliefToRgba } from "./studio-tactile-physical-relief-runtime";
import { createWetPaperKernel } from "./wet-paper/studio-wet-paper-kernel";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./wet-paper/studio-wet-paper-programs";
import { createWetPaperTileFiller } from "./wet-paper/studio-wet-paper-paper";
import { createWetPaperState, prepareWetPaperStep, swapWetPaperBuffers, type WetPaperGrid } from "./wet-paper/studio-wet-paper-state";
import { stepWetPaperWater } from "./wet-paper/studio-wet-paper-water";
import { StudioWetMixPanel } from "../workspace/StudioWetMixPanel";

afterEach(() => {
  resetStudioRebelleEnvironmentForTests();
});

describe("Rebelle 8 gravity tilt drip, dry/rewet, interactive light & metallic foil", () => {
  it("tilts wet-paper water center-of-mass along gravityTilt vector and scales evaporation by dry/rewet mode", () => {
    const program = { ...STUDIO_WET_PAPER_BAKE_PROGRAMS["curtis-watercolor-backrun"], evaporation: 0 };
    const programEvap = { ...STUDIO_WET_PAPER_BAKE_PROGRAMS["curtis-watercolor-backrun"], evaporation: 0.008 };
    const kernelFlat = createWetPaperKernel(program, { tiltXDeg: 0, tiltYDeg: 0, dryingMode: "auto" });
    const kernelTilted = createWetPaperKernel(program, { tiltXDeg: 60, tiltYDeg: 0, gravityStrength: 1.0, dryingMode: "auto" });
    const kernelEvapAuto = createWetPaperKernel(programEvap, { dryingMode: "auto" });
    const kernelDry = createWetPaperKernel(programEvap, { tiltXDeg: 0, tiltYDeg: 0, dryingMode: "dry" });
    const kernelRewet = createWetPaperKernel(programEvap, { tiltXDeg: 0, tiltYDeg: 0, dryingMode: "rewet" });

    expect(kernelTilted.gravityAx).toBeGreaterThan(0.01);
    expect(kernelDry.evapModeScale).toBeGreaterThan(kernelEvapAuto.evapModeScale);
    expect(kernelRewet.evapModeScale).toBeLessThan(kernelEvapAuto.evapModeScale);

    const grid: WetPaperGrid = { width: 32, height: 32, cells: 1024, tilesX: 4, tilesY: 4, originXPx: 0, originYPx: 0, cellPx: 4 };
    const runSteps = (k: typeof kernelFlat) => {
      const s = createWetPaperState(grid);
      const fill = createWetPaperTileFiller(program.sheet);
      for (let y = 6; y <= 25; y += 1) {
        for (let x = 6; x <= 25; x += 1) {
          const i = y * 32 + x;
          // Continuous wet paper bed with higher center puddle so wetting-front pinning doesn't wall-bounce gravity flow.
          const inPuddle = x >= 11 && x <= 17 && y >= 11 && y <= 17;
          const rho = inPuddle ? 0.36 : 0.08;
          s.rhoCur[i] = rho;
          s.fCur[i] = (4 / 9) * rho;
          for (let q = 1; q <= 4; q += 1) s.fCur[q * 1024 + i] = (1 / 9) * rho;
          for (let q = 5; q <= 8; q += 1) s.fCur[q * 1024 + i] = (1 / 36) * rho;
        }
      }
      s.tileWet.fill(1);
      prepareWetPaperStep(s, fill);
      let evap = 0;
      for (let step = 0; step < 16; step += 1) {
        evap += stepWetPaperWater(s, k, 1);
        swapWetPaperBuffers(s);
        prepareWetPaperStep(s, fill);
      }
      let mx = 0;
      let mass = 0;
      let vxSum = 0;
      for (let y = 1; y < 31; y += 1) {
        for (let x = 1; x < 31; x += 1) {
          const idx = y * 32 + x;
          const rho = s.rhoCur[idx]!;
          mx += x * rho;
          mass += rho;
          vxSum += s.ux[idx]! * rho;
        }
      }
      return { meanX: mx / Math.max(1e-6, mass), evap, vxSum };
    };

    const flatRes = runSteps(kernelFlat);
    const tiltRes = runSteps(kernelTilted);
    const dryRes = runSteps(kernelDry);
    const evapAutoRes = runSteps(kernelEvapAuto);
    expect(tiltRes.vxSum, `flat=${JSON.stringify(flatRes)} tilt=${JSON.stringify(tiltRes)}`).toBeGreaterThan(flatRes.vxSum);
    expect(tiltRes.meanX, `flat=${JSON.stringify(flatRes)} tilt=${JSON.stringify(tiltRes)}`).toBeGreaterThan(flatRes.meanX);
    expect(dryRes.evap).toBeGreaterThan(evapAutoRes.evap);
  });

  it("changes impasto relief highlights when light angle changes and applies metallic foil tint", () => {
    const mkTile = () => {
      const buf = new Uint8ClampedArray(16 * 16 * 4);
      for (let y = 4; y < 12; y += 1) {
        for (let x = 4; x < 12; x += 1) {
          const p = (y * 16 + x) * 4;
          buf[p] = 150;
          buf[p + 1] = 140;
          buf[p + 2] = 130;
          buf[p + 3] = 220;
        }
      }
      return buf;
    };

    const a = mkTile();
    const b = mkTile();
    const gold = mkTile();
    applyStudioTactilePhysicalReliefToRgba(a, { width: 16, height: 16, profile: "impasto-oil", mode: "vivid", lightAzimuthDeg: -135, lightElevationDeg: 35 });
    applyStudioTactilePhysicalReliefToRgba(b, { width: 16, height: 16, profile: "impasto-oil", mode: "vivid", lightAzimuthDeg: 45, lightElevationDeg: 35 });
    applyStudioTactilePhysicalReliefToRgba(gold, { width: 16, height: 16, profile: "impasto-oil", mode: "vivid", metallicPigment: "gold" });

    expect(a).not.toEqual(b);
    expect(gold[(6 * 16 + 6) * 4]!).toBeGreaterThan(gold[(6 * 16 + 6) * 4 + 2]!);
  });

  it("exposes gravity tilt and dry/rewet controls in StudioWetMixPanel", () => {
    expect(getStudioRebelleEnvironment()).toEqual(DEFAULT_STUDIO_REBELLE_ENVIRONMENT);
    render(
      <StudioWetMixPanel
        active
        radius={24}
        strength={80}
        wetness={60}
        pickup={45}
        hardness={0.6}
        paintColor="#1f4435"
        onToggleActive={() => {}}
        onRadiusChange={() => {}}
        onStrengthChange={() => {}}
        onWetnessChange={() => {}}
        onPickupChange={() => {}}
        onHardnessChange={() => {}}
      />,
    );
    const details = screen.getByTestId("wet-mix-gravity-tilt-section") as HTMLDetailsElement;
    fireEvent.click(details.querySelector("summary")!);
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(screen.getByRole("button", { name: "종이 말리기" }));
    expect(getStudioRebelleEnvironment().dryingMode).toBe("dry");
    fireEvent.click(screen.getByRole("button", { name: "종이 다시 적시기" }));
    expect(getStudioRebelleEnvironment().dryingMode).toBe("rewet");
    setStudioRebelleEnvironment({ tiltXDeg: 25 });
    triggerStudioWetPaperDryPulse();
    triggerStudioWetPaperRewetPulse();
    expect(getStudioRebelleEnvironment().wetPulseCount).toBe(4);
  });
});

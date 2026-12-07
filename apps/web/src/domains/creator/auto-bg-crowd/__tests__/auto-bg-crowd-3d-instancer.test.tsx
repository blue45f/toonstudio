// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { generateCrowd3dInstancingPlan } from "../auto-bg-crowd-3d-instancer";
import { StudioAutoBgCrowdDrawerPanel } from "../StudioAutoBgCrowdDrawerPanel";

import { useI18n } from "@/shared/lib/i18n";

const INITIAL_LANG = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: INITIAL_LANG });
});

describe("대규모 3D 군중 다층 깊이·LOD 인스턴싱 및 드로어 연동", () => {
  it("50~500명 범위에서 3단 깊이·LOD·4종 행동과 주인공 회랑 충돌 0건을 유지한다", () => {
    const minPlan = generateCrowd3dInstancingPlan({
      theme: "seoul-street",
      timeOfDay: "day",
      targetCount: 12,
    });
    expect(minPlan.agents).toHaveLength(50);

    const maxPlan = generateCrowd3dInstancingPlan({
      theme: "concert-plaza",
      timeOfDay: "night",
      targetCount: 740,
      protagonistBox: { x: 460, y: 260, width: 220, height: 320 },
      cutWidth: 1200,
    });

    expect(maxPlan.agents).toHaveLength(500);
    expect(maxPlan.metrics.corridorCollisions).toBe(0);
    expect(maxPlan.metrics.byDepthTier.foreground).toBeGreaterThan(0);
    expect(maxPlan.metrics.byDepthTier.midground).toBeGreaterThan(0);
    expect(maxPlan.metrics.byDepthTier.background).toBeGreaterThan(0);
    expect(maxPlan.metrics.byLodTier.LOD0_HIGH).toBeGreaterThan(0);
    expect(maxPlan.metrics.byLodTier.LOD1_MEDIUM).toBeGreaterThan(0);
    expect(maxPlan.metrics.byLodTier.LOD2_IMPOSTOR).toBeGreaterThan(0);
    expect(maxPlan.metrics.byBehavior.walking).toBeGreaterThan(0);
    expect(maxPlan.metrics.byBehavior.conversing).toBeGreaterThan(0);
    expect(maxPlan.metrics.byBehavior.idle).toBeGreaterThan(0);
    expect(maxPlan.metrics.byBehavior.spectating).toBeGreaterThan(0);
    expect(maxPlan.metrics.triangleReductionPercent).toBeGreaterThan(50);
    expect(maxPlan.agents.every((agent) => agent.positionM[1] === 0)).toBe(true);
  });

  it("드로어에서 기본 접힘 상태를 유지하고 500명 선택 및 Blender .py 저장을 실행한다", () => {
    render(
      <StudioAutoBgCrowdDrawerPanel
        canvasW={800}
        canvasH={1000}
        onApply={() => undefined}
      />,
    );

    const blenderDetails = screen.getByTestId("auto-bg-crowd-3d-blender-details") as HTMLDetailsElement;
    expect(blenderDetails.open).toBe(false);

    fireEvent.click(blenderDetails.querySelector("summary") as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "500명" }));

    const summary = screen.getByTestId("auto-bg-crowd-3d-summary");
    expect(summary.textContent).toContain("L0");
    expect(summary.textContent).toContain("보행");

    const preview = screen.getByTestId("blender-geonodes-preview");
    expect(preview.textContent).toContain("개체수: 500");

    fireEvent.click(screen.getByRole("button", { name: "Blender 5.3 .py 저장" }));
    expect(screen.getByRole("status").textContent).toContain("500명");
  });

  it("신규 3D 군중 모듈과 UI에도 원시 HEX, 슬롭 전이, 금지 타입이 없다", () => {
    for (const file of [
      "../auto-bg-crowd-3d-instancer.ts",
      "../AutoBgCrowd3dExportSection.tsx",
    ]) {
      const source = readFileSync(resolve(import.meta.dirname, file), "utf8");
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source).not.toMatch(/\bany\b/u);
      expect(source).not.toContain("transition-all");
      expect(source).not.toMatch(/\banimate-(?:bounce|pulse|ping|spin)\b/u);
    }
  });
});

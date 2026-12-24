// @vitest-environment jsdom

/** 그리기 설정에서 함께 쓰는 칸(선 보정, 색, 고정한 붓, 수채 번짐, 색각 미리보기)에 영어 화면에서 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioColorBlindPreviewToggle } from "../StudioColorBlindPreviewToggle";
import { StudioLivingInkControls, type StudioLivingInkControlsProps } from "../StudioLivingInkControls";
import { StudioDualColorWell } from "../workspace/StudioDualColorWell";
import { StudioLineCorrectionControls, type StudioLineCorrectionControlsProps } from "../workspace/StudioLineCorrectionControls";
import { StudioSavedBrushShelf } from "../workspace/StudioSavedBrushShelf";

import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "./living-ink-gpu-protocol";
import { STUDIO_PAPER_SURFACE_CATALOG } from "./studio-paper-surface-catalog";
import { STUDIO_STABILIZER_STRENGTH_PRESETS } from "./studio-stroke-stabilizer-fast-flick";

import type { StudioSavedBrush } from "./studio-brush-library";
import type { ReactNode } from "react";

// 도움말은 올려놓아야 보이므로, 그 글자도 함께 훑도록 제목으로 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, unavailableReason, children }: { hint: { title: string; description?: string; tip?: string }; unavailableReason?: string; children: ReactNode }) =>
    <span title={[hint.title, hint.description, hint.tip, unavailableReason].filter(Boolean).join(" ")}>{children}</span>,
}));

const correction = (over: Partial<StudioLineCorrectionControlsProps> = {}) => render(<StudioLineCorrectionControls
  stabilizer={4} onStabilizerChange={vi.fn()} mode="adaptive" onModeChange={vi.fn()} postCorrection={1} onPostCorrectionChange={vi.fn()} preserveCorners onPreserveCornersChange={vi.fn()}
  vectorMagnetEnabled onVectorMagnetEnabledChange={vi.fn()} vectorMagnetPower={40} onVectorMagnetPowerChange={vi.fn()} {...over}
/>);
const watercolor = (over: Partial<StudioLivingInkControlsProps> = {}) => {
  const view = render(<StudioLivingInkControls
    supported physicalModeEnabled onPhysicalModeEnabledChange={vi.fn()} state="ready" mode="ink" onModeChange={vi.fn()} scope="all" onScopeChange={vi.fn()} selectionAvailable busy={false} fixAvailable
    onFix={vi.fn()} onClear={vi.fn()} material={DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS} materialLocked={false} onMaterialChange={vi.fn()} {...over}
  />);
  for (const details of view.container.querySelectorAll("details")) details.open = true;
  return view;
};

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 그리기 설정 칸", () => {
  it("선 보정은 방식과 세기마다 이름, 설명, 반응 시간까지 영어다", () => {
    for (const mode of ["standard", "adaptive", "precision", "weighted"] as const) {
      for (const stabilizer of [0, 6]) {
        for (const density of ["compact", "touch"] as const) {
          const { container } = correction({ mode, stabilizer, density });
          expect(hangulOnScreen(container)).toEqual([]);
          cleanup();
        }
      }
    }
    for (const preset of STUDIO_STABILIZER_STRENGTH_PRESETS) {
      const { container } = correction({ mode: preset.mode, stabilizer: preset.stabilizer, postCorrection: preset.postCorrection, density: "touch" });
      expect(screen.getByRole("button", { name: preset.labelEn[0], pressed: true })).toBeTruthy();
      expect(hangulOnScreen(container)).toEqual([]);
      cleanup();
    }
  });

  it("색 고르기는 최근 색과 맞바꾸기까지 영어다", () => {
    const { container } = render(<StudioDualColorWell
      primary="#334455" secondary="#ffffff" recent={["#111111", "#222222", "#333333", "#444444", "#555555"]} isTransparent={false} brushEraseAvailable
      onPrimaryChange={vi.fn()} onSecondaryChange={vi.fn()} onSwap={vi.fn()} onRequestCanvasEyedropper={vi.fn()} onTransparentToggle={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "More recent colors: 2" }));
    expect(screen.getByRole("button", { name: "Swap the main and second colors" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("고정한 붓 선반은 붓 이름만 그대로 두고 나머지는 영어다", () => {
    const brush = { id: "mine", name: "내 붓", pinned: true, strokeWidth: 8, brushOpacity: 0.5, color: "#111111" } as unknown as StudioSavedBrush;
    const { container } = render(<StudioSavedBrushShelf brushes={[brush]} activeBrushId="mine" onApply={() => { throw new Error("멈춤"); }} onManage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Use 내 붓, 8px, 50 percent" }));
    expect(hangulOnScreen(container).filter((text) => !text.includes("내 붓"))).toEqual([]);
    cleanup();
    expect(hangulOnScreen(render(<StudioSavedBrushShelf brushes={[]} onApply={vi.fn()} onManage={vi.fn()} />).container)).toEqual([]);
  });

  it.each<[string, Partial<StudioLivingInkControlsProps>]>([
    ["쓸 수 있을 때", {}],
    ["물을 쓰고 고른 곳만 바꿀 때", { mode: "water", scope: "selection" }],
    ["꺼 두었을 때", { physicalModeEnabled: false, selectionAvailable: false }],
    ["불러올 때", { state: "loading", fixAvailable: false, fixUnavailableReason: "저장된 번짐을 확인하는 중이에요." }],
    ["불러오지 못했을 때", { state: "failed", fixAvailable: false, materialLocked: true }],
    ["기기가 못 할 때", { state: "unavailable" }],
  ])("수채 번짐은 %s도 영어다", (_name, over) => {
    const { container } = watercolor(over);
    expect(hangulOnScreen(container)).toEqual([]);
    expect(screen.getAllByRole("button", { name: /press|Hanji|Canvas/u }).length).toBeGreaterThan(2);
  });

  it("종이마다 영어 이름이 서로 다르고, 색각 미리보기도 모두 영어다", () => {
    watercolor();
    const papers = STUDIO_PAPER_SURFACE_CATALOG.length;
    const labels = [...document.querySelectorAll("details button[aria-pressed]")].map((button) => button.getAttribute("aria-label"));
    expect(labels).toHaveLength(papers);
    expect(new Set(labels).size).toBe(papers);
    cleanup();
    const { container } = render(<StudioColorBlindPreviewToggle value="grayscale" onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "Grayscale preview" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

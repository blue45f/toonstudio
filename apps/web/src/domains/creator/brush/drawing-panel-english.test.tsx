// @vitest-environment jsdom

/** 영어 화면의 그리기 속성(붓 요약·도형 고르기·스마트 도형·색 표·붓 흔들기)에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioApproximateColorPanel } from "../color/StudioApproximateColorPanel";
import { StudioColorHistoryPanel } from "../color/StudioColorHistoryPanel";
import { StudioIntermediateColorPanel } from "../color/StudioIntermediateColorPanel";
import { StudioActiveBrushSummary } from "../StudioActiveBrushSummary";
import { STUDIO_DRAW_SHAPE_PICKER_KINDS, StudioShapePickerGrid, StudioShapePickerStrip, studioShapePickerHint } from "../studio-creative-visuals";
import { QUICKSHAPE_KIND_LABELS } from "../workspace/quickshape-labels";
import { StudioQuickShapePanel } from "../workspace/StudioQuickShapePanel";

import { BRUSH_PRESETS } from "./brush";
import { STUDIO_BRUSH_DEFAULT_RESTORE_FIELDS } from "./studio-brush-default-restore";
import { restoreCurrentStudioBrushDefaults } from "./studio-brush-quick-preset-actions";
import { STUDIO_STABILIZER_MODES } from "./studio-stroke-stabilizer";
import { StudioBrushMutatorControls } from "./StudioBrushMutatorControls";

import type { StudioBrushSnapshot } from "./studio-brush-library";

const HANGUL = /[가-힣]/u;

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 그리기 속성", () => {
  it("붓마다 재료·촉·표면·필압 이름과 설명이 영어다", () => {
    const { container } = render(<>{BRUSH_PRESETS.map(({ id }, index) => <StudioActiveBrushSummary
      key={id} brushId={id} brushName="My brush" color="#336699" opacity={0.5} strokeWidth={6} tipAngle={30} tipRoundness={0.4}
      stabilizer={index % 2 ? 20 : 0} stabilizerMode={STUDIO_STABILIZER_MODES[index % STUDIO_STABILIZER_MODES.length]!.id}
    />)}</>);
    expect(BRUSH_PRESETS.length).toBeGreaterThan(10);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("도형 고르기의 이름·설명·도움말이 영어이고, 고르는 값은 그대로다", () => {
    const onSelect = vi.fn();
    const { container } = render(<><StudioShapePickerGrid activeKind="rect" onSelect={onSelect} /><StudioShapePickerStrip activeKind="line" onSelect={onSelect} showLabels /></>);
    fireEvent.click(screen.getAllByRole("option", { name: "Star" })[0]!);
    expect(onSelect).toHaveBeenCalledWith("star");
    expect(hangulOnScreen(container)).toEqual([]);
    const hints = [...STUDIO_DRAW_SHAPE_PICKER_KINDS, { kind: "unknown", label: "Blob" } as never].map(studioShapePickerHint);
    expect(hints.filter(({ title, description, tip }) => HANGUL.test([title, description, tip].join(" ")))).toEqual([]);
  });

  it("알아본 도형을 영어로 말하면서 맞는 그림을 켠다", () => {
    const { container } = render(<>{Object.values(QUICKSHAPE_KIND_LABELS).map((label) => <StudioQuickShapePanel key={label} active matchedKindLabel={label} onToggleActive={vi.fn()} onCorrectCurrentStroke={vi.fn()} onOpenTutorial={vi.fn()} />)}</>);
    const lit = [...container.querySelectorAll("[data-studio-smart-shape-match]")].map((row) => row.getAttribute("data-studio-smart-shape-match"));
    expect(lit).toEqual(["line", "rect", "circle", "triangle", "poly"]);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("색 표와 붓 흔들기가 영어다", () => {
    const { container } = render(<>
      <StudioIntermediateColorPanel activeColor="#336699" onSelectColor={vi.fn()} />
      <StudioApproximateColorPanel activeColor="#336699" onSelectColor={vi.fn()} />
      <StudioColorHistoryPanel activeColor="#336699" onSelectColor={vi.fn()} history={["#ff0000", "#00ff00"]} onRegisterCurrent={vi.fn()} onClearHistory={vi.fn()} />
      <StudioColorHistoryPanel activeColor="#336699" onSelectColor={vi.fn()} history={[]} onRegisterCurrent={vi.fn()} onClearHistory={vi.fn()} />
      <StudioBrushMutatorControls strokeWidth={6} tipAngle={0} color="#336699" onStrokeWidth={vi.fn()} onTipAngle={vi.fn()} onColor={vi.fn()} />
    </>);
    for (const mode of screen.getAllByRole("button").filter(({ title }) => /changes|Nearby|Hue|Warm|lighter/u.test(title))) { fireEvent.click(mode); expect(hangulOnScreen(container)).toEqual([]); }
    fireEvent.click(screen.getAllByTitle("Clear the color history")[0]!);
    expect(screen.getByText(/Press Clear it to go ahead/u)).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("원본으로 되돌린 붓 설정의 요약이 영어다", async () => {
    const snapshot = { brushId: "pen", strokeWidth: 99, brushOpacity: 0.1, stabilizer: 77, tipAngle: 45, tipRoundness: 0.2, tiltEnabled: true } as unknown as StudioBrushSnapshot;
    const result = await restoreCurrentStudioBrushDefaults({ currentSnapshot: snapshot, savedBrushBaseline: null, onRestoreDefaults: vi.fn() });
    expect(STUDIO_BRUSH_DEFAULT_RESTORE_FIELDS.length).toBeGreaterThan(10);
    expect(result.status).toBe("restored");
    expect(result.summary).toMatch(/^Size · Opacity · .+ and \d+ more$/u);
  });
});

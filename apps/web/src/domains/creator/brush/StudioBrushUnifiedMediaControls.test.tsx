// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { normalizeStudioBrushDynamicsSettings, studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { DEFAULT_STUDIO_BRUSH_UNIFIED_MEDIA_PHYSICS } from "./studio-brush-studio-constants";
import { StudioBrushUnifiedMediaControls } from "./StudioBrushUnifiedMediaControls";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function show(label: string, strokeBlendMode?: string) {
  const settings = normalizeStudioBrushDynamicsSettings({ ...studioBrushDynamicsPresetSettings("ink-particle"), ...(strokeBlendMode ? { strokeBlendMode } : {}) });
  const onSettingsChange = vi.fn<(next: NormalizedStudioBrushDynamicsSettings) => void>();
  render(<StudioBrushUnifiedMediaControls brushId="ink-particle" settings={settings} onSettingsChange={onSettingsChange}
    mediaPhysics={DEFAULT_STUDIO_BRUSH_UNIFIED_MEDIA_PHYSICS} onMediaPhysicsChange={vi.fn()} />);
  const select = screen.getByLabelText<HTMLSelectElement>(label);
  return { select, pick: (value: string) => { fireEvent.change(select, { target: { value } }); return onSettingsChange.mock.calls.at(-1)?.[0]; } };
}

describe("새 획의 혼합 모드 선택 칸", () => {
  it("레이어에 쓰는 모드를 모두 용도로 묶어 보이고, 손가락으로 누를 높이를 지킨다", () => {
    const { select } = show("새 획의 혼합 모드");
    expect([...select.options].map(({ value }) => value).toSorted()).toEqual(STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id).toSorted());
    expect([...select.querySelectorAll("optgroup")].map(({ label }) => label)).toEqual(["기본", "어둡게·그림자", "밝게·빛·발광", "대비·분위기", "색감만 바꾸기"]);
    const darken = within(select).getByRole("group", { name: "어둡게·그림자" });
    expect(within(darken).getAllByRole("option").map(({ textContent }) => textContent)).toEqual(["곱하기", "어둡게", "색상 번", "선형 번", "어두운 색상", "빼기"]);
    expect(select.value).toBe("source-over");
    expect(select.className.split(" ")).toContain("min-h-11");
  });

  it("고른 모드를 브러시에 적고, 보통을 고르면 지운다", () => {
    const { select, pick } = show("새 획의 혼합 모드", "linear-burn");
    expect(select.value).toBe("linear-burn");
    expect(pick("divide")?.strokeBlendMode).toBe("divide");
    expect(pick("source-over")).not.toHaveProperty("strokeBlendMode");
  });

  it("영어로 쓰면 영어 이름이 보인다", () => {
    useI18n.getState().setLang("en");
    const { select } = show("New stroke blend mode");
    expect([...select.querySelectorAll("optgroup")].map(({ label }) => label)).toEqual(["Basic", "Darken", "Lighten", "Contrast", "Color only"]);
    expect([...select.options].filter(({ value }) => ["source-over", "lighter", "linear-dodge"].includes(value)).map(({ textContent }) => textContent)).toEqual(["Normal", "Add (Glow)", "Linear Dodge"]);
  });
});

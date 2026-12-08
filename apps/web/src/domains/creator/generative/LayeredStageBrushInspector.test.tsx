// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LayeredStageBrushInspector, type LayeredStageBrushInspectorProps } from "./LayeredStageBrushInspector";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

it("keeps precise brush controls available and retains their supplied values when changing tools", () => {
  const props: LayeredStageBrushInspectorProps = {
    uid: "brush", tool: "ink-pen", brushSizePx: 16, brushOpacityPct: 70, stabilizationPct: 35,
    pressureThickness: true, pressureCurveId: "curve-2", selectedColorHex: "#232128",
    onToolChange: vi.fn(), onBrushSizeChange: vi.fn(), onBrushOpacityChange: vi.fn(), onStabilizationChange: vi.fn(),
    onPressureThicknessChange: vi.fn(), onPressureCurveChange: vi.fn(), onColorChange: vi.fn(),
  };
  const view = render(<LayeredStageBrushInspector {...props} />);
  expect(screen.getByText("정밀 설정").closest("details")?.open).toBe(false);
  fireEvent.click(screen.getByText("정밀 설정"));
  fireEvent.change(screen.getByRole("slider", { name: /불투명도/ }), { target: { value: "80" } });
  fireEvent.change(screen.getByRole("slider", { name: /선 보정/ }), { target: { value: "55" } });
  fireEvent.click(screen.getByRole("switch", { name: "필압으로 두께 조절" }));
  fireEvent.change(screen.getByRole("combobox", { name: "필압 곡선 프리셋" }), { target: { value: "curve-4" } });
  expect(props.onBrushOpacityChange).toHaveBeenCalledWith(80);
  expect(props.onStabilizationChange).toHaveBeenCalledWith(55);
  expect(props.onPressureThicknessChange).toHaveBeenCalledWith(false);
  expect(props.onPressureCurveChange).toHaveBeenCalledWith("curve-4");
  view.rerender(<LayeredStageBrushInspector {...props} tool="region-select" />);
  expect(screen.queryAllByRole("slider")).toHaveLength(0);
  view.rerender(<LayeredStageBrushInspector {...props} tool="eraser" />);
  fireEvent.click(screen.getByText("정밀 설정"));
  expect((screen.getByRole("slider", { name: /선 보정/ }) as HTMLInputElement).value).toBe("35");
  expect((screen.getByRole("combobox", { name: "필압 곡선 프리셋" }) as HTMLSelectElement).value).toBe("curve-2");
  expect(screen.queryByRole("button", { name: "먹선 블랙" })).toBeNull();
});

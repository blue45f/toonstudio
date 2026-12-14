// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAuthoredEnvironmentCyclesPanel } from "./StudioBg3dAuthoredEnvironmentCyclesPanel";
import {
  STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS,
  STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS,
} from "./studio-bg3d-environment-catalog";

vi.mock("./studio-bg3d-cycles-multipass-compositor", () => ({
  applyStudioBg3dCyclesLayerOverrides: (plan: unknown) => plan,
  buildStudioBg3dCyclesMultiPassPsd: vi.fn(),
}));

afterEach(cleanup);

describe("자체 제작 배경과 Cycles 신규 선택", () => {
  it("실패한 교문과 대체된 구판 쉼터 대신 현재 선택 허용 카드만 배치한다", () => {
    const onAdd = vi.fn();
    render(<StudioBg3dAuthoredEnvironmentCyclesPanel defaultExpanded onAdd={onAdd} />);
    expect(screen.queryByTestId("bg3d-authored-add-ts-bg3d-webtoon_school_gate_module-authored-v1")).toBeNull();
    expect(screen.queryByTestId("bg3d-authored-add-ts-bg3d-webtoon_riverside_park_pavilion-authored-v1")).toBeNull();
    for (const asset of STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS) {
      fireEvent.click(screen.getByTestId(`bg3d-authored-add-${asset.id}`));
      expect(onAdd).toHaveBeenLastCalledWith(asset.id);
    }
    expect(screen.getByTestId("bg3d-authored-add-ts-bg3d-hangang_riverside_pavilion-v2")).toBeTruthy();
  });

  it("Cycles 드롭다운과 초기 배치 대상도 실패한 아파트·학교 옥상을 제외한다", () => {
    const onAdd = vi.fn();
    render(<StudioBg3dAuthoredEnvironmentCyclesPanel defaultExpanded onAdd={onAdd} />);
    fireEvent.click(screen.getByTestId("bg3d-tab-cycles-v6"));
    const select = screen.getByTestId("bg3d-cycles-v6-select");
    if (!(select instanceof HTMLSelectElement)) throw new Error("Cycles select가 필요합니다.");
    expect([...select.options].map((option) => option.value)).toEqual(STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.map((asset) => asset.id));
    expect([...select.options].some((option) => option.value === "ts-bg3d-compact_apartment_interior-v6" || option.value === "ts-bg3d-korean_school_rooftop-v6")).toBe(false);
    fireEvent.click(screen.getByTestId("bg3d-cycles-v6-add-scene"));
    expect(onAdd).toHaveBeenLastCalledWith(STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS[0]?.id);
    expect(screen.getByTestId("bg3d-tab-cycles-v6").textContent).toContain(`${STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length * 4} PNG`);
  });
});

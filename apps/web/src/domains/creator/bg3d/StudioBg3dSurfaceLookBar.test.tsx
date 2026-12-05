// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSurfaceLookBar } from "./StudioBg3dSurfaceLookBar";
import { resetStudioBg3dSurfaceLooks } from "./studio-bg3d-surface-look";

describe("StudioBg3dSurfaceLookBar", () => {
  afterEach(() => {
    cleanup();
    resetStudioBg3dSurfaceLooks();
  });

  it("저장한 색과 재질을 다시 고르면 그 조합으로 바뀐다", () => {
    const onApplyLook = vi.fn();
    render(
      <StudioBg3dSurfaceLookBar
        color="#336699"
        materialId="brick"
        onSelectMaterial={vi.fn()}
        onApplyLook={onApplyLook}
      />,
    );
    fireEvent.change(screen.getByLabelText("표면 조합 이름"), { target: { value: "벽돌" } });
    fireEvent.click(screen.getByRole("button", { name: "조합 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "벽돌" }));
    expect(onApplyLook).toHaveBeenCalledWith({
      id: "surface-look-1",
      label: "벽돌",
      color: "#336699",
      materialId: "brick",
    });
  });
});

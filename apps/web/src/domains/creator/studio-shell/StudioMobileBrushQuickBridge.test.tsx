// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMobileBrushQuickBridge } from "./StudioMobileBrushQuickBridge";

describe("StudioMobileBrushQuickBridge", () => {
  afterEach(cleanup);

  it("keeps a long active brush name readable with or without saved brushes", () => {
    const activeBrushName = "긴이름의커스텀브러시".repeat(8);
    const onOpenDrawSettings = vi.fn();
    const { rerender } = render(
      <StudioMobileBrushQuickBridge activeBrushName={activeBrushName} savedCount={0} onOpenDrawSettings={onOpenDrawSettings} />,
    );

    expect(screen.getByText(activeBrushName).className).toContain("overflow-wrap:anywhere");
    const settings = screen.getByRole("button", { name: "기본 브러시 · 필압 · 굵기 설정 열기" });
    expect(settings.className).toContain("min-h-11");
    fireEvent.click(settings);
    expect(onOpenDrawSettings).toHaveBeenCalledOnce();

    rerender(<StudioMobileBrushQuickBridge activeBrushName={activeBrushName} savedCount={1} onOpenDrawSettings={onOpenDrawSettings} />);
    expect(screen.getByText(`현재 브러시 · ${activeBrushName}`).className).toContain("overflow-wrap:anywhere");
  });
});

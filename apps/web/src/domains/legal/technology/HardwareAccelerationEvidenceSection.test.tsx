// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { HardwareAccelerationEvidenceSection } from "./HardwareAccelerationEvidenceSection";

describe("HardwareAccelerationEvidenceSection", () => {
  it("renders measured SIMD/WASM64 evidence separated from companion roadmap targets and toggles to 10-stage lifecycle view", () => {
    render(
      <MemoryRouter>
        <HardwareAccelerationEvidenceSection />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("hardware-acceleration-evidence-section")).toBeTruthy();
    expect(screen.getByText(/543\.8 MPix\/s/u)).toBeTruthy();
    expect(screen.getByText(/1,334\.9 MPix\/s/u)).toBeTruthy();
    expect(screen.getAllByText(/컴패니언 확장/u).length).toBeGreaterThanOrEqual(2);

    const lifecycleTab = screen.getByRole("button", { name: /웹툰 10단계 실무 공정 정합성/u });
    expect(lifecycleTab.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(lifecycleTab);
    expect(lifecycleTab.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/MMORPG 글로벌 소싱 광장/u)).toBeTruthy();
    expect(screen.getByText(/Rights BOM 게이트/u)).toBeTruthy();
  });
});

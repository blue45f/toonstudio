// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorSymmetrySection } from "../StudioInspectorRulersSection";

/** 인스펙터 묶음은 접힌 채 시작한다(펼침 상태는 저장소에 남는다). 접혀 있으면 머리를 눌러 연다. */
function openSection(): void {
  const header = screen.getAllByRole("button").find((button) => button.getAttribute("aria-expanded") === "false");
  if (header) fireEvent.click(header);
}

function renderSection(symmetryType: "radial" | "kaleidoscope" | "vertical", symmetryRadialCount = 6) {
  return render(
    <StudioInspectorSymmetrySection
      symmetryType={symmetryType}
      symmetryRadialCount={symmetryRadialCount}
      symmetryCenterX={400}
      symmetryCenterY={300}
      canvasH={600}
      setSymmetryType={vi.fn()}
      setSymmetryRadialCount={vi.fn()}
      setSymmetryCenterX={vi.fn()}
      setSymmetryCenterY={vi.fn()}
    />,
  );
}

afterEach(cleanup);

describe("StudioInspectorSymmetrySection", () => {
  it("offers 2 to 32 radial directions, including odd counts such as five petals", () => {
    renderSection("radial", 5);
    openSection();
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    const values = Array.from(select.options).map((option) => Number(option.value));
    expect(values).toEqual([2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32]);
    expect(select.value).toBe("5");
  });

  it("shows the direction count only for radial and kaleidoscope symmetry", () => {
    const kaleidoscope = renderSection("kaleidoscope", 32);
    openSection();
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("32");
    kaleidoscope.unmount();
    renderSection("vertical");
    openSection();
    expect(screen.getByText("중앙 X")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

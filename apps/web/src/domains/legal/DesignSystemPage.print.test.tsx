// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PrintSpecimen } from "./design-print/PrintSpecimen";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("/design 인쇄 원고 견본", () => {
  it("핵이 내보내는 부품을 모두 한 번씩 그린다(라우터 없이도)", () => {
    const { container } = render(<PrintSpecimen />);
    const count = (selector: string) => container.querySelectorAll(selector).length;
    expect(screen.getByRole("heading", { level: 2, name: "인쇄 원고 재료" })).toBeTruthy();
    expect(count(".ps-plate")).toBe(6); // 판 다섯 + 먹
    expect(count(".ps-table tbody tr")).toBe(7); // 먹 · 판 다섯 · 밑그림
    expect(count(".ps-balloons .ms-balloon")).toBe(5);
    expect(count(".ps-sfx .ms-sfx")).toBe(8);
    expect(count(".ps-stamps .ms-stamp")).toBe(8);
    expect(count(".ps-marks .ms-mark")).toBe(7);
    expect(count(".ps-verb")).toBe(14);
    expect(count(".ms-labels .ms-label")).toBe(3);
    // 다시 그리기 단추는 44px 조작 요소(무대 안 하나).
    expect(screen.getByRole("button", { name: "다시 그리기" }).className).toContain("ms-stage__replay");
  });
});

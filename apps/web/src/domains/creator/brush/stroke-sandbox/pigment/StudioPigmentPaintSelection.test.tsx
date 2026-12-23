// @vitest-environment jsdom
/** 안료 혼색 비교 패널의 "맑은 물감(자체)" 항목 시험: 고르기, 눌림 상태, 미리 보기 색, 솔직한 설명. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { createBrushStudioV6PigmentPalette } from "../brush-studio-pigment-provider";
import { StudioPigmentComparison } from "./StudioPigmentComparison";

afterEach(cleanup);

const show = (node: string, onSelect = vi.fn()) => {
  render(<StudioPigmentComparison primary="#fcd300" secondary="#002185" node={node} secondaryActive onSelect={onSelect} />);
  return { onSelect, button: screen.getByRole("button", { name: "맑은 물감(자체) 선택" }) };
};

describe("맑은 물감(자체) 비교 항목", () => {
  it("누르면 새 물감 노드 하나로만 고르고, 보기만 해서는 바뀌지 않는다", () => {
    const { onSelect, button } = show("pigment-latent");
    expect(onSelect).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("pigment-paint");
  });

  it("고른 상태에서는 이 항목만 눌려 있다", () => {
    const { button } = show("pigment-paint");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
  });

  it("가운데 색이 제공자의 팔레트와 같고, 실측과 지어낸 부분을 함께 적는다", () => {
    const { button } = show("pigment-spectral");
    const card = within(button.parentElement ?? document.body);
    expect(card.getByText(createBrushStudioV6PigmentPalette("#fcd300", "#002185", "toonstudio-paint-pigment-v1")[16])).toBeTruthy();
    const note = card.getByText(/물감 네 가지의 농도/u).textContent ?? "";
    expect(note).toContain("혼색 브러시와 같은 계산");
    expect(note).toContain("일부만 실측");
  });
});

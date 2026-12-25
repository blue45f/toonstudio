// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaRolePicker } from "./PlazaRolePicker";
import { rolesInZone, searchRoles } from "./plaza-people-model";
import { PLAZA_ZONE_ORDER } from "./plaza-guild-icons";
import type { ExtendedWebtoonRoleCode, PlazaZoneId } from "./plaza-types";

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function Harness({ initialZone, onChange }: { readonly initialZone?: PlazaZoneId; readonly onChange?: (c: ExtendedWebtoonRoleCode) => void }) {
  const [value, setValue] = useState<ExtendedWebtoonRoleCode | null>(null);
  return (
    <PlazaRolePicker
      value={value}
      idPrefix="t"
      initialZone={initialZone}
      onChange={(code) => {
        setValue(code);
        onChange?.(code);
      }}
    />
  );
}

describe("PlazaRolePicker", () => {
  it("직군 28개가 분야 여섯에 빠짐없이 나뉜다", () => {
    const total = PLAZA_ZONE_ORDER.reduce((sum, zone) => sum + rolesInZone(zone).length, 0);
    expect(total).toBe(28);
    for (const zone of PLAZA_ZONE_ORDER) expect(rolesInZone(zone).length).toBeGreaterThan(0);
  });

  it("분야를 누르면 그 분야 직군이 라디오로 나오고, 고르면 onChange", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect(screen.queryByRole("radio")).toBeNull();
    const zoneButtons = screen.getAllByRole("button", { pressed: false });
    expect(zoneButtons).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "선화·인물" }));
    expect(screen.getByRole("button", { name: "선화·인물" }).getAttribute("aria-pressed")).toBe("true");
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("data-plaza-role-option"))).toEqual([...rolesInZone("character-art")]);
    fireEvent.click(radios[0]);
    expect(onChange).toHaveBeenCalledWith(rolesInZone("character-art")[0]);
    expect(screen.getAllByRole("radio")[0].getAttribute("aria-checked")).toBe("true");
  });

  it("initialZone 이면 그 분야를 펼친 채로 시작한다", () => {
    render(<Harness initialZone="lettering-global" />);
    expect(screen.getByRole("radiogroup", { name: "식자·번역" })).toBeTruthy();
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("data-plaza-role-option"))).toEqual([...rolesInZone("lettering-global")]);
  });

  it("화살표로 옮기면 바로 고르고 초점도 옮긴다(Tab 정지는 하나)", () => {
    const onChange = vi.fn();
    render(<Harness initialZone="coloring-vfx" onChange={onChange} />);
    const codes = rolesInZone("coloring-vfx");
    const radios = screen.getAllByRole("radio");
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith(codes[1]);
    expect(document.activeElement?.getAttribute("data-plaza-role-option")).toBe(codes[1]);
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith(codes[codes.length - 1]);
    const after = screen.getAllByRole("radio");
    expect(after.filter((r) => r.tabIndex === 0).map((r) => r.getAttribute("data-plaza-role-option"))).toEqual([codes[codes.length - 1]]);
  });

  it("검색은 한국어·영어 이름 둘 다로 찾는다", () => {
    expect(searchRoles("채색")).toContain("001.005");
    expect(searchRoles("colorist")).toContain("001.005");
    expect(searchRoles("  Line Art ")).toContain("001.003");
    expect(searchRoles("")).toEqual([]);
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("직군 찾기"), { target: { value: "Colorist" } });
    expect(screen.queryByRole("button", { name: "선화·인물" })).toBeNull();
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("data-plaza-role-option"))).toContain("001.005");
    fireEvent.change(screen.getByLabelText("직군 찾기"), { target: { value: "없는직군zz" } });
    expect(screen.getByText("맞는 직군이 없어요")).toBeTruthy();
  });

  it("분야 카드는 2.5D 작업실 썸네일을, 세부 직군 라디오는 캐스트 초상을 함께 보여 준다", () => {
    const { container } = render(<Harness initialZone="character-art" />);
    expect(container.querySelectorAll("[data-plaza-zone-thumb]")).toHaveLength(6);
    expect(container.querySelectorAll("[data-plaza-cast-portrait]").length).toBe(rolesInZone("character-art").length);
  });

  it("영어 모드에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<Harness initialZone="production-ip" />);
    expect(/[가-힣]/.test(container.textContent ?? "")).toBe(false);
    expect(screen.getByLabelText("Find a role")).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioLiquifyPanel } from "../filter/StudioLiquifyPanel";
import { DEFAULT_RETOUCH_PRESSURE, getRetouchPressure, RETOUCH_PRESSURE_TOOLS, setRetouchPressure } from "./retouch-pressure";
import { RETOUCH_PRESSURE_I18N_EN, RETOUCH_PRESSURE_I18N_KO } from "./retouch-pressure-i18n";
import { StudioDodgeBurnPanel } from "./StudioDodgeBurnPanel";
import { StudioRetouchPressureControls } from "./StudioRetouchPressureControls";
import { StudioSmudgePanel } from "./StudioSmudgePanel";
import { StudioWetMixPanel } from "./StudioWetMixPanel";

afterEach(() => {
  cleanup();
  for (const tool of RETOUCH_PRESSURE_TOOLS) setRetouchPressure(tool, DEFAULT_RETOUCH_PRESSURE);
});

const chip = (name: "크기" | "세기") => screen.getByRole("button", { name: `필압으로 ${name} 조절` });
const minimum = () => screen.getByRole<HTMLInputElement>("slider", { name: /살짝 눌렀을 때/u });

describe("픽셀 붓의 펜 필압 칸", () => {
  it("크기와 세기를 따로 켜고 끄고, 그 붓의 설정만 바꾼다", () => {
    render(<StudioRetouchPressureControls tool="smudge" />);
    expect([chip("크기"), chip("세기")].map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    fireEvent.click(chip("크기"));
    fireEvent.click(chip("세기"));
    expect([chip("크기"), chip("세기")].map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    fireEvent.change(minimum(), { target: { value: "55" } });
    expect(getRetouchPressure("smudge")).toEqual({ size: true, strength: false, minimumPercent: 55 });
    expect(getRetouchPressure("wet-mix")).toEqual(DEFAULT_RETOUCH_PRESSURE);
  });

  it("둘 다 끄면 최소값은 쓸 데가 없으므로 잠근다. 문서가 잠기면 모두 잠근다", () => {
    const { rerender } = render(<StudioRetouchPressureControls tool="smudge" />);
    expect(minimum().disabled).toBe(false);
    fireEvent.click(chip("세기"));
    expect(minimum().disabled).toBe(true);
    rerender(<StudioRetouchPressureControls tool="wet-mix" disabled />);
    expect([chip("크기"), chip("세기"), minimum()].every((control) => (control as HTMLButtonElement).disabled)).toBe(true);
  });

  it("펜으로 그을 때만 달라진다고 알려 준다", () => {
    render(<StudioRetouchPressureControls tool="smudge" />);
    const group = screen.getByRole("group", { name: "펜 필압" });
    expect(document.getElementById(group.getAttribute("aria-describedby")!)?.textContent).toMatch(/펜으로 그을 때만/u);
  });

  it("두 언어의 문구가 짝이 맞는다", () => {
    expect(Object.keys(RETOUCH_PRESSURE_I18N_EN)).toEqual(Object.keys(RETOUCH_PRESSURE_I18N_KO));
  });

  const nothing = vi.fn();
  it.each([
    ["smudge", <StudioSmudgePanel key="s" active={false} radius={20} strength={50} onToggleActive={nothing} onRadiusChange={nothing} onStrengthChange={nothing} />],
    ["dodge-burn", <StudioDodgeBurnPanel
      key="d" active={false} radiusPx={20} hardness={0.5} exposure={50} mode="dodge" range="midtones" sponge="saturate"
      onToggleActive={nothing} onModeChange={nothing} onRangeChange={nothing} onSpongeChange={nothing}
      onRadiusChange={nothing} onHardnessChange={nothing} onExposureChange={nothing}
    />],
    ["wet-mix", <StudioWetMixPanel
      key="w" active={false} radius={20} strength={50} wetness={50} pickup={50} hardness={0.5} paintColor="#ff0000"
      onToggleActive={nothing} onRadiusChange={nothing} onStrengthChange={nothing} onWetnessChange={nothing} onPickupChange={nothing} onHardnessChange={nothing}
    />],
    ["liquify", <StudioLiquifyPanel key="l" active={false} radius={20} strength={50} onToggleActive={nothing} onRadiusChange={nothing} onStrengthChange={nothing} />],
  ] as const)("%s 패널에 있다", (tool, panel) => {
    render(panel);
    fireEvent.click(chip("크기"));
    expect(getRetouchPressure(tool).size).toBe(true);
  });
});

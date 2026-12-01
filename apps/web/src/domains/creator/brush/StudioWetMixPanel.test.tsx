// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWetMixPanel, type StudioWetMixPanelProps } from "../StudioWetMixPanel";

import { getStudioWetMixModelPreference, resetStudioWetMixModelPreference } from "./studio-wet-mix-model";
import { getStudioWetMixTexturePreference, resetStudioWetMixTexturePreference } from "./studio-wet-mix-texture";
import { STUDIO_WET_MIX_TEXTURE_I18N_EN, STUDIO_WET_MIX_TEXTURE_I18N_KO } from "./studio-wet-mix-texture-i18n";

function baseProps(overrides: Partial<StudioWetMixPanelProps> = {}): StudioWetMixPanelProps {
  return {
    active: false,
    radius: 32,
    strength: 60,
    wetness: 55,
    pickup: 45,
    hardness: 0.5,
    paintColor: "#7c5cfc",
    onToggleActive: vi.fn(),
    onRadiusChange: vi.fn(),
    onStrengthChange: vi.fn(),
    onWetnessChange: vi.fn(),
    onPickupChange: vi.fn(),
    onHardnessChange: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  resetStudioWetMixModelPreference();
  resetStudioWetMixTexturePreference();
});

describe("StudioWetMixPanel", () => {
  it("fires the armed toggle and reflects the pressed state", () => {
    const onToggleActive = vi.fn();
    const { rerender } = render(<StudioWetMixPanel {...baseProps({ onToggleActive })} />);

    const toggle = screen.getByRole("button", { name: "물감 섞어 칠하기 켜기" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggleActive).toHaveBeenCalledOnce();

    rerender(<StudioWetMixPanel {...baseProps({ onToggleActive, active: true })} />);
    const off = screen.getByRole("button", { name: "물감 섞어 칠하기 끄기" });
    expect(off.getAttribute("aria-pressed")).toBe("true");
  });

  it("forwards slider changes for size, strength, wetness, pickup, hardness and the texture sliders with readouts", () => {
    const onRadiusChange = vi.fn();
    const onStrengthChange = vi.fn();
    const onWetnessChange = vi.fn();
    const onPickupChange = vi.fn();
    const onHardnessChange = vi.fn();
    render(
      <StudioWetMixPanel
        {...baseProps({
          wetness: 70,
          pickup: 30,
          onRadiusChange,
          onStrengthChange,
          onWetnessChange,
          onPickupChange,
          onHardnessChange,
        })}
      />
    );

    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders).toHaveLength(11);
    expect(screen.getByText("32px")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy(); // 도포량 readout
    expect(screen.getByText("70%")).toBeTruthy(); // 혼색율 readout
    expect(screen.getByText("30%")).toBeTruthy(); // 묻힘율 readout
    expect(screen.getAllByText("50%")).toHaveLength(2); // 경도 0.5 readout, 물감 양 기본 50%

    fireEvent.change(sliders[0]!, { target: { value: "64" } });
    expect(onRadiusChange).toHaveBeenLastCalledWith(64);
    fireEvent.change(sliders[1]!, { target: { value: "80" } });
    expect(onStrengthChange).toHaveBeenLastCalledWith(80);
    fireEvent.change(sliders[2]!, { target: { value: "100" } });
    expect(onWetnessChange).toHaveBeenLastCalledWith(100);
    fireEvent.change(sliders[3]!, { target: { value: "10" } });
    expect(onPickupChange).toHaveBeenLastCalledWith(10);
    fireEvent.change(sliders[4]!, { target: { value: "0.85" } });
    expect(onHardnessChange).toHaveBeenLastCalledWith(0.85);

    // Procreate Wet Mix › Dilution·Charge·Grade·Blur·Blur Jitter·Wetness Jitter: 탭 단위 선택에 쓰고, 호스트가 획을 보낼 때 읽는다.
    expect(screen.getByText("물감 흐림")).toBeTruthy();
    expect(screen.getByText("물감 양")).toBeTruthy();
    fireEvent.change(sliders[5]!, { target: { value: "30" } });
    fireEvent.change(sliders[6]!, { target: { value: "80" } });
    fireEvent.change(sliders[7]!, { target: { value: "20" } });
    fireEvent.change(sliders[8]!, { target: { value: "40" } });
    fireEvent.change(sliders[9]!, { target: { value: "25" } });
    fireEvent.change(sliders[10]!, { target: { value: "60" } });
    expect(getStudioWetMixTexturePreference()).toEqual({
      dilution: 0.3, charge: 0.8, grade: 0.2, blur: 0.4, blurJitter: 0.25, wetnessJitter: 0.6,
    });
    expect(Object.keys(STUDIO_WET_MIX_TEXTURE_I18N_EN).sort()).toEqual(Object.keys(STUDIO_WET_MIX_TEXTURE_I18N_KO).sort());
  });

  it("shows the current paint color as the pigment swatch", () => {
    render(<StudioWetMixPanel {...baseProps({ paintColor: "#ff0044" })} />);
    const swatch = screen.getByTestId("wet-mix-paint-swatch");
    expect(swatch.style.backgroundColor).toBe("rgb(255, 0, 68)");
  });

  it("announces state through the aria-live status line", () => {
    const { rerender } = render(<StudioWetMixPanel {...baseProps()} />);
    expect(screen.getByRole("status").textContent).toContain("준비됨");
    expect(screen.getByRole("status").textContent).toContain("현재 색을 새로 칠");

    rerender(<StudioWetMixPanel {...baseProps({ active: true })} />);
    expect(screen.getByRole("status").textContent).toContain("바닥색 위를 드래그");

    rerender(<StudioWetMixPanel {...baseProps({ active: true, busy: true })} />);
    expect(screen.getByRole("status").textContent).toContain("반영 중");
  });

  it("disables every control at the panel boundary and swallows interactions", () => {
    const props = baseProps({ disabled: true });
    render(<StudioWetMixPanel {...props} />);

    const toggle = screen.getByRole("button", { name: "물감 섞어 칠하기 켜기" }) as HTMLButtonElement;
    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(toggle.disabled).toBe(true);
    expect(sliders.every((slider) => slider.disabled)).toBe(true);
    expect(toggle.className).toContain("pointer-coarse:min-h-11");
    expect(sliders[0]?.className).toContain("pointer-coarse:h-11");

    fireEvent.click(toggle);
    fireEvent.change(sliders[0]!, { target: { value: "64" } });
    expect(props.onToggleActive).not.toHaveBeenCalled();
    expect(props.onRadiusChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("편집용 이미지 복사본");
  });

  it("shows the four mixing models with Korean labels and keeps the default lerp pressed", () => {
    render(<StudioWetMixPanel {...baseProps()} />);
    const group = screen.getByRole("group", { name: "섞는 방식" });
    const chips = Array.from(group.querySelectorAll("button"));
    expect(chips.map((chip) => chip.textContent)).toEqual(["RGB 평균", "분광 물감", "잠재 안료", "빨노파 색상환"]);
    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("true");
    expect(chips.filter((chip) => chip.getAttribute("aria-pressed") === "true")).toHaveLength(1);
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("RGB 값을 그대로 평균");
    // The model chips add no sliders: five base sliders plus the six paint-control sliders.
    expect(screen.getAllByRole("slider")).toHaveLength(11);
  });

  it("selecting a model updates the shared preference read by the stroke host", () => {
    const onMixModelChange = vi.fn();
    render(<StudioWetMixPanel {...baseProps({ onMixModelChange })} />);
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }));
    expect(getStudioWetMixModelPreference()).toBe("latent-pigment");
    expect(onMixModelChange).toHaveBeenCalledWith("latent-pigment");
    expect(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("파랑과 노랑을 섞으면 초록");
  });

  it("supports a controlled model and locks the model chips with the rest of the panel", () => {
    const onMixModelChange = vi.fn();
    const { rerender } = render(
      <StudioWetMixPanel {...baseProps({ mixModel: "spectral-wgm", onMixModelChange })} />,
    );
    expect(screen.getByRole("button", { name: "섞는 방식: 분광 물감" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 빨노파 색상환" }));
    expect(onMixModelChange).toHaveBeenCalledWith("ryb");
    expect(getStudioWetMixModelPreference()).toBe("lerp");

    rerender(<StudioWetMixPanel {...baseProps({ mixModel: "spectral-wgm", onMixModelChange, busy: true })} />);
    const chip = screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);
    fireEvent.click(chip);
    expect(onMixModelChange).toHaveBeenCalledTimes(1);
  });

  it("locks controls while busy without losing the current values", () => {
    const props = baseProps({ active: true, busy: true });
    render(<StudioWetMixPanel {...props} />);

    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders.every((slider) => slider.disabled)).toBe(true);
    expect((screen.getByRole("button", { name: "물감 섞어 칠하기 끄기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(sliders[0]!.value).toBe("32");

    fireEvent.change(sliders[2]!, { target: { value: "90" } });
    expect(props.onWetnessChange).not.toHaveBeenCalled();
  });
});

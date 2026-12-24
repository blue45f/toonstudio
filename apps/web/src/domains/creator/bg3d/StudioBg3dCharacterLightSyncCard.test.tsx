// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS } from "./studio-bg3d-2d-character-light-sync";
import { studioBg3dLightAnglesToDirection } from "./studio-bg3d-light-direction";
import { StudioBg3dCharacterLightSyncCard } from "./StudioBg3dCharacterLightSyncCard";
import { StudioBg3dLightingStudio } from "./StudioBg3dLightingStudio";

import type { StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

const cardSource = readFileSync(
  resolve(import.meta.dirname, "./StudioBg3dCharacterLightSyncCard.tsx"),
  "utf8",
);

const CUSTOM_LIGHTING: StudioBg3dLightingSettings = {
  ambientColor: "#dbe5f0",
  ambientIntensity: 0.58,
  key: {
    color: "#fff0d2",
    direction: studioBg3dLightAnglesToDirection({ azimuthDeg: 38, elevationDeg: 48 }),
    intensity: 1.25,
    castsShadow: true,
  },
  fill: {
    color: "#b9cfee",
    direction: studioBg3dLightAnglesToDirection({ azimuthDeg: -132, elevationDeg: 28 }),
    intensity: 0.38,
    castsShadow: false,
  },
};

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("StudioBg3dCharacterLightSyncCard 및 StudioBg3dLightingStudio 연결", () => {
  it("BG3D 조명 스튜디오 패널 안에 캐릭터 채색 참고 카드와 5종 웹툰 현장 프리셋 칩이 보인다", () => {
    render(
      <StudioBg3dLightingStudio
        lighting={CUSTOM_LIGHTING}
        exposure={1}
        onUpdateLighting={vi.fn()}
        onUpdateExposure={vi.fn()}
      />,
    );

    const card = screen.getByTestId("bg3d-2d-character-light-sync-card");
    expect(card).toBeTruthy();
    expect(within(card).getByText("지금 3D 장면의 빛")).toBeTruthy();
    expect(within(card).getByTestId("bg3d-2d-light-sync-gradient-bar")).toBeTruthy();

    for (const preset of STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS) {
      const chip = screen.getByTestId(`bg3d-2d-light-sync-preset-${preset.id}`);
      expect(chip.textContent).toContain(preset.labelKo);
      expect(chip.textContent).toContain(preset.kelvinLabel);
      expect(chip.className).toContain("min-h-11");
      expect(chip.className).toContain("min-w-11");
    }
  });

  it("웹툰 현장 프리셋 칩 클릭 시 3D 조명·노출을 즉시 갱신하고 선택 상태를 표시한다", () => {
    const onUpdateLighting = vi.fn();
    const onUpdateExposure = vi.fn();
    const onCommitLightingHistory = vi.fn();
    const neonPreset = STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS.find((p) => p.id === "neon-alley")!;

    const view = render(
      <StudioBg3dCharacterLightSyncCard
        lighting={CUSTOM_LIGHTING}
        exposure={1}
        onUpdateLighting={onUpdateLighting}
        onUpdateExposure={onUpdateExposure}
        onCommitLightingHistory={onCommitLightingHistory}
      />,
    );

    fireEvent.click(screen.getByTestId("bg3d-2d-light-sync-preset-neon-alley"));

    expect(onUpdateLighting).toHaveBeenCalledOnce();
    expect(onUpdateLighting).toHaveBeenCalledWith(neonPreset.bg3dLighting);
    expect(onUpdateExposure).toHaveBeenCalledOnce();
    expect(onUpdateExposure).toHaveBeenCalledWith(neonPreset.exposure);
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();

    view.rerender(
      <StudioBg3dCharacterLightSyncCard
        lighting={neonPreset.bg3dLighting}
        exposure={neonPreset.exposure}
        onUpdateLighting={onUpdateLighting}
        onUpdateExposure={onUpdateExposure}
        onCommitLightingHistory={onCommitLightingHistory}
      />,
    );

    expect(
      screen.getByTestId("bg3d-2d-light-sync-preset-neon-alley").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByTestId("bg3d-2d-light-sync-kelvin-badge").textContent).toBe("7800K");
    expect(screen.getByTestId("bg3d-2d-light-sync-rim-readout").textContent).toContain("가산(add)");
  });

  it("그림에 넣지 않는 값이라 «적용»이라고 하지 않고, 이 브라우저에 아무것도 적지 않는다", () => {
    // 전에는 «2D 캐릭터 광원 동기화»를 누르면 «적용됨»이라고 했지만 그 값을 받는 화면이 없었다.
    const sunset = STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS.find((p) => p.id === "sunset")!;
    const write = vi.spyOn(Storage.prototype, "setItem");
    render(
      <StudioBg3dCharacterLightSyncCard
        lighting={sunset.bg3dLighting}
        exposure={sunset.exposure}
        onUpdateLighting={vi.fn()}
        onUpdateExposure={vi.fn()}
      />,
    );

    const card = screen.getByTestId("bg3d-2d-character-light-sync-card");
    const buttons = within(card).getAllByRole("button");
    expect(buttons).toHaveLength(STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS.length);
    for (const button of buttons) fireEvent.click(button);
    expect(card.textContent).not.toMatch(/적용됨|동기화/u);
    expect(card.textContent).toContain("그림에는 저절로 칠해지지 않아요");
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });

  it("disabled 상태에서 모든 프리셋 칩이 비활성화되고 ko/en 문구 전환이 동작한다", () => {
    const onUpdateLighting = vi.fn();
    const view = render(
      <StudioBg3dCharacterLightSyncCard
        lighting={CUSTOM_LIGHTING}
        exposure={1}
        disabled
        onUpdateLighting={onUpdateLighting}
        onUpdateExposure={vi.fn()}
      />,
    );

    for (const preset of STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS) {
      const chip = screen.getByTestId(
        `bg3d-2d-light-sync-preset-${preset.id}`,
      ) as HTMLButtonElement;
      expect(chip.disabled).toBe(true);
      fireEvent.click(chip);
    }
    expect(onUpdateLighting).not.toHaveBeenCalled();

    act(() => {
      useI18n.getState().setLang("en");
    });
    view.rerender(
      <StudioBg3dCharacterLightSyncCard
        lighting={CUSTOM_LIGHTING}
        exposure={1}
        onUpdateLighting={onUpdateLighting}
        onUpdateExposure={vi.fn()}
      />,
    );
    expect(screen.getByText("Shading reference for characters")).toBeTruthy();
    expect(screen.getByTestId("bg3d-2d-character-light-sync-card").textContent).not.toMatch(/[가-힣]/u);
  });

  it("안티슬롭·Calm Atelier 크롬 계약을 준수한다(원시 색상·sub-12px·장식 Sparkles·금지 모션 0건)", () => {
    expect(cardSource).not.toMatch(
      /\b(?:bg|text|border|ring|from|to|via|shadow|accent)-(?:white|black|slate|amber|rose|sky|emerald|violet|fuchsia|red|green|blue|yellow|orange|indigo|purple|pink|cyan|teal|zinc|gray|neutral)(?:-[0-9]{2,3})?/u,
    );
    expect(cardSource).not.toMatch(/\b(?:transition-all|hover:scale-|animate-pulse|font-black)\b/u);
    expect(cardSource).not.toMatch(/text-\[(?:9px|10px|0\.6rem|0\.625rem)\]/u);
    expect(cardSource).not.toContain("<Sparkles");
    expect(cardSource).not.toMatch(
      /[\u{1F300}-\u{1FAFF}\u2600-\u2601\u263D-\u263E\u2694\u2728\u274C\u2705]/u,
    );
  });
});

// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_BG3D_GENRE_SCENE_PACK_BUNDLE_LINKS } from "./studio-bg3d-genre-scene-pack-links";
import {
  STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS,
  resolveStudioBg3dHdriEnvironmentLocalUrl,
} from "./studio-bg3d-hdri-environment-assets";
import {
  STUDIO_BG3D_HDRI_LIGHTING_PRESETS,
  getStudioBg3dHdriLightingPreset,
} from "./studio-bg3d-hdri-lighting-presets";
import { STUDIO_BG3D_SCENE_COMPOSITION_PRESETS } from "./studio-bg3d-scene-composition-presets";
import { StudioBg3dLightingStudio } from "./StudioBg3dLightingStudio";
import { StudioBg3dSceneCompositionPresetPanel } from "./StudioBg3dSceneCompositionPresetPanel";

import type { StudioBg3dLightingStudioProps } from "./StudioBg3dLightingStudio";

import type {
  StudioBg3dCameraSettings,
  StudioBg3dLightingSettings,
} from "./studio-bg3d-scene-document";

// 무거운 패널 렌더가 병렬 실행 부하에서 5초를 넘길 수 있어 타임아웃을 늘립니다.
vi.setConfig({ testTimeout: 30000 });

const daylight = getStudioBg3dHdriLightingPreset("daylight")!;
const PUBLIC_ROOT = resolve(import.meta.dirname, "../../../../public");

function renderStudio(overrideLighting?: StudioBg3dLightingSettings) {
  const onUpdateLighting = vi.fn();
  const onUpdateExposure = vi.fn();
  const onCommitLightingHistory = vi.fn();
  const onApplyHdriSunTime = vi.fn();
  const onLinkHdriWeatherPreset = vi.fn();
  const props: StudioBg3dLightingStudioProps = {
    lighting: overrideLighting ?? daylight.lighting,
    exposure: daylight.exposure,
    onUpdateLighting,
    onUpdateExposure,
    onCommitLightingHistory,
    onApplyHdriSunTime,
    onLinkHdriWeatherPreset,
  };
  const view = render(<StudioBg3dLightingStudio {...props} />);
  return { view, props, onUpdateLighting, onUpdateExposure, onCommitLightingHistory, onApplyHdriSunTime, onLinkHdriWeatherPreset };
}

describe("StudioBg3dLightingStudio HDRI gallery", () => {
  afterEach(cleanup);

  it("verifies all 6 bundled Poly Haven .hdr files exist in public/assets/3d/hdri with matching byteSize, md5, and RADIANCE header", () => {
    expect(STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS).toHaveLength(3);
    for (const asset of STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS) {
      for (const tier of ["1k", "2k"] as const) {
        const meta = asset.files[tier];
        const publicUrl = resolveStudioBg3dHdriEnvironmentLocalUrl(asset, tier);
        const filePath = resolve(PUBLIC_ROOT, publicUrl.replace(/^\//u, ""));
        expect(existsSync(filePath), `missing HDR file: ${publicUrl}`).toBe(true);
        const stat = statSync(filePath);
        expect(stat.size).toBe(meta.byteSize);
        const buffer = readFileSync(filePath);
        expect(buffer.subarray(0, 10).toString("ascii")).toBe("#?RADIANCE");
        const md5 = createHash("md5").update(buffer).digest("hex");
        expect(md5).toBe(meta.md5);
      }
    }
  });

  it("renders 4 HDRI presets with bilingual labels and tooltips", () => {
    renderStudio();
    expect(screen.getByText("HDRI 조명 프리셋")).toBeDefined();
    for (const preset of STUDIO_BG3D_HDRI_LIGHTING_PRESETS) {
      const button = screen.getByTestId(`bg3d-hdri-lighting-preset-${preset.id}`);
      expect(button.getAttribute("aria-pressed")).toBe(
        preset.id === "daylight" ? "true" : "false",
      );
      expect(button.getAttribute("title")).toBe(preset.tooltipKo);
    }
  });

  it("applies lighting, exposure, sun time and weather link on preset click", () => {
    const { onUpdateLighting, onUpdateExposure, onCommitLightingHistory, onApplyHdriSunTime, onLinkHdriWeatherPreset } = renderStudio();
    const twilight = getStudioBg3dHdriLightingPreset("twilight")!;

    fireEvent.click(screen.getByTestId("bg3d-hdri-lighting-preset-twilight"));

    expect(onUpdateLighting).toHaveBeenCalledOnce();
    expect(onUpdateLighting).toHaveBeenCalledWith(twilight.lighting);
    expect(onUpdateExposure).toHaveBeenCalledOnce();
    expect(onUpdateExposure).toHaveBeenCalledWith(twilight.exposure);
    expect(onApplyHdriSunTime).toHaveBeenCalledOnce();
    expect(onApplyHdriSunTime).toHaveBeenCalledWith(twilight.sunTimeHours);
    expect(onLinkHdriWeatherPreset).toHaveBeenCalledOnce();
    expect(onLinkHdriWeatherPreset).toHaveBeenCalledWith(
      twilight.weatherPresetId,
      twilight.sunTimeHours,
    );
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();
  });

  it("marks the resolved HDRI preset in the summary line and shows the weather badge", () => {
    const lighting = daylight.lighting satisfies StudioBg3dLightingSettings;
    render(
      <StudioBg3dLightingStudio
        lighting={lighting}
        exposure={daylight.exposure}
        linkedWeatherPresetId={daylight.weatherPresetId}
        onUpdateLighting={vi.fn()}
        onUpdateExposure={vi.fn()}
      />,
    );
    expect(screen.getByText("날씨 연동 중")).toBeDefined();
    expect(screen.getByTestId("bg3d-hdri-lighting-preset-daylight").getAttribute("aria-pressed")).toBe("true");
  });

  it("works without the optional sun-time and weather callbacks", () => {
    const onUpdateLighting = vi.fn();
    const onUpdateExposure = vi.fn();
    render(
      <StudioBg3dLightingStudio
        lighting={daylight.lighting}
        exposure={daylight.exposure}
        onUpdateLighting={onUpdateLighting}
        onUpdateExposure={onUpdateExposure}
      />,
    );
    fireEvent.click(screen.getByTestId("bg3d-hdri-lighting-preset-night"));
    expect(onUpdateLighting).toHaveBeenCalledOnce();
    expect(onUpdateExposure).toHaveBeenCalledOnce();
  });

  it("switches HDRI environment map between procedural and Poly Haven .hdr assets and updates intensity, rotation, and background sky toggle", () => {
    const { onUpdateLighting, onCommitLightingHistory } = renderStudio({
      ...daylight.lighting, environment: { source: "procedural", assetId: null, intensity: 1, rotationDegrees: 0, useAsBackground: false },
    });
    const hdriSection = screen.getByTestId("bg3d-hdri-environment-controls");
    expect(within(hdriSection).getByText("하늘과 반사광")).toBeDefined();
    expect(within(hdriSection).queryByRole("switch")).toBeNull();
    expect(within(hdriSection).queryByLabelText("HDRI 수평 회전")).toBeNull();
    fireEvent.change(within(hdriSection).getByLabelText("하늘 반사광 세기", { selector: "input" }), { target: { value: "0.2" } });
    expect(onUpdateLighting).toHaveBeenCalledWith({
      environment: { source: "procedural", assetId: null, intensity: 0.2, rotationDegrees: 0, useAsBackground: false },
    });

    // Select cobblestone-street-night HDRI map
    const nightHdriButton = screen.getByTestId("bg3d-hdri-map-cobblestone-street-night");
    fireEvent.click(nightHdriButton);
    expect(onUpdateLighting).toHaveBeenCalledWith({
      environment: {
        source: "hdri",
        assetId: "cobblestone-street-night",
        intensity: 1,
        rotationDegrees: 0,
        useAsBackground: false,
      },
    });
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();

    // Re-render with konigsallee selected and test procedural switch + sliders + toggle
    cleanup();
    const activeHdriLighting: StudioBg3dLightingSettings = {
      ...daylight.lighting,
      environment: {
        source: "hdri",
        assetId: "konigsallee",
        intensity: 1.25,
        rotationDegrees: 90,
        useAsBackground: false,
      },
    };
    const next = renderStudio(activeHdriLighting);
    expect(
      screen.getByTestId("bg3d-hdri-map-konigsallee").getAttribute("aria-pressed"),
    ).toBe("true");

    const rotationSlider = screen.getByLabelText("HDRI 수평 회전", { selector: "input" });
    fireEvent.change(rotationSlider, { target: { value: "180" } });
    expect(next.onUpdateLighting).toHaveBeenCalledWith({
      environment: {
        source: "hdri",
        assetId: "konigsallee",
        intensity: 1.25,
        rotationDegrees: 180,
        useAsBackground: false,
      },
    });

    const bgToggle = within(screen.getByTestId("bg3d-hdri-environment-controls")).getByRole(
      "switch",
    );
    fireEvent.click(bgToggle);
    expect(next.onUpdateLighting).toHaveBeenCalledWith({
      environment: {
        source: "hdri",
        assetId: "konigsallee",
        intensity: 1.25,
        rotationDegrees: 90,
        useAsBackground: true,
      },
    });

    fireEvent.click(screen.getByTestId("bg3d-hdri-map-procedural"));
    expect(next.onUpdateLighting).toHaveBeenCalledWith({
      environment: {
        source: "procedural",
        assetId: null,
        intensity: 1.25,
        rotationDegrees: 90,
        useAsBackground: false,
      },
    });
  });

  it("환경 네 가지를 인물 미리보기와 이름으로 보여 주고 이미지 오류가 나도 선택할 수 있다", () => {
    const { onUpdateLighting, onCommitLightingHistory } = renderStudio({
      ...daylight.lighting,
      environment: { source: "procedural", assetId: null, intensity: 0.7, rotationDegrees: 42, useAsBackground: true },
    });
    screen.getByTestId("bg3d-lighting-studio").setAttribute("open", "");
    const section = within(screen.getByTestId("bg3d-hdri-environment-controls"));
    expect(section.queryByTestId("bg3d-hdri-portrait-intensity")).toBeNull();
    expect(section.getAllByRole("button")).toHaveLength(4);
    for (const asset of [null, ...STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS]) {
      const id = asset?.id ?? "procedural";
      const card = section.getByTestId(`bg3d-hdri-map-${id}`);
      expect(card.textContent).toBe(asset?.labelKo ?? "장면 하늘");
      expect(card.getAttribute("aria-pressed")).toBe(String(asset === null));
      const image = card.querySelector("img");
      if (!image) throw new Error(`${id} 인물 미리보기가 없습니다.`);
      const url = "/assets/3d/characters/thumbnails/manuscript-v1/sample-vrm.webp";
      expect(image.getAttribute("src")).toBe(url);
      expect(image.getAttribute("alt")).toBe("");
      expect(image.getAttribute("loading")).toBe("lazy");
      expect(image.style.filter).toContain("contrast");
      const file = readFileSync(resolve(PUBLIC_ROOT, url.slice(1)));
      expect(file.toString("ascii", 8, 16)).toBe("WEBPVP8X");
      expect([file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1]).toEqual([800, 800]);
      card.focus();
      expect(document.activeElement).toBe(card);
      fireEvent.error(image);
      expect(card.querySelector("img")).toBeNull();
    }
    fireEvent.click(section.getByTestId("bg3d-hdri-map-procedural"));
    expect(onCommitLightingHistory).not.toHaveBeenCalled();
    fireEvent.click(section.getByRole("button", { name: "실내 · 낮 HDRI 환경광 맵 선택" }));
    expect(onUpdateLighting).toHaveBeenCalledExactlyOnceWith({
      environment: { source: "hdri", assetId: "combination-room", intensity: 0.7, rotationDegrees: 42, useAsBackground: true },
    });
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();
  });

  it.each([
    { assetId: "combination-room", intensity: 0.35 },
    { assetId: "cobblestone-street-night", intensity: 0.25 },
    { assetId: "konigsallee", intensity: 0.45 },
  ] as const)("$assetId 인물용 밝기는 요청할 때만 환경광 세기 하나를 바꾸고 이력을 한 번 남긴다", ({ assetId, intensity }) => {
    const environment = { source: "hdri", assetId, intensity: 1.2, rotationDegrees: 105, useAsBackground: true } as const;
    const {
      view, props, onUpdateLighting, onCommitLightingHistory, onUpdateExposure, onApplyHdriSunTime, onLinkHdriWeatherPreset,
    } = renderStudio({ ...daylight.lighting, environment });
    screen.getByTestId("bg3d-lighting-studio").setAttribute("open", "");
    const section = within(screen.getByTestId("bg3d-hdri-environment-controls"));
    const slider = section.getByLabelText("HDRI 환경광 세기", { selector: "input" });
    expect(slider.getAttribute("aria-valuetext")).toBe("1.20×");
    const apply = section.getByRole("button", { name: `인물용 밝기 맞추기 ${intensity.toFixed(2)}×` });
    view.rerender(<StudioBg3dLightingStudio {...props} disabled />);
    for (const button of section.getAllByRole("button")) {
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
    }
    expect(onUpdateLighting).not.toHaveBeenCalled();
    expect(onCommitLightingHistory).not.toHaveBeenCalled();

    view.rerender(<StudioBg3dLightingStudio {...props} />);
    fireEvent.click(apply);
    const adjusted = { ...environment, intensity };
    expect(onUpdateLighting).toHaveBeenCalledExactlyOnceWith({ environment: adjusted });
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();
    view.rerender(<StudioBg3dLightingStudio {...props} lighting={{ ...props.lighting, environment: adjusted }} />);
    expect(slider.getAttribute("aria-valuetext")).toBe(`${intensity.toFixed(2)}×`);
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.click(apply);
    expect(onUpdateLighting).toHaveBeenCalledOnce();
    expect(onCommitLightingHistory).toHaveBeenCalledOnce();
    expect(onUpdateExposure).not.toHaveBeenCalled();
    expect(onApplyHdriSunTime).not.toHaveBeenCalled();
    expect(onLinkHdriWeatherPreset).not.toHaveBeenCalled();
  });

  it("renders StudioBg3dSceneCompositionPresetPanel with 16 genre packs, Creator Bundle badges, and mounts in StudioBg3dViewPanelContent", () => {
    const baseCamera: StudioBg3dCameraSettings = {
      position: [4, 3, 6],
      target: [0, 0.6, 0],
      fovDegrees: 50,
      projection: "perspective",
      zoom: 1,
    };
    const onApplyScenePack = vi.fn();
    render(
      <StudioBg3dSceneCompositionPresetPanel
        camera={baseCamera}
        lighting={daylight.lighting}
        exposure={daylight.exposure}
        onApplyScenePack={onApplyScenePack}
      />,
    );

    const panel = screen.getByTestId("bg3d-scene-composition-presets");
    expect(panel).toBeDefined();
    for (const preset of STUDIO_BG3D_SCENE_COMPOSITION_PRESETS) {
      expect(screen.getByTestId(`bg3d-scene-composition-preset-${preset.id}`)).toBeDefined();
    }
    for (const bundleLink of STUDIO_BG3D_GENRE_SCENE_PACK_BUNDLE_LINKS) {
      const badge = screen.getByTestId(`bg3d-scene-pack-bundle-link-${bundleLink.presetId}`);
      expect(badge.textContent).toContain(`번들 팩 ${bundleLink.packs.length}종`);
      expect(badge.textContent).toContain(`소재 ${bundleLink.totalPlaceable}개`);
    }

    fireEvent.click(screen.getByTestId("bg3d-scene-composition-preset-fantasy-forest-shrine"));
    expect(onApplyScenePack).toHaveBeenCalledOnce();
    expect(onApplyScenePack.mock.calls[0]?.[0]?.presetId).toBe("fantasy-forest-shrine");

    const viewPanelSource = readFileSync(
      resolve(import.meta.dirname, "StudioBg3dViewPanelContent.tsx"),
      "utf8",
    );
    expect(viewPanelSource).toContain("<StudioBg3dSceneCompositionPresetPanel");
    expect(viewPanelSource).toContain("onApplyScenePack={(result) => {");
  });
});


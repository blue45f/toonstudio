// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BoxGeometry } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import {
  STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS,
  applyStudioBg3dWebtoonAtmospherePresetToDocument,
  resolveStudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePreset,
} from "./studio-bg3d-lighting-studio";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { DEFAULT_STUDIO_BG3D_SECTION_PLANE_STATE } from "./studio-bg3d-section-plane";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG, evaluateCameraWallCutaway } from "./studio-bg3d-wall-cutaway-runtime";
import { StudioBg3dLightingStudio } from "./StudioBg3dLightingStudio";
import { StudioBg3dLiveInkStagePane } from "./StudioBg3dLiveInkStagePane";
import { StudioBg3dProfessionalWorkspace } from "./StudioBg3dProfessionalWorkspace";
import { StudioBg3dStageStepperBar } from "./StudioBg3dStageStepperBar";
import { StudioBg3dWebtoonAtmosphereStrip } from "./StudioBg3dWebtoonAtmosphereStrip";
import { evaluateStudioBg3dSectionCapCoordination } from "./studio-bg3d-section-cap-coordination";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("AC-005 Snaptoon 7 webtoon atmosphere presets & 1-click wall cutaway + section cap coordination", () => {
  it("defines all 7 webtoon atmosphere presets (아침·낮·노을·밤·비·눈·역광) with atomic lighting, fog, ink weight, and weather", () => {
    const ids = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.map((preset) => preset.id);
    const labels = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.map((preset) => preset.labelKo);
    expect(ids).toEqual(["morning", "day", "sunset", "night", "rain", "snow", "backlight"]);
    expect(labels).toEqual(["아침", "낮", "노을", "밤", "비", "눈", "역광"]);

    for (const preset of STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS) {
      const applied = applyStudioBg3dWebtoonAtmospherePresetToDocument(
        DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
        preset.id,
      );
      expect(applied).not.toBeNull();
      expect(applied!.lighting.key.color.toLowerCase()).toBe(preset.lighting.key.color.toLowerCase());
      expect(applied!.render.exposure).toBeCloseTo(preset.exposure, 3);
      expect(applied!.render.toneMapping).toBe("aces");
      expect(applied!.background.mode).toBe("sky-preset");
      expect(applied!.background.fogEnabled).toBe(preset.fog.active);
      expect(applied!.background.fogNear).toBeCloseTo(preset.fog.near, 3);
      expect(applied!.background.fogFar).toBeCloseTo(preset.fog.far, 3);
      expect(applied!.output.line.widthPx).toBeCloseTo(preset.inkLineWeightPx, 2);

      const resolved = resolveStudioBg3dWebtoonAtmospherePreset(applied!);
      expect(resolved?.id).toBe(preset.id);
    }

    const rain = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.find((p) => p.id === "rain")!;
    const snow = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.find((p) => p.id === "snow")!;
    const backlight = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.find((p) => p.id === "backlight")!;
    expect(rain.weather.precipitationKind).toBe("rain");
    expect(rain.fog.density).toBeGreaterThan(0.5);
    expect(snow.weather.precipitationKind).toBe("snow");
    expect(backlight.inkLineWeightPx).toBeGreaterThanOrEqual(2.5);

    // 투명 배경이 켜진 문서에서는 분위기 프리셋을 바꿔도 투명 배경 설정이 덮어씌워지지 않는다.
    const transparentSource = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      background: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background, mode: "transparent" as const },
      output: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, transparentBackground: true },
    };
    const transparentApplied = applyStudioBg3dWebtoonAtmospherePresetToDocument(
      transparentSource,
      "sunset",
    );
    expect(transparentApplied?.background.mode).toBe("transparent");
    expect(transparentApplied?.output.transparentBackground).toBe(true);
  });

  it("renders and applies all 7 webtoon moods in StudioBg3dLightingStudio", () => {
    const onApplyWebtoonAtmosphere = vi.fn();
    render(
      <StudioBg3dLightingStudio
        lighting={DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.lighting}
        exposure={DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.render.exposure}
        activeWebtoonAtmosphereId="morning"
        onUpdateLighting={vi.fn()}
        onUpdateExposure={vi.fn()}
        onApplyWebtoonAtmosphere={onApplyWebtoonAtmosphere}
      />,
    );

    const section = screen.getByTestId("studio-bg3d-lighting-webtoon-atmosphere");
    expect(section).toBeDefined();
    expect(screen.getByTestId("studio-bg3d-lighting-mood-morning").getAttribute("aria-pressed")).toBe("true");

    for (const preset of STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS) {
      fireEvent.click(screen.getByTestId(`studio-bg3d-lighting-mood-${preset.id}`));
    }
    expect(onApplyWebtoonAtmosphere).toHaveBeenCalledTimes(7);
    const appliedIds = onApplyWebtoonAtmosphere.mock.calls.map(
      (call) => (call[0] as StudioBg3dWebtoonAtmospherePreset).id,
    );
    expect(appliedIds).toEqual(["morning", "day", "sunset", "night", "rain", "snow", "backlight"]);
  });

  it("provides 1-click 7-mood switching and 1-click auto-hide occluding walls in StudioBg3dProfessionalWorkspace", async () => {
    const onApplyWebtoonAtmosphere = vi.fn();
    const onWallCutawayConfigChange = vi.fn();

    render(
      <MemoryRouter initialEntries={["/studio/bg3d"]}>
        <StudioBg3dProfessionalWorkspace
          outliner={<div>outliner</div>}
          viewport={<div>viewport</div>}
          inspector={<div>inspector</div>}
          onApplyWebtoonAtmosphere={onApplyWebtoonAtmosphere}
          onWallCutawayConfigChange={onWallCutawayConfigChange}
        />
      </MemoryRouter>,
    );

    // 7종 웹툰 분위기 프리셋 바 즉시 1클릭 전환
    for (const preset of STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS) {
      const btn = screen.getByTestId(`studio-bg3d-mood-preset-${preset.id}`);
      fireEvent.click(btn);
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    }
    expect(onApplyWebtoonAtmosphere).toHaveBeenCalledTimes(7);
    expect(screen.getByTestId("studio-bg3d-active-atmosphere-summary").textContent).toContain("2.6px");

    // 1클릭 가림 벽 자동 숨김 토글 (초기에는 세부 토글 컴포넌트 마운트 안 됨)
    expect(screen.queryByTestId("studio-bg3d-wall-cutaway-toggle")).toBeNull();
    const cutawayBtn = screen.getByTestId("studio-bg3d-toolbar-wall-cutaway-btn");
    expect(cutawayBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(cutawayBtn);
    expect(cutawayBtn.getAttribute("aria-pressed")).toBe("false");
    expect(onWallCutawayConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );

    // 세부 설정 팝오버 클릭 시 StudioBg3dWallCutawayToggle 지연 마운트 + 모바일에서도 '벽 설정' 라벨 상시 노출
    const wallSettingsBtn = screen.getByTestId("studio-bg3d-toolbar-wall-cutaway-settings-btn");
    expect(wallSettingsBtn.textContent).toContain("벽 설정");
    expect(wallSettingsBtn.innerHTML).not.toContain("hidden sm:inline");
    fireEvent.click(wallSettingsBtn);
    await waitFor(() => {
      expect(screen.getByTestId("studio-bg3d-wall-cutaway-toggle")).toBeDefined();
    });

    // 통합 도구 드로어 수납 검증: 장면 프리셋·기본 배치 등 2차 도구는 드로어 안에 접혀 있다가 '단계·조명·배치' 클릭 시 펼침
    const toolsDrawer = screen.getByTestId("studio-bg3d-tools-drawer");
    const scenePresetBtn = screen.getByRole("button", { name: "장면" });
    const resetLayoutBtn = screen.getByRole("button", { name: "기본 배치" });
    expect(toolsDrawer.className).toContain("hidden");
    expect(toolsDrawer.contains(scenePresetBtn)).toBe(true);
    expect(toolsDrawer.contains(resetLayoutBtn)).toBe(true);

    const moreToolsBtn = screen.getByTestId("studio-bg3d-mobile-more-tools-btn");
    expect(moreToolsBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(moreToolsBtn);
    expect(moreToolsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(toolsDrawer.className).not.toContain("hidden");
  });

  it("coordinates section planes with wall cutaway and generates closed solid section cap geometry", () => {
    const activeSection = {
      ...DEFAULT_STUDIO_BG3D_SECTION_PLANE_STATE,
      enabled: true,
      axis: "y" as const,
      offset: 1.2,
    };
    const geometry = new BoxGeometry(4, 3, 6).translate(0, 1.5, 0);
    const index = geometry.getIndex();
    if (!index) throw new Error("검증용 메시의 삼각형 인덱스가 없어요.");
    const result = evaluateStudioBg3dSectionCapCoordination(
      activeSection,
      DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
      {
        mesh: { positions: Float32Array.from(geometry.getAttribute("position").array), indices: Uint32Array.from(index.array) },
        cutawayEvaluation: evaluateCameraWallCutaway({ camera: { position: [0, 1.6, 5.2], target: [0, 1.2, 0] }, room: { center: [0, 1.5, 0], size: [4, 3, 6] } }),
      },
    );
    geometry.dispose();

    expect(result.summary.enabled).toBe(true);
    expect(result.summary.cutawayEnabled).toBe(true);
    expect(result.summary.activeSectionPlaneCount).toBe(1);
    expect(result.summary.cutawayHiddenWallCount).toBeGreaterThanOrEqual(1);
    expect(result.summary.effectiveRenderStrategy).toBe("cutaway-plus-section-caps");
    expect(result.summary.capLoopCount).toBeGreaterThanOrEqual(1);
    expect(result.summary.capTriangleCount).toBeGreaterThanOrEqual(2);
    expect(result.summary.capAreaM2).toBeCloseTo(24);
    expect(result.capPositions).not.toBeNull();
    expect(result.capIndices).not.toBeNull();
  });

  it("실제 입력 메시가 없으면 기준 상자나 가짜 단면 면적을 만들지 않는다", () => {
    const result = evaluateStudioBg3dSectionCapCoordination({ ...DEFAULT_STUDIO_BG3D_SECTION_PLANE_STATE, enabled: true }, DEFAULT_BG3D_WALL_CUTAWAY_CONFIG);
    expect(result.capPositions).toBeNull();
    expect(result.capIndices).toBeNull();
    expect(result.summary).toMatchObject({ capLoopCount: 0, capTriangleCount: 0, capAreaM2: 0, cutawayHiddenWallCount: 0 });
  });

  it("switches ko/en copy at runtime across LiveInkStagePane, StageStepperBar, and WebtoonAtmosphereStrip via useBilingual", () => {
    useI18n.getState().setLang("ko");
    render(
      <>
        <StudioBg3dLiveInkStagePane captureSnapshot={null} mode="live-ink-only" onRequestCapture={vi.fn()} />
        <StudioBg3dStageStepperBar
          activeStage="live-ink"
          onSelectStage={vi.fn()}
          wallCutawayConfig={DEFAULT_BG3D_WALL_CUTAWAY_CONFIG}
          onToggleWallCutaway={vi.fn()}
          onChangeWallCutawayConfig={vi.fn()}
        />
        <StudioBg3dWebtoonAtmosphereStrip variant="toolbar" activePresetId="morning" onSelectPreset={vi.fn()} />
      </>,
    );

    expect(screen.getByText("실시간 라이브 선화 패스 대기 중")).toBeTruthy();
    expect(screen.getByText("가림 벽 자동 숨김")).toBeTruthy();
    expect(screen.getByText("분위기 7종")).toBeTruthy();

    act(() => {
      useI18n.getState().setLang("en");
    });

    expect(screen.getByText("Live Ink pass ready")).toBeTruthy();
    expect(screen.getByText("Auto-hide walls")).toBeTruthy();
    expect(screen.getByText("7 Moods")).toBeTruthy();
  });
});

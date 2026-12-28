// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Camera } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  DEFAULT_POSER_FINE_TUNE_VALUES,
  POSER_PHOTO_PRESETS,
  resolveCameraLensFromFov,
  resolveLightingFromCoordinates,
  resolveQuickCameraLensFromAngle,
  resolveTimeOfDayFromLightingMood,
} from "./poser-photo-presets";
import { PoserPhotoPresetGallery } from "./PoserPhotoPresetGallery";
import { StudioPoserPageTools } from "./StudioPoserPageHeader";
import { STUDIO_MANNEQUIN_POSE_PRESETS } from "./studio-mannequin-poses";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("poser-photo-presets catalog & resolvers", () => {
  it("6종 사진형 프리셋이 모두 검증된 마네킹 포즈 라이브러리 ID를 가리킨다", () => {
    expect(POSER_PHOTO_PRESETS).toHaveLength(6);
    const validPoseIds = new Set(STUDIO_MANNEQUIN_POSE_PRESETS.map((preset) => preset.id));

    for (const preset of POSER_PHOTO_PRESETS) {
      expect(validPoseIds.has(preset.posePresetId), `missing posePresetId: ${preset.posePresetId}`).toBe(true);
      expect(HANGUL.test(preset.labelEn)).toBe(false);
      expect(HANGUL.test(preset.captionEn)).toBe(false);
      expect(HANGUL.test(preset.badgeEn)).toBe(false);
    }

    expect(POSER_PHOTO_PRESETS.map((p) => p.labelKo)).toEqual([
      "역광 실루엣",
      "대화 투샷 구도",
      "하이앵글",
      "로우앵글 인물",
      "정면 기준",
      "측면 걷기",
    ]);
    expect(POSER_PHOTO_PRESETS.map((p) => p.labelEn)).toEqual([
      "Backlit silhouette",
      "Dialogue two-shot",
      "High angle",
      "Low-angle portrait",
      "Front neutral",
      "Side walk",
    ]);
  });

  it("화각·각도·조명 좌표 보정 함수를 일관되게 해석한다", () => {
    expect(resolveCameraLensFromFov(64)).toBe("manga-18mm-foreshorten");
    expect(resolveCameraLensFromFov(42)).toBe("standard-35mm-dialogue");
    expect(resolveCameraLensFromFov(24)).toBe("tele-85mm-portrait");

    expect(resolveQuickCameraLensFromAngle(36, 48)).toBe("birdseye");
    expect(resolveQuickCameraLensFromAngle(-24, 60)).toBe("low-18mm");
    expect(resolveQuickCameraLensFromAngle(0, 24)).toBe("tele-85mm");
    expect(resolveQuickCameraLensFromAngle(0, 42)).toBe("dialogue-35mm");

    expect(resolveLightingFromCoordinates(-160, 20)).toEqual({
      moodId: "sunset-backlight",
      timeOfDay: "dusk",
    });
    expect(resolveLightingFromCoordinates(-160, 50)).toEqual({
      moodId: "night-neon",
      timeOfDay: "night",
    });
    expect(resolveLightingFromCoordinates(10, 60)).toEqual({
      moodId: "indoor-fluorescent",
      timeOfDay: "noon",
    });
    expect(resolveLightingFromCoordinates(40, 20)).toEqual({
      moodId: "morning-sun",
      timeOfDay: "dawn",
    });

    expect(resolveTimeOfDayFromLightingMood("sunset-backlight")).toBe("dusk");
    expect(resolveTimeOfDayFromLightingMood("night-neon")).toBe("night");
    expect(resolveTimeOfDayFromLightingMood("morning-sun")).toBe("dawn");
    expect(resolveTimeOfDayFromLightingMood("indoor-fluorescent")).toBe("noon");
  });
});

describe("PoserPhotoPresetGallery", () => {
  it("6종 SVG 썸네일 카드, 관절 직접 드래그 안내, 닫힌 단일 깊이 '세밀 조정' 서랍을 렌더링한다", () => {
    const onApplyPreset = vi.fn();
    const onChangeFineTune = vi.fn();
    const onSelectSolver = vi.fn();
    const onResetFineTune = vi.fn();

    const { container } = render(
      <PoserPhotoPresetGallery
        activePresetId="backlit-silhouette"
        fineTune={DEFAULT_POSER_FINE_TUNE_VALUES}
        activeSolverId="com-gravity-balance"
        onApplyPreset={onApplyPreset}
        onChangeFineTune={onChangeFineTune}
        onSelectSolver={onSelectSolver}
        onResetFineTune={onResetFineTune}
      />,
    );

    expect(screen.getByTestId("poser-direct-drag-cue").textContent).toContain("관절을 끌어 자세 바꾸기");
    expect(container.querySelectorAll("img")).toHaveLength(0);

    for (const preset of POSER_PHOTO_PRESETS) {
      const btn = screen.getByTestId(`poser-photo-preset-${preset.id}`);
      expect(btn.className).toContain("min-h-11");
      expect(btn.getAttribute("aria-pressed")).toBe(
        preset.id === "backlit-silhouette" ? "true" : "false",
      );
      expect(screen.getByTestId(`poser-photo-preset-svg-${preset.id}`)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("poser-photo-preset-side-walk"));
    expect(onApplyPreset).toHaveBeenCalledWith(
      expect.objectContaining({ id: "side-walk", posePresetId: "walk", lensMm: 85 }),
    );

    // 단일 깊이 닫힌 <details> 서랍 검증
    const disclosure = screen.getByTestId("poser-fine-tune-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelectorAll("details")).toHaveLength(0);

    const summary = screen.getByTestId("poser-fine-tune-summary");
    expect(summary.textContent).toContain("세밀 조정");
    expect(summary.className).toContain("min-h-11");

    // 슬라이더 및 버튼이 모두 44px 이상(min-h-11) 터치 영역을 보장한다
    for (const control of container.querySelectorAll("button, summary, input[type='range']")) {
      expect(control.className).toContain("min-h-11");
    }

    // 세밀 조정 슬라이더 조작 시 패치 콜백을 전달한다
    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-fovDeg"), { target: { value: "30" } });
    expect(onChangeFineTune).toHaveBeenCalledWith({ fovDeg: 30 });

    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-lightAzimuthDeg"), { target: { value: "-150" } });
    expect(onChangeFineTune).toHaveBeenCalledWith({ lightAzimuthDeg: -150 });

    fireEvent.click(screen.getByTestId("poser-fine-tune-solver-clavicle-auto-twist"));
    expect(onSelectSolver).toHaveBeenCalledWith("clavicle-auto-twist");
  });

  it("미연결 절대 각도는 값 변경을 막고 실제 조작 방법을 안내한다", () => {
    const onChangeFineTune = vi.fn();
    render(<PoserPhotoPresetGallery activePresetId={null} fineTune={DEFAULT_POSER_FINE_TUNE_VALUES}
      activeSolverId="com-gravity-balance" onApplyPreset={vi.fn()} onChangeFineTune={onChangeFineTune}
      onSelectSolver={vi.fn()} onResetFineTune={vi.fn()} />);
    for (const key of ["cameraZDeg", "jointXDeg", "jointYDeg", "jointZDeg"]) {
      const slider = screen.getByTestId(`poser-fine-tune-slider-${key}`) as HTMLInputElement;
      expect(slider.disabled, key).toBe(true);
      expect(slider.getAttribute("aria-valuetext"), key).toBe("직접 수치 입력 미지원");
      expect(slider.closest("label")?.textContent, key).toContain("미지원");
      fireEvent.change(slider, { target: { value: "20" } });
    }
    expect(onChangeFineTune).not.toHaveBeenCalled();
    for (const key of ["fovDeg", "cameraXDeg", "cameraYDeg", "lightAzimuthDeg", "lightElevationDeg"]) {
      expect((screen.getByTestId(`poser-fine-tune-slider-${key}`) as HTMLInputElement).disabled, key).toBe(false);
    }
    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-cameraYDeg"), { target: { value: "-89" } });
    expect(onChangeFineTune).toHaveBeenCalledWith({ cameraYDeg: -89 });
    expect(screen.getByText(/뷰포트에서 시점을 돌리고/u)).toBeTruthy();
    expect(screen.getByText(/프리셋을 고르는 근사 기준/u)).toBeTruthy();
  });

  it("EN 로케일에서 6종 카드·관절 안내·세밀 조정 서랍에 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <PoserPhotoPresetGallery
        activePresetId="high-angle"
        fineTune={DEFAULT_POSER_FINE_TUNE_VALUES}
        activeSolverId="com-gravity-balance"
        onApplyPreset={() => undefined}
        onChangeFineTune={() => undefined}
        onSelectSolver={() => undefined}
        onResetFineTune={() => undefined}
      />,
    );

    expect(screen.getByTestId("poser-direct-drag-cue").textContent).toContain("Drag joints to pose");
    expect(screen.getByTestId("poser-fine-tune-summary").textContent).toContain("Fine-tune");
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);

    for (const el of container.querySelectorAll("[aria-label], [title]")) {
      expect(HANGUL.test(el.getAttribute("aria-label") ?? "")).toBe(false);
      expect(HANGUL.test(el.getAttribute("title") ?? "")).toBe(false);
    }

    act(() => {
      fireEvent.click(screen.getByTestId("poser-photo-presets-toggle"));
    });
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });

  it("StudioPoserPageTools는 tool이 null일 때 defaultOpen 도구를 기본 표시하고 다른 도구 선택 시 숨긴다", () => {
    const onChoose = vi.fn();
    const chrome = {
      leading: null,
      more: [],
      tools: [
        {
          id: "presets",
          label: "구도 프리셋",
          icon: Camera,
          defaultOpen: true,
          content: <div data-testid="default-presets-slot">프리셋 내용</div>,
        },
        {
          id: "lens",
          label: "투시·균형",
          icon: Camera,
          content: <div data-testid="lens-slot">렌즈 내용</div>,
        },
      ],
    };

    const { rerender } = render(
      <StudioPoserPageTools chrome={chrome} tool={null} fallback={null} isKo onChoose={onChoose} />,
    );

    expect(screen.getByTestId("default-presets-slot").closest("[data-poser-page-tool]")?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByTestId("lens-slot").closest("[data-poser-page-tool]")?.hasAttribute("hidden")).toBe(true);

    rerender(
      <StudioPoserPageTools chrome={chrome} tool="lens" fallback={null} isKo onChoose={onChoose} />,
    );

    expect(screen.getByTestId("default-presets-slot").closest("[data-poser-page-tool]")?.hasAttribute("hidden")).toBe(true);
    expect(screen.getByTestId("lens-slot").closest("[data-poser-page-tool]")?.hasAttribute("hidden")).toBe(false);
  });
});

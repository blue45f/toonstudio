import type { RadialPieActionItem } from "../scene-3d/viewport-ui/studio-3d-radial-pie-favorites";
import type { LiveInkPreviewMode } from "./studio-bg3d-live-ink-bake-bridge";
import type { StudioBg3dWorkspacePresetId } from "./studio-bg3d-professional-workspace-layout";
import { STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS, type StudioBg3dWebtoonAtmospherePreset } from "./studio-bg3d-lighting-studio";

export const BG3D_PRESET_ENTRIES: ReadonlyArray<{ readonly id: Exclude<StudioBg3dWorkspacePresetId, "custom">; readonly ko: string; readonly en: string }> = [
  { id: "scene", ko: "장면", en: "Scene" },
  { id: "character", ko: "캐릭터", en: "Character" },
  { id: "output", ko: "출력", en: "Output" },
  { id: "focus", ko: "집중", en: "Focus" },
];

export const BG3D_LIVE_INK_MODE_ENTRIES: ReadonlyArray<{ readonly id: LiveInkPreviewMode; readonly ko: string; readonly en: string }> = [
  { id: "shaded-3d", ko: "3D 음영", en: "3D shaded" },
  { id: "split-wipe", ko: "선화 분할 비교", en: "Split-wipe" },
  { id: "live-ink-only", ko: "선화 전용", en: "Live ink only" },
];

export function computeBg3dRadialPieOrigin(
  viewportEl: HTMLElement | null,
): { readonly x: number; readonly y: number } {
  if (typeof window === "undefined") return { x: 280, y: 260 };
  const rect = viewportEl?.getBoundingClientRect();
  const rawX = rect && rect.width > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const rawY = rect && rect.height > 0 ? rect.top + rect.height / 2 : window.innerHeight / 2;
  const minX = 180;
  const maxX = Math.max(minX, window.innerWidth - 180);
  const minY = 200;
  const maxY = Math.max(minY, window.innerHeight - 180);
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, rawX))),
    y: Math.round(Math.min(maxY, Math.max(minY, rawY))),
  };
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable),
  );
}

export function readCutHostMethod<TFn>(host: unknown, key: string): TFn | null {
  if (typeof host !== "object" || host === null) return null;
  const candidate = (host as Record<string, unknown>)[key];
  return typeof candidate === "function" ? (candidate as TFn) : null;
}

export interface Bg3dPieActionContext {
  readonly cutHost?: unknown;
  readonly onSelectStage: (stage: "build" | "pose" | "shot" | "ink") => void;
  readonly onToggleWallCutaway: () => void;
  readonly onGroundSnap: () => void;
  readonly onSelectLiveInkMode: (mode: LiveInkPreviewMode) => void;
  readonly onApplyAtmosphere: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
  readonly onOpenProStaging: () => void;
}

type CutHostDispatchMethods = {
  readonly applyCameraPreset?: (presetId: string) => void;
  readonly setLineArtPreview?: (value: boolean | ((current: boolean) => boolean)) => void;
  readonly updateLtLineSettings?: (patch: Record<string, unknown>) => void;
  readonly updateLightingSettings?: (patch: Record<string, unknown>) => void;
};

/**
 * 3D 방사형 파이 메뉴(Q) 항목을 실제 BG3D 스테이지·조명·선화·접지 동작으로 연결한다.
 */
export function dispatchBg3dPieAction(item: RadialPieActionItem, context: Bg3dPieActionContext): string {
  const host = (typeof context.cutHost === "object" && context.cutHost !== null
    ? context.cutHost
    : {}) as CutHostDispatchMethods;

  switch (item.id) {
    case "mode:pose":
      context.onSelectStage("pose");
      return "포즈·캐릭터 배치 모드로 전환했어요.";
    case "mode:object":
      context.onSelectStage("build");
      return "오브젝트 배치 단계로 전환했어요.";
    case "mode:cutaway":
      context.onToggleWallCutaway();
      return "앞벽 자동 컷어웨이 상태를 전환했어요.";
    case "mode:camera":
      context.onSelectStage("shot");
      host.applyCameraPreset?.("threeQuarter");
      return "3D 카메라 3/4 구도 프리셋을 적용했어요.";
    case "mode:lt-extract":
      context.onSelectLiveInkMode("split-wipe");
      host.setLineArtPreview?.(true);
      return "실시간 선화 분할 비교 모드로 전환했어요.";
    case "mode:lighting": {
      const preset = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS[0];
      if (preset) context.onApplyAtmosphere(preset);
      host.updateLightingSettings?.({ presetId: "dramatic" });
      context.onOpenProStaging();
      return "조명·분위기 연출 패널을 열고 기본 조명을 맞췄어요.";
    }
    case "shading:toon-cel":
    case "shading:depth-normal":
      host.setLineArtPreview?.(true);
      host.updateLtLineSettings?.({ edgeStrength: 1.0 });
      context.onSelectLiveInkMode("split-wipe");
      return `${item.labelKo} 미리보기를 켰어요.`;
    case "shading:rendered":
      host.setLineArtPreview?.(false);
      context.onSelectLiveInkMode("shaded-3d");
      return "3D 음영 기본 뷰로 전환했어요.";
    default:
      if (item.id.startsWith("snap:")) {
        context.onGroundSnap();
        return `${item.labelKo} · 지면 접지를 적용했어요.`;
      }
      context.onSelectStage("build");
      return `3D 작업 동작 실행: ${item.labelKo}`;
  }
}

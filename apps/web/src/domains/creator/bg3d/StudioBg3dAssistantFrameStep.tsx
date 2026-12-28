"use no memo";
// 조명 평면도가 읽는 편집기 호스트는 카메라가 바뀌어도 같은 참조를 유지한다.
import { Camera, Check, Moon, ScanLine, Compass, Sun, Sunset } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import { StudioStageReflectionLighting } from "./StudioBg3dHdriEnvironmentControls";
import { StudioStageLightingPlan } from "./StudioStageLightingPlan";
import type { StageLightHost } from "./studio-stage-light-plan";
import { STUDIO_BG3D_ASSISTANT_CAMERA_PRESETS } from "./studio-bg3d-scene-assistant";

const ASSISTANT_QUICK_MOOD_IDS: readonly StudioBg3dWebtoonAtmospherePresetId[] = Object.freeze([
  "day",
  "sunset",
  "night",
  "backlight",
]);

const ASSISTANT_QUICK_MOODS: readonly StudioBg3dWebtoonAtmospherePreset[] = Object.freeze(
  ASSISTANT_QUICK_MOOD_IDS
    .map((id) => STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.find((preset) => preset.id === id))
    .filter((preset): preset is StudioBg3dWebtoonAtmospherePreset => preset !== undefined),
);

function QuickMoodIcon({ id }: { readonly id: StudioBg3dWebtoonAtmospherePresetId }): ReactElement {
  switch (id) {
    case "sunset":
      return <Sunset size={14} aria-hidden />;
    case "night":
      return <Moon size={14} aria-hidden />;
    case "backlight":
      return <Compass size={14} aria-hidden />;
    default:
      return <Sun size={14} aria-hidden />;
  }
}

export interface StudioBg3dAssistantFrameStepProps {
  readonly aspectControls?: ReactNode;
  readonly guideControls?: ReactNode;
  readonly dialogueControls?: ReactNode;
  readonly backdropControls?: ReactNode;
  readonly lightingHost?: StageLightHost;
  readonly activeCameraPreset: string;
  readonly activeAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly lineArtPreview: boolean;
  readonly busy: boolean;
  readonly onCameraPreset: (presetId: string) => void;
  readonly onZoomCameraBy: (factor: number) => void;
  readonly onToggleLineArtPreview: () => void;
  readonly onApplyAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
}

/**
 * 장면 도우미 3단계(구도 잡기):
 * 웹툰 연출 카메라 8종(더치앵글·오버더숄더 포함) + 원클릭 시간대·역광 분위기 4종 + 거리 미세 조정 + 선화 미리보기.
 */
export function StudioBg3dAssistantFrameStep({
  activeCameraPreset,
  backdropControls,
  lightingHost,
  aspectControls,
  guideControls,
  dialogueControls,
  activeAtmosphereId = null,
  lineArtPreview,
  busy,
  onCameraPreset,
  onZoomCameraBy,
  onToggleLineArtPreview,
  onApplyAtmosphere,
}: StudioBg3dAssistantFrameStepProps): ReactElement {
  const bt = useBilingual("StudioBg3dAssistantFrameStep");
  return (
    <div className="scene-assistant__step-body" data-step="frame">
      <section className="scene-assistant__status-card camera">
        <span className="scene-assistant__status-icon"><Camera size={20} aria-hidden /></span>
        <div>
          <p>{bt("카메라 · 조명 구도", "Camera and lighting")}</p>
          <strong>{bt("추천 구도와 거리 버튼은 카메라만 움직여요.", "Framing and distance controls move only the camera.")}</strong>
          <small className="mt-1 block text-xs text-fg-2 [word-break:keep-all]">
            {bt("배경이나 인물을 옮기려면 ‘배치로 돌아가기’를 누르세요.", "To move the background or a character, choose Back to placement.")}
          </small>
        </div>
      </section>

      {aspectControls && <section className="scene-assistant__apply-benefits">{aspectControls}</section>}
      {guideControls}
      {dialogueControls}
      <section aria-labelledby="scene-assistant-camera-title">
        <div className="scene-assistant__section-title compact">
          <h4 id="scene-assistant-camera-title">추천 구도</h4>
          <span>언제든 다시 바꿀 수 있어요</span>
        </div>
        <div className="scene-assistant__camera-grid">
          {STUDIO_BG3D_ASSISTANT_CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={activeCameraPreset === preset.id}
              disabled={busy}
              onClick={() => onCameraPreset(preset.id)}
            >
              <span
                className={`scene-assistant__camera-glyph is-${preset.id}`}
                style={
                  preset.id === "dutch"
                    ? { transform: "rotate(-12deg)" }
                    : preset.id === "overShoulder"
                      ? { transform: "translateX(-2px)" }
                      : undefined
                }
                aria-hidden
              >
                <span />
              </span>
              <span><strong>{preset.label}</strong><small>{preset.description}</small></span>
              {activeCameraPreset === preset.id ? <Check size={15} aria-hidden /> : null}
            </button>
          ))}
        </div>
      </section>

      {backdropControls}
      {onApplyAtmosphere ? (
        <section aria-labelledby="scene-assistant-mood-title" data-testid="scene-assistant-quick-moods">
          <div className="scene-assistant__section-title compact">
            <h4 id="scene-assistant-mood-title">시간대 · 조명 분위기</h4>
            <span>한 번에 빛과 선 굵기 조절</span>
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="웹툰 조명 분위기 빠른 선택">
            {ASSISTANT_QUICK_MOODS.map((preset) => {
              const selected = activeAtmosphereId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={busy}
                  data-testid={`scene-assistant-mood-${preset.id}`}
                  title={preset.descriptionKo}
                  onClick={() => onApplyAtmosphere(preset)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    selected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <QuickMoodIcon id={preset.id} />
                    <span className="truncate">{preset.labelKo}</span>
                  </span>
                  <span className="shrink-0 text-xs font-medium tabular-nums opacity-75">
                    {preset.inkLineWeightPx.toFixed(1)}px
                  </span>
                </button>
              );
            })}
          </div>
          {lightingHost?.sceneBaseDocument?.lighting && !lightingHost.immersiveSceneActive && (
            <StudioStageLightingPlan h={lightingHost} />
          )}
        </section>
      ) : null}

      {lightingHost && <StudioStageReflectionLighting h={lightingHost} busy={busy} />}

      <section className="scene-assistant__camera-tune" aria-label="카메라 간단 조정">
        <div><strong>거리 미세 조정</strong><small>장면을 더 가깝게 또는 넓게 봐요.</small></div>
        <div>
          <button type="button" disabled={busy} onClick={() => onZoomCameraBy(1.18)}>더 멀리</button>
          <button type="button" disabled={busy} onClick={() => onZoomCameraBy(0.84)}>더 가까이</button>
        </div>
      </section>

      <button
        type="button"
        className="scene-assistant__preview-toggle"
        aria-pressed={lineArtPreview}
        onClick={onToggleLineArtPreview}
      >
        <ScanLine size={18} aria-hidden />
        <span><strong>선화로 미리 보기</strong><small>배경선의 밀도와 인물 가독성을 미리 확인해요.</small></span>
        <span className="scene-assistant__switch" aria-hidden><span /></span>
      </button>
    </div>
  );
}

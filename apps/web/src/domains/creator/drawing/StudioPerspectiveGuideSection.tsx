import { Magnet } from "lucide-react";
import type { ReactElement } from "react";

import { stage2dPerspectiveComfyGuide } from "../ai/studio-comfy-perspective-guide-bridge";
import type { StudioPerspectiveGuideState } from "./studio-perspective-guide-state";
import {
  perspectiveVanishingPoints,
  type PerspectiveAuxiliaryGuideKind,
  type PerspectiveGridDensity,
  type PerspectiveGuide,
  type PerspectiveKind,
} from "./studio-perspective-guide";
import {
  PERSPECTIVE_GRID_DENSITIES,
  PERSPECTIVE_KINDS,
  PERSPECTIVE_SCENE_PRESETS,
  type PerspectiveGuideDisplayMode,
  type PerspectiveScenePresetId,
} from "./studio-perspective-guide-authoring";

export interface PerspectiveExtras {
  readonly presetId: PerspectiveScenePresetId | null;
  readonly gridDensity: PerspectiveGridDensity;
  readonly displayMode: PerspectiveGuideDisplayMode;
  readonly auxiliaryKind: PerspectiveAuxiliaryGuideKind;
}

export interface StudioPerspectiveGuideSectionProps {
  readonly tx: (ko: string, en: string) => string;
  readonly perspectiveEnabled: boolean;
  readonly perspectiveSnapEnabled: boolean;
  readonly perspectiveGuide: PerspectiveGuide;
  readonly perspectivePresetId: PerspectiveScenePresetId | null;
  readonly perspectiveGridDensity: PerspectiveGridDensity;
  readonly perspectiveDisplayMode: PerspectiveGuideDisplayMode;
  readonly perspectiveAuxiliaryKind: PerspectiveAuxiliaryGuideKind;
  readonly perspectiveCanvas: { readonly width: number; readonly height: number };
  readonly perspectiveState: StudioPerspectiveGuideState;
  readonly stagedComfyGuideNotice: string;
  readonly onEmitPerspective: (
    enabled: boolean,
    snapEnabled: boolean,
    guide: PerspectiveGuide,
  ) => void;
  readonly onEmitPerspectiveFull: (
    enabled: boolean,
    snapEnabled: boolean,
    guide: PerspectiveGuide,
    extras: PerspectiveExtras,
  ) => void;
  readonly onApplyPerspectiveKind: (kind: PerspectiveKind) => void;
  readonly onApplyPerspectivePreset: (presetId: PerspectiveScenePresetId) => void;
  readonly onStagePerspectiveGuideToAi?: (state: StudioPerspectiveGuideState) => void;
  readonly onStagedComfyGuideNotice: (notice: string) => void;
}

export function StudioPerspectiveGuideSection({
  tx,
  perspectiveEnabled,
  perspectiveSnapEnabled,
  perspectiveGuide,
  perspectivePresetId,
  perspectiveGridDensity,
  perspectiveDisplayMode,
  perspectiveAuxiliaryKind,
  perspectiveCanvas,
  perspectiveState,
  stagedComfyGuideNotice,
  onEmitPerspective,
  onEmitPerspectiveFull,
  onApplyPerspectiveKind,
  onApplyPerspectivePreset,
  onStagePerspectiveGuideToAi,
  onStagedComfyGuideNotice,
}: StudioPerspectiveGuideSectionProps): ReactElement {
  const currentExtras = (): PerspectiveExtras => ({
    presetId: perspectivePresetId,
    gridDensity: perspectiveGridDensity,
    displayMode: perspectiveDisplayMode,
    auxiliaryKind: perspectiveAuxiliaryKind,
  });

  const perspectiveKindLabel = (kind: PerspectiveKind): string =>
    tx(
      {
        "one-point": "1점 투시",
        "two-point": "2점 투시",
        "three-point": "3점 투시",
      }[kind],
      {
        "one-point": "1-point",
        "two-point": "2-point",
        "three-point": "3-point",
      }[kind],
    );

  const perspectiveDensityLabel = (density: PerspectiveGridDensity): string =>
    tx(
      { sparse: "성김", standard: "보통", dense: "촘촘", fine: "아주 촘촘" }[
        density
      ],
      { sparse: "Sparse", standard: "Standard", dense: "Dense", fine: "Fine" }[
        density
      ],
    );

  const perspectiveAuxiliaryLabel = (
    kind: PerspectiveAuxiliaryGuideKind,
  ): string =>
    tx(
      { none: "없음", concentric: "동심원", radial: "방사", curvilinear: "원호" }[kind],
      { none: "None", concentric: "Concentric", radial: "Radial", curvilinear: "Arcs" }[kind],
    );

  const activePerspectivePreset = PERSPECTIVE_SCENE_PRESETS.find(
    (preset) => preset.id === perspectivePresetId,
  );

  return (
    <>
      <div className="mt-4 flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-fg-2">
          {tx("원근 가이드", "Perspective guide")}
        </h3>
        <button
          type="button"
          aria-pressed={perspectiveEnabled}
          aria-label={
            perspectiveEnabled
              ? tx("원근 가이드 끄기", "Turn off perspective guide")
              : tx("원근 가이드 켜기", "Turn on perspective guide")
          }
          title={
            perspectiveEnabled
              ? tx("원근 가이드 끄기", "Turn off perspective guide")
              : tx("원근 가이드 켜기", "Turn on perspective guide")
          }
          onClick={() =>
            onEmitPerspective(
              !perspectiveEnabled,
              perspectiveSnapEnabled,
              perspectiveGuide,
            )
          }
          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
            perspectiveEnabled
              ? "border-cool bg-cool/15 text-fg"
              : "border-line bg-canvas text-fg-2 hover:text-fg"
          }`}
        >
          {perspectiveEnabled ? tx("켜짐", "On") : tx("꺼짐", "Off")}
        </button>
      </div>
      <p className="mt-1 text-xs leading-5 text-fg-3">
        {tx(
          "켜면 소실점 격자가 보이고, 선이 소실점 방향으로 착 달라붙어요",
          "Turn it on to see the vanishing-point grid — strokes snap toward the vanishing points.",
        )}
      </p>
      {perspectiveEnabled && (
        <div className="mt-2 space-y-2.5 rounded-xl border border-line bg-canvas p-3">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={tx("투시 종류", "Perspective type")}
          >
            {PERSPECTIVE_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={
                  perspectivePresetId === null &&
                  perspectiveGuide.kind === kind
                }
                onClick={() => onApplyPerspectiveKind(kind)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectiveGuide.kind === kind
                    ? "border-cool bg-cool/15 text-fg"
                    : "border-line bg-card text-fg-2 hover:text-fg"
                }`}
              >
                {perspectiveKindLabel(kind)}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={perspectiveSnapEnabled}
              aria-label={
                perspectiveSnapEnabled
                  ? tx("원근 스냅 끄기", "Turn off perspective snap")
                  : tx("원근 스냅 켜기", "Turn on perspective snap")
              }
              title={
                perspectiveSnapEnabled
                  ? tx("원근 스냅 끄기", "Turn off perspective snap")
                  : tx("원근 스냅 켜기", "Turn on perspective snap")
              }
              onClick={() =>
                onEmitPerspective(
                  true,
                  !perspectiveSnapEnabled,
                  perspectiveGuide,
                )
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                perspectiveSnapEnabled
                  ? "border-cool bg-cool/15 text-fg"
                  : "border-line bg-card text-fg-3 hover:text-fg"
              }`}
            >
              <Magnet size={13} aria-hidden="true" />
              {tx("그리기 스냅", "Drawing snap")}
            </button>
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={tx("장면 프리셋", "Scene presets")}
          >
            {PERSPECTIVE_SCENE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={perspectivePresetId === preset.id}
                onClick={() => onApplyPerspectivePreset(preset.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectivePresetId === preset.id
                    ? "border-cool bg-cool/15 text-fg"
                    : "border-line bg-card text-fg-2 hover:text-fg"
                }`}
              >
                {tx(preset.labelKo, preset.labelEn)}
              </button>
            ))}
          </div>
          {activePerspectivePreset && (
            <p className="text-xs leading-4 text-fg-3">
              {tx(
                activePerspectivePreset.descriptionKo,
                activePerspectivePreset.descriptionEn,
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={tx("격자 밀도", "Grid density")}
            >
              {PERSPECTIVE_GRID_DENSITIES.map((density) => (
                <button
                  key={density}
                  type="button"
                  aria-pressed={perspectiveGridDensity === density}
                  onClick={() =>
                    onEmitPerspectiveFull(
                      true,
                      perspectiveSnapEnabled,
                      perspectiveGuide,
                      { ...currentExtras(), gridDensity: density },
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    perspectiveGridDensity === density
                      ? "border-cool bg-cool/15 text-fg"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {perspectiveDensityLabel(density)}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={perspectiveDisplayMode === "fisheye"}
              aria-label={
                perspectiveDisplayMode === "fisheye"
                  ? tx("피쉬아이 곡선 끄기", "Turn off fisheye curves")
                  : tx("피쉬아이 곡선 켜기", "Turn on fisheye curves")
              }
              title={
                perspectiveDisplayMode === "fisheye"
                  ? tx("피쉬아이 곡선 끄기", "Turn off fisheye curves")
                  : tx("피쉬아이 곡선 켜기", "Turn on fisheye curves")
              }
              onClick={() =>
                onEmitPerspectiveFull(
                  true,
                  perspectiveSnapEnabled,
                  perspectiveGuide,
                  {
                    ...currentExtras(),
                    displayMode:
                      perspectiveDisplayMode === "fisheye"
                        ? "linear"
                        : "fisheye",
                  },
                )
              }
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                perspectiveDisplayMode === "fisheye"
                  ? "border-cool bg-cool/15 text-fg"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {tx("피쉬아이 곡선", "Fisheye curves")}
            </button>
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={tx("보조 격자", "Auxiliary grid")}
          >
            {(
              ["none", "concentric", "radial", "curvilinear"] as readonly PerspectiveAuxiliaryGuideKind[]
            ).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={perspectiveAuxiliaryKind === kind}
                onClick={() =>
                  onEmitPerspectiveFull(
                    true,
                    perspectiveSnapEnabled,
                    perspectiveGuide,
                    { ...currentExtras(), auxiliaryKind: kind },
                  )
                }
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectiveAuxiliaryKind === kind
                    ? "border-cool bg-cool/15 text-fg"
                    : "border-line bg-card text-fg-2 hover:text-fg"
                }`}
              >
                {perspectiveAuxiliaryLabel(kind)}
              </button>
            ))}
          </div>
          <svg
            viewBox={`0 0 ${perspectiveCanvas.width} ${perspectiveCanvas.height}`}
            role="img"
            aria-label={tx(
              "원근 가이드 격자 미리보기",
              "Perspective guide grid preview",
            )}
            className="h-24 w-full rounded-lg bg-card text-fg-3"
          >
            {perspectiveState.segments.map((segment, index) => (
              <line
                key={index}
                x1={segment.from.x}
                y1={segment.from.y}
                x2={segment.to.x}
                y2={segment.to.y}
                stroke={segment.family === "auxiliary" ? "#22b8a8" : "#f59e0b"}
                strokeWidth="1"
                opacity={
                  segment.family === "horizon"
                    ? "0.9"
                    : segment.family === "auxiliary"
                      ? "0.4"
                      : "0.55"
                }
              />
            ))}
            {perspectiveVanishingPoints(perspectiveGuide).map(
              (point, index) => (
                <circle
                  key={index}
                  cx={Math.min(
                    Math.max(point.x, 0),
                    perspectiveCanvas.width,
                  )}
                  cy={Math.min(
                    Math.max(point.y, 0),
                    perspectiveCanvas.height,
                  )}
                  r="3.5"
                  fill="currentColor"
                  className="text-warn"
                />
              ))}
          </svg>
          <button
            type="button"
            data-testid="studio-rulers-stage-comfy-guide-btn"
            onClick={() => {
              const staged = stage2dPerspectiveComfyGuide({
                state: perspectiveState,
              });
              onStagePerspectiveGuideToAi?.(perspectiveState);
              onStagedComfyGuideNotice(
                tx(
                  `${staged.labelKo} (${staged.width}×${staged.height}px) 구도 가이드를 ComfyUI 선화 슬롯에 올렸어요.`,
                  `Staged ${staged.labelKo} (${staged.width}×${staged.height}px) to ComfyUI lineart slot.`,
                ),
              );
            }}
            className="min-h-11 w-full rounded-lg border border-cool bg-cool/10 px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-cool/20"
          >
            {tx(
              "ComfyUI 구도 가이드로 올리기",
              "Stage as ComfyUI structure guide",
            )}
          </button>
          {stagedComfyGuideNotice ? (
            <p
              role="status"
              data-testid="studio-rulers-staged-comfy-status"
              className="text-xs font-semibold text-cool"
            >
              {stagedComfyGuideNotice}
            </p>
          ) : null}
          <p className="text-xs leading-4 text-fg-3">
            {tx(
              "격자는 캔버스에 그대로 표시되고, 그리기 스냅을 켜면 펜 선이 소실점 방향으로 정렬돼요",
              "The grid appears on the canvas, and with drawing snap on, pen strokes align toward the vanishing points.",
            )}
          </p>
        </div>
      )}
    </>
  );
}

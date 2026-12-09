/**
 * StudioRulersPanel.tsx — 자(rulers) + 원근 가이드 + 대칭 그리기 설정 패널.
 */

import type { StudioPerspectiveGuideState } from "./studio-perspective-guide-state";

import { useRef, useState } from "react";

import { CircleDot, Eye, EyeOff, Magnet, Plus, Pyramid, Ruler, Spline, Trash2 } from "lucide-react";

import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { stage2dPerspectiveComfyGuide } from "../ai/studio-comfy-perspective-guide-bridge";
import { RulerPreview, SliderRow } from "./StudioRulersPanelPrimitives";
import {
  STUDIO_RULERS_MAX_PER_CANVAS,
  createStudioConcentricRuler,
  createStudioCurveRuler,
  createStudioLineRuler,
  createStudioPerspectiveRuler,
  type StudioRuler,
  type StudioRulerKind,
} from "./studio-rulers";
import {
  buildPerspectiveGuideSegments,
  createDefaultPerspectiveGuide,
  createPerspectiveGuideFromScenePreset,
  PERSPECTIVE_GRID_DENSITIES,
  PERSPECTIVE_SCENE_PRESETS,
  PERSPECTIVE_KINDS,
  perspectiveVanishingPoints,
  type PerspectiveAuxiliaryGuideKind,
  type PerspectiveGridDensity,
  type PerspectiveGuide,
  type PerspectiveGuideDisplayMode,
  type PerspectiveKind,
  type PerspectiveScenePresetId,
} from "./studio-perspective-guide";
import {
  STUDIO_SYMMETRY_FOLDS_MAX,
  STUDIO_SYMMETRY_FOLDS_MIN,
  STUDIO_SYMMETRY_MODES,
  normalizeStudioSymmetrySettings,
  type StudioSymmetryMode,
  type StudioSymmetrySettings,
} from "./studio-symmetry";

const SCOPE = "studioRulersPanel";

const CANVAS_W = 320;
const CANVAS_H = 240;

const COLOR_PRESETS = [
  "#4f9cf9",
  "#7c5cff",
  "#22b8a8",
  "#f59e0b",
  "#ef4444",
  "#64748b",
] as const;

const KIND_CARD_META: ReadonlyArray<{
  readonly kind: StudioRulerKind;
  readonly Icon: LucideIcon;
}> = [
  { kind: "line", Icon: Ruler },
  { kind: "curve", Icon: Spline },
  { kind: "concentric", Icon: CircleDot },
  { kind: "perspective", Icon: Pyramid },
] as const;

export type { StudioPerspectiveGuideState } from "./studio-perspective-guide-state";

export interface StudioRulersPanelProps {
  readonly initialRulers?: ReadonlyArray<StudioRuler>;
  readonly initialSymmetry?: Partial<StudioSymmetrySettings>;
  readonly onRulersChange?: (rulers: StudioRuler[]) => void;
  readonly onSymmetryChange?: (settings: StudioSymmetrySettings) => void;
  readonly initialPerspectiveGuideEnabled?: boolean;
  readonly initialPerspectiveKind?: PerspectiveKind;
  readonly initialPerspectiveGuide?: PerspectiveGuide;
  readonly initialPerspectivePresetId?: PerspectiveScenePresetId;
  readonly initialPerspectiveGridDensity?: PerspectiveGridDensity;
  readonly initialPerspectiveDisplayMode?: PerspectiveGuideDisplayMode;
  readonly initialPerspectiveAuxiliaryKind?: PerspectiveAuxiliaryGuideKind;
  readonly perspectiveCanvasSize?: {
    readonly width: number;
    readonly height: number;
  };
  readonly onPerspectiveGuideChange?: (
    state: StudioPerspectiveGuideState,
  ) => void;
  readonly onStagePerspectiveGuideToAi?: (
    state: StudioPerspectiveGuideState,
  ) => void;
  readonly perspectiveOnly?: boolean;
}

export function StudioRulersPanel({
  initialRulers = [],
  initialSymmetry,
  onRulersChange,
  onSymmetryChange,
  initialPerspectiveGuideEnabled = false,
  initialPerspectiveKind = "two-point",
  initialPerspectiveGuide,
  initialPerspectivePresetId,
  initialPerspectiveGridDensity = "standard",
  initialPerspectiveDisplayMode = "linear",
  initialPerspectiveAuxiliaryKind = "none",
  perspectiveCanvasSize,
  onPerspectiveGuideChange,
  onStagePerspectiveGuideToAi,
  perspectiveOnly = false,
}: StudioRulersPanelProps): ReactElement {
  const tx = (ko: string, en: string): string =>
    translateBilingualPair(SCOPE, ko, en);

  const [rulers, setRulers] = useState<StudioRuler[]>(() => [...initialRulers]);
  const [symmetry, setSymmetry] = useState<StudioSymmetrySettings>(() =>
    normalizeStudioSymmetrySettings(initialSymmetry),
  );
  const idCounter = useRef(0);

  const perspectiveCanvas = perspectiveCanvasSize ?? {
    width: CANVAS_W,
    height: CANVAS_H,
  };
  const [perspectiveEnabled, setPerspectiveEnabled] = useState<boolean>(
    initialPerspectiveGuideEnabled,
  );
  const [perspectiveSnapEnabled, setPerspectiveSnapEnabled] =
    useState<boolean>(true);
  const [perspectiveGuide, setPerspectiveGuide] = useState<PerspectiveGuide>(
    () =>
      initialPerspectiveGuide ??
      (initialPerspectivePresetId
        ? createPerspectiveGuideFromScenePreset(
            initialPerspectivePresetId,
            perspectiveCanvas,
          )
        : null) ??
      createDefaultPerspectiveGuide(initialPerspectiveKind, perspectiveCanvas),
  );
  const [perspectivePresetId, setPerspectivePresetId] =
    useState<PerspectiveScenePresetId | null>(
      initialPerspectiveGuide ? null : (initialPerspectivePresetId ?? null),
    );
  const [perspectiveGridDensity, setPerspectiveGridDensity] =
    useState<PerspectiveGridDensity>(initialPerspectiveGridDensity);
  const [perspectiveDisplayMode, setPerspectiveDisplayMode] =
    useState<PerspectiveGuideDisplayMode>(initialPerspectiveDisplayMode);
  const [perspectiveAuxiliaryKind, setPerspectiveAuxiliaryKind] =
    useState<PerspectiveAuxiliaryGuideKind>(initialPerspectiveAuxiliaryKind);
  const [stagedComfyGuideNotice, setStagedComfyGuideNotice] =
    useState<string>("");

  interface PerspectiveExtras {
    readonly presetId: PerspectiveScenePresetId | null;
    readonly gridDensity: PerspectiveGridDensity;
    readonly displayMode: PerspectiveGuideDisplayMode;
    readonly auxiliaryKind: PerspectiveAuxiliaryGuideKind;
  }

  const currentPerspectiveExtras = (): PerspectiveExtras => ({
    presetId: perspectivePresetId,
    gridDensity: perspectiveGridDensity,
    displayMode: perspectiveDisplayMode,
    auxiliaryKind: perspectiveAuxiliaryKind,
  });

  const buildPerspectiveState = (
    enabled: boolean,
    snapEnabled: boolean,
    guide: PerspectiveGuide,
    extras: PerspectiveExtras,
  ): StudioPerspectiveGuideState => ({
    enabled,
    snapEnabled,
    guide: { ...guide, auxiliaryKind: extras.auxiliaryKind, curveFamily: extras.auxiliaryKind === "curvilinear" ? true : undefined },
    canvas: perspectiveCanvas,
    presetId: extras.presetId,
    gridDensity: extras.gridDensity,
    displayMode: extras.displayMode,
    auxiliaryKind: extras.auxiliaryKind,
    segments: enabled
      ? buildPerspectiveGuideSegments({
          guide,
          canvas: perspectiveCanvas,
          options: {
            density: extras.gridDensity,
            displayMode: extras.displayMode,
            auxiliaryKind: extras.auxiliaryKind,
          },
        })
      : [],
  });

  const emitPerspectiveFull = (
    enabled: boolean,
    snapEnabled: boolean,
    guide: PerspectiveGuide,
    extras: PerspectiveExtras,
  ): void => {
    setPerspectiveEnabled(enabled);
    setPerspectiveSnapEnabled(snapEnabled);
    setPerspectiveGuide(guide);
    setPerspectivePresetId(extras.presetId);
    setPerspectiveGridDensity(extras.gridDensity);
    setPerspectiveDisplayMode(extras.displayMode);
    setPerspectiveAuxiliaryKind(extras.auxiliaryKind);
    onPerspectiveGuideChange?.(
      buildPerspectiveState(enabled, snapEnabled, guide, extras),
    );
  };

  const emitPerspective = (
    enabled: boolean,
    snapEnabled: boolean,
    guide: PerspectiveGuide,
  ): void => {
    emitPerspectiveFull(enabled, snapEnabled, guide, currentPerspectiveExtras());
  };

  const applyPerspectivePreset = (presetId: PerspectiveScenePresetId): void => {
    const guide = createPerspectiveGuideFromScenePreset(
      presetId,
      perspectiveCanvas,
    );
    if (!guide) return;
    emitPerspectiveFull(true, perspectiveSnapEnabled, guide, {
      ...currentPerspectiveExtras(),
      presetId,
    });
  };

  const applyPerspectiveKind = (kind: PerspectiveKind): void => {
    emitPerspectiveFull(
      true,
      perspectiveSnapEnabled,
      createDefaultPerspectiveGuide(kind, perspectiveCanvas),
      { ...currentPerspectiveExtras(), presetId: null },
    );
  };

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

  const perspectiveState = buildPerspectiveState(
    perspectiveEnabled,
    perspectiveSnapEnabled,
    perspectiveGuide,
    currentPerspectiveExtras(),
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

  const kindName = (kind: StudioRulerKind): string =>
    tx(
      { line: "직선자", curve: "곡선자", concentric: "동심원자", perspective: "퍼스펙티브자" }[kind],
      { line: "Straight", curve: "Curve", concentric: "Concentric", perspective: "Perspective" }[kind],
    );
  const kindDesc = (kind: StudioRulerKind): string =>
    tx(
      {
        line: "곧은 선·건물 외곽선",
        curve: "부드러운 곡선 따라 그리기",
        concentric: "마법진·파문 그리기",
        perspective: "소실점 방향 투시선",
      }[kind],
      {
        line: "Straight lines & edges",
        curve: "Trace smooth curves",
        concentric: "Magic circles & ripples",
        perspective: "Lines toward vanishing points",
      }[kind],
    );

  const emitRulers = (next: StudioRuler[]): void => {
    setRulers(next);
    onRulersChange?.(next);
  };

  const addRuler = (kind: StudioRulerKind): void => {
    if (rulers.length >= STUDIO_RULERS_MAX_PER_CANVAS) return;
    idCounter.current += 1;
    const id = `studio-ruler-${kind}-${idCounter.current}`;
    let ruler: StudioRuler | null;
    switch (kind) {
      case "line":
        ruler = createStudioLineRuler({ id });
        break;
      case "curve":
        ruler = createStudioCurveRuler({ id });
        break;
      case "concentric":
        ruler = createStudioConcentricRuler({ id });
        break;
      case "perspective":
        ruler = createStudioPerspectiveRuler({
          id,
          vanishingPoints: [
            { x: 60, y: 40 },
            { x: 260, y: 40 },
          ],
        });
        break;
    }
    if (!ruler) return;
    emitRulers([...rulers, ruler]);
  };

  const patchRuler = (
    id: string,
    patch: { visible?: boolean; snapEnabled?: boolean; color?: string },
  ): void => {
    emitRulers(rulers.map((ruler) => (ruler.id === id ? { ...ruler, ...patch } : ruler)));
  };

  const removeRuler = (id: string): void => {
    emitRulers(rulers.filter((ruler) => ruler.id !== id));
  };

  const emitSymmetry = (next: StudioSymmetrySettings): void => {
    setSymmetry(next);
    onSymmetryChange?.(next);
  };

  const setSymmetryMode = (mode: StudioSymmetryMode): void => {
    emitSymmetry(normalizeStudioSymmetrySettings({ ...symmetry, mode }));
  };

  const setSymmetryNumber = (
    key: "axisX" | "axisY" | "angleDeg" | "centerX" | "centerY" | "folds",
    value: number,
  ): void => {
    emitSymmetry(normalizeStudioSymmetrySettings({ ...symmetry, [key]: value }));
  };

  const maxedOut = rulers.length >= STUDIO_RULERS_MAX_PER_CANVAS;
  const modeLabel = (mode: StudioSymmetryMode): string =>
    tx(
      { off: "끄기", vertical: "수직", horizontal: "수평", quad: "4방향", radial: "방사형" }[mode],
      { off: "Off", vertical: "Vertical", horizontal: "Horizontal", quad: "Quad", radial: "Radial" }[mode],
    );

  return (
    <section
      aria-label={perspectiveOnly ? tx("원근 가이드", "Perspective guide") : tx("자 & 대칭 그리기", "Rulers & Symmetry")}
      className="w-full rounded-2xl border border-line bg-card p-4 text-fg"
    >
      {!perspectiveOnly && (<>
      <h2 className="text-sm font-bold">{tx("자 & 대칭 그리기", "Rulers & Symmetry")}</h2>
      <p className="mt-1 text-xs leading-5 text-fg-2">
        {tx(
          "자를 올려놓고 그리면 선이 자에 착 달라붙어요",
          "Lay a ruler on the canvas — your strokes snap right onto it.",
        )}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label={tx("자 종류", "Ruler types")}>
        {KIND_CARD_META.map(({ kind, Icon }) => (
          <button
            key={kind}
            type="button"
            onClick={() => addRuler(kind)}
            disabled={maxedOut}
            className="rounded-xl border border-line bg-canvas p-2 text-left transition-colors hover:border-[#4f9cf9] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RulerPreview
              kind={kind}
              color={rulers.find((r) => r.kind === kind)?.color ?? "#4f9cf9"}
              label={tx(
                `${kindName(kind)} 미리보기`,
                `${kindName(kind)} preview`,
              )}
            />
            <span className="mt-1.5 flex items-center gap-1.5 text-xs font-bold">
              <Icon size={14} aria-hidden="true" className="shrink-0 text-fg-2" />
              {kindName(kind)}
            </span>
            <span className="mt-0.5 block text-xs leading-4 text-fg-3">
              {kindDesc(kind)}
            </span>
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#4f9cf9]">
              <Plus size={12} aria-hidden="true" />
              {tx("올리기", "Add")}
            </span>
          </button>
        ))}
      </div>
      {maxedOut && (
        <p className="mt-2 text-xs text-fg-3">
          {tx("자는 최대 12개까지 올릴 수 있어요", "Up to 12 rulers can be placed.")}
        </p>
      )}

      <h3 className="mt-4 text-xs font-bold text-fg-2">{tx("올려놓은 자", "Rulers on canvas")}</h3>
      {rulers.length === 0 ? (
        <p className="mt-1.5 rounded-xl border border-dashed border-line p-3 text-center text-xs leading-5 text-fg-3">
          {tx(
            "아직 올린 자가 없어요. 위에서 자를 골라 올려보세요.",
            "No rulers yet — pick one above.",
          )}
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {rulers.map((ruler) => (
            <li
              key={ruler.id}
              className="rounded-xl border border-line bg-canvas p-2.5"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rounded-full border border-line"
                  style={{ backgroundColor: ruler.color }}
                />
                <span className="min-w-0 flex-1 truncate text-xs font-bold">
                  {ruler.name}
                </span>
                <button
                  type="button"
                  aria-pressed={ruler.visible}
                  aria-label={ruler.visible ? tx("자 숨기기", "Hide ruler") : tx("자 보이기", "Show ruler")}
                  title={ruler.visible ? tx("자 숨기기", "Hide ruler") : tx("자 보이기", "Show ruler")}
                  onClick={() => patchRuler(ruler.id, { visible: !ruler.visible })}
                  className="grid size-8 place-items-center rounded-lg text-fg-2 hover:bg-card"
                >
                  {ruler.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  aria-pressed={ruler.snapEnabled}
                  aria-label={ruler.snapEnabled ? tx("자 스냅 끄기", "Disable ruler snap") : tx("자 스냅 켜기", "Enable ruler snap")}
                  title={ruler.snapEnabled ? tx("자 스냅 끄기", "Disable ruler snap") : tx("자 스냅 켜기", "Enable ruler snap")}
                  onClick={() => patchRuler(ruler.id, { snapEnabled: !ruler.snapEnabled })}
                  className={`grid size-8 place-items-center rounded-lg hover:bg-card ${
                    ruler.snapEnabled ? "text-[#4f9cf9]" : "text-fg-3"
                  }`}
                >
                  <Magnet size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={tx("자 삭제", "Delete ruler")}
                  title={tx("자 삭제", "Delete ruler")}
                  onClick={() => removeRuler(ruler.id)}
                  className="grid size-8 place-items-center rounded-lg text-fg-3 hover:bg-card hover:text-fg"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
              <div
                className="mt-2 flex items-center gap-1.5"
                role="group"
                aria-label={tx("자 색상", "Ruler color")}
              >
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={ruler.color.toLowerCase() === preset}
                    aria-label={tx(`자 색상 ${preset}`, `Ruler color ${preset}`)}
                    onClick={() => patchRuler(ruler.id, { color: preset })}
                    className={`size-6 rounded-full border-2 transition-transform ${
                      ruler.color.toLowerCase() === preset
                        ? "scale-110 border-fg"
                        : "border-transparent hover:scale-105"
                    }`}
                    style={{ backgroundColor: preset }}
                  />
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      </>)}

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
            emitPerspective(
              !perspectiveEnabled,
              perspectiveSnapEnabled,
              perspectiveGuide,
            )
          }
          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
            perspectiveEnabled
              ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                onClick={() => applyPerspectiveKind(kind)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectiveGuide.kind === kind
                    ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                emitPerspective(
                  true,
                  !perspectiveSnapEnabled,
                  perspectiveGuide,
                )
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                perspectiveSnapEnabled
                  ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                onClick={() => applyPerspectivePreset(preset.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectivePresetId === preset.id
                    ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                    emitPerspectiveFull(
                      true,
                      perspectiveSnapEnabled,
                      perspectiveGuide,
                      { ...currentPerspectiveExtras(), gridDensity: density },
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    perspectiveGridDensity === density
                      ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                emitPerspectiveFull(
                  true,
                  perspectiveSnapEnabled,
                  perspectiveGuide,
                  {
                    ...currentPerspectiveExtras(),
                    displayMode:
                      perspectiveDisplayMode === "fisheye"
                        ? "linear"
                        : "fisheye",
                  },
                )
              }
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                perspectiveDisplayMode === "fisheye"
                  ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
                  emitPerspectiveFull(
                    true,
                    perspectiveSnapEnabled,
                    perspectiveGuide,
                    { ...currentPerspectiveExtras(), auxiliaryKind: kind },
                  )
                }
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  perspectiveAuxiliaryKind === kind
                    ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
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
              setStagedComfyGuideNotice(
                tx(
                  `${staged.labelKo} (${staged.width}×${staged.height}px) 구도 가이드를 ComfyUI 선화 슬롯에 올렸어요.`,
                  `Staged ${staged.labelKo} (${staged.width}×${staged.height}px) to ComfyUI lineart slot.`,
                ),
              );
            }}
            className="min-h-11 w-full rounded-lg border border-[#4f9cf9] bg-[#4f9cf9]/10 px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-[#4f9cf9]/20"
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
              className="text-xs font-semibold text-[#4f9cf9]"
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

      {!perspectiveOnly && (<>
      <h3 className="mt-4 text-xs font-bold text-fg-2">{tx("대칭 그리기", "Mirror drawing")}</h3>
      <p className="mt-1 text-xs leading-5 text-fg-3">
        {tx(
          "한 번 그리면 대칭 위치에 똑같이 그려져요",
          "Draw once — it appears mirrored everywhere",
        )}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={tx("대칭 모드", "Symmetry mode")}>
        {STUDIO_SYMMETRY_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={symmetry.mode === mode}
            onClick={() => setSymmetryMode(mode)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              symmetry.mode === mode
                ? "border-[#4f9cf9] bg-[#4f9cf9]/15 text-fg"
                : "border-line bg-canvas text-fg-2 hover:text-fg"
            }`}
          >
            {modeLabel(mode)}
          </button>
        ))}
      </div>

      {symmetry.mode !== "off" && (
        <div className="mt-3 space-y-2.5 rounded-xl border border-line bg-canvas p-3">
          {(symmetry.mode === "vertical" || symmetry.mode === "quad") && (
            <SliderRow
              label={tx("수직축 위치", "Vertical axis")}
              value={Math.round(symmetry.axisX)}
              min={0}
              max={CANVAS_W}
              unit="px"
              onChange={(value) => setSymmetryNumber("axisX", value)}
            />
          )}
          {(symmetry.mode === "horizontal" || symmetry.mode === "quad") && (
            <SliderRow
              label={tx("수평축 위치", "Horizontal axis")}
              value={Math.round(symmetry.axisY)}
              min={0}
              max={CANVAS_H}
              unit="px"
              onChange={(value) => setSymmetryNumber("axisY", value)}
            />
          )}
          {(symmetry.mode === "vertical" ||
            symmetry.mode === "horizontal" ||
            symmetry.mode === "quad") && (
            <SliderRow
              label={tx("축 각도", "Axis angle")}
              value={Math.round(symmetry.angleDeg)}
              min={-45}
              max={45}
              unit="°"
              onChange={(value) => setSymmetryNumber("angleDeg", value)}
            />
          )}
          {symmetry.mode === "radial" && (
            <>
              <SliderRow
                label={tx("방사형 중심 X", "Radial center X")}
                value={Math.round(symmetry.centerX)}
                min={0}
                max={CANVAS_W}
                unit="px"
                onChange={(value) => setSymmetryNumber("centerX", value)}
              />
              <SliderRow
                label={tx("방사형 중심 Y", "Radial center Y")}
                value={Math.round(symmetry.centerY)}
                min={0}
                max={CANVAS_H}
                unit="px"
                onChange={(value) => setSymmetryNumber("centerY", value)}
              />
              <SliderRow
                label={tx("분할 수", "Segments")}
                value={symmetry.folds}
                min={STUDIO_SYMMETRY_FOLDS_MIN}
                max={STUDIO_SYMMETRY_FOLDS_MAX}
                unit=""
                onChange={(value) => setSymmetryNumber("folds", value)}
              />
            </>
          )}
          <p className="text-xs leading-4 text-fg-3">
            {tx(
              "캔버스에서 축·중심점을 드래그해도 이동해요",
              "You can also drag the axis or center on the canvas",
            )}
          </p>
        </div>
      )}
      </>)}
    </section>
  );
}

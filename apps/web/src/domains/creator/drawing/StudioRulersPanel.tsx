/**
 * StudioRulersPanel.tsx — 자(rulers) + 원근 가이드 + 대칭 그리기 설정 패널.
 */

import type { StudioPerspectiveGuideState } from "./studio-perspective-guide-state";

import { useRef, useState } from "react";

import { CircleDot, Eye, EyeOff, Magnet, Plus, Pyramid, Ruler, Spline, Trash2 } from "lucide-react";

import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import {
  StudioPerspectiveGuideSection,
  type PerspectiveExtras,
} from "./StudioPerspectiveGuideSection";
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
import { type PerspectiveAuxiliaryGuideKind, type PerspectiveGridDensity, type PerspectiveGuide, type PerspectiveKind } from "./studio-perspective-guide";
import { buildPerspectiveGuideSegments, createDefaultPerspectiveGuide, createPerspectiveGuideFromScenePreset, type PerspectiveGuideDisplayMode, type PerspectiveScenePresetId } from "./studio-perspective-guide-authoring";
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

  const perspectiveState = buildPerspectiveState(
    perspectiveEnabled,
    perspectiveSnapEnabled,
    perspectiveGuide,
    currentPerspectiveExtras(),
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
            className="rounded-xl border border-line bg-canvas p-2 text-left transition-colors hover:border-cool disabled:cursor-not-allowed disabled:opacity-50"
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
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-cool">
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
                    ruler.snapEnabled ? "text-cool" : "text-fg-3"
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

      <StudioPerspectiveGuideSection
        tx={tx}
        perspectiveEnabled={perspectiveEnabled}
        perspectiveSnapEnabled={perspectiveSnapEnabled}
        perspectiveGuide={perspectiveGuide}
        perspectivePresetId={perspectivePresetId}
        perspectiveGridDensity={perspectiveGridDensity}
        perspectiveDisplayMode={perspectiveDisplayMode}
        perspectiveAuxiliaryKind={perspectiveAuxiliaryKind}
        perspectiveCanvas={perspectiveCanvas}
        perspectiveState={perspectiveState}
        stagedComfyGuideNotice={stagedComfyGuideNotice}
        onEmitPerspective={emitPerspective}
        onEmitPerspectiveFull={emitPerspectiveFull}
        onApplyPerspectiveKind={applyPerspectiveKind}
        onApplyPerspectivePreset={applyPerspectivePreset}
        onStagePerspectiveGuideToAi={onStagePerspectiveGuideToAi}
        onStagedComfyGuideNotice={setStagedComfyGuideNotice}
      />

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
                ? "border-cool bg-cool/15 text-fg"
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

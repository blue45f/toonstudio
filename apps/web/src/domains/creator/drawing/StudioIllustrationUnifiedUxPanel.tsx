import { useMemo, useState, type ReactElement } from "react";

import { Brush, Clapperboard, Command, Contrast, FileImage, Layers, Palette, Printer, Smartphone, Sun, Wand } from "lucide-react";
import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { StudioPaintPalette } from "./StudioPaintPalette";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  CSP_BRUSH_SHAPE_BFPS_PRESETS,
  applyCspBrushShapePresetToStroke,
  type CspBrushShapePresetId,
} from "../../../../../../packages/studio-format-gateway/src/clip-compat-bfps-cscr-prmi";
import {
  evaluateCspPwglVividToonShading,
} from "../../../../../../packages/studio-format-gateway/src/clip-compat-fto-pwui-bento-design";
import {
  CSP_HAND_SETUP_PEP_PRESETS,
  interpolateCspHandSetupPadPose,
  type CspHandFingerGroup,
} from "../../../../../../packages/studio-format-gateway/src/clip-compat-hand-setup-pad";
import {
  CSP_SPWS_COMMAND_BAR_ITEMS,
  CSP_SPWS_DOCK_PALETTE_KIND_SPECS,
  resolveCspModifierKeyBehavior,
} from "../../../../../../packages/studio-format-gateway/src/clip-compat-tomd-spws-palette-dock";
import {
  stepCspMixPaletteStroke,
  type CspMixPaletteToolId,
  type RgbaColor01,
} from "./studio-illustration-comprehensive-suite";
import {
  CSP_CMYK_PRESS_INK_SPECS,
  applyCspIccSoftProofAndGamutCheck,
  generateCspAudioLipSyncTrack,
  type CspCmykPressProfileId,
} from "./studio-illustration-icc-audio-xpg-engine";
import { computeCspAiliaHanukeEnclosedGapMap } from "./studio-illustration-osqp-sharpyuv-ailia-engine";
import {
  CspPwEditSliderJoint,
  StudioCspCompleteArchiveFoilShortcutsSection,
  StudioCspLipPreviewScanSkShaperFiltersSection,
  StudioCspPwuiBentoToonSection,
} from "./StudioIllustrationPwuiBentoToonSection";
import { StudioCspTgcxsCertMdulCompanionSection } from "./StudioIllustrationTgcxsCertMdulCompanionSection";
import { StudioCspUrmlPuppetStoryAnimationSection } from "./StudioIllustrationUrmlPuppetStoryAnimationSection";

function parseHexToRgb255(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "").padEnd(6, "0");
  return [Number.parseInt(clean.slice(0, 2), 16) || 0, Number.parseInt(clean.slice(2, 4), 16) || 0, Number.parseInt(clean.slice(4, 6), 16) || 0];
}

function rgb255ToHex(r: number, g: number, b: number): string {
  const clamp = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function mixColor(hex: string): RgbaColor01 {
  const [r, g, b] = parseHexToRgb255(hex);
  return { r: r / 255, g: g / 255, b: b / 255, a: 1 };
}

function mixHex({ r, g, b }: RgbaColor01): string {
  return rgb255ToHex(r * 255, g * 255, b * 255);
}

function buildBilinearIntermediateColorGrid(
  topLeftHex: string, topRightHex: string, bottomLeftHex: string, bottomRightHex: string, gridSize = 5,
): readonly string[] {
  const [tl, tr, bl, br] = [parseHexToRgb255(topLeftHex), parseHexToRgb255(topRightHex), parseHexToRgb255(bottomLeftHex), parseHexToRgb255(bottomRightHex)];
  const cells: string[] = [];
  for (let row = 0; row < gridSize; row += 1) {
    const v = gridSize > 1 ? row / (gridSize - 1) : 0;
    for (let col = 0; col < gridSize; col += 1) {
      const u = gridSize > 1 ? col / (gridSize - 1) : 0;
      const r = (1 - u) * (1 - v) * tl[0] + u * (1 - v) * tr[0] + (1 - u) * v * bl[0] + u * v * br[0];
      const g = (1 - u) * (1 - v) * tl[1] + u * (1 - v) * tr[1] + (1 - u) * v * bl[1] + u * v * br[1];
      const b = (1 - u) * (1 - v) * tl[2] + u * (1 - v) * tr[2] + (1 - u) * v * bl[2] + u * v * br[2];
      cells.push(rgb255ToHex(r, g, b));
    }
  }
  return cells;
}

function buildApproximateColorGrid(baseHex: string, gridSize = 5): readonly string[] {
  const [baseR, baseG, baseB] = parseHexToRgb255(baseHex);
  const cells: string[] = [];
  const half = Math.floor(gridSize / 2);
  for (let row = 0; row < gridSize; row += 1) {
    const lumShift = (half - row) * 18;
    for (let col = 0; col < gridSize; col += 1) {
      const warmCoolShift = (col - half) * 16;
      cells.push(rgb255ToHex(baseR + lumShift + warmCoolShift, baseG + lumShift, baseB + lumShift - warmCoolShift));
    }
  }
  return cells;
}

export type StudioCspUnifiedUxTabId =
  | "command_dock"
  | "color_palettes"
  | "brush_3d_hand"
  | "icc_audio_ailia"
  | "pwui_bento_3d_toon"
  | "cs3o_foil_shortcuts_wkbridge"
  | "lippreview_scan_skshaper_filters"
  | "tgcxs_certmdul_mobile_companion"
  | "urml_puppet_story_anim_roku";

export type StudioCspWorkspacePresetId =
  | "presetMac_1_illustration"
  | "presetMac_2_comic"
  | "presetMac_3_category"
  | "ux_simple_mode";

export interface StudioClipStudioUnifiedUxPanelProps {
  readonly initialTab?: StudioCspUnifiedUxTabId;
  readonly initialWorkspacePreset?: StudioCspWorkspacePresetId;
  readonly initialThemeMode?: "dark" | "light";
  readonly brushColorHex?: string;
  readonly onSelectColorHex?: (hex: string) => void;
  readonly onSelectBrushShapePreset?: (presetId: CspBrushShapePresetId) => void;
  readonly onExecuteCommandBarItem?: (command: string) => void;
  readonly onLaunchBentoItem?: (bentoId: string, target: string) => void;
}

const UX_TABS = [
  { id: "color_palettes", ko: "색 섞기", en: "Mix colors", icon: Palette, glyph: "palette" },
  { id: "brush_3d_hand", ko: "붓과 손", en: "Brush & hand", icon: Brush, glyph: "brush" },
  { id: "command_dock", ko: "도구 배치", en: "Workspace", icon: Command, glyph: "settings" },
  { id: "icc_audio_ailia", ko: "인쇄·음성·선화", en: "Print, voice & lines", icon: Printer, glyph: "audio" },
  { id: "pwui_bento_3d_toon", ko: "연출·서체", en: "Shading & type", icon: Wand, glyph: "text" },
  { id: "cs3o_foil_shortcuts_wkbridge", ko: "소재·단축키", en: "Assets & shortcuts", icon: Layers, glyph: "materials" },
  { id: "lippreview_scan_skshaper_filters", ko: "스캔·필터", en: "Scan & filters", icon: FileImage, glyph: "image" },
  { id: "tgcxs_certmdul_mobile_companion", ko: "벡터·색 관리·모바일", en: "Vectors, color & mobile", icon: Smartphone, glyph: "phone" },
  { id: "urml_puppet_story_anim_roku", ko: "포즈·애니메이션", en: "Pose & animate", icon: Clapperboard, glyph: "animation" },
] as const;

const WORKSPACE_PRESETS: readonly {
  readonly id: StudioCspWorkspacePresetId;
  readonly labelKo: string;
  readonly badgeKo: string;
}[] = [
  { id: "presetMac_1_illustration", labelKo: "일러스트 기본 도크", badgeKo: "28팔레트 레이아웃" },
  { id: "presetMac_2_comic", labelKo: "코믹·웹툰 도크", badgeKo: "만화·톤·페이지 특화" },
  { id: "presetMac_3_category", labelKo: "카테고리별 도킹", badgeKo: "다열 탭 도크" },
  { id: "ux_simple_mode", labelKo: "심플 모드 레이아웃", badgeKo: "간소화 도구·40창" },
] as const;

const FINGER_GROUPS: readonly { readonly id: CspHandFingerGroup; readonly labelKo: string }[] = [
  { id: "thumb", labelKo: "엄지" },
  { id: "index", labelKo: "검지" },
  { id: "middle", labelKo: "중지" },
  { id: "ring", labelKo: "약지" },
  { id: "pinky", labelKo: "소지" },
] as const;

export function StudioClipStudioUnifiedUxPanel({
  initialTab = "command_dock",
  initialWorkspacePreset = "presetMac_1_illustration",
  initialThemeMode = "dark",
  brushColorHex,
  onSelectColorHex,
  onSelectBrushShapePreset,
  onExecuteCommandBarItem,
  onLaunchBentoItem,
}: StudioClipStudioUnifiedUxPanelProps): ReactElement {
  const [activeTab, setActiveTab] = useState<StudioCspUnifiedUxTabId>(initialTab);
  const [themeMode, setThemeMode] = useState<"dark" | "light">(initialThemeMode);
  const [workspacePreset, setWorkspacePreset] =
    useState<StudioCspWorkspacePresetId>(initialWorkspacePreset);
  const [lastExecutedCommand, setLastExecutedCommand] = useState<string>("filesave");

  const [shiftKey, setShiftKey] = useState<boolean>(false);
  const [ctrlOrMetaKey, setCtrlOrMetaKey] = useState<boolean>(false);
  const [altKey, setAltKey] = useState<boolean>(false);
  const [spaceKey, setSpaceKey] = useState<boolean>(false);
  const [stylusTailEraser, setStylusTailEraser] = useState<boolean>(false);

  const [cornerTl, setCornerTl] = useState<string>("#ff3b5c");
  const [cornerTr, setCornerTr] = useState<string>("#2ec4b6");
  const [cornerBl, setCornerBl] = useState<string>("#ffbe0b");
  const [cornerBr, setCornerBr] = useState<string>("#3a86ff");
  const [localColor, setLocalColor] = useState("#ff3b5c");
  const activeColorHex = brushColorHex ?? localColor;
  const bt = useBilingual("studio.paintMix");
  const [paint, setPaint] = useState(() => {
    const pad = mixColor(brushColorHex ?? "#8f68a8");
    return { pad, brush: pad };
  });

  const [selectedBrushPresetId, setSelectedBrushPresetId] =
    useState<CspBrushShapePresetId>("real_g_pen");
  const [handSpreadX01, setHandSpreadX01] = useState<number>(0.5);
  const [handFistY01, setHandFistY01] = useState<number>(0.25);
  const [handFistPresetId, setHandFistPresetId] = useState<"gu00" | "gu01" | "gu02" | "gu03">("gu00");
  const [handSide, setHandSide] = useState<"left" | "right">("left");
  const [lockedFingerSet, setLockedFingerSet] = useState<ReadonlySet<CspHandFingerGroup>>(() => new Set());

  const [cmykProfileId, setCmykProfileId] =
    useState<CspCmykPressProfileId>("JapanColor2001Coated");
  const [highlightOutOfGamut, setHighlightOutOfGamut] = useState<boolean>(true);

  const [toonShadingEnabled, setToonShadingEnabled] = useState<boolean>(true);
  const [vividnessPercent, setVividnessPercent] = useState<number>(500);
  const [lightIntensityPercent, setLightIntensityPercent] = useState<number>(30);
  const [selectedFtoFont, setSelectedFtoFont] = useState<string>("IwaAntStd-Bd");
  const [verticalBalloonMode, setVerticalBalloonMode] = useState<boolean>(true);


  const resolvedModifier = useMemo(
    () =>
      resolveCspModifierKeyBehavior({
        shiftKey,
        ctrlOrMetaKey,
        altKey,
        spaceKey,
        stylusTailEraser,
      }),
    [shiftKey, ctrlOrMetaKey, altKey, spaceKey, stylusTailEraser],
  );

  const intermediateGrid = useMemo(
    () => buildBilinearIntermediateColorGrid(cornerTl, cornerTr, cornerBl, cornerBr, 5),
    [cornerTl, cornerTr, cornerBl, cornerBr],
  );

  const approximateGrid = useMemo(
    () => buildApproximateColorGrid(activeColorHex, 5),
    [activeColorHex],
  );

  const brushProjection = useMemo(
    () => applyCspBrushShapePresetToStroke({ presetId: selectedBrushPresetId }),
    [selectedBrushPresetId],
  );

  const handPoseResult = useMemo(() => {
    const lockedFingers: Partial<Record<CspHandFingerGroup, readonly [number, number, number, number]>> = {};
    for (const group of lockedFingerSet) {
      lockedFingers[group] = [1, 0, 0, 0];
    }
    return interpolateCspHandSetupPadPose({
      spreadX01: handSpreadX01,
      fistY01: handFistY01,
      fistPresetId: handFistPresetId,
      handSide,
      lockedFingers,
    });
  }, [handSpreadX01, handFistY01, handFistPresetId, handSide, lockedFingerSet]);

  const iccProofSample = useMemo(() => {
    const [r, g, b] = parseHexToRgb255(activeColorHex);
    const sampleBytes = new Uint8ClampedArray([
      r, g, b, 255, 0, 255, 140, 255, 240, 30, 180, 255, 45, 90, 160, 255,
    ]);
    return applyCspIccSoftProofAndGamutCheck({
      rgbaBytes: sampleBytes,
      cmykProfileId,
      highlightOutOfGamut,
    });
  }, [activeColorHex, cmykProfileId, highlightOutOfGamut]);

  const lipSyncSampleCues = useMemo(() => {
    const sampleRateHz = 22050;
    const monoPcm = new Float32Array(sampleRateHz);
    for (let i = 0; i < monoPcm.length; i += 1) {
      const t = i / sampleRateHz;
      const env = Math.sin(Math.min(Math.PI, t * Math.PI * 2));
      monoPcm[i] = Math.sin(2 * Math.PI * 520 * t) * Math.max(0, env) * 0.65;
    }
    return generateCspAudioLipSyncTrack({
      clips: [
        {
          clipId: "dialogue-01",
          startFrame: 0,
          volumeGain01: 1.0,
          pitchRatio: 1.0,
          sampleRateHz,
          monoPcmSamples: monoPcm,
        },
      ],
      startFrame: 0,
      endFrame: 5,
      fps: 12,
    });
  }, []);

  const hanukeInspectSummary = useMemo(() => {
    const lineArt = new Uint8Array([255, 255, 255, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 255]);
    const flatFill = new Uint8Array([0, 0, 0, 0, 0, 200, 0, 0, 0, 0, 200, 0, 0, 0, 0, 0]);
    return computeCspAiliaHanukeEnclosedGapMap({
      lineAlphaBytes: lineArt,
      fillAlphaBytes: flatFill,
      width: 4,
      height: 4,
    });
  }, []);

  const pwglVividToonPreview = useMemo(() => {
    const [r, g, b] = parseHexToRgb255(activeColorHex);
    const l = lightIntensityPercent / 100;
    const res = evaluateCspPwglVividToonShading({
      texRgb01: [r / 255, g / 255, b / 255],
      ambientMaterialRgb01: [0.55, 0.55, 0.55],
      diffuseMaterialRgb01: [0.92, 0.92, 0.92],
      lightRgb01: [l, l, l],
      vividness: vividnessPercent / 100,
      maxSaturationEffect: 0.12,
      brightness: 0.8,
      toonShading: toonShadingEnabled,
      toonFaultList: [0.35, 0.7],
    });
    return {
      ...res,
      shadedHex: rgb255ToHex(
        res.shadedRgb01[0] * 255,
        res.shadedRgb01[1] * 255,
        res.shadedRgb01[2] * 255,
      ),
    };
  }, [activeColorHex, lightIntensityPercent, vividnessPercent, toonShadingEnabled]);

  const handlePickSwatch = (hex: string): void => {
    if (brushColorHex === undefined) setLocalColor(hex);
    onSelectColorHex?.(hex);
  };

  const handleMixStroke = (toolId: CspMixPaletteToolId, paintHex = activeColorHex): void => {
    const result = stepCspMixPaletteStroke({
      toolId,
      activeDrawingColor: mixColor(paintHex),
      carriedBrushReservoirColor: paint.brush,
      canvasSampleColor: paint.pad,
      pressure01: 0.8,
    });
    if (toolId === "mix-eyedropper") handlePickSwatch(mixHex(result.pickedDrawingColor));
    else setPaint({ pad: result.nextCanvasColor, brush: result.nextReservoirColor });
  };

  const toggleFingerLock = (finger: CspHandFingerGroup): void => {
    setLockedFingerSet((prev) => {
      const next = new Set(prev);
      if (next.has(finger)) {
        next.delete(finger);
      } else {
        next.add(finger);
      }
      return next;
    });
  };

  return (
    <section
      aria-label={bt("그리기 도구", "Drawing tools")}
      style={{ colorScheme: themeMode }}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2 text-xs text-fg"
    >
      <header className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="text-sm font-semibold">{bt("그리기 도구", "Drawing tools")}</h2>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs">
            <span className="sr-only">{bt("선택한 색", "Selected color")}</span>
            <span aria-hidden className="size-6 rounded-full border border-line-strong"
              style={{ backgroundColor: activeColorHex, forcedColorAdjust: "none" }} />
            {activeColorHex.toUpperCase()}
          </span>
          <button type="button" aria-pressed={themeMode === "dark"}
            aria-label={bt("입력 도구 어둡게 표시", "Dark form controls")}
            onClick={() => setThemeMode((prev) => prev === "dark" ? "light" : "dark")}
            className="grid size-11 place-items-center rounded-xl border border-line hover:bg-raised focus-visible:outline-accent">
            <ActionIcon icon={themeMode === "dark" ? Contrast : Sun} glyph={themeMode === "dark" ? "lightDark" : "sun"} />
          </button>
        </div>
      </header>

      <div role="tablist" aria-label={bt("그리기 도구 종류", "Drawing tool categories")}
        className="flex min-w-0 max-w-full snap-x gap-1 overflow-x-auto border-b border-line pb-1">
        {UX_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button key={tab.id} type="button" role="tab" tabIndex={selected ? 0 : -1}
              id={`csp-ux-tab-${tab.id}`} aria-selected={selected}
              aria-controls={selected ? `csp-ux-panel-${tab.id}` : undefined}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => {
                if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
                const count = UX_TABS.length;
                const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
                  Home: 0, End: count - 1 }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                event.stopPropagation();
                setActiveTab(UX_TABS[next]!.id);
                event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
              }}
              className={`inline-flex min-h-11 shrink-0 snap-start items-center gap-1 rounded-xl border px-2 text-xs font-semibold motion-safe:transition-colors focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                selected ? "border-accent bg-accent-soft text-fg" : "border-transparent text-fg-2 hover:bg-raised"
              }`}>
              <ActionIcon icon={tab.icon} glyph={tab.glyph} size={22} />
              {bt(tab.ko, tab.en)}
            </button>
          );
        })}
      </div>

      {activeTab === "command_dock" && (
        <div
          role="tabpanel"
          id="csp-ux-panel-command_dock"
          aria-labelledby="csp-ux-tab-command_dock"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="csp-workspace-preset-select" className="font-medium">
              워크스페이스 레이아웃 (.spws):
            </label>
            <select
              id="csp-workspace-preset-select"
              value={workspacePreset}
              onChange={(e) => setWorkspacePreset(e.target.value as StudioCspWorkspacePresetId)}
              className="rounded border border-line bg-panel px-2 py-1 text-xs"
            >
              {WORKSPACE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.labelKo} ({preset.badgeKo})
                </option>
              ))}
            </select>
            <span className="text-xs text-fg-2">
              도킹 팔레트 {CSP_SPWS_DOCK_PALETTE_KIND_SPECS.length}종 · 커맨드 바{" "}
              {CSP_SPWS_COMMAND_BAR_ITEMS.length}항목
            </span>
          </div>

          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-medium">상단 커맨드 바 (workspacetoolbaritem 21종)</span>
              <span className="text-xs text-fg-2">
                최근 실행: <code>{lastExecutedCommand}</code>
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {CSP_SPWS_COMMAND_BAR_ITEMS.map((item) => (
                <button
                  key={item.pwId}
                  type="button"
                  onClick={() => {
                    setLastExecutedCommand(item.command);
                    onExecuteCommandBarItem?.(item.command);
                  }}
                  className="rounded border border-line bg-card px-2 py-0.5 text-xs hover:border-accent"
                >
                  {item.labelKo}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 font-medium">
              수식 키 임시 도구 전환 시뮬레이터 (DefaultToolModifyKey.tomd / UXToolModifyKey.tomd)
            </div>
            <div className="mb-2 flex flex-wrap gap-2">
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={shiftKey} onChange={(e) => setShiftKey(e.target.checked)} />
                <span>Shift</span>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={ctrlOrMetaKey}
                  onChange={(e) => setCtrlOrMetaKey(e.target.checked)}
                />
                <span>Ctrl / Cmd</span>
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={altKey} onChange={(e) => setAltKey(e.target.checked)} />
                <span>Alt / Option</span>
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={spaceKey} onChange={(e) => setSpaceKey(e.target.checked)} />
                <span>Space</span>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={stylusTailEraser}
                  onChange={(e) => setStylusTailEraser(e.target.checked)}
                />
                <span>펜 뒷부분 스위치</span>
              </label>
            </div>
            <div
              data-testid="csp-modifier-resolution-readout"
              className="rounded bg-card px-2.5 py-1.5 text-xs"
            >
              <strong>{resolvedModifier.labelKo}</strong> → 일시 전환 도구:{" "}
              <span className="font-semibold text-accent">{resolvedModifier.temporaryToolKo}</span> (
              {resolvedModifier.descriptionKo}, flags={resolvedModifier.modifierFlags})
            </div>
          </div>
        </div>
      )}

      {activeTab === "color_palettes" && (
        <StudioPaintPalette activeColor={activeColorHex} padColor={mixHex(paint.pad)} brushColor={mixHex(paint.brush)}
          intermediate={intermediateGrid} similar={approximateGrid} corners={[
            { color: cornerTl, assign: setCornerTl }, { color: cornerTr, assign: setCornerTr },
            { color: cornerBl, assign: setCornerBl }, { color: cornerBr, assign: setCornerBr },
          ]}
          onPick={handlePickSwatch} onMix={handleMixStroke}
          onReset={() => {
            const pad = mixColor(activeColorHex);
            setPaint({ pad, brush: pad });
          }}
        />
      )}

      {activeTab === "brush_3d_hand" && (
        <div
          role="tabpanel"
          id="csp-ux-panel-brush_3d_hand"
          aria-labelledby="csp-ux-tab-brush_3d_hand"
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 font-medium">브러시 모양 프리셋 14종 (BrushPreset.bfps)</div>
            <div className="mb-2 flex flex-wrap gap-1">
              {CSP_BRUSH_SHAPE_BFPS_PRESETS.map((preset) => (
                <button
                  key={preset.presetId}
                  type="button"
                  onClick={() => {
                    setSelectedBrushPresetId(preset.presetId);
                    onSelectBrushShapePreset?.(preset.presetId);
                  }}
                  className={`rounded px-2 py-0.5 text-xs ${
                    selectedBrushPresetId === preset.presetId
                      ? "bg-accent text-fg"
                      : "border border-line bg-card"
                  }`}
                >
                  {preset.nodeNameKo}
                </button>
              ))}
            </div>
            <div data-testid="csp-bfps-stroke-readout" className="rounded bg-card p-2 text-xs">
              선택 모양: <strong>{brushProjection.preset.nodeNameKo}</strong> · 경도:{" "}
              {brushProjection.preset.brushHardness}% · 스텝 간격:{" "}
              {brushProjection.effectiveStepDistancePx.toFixed(2)}px · 종횡비:{" "}
              {brushProjection.aspectRatio.toFixed(2)}
            </div>
          </div>

          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-medium">3D 핸드 셋업 2D 포즈 패드 (handsetup_*.pep 6종 SLERP)</span>
              <button
                type="button"
                onClick={() => setHandSide((prev) => (prev === "left" ? "right" : "left"))}
                className="rounded border border-line bg-card px-2 py-0.5 text-xs"
              >
                손 방향: {handSide === "left" ? "왼손(Left)" : "오른손(Right)"}
              </button>
            </div>
            <div className="mb-2 flex flex-wrap gap-1">
              {(["gu00", "gu01", "gu02", "gu03"] as const).map((guId) => (
                <button
                  key={guId}
                  type="button"
                  onClick={() => setHandFistPresetId(guId)}
                  className={`rounded px-2 py-0.5 text-xs ${
                    handFistPresetId === guId ? "bg-accent text-fg" : "border border-line bg-card"
                  }`}
                >
                  {guId.toUpperCase()} ({CSP_HAND_SETUP_PEP_PRESETS[guId].aliasName})
                </button>
              ))}
            </div>
            <div className="mb-2 flex flex-col gap-1.5">
              <CspPwEditSliderJoint
                label="손가락 가로 벌림"
                value={Math.round(handSpreadX01 * 100)}
                min={0}
                max={100}
                onChange={(v) => setHandSpreadX01(v / 100)}
              />
              <CspPwEditSliderJoint
                label="손가락 세로 주먹 쥐기"
                value={Math.round(handFistY01 * 100)}
                min={0}
                max={100}
                onChange={(v) => setHandFistY01(v / 100)}
              />
            </div>
            <div className="mb-1.5 flex flex-wrap gap-1">
              {FINGER_GROUPS.map((fg) => {
                const locked = lockedFingerSet.has(fg.id);
                return (
                  <button
                    key={fg.id}
                    type="button"
                    onClick={() => toggleFingerLock(fg.id)}
                    className={`rounded px-2 py-0.5 text-xs ${
                      locked ? "bg-warn text-fg" : "border border-line bg-card"
                    }`}
                  >
                    {fg.labelKo} {locked ? "잠금" : "자유"}
                  </button>
                );
              })}
            </div>
            <div data-testid="csp-hand-pose-readout" className="rounded bg-card p-1.5 text-xs">
              보간 본 수: {Object.keys(handPoseResult.boneQuaternionsWxyz).length}개 · 손 방향:{" "}
              {handPoseResult.handSide} · 주먹 모드: {handPoseResult.fistPresetId}
            </div>
          </div>
        </div>
      )}

      {activeTab === "icc_audio_ailia" && (
        <div
          role="tabpanel"
          id="csp-ux-panel-icc_audio_ailia"
          aria-labelledby="csp-ux-tab-icc_audio_ailia"
          className="grid grid-cols-1 gap-3 md:grid-cols-3"
        >
          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 font-medium">ICC CMYK 소프트 프루프 (IccProfLib_CRT)</div>
            <select
              aria-label="CMYK 인쇄 프로파일 선택"
              value={cmykProfileId}
              onChange={(e) => setCmykProfileId(e.target.value as CspCmykPressProfileId)}
              className="mb-2 w-full rounded border border-line bg-card px-2 py-1 text-xs"
            >
              {(Object.keys(CSP_CMYK_PRESS_INK_SPECS) as CspCmykPressProfileId[]).map((id) => (
                <option key={id} value={id}>
                  {id} (총 잉크량 {CSP_CMYK_PRESS_INK_SPECS[id].totalInkLimitPercent}%)
                </option>
              ))}
            </select>
            <label className="mb-2 flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={highlightOutOfGamut}
                onChange={(e) => setHighlightOutOfGamut(e.target.checked)}
              />
              <span>색역 외(Out-of-Gamut) 경고 표시</span>
            </label>
            <div data-testid="csp-icc-proof-readout" className="rounded bg-card p-1.5 text-xs">
              최대 ΔE: {iccProofSample.maxDeltaE.toFixed(2)} · 색역 외 픽셀:{" "}
              {iccProofSample.outOfGamutPixelCount}개
            </div>
          </div>

          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 font-medium">타임라인 오디오 5모음 립싱크 (libAudioUtl.dylib)</div>
            <ul className="space-y-1 text-xs">
              {lipSyncSampleCues.map((cue) => (
                <li
                  key={cue.frameIndex}
                  className="flex items-center justify-between rounded bg-card px-2 py-0.5"
                >
                  <span>Frame #{cue.frameIndex}</span>
                  <span>RMS {(cue.rmsLevel01 * 100).toFixed(0)}%</span>
                  <span className="font-semibold text-accent">입모양: {cue.mouthShape}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded border border-line bg-panel p-2">
            <div className="mb-1.5 font-medium">선화 폐영역 칠 누락 감지 (libailia create_hanukemap)</div>
            <div data-testid="csp-hanuke-readout" className="rounded bg-card p-2 text-xs">
              감지된 미채움 미세 틈새(hanuke) 픽셀:{" "}
              <strong>{hanukeInspectSummary.detectedGapPixelCount}개</strong>
            </div>
          </div>
        </div>
      )}

      {activeTab === "pwui_bento_3d_toon" && (
        <StudioCspPwuiBentoToonSection
          toonShadingEnabled={toonShadingEnabled}
          onChangeToonShadingEnabled={setToonShadingEnabled}
          vividnessPercent={vividnessPercent}
          onChangeVividnessPercent={setVividnessPercent}
          lightIntensityPercent={lightIntensityPercent}
          onChangeLightIntensityPercent={setLightIntensityPercent}
          quantizedLightValue={pwglVividToonPreview.quantizedLightValue}
          appliedSaturationBoost={pwglVividToonPreview.appliedSaturationBoost}
          shadedHex={pwglVividToonPreview.shadedHex}
          selectedFtoFont={selectedFtoFont}
          onChangeSelectedFtoFont={setSelectedFtoFont}
          verticalBalloonMode={verticalBalloonMode}
          onChangeVerticalBalloonMode={setVerticalBalloonMode}
          onLaunchBentoItem={onLaunchBentoItem}
        />
      )}

      {activeTab === "cs3o_foil_shortcuts_wkbridge" && (
        <StudioCspCompleteArchiveFoilShortcutsSection />
      )}
      {activeTab === "lippreview_scan_skshaper_filters" && (
        <StudioCspLipPreviewScanSkShaperFiltersSection />
      )}
      {activeTab === "tgcxs_certmdul_mobile_companion" && (
        <StudioCspTgcxsCertMdulCompanionSection />
      )}
      {activeTab === "urml_puppet_story_anim_roku" && (
        <StudioCspUrmlPuppetStoryAnimationSection />
      )}
    </section>
  );
}

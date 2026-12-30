import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { FillGapAndUnderpaintGlyph } from "../components/StudioVisualControlGlyphs";
import { downloadBlob } from "../export/studio-export";
import { studioLayerBlendModeLabel } from "../studio-blend-preview";
import { resolveCelLightPinVector, type CelLightPinPreset } from "./studio-cel-shading-propagation";
import {
  buildUnderpaintingCanvasImageElements,
  createDefaultUnderpaintingDemoLineart,
  exportUnderpaintingResultToPsdBlob,
  loadUnderpaintingImageFromSrc,
} from "./studio-underpainting-canvas-bridge";
import {
  consumeStudioUnderpaintingSyncRequest,
  subscribeStudioUnderpaintingSyncRequest,
  type UnderpaintingOpenRequestPayload,
} from "./studio-underpainting-open-request";
import {
  compositeUnderpaintingLayers,
  DEFAULT_CHARACTER_PALETTES,
  runThreeLayerUnderpainting,
  UNDERPAINTING_CHARACTER_LABELS,
  type RgbColor,
  type UnderpaintingCharacterLabel,
  type UnderpaintingCharacterPalette,
  type UnderpaintingColorJob,
  type UnderpaintingImageLike,
  type UnderpaintingLayerRole,
  type UnderpaintingMarkingStroke,
  type UnderpaintingOutputMode,
  type UnderpaintingRunResult,
  type UnderpaintingShadingLevel,
} from "./studio-underpainting-three-layer-engine";

export interface StudioUnderpaintingColorizePanelProps {
  readonly cutId?: string;
  readonly savedJob?: Partial<UnderpaintingColorJob>;
  readonly initialResult?: UnderpaintingRunResult | null;
  readonly firstCutPalettes?: Partial<Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>>;
  readonly activeCanvasLineartSrc?: string | null;
  readonly activeCanvasLineartLayerId?: string | null;
  readonly activeCanvasLineartLabel?: string | null;
  readonly onCommit?: (result: UnderpaintingRunResult, job: UnderpaintingColorJob) => boolean | void | Promise<boolean | void>;
  readonly onActivity?: (message: string) => void;
  readonly onCloseDrawer?: () => void;
}

const LIGHT_PRESET_OPTIONS: readonly { readonly id: CelLightPinPreset; readonly label: string }[] = [
  { id: "top-left-45", label: "좌상단 45°" },
  { id: "top-down", label: "정수리 90°" },
  { id: "top-right-45", label: "우상단 45°" },
  { id: "left-side", label: "좌측광" },
  { id: "right-side", label: "우측광" },
  { id: "bottom-up", label: "하단 역광" },
];

const SHADING_LEVEL_OPTIONS: readonly { readonly id: UnderpaintingShadingLevel; readonly label: string }[] = [
  { id: "flat", label: "단색 플랫" },
  { id: "cel_1", label: "1단 셀" },
  { id: "cel_2", label: "2단 셀" },
  { id: "cel_highlight", label: "셀 + 하이라이트" },
];

const OUTPUT_MODE_OPTIONS: readonly { readonly id: UnderpaintingOutputMode; readonly label: string }[] = [
  { id: "base_shadow_highlight", label: "3층 분리(선화+기본+음영+빛)" },
  { id: "base_shadow", label: "2층 분리(선화+기본+음영)" },
  { id: "flat_base", label: "선화+기본색 2층" },
  { id: "flattened", label: "단일 병합" },
];

function rgbToHex(rgb: RgbColor): string {
  return `#${rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0")).join("")}`;
}

function hexToRgb(hex: string, fallback: RgbColor): RgbColor {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return fallback;
  const raw = match[1]!;
  return [Number.parseInt(raw.slice(0, 2), 16), Number.parseInt(raw.slice(2, 4), 16), Number.parseInt(raw.slice(4, 6), 16)];
}

function mergeCharacterPalettes(
  incoming?: Partial<Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>>,
): Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette> {
  return {
    A: incoming?.A ?? DEFAULT_CHARACTER_PALETTES.A,
    B: incoming?.B ?? DEFAULT_CHARACTER_PALETTES.B,
    C: incoming?.C ?? DEFAULT_CHARACTER_PALETTES.C,
    D: incoming?.D ?? DEFAULT_CHARACTER_PALETTES.D,
    E: incoming?.E ?? DEFAULT_CHARACTER_PALETTES.E,
    F: incoming?.F ?? DEFAULT_CHARACTER_PALETTES.F,
  };
}

export function StudioUnderpaintingColorizePanel({
  cutId: propCutId = "CUT-01",
  savedJob,
  firstCutPalettes,
  activeCanvasLineartSrc,
  activeCanvasLineartLayerId,
  activeCanvasLineartLabel,
  onCommit,
  onActivity,
  onCloseDrawer,
}: StudioUnderpaintingColorizePanelProps): ReactElement {
  const bt = useBilingual("StudioUnderpaintingColorizePanel");
  const demo = useMemo(() => createDefaultUnderpaintingDemoLineart(192, 192), []);
  const pendingAtMount = useMemo(() => consumeStudioUnderpaintingSyncRequest(), []);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cutId, setCutId] = useState(pendingAtMount?.cutId ?? savedJob?.cutId ?? propCutId);
  const [sourceImage, setSourceImage] = useState<UnderpaintingImageLike>(pendingAtMount?.image ?? demo.image);
  const [sourceLabel, setSourceLabel] = useState(
    pendingAtMount?.sourceHintsSeedCount
      ? `색상 안내 핀 ${pendingAtMount.sourceHintsSeedCount}개 연동`
      : activeCanvasLineartLabel ?? "기본 데모 선화",
  );
  const [lineartLayerId, setLineartLayerId] = useState(
    pendingAtMount?.sourceLineartLayerId ?? savedJob?.lineartLayerId ?? activeCanvasLineartLayerId ?? "lineart-1",
  );
  const [activeLabel, setActiveLabel] = useState<UnderpaintingCharacterLabel>("A");
  const [palettes, setPalettes] = useState<Record<UnderpaintingCharacterLabel, UnderpaintingCharacterPalette>>(() =>
    mergeCharacterPalettes(pendingAtMount?.characterPalettes ?? savedJob?.characterPalettes ?? firstCutPalettes),
  );
  const [strokes, setStrokes] = useState<readonly UnderpaintingMarkingStroke[]>(() =>
    pendingAtMount?.markingStrokes?.length
      ? pendingAtMount.markingStrokes
      : savedJob?.markingStrokes?.length
        ? savedJob.markingStrokes
        : demo.defaultStrokes,
  );
  const [propagateFromFirstCut, setPropagateFromFirstCut] = useState(savedJob?.propagateFromFirstCut ?? true);
  const [lightPreset, setLightPreset] = useState<CelLightPinPreset>("top-left-45");
  const [shadingLevel, setShadingLevel] = useState<UnderpaintingShadingLevel>(savedJob?.shadingLevel ?? "cel_2");
  const [outputMode, setOutputMode] = useState<UnderpaintingOutputMode>(savedJob?.outputMode ?? "base_shadow_highlight");
  const [shadowOpacity, setShadowOpacity] = useState(savedJob?.shadowOpacity ?? 0.48);
  const [gapCloseRadiusPx, setGapCloseRadiusPx] = useState<number>(
    typeof savedJob?.gapCloseRadiusPx === "number" ? savedJob.gapCloseRadiusPx : 3,
  );
  const [protectMicroHighlights, setProtectMicroHighlights] = useState<boolean>(
    (savedJob?.protectMicroDetailAreaPx ?? 24) > 0,
  );
  const [visibleRoles, setVisibleRoles] = useState<Record<UnderpaintingLayerRole, boolean>>({
    lineart: true,
    base: true,
    shadow: true,
    highlight: true,
    flattened: true,
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [psdBusy, setPsdBusy] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);

  const applySyncPayload = useCallback(
    (payload: UnderpaintingOpenRequestPayload) => {
      setCutId(payload.cutId);
      if (payload.image) setSourceImage(payload.image);
      if (payload.sourceLineartLayerId) setLineartLayerId(payload.sourceLineartLayerId);
      if (payload.characterPalettes) {
        setPalettes((prev) => ({ ...prev, ...payload.characterPalettes }));
      }
      if (payload.markingStrokes?.length) setStrokes(payload.markingStrokes);
      setSourceLabel(
        payload.sourceHintsSeedCount
          ? `자동 채색 힌트 시드 ${payload.sourceHintsSeedCount}개 연동`
          : "연동된 선화 레이어",
      );
      setStatusMessage("자동 채색 힌트의 A~F 핀과 색상을 3층 엔진에 불러왔어요.");
      onActivity?.("자동 채색 힌트 시드를 3층 언더페인팅 핀으로 동기화했어요.");
    },
    [onActivity],
  );

  useEffect(() => subscribeStudioUnderpaintingSyncRequest(applySyncPayload), [applySyncPayload]);

  useEffect(() => {
    let cancelled = false;
    const src = pendingAtMount?.imageSrc ?? (!pendingAtMount?.image ? activeCanvasLineartSrc : null);
    if (!src) return undefined;
    void loadUnderpaintingImageFromSrc(src, 360)
      .then((loaded) => {
        if (cancelled) return;
        setSourceImage(loaded);
        setSourceLabel(activeCanvasLineartLabel ?? "현재 캔버스 선화");
      })
      .catch(() => {
        // 이미지 디코드가 불가한 환경에서는 기본 선화를 유지한다.
      });
    return () => {
      cancelled = true;
    };
  }, [activeCanvasLineartLabel, activeCanvasLineartSrc, pendingAtMount]);

  const resolvedLight = useMemo(() => resolveCelLightPinVector({ preset: lightPreset }), [lightPreset]);

  const currentJob = useMemo<UnderpaintingColorJob>(
    () => ({
      cutId,
      lineartLayerId,
      characterPalettes: palettes,
      markingStrokes: strokes,
      outputMode,
      shadingLevel,
      propagateFromFirstCut,
      lightDirection: resolvedLight.lightSourceVector,
      shadowOpacity,
      gapCloseRadiusPx,
      protectMicroDetailAreaPx: protectMicroHighlights ? 24 : 0,
    }),
    [cutId, gapCloseRadiusPx, lineartLayerId, outputMode, palettes, propagateFromFirstCut, protectMicroHighlights, resolvedLight.lightSourceVector, shadingLevel, shadowOpacity, strokes],
  );

  const runResult = useMemo<UnderpaintingRunResult>(
    () => runThreeLayerUnderpainting(sourceImage, currentJob, propagateFromFirstCut ? firstCutPalettes : undefined),
    [currentJob, firstCutPalettes, propagateFromFirstCut, sourceImage],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const visibleLayers = runResult.layers.filter((layer) => visibleRoles[layer.role]);
    const composite = compositeUnderpaintingLayers(sourceImage.width, sourceImage.height, visibleLayers);
    canvas.width = composite.width;
    canvas.height = composite.height;
    try {
      const ctx = canvas.getContext("2d");
      if (ctx && typeof ImageData !== "undefined") {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(composite.data), composite.width, composite.height), 0, 0);
      }
    } catch {
      // jsdom 등 2D 컨텍스트 미지원 시 canvas 속성만 갱신한다.
    }
  }, [runResult, sourceImage.height, sourceImage.width, visibleRoles]);

  const handleCanvasPinClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const nx = Math.max(0, Math.min(1, Number(((event.clientX - rect.left) / width).toFixed(3))));
    const ny = Math.max(0, Math.min(1, Number(((event.clientY - rect.top) / height).toFixed(3))));
    const nextStroke: UnderpaintingMarkingStroke = { cutId, label: activeLabel, normalizedXY: [nx, ny] };
    setStrokes((prev) => [...prev, nextStroke]);
    setStatusMessage(`인물 ${activeLabel} 마커를 (${Math.round(nx * 100)}%, ${Math.round(ny * 100)}%) 위치에 찍었어요.`);
  };

  const handleRemovePin = (index: number) => {
    setStrokes((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateActivePaletteColor = (channel: "baseRgb" | "shadowRgb", hex: string) => {
    setPalettes((prev) => {
      const current = prev[activeLabel];
      return { ...prev, [activeLabel]: { ...current, [channel]: hexToRgb(hex, current[channel]) } };
    });
  };

  const handleCommitToCanvas = async () => {
    if (commitBusy) return;
    if (!onCommit) {
      setStatusMessage("캔버스 연결이 없어 원고에 넣을 수 없어요. PSD로 내보내거나 캔버스에서 다시 열어 주세요.");
      return;
    }
    const failed = bt("레이어를 캔버스에 넣지 못했어요. 다시 시도해 주세요.", "Could not add the layers to the canvas. Please try again.");
    setCommitBusy(true);
    setStatusMessage("");
    let message: string;
    try {
      buildUnderpaintingCanvasImageElements(runResult, { width: 1080, height: 1350 }, "preview-check");
      const committed = await onCommit(runResult, currentJob);
      message = committed === false
        ? failed
        : bt(`${runResult.layers.length}개 분리 레이어(${runResult.layers.map((layer) => layer.label).join(" · ")})를 캔버스에 반영했어요.`, `Added ${runResult.layers.length} layers to the canvas.`);
    } catch (error) {
      message = error instanceof Error && error.message ? `${failed} ${error.message}` : failed;
    } finally {
      setCommitBusy(false);
    }
    setStatusMessage(message);
    onActivity?.(message);
  };

  const handleExportPsd = async () => {
    setPsdBusy(true);
    try {
      const { blob, filename, layerCount } = await exportUnderpaintingResultToPsdBlob(runResult);
      downloadBlob(blob, filename);
      const msg = `분리 PSD(${layerCount}개 레이어 · ${filename})를 저장했어요.`;
      setStatusMessage(msg);
      onActivity?.(msg);
    } catch (error) {
      setStatusMessage(error instanceof Error ? `PSD를 내보내지 못했어요: ${error.message}` : "PSD를 내보내지 못했어요.");
    } finally {
      setPsdBusy(false);
    }
  };

  const activePalette = palettes[activeLabel];

  return (
    <section
      data-testid="studio-underpainting-colorize-panel"
      className="space-y-3 rounded-2xl border border-line bg-card p-3.5 text-fg [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">3층 분리 A~F 자동 밑색 · 명암</h3>
          <p className="text-xs text-fg-2">
            선화(곱하기 합성·잠금) 아래에 기본색 · 음영 · 하이라이트 레이어를 동시에 생성해 캔버스와 PSD로 바로 넘겨요.
          </p>
        </div>
        <span className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2 tabular-nums">
          {sourceLabel} · {sourceImage.width}×{sourceImage.height}
        </span>
      </header>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="space-y-2 rounded-xl border border-line bg-panel p-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-fg">프리뷰 캔버스 클릭으로 {activeLabel} 핀 찍기</span>
            <button
              type="button"
              onClick={() => setStrokes(demo.defaultStrokes)}
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised"
            >
              기본 핀 복원
            </button>
          </div>
          <div className="relative mx-auto aspect-square w-full max-w-[260px] overflow-hidden rounded-xl border border-line bg-card shadow-inner">
            <canvas
              ref={canvasRef}
              data-testid="underpainting-live-canvas"
              onClick={handleCanvasPinClick}
              className="h-full w-full cursor-crosshair object-contain"
              aria-label="3층 언더페인팅 실시간 프리뷰 캔버스"
            />
            {strokes.map((stroke, idx) => {
              const color = palettes[stroke.label].baseRgb;
              return (
                <button
                  key={`${stroke.label}-${idx}`}
                  type="button"
                  data-testid={`underpainting-pin-${stroke.label}-${idx}`}
                  onClick={() => handleRemovePin(idx)}
                  title={`인물 ${stroke.label} 핀 지우기`}
                  style={{
                    left: `${Math.round(stroke.normalizedXY[0] * 100)}%`,
                    top: `${Math.round(stroke.normalizedXY[1] * 100)}%`,
                    backgroundColor: rgbToHex(color),
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border-2 border-card text-xs font-bold text-fg shadow"
                >
                  {stroke.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2 tabular-nums">
            <span>채색 {runResult.paintedPixelCount.toLocaleString()}px</span>
            <span>음영 {runResult.shadowPixelCount.toLocaleString()}px</span>
            <span>하이라이트 {runResult.highlightPixelCount.toLocaleString()}px</span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="space-y-1.5 rounded-xl border border-line bg-panel p-2.5">
            <span className="text-xs font-medium text-fg">A~F 인물 마커 핀 선택</span>
            <div className="grid grid-cols-6 gap-1.5">
              {UNDERPAINTING_CHARACTER_LABELS.map((label) => {
                const pal = palettes[label];
                const isActive = activeLabel === label;
                const count = strokes.filter((s) => s.label === label).length;
                return (
                  <button
                    key={label}
                    type="button"
                    data-testid={`underpainting-label-${label}`}
                    onClick={() => setActiveLabel(label)}
                    className={`min-h-11 rounded-lg border px-1.5 py-1 text-xs font-semibold transition-colors ${
                      isActive ? "border-accent bg-accent/10 text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-2.5 w-2.5 rounded-full border border-black/15" style={{ backgroundColor: rgbToHex(pal.baseRgb) }} />
                      {label}
                    </span>
                    <span className="block text-xs text-fg-2 tabular-nums">{count}핀</span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5">
                <span>{activeLabel} 기본색</span>
                <input
                  type="color"
                  data-testid="underpainting-base-color-input"
                  value={rgbToHex(activePalette.baseRgb)}
                  onChange={(e) => updateActivePaletteColor("baseRgb", e.target.value)}
                  className="h-11 w-11 shrink-0 cursor-pointer rounded border border-line bg-transparent"
                />
              </label>
              <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5">
                <span>{activeLabel} 그림자 톤</span>
                <input
                  type="color"
                  data-testid="underpainting-shadow-color-input"
                  value={rgbToHex(activePalette.shadowRgb)}
                  onChange={(e) => updateActivePaletteColor("shadowRgb", e.target.value)}
                  className="h-11 w-11 shrink-0 cursor-pointer rounded border border-line bg-transparent"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-panel p-2.5 text-xs">
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5">
              <span>첫 컷 팔레트 연속 전파 ({firstCutPalettes ? "첫 컷 팔레트 연결됨" : "현재 팔레트 사용"})</span>
              <input
                type="checkbox"
                data-testid="underpainting-propagate-toggle"
                checked={propagateFromFirstCut}
                onChange={(e) => setPropagateFromFirstCut(e.target.checked)}
                className="size-4 shrink-0 accent-accent"
              />
            </label>

            <div>
              <span className="mb-1 block font-medium tabular-nums text-fg">광원 각도 ({resolvedLight.angleDeg}°)</span>
              <div className="grid grid-cols-3 gap-1.5">
                {LIGHT_PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`underpainting-light-${opt.id}`}
                    onClick={() => setLightPreset(opt.id)}
                    className={`min-h-11 rounded-lg border px-2 text-xs font-medium ${
                      lightPreset === opt.id ? "border-accent bg-accent/10 text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-1">
                <span className="block font-medium text-fg-2">명암 단계</span>
                <select
                  data-testid="underpainting-shading-select"
                  value={shadingLevel}
                  onChange={(e) => setShadingLevel(e.target.value as UnderpaintingShadingLevel)}
                  className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg"
                >
                  {SHADING_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block font-medium text-fg-2">출력 레이어 구성</span>
                <select
                  data-testid="underpainting-output-mode-select"
                  value={outputMode}
                  onChange={(e) => setOutputMode(e.target.value as UnderpaintingOutputMode)}
                  className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg"
                >
                  {OUTPUT_MODE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2 rounded-lg border border-line bg-card p-2.5" data-testid="underpainting-gap-cross-section">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-fg">틈새 닫기 · 선 아래 채움 · 미세 하이라이트 보호</span>
                <span className="font-mono text-xs text-fg-3 tabular-nums">
                  {gapCloseRadiusPx}px · {protectMicroHighlights ? "<24px² 보호" : "보호 끔"}
                </span>
              </div>
              <FillGapAndUnderpaintGlyph
                gapCloseRadiusPx={gapCloseRadiusPx}
                expansionPx={1.5}
                fillColor={rgbToHex(activePalette.baseRgb)}
                protectMicroHighlights={protectMicroHighlights}
              />
              <label className="flex min-h-11 items-center justify-between gap-3">
                <span className="tabular-nums text-fg-2">틈새 닫기 반경 ({gapCloseRadiusPx}px)</span>
                <input
                  type="range"
                  data-testid="underpainting-gap-close-slider"
                  aria-label="틈새 닫기 반경"
                  min={0}
                  max={12}
                  step={1}
                  value={gapCloseRadiusPx}
                  onChange={(e) => setGapCloseRadiusPx(Number(e.target.value))}
                  className="h-11 w-36 cursor-pointer accent-accent"
                />
              </label>
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-panel px-2.5">
                <span className="text-fg-2">미세 하이라이트 (&lt; 24px²) 보호</span>
                <input
                  type="checkbox"
                  data-testid="underpainting-micro-highlight-toggle"
                  checked={protectMicroHighlights}
                  onChange={(e) => setProtectMicroHighlights(e.target.checked)}
                  className="size-4 shrink-0 accent-accent"
                />
              </label>
            </div>

            <label className="flex min-h-11 items-center justify-between gap-3">
              <span className="tabular-nums text-fg-2">음영 농도 ({Math.round(shadowOpacity * 100)}%)</span>
              <input
                type="range"
                min={30}
                max={75}
                value={Math.round(shadowOpacity * 100)}
                onChange={(e) => setShadowOpacity(Number(e.target.value) / 100)}
                className="h-11 w-36 cursor-pointer accent-accent"
              />
            </label>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-panel p-2.5">
        <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-fg">
          <span>생성된 레이어 스택 ({runResult.layers.length}층)</span>
          <span className="text-xs text-fg-2">클릭해 프리뷰 표시 켜기/끄기</span>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {runResult.layers.map((layer) => (
            <label
              key={layer.id}
              htmlFor={`underpaint-vis-${layer.role}`}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-fg">
                {layer.label}
                <span className="block truncate text-xs font-normal tabular-nums text-fg-2">
                  {layer.blendMode === "normal" ? "보통 (Normal)" : studioLayerBlendModeLabel(layer.blendMode)} · {Math.round(layer.opacity * 100)}%{layer.clipping ? " · 클리핑" : ""}{layer.locked ? " · 잠금" : ""}
                </span>
              </span>
              <input
                id={`underpaint-vis-${layer.role}`}
                type="checkbox"
                checked={visibleRoles[layer.role]}
                onChange={(e) => setVisibleRoles((prev) => ({ ...prev, [layer.role]: e.target.checked }))}
                className="size-4 shrink-0 accent-accent"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="underpainting-commit-canvas-btn"
          onClick={() => void handleCommitToCanvas()}
          disabled={!onCommit || commitBusy}
          aria-busy={commitBusy}
          title={!onCommit ? bt("캔버스 연결이 없어 원고에 넣을 수 없어요", "Open a canvas to add layers") : undefined}
          className="min-h-11 flex-1 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-transform enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {commitBusy ? bt("밑칠을 넣는 중…", "Adding layers…") : onCommit
            ? bt(`밑칠 ${runResult.layers.length}개 레이어 캔버스에 넣기`, `Add ${runResult.layers.length} layers to canvas`)
            : bt("캔버스 연결 없음 · 원고에 넣을 수 없어요", "Open a canvas to add layers")}
        </button>
        <button
          type="button"
          data-testid="underpainting-export-psd-btn"
          disabled={psdBusy}
          onClick={() => void handleExportPsd()}
          className="min-h-11 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50"
        >
          {psdBusy ? "PSD 만드는 중..." : "PSD 내보내기"}
        </button>
        {onCloseDrawer ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            className="min-h-11 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 hover:bg-raised"
          >
            서랍 닫기
          </button>
        ) : null}
      </div>

      {statusMessage ? (
        <p role="status" aria-live="polite" data-testid="underpainting-status" className="text-xs font-medium text-fg-2">
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}

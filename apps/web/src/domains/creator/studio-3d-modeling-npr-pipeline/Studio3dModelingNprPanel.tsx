/**
 * ToonStudio 3D 형태 편집기 · 배경·소품 제작실 · 캐릭터 스튜디오 통합 Calm Atelier 패널.
 *
 * - P2-12: 비정상 prop(initialTargetInkPx=0/NaN, 미지원 화면비) 안전 클램프(렌더 크래시 차단).
 * - P2-13: 표본 시뮬레이션 씬 명시 + 헤더 등방 배지를 isIsotropicVerified에 직접 연동.
 * - P2-14: useSyncExternalStore 기반 prefers-reduced-motion 구독(SSR 하이드레이션 안전 + override 우선).
 * - P2-15/16/17/18: forced-colors 선택 상태(체크 아이콘 + 시스템 색상)·SVG 고대비 미디어쿼리·
 *   role="status" 라이브 리전·hidden/flex 분리 래퍼 준수.
 */

import {
  AlertTriangle,
  Box,
  Camera,
  Check,
  CheckCircle2,
  Cpu,
  PenTool,
  Sun,
} from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  AssetPipelineTabSection,
  KitbashEditorTabSection,
  PoseAndMultiCutTabSection,
} from "./Studio3dKitbashAndPipelineSections";
import {
  VIEWPORT_ASPECT_PRESETS,
  WEBTOON_NPR_STYLE_PRESETS,
  computeIsotropicOutlineContract,
  delightRgbAlbedos,
  unifyVrmMtoonOutlineMaterials,
  type AspectRatioPresetId,
  type IsotropicOutlineContractResult,
  type VrmSceneNodeLike,
  type WebtoonNprPresetId,
} from "./isotropic-npr-ink-contract";
import {
  CLEAN_HUMAN_KITBASH_CATALOG,
  type KitbashBomEntryInput,
} from "./parametric-3d-kitbash-editor";

export type Studio3dPanelTabId =
  | "npr-ink"
  | "kitbash-bom"
  | "asset-pipeline"
  | "poses-multicut";

export interface Studio3dModelingNprPanelProps {
  readonly initialTab?: Studio3dPanelTabId;
  readonly initialAspectPreset?: AspectRatioPresetId;
  readonly initialTargetInkPx?: number;
  readonly initialReducedMotion?: boolean;
  readonly className?: string;
}

interface PanelTabDescriptor {
  readonly id: Studio3dPanelTabId;
  readonly labelKo: string;
}

const PANEL_TABS: readonly PanelTabDescriptor[] = Object.freeze([
  { id: "npr-ink", labelKo: "등방 외곽선·NPR 셰이더" },
  { id: "kitbash-bom", labelKo: "3D 형태 편집·부품 조립" },
  { id: "asset-pipeline", labelKo: "4단계 3D 에셋 파이프라인" },
  { id: "poses-multicut", labelKo: "웹툰 포즈·멀티컷 추출" },
]);

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:underline`;
const TAB_ACTIVE = `${BTN_BASE} border-accent bg-accent text-on-accent forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:underline`;

const SVG_TOKENS = Object.freeze({
  surface: "var(--color-canvas, oklch(0.155 0.008 70))",
  card: "var(--color-card, oklch(0.208 0.01 66))",
  border: "var(--color-line, oklch(0.305 0.012 64))",
  legacyStroke: "var(--color-bad, oklch(0.715 0.18 25))",
  isoStroke: "var(--color-good, oklch(0.8 0.15 150))",
  fg: "var(--color-fg, oklch(0.95 0.01 85))",
  fgMuted: "var(--color-fg-2, oklch(0.745 0.012 78))",
});

function sanitizeInitialInkPx(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return 1.62;
  return Math.min(6.0, Math.max(0.5, raw));
}

function sanitizeInitialAspect(raw: AspectRatioPresetId | undefined): AspectRatioPresetId {
  return VIEWPORT_ASPECT_PRESETS.some((p) => p.id === raw) ? (raw as AspectRatioPresetId) : "16:9";
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onStoreChange);
    return () => mql.removeEventListener("change", onStoreChange);
  }
  return () => {};
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getServerReducedMotionSnapshot(): boolean {
  return false;
}

function useLivePrefersReducedMotion(explicitOverride?: boolean): boolean {
  const systemReduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getServerReducedMotionSnapshot,
  );
  // P2-14: 명시적 override prop이 전달되면 matchMedia 변경이 이를 덮어쓰지 않음
  return typeof explicitOverride === "boolean" ? explicitOverride : systemReduced;
}

function buildBakedShadowSampleRgba(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const lightRamp = 0.25 + (x / Math.max(1, width - 1)) * 0.72;
      const checker = (x + y) % 2 === 0 ? 0.96 : 0.88;
      buf[idx] = Math.min(255, Math.round(215 * lightRamp * checker));
      buf[idx + 1] = Math.min(255, Math.round(182 * lightRamp * checker));
      buf[idx + 2] = Math.min(255, Math.round(156 * lightRamp * checker));
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function buildSamplePreviewVrmScene(): VrmSceneNodeLike {
  return {
    name: "sample-preview-vrm-character",
    children: [
      {
        name: "body-webgl-mtoon",
        material: [
          { name: "Skin", isMToonMaterial: true, isOutline: false, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005 },
          { name: "Skin (Outline)", isMToonMaterial: true, isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005, needsUpdate: false },
        ],
      },
      {
        name: "outfit-webgpu-mtoon-node",
        material: [
          { name: "Coat", isMToonNodeMaterial: true, isOutline: false, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005 },
          { name: "Coat (Outline)", isMToonNodeMaterial: true, isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005, needsUpdate: false },
          { name: "Hair (Outline)", isMToonNodeMaterial: true, isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005, needsUpdate: false },
        ],
      },
    ],
  };
}

interface IsotropicComparisonSvgProps {
  readonly contract: IsotropicOutlineContractResult;
  readonly aspectLabelKo: string;
  readonly reducedMotion: boolean;
}

function IsotropicOutlineComparisonSvg(props: IsotropicComparisonSvgProps): ReactElement {
  const { contract, aspectLabelKo, reducedMotion } = props;
  const legacyH = Math.min(12, Math.max(1.5, contract.legacyHorizontalEdgePx * 1.8));
  const legacyV = Math.min(14, Math.max(1.5, contract.legacyVerticalEdgePx * 1.8));
  const isoW = Math.min(10, Math.max(1.5, contract.targetInkPx * 1.8));

  return (
    <svg
      role="img"
      data-testid="isotropic-outline-comparison-svg"
      aria-label={`${aspectLabelKo} 화면비 외곽선 비교: 기존 비등방 ${contract.legacySpreadRatio.toFixed(3)}배 왜곡 대비 개선 등방 ${contract.isotropicSpreadRatio.toFixed(3)}배 균일 선화`}
      viewBox="0 0 560 176"
      className="h-auto w-full rounded-xl border border-line bg-canvas text-fg"
    >
      <style>{`
        @media (forced-colors: active) {
          .iso-svg-surface { fill: Canvas !important; }
          .iso-svg-card { fill: Canvas !important; stroke: CanvasText !important; }
          .iso-svg-text { fill: CanvasText !important; }
          .iso-svg-legacy { stroke: CanvasText !important; stroke-dasharray: 4 3; }
          .iso-svg-fixed { stroke: Highlight !important; }
        }
      `}</style>
      <rect className="iso-svg-surface" x={0} y={0} width={560} height={176} rx={12} fill={SVG_TOKENS.surface} />
      <g>
        <rect className="iso-svg-card" x={16} y={14} width={254} height={148} rx={10} fill={SVG_TOKENS.card} stroke={SVG_TOKENS.border} strokeWidth={1} />
        <text className="iso-svg-text" x={28} y={36} fontSize={12} fontWeight={700} fill={SVG_TOKENS.fg}>
          기존 비등방 ({contract.legacySpreadRatio.toFixed(3)}× 왜곡)
        </text>
        <text className="iso-svg-text" x={28} y={54} fontSize={10} fill={SVG_TOKENS.fgMuted}>
          가로 {contract.legacyHorizontalEdgePx.toFixed(2)}px · 세로 {contract.legacyVerticalEdgePx.toFixed(2)}px
        </text>
        <line className="iso-svg-legacy" x1={72} y1={76} x2={214} y2={76} stroke={SVG_TOKENS.legacyStroke} strokeWidth={legacyH} strokeLinecap="square" />
        <line className="iso-svg-legacy" x1={72} y1={134} x2={214} y2={134} stroke={SVG_TOKENS.legacyStroke} strokeWidth={legacyH} strokeLinecap="square" />
        <line className="iso-svg-legacy" x1={72} y1={76} x2={72} y2={134} stroke={SVG_TOKENS.legacyStroke} strokeWidth={legacyV} strokeLinecap="square" />
        <line className="iso-svg-legacy" x1={214} y1={76} x2={214} y2={134} stroke={SVG_TOKENS.legacyStroke} strokeWidth={legacyV} strokeLinecap="square" />
        <text className="iso-svg-text" x={143} y={154} textAnchor="middle" fontSize={10} fill={SVG_TOKENS.fgMuted}>
          화면비에 따라 세로/가로 선 두께 불균일
        </text>
      </g>

      <g>
        <rect className="iso-svg-card" x={290} y={14} width={254} height={148} rx={10} fill={SVG_TOKENS.card} stroke={SVG_TOKENS.border} strokeWidth={1} />
        <text className="iso-svg-text" x={302} y={36} fontSize={12} fontWeight={700} fill={SVG_TOKENS.fg}>
          개선 등방 ({contract.isotropicSpreadRatio.toFixed(3)}× 균일)
        </text>
        <text className="iso-svg-text" x={302} y={54} fontSize={10} fill={SVG_TOKENS.fgMuted}>
          전 방향 {contract.isotropicMinPx.toFixed(2)}px · 접선 편향 {contract.maxTangentialSkewPx}px
        </text>
        <rect className="iso-svg-fixed" x={346} y={76} width={142} height={58} fill="none" stroke={SVG_TOKENS.isoStroke} strokeWidth={isoW} />
        <text className="iso-svg-text" x={417} y={154} textAnchor="middle" fontSize={10} fill={SVG_TOKENS.fgMuted}>
          {reducedMotion ? "동작 줄이기 활성 · 즉시 반영" : "픽셀 공간 정규화 · clip.z/w 0교란"}
        </text>
      </g>
    </svg>
  );
}

export function Studio3dModelingNprPanel(props: Studio3dModelingNprPanelProps): ReactElement {
  const baseId = useId();
  const inkSliderId = useId();
  const delightSliderId = useId();
  const tabRefs = useRef<Record<Studio3dPanelTabId, HTMLButtonElement | null>>({
    "npr-ink": null,
    "kitbash-bom": null,
    "asset-pipeline": null,
    "poses-multicut": null,
  });

  const reducedMotion = useLivePrefersReducedMotion(props.initialReducedMotion);
  const [activeTab, setActiveTab] = useState<Studio3dPanelTabId>(props.initialTab ?? "npr-ink");
  const [aspectPresetId, setAspectPresetId] = useState<AspectRatioPresetId>(() =>
    sanitizeInitialAspect(props.initialAspectPreset),
  );
  const [targetInkPx, setTargetInkPx] = useState<number>(() =>
    sanitizeInitialInkPx(props.initialTargetInkPx),
  );
  const [nprPresetId, setNprPresetId] = useState<WebtoonNprPresetId>("rofan-luminous-3band");
  const [delightStrength, setDelightStrength] = useState<number>(0.85);
  const [bomEntries, setBomEntries] = useState<readonly KitbashBomEntryInput[]>(() => [
    { partId: CLEAN_HUMAN_KITBASH_CATALOG[0]!.id, part: CLEAN_HUMAN_KITBASH_CATALOG[0], quantity: 2 },
    { partId: CLEAN_HUMAN_KITBASH_CATALOG[1]!.id, part: CLEAN_HUMAN_KITBASH_CATALOG[1], quantity: 4 },
  ]);

  const activeAspect =
    VIEWPORT_ASPECT_PRESETS.find((p) => p.id === aspectPresetId) ?? VIEWPORT_ASPECT_PRESETS[0]!;
  const activeNprPreset =
    WEBTOON_NPR_STYLE_PRESETS.find((p) => p.id === nprPresetId) ?? WEBTOON_NPR_STYLE_PRESETS[0]!;

  const outlineContract = useMemo(
    () =>
      computeIsotropicOutlineContract({
        viewportWidth: activeAspect.viewportWidth,
        viewportHeight: activeAspect.viewportHeight,
        targetInkPx,
        inkLightingMode: activeNprPreset.inkLightingMode,
      }),
    [activeAspect, targetInkPx, activeNprPreset.inkLightingMode],
  );

  const sampleMtoonPreview = useMemo(() => {
    const sampleScene = buildSamplePreviewVrmScene();
    return unifyVrmMtoonOutlineMaterials(sampleScene, {
      targetInkPx,
      viewportHeight: activeAspect.viewportHeight,
      inkLightingMode: activeNprPreset.inkLightingMode,
    });
  }, [targetInkPx, activeAspect.viewportHeight, activeNprPreset.inkLightingMode]);

  const delightPreview = useMemo(() => {
    const sample = buildBakedShadowSampleRgba(16, 16);
    return delightRgbAlbedos(sample, 16, 16, { strength: delightStrength });
  }, [delightStrength]);

  const handleAddBomPart = (partId: string): void => {
    const foundPart = CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.id === partId);
    if (!foundPart) return;
    setBomEntries((prev) => {
      const exists = prev.some((e) => (e.partId ?? e.part?.id) === partId);
      if (exists) {
        return prev.map((e) =>
          (e.partId ?? e.part?.id) === partId ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [...prev, { partId: foundPart.id, part: foundPart, quantity: 1 }];
    });
  };

  const handleRemoveBomPart = (partId: string): void => {
    setBomEntries((prev) =>
      prev
        .map((e) =>
          (e.partId ?? e.part?.id) === partId ? { ...e, quantity: e.quantity - 1 } : e,
        )
        .filter((e) => e.quantity > 0),
    );
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex =
      event.key === "ArrowRight"
        ? (currentIndex + 1) % PANEL_TABS.length
        : event.key === "ArrowLeft"
          ? (currentIndex - 1 + PANEL_TABS.length) % PANEL_TABS.length
          : event.key === "Home"
            ? 0
            : PANEL_TABS.length - 1;
    const nextTab = PANEL_TABS[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const renderTabIcon = (id: Studio3dPanelTabId): ReactElement => {
    if (id === "npr-ink") return <PenTool className="h-4 w-4" aria-hidden="true" />;
    if (id === "kitbash-bom") return <Box className="h-4 w-4" aria-hidden="true" />;
    if (id === "asset-pipeline") return <Cpu className="h-4 w-4" aria-hidden="true" />;
    return <Camera className="h-4 w-4" aria-hidden="true" />;
  };

  const totalBomInstances = bomEntries.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <section
      aria-label="3D 형태 편집기 및 등방 NPR 셰이더 스튜디오"
      data-testid="studio-3d-modeling-npr-panel"
      data-reduced-motion={reducedMotion ? "reduce" : "no-preference"}
      className={`flex flex-col gap-4 rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            3D 형태 편집기 · 배경·소품 제작실 · 등방 NPR 스튜디오
          </h2>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            전 화면비 1.000× 등방 외곽선, WebGPU·WebGL MToon 통일, 다양체 0결함 3D 조립과 4단계 에셋 파이프라인을 한곳에서 제어합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span
            data-testid="isotropic-verified-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${
              outlineContract.isIsotropicVerified
                ? "border-good bg-good-soft text-good"
                : "border-bad bg-bad-soft text-bad"
            }`}
          >
            {outlineContract.isIsotropicVerified ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {outlineContract.isIsotropicVerified
              ? `등방 ${outlineContract.isotropicSpreadRatio.toFixed(3)}× 통과`
              : `등방 검증 실패 (${outlineContract.isotropicSpreadRatio.toFixed(3)}×)`}
          </span>
          <span className="rounded-full border border-line bg-card px-2.5 py-1 font-semibold text-fg-2">
            BOM {totalBomInstances}부품
          </span>
          {reducedMotion && (
            <span
              data-testid="reduced-motion-indicator"
              className="rounded-full border border-cool bg-info-soft px-2.5 py-1 font-semibold text-cool"
            >
              동작 줄이기 활성
            </span>
          )}
        </div>
      </header>

      <div
        role="tablist"
        aria-label="3D 형태 편집·NPR·에셋 파이프라인 작업 탭"
        className="flex flex-wrap gap-2"
      >
        {PANEL_TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={isSelected ? TAB_ACTIVE : BTN_IDLE}
            >
              {renderTabIcon(tab.id)}
              <span>{tab.labelKo}</span>
              {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {/* Tab 1: hidden과 flex를 분리해 Tailwind v3/v4 모두에서 [hidden] 보장(P2-18) */}
      <div
        id={`${baseId}-panel-npr-ink`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-npr-ink`}
        hidden={activeTab !== "npr-ink"}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
                화면비별 등방 외곽선 1.000× 검증
              </h3>
              <span
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-testid="outline-spread-readout"
                className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold tabular-nums text-fg-2"
              >
                기존 {outlineContract.legacySpreadRatio.toFixed(3)}× → 개선{" "}
                {outlineContract.isotropicSpreadRatio.toFixed(3)}×
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="뷰포트 화면비 프리셋">
              {VIEWPORT_ASPECT_PRESETS.map((preset) => {
                const pressed = aspectPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => setAspectPresetId(preset.id)}
                    className={pressed ? BTN_ACTIVE : BTN_IDLE}
                  >
                    {pressed && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    {preset.id} ({preset.labelKo.split(" ")[1]})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor={inkSliderId} className="font-semibold text-fg">
                  목표 외곽선 굵기(디바이스 px)
                </label>
                <span className="font-semibold tabular-nums text-accent">
                  {targetInkPx.toFixed(2)}px · factor {outlineContract.unifiedThicknessFactor.toFixed(5)}
                </span>
              </div>
              <input
                id={inkSliderId}
                type="range"
                min={0.8}
                max={3.2}
                step={0.1}
                value={targetInkPx}
                onChange={(e) => setTargetInkPx(Number(e.target.value))}
                className={`h-6 w-full accent-accent ${FOCUS_RING}`}
              />
            </div>

            <IsotropicOutlineComparisonSvg
              contract={outlineContract}
              aspectLabelKo={activeAspect.labelKo}
              reducedMotion={reducedMotion}
            />

            <div className="rounded-xl border border-line bg-card p-3 text-xs">
              <p className="font-semibold text-fg [word-break:keep-all]">
                시뮬레이션 씬 기준 미리보기 · WebGL/WebGPU MToon ({sampleMtoonPreview.convertedCount}건 표본)
              </p>
              <p className="mt-1 text-fg-2 [word-break:keep-all]">
                {sampleMtoonPreview.diagnosticsKo[0]} · RenderPipeline 규격 · 조명 혼합{" "}
                {sampleMtoonPreview.appliedLightingMixFactor === 0 ? "플랫 잉크(0)" : "조명 연동(1)"}
              </p>
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              웹툰 NPR 툰 셰이더 프리셋 & 조명 제거(De-light)
            </h3>

            <div className="grid gap-2 sm:grid-cols-2">
              {WEBTOON_NPR_STYLE_PRESETS.map((preset) => {
                const selected = nprPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setNprPresetId(preset.id);
                      setTargetInkPx(preset.targetInkPx);
                    }}
                    className={`flex min-h-11 flex-col items-start justify-center gap-1 rounded-xl border px-3 py-2 text-left text-xs transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING} ${
                      selected
                        ? "border-accent bg-accent-soft text-fg forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]"
                        : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 font-bold [word-break:keep-all]">
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      {preset.labelKo}
                    </span>
                    <span className="text-[11px] text-fg-2 tabular-nums">
                      {preset.celBandCount}단 셀 · 잉크 {preset.targetInkPx.toFixed(1)}px · 접촉 AO{" "}
                      {Math.round(preset.contactAoStrength * 100)}%
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-line bg-card p-3 text-xs">
              <p className="font-bold text-fg [word-break:keep-all]">
                {activeNprPreset.genreTagKo} · {activeNprPreset.labelKo}
              </p>
              <p className="mt-1 text-fg-2 [word-break:keep-all]">{activeNprPreset.summaryKo}</p>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sun className="h-4 w-4 text-accent" aria-hidden="true" />
                  <label htmlFor={delightSliderId} className="font-bold text-fg">
                    조명 제거(De-light) PBR 알베도 평탄화 강도
                  </label>
                </div>
                <span className="font-semibold tabular-nums text-accent">
                  {Math.round(delightStrength * 100)}%
                </span>
              </div>
              <input
                id={delightSliderId}
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={delightStrength}
                onChange={(e) => setDelightStrength(Number(e.target.value))}
                className={`h-6 w-full accent-accent ${FOCUS_RING}`}
              />
              <dl className="grid grid-cols-3 gap-2 tabular-nums">
                <div>
                  <dt className="text-fg-3">정규화 전 편차</dt>
                  <dd className="font-bold text-fg">{delightPreview.luminanceStdBefore.toFixed(4)}</dd>
                </div>
                <div>
                  <dt className="text-fg-3">정규화 후 편차</dt>
                  <dd className="font-bold text-good">{delightPreview.luminanceStdAfter.toFixed(4)}</dd>
                </div>
                <div>
                  <dt className="text-fg-3">이중 그림자 제거율</dt>
                  <dd className="font-bold text-accent">
                    {Math.round(delightPreview.varianceReductionRatio * 100)}%
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      </div>

      <div
        id={`${baseId}-panel-kitbash-bom`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-kitbash-bom`}
        hidden={activeTab !== "kitbash-bom"}
      >
        <KitbashEditorTabSection
          bomEntries={bomEntries}
          onAddPart={handleAddBomPart}
          onRemovePart={handleRemoveBomPart}
        />
      </div>

      <div
        id={`${baseId}-panel-asset-pipeline`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-asset-pipeline`}
        hidden={activeTab !== "asset-pipeline"}
      >
        <AssetPipelineTabSection aspectPresetId={aspectPresetId} targetInkPx={targetInkPx} />
      </div>

      <div
        id={`${baseId}-panel-poses-multicut`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-poses-multicut`}
        hidden={activeTab !== "poses-multicut"}
      >
        <PoseAndMultiCutTabSection aspectPresetId={aspectPresetId} targetInkPx={targetInkPx} />
      </div>
    </section>
  );
}

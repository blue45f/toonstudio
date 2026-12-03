/**
 * 내추럴 미디어 브러시 쇼케이스.
 *
 * 새로 통합한 무료 드로잉 라이브러리(p5.brush 어댑터)의 11종 브러시를
 * 시각적으로 탐색·선택하는 패널이다.
 *
 * 설계 원칙 (화려하면서도 직관적):
 * - 10초 규칙: 헤드라인 한 줄("마음에 드는 브러시를 하나 골라보세요")로 목적 전달
 * - 핵심 CTA 1개: 카드 클릭 = 브러시 선택. 나머지는 전부 격하
 * - 복잡한 설정(굵기·색상)은 "고급 설정"으로 접기
 * - 각 카드에 실제 벡터화 엔진으로 생성한 SVG 스트로크 프리뷰 삽입 (텍스트 설명 대신)
 * - 입장 시 스태거드 애니메이션, 호버 리프트, 선택 링 펄스
 * - reduced-motion 환경에서는 모든 모션 비활성화
 */
import { useId, useMemo, useState } from "react";
import type { ReactElement } from "react";
import {
  getCurrentUiLocale,
  translateAuthoredSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { CountUp } from "@/shared/components/count-up";
import {
  STUDIO_DUAL_BRUSH_COMBOS,
  type StudioDualBrushCombo,
} from "./studio-dual-brush";
import {
  STUDIO_NATURAL_MEDIA_PRESETS,
  type StudioNaturalMediaBrushId,
  type StudioNaturalMediaPreset,
} from "./studio-natural-media-brushes";
import {
  encodeMagmaBrushWireHeader,
  evaluateMagmaDabDynamics,
  STUDIO_MAGMA_BRUSH_PRESETS,
} from "./studio-magma-brush-engine";
import {
  evaluateProcreateHoverPreview,
  evaluateProcreateSilicaDab,
  STUDIO_PROCREATE_BRUSH_PRESETS,
} from "./studio-procreate-brush-studio";
import {
  vectorizeFreehandStroke,
  type StudioVectorizerPoint,
} from "./studio-stroke-vectorizer";
import { StudioUniversalBrushEngineBar } from "./StudioUniversalBrushEngineBar";

type StudioNaturalMediaCraft = StudioNaturalMediaPreset["crafts"][number];

// Display names are independent of preset IDs and the engine's source metadata.
const SHOWCASE_PRESET_LABELS: Readonly<Record<string, string>> = {
  "magma-vine-charcoal-tilt": "비대칭 가장자리 버드나무 목탄",
  "magma-round-bristle-thick": "두터운 유화 둥근 붓",
  "magma-orb-chisel-ink": "사선 펜촉 캘리그래피 펜",
  "magma-blaze-wet-mixer": "습식 색 혼합 붓",
  "magma-pixel-crisp-1px": "선명한 1px 도트 펜",
  "procreate-peppermint": "종이결 스케치 연필",
  "procreate-6b-pencil": "6B 무른 흑연 연필",
  "procreate-syrup": "매끄러운 필압 잉크 펜",
  "procreate-studio-pen": "정밀 선화 펜",
  "procreate-gesinski-ink": "갈라지는 마른 잉크 붓",
  "procreate-oberon": "부드러운 분필 붓",
  "procreate-nikko-rull": "캔버스결 평붓",
  "procreate-turpentine": "유화 밑칠 붓",
};

const SHOWCASE_PRESET_DESCRIPTIONS: Readonly<Record<string, string>> = {
  "magma-vine-charcoal-tilt": "한쪽은 선명하고 반대쪽은 부드럽게 퍼지는 버드나무 목탄.",
  "procreate-peppermint": "가벼운 종이결이 느껴지고 펜을 기울이면 자연스러운 음영이 생기는 스케치 연필.",
  "procreate-syrup": "획 보정으로 매끄러운 외곽선을 만들고 필압에 따라 굵기가 달라지는 잉크 펜.",
};

/* ------------------------------------------------------------------ */
/* 브러시별 프리뷰 스트로크 생성                                          */
/* ------------------------------------------------------------------ */

/** S자 샘플 포인트 (벡터화 테스트와 동일한 궤적). 프리뷰용으로 28단계로 축소. */
function sampleStrokePoints(): StudioVectorizerPoint[] {
  const points: StudioVectorizerPoint[] = [];
  const steps = 28;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = 8 + t * 104;
    const y = 30 + Math.sin(t * Math.PI * 2) * 18 * Math.sin(t * Math.PI);
    const pressure = 0.35 + 0.65 * Math.sin(t * Math.PI);
    points.push({ x, y, pressure });
  }
  return points;
}

/** 목탄처럼 거친 질감을 위해 포인트에 지터를 준다. */
function jitterPoints(
  points: StudioVectorizerPoint[],
  amount: number,
  seed: number,
): StudioVectorizerPoint[] {
  let s = seed;
  const rand = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
  return points.map((p) => ({
    x: p.x + rand() * amount,
    y: p.y + rand() * amount,
    pressure: Math.max(
      0.05,
      Math.min(1, (p.pressure ?? 0.5) + rand() * amount * 0.06),
    ),
  }));
}

interface BrushPreviewStyle {
  readonly size: number;
  readonly thinning: number;
  readonly smoothing: number;
  readonly jitter: number;
  /** 스프레이처럼 점묘 효과를 낼 때 true. */
  readonly dotted: boolean;
  /** 해칭처럼 여러 겹으로 그릴 때 겹 수. */
  readonly layers: number;
}

/** 공정 태그 → 한글 라벨. */
const CRAFT_LABEL_KO: Record<string, string> = {
  sketch: "스케치",
  lineart: "선화",
  coloring: "채색",
  tone: "톤",
  effect: "효과",
};

const CRAFT_FILTER_OPTIONS: readonly { readonly id: "all" | StudioNaturalMediaCraft; readonly labelKo: string }[] = [
  { id: "all", labelKo: "전체 공정" },
  { id: "sketch", labelKo: "스케치" },
  { id: "lineart", labelKo: "선화" },
  { id: "coloring", labelKo: "채색" },
  { id: "tone", labelKo: "톤" },
  { id: "effect", labelKo: "효과" },
];

/** 브러시 ID → 프리뷰 렌더 스타일. */
const BRUSH_PREVIEW_STYLES: Record<StudioNaturalMediaBrushId, BrushPreviewStyle> = {
  "pencil-2b": { size: 9, thinning: 0.55, smoothing: 0.6, jitter: 1.2, dotted: false, layers: 1 },
  "pencil-hb": { size: 6, thinning: 0.55, smoothing: 0.7, jitter: 0.6, dotted: false, layers: 1 },
  "pencil-2h": { size: 4, thinning: 0.5, smoothing: 0.8, jitter: 0.3, dotted: false, layers: 1 },
  "color-pencil": { size: 6, thinning: 0.45, smoothing: 0.6, jitter: 1.6, dotted: false, layers: 2 },
  crayon: { size: 12, thinning: 0.5, smoothing: 0.55, jitter: 1.8, dotted: false, layers: 1 },
  pastel: { size: 20, thinning: 0.3, smoothing: 0.4, jitter: 2.8, dotted: false, layers: 2 },
  pen: { size: 7, thinning: 0.7, smoothing: 0.75, jitter: 0, dotted: false, layers: 1 },
  rotring: { size: 4.5, thinning: 0.12, smoothing: 0.85, jitter: 0, dotted: false, layers: 1 },
  charcoal: { size: 22, thinning: 0.35, smoothing: 0.35, jitter: 3.2, dotted: false, layers: 2 },
  marker: { size: 15, thinning: 0.12, smoothing: 0.8, jitter: 0, dotted: false, layers: 1 },
  spray: { size: 13, thinning: 0.2, smoothing: 0.5, jitter: 2.4, dotted: true, layers: 1 },
};

/** 브러시 프리뷰용 SVG pathData 목록을 만든다. */
function buildBrushPreviewPaths(presetId: StudioNaturalMediaBrushId): string[] {
  const style = BRUSH_PREVIEW_STYLES[presetId];
  const base = style.jitter > 0
    ? jitterPoints(sampleStrokePoints(), style.jitter, presetId.length * 7919)
    : sampleStrokePoints();
  const paths: string[] = [];
  for (let layer = 0; layer < style.layers; layer += 1) {
    const offset = (layer - (style.layers - 1) / 2) * 9;
    const points = base.map((p) => ({ ...p, y: p.y + offset }));
    const result = vectorizeFreehandStroke(points, {
      size: style.size,
      thinning: style.thinning,
      smoothing: style.smoothing,
    });
    if (result.pathData) paths.push(result.pathData);
  }
  return paths;
}

/**
 * 프리뷰 pathData 모듈 레벨 캐시.
 * 벡터화는 비용이 크므로(폴리곤 불리언 연산) 브러시당 한 번만 계산하고 재사용한다.
 */
const brushPreviewCache = new Map<StudioNaturalMediaBrushId, string[]>();

function getBrushPreviewPaths(presetId: StudioNaturalMediaBrushId): string[] {
  const cached = brushPreviewCache.get(presetId);
  if (cached) return cached;
  const paths = buildBrushPreviewPaths(presetId);
  brushPreviewCache.set(presetId, paths);
  return paths;
}

/* ------------------------------------------------------------------ */
/* 브러시 카드                                                           */
/* ------------------------------------------------------------------ */

function BrushPreviewArt({
  preset,
  selected,
}: {
  preset: StudioNaturalMediaPreset;
  selected: boolean;
}): ReactElement {
  const paths = useMemo(
    () => getBrushPreviewPaths(preset.id),
    [preset.id],
  );
  const style = BRUSH_PREVIEW_STYLES[preset.id];
  const gradientId = useId();
  return (
    <svg
      viewBox="0 0 120 60"
      style={{ aspectRatio: "2 / 1" }}
      className="h-16 w-full"
      role="img"
      aria-label={`${preset.labelKo} 스트로크 미리보기`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={selected ? "var(--color-accent)" : "var(--color-fg-2)"} />
          <stop offset="100%" stopColor={selected ? "var(--color-fg)" : "var(--color-fg-3)"} />
        </linearGradient>
      </defs>
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill={`url(#${gradientId})`}
          opacity={style.dotted ? 0.55 : 0.92}
          strokeDasharray={style.dotted ? "1.6 3.2" : undefined}
        />
      ))}
    </svg>
  );
}

function BrushCard({
  preset,
  selected,
  index,
  onSelect,
  tx,
}: {
  preset: StudioNaturalMediaPreset;
  selected: boolean;
  index: number;
  onSelect: (id: StudioNaturalMediaBrushId) => void;
  tx: (source: string) => string;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={() => onSelect(preset.id)}
      aria-pressed={selected}
      aria-label={tx("브러시 선택: ") + preset.labelKo}
      style={{ animationDelay: `${Math.min(index, 9) * 70}ms` }}
      className={[
        "studio-brush-card group relative overflow-hidden rounded-2xl border p-4 text-left",
        "transition-[background-color,border-color,color,transform,box-shadow] duration-200 motion-reduce:transition-none hover:-translate-y-1 hover:shadow-md",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        selected
          ? "border-accent bg-accent-soft/40 shadow-sm"
          : "border-line bg-card hover:border-accent/50 hover:bg-raised",
      ].join(" ")}
    >
      {selected && (
        <span className="studio-brush-selected-badge absolute right-3 top-3 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-on-accent shadow-md shadow-accent/40">
          {tx("선택됨")}
        </span>
      )}
      <BrushPreviewArt preset={preset} selected={selected} />
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-[15px] font-bold text-fg">{preset.labelKo}</span>
        <span className="text-[11px] uppercase tracking-wide text-fg-3">
          {preset.labelEn}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 min-h-[2.5em] text-xs leading-relaxed text-fg-2">
        {preset.descriptionKo}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        {preset.crafts.slice(0, 3).map((craft) => (
          <span
            key={craft}
            className="rounded-full bg-raised px-2 py-0.5 text-[10px] text-fg-2"
          >
            {CRAFT_LABEL_KO[craft]}
          </span>
        ))}
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* 쇼케이스 본체                                                         */
/* ------------------------------------------------------------------ */

export interface StudioNaturalMediaShowcaseProps {
  readonly selectedBrushId?: StudioNaturalMediaBrushId;
  readonly onSelectBrush?: (preset: StudioNaturalMediaPreset) => void;
  readonly onStartDrawing?: (preset: StudioNaturalMediaPreset) => void;
  readonly onApplyDualBrushCombo?: (combo: StudioDualBrushCombo) => void;
}

export function StudioNaturalMediaShowcase({
  selectedBrushId,
  onSelectBrush,
  onStartDrawing,
  onApplyDualBrushCombo,
}: StudioNaturalMediaShowcaseProps): ReactElement {
  useBilingualI18nRevision();
  const locale = getCurrentUiLocale();
  const tx = (source: string) =>
    translateAuthoredSourceText(locale, "ko", "StudioNaturalMediaShowcase", source);

  const [internalSelected, setInternalSelected] =
    useState<StudioNaturalMediaBrushId>("pencil-2b");
  const [craftFilter, setCraftFilter] = useState<"all" | StudioNaturalMediaCraft>("all");
  const [activeComboId, setActiveComboId] = useState<string | null>(null);
  const [selectedMagmaPresetId, setSelectedMagmaPresetId] = useState<string>(
    "magma-vine-charcoal-tilt",
  );
  const [selectedProcreatePresetId, setSelectedProcreatePresetId] = useState<string>(
    "procreate-syrup",
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [strokeWeight, setStrokeWeight] = useState(1);

  const procreateFeaturedPresets = useMemo(
    () => STUDIO_PROCREATE_BRUSH_PRESETS.slice(0, 8),
    [],
  );
  const activeProcreatePreset = useMemo(
    () =>
      procreateFeaturedPresets.find((p) => p.id === selectedProcreatePresetId) ??
      procreateFeaturedPresets[0]!,
    [procreateFeaturedPresets, selectedProcreatePresetId],
  );
  const activeProcreateTelemetry = useMemo(() => {
    const dab = evaluateProcreateSilicaDab(activeProcreatePreset.config, {
      baseSizePx: 24,
      pressure01: 0.82,
      tiltDeg: 52,
      azimuthRad: 0.4,
      barrelRollRad: 0.65,
      strokeDirectionRad: 0.4,
      speed01: 0.3,
      strokeProgress01: 0.2,
      primaryColor: { r: 0.25, g: 0.52, b: 0.96 },
      secondaryColor: { r: 0.95, g: 0.42, b: 0.62 },
      stampIndex: 1,
      strokeSeed: 2026,
    });
    const hover = evaluateProcreateHoverPreview(activeProcreatePreset.config, {
      baseSizePx: 24,
      hoverAltitude01: 0.2,
      tiltDeg: 52,
      azimuthRad: 0.4,
      barrelRollRad: 0.65,
      primaryColor: { r: 0.25, g: 0.52, b: 0.96 },
      secondaryColor: { r: 0.95, g: 0.42, b: 0.62 },
    });
    return { dab, hover };
  }, [activeProcreatePreset]);

  const magmaSignaturePresets = useMemo(
    () => STUDIO_MAGMA_BRUSH_PRESETS.filter((p) => p.category === "signature-pro"),
    [],
  );
  const activeMagmaPreset = useMemo(
    () =>
      magmaSignaturePresets.find((p) => p.id === selectedMagmaPresetId) ??
      magmaSignaturePresets[0]!,
    [magmaSignaturePresets, selectedMagmaPresetId],
  );
  const activeMagmaTelemetry = useMemo(() => {
    const dab = evaluateMagmaDabDynamics(activeMagmaPreset.config, {
      x: 50,
      y: 50,
      pressure01: 0.78,
      tilt01: 0.65,
      directionRad: 0.35,
      initialDirectionRad: 0.35,
      foregroundColor: { r: 0.38, g: 0.4, b: 0.95 },
      backgroundColor: { r: 0.95, g: 0.55, b: 0.25 },
      seed: 2026,
    });
    const wire = encodeMagmaBrushWireHeader(activeMagmaPreset.config);
    return { dab, wire };
  }, [activeMagmaPreset]);

  const selectedId = selectedBrushId ?? internalSelected;
  const selectedPreset =
    STUDIO_NATURAL_MEDIA_PRESETS.find((p) => p.id === selectedId)
    ?? STUDIO_NATURAL_MEDIA_PRESETS[0];

  const visiblePresets = useMemo(
    () =>
      craftFilter === "all"
        ? STUDIO_NATURAL_MEDIA_PRESETS
        : STUDIO_NATURAL_MEDIA_PRESETS.filter((preset) => preset.crafts.includes(craftFilter)),
    [craftFilter],
  );

  const handleSelect = (id: StudioNaturalMediaBrushId): void => {
    setInternalSelected(id);
    const preset = STUDIO_NATURAL_MEDIA_PRESETS.find((p) => p.id === id);
    if (preset) onSelectBrush?.(preset);
  };

  const handleSelectDualBrushCombo = (combo: StudioDualBrushCombo): void => {
    setActiveComboId(combo.id);
    handleSelect(combo.config.baseBrushId);
    onApplyDualBrushCombo?.(combo);
  };

  return (
    <section
      aria-label={tx("내추럴 미디어 브러시 쇼케이스")}
      style={{ containerType: "inline-size" }}
      className="@container relative overflow-hidden rounded-3xl border border-line bg-gradient-to-b from-panel via-canvas to-canvas p-6 sm:p-8"
    >
      <style>{`
        @keyframes studio-brush-card-enter {
          from { opacity: 0; transform: translateY(22px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes studio-brush-badge-pop {
          0% { transform: scale(0.4); opacity: 0; }
          60% { transform: scale(1.15); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes studio-brush-orb-drift {
          0%, 100% { transform: translate(0, 0); }
          50% { transform: translate(24px, -18px); }
        }
        .studio-brush-card { animation: studio-brush-card-enter 0.55s cubic-bezier(0.22, 1, 0.36, 1) both; }
        .studio-brush-selected-badge { animation: studio-brush-badge-pop 0.35s ease-out both; }
        .studio-brush-orb { animation: studio-brush-orb-drift 9s ease-in-out infinite; }
        .studio-showcase-fluid-title { font-size: 1.5rem; }
        @supports (font-size: 1cqi) {
          .studio-showcase-fluid-title { font-size: clamp(1.375rem, 3.2cqi, 2.125rem); }
        }
        @media (prefers-reduced-motion: reduce) {
          .studio-brush-card, .studio-brush-selected-badge, .studio-brush-orb { animation: none !important; }
        }
      `}</style>

      {/* 배경 오브 (장식) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="studio-brush-orb absolute -left-16 -top-16 h-64 w-64 rounded-full bg-accent/25 blur-3xl" />
        <div
          className="studio-brush-orb absolute -right-10 top-1/3 h-56 w-56 rounded-full bg-cool/15 blur-3xl"
          style={{ animationDelay: "-4.5s" }}
        />
      </div>

      <div className="relative">
        {/* 헤더: 10초 안에 목적 파악 */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-accent">
              {tx("무료 내추럴 미디어")}
            </p>
            <h2 className="studio-showcase-fluid-title mt-1 font-extrabold tracking-tight text-fg [word-break:keep-all] [text-wrap:balance]">
              {tx("마음에 드는 브러시를 하나 골라보세요")}
            </h2>
            <p className="mt-2 max-w-xl text-sm text-fg-2 [word-break:keep-all]">
              {tx("카드를 누르면 바로 선택돼요. 굵기·색상 같은 세부 설정은 아래 고급 설정에 있어요.")}
            </p>
          </div>
          <div
            className="rounded-2xl border border-line bg-card px-5 py-3 text-center"
            aria-label={tx("브러시 종류 수")}
          >
            <div className="text-3xl font-extrabold tabular-nums text-accent">
              <CountUp value={STUDIO_NATURAL_MEDIA_PRESETS.length} duration={0.9} />
            </div>
            <div className="text-[11px] text-fg-3">{tx("종의 브러시")}</div>
          </div>
        </header>

        {/* 웹툰 제작 공정별 1-탭 필터 바 */}
        <div
          className="mt-5 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={tx("웹툰 공정별 브러시 필터")}
        >
          {CRAFT_FILTER_OPTIONS.map((option) => {
            const active = craftFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-studio-craft-filter={option.id}
                aria-pressed={active}
                onClick={() => setCraftFilter(option.id)}
                className={
                  active
                    ? "rounded-full border border-accent bg-accent/20 px-3 py-1 text-xs font-bold text-fg"
                    : "rounded-full border border-line bg-card/70 px-3 py-1 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                }
              >
                {tx(option.labelKo)}
              </button>
            );
          })}
        </div>

        {/* 이중 브러시(Dual-Brush) 시그니처 조합 빠른 적용 바 */}
        <div
          className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card/60 px-3.5 py-2.5"
          role="group"
          aria-label={tx("이중 브러시 조합 빠른 적용")}
        >
          <span className="text-[11px] font-bold text-accent">
            {tx("이중 브러시 추천 조합:")}
          </span>
          {STUDIO_DUAL_BRUSH_COMBOS.map((combo) => {
            const active = activeComboId === combo.id;
            return (
              <button
                key={combo.id}
                type="button"
                data-studio-dual-brush-combo={combo.id}
                aria-pressed={active}
                onClick={() => handleSelectDualBrushCombo(combo)}
                className={
                  active
                    ? "rounded-full border border-accent bg-accent/20 px-2.5 py-1 text-[11px] font-semibold text-fg"
                    : "rounded-full border border-line bg-raised/70 px-2.5 py-1 text-[11px] font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                }
              >
                {combo.labelKo}
              </button>
            );
          })}
        </div>

        {/* Magma Studio 시그니처 프로 브러시 엔진 모드 바 (WAI-ARIA Roving Tabindex) */}
        <div
          className="mt-3 rounded-2xl border border-line bg-card/60 px-3.5 py-2.5"
          data-studio-magma-signature-bar="true"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-accent">
              {tx("특수 질감 브러시:")}
            </span>
            <div
              role="radiogroup"
              aria-label={tx("특수 질감 브러시 프리셋")}
              className="flex flex-wrap items-center gap-1.5"
            >
              {magmaSignaturePresets.map((preset, idx) => {
                const isSelected = preset.id === activeMagmaPreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    data-studio-magma-preset={preset.id}
                    onClick={() => setSelectedMagmaPresetId(preset.id)}
                    onKeyDown={(e) => {
                      let nextIdx = -1;
                      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                        nextIdx = (idx + 1) % magmaSignaturePresets.length;
                      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                        nextIdx =
                          (idx - 1 + magmaSignaturePresets.length) %
                          magmaSignaturePresets.length;
                      } else if (e.key === "Home") {
                        nextIdx = 0;
                      } else if (e.key === "End") {
                        nextIdx = magmaSignaturePresets.length - 1;
                      }
                      if (nextIdx >= 0) {
                        e.preventDefault();
                        const target = magmaSignaturePresets[nextIdx];
                        if (target) {
                          setSelectedMagmaPresetId(target.id);
                          const container = e.currentTarget.parentElement;
                          const buttons =
                            container?.querySelectorAll<HTMLButtonElement>(
                              '[role="radio"]',
                            );
                          buttons?.[nextIdx]?.focus();
                        }
                      }
                    }}
                    className={
                      isSelected
                        ? "rounded-full border border-accent bg-accent/20 px-2.5 py-1 text-[11px] font-semibold text-fg"
                        : "rounded-full border border-line bg-raised/70 px-2.5 py-1 text-[11px] font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                    }
                  >
                    {tx(SHOWCASE_PRESET_LABELS[preset.id] ?? preset.nameKo)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-2">
            <span>{tx(SHOWCASE_PRESET_DESCRIPTIONS[activeMagmaPreset.id] ?? activeMagmaPreset.descriptionKo)}</span>
            <span className="inline-flex items-center gap-2 font-mono text-[10px] text-fg-3">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full border border-line [forced-color-adjust:none]"
                style={{
                  forcedColorAdjust: "none",
                  backgroundColor: `rgb(${Math.round(activeMagmaTelemetry.dab.color.r * 255)}, ${Math.round(activeMagmaTelemetry.dab.color.g * 255)}, ${Math.round(activeMagmaTelemetry.dab.color.b * 255)})`,
                }}
              />
              <span>
                {tx("실효 직경")}: {activeMagmaTelemetry.dab.diameterPx.toFixed(1)}px
              </span>
              <span>·</span>
              <span>
                {tx("진원도")}: {Math.round(activeMagmaTelemetry.dab.roundness01 * 100)}%
              </span>
              <span>·</span>
              <span>
                {tx("와이어 압축")}: {activeMagmaTelemetry.wire.compressionRatioVsJson}×
              </span>
            </span>
          </div>
        </div>

        {/* Procreate Brush Studio (SilicaBrush 12카테고리) 시그니처 엔진 바 (WAI-ARIA Roving Tabindex) */}
        <div
          className="mt-3 rounded-2xl border border-line bg-card/60 px-3.5 py-2.5"
          data-studio-procreate-signature-bar="true"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-accent">
              {tx("필압·질감 브러시:")}
            </span>
            <div
              role="radiogroup"
              aria-label={tx("필압·질감 브러시 프리셋")}
              className="flex flex-wrap items-center gap-1.5"
            >
              {procreateFeaturedPresets.map((preset, idx) => {
                const isSelected = preset.id === activeProcreatePreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    data-studio-procreate-preset={preset.id}
                    onClick={() => setSelectedProcreatePresetId(preset.id)}
                    onKeyDown={(e) => {
                      let nextIdx = -1;
                      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                        nextIdx = (idx + 1) % procreateFeaturedPresets.length;
                      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                        nextIdx =
                          (idx - 1 + procreateFeaturedPresets.length) %
                          procreateFeaturedPresets.length;
                      } else if (e.key === "Home") {
                        nextIdx = 0;
                      } else if (e.key === "End") {
                        nextIdx = procreateFeaturedPresets.length - 1;
                      }
                      if (nextIdx >= 0) {
                        e.preventDefault();
                        const target = procreateFeaturedPresets[nextIdx];
                        if (target) {
                          setSelectedProcreatePresetId(target.id);
                          const container = e.currentTarget.parentElement;
                          const buttons =
                            container?.querySelectorAll<HTMLButtonElement>(
                              '[role="radio"]',
                            );
                          buttons?.[nextIdx]?.focus();
                        }
                      }
                    }}
                    className={
                      isSelected
                        ? "rounded-full border border-accent bg-accent/20 px-2.5 py-1 text-[11px] font-semibold text-fg"
                        : "rounded-full border border-line bg-raised/70 px-2.5 py-1 text-[11px] font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                    }
                  >
                    {tx(SHOWCASE_PRESET_LABELS[preset.id] ?? preset.nameKo)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-2">
            <span>{tx(SHOWCASE_PRESET_DESCRIPTIONS[activeProcreatePreset.id] ?? activeProcreatePreset.descriptionKo)}</span>
            <span className="inline-flex items-center gap-2 font-mono text-[10px] text-fg-3">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full border border-line [forced-color-adjust:none]"
                style={{
                  forcedColorAdjust: "none",
                  backgroundColor: `rgb(${Math.round(activeProcreateTelemetry.dab.color.r * 255)}, ${Math.round(activeProcreateTelemetry.dab.color.g * 255)}, ${Math.round(activeProcreateTelemetry.dab.color.b * 255)})`,
                }}
              />
              <span>
                {tx("호버 반경")}: {activeProcreateTelemetry.hover.footprintDiameterPx.toFixed(1)}px
              </span>
              <span>·</span>
              <span>
                {tx("글레이즈")}: {Math.round(activeProcreateTelemetry.dab.glazeCeiling01 * 100)}%
              </span>
              <span>·</span>
              <span>
                {tx("그레인 깊이")}: {Math.round(activeProcreateTelemetry.dab.grainDepthEffective01 * 100)}%
              </span>
            </span>
          </div>
        </div>

        <StudioUniversalBrushEngineBar tx={tx} />

        {/* 브러시 카드 그리드 */}
        <div
          className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
          role="group"
          aria-label={tx("브러시 목록")}
        >
          {visiblePresets.map((preset, index) => (
            <BrushCard
              key={preset.id}
              preset={preset}
              index={index}
              selected={preset.id === selectedPreset.id}
              onSelect={handleSelect}
              tx={tx}
            />
          ))}
        </div>

        {/* 핵심 CTA 1개 */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onStartDrawing?.(selectedPreset)}
            className="rounded-xl bg-accent px-7 py-3.5 text-base font-bold text-on-accent shadow-sm transition-[background-color,transform,box-shadow] duration-150 motion-reduce:transition-none motion-reduce:transform-none hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98]"
          >
            {tx("이 브러시로 그리기 시작")}
          </button>
          <p className="text-xs text-fg-3">
            {tx("선택 중:")} <span className="font-semibold text-fg">{selectedPreset.labelKo}</span>
          </p>
        </div>

        {/* 고급 설정 (접기) */}
        <div className="mt-4 rounded-2xl border border-line bg-card/50">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="flex w-full items-center justify-between px-5 py-3 text-sm text-fg-2 transition-colors hover:text-fg"
          >
            <span className="font-semibold">{tx("고급 설정")}</span>
            <span
              aria-hidden="true"
              className={`text-fg-3 transition-transform duration-300 ${showAdvanced ? "rotate-180" : ""}`}
            >
              ▾
            </span>
          </button>
          {showAdvanced && (
            <div className="space-y-4 border-t border-line px-5 py-4">
              <label className="block">
                <span className="mb-2 flex justify-between text-xs text-fg-2">
                  <span>{tx("스트로크 굵기 배율")}</span>
                  <span className="tabular-nums text-fg">{strokeWeight.toFixed(1)}×</span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.1}
                  value={strokeWeight}
                  onChange={(e) => setStrokeWeight(Number(e.target.value))}
                  className="w-full accent-accent"
                  aria-label={tx("스트로크 굵기 배율")}
                />
              </label>
              <p className="text-xs text-fg-3">
                {tx("색상·질감 프리셋 등 더 많은 옵션은 브러시 스튜디오에서 조정할 수 있어요.")}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default StudioNaturalMediaShowcase;

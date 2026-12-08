/**
 * 나만의 화풍 · 온디바이스 Style DNA · LoRA 통합 빠른 허브 (`StudioPersonalStyleQuickHub`).
 *
 * - 기존 5대 개인화 화풍 엔진 패널을 `lazyRetry()`로 지연 로드한다.
 * - `pro-drawing-ppt-suite/*-panels-pack` 기존 지연 팩 청크를 공유해 `staticDynamicSplits <= 390` 래칫과 0B 초기 번들을 지킨다.
 * - Calm Atelier 시맨틱 토큰 전용(원시 색상·보라 계열 0건 · >=44px 터치 타깃 · KO/EN 완전 분리).
 */

import {
  CheckCircle2,
  Cpu,
  Layers,
  Palette,
  PackageCheck,
  ShieldCheck,
  SlidersHorizontal,
  SwatchBook,
  X,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useId, useMemo, useRef, useState, type ReactElement, type RefObject } from "react";
import { createPortal } from "react-dom";

import { LoadingState } from "@/shared/components/LoadingState";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import type { AtelierWebtoonStyleId } from "../atelier-style-ondevice-ai/atelier-style-ondevice-engine";
import type { SyntheticStylePresetId } from "../auto-style-dna-pipeline/auto-style-dna-library";
import type { TeamStylePackTemplateId } from "../style-shader-pack-exchange/types";

export type PersonalStyleSuiteId =
  | "atelier-style-ondevice-ai"
  | "federated-style-lora"
  | "auto-style-dna-pipeline"
  | "global-reflow-dna"
  | "style-shader-pack-exchange";

export type QuickStylePresetId = Extract<
  AtelierWebtoonStyleId,
  "korean-sumi-murim" | "rofan-watercolor-jewel" | "shonen-action-gpen" | "slice-pastel-crayon"
>;

export interface PersonalStyleSummaryPayload {
  readonly suiteId: PersonalStyleSuiteId;
  readonly presetId: QuickStylePresetId;
  readonly presetLabel: string;
  readonly workTitle: string;
}

export interface StudioPersonalStyleQuickHubProps {
  readonly locale?: "ko" | "en";
  readonly initialSuite?: PersonalStyleSuiteId;
  readonly initialPreset?: QuickStylePresetId;
  readonly workTitle?: string;
  readonly currentBrushName?: string;
  readonly className?: string;
  readonly onApplyStyleSummary?: (summary: PersonalStyleSummaryPayload) => void;
  readonly onClose?: () => void;
}

export interface StudioPersonalStyleQuickHubDialogProps extends StudioPersonalStyleQuickHubProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly triggerRef?: RefObject<HTMLElement | null>;
}

interface StyleSuiteSpec {
  readonly id: PersonalStyleSuiteId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly icon: LucideIcon;
}

interface QuickPresetSpec {
  readonly id: QuickStylePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly toneKo: string;
  readonly toneEn: string;
  readonly dnaPreset: SyntheticStylePresetId;
  readonly packTemplate: TeamStylePackTemplateId;
}

const PERSONAL_STYLE_SUITE_SPECS: readonly StyleSuiteSpec[] = [
  {
    id: "atelier-style-ondevice-ai",
    labelKo: "7대 화풍 실시간 변환",
    labelEn: "7-Style Live Engine",
    summaryKo: "7대 웹툰 화풍 변환 · 3D 배경 동기화 · 온디바이스 실행 경로",
    summaryEn: "7 webtoon style presets, 3D scene sync, and on-device compute routes",
    icon: Palette,
  },
  {
    id: "federated-style-lora",
    labelKo: "개인화 LoRA · 스트림",
    labelEn: "Personalized LoRA · Stream",
    summaryKo: "저랭크 화풍 어댑터 학습 · 컷 자원 캐시 예산 모델",
    summaryEn: "Low-rank style adapter training and cut resource cache model",
    icon: Cpu,
  },
  {
    id: "auto-style-dna-pipeline",
    labelKo: "자동 화풍 DNA 파이프라인",
    labelEn: "Auto Style DNA Pipeline",
    summaryKo: "완성 컷 화풍 DNA 추출 · 편차 보정 · 다국어 조판·심의",
    summaryEn: "Extract Style DNA from cuts, harmonize drift, and run multi-region lint",
    icon: SlidersHorizontal,
  },
  {
    id: "global-reflow-dna",
    labelKo: "리플로우 · 소실점 DNA",
    labelEn: "Reflow · Perspective DNA",
    summaryKo: "세로↔단행본 리플로우 · 2점 소실점 역산 · 화풍 일관성 점검",
    summaryEn: "Scroll-to-print reflow, 2D-to-3D perspective solve, and Style DNA lock",
    icon: Layers,
  },
  {
    id: "style-shader-pack-exchange",
    labelKo: "팀 화풍 · 셰이더 팩",
    labelEn: "Team Style · Shader Pack",
    summaryKo: "SHA-256 서명 팀 화풍 팩(.tspack) 검증 · 충돌 안전 불러오기",
    summaryEn: "Verify signed team style packs (.tspack) with conflict-safe import plans",
    icon: PackageCheck,
  },
];

const QUICK_STYLE_PRESETS: readonly QuickPresetSpec[] = [
  {
    id: "korean-sumi-murim",
    labelKo: "한국 수묵 무림",
    labelEn: "Korean Sumi Murim",
    toneKo: "강약 붓선 · 먹 번짐",
    toneEn: "Expressive brush · sumi wash",
    dnaPreset: "cool-noir-atelier",
    packTemplate: "action-noir-ink",
  },
  {
    id: "rofan-watercolor-jewel",
    labelKo: "로판 수채 보석",
    labelEn: "Rofan Watercolor Jewel",
    toneKo: "투명 수채 · 림라이트",
    toneEn: "Luminous watercolor · rim light",
    dnaPreset: "sunset-romance-pastel",
    packTemplate: "romance-fantasy-watercolor-cel",
  },
  {
    id: "shonen-action-gpen",
    labelKo: "액션 G펜 선화",
    labelEn: "Action G-Pen Ink",
    toneKo: "선명 잉킹 · 고대비 컷",
    toneEn: "Crisp G-pen · high-contrast ink",
    dnaPreset: "cool-noir-atelier",
    packTemplate: "action-noir-ink",
  },
  {
    id: "slice-pastel-crayon",
    labelKo: "파스텔 크레용 일상",
    labelEn: "Slice Pastel Crayon",
    toneKo: "포근한 종이결 · 파스텔",
    toneEn: "Warm paper tooth · pastel",
    dnaPreset: "sunset-romance-pastel",
    packTemplate: "slice-of-life-pastel-atelier",
  },
];

// 기존 lazy pack 청크를 공유해 staticDynamicSplits(<=390) 래칫과 초기 0B 번들 예산을 함께 지킨다.
const LazyStudioAtelierStyleOndevicePanel = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/three-d-character-panels-pack").then((module) => ({
      default: module.StudioAtelierStyleOndevicePanel,
    })),
  "StudioPersonalStyleQuickHub:atelier-style-ondevice-ai",
);

const LazyStudioFederatedLoraStreamPanel = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/brush-wasm-frontier-panels-pack").then((module) => ({
      default: module.StudioFederatedLoraStreamPanel,
    })),
  "StudioPersonalStyleQuickHub:federated-style-lora",
);

const LazyStudioAutoStyleDnaPipelinePanel = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/open-ecosystem-panels-pack").then((module) => ({
      default: module.StudioAutoStyleDnaPipelinePanel,
    })),
  "StudioPersonalStyleQuickHub:auto-style-dna-pipeline",
);

const LazyStudioGlobalReflowDnaPanel = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/open-ecosystem-panels-pack").then((module) => ({
      default: module.StudioGlobalReflowDnaPanel,
    })),
  "StudioPersonalStyleQuickHub:global-reflow-dna",
);

const LazyStudioStyleShaderPackExchangePanel = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/open-ecosystem-panels-pack").then((module) => ({
      default: module.StudioStyleShaderPackExchangePanel,
    })),
  "StudioPersonalStyleQuickHub:style-shader-pack-exchange",
);

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";

/** 5종 개인화 화풍 · 온디바이스 Style DNA · LoRA 스위트를 한곳에서 1클릭 전환하는 허브. */
export function StudioPersonalStyleQuickHub({
  locale,
  initialSuite = "atelier-style-ondevice-ai",
  initialPreset = "korean-sumi-murim",
  workTitle,
  currentBrushName,
  className,
  onApplyStyleSummary,
  onClose,
}: StudioPersonalStyleQuickHubProps = {}): ReactElement {
  const uid = useId();
  const storeLang = useI18n((state) => state.lang);
  const activeLocale: "ko" | "en" = locale ?? (storeLang.toLowerCase().startsWith("ko") ? "ko" : "en");
  const isEn = activeLocale === "en";
  const pick = (ko: string, en: string): string => (isEn ? en : ko);

  const [activeSuite, setActiveSuite] = useState<PersonalStyleSuiteId>(initialSuite);
  const [selectedPreset, setSelectedPreset] = useState<QuickStylePresetId>(initialPreset);
  const [statusMessage, setStatusMessage] = useState<string>("");

  const presetSpec = useMemo(
    () => QUICK_STYLE_PRESETS.find((item) => item.id === selectedPreset) ?? QUICK_STYLE_PRESETS[0]!,
    [selectedPreset],
  );
  const suiteSpec = useMemo(
    () => PERSONAL_STYLE_SUITE_SPECS.find((item) => item.id === activeSuite) ?? PERSONAL_STYLE_SUITE_SPECS[0]!,
    [activeSuite],
  );

  const resolvedWorkTitle = workTitle?.trim() || pick("현재 작업 원고", "Current manuscript");
  const resolvedBrush = currentBrushName?.trim() || pick("기본 펜", "Default pen");
  const presetLabel = pick(presetSpec.labelKo, presetSpec.labelEn);
  const suiteLabel = pick(suiteSpec.labelKo, suiteSpec.labelEn);

  const handleSelectPreset = (nextPresetId: QuickStylePresetId): void => {
    setSelectedPreset(nextPresetId);
    const next = QUICK_STYLE_PRESETS.find((item) => item.id === nextPresetId) ?? QUICK_STYLE_PRESETS[0]!;
    setStatusMessage(
      pick(
        `'${next.labelKo}' 프리셋을 선택했어요. 아래 5종 엔진에서 바로 점검·변환할 수 있어요.`,
        `Selected '${next.labelEn}'. Inspect or apply across the 5 engines below.`,
      ),
    );
  };

  const handleApplyAndDiagnose = (): void => {
    onApplyStyleSummary?.({
      suiteId: activeSuite,
      presetId: selectedPreset,
      presetLabel,
      workTitle: resolvedWorkTitle,
    });
    setStatusMessage(
      pick(
        `'${resolvedWorkTitle}'(${resolvedBrush})에 '${presetLabel}' 기준 화풍 진단을 준비했어요 · 온디바이스(외부 전송 0B).`,
        `Prepared '${presetLabel}' style diagnostics for '${resolvedWorkTitle}' (${resolvedBrush}) · on-device (0B upload).`,
      ),
    );
  };

  const renderActiveSuite = (): ReactElement => {
    switch (activeSuite) {
      case "atelier-style-ondevice-ai":
        return (
          <LazyStudioAtelierStyleOndevicePanel
            key={`atelier:${selectedPreset}:${activeLocale}`}
            locale={activeLocale}
            initialStyleId={selectedPreset}
          />
        );
      case "federated-style-lora":
        return <LazyStudioFederatedLoraStreamPanel key={`lora:${activeLocale}`} locale={activeLocale} />;
      case "auto-style-dna-pipeline":
        return (
          <LazyStudioAutoStyleDnaPipelinePanel
            key={`dna:${presetSpec.dnaPreset}:${activeLocale}`}
            locale={activeLocale}
            initialTab="style-dna"
            initialStylePreset={presetSpec.dnaPreset}
          />
        );
      case "global-reflow-dna":
        return (
          <LazyStudioGlobalReflowDnaPanel
            key={`reflow:${activeLocale}`}
            locale={activeLocale}
            initialTab="perspective-dna"
          />
        );
      case "style-shader-pack-exchange":
        return (
          <LazyStudioStyleShaderPackExchangePanel
            key={`pack:${presetSpec.packTemplate}:${activeLocale}`}
            locale={activeLocale}
            initialTemplateId={presetSpec.packTemplate}
          />
        );
    }
  };

  return (
    <section
      data-testid="personal-style-quick-hub"
      aria-label={pick("나만의 화풍 · Style DNA 빠른 허브", "My Art Style · Style DNA Quick Hub")}
      className={cn(
        "space-y-4 rounded-2xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-5",
        className,
      )}
    >
      {/* 지금 작업에 화풍 적용/진단 요약 헤더 */}
      <header
        data-testid="personal-style-quick-summary-header"
        className="space-y-3 rounded-xl border border-line bg-card p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                <SwatchBook className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {pick("나만의 화풍 · Style DNA (5종 엔진)", "My Art Style · Style DNA (5 Engines)")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-good bg-good-soft px-2.5 py-0.5 text-xs font-semibold text-good">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {pick("온디바이스 · 외부 전송 0B", "On-Device · 0B Upload")}
              </span>
            </div>
            <h2 className="text-base font-bold text-fg">
              {pick("지금 작업에 화풍 적용/진단", "Apply & Diagnose Style on Current Work")}
            </h2>
            <p className="text-xs leading-5 text-fg-2">
              {pick(
                `대상 원고: ${resolvedWorkTitle} · 브러시: ${resolvedBrush} · 활성 프리셋: ${presetLabel} · 현재 엔진: ${suiteLabel}`,
                `Target: ${resolvedWorkTitle} · Brush: ${resolvedBrush} · Active preset: ${presetLabel} · Active engine: ${suiteLabel}`,
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="personal-style-apply-diagnose-btn"
              onClick={handleApplyAndDiagnose}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent transition-colors motion-reduce:transition-none hover:bg-accent-2",
                FOCUS_RING,
              )}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{pick("화풍 적용 · 진단 실행", "Apply & Diagnose Now")}</span>
            </button>
            {onClose ? (
              <button
                type="button"
                data-testid="personal-style-hub-close-btn"
                onClick={onClose}
                aria-label={pick("내 화풍 허브 닫기", "Close My Art Style Hub")}
                className={cn(
                  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:bg-raised hover:text-fg",
                  FOCUS_RING,
                )}
              >
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {/* 1클릭 화풍 프리셋 빠른 전환 칩 */}
        <div
          role="group"
          aria-label={pick("화풍 프리셋 빠른 선택", "Quick style preset selector")}
          className="flex flex-wrap gap-2 border-t border-line/70 pt-3"
        >
          {QUICK_STYLE_PRESETS.map((preset) => {
            const selected = preset.id === selectedPreset;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`personal-style-preset-${preset.id}`}
                aria-pressed={selected}
                onClick={() => handleSelectPreset(preset.id)}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors motion-reduce:transition-none",
                  selected
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                  FOCUS_RING,
                )}
              >
                <span>{pick(preset.labelKo, preset.labelEn)}</span>
                <span className="text-xs font-normal text-fg-3">
                  {pick(preset.toneKo, preset.toneEn)}
                </span>
              </button>
            );
          })}
        </div>

        {statusMessage ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="personal-style-status-banner"
            className="rounded-lg border border-good/40 bg-good-soft px-3 py-2 text-xs font-medium text-fg"
          >
            {statusMessage}
          </div>
        ) : null}
      </header>

      {/* 5종 화풍 엔진 1클릭 전환 탭 */}
      <div
        role="tablist"
        aria-label={pick("개인화 화풍 5종 엔진", "5 Personalized Art Style Engines")}
        className="flex flex-wrap gap-2"
      >
        {PERSONAL_STYLE_SUITE_SPECS.map((suite) => {
          const Icon = suite.icon;
          const selected = activeSuite === suite.id;
          return (
            <button
              key={suite.id}
              id={`${uid}-tab-${suite.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${uid}-panel-${suite.id}`}
              data-testid={`personal-style-suite-tab-${suite.id}`}
              onClick={() => setActiveSuite(suite.id)}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none",
                selected
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                FOCUS_RING,
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{pick(suite.labelKo, suite.labelEn)}</span>
            </button>
          );
        })}
      </div>

      <p className="text-xs text-fg-2">
        {pick(suiteSpec.summaryKo, suiteSpec.summaryEn)}
      </p>

      <div
        id={`${uid}-panel-${activeSuite}`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-${activeSuite}`}
        data-testid={`personal-style-suite-panel-${activeSuite}`}
      >
        <Suspense
          fallback={
            <LoadingState
              variant="skeleton"
              label={pick("화풍 엔진을 불러오는 중이에요", "Loading style engine")}
            />
          }
        >
          {renderActiveSuite()}
        </Suspense>
      </div>
    </section>
  );
}

/** 상단 바 등 포털 오버레이에서 사용하는 지연 모달 래퍼 (`Escape` 및 외부 클릭 닫기 + 초점 복원). */
export function StudioPersonalStyleQuickHubDialog({
  open,
  onClose,
  triggerRef,
  ...rest
}: StudioPersonalStyleQuickHubDialogProps): ReactElement | null {
  const storeLang = useI18n((state) => state.lang);
  const activeLocale: "ko" | "en" = rest.locale ?? (storeLang.toLowerCase().startsWith("ko") ? "ko" : "en");
  const isEn = activeLocale === "en";
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClose = () => {
      onClose();
      triggerRef?.current?.focus({ preventScroll: true });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (dialogRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onClose, open, triggerRef]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "My Art Style · Style DNA (5 Engines)" : "나만의 화풍 · Style DNA (5종 엔진)"}
      data-testid="personal-style-quick-hub-dialog"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-canvas/80 p-3 pt-14 sm:p-6 sm:pt-16"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-5xl rounded-2xl border border-line-strong bg-panel shadow-xl"
      >
        <StudioPersonalStyleQuickHub
          {...rest}
          locale={activeLocale}
          onClose={() => {
            onClose();
            triggerRef?.current?.focus({ preventScroll: true });
          }}
          className="border-0"
        />
      </div>
    </div>,
    document.body,
  );
}

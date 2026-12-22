/**
 * 6종 빠른 제작 포맷(SVG 화면비 미니어처 카드), 목적별 빠른 시작 프리셋 카드,
 * 모션 웹툰 인계 컨트롤 및 내보내기 미리보기 드로어 컴포넌트.
 */
import { BookOpenText, Clapperboard, Download, Film, Zap } from "lucide-react";
import { useMemo } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import Link from "@/shared/navigation/router-link";
import { PLOTR_FORMAT_META, type PlotrOutputFormat } from "./story-beat-types";
import {
  STORY_AUDIENCE_QUICK_PRESETS,
  STORY_FORMAT_ORDER,
  type StoryAudiencePresetId,
  type StoryAudienceQuickPreset,
} from "./story-atelier-presets-and-blocking";
import {
  exportCoverTitleSafezoneBlueprintSvg,
  planCoverTitleTypographySafezone,
} from "./story-cover-title-typography-safezone-planner";
import {
  analyzeCrossFormatAspectConversions,
  exportCrossFormatSafeReticleSvg,
} from "./story-cross-format-safe-aspect-adapter";
import {
  exportPlatformUploadSlicePlanJson,
  planPlatformUploadSlicesAndBudget,
} from "./story-format-platform-upload-slice-planner";
import {
  exportFormatDwellMonetizationJson,
  planFormatDwellAndBreathingSlots,
} from "./story-format-reading-dwell-slot-planner";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

function FormatAspectMiniatureSvg({
  format,
  active,
}: {
  readonly format: PlotrOutputFormat;
  readonly active: boolean;
}) {
  const stroke = active ? "currentColor" : "var(--color-accent)";
  const fill = active ? "currentColor" : "var(--color-accent)";
  const fillOpacity = active ? 0.2 : 0.14;

  return (
    <svg viewBox="0 0 40 28" aria-hidden="true" className="h-7 w-10 shrink-0">
      {format === "webtoon" ? (
        <g>
          <rect x={14} y={1.5} width={12} height={25} rx={2} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <line x1={16} y1={9.5} x2={24} y2={9.5} stroke={stroke} strokeWidth={1} />
          <line x1={16} y1={18} x2={24} y2={18} stroke={stroke} strokeWidth={1} />
        </g>
      ) : format === "cuttoon" ? (
        <g>
          <rect x={8} y={2} width={24} height={24} rx={2} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <line x1={20} y1={2} x2={20} y2={26} stroke={stroke} strokeWidth={1} />
          <line x1={8} y1={14} x2={32} y2={14} stroke={stroke} strokeWidth={1} />
        </g>
      ) : format === "print-manga" ? (
        <g>
          <rect x={10} y={2} width={20} height={24} rx={1.5} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <line x1={10} y1={12} x2={30} y2={10} stroke={stroke} strokeWidth={1} />
          <line x1={21} y1={11} x2={21} y2={26} stroke={stroke} strokeWidth={1} />
        </g>
      ) : format === "video-storyboard" ? (
        <g>
          <rect x={3} y={4.5} width={34} height={19} rx={2} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <polygon points="17,10 17,18 25,14" fill={stroke} />
        </g>
      ) : format === "promo-shorts" ? (
        <g>
          <rect x={12} y={1.5} width={16} height={25} rx={3} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <polygon points="18,10 18,16.5 23.5,13.2" fill={stroke} />
          <line x1={14.5} y1={22.5} x2={25.5} y2={22.5} stroke={stroke} strokeWidth={1.5} strokeLinecap="round" />
        </g>
      ) : (
        <g>
          <rect x={2} y={7} width={36} height={14} rx={1.5} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeWidth={1.3} />
          <line x1={9} y1={18} x2={31} y2={18} stroke={stroke} strokeWidth={1.4} strokeLinecap="round" />
          <path d="M 7 11 L 13 11 M 11 9.5 L 13 11 L 11 12.5" fill="none" stroke={stroke} strokeWidth={1.1} />
        </g>
      )}
    </svg>
  );
}

function AudiencePresetIcon({ id }: { readonly id: StoryAudiencePresetId }) {
  if (id === "webnovel-adapt") return <BookOpenText className="size-3.5 text-accent" aria-hidden="true" />;
  if (id === "film-conti") return <Film className="size-3.5 text-accent" aria-hidden="true" />;
  if (id === "promo-shorts") return <Zap className="size-3.5 text-accent" aria-hidden="true" />;
  return <Clapperboard className="size-3.5 text-accent" aria-hidden="true" />;
}

export interface StoryVisualFormatCardsProps {
  readonly activeFormat: PlotrOutputFormat;
  readonly onSelectFormat: (format: PlotrOutputFormat) => void;
  readonly onSelectAudiencePreset: (preset: StoryAudienceQuickPreset) => void;
}

export function StoryVisualFormatCards({
  activeFormat,
  onSelectFormat,
  onSelectAudiencePreset,
}: StoryVisualFormatCardsProps) {
  const aspectReport = useMemo(
    () => analyzeCrossFormatAspectConversions(activeFormat),
    [activeFormat],
  );
  const slicePlan = useMemo(
    () => planPlatformUploadSlicesAndBudget(activeFormat, 8),
    [activeFormat],
  );
  const titleSafezone = useMemo(
    () => planCoverTitleTypographySafezone(activeFormat, "신작 대표 타이틀 로고"),
    [activeFormat],
  );
  const dwellPlan = useMemo(
    () => planFormatDwellAndBreathingSlots(activeFormat, 8),
    [activeFormat],
  );
  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label="출력 형식 6종 선택"
        data-testid="story-format-card-grid"
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6"
      >
        {STORY_FORMAT_ORDER.map((fmt) => {
          const meta = PLOTR_FORMAT_META[fmt];
          const active = activeFormat === fmt;
          return (
            <button
              key={fmt}
              type="button"
              aria-pressed={active}
              data-testid={`plotr-format-${fmt}`}
              onClick={() => onSelectFormat(fmt)}
              className={`plotr-btn-tactile flex min-h-11 flex-col items-start gap-1 rounded-xl border p-2 text-left [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <FormatAspectMiniatureSvg format={fmt} active={active} />
                <span className="rounded px-1.5 py-0.5 text-xs font-bold tabular-nums opacity-90">
                  {meta.aspectRatioCode}
                </span>
              </div>
              <span className="text-xs font-bold">{meta.shortKo}</span>
              <span className="text-xs tabular-nums opacity-80">{meta.resolutionLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-line bg-panel px-2.5 py-1.5 text-xs [word-break:keep-all]">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span data-testid="story-cross-format-aspect-badge" className="font-semibold text-fg-2">
            {aspectReport.summaryKo}
          </span>
          <span data-testid="story-upload-slice-budget-badge" className="font-semibold text-fg-2">
            {slicePlan.summaryKo}
          </span>
          <span data-testid="story-cover-title-safezone-badge" className="font-semibold text-fg-2">
            {titleSafezone.summaryKo}
          </span>
          <span data-testid="story-format-dwell-plan-badge" className="font-semibold text-fg-2">
            {dwellPlan.summaryKo}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="story-export-dwell-plan-json-btn"
            onClick={() =>
              triggerStoryTextDownload(
                `format-dwell-slots-${activeFormat}.dwell-plan.json`,
                exportFormatDwellMonetizationJson(activeFormat, 8),
                "application/json;charset=utf-8",
              )
            }
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>체류 호흡 슬롯(.json)</span>
          </button>
          <button
            type="button"
            data-testid="story-export-aspect-reticle-svg-btn"
            onClick={() =>
              triggerStoryTextDownload(
                `cross-format-safe-reticle-${activeFormat}.aspect-matrix.svg`,
                exportCrossFormatSafeReticleSvg(activeFormat),
                "image/svg+xml;charset=utf-8",
              )
            }
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>6매체 세이프 레티클(.svg)</span>
          </button>
          <button
            type="button"
            data-testid="story-export-upload-slices-json-btn"
            onClick={() =>
              triggerStoryTextDownload(
                `platform-upload-slices-${activeFormat}.upload-slices.json`,
                exportPlatformUploadSlicePlanJson(activeFormat, 8),
                "application/json;charset=utf-8",
              )
            }
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>슬라이스 용량표(.json)</span>
          </button>
          <button
            type="button"
            data-testid="story-export-title-safezone-svg-btn"
            onClick={() =>
              triggerStoryTextDownload(
                `cover-title-safezone-${activeFormat}.title-safezone.svg`,
                exportCoverTitleSafezoneBlueprintSvg(activeFormat, "신작 대표 타이틀 로고"),
                "image/svg+xml;charset=utf-8",
              )
            }
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>타이틀 세이프존(.svg)</span>
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-fg-3">
          목적별 빠른 시작 프리셋 (원클릭 형식·예시 대본 세팅)
        </p>
        <div
          role="group"
          aria-label="목적별 빠른 시작 프리셋 4종"
          data-testid="story-audience-presets"
          className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          {STORY_AUDIENCE_QUICK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`story-audience-preset-${preset.id}`}
              onClick={() => onSelectAudiencePreset(preset)}
              className="plotr-btn-tactile flex min-h-11 flex-col items-start gap-1 rounded-xl border border-line bg-panel p-2.5 text-left [word-break:keep-all] hover:border-accent/60 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="flex w-full items-center justify-between gap-1 text-xs font-bold text-fg">
                <span className="inline-flex items-center gap-1.5">
                  <AudiencePresetIcon id={preset.id} />
                  <span>{preset.labelKo}</span>
                </span>
                <span className="text-xs font-medium tabular-nums text-fg-3">{preset.badgeKo}</span>
              </span>
              <span className="line-clamp-2 text-xs leading-relaxed text-fg-2">{preset.summaryKo}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function RouterMotionButton({
  disabled,
  onTrigger,
  className,
}: {
  readonly disabled: boolean;
  readonly onTrigger: () => Promise<string | null>;
  readonly className: string;
}) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      data-testid="story-handoff-motion-btn"
      disabled={disabled}
      title={disabled ? "먼저 컷을 나눠 주세요" : undefined}
      onClick={async () => {
        const href = await onTrigger();
        if (href) navigate(href);
      }}
      className={className}
    >
      <Film className="size-3.5" aria-hidden="true" />
      <span>모션 웹툰 영상으로 넘기기</span>
    </button>
  );
}

export function StoryMotionHandoffControl({
  disabled,
  handoffHref,
  btnClass,
  onTrigger,
}: {
  readonly disabled: boolean;
  readonly handoffHref: string | null;
  readonly btnClass: string;
  readonly onTrigger: () => Promise<string | null>;
}) {
  const inRouter = useInRouterContext();
  const primaryCls = `${btnClass} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`;
  const linkCls = `${btnClass} border-line bg-panel text-fg hover:bg-raised`;
  return (
    <>
      {inRouter ? (
        <RouterMotionButton disabled={disabled} onTrigger={onTrigger} className={primaryCls} />
      ) : (
        <button
          type="button"
          data-testid="story-handoff-motion-btn"
          disabled={disabled}
          title={disabled ? "먼저 컷을 나눠 주세요" : undefined}
          onClick={() => { void onTrigger(); }}
          className={primaryCls}
        >
          <Film className="size-3.5" aria-hidden="true" />
          <span>모션 웹툰 영상으로 넘기기</span>
        </button>
      )}
      {handoffHref ? (
        inRouter ? (
          <Link href={handoffHref} data-testid="story-handoff-motion-link" className={linkCls}>
            저장된 애니매틱 바로 열기
          </Link>
        ) : (
          <a href={handoffHref} data-testid="story-handoff-motion-link" className={linkCls}>
            저장된 애니매틱 바로 열기
          </a>
        )
      ) : null}
    </>
  );
}

export function StoryExportPreviewDrawer({
  textContiPreview,
  layeredBundlePreview,
  btnClass,
  onClose,
}: {
  readonly textContiPreview: string | null;
  readonly layeredBundlePreview: string | null;
  readonly btnClass: string;
  readonly onClose: () => void;
}) {
  if (!textContiPreview && !layeredBundlePreview) return null;
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-card p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-fg">
          {layeredBundlePreview
            ? "분리 레이어 컷 번들 (선화 · 밑색 · 말풍선 · 대사 · 1:1 / 9:16)"
            : "글콘티(.txt) 미리보기"}
        </span>
        <button type="button" onClick={onClose} className={`${btnClass} border-line bg-panel text-fg-2`}>
          닫기
        </button>
      </div>
      {textContiPreview ? (
        <pre
          data-testid="plotr-text-conti-preview"
          className="max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap rounded-lg border border-line bg-panel p-2.5 font-mono text-xs text-fg"
        >
          {textContiPreview}
        </pre>
      ) : null}
      {layeredBundlePreview ? (
        <pre
          data-testid="story-layered-bundle-preview"
          className="max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap rounded-lg border border-line bg-panel p-2.5 font-mono text-xs text-fg"
        >
          {layeredBundlePreview}
        </pre>
      ) : null}
    </div>
  );
}

export default StoryVisualFormatCards;

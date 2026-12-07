import { Check, Download, Eye, Layers, MapPin, Package, Scissors, Users } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  AI_BLUEPRINT_BEAT_TEMPLATES,
  type AiBlueprintBeatTemplateId,
  type BlueprintScrollContiAudit,
  type ShotSilhouetteKind,
} from "./ai-quick-blueprint-diagnostics";
import { composeBlueprintScript, type AiQuickBlueprint } from "./ai-quick-blueprint-engine";
import { ProContiRhythmVisualizer } from "./ProContiRhythmVisualizer";

export function ShotSilhouettePreview({
  silhouette,
  scrollGapAfterPx,
  locale,
}: {
  readonly silhouette: ShotSilhouetteKind;
  readonly scrollGapAfterPx: number;
  readonly locale: "ko" | "en";
}) {
  const labelByKind: Record<ShotSilhouetteKind, readonly [string, string]> = {
    "wide-establishing": ["와이드 전경", "Wide Shot"],
    "medium-two-shot": ["미디엄 투샷", "Two-Shot"],
    "closeup-emotion": ["감정 클로즈업", "Close-Up"],
    "low-angle-hero": ["로우앵글 역전", "Low-Angle"],
    "dutch-tension": ["더치 긴장 구도", "Tilted Frame"],
    "full-bleed-reveal": ["세로 풀블리드", "Full-Bleed"],
  };
  const [koLabel, enLabel] = labelByKind[silhouette];

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5">
      <div className="flex items-center gap-2">
        <svg
          width="36"
          height="26"
          viewBox="0 0 36 26"
          aria-hidden="true"
          className="shrink-0 rounded border border-line bg-canvas text-fg-2"
        >
          {silhouette === "wide-establishing" ? (
            <>
              <line x1="2" y1="18" x2="34" y2="18" stroke="currentColor" strokeWidth="1.2" />
              <rect x="6" y="9" width="7" height="9" rx="1" fill="currentColor" opacity="0.35" />
              <rect x="16" y="6" width="9" height="12" rx="1" fill="currentColor" opacity="0.55" />
              <circle cx="29" cy="14" r="2.2" fill="currentColor" />
            </>
          ) : silhouette === "medium-two-shot" ? (
            <>
              <circle cx="11" cy="9" r="3.5" fill="currentColor" opacity="0.75" />
              <path d="M5 23 C5 15, 17 15, 17 23" fill="currentColor" opacity="0.45" />
              <circle cx="25" cy="10" r="3.2" fill="currentColor" opacity="0.55" />
              <path d="M19 23 C19 16, 31 16, 31 23" fill="currentColor" opacity="0.35" />
            </>
          ) : silhouette === "closeup-emotion" ? (
            <>
              <circle cx="18" cy="12" r="7.5" fill="currentColor" opacity="0.3" />
              <circle cx="15.2" cy="11" r="1.3" fill="currentColor" />
              <circle cx="20.8" cy="11" r="1.3" fill="currentColor" />
              <path d="M15 15.5 Q18 17.5 21 15.5" stroke="currentColor" strokeWidth="1.2" fill="none" />
            </>
          ) : silhouette === "low-angle-hero" ? (
            <>
              <polygon points="18,3 28,23 8,23" fill="currentColor" opacity="0.42" />
              <circle cx="18" cy="8" r="3" fill="currentColor" />
            </>
          ) : silhouette === "dutch-tension" ? (
            <g transform="rotate(-11 18 13)">
              <rect x="6" y="5" width="24" height="16" rx="2" stroke="currentColor" strokeWidth="1.3" fill="none" />
              <circle cx="18" cy="12" r="4" fill="currentColor" opacity="0.6" />
            </g>
          ) : (
            <>
              <rect x="9" y="2" width="18" height="22" rx="2" fill="currentColor" opacity="0.28" />
              <line x1="18" y1="4" x2="18" y2="22" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" />
            </>
          )}
        </svg>
        <span className="text-xs font-semibold text-fg [word-break:keep-all]">
          {locale === "ko" ? koLabel : enLabel}
        </span>
      </div>
      <span className="font-mono text-xs tabular-nums text-fg-3">
        {locale === "ko" ? `여백 ${scrollGapAfterPx}px` : `Gap ${scrollGapAfterPx}px`}
      </span>
    </div>
  );
}

export interface AiQuickBlueprintVisualContiBarProps {
  readonly blueprint: AiQuickBlueprint;
  readonly audit: BlueprintScrollContiAudit;
  readonly activeTemplateId: AiBlueprintBeatTemplateId;
  readonly onSelectTemplate: (templateId: AiBlueprintBeatTemplateId) => void;
  readonly onSplitOverlongDialogues: () => void;
}

export function AiQuickBlueprintVisualContiBar({
  blueprint,
  audit,
  activeTemplateId,
  onSelectTemplate,
  onSplitOverlongDialogues,
}: AiQuickBlueprintVisualContiBarProps) {
  const bt = useBilingual("AiQuickBlueprintVisualContiBar");
  const locale = blueprint.locale;

  function handleDownloadMarkdown() {
    const elementSection = [
      `## ${locale === "ko" ? "연속성 고정 요소 (인물·소품·무대)" : "Continuity Elements"}`,
      ...audit.elements.map(
        (el) => `- ${el.label} (${locale === "ko" ? "등장 컷" : "Panels"}: #${el.cutIndices.join(", #")})`,
      ),
      "",
      `## ${locale === "ko" ? "세로 스크롤 규격 요약" : "Vertical Scroll Pacing Spec"}`,
      `- ${locale === "ko" ? "예상 세로 길이" : "Estimated Scroll Height"}: ${audit.totalEstimatedHeightPx}px`,
      `- ${locale === "ko" ? "예상 모바일 완독 시간" : "Estimated Mobile Read Time"}: ${audit.estimatedReadSeconds}s`,
      "",
    ].join("\n");

    const markdown = `${composeBlueprintScript(blueprint)}\n\n${elementSection}`;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${blueprint.title.replace(/[\\/:*?"<>|]+/gu, "-").slice(0, 40) || "conti-blueprint"}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      data-testid="ai-blueprint-visual-conti-bar"
      className="space-y-3 rounded-xl border border-line bg-canvas p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Layers size={14} aria-hidden="true" className="text-accent" />
          <span className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("웹툰 연출 구조 프리셋 · 세로 스크롤 진단", "Webtoon Beat Structure & Scroll Diagnostics")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-fg-2">
          <span>
            {bt(
              `예상 세로 ${audit.totalEstimatedHeightPx.toLocaleString()}px`,
              `Est. ${audit.totalEstimatedHeightPx.toLocaleString()}px tall`,
            )}
          </span>
          <span aria-hidden="true" className="text-fg-3">·</span>
          <span>
            {bt(
              `모바일 완독 약 ${audit.estimatedReadSeconds}초`,
              `~${audit.estimatedReadSeconds}s mobile read`,
            )}
          </span>
          <button
            type="button"
            data-testid="ai-blueprint-export-md-btn"
            onClick={handleDownloadMarkdown}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            <Download size={12} aria-hidden="true" />
            {bt("콘티 기획서(.md) 저장", "Export Blueprint (.md)")}
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label={bt("비트 구조 템플릿 선택", "Beat structure templates")}
        className="flex flex-wrap gap-1.5"
      >
        {AI_BLUEPRINT_BEAT_TEMPLATES.map((tpl) => {
          const active = tpl.id === activeTemplateId;
          return (
            <button
              key={tpl.id}
              type="button"
              aria-pressed={active}
              title={bt(tpl.summaryKo, tpl.summaryEn)}
              onClick={() => onSelectTemplate(tpl.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none",
                active
                  ? "border-fg-2 bg-raised text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              {active ? <Check size={13} aria-hidden="true" className="shrink-0 text-accent" /> : null}
              <span>{bt(tpl.labelKo, tpl.labelEn)}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div
          aria-label={bt("자동 추출 연속성 요소", "Extracted continuity elements")}
          className="rounded-lg border border-line bg-panel p-2.5"
        >
          <p className="text-xs font-semibold text-fg-2">
            {bt("컷 간 일관성 고정 요소 (인물 · 소품 · 공간)", "Cross-Panel Continuity Elements")}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {audit.elements.map((el) => {
              const Icon = el.kind === "character" ? Users : el.kind === "prop" ? Package : MapPin;
              return (
                <span
                  key={el.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-fg"
                >
                  <Icon size={12} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{el.label}</span>
                  <span className="font-mono text-xs tabular-nums text-fg-3">
                    #{el.cutIndices.join("·")}
                  </span>
                </span>
              );
            })}
          </div>
        </div>

        <div
          aria-label={bt("세로 스크롤 긴장도 리듬", "Vertical scroll tension curve")}
          className="flex flex-col justify-between rounded-lg border border-line bg-panel p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg-2">
              <Eye size={12} aria-hidden="true" className="text-accent" />
              {bt("375px 모바일 스크롤 긴장도 흐름", "375px Mobile Tension Curve")}
            </span>
            {audit.overlongCutIds.length > 0 ? (
              <button
                type="button"
                data-testid="ai-blueprint-split-overlong-btn"
                onClick={onSplitOverlongDialogues}
                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-accent bg-accent-soft px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-raised"
              >
                <Scissors size={12} aria-hidden="true" />
                {bt("긴 말풍선 자동 분할", "Auto-split long balloons")}
              </button>
            ) : null}
          </div>
          <div className="mt-2 flex h-9 items-end gap-1.5">
            {audit.cuts.map((item) => (
              <div key={item.cutId} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-6 w-full items-end rounded-sm bg-canvas px-0.5">
                  <div
                    className={cn(
                      "w-full rounded-sm transition-[height] duration-150 motion-reduce:transition-none",
                      item.balloonOverflow ? "bg-warn" : "bg-accent",
                    )}
                    style={{ height: `${Math.max(20, item.tensionScore)}%` }}
                  />
                </div>
                <span className="font-mono text-xs tabular-nums text-fg-3">#{item.index}</span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {bt(audit.pacingAdviceKo, audit.pacingAdviceEn)}
          </p>
        </div>
      </div>

      <ProContiRhythmVisualizer
        cuts={blueprint.cuts}
        audit={audit}
        locale={locale}
        compact
        className="mt-3"
      />
    </div>
  );
}

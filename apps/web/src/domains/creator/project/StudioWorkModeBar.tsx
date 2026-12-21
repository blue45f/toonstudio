/**
 * 스튜디오 작업 모드 바 — 지금 단계의 도구만 앞에 두는 모드 전환 띠.
 *
 * - 모드 버튼: 전체/콘티/스케치·선화/채색/후보정/식자/마감.
 * - 단계 제안 배너: 회차 단계 도출값이 현재 모드와 다르면 "바꿀까요?"만 묻고
 *   강제로 바꾸지 않는다 (resolveStudioWorkMode의 제안 규칙과 짝).
 * - 다음 단계 버튼: 파이프라인 순서의 다음 모드로 한 번에 이동.
 *
 * 문구는 studio-work-mode.ts의 메타(ko/en)를 쓴다. i18n 사전 키는
 * STUDIO_WORK_MODE_META.i18nKey로 이미 고정돼 있어 사전 등록 시 교체하면 된다.
 * 호스트 장착 지점은 HOST_INSERTION_SPEC.md.
 */
import { useId, useState } from "react";

import { buildReturnContextHref } from "@/shared/navigation/return-context";

import {
  STUDIO_WORK_MODES,
  STUDIO_WORK_MODE_META,
  nextStudioWorkMode,
  type StudioWorkMode,
} from "./work-mode";

export interface StudioWorkModeBarProps {
  readonly mode: StudioWorkMode;
  readonly onModeChange: (mode: StudioWorkMode) => void;
  /** 회차 단계에서 도출된 제안 모드. 현재 모드와 다를 때만 배너가 뜬다. */
  readonly suggestedMode?: StudioWorkMode | null;
  readonly onDismissSuggestion?: () => void;
  readonly lang?: "ko" | "en";
}

type SpectrumDomainKey = "draw" | "3d" | "character" | "market" | "collab";

/** 7개 작업 모드를 5대 정본 안료에 매핑한다(인접 탭이 서로 다른 안료로 갈라져 50ms 전주의적 구분 유지). */
const WORK_MODE_DOMAIN: Readonly<Record<StudioWorkMode, SpectrumDomainKey>> = {
  all: "collab",
  storyboard: "character",
  draw: "draw",
  color: "character",
  post: "3d",
  lettering: "market",
  finish: "collab",
};

const WORK_MODE_MANUAL_HREFS: Readonly<Record<StudioWorkMode, string>> = {
  all: "/studio/manual/episode-flow",
  storyboard: "/studio/manual/episode-flow#plan-storyboard",
  draw: "/studio/manual/brushes",
  color: "/studio/manual/selection-fill",
  post: "/studio/manual/filters",
  lettering: "/studio/manual/lettering",
  finish: "/studio/manual/export",
};

function resolveWorkModeManualHref(mode: StudioWorkMode): string {
  const baseHref = WORK_MODE_MANUAL_HREFS[mode];
  if (typeof window === "undefined") return baseHref;
  const { pathname, search } = window.location;
  if (
    (pathname === "/studio" || pathname.startsWith("/studio/")) &&
    pathname !== "/studio/manual" &&
    !pathname.startsWith("/studio/manual/")
  ) {
    return buildReturnContextHref(baseHref, {
      returnTo: `${pathname}${search}`,
      intent: "manual-deep-link",
    });
  }
  return baseHref;
}

export function StudioWorkModeBar({
  mode,
  onModeChange,
  suggestedMode,
  onDismissSuggestion,
  lang = "ko",
}: StudioWorkModeBarProps) {
  // 기본 화면은 캔버스를 먼저 보여 주고, 단계 설명은 사용자가 원할 때 연다.
  const [coachingOpen, setCoachingOpen] = useState(false);
  const coachingId = useId();
  const meta = STUDIO_WORK_MODE_META[mode];
  const activeDomain = WORK_MODE_DOMAIN[mode];
  const next = mode === "all" ? null : nextStudioWorkMode(mode);
  const nextDomain = next ? WORK_MODE_DOMAIN[next] : null;
  const showSuggestion = suggestedMode != null && suggestedMode !== mode;
  const suggestionMeta = showSuggestion ? STUDIO_WORK_MODE_META[suggestedMode] : null;
  const manualHref = resolveWorkModeManualHref(mode);

  return (
    <div
      className="relative border-b border-line bg-panel/60 px-3 py-2"
      data-work-mode-bar={mode}
      data-spectrum-domain={activeDomain}
    >
      <span
        aria-hidden="true"
        className="spectrum-editorial-hairline pointer-events-none absolute inset-x-0 top-0"
      />
      {meta.pipelineStep != null ? (
        <span aria-hidden="true" className="mb-1.5 grid grid-cols-6 gap-1">
          {([1, 2, 3, 4, 5, 6] as const).map((step) => (
            <span
              key={step}
              className={step <= meta.pipelineStep! ? "h-1 rounded-full opacity-95" : "h-1 rounded-full bg-line/70"}
              style={step <= meta.pipelineStep! ? { backgroundColor: "var(--spectrum-domain-pigment, var(--color-accent))" } : undefined}
            />
          ))}
        </span>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={lang === "ko" ? "도구 모드" : "Tool mode"} className="flex flex-wrap gap-1.5">
          {STUDIO_WORK_MODES.map((candidate) => {
            const candidateMeta = STUDIO_WORK_MODE_META[candidate];
            const candidateDomain = WORK_MODE_DOMAIN[candidate];
            const selected = candidate === mode;
            return (
              <button
                key={candidate}
                type="button"
                role="tab"
                aria-selected={selected}
                data-work-mode={candidate}
                data-spectrum-domain={candidateDomain}
                data-pipeline-step={candidateMeta.pipelineStep}
                onClick={() => onModeChange(candidate)}
                style={
                  selected
                    ? {
                        backgroundColor: "var(--spectrum-domain-pigment, var(--color-accent))",
                        borderColor: "var(--spectrum-domain-pigment, var(--color-accent))",
                        color: "var(--spectrum-domain-pigment-on, var(--color-on-accent))",
                      }
                    : {
                        borderColor: "var(--spectrum-domain-pigment-border, var(--color-line))",
                      }
                }
                className={
                  selected
                    ? "min-h-11 rounded-full border px-3 text-sm font-bold transition-transform active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    : "min-h-11 rounded-full border bg-panel px-3 text-sm text-fg-2 transition-colors hover:bg-raised hover:text-fg active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                }
              >
                {candidateMeta.stepBadge ? (
                  <span
                    className="mr-1 text-xs opacity-90"
                    style={
                      selected
                        ? undefined
                        : { color: "var(--spectrum-domain-pigment, var(--color-accent))" }
                    }
                    aria-hidden="true"
                  >
                    {candidateMeta.stepBadge}{" "}
                  </span>
                ) : null}
                {lang === "ko" ? candidateMeta.labelKo : candidateMeta.labelEn}
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-expanded={coachingOpen}
            aria-controls={coachingOpen ? coachingId : undefined}
            data-work-mode-coaching-toggle="true"
            onClick={() => setCoachingOpen((prev) => !prev)}
            className="min-h-11 rounded-full border border-line bg-card px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {lang === "ko"
              ? coachingOpen
                ? "가이드 숨기기"
                : "가이드 보기"
              : coachingOpen
                ? "Hide guide"
                : "Show guide"}
          </button>
          {next && (
            <button
              type="button"
              data-spectrum-domain={nextDomain ?? undefined}
              onClick={() => onModeChange(next)}
              style={{
                borderColor: "var(--spectrum-domain-pigment-border, var(--color-accent))",
                backgroundColor: "var(--spectrum-domain-pigment-wash, var(--spectrum-domain-pigment-soft, var(--color-accent-soft)))",
                color: "var(--spectrum-domain-pigment, var(--color-accent))",
              }}
              className="min-h-11 rounded-full border px-3 text-sm font-semibold transition-opacity hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {lang === "ko"
                ? `다음 단계: ${STUDIO_WORK_MODE_META[next].labelKo}`
                : `Next: ${STUDIO_WORK_MODE_META[next].labelEn}`}
            </button>
          )}
        </div>
      </div>
      {coachingOpen && (
        <div
          id={coachingId}
          role="region"
          aria-label={lang === "ko" ? "작업 단계 안내" : "Work stage guide"}
          data-work-mode-coaching="true"
          data-spectrum-domain={activeDomain}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs"
        >
          <p className="w-full text-sm leading-6 text-fg-2">
            {lang === "ko" ? meta.descriptionKo : meta.descriptionEn}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded-md px-2 py-0.5 font-bold"
              style={{
                backgroundColor: "var(--spectrum-domain-pigment-soft, var(--color-accent-soft))",
                color: "var(--spectrum-domain-pigment, var(--color-accent))",
              }}
            >
              {lang === "ko" ? "단계별 핵심 단축키 & 입문자 팁" : "Stage shortcuts & beginner tip"}
            </span>
            {meta.recommendedShortcuts.map((shortcut) => (
              <span
                key={`${mode}-${shortcut.key}`}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-1.5 py-0.5 text-fg-2"
              >
                <kbd className="font-mono text-xs font-bold text-fg">{shortcut.key}</kbd>
                <span>{lang === "ko" ? shortcut.label : (shortcut.labelEn ?? shortcut.label)}</span>
              </span>
            ))}
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-fg-2">
              {lang === "ko" ? meta.beginnerTip : meta.beginnerTipEn}
            </p>
            <a
              href={manualHref}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                borderColor: "var(--spectrum-domain-pigment-border, var(--color-accent))",
                backgroundColor: "var(--spectrum-domain-pigment-soft, var(--color-accent-soft))",
                color: "var(--spectrum-domain-pigment, var(--color-accent))",
              }}
              className="inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-bold transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {lang === "ko" ? "이 단계 매뉴얼 열기 ↗" : "Open stage manual ↗"}
            </a>
          </div>
        </div>
      )}
      {showSuggestion && suggestionMeta && (
        <div
          className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-accent/5 px-3 py-2"
        >
          <p className="text-sm text-fg">
            {lang === "ko"
              ? `지금 회차 단계는 ${suggestionMeta.labelKo}예요. ${suggestionMeta.labelKo} 모드로 바꿀까요?`
              : `This episode is at the ${suggestionMeta.labelEn} stage. Switch to ${suggestionMeta.labelEn} mode?`}
          </p>
          <button
            type="button"
            onClick={() => onModeChange(suggestedMode)}
            className="min-h-11 rounded-full bg-accent px-3 text-sm font-bold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {lang === "ko" ? "바꾸기" : "Switch"}
          </button>
          {onDismissSuggestion && (
            <button
              type="button"
              onClick={onDismissSuggestion}
              className="min-h-11 rounded-full px-3 text-sm text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {lang === "ko" ? "그대로 두기" : "Keep current"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

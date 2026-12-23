/**
 * [자료 안내] 경쟁사 비교 페이지 중 투자 청중 대표본(/about/compare)이다. 기술 청중 대표는 /about/technology/drawing-compare, 제품 청중 대표는 /compare/studio이며, 나머지 비교 표면은 허브에서만 링크한다. 비교 수치는 단일 출처 데이터를 따른다.
 */

import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Compass,
  FileCode2,
  Minus,
  Star,
  Target,
} from "lucide-react";
import { Fragment, useRef, useState, type KeyboardEvent } from "react";

import {
  CAPABILITY_STATUS_META,
  COMPARISON_AXES,
  COMPETITOR_FOCUS_GROUPS,
  COMPETITOR_PROFILES,
  getComparisonAxis,
  type BilingualCopy,
  type CapabilityStatus,
  type ComparisonAxisId,
  type ComparisonCriterion,
  type CompetitorFocusGroupId,
  type CompetitorId,
} from "./competitor-comparison-data";
import { PeerBenchmarkVisualBriefHud } from "./components/PeerBenchmarkVisualBriefHud";
import "./public/intro-panels.css";

import { cn } from "@/shared/lib/utils";

interface CompetitorComparisonMatrixProps {
  readonly locale: "ko" | "en";
}

function pick(copy: BilingualCopy, locale: "ko" | "en"): string {
  return locale === "ko" ? copy.ko : copy.en;
}

function StatusIcon({ status }: { readonly status: CapabilityStatus }) {
  switch (status) {
    case "current":
      return <CheckCircle2 size={14} className="shrink-0 text-good" aria-hidden="true" />;
    case "partial":
      return <Clock size={14} className="shrink-0 text-warn" aria-hidden="true" />;
    case "target":
      return <Target size={14} className="shrink-0 text-cool" aria-hidden="true" />;
    case "native-strength":
      return <Star size={14} className="shrink-0 text-cool" aria-hidden="true" />;
    case "limited":
      return <CircleDot size={14} className="shrink-0 text-fg-3" aria-hidden="true" />;
    case "none":
      return <Minus size={14} className="shrink-0 text-fg-3" aria-hidden="true" />;
  }
}

function statusBadgeToneClass(status: CapabilityStatus): string {
  const tone = CAPABILITY_STATUS_META[status].tone;
  if (tone === "good") return "bg-raised text-good";
  if (tone === "warn") return "bg-raised text-warn";
  if (tone === "cool") return "bg-raised text-cool";
  return "bg-raised/70 text-fg-3";
}

function StatusBadge({
  status,
  locale,
}: {
  readonly status: CapabilityStatus;
  readonly locale: "ko" | "en";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
        statusBadgeToneClass(status),
      )}
    >
      <StatusIcon status={status} />
      <span>{pick(CAPABILITY_STATUS_META[status].label, locale)}</span>
    </span>
  );
}

const FOCUS_RING_CLASS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";

function EvidenceToggle({
  criterion,
  locale,
  expanded,
  panelId,
  onToggle,
}: {
  readonly criterion: ComparisonCriterion;
  readonly locale: "ko" | "en";
  readonly expanded: boolean;
  readonly panelId: string;
  readonly onToggle: () => void;
}) {
  const count = criterion.toonStudioEvidence.repoPaths.length;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={expanded ? panelId : undefined}
      data-testid={`compare-evidence-toggle-${criterion.id}`}
      className={cn(
        "-ms-2.5 mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-raised",
        FOCUS_RING_CLASS,
      )}
    >
      <FileCode2 size={14} aria-hidden="true" />
      <span>{locale === "ko" ? `구현 근거 ${count}건` : `Code evidence (${count})`}</span>
      {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
    </button>
  );
}

function EvidencePanel({
  criterion,
  locale,
  id,
}: {
  readonly criterion: ComparisonCriterion;
  readonly locale: "ko" | "en";
  readonly id: string;
}) {
  const { toonStudioEvidence } = criterion;
  return (
    <div
      id={id}
      data-testid={`compare-evidence-panel-${criterion.id}`}
      className="rounded-xl bg-raised/70 px-3.5 py-3 text-xs leading-5 text-fg-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={toonStudioEvidence.maturity} locale={locale} />
        <span className="font-semibold text-fg">
          {locale === "ko" ? "저장소 실측 근거" : "Verified repository evidence"}
        </span>
      </div>
      <p className="mt-1.5 break-keep">{pick(toonStudioEvidence.summary, locale)}</p>
      <ul className="mt-2 space-y-1 font-mono text-xs text-fg-3">
        {toonStudioEvidence.repoPaths.map((repoPath) => (
          <li key={repoPath} className="break-all">
            {repoPath}
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusLegend({ locale }: { readonly locale: "ko" | "en" }) {
  const explanations: Record<CapabilityStatus, BilingualCopy> = {
    current: {
      ko: "이미 구현돼 지금 쓸 수 있어요.",
      en: "Implemented and available now.",
    },
    partial: {
      ko: "일부는 되지만 전환·검증 중이에요.",
      en: "Partly working; migration or validation is in progress.",
    },
    target: {
      ko: "아직 구현 전인 향후 목표예요.",
      en: "A future goal, not yet implemented.",
    },
    "native-strength": {
      ko: "해당 도구가 원래 강한 영역이에요.",
      en: "The area where that tool is natively strongest.",
    },
    limited: {
      ko: "일부만 해당하거나 보조로 써요.",
      en: "Only partly applicable, or used as a helper.",
    },
    none: {
      ko: "해당 도구의 영역이 아니에요.",
      en: "Outside that tool's scope.",
    },
  };
  const statuses: readonly CapabilityStatus[] = [
    "current",
    "partial",
    "target",
    "native-strength",
    "limited",
    "none",
  ];
  return (
    <div
      role="group"
      aria-label={locale === "ko" ? "상태 범례" : "Status legend"}
      className="border-t border-line/70 pt-4"
    >
      <p className="text-xs font-bold text-fg">
        {locale === "ko" ? "상태 표기 읽는 방법" : "How to read the status labels"}
      </p>
      <dl className="mt-2.5 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {statuses.map((status) => (
          <div key={status} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <dt>
              <StatusBadge status={status} locale={locale} />
            </dt>
            <dd className="text-xs leading-5 text-fg-2">{pick(explanations[status], locale)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 text-xs leading-5 text-fg-3">
        {locale === "ko"
          ? "ToonStudio 상태는 저장소 실측 근거 기준이며, 타사 ‘핵심 강점’은 해당 도구의 고유 강점 영역이에요."
          : "ToonStudio cells cite repository evidence; a rival's “core strength” marks its native focus area."}
      </p>
    </div>
  );
}

const OTHER_COMPETITORS = COMPETITOR_PROFILES.filter((profile) => profile.id !== "toonstudio");

export function CompetitorComparisonMatrix({ locale }: CompetitorComparisonMatrixProps) {
  const [activeAxisId, setActiveAxisId] = useState<ComparisonAxisId>("drawing-spectral");
  const [focusGroupId, setFocusGroupId] = useState<CompetitorFocusGroupId>("all");
  const [selectedOthers, setSelectedOthers] = useState<readonly CompetitorId[]>(
    COMPETITOR_FOCUS_GROUPS[0]!.competitors,
  );
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<ReadonlySet<string>>(() => new Set());
  const [minToolNotice, setMinToolNotice] = useState(false);
  const tabRefs = useRef<Partial<Record<ComparisonAxisId, HTMLButtonElement | null>>>({});

  const activeAxis = getComparisonAxis(activeAxisId);
  const visibleProfiles = [
    COMPETITOR_PROFILES[0]!,
    ...OTHER_COMPETITORS.filter((profile) => selectedOthers.includes(profile.id)),
  ];

  function handleSelectFocusGroup(groupId: CompetitorFocusGroupId) {
    const group = COMPETITOR_FOCUS_GROUPS.find((item) => item.id === groupId);
    if (!group) return;
    setFocusGroupId(groupId);
    setSelectedOthers(group.competitors);
    setMinToolNotice(false);
  }

  function handleToggleCompetitor(id: CompetitorId) {
    if (id === "toonstudio") return;
    const exists = selectedOthers.includes(id);
    if (exists && selectedOthers.length <= 1) {
      setMinToolNotice(true);
      return;
    }
    setMinToolNotice(false);
    const next = exists
      ? selectedOthers.filter((item) => item !== id)
      : [...selectedOthers, id];
    setSelectedOthers(next);
    const matchingGroup = COMPETITOR_FOCUS_GROUPS.find(
      (group) =>
        group.competitors.length === next.length
        && group.competitors.every((item) => next.includes(item)),
    );
    setFocusGroupId(matchingGroup?.id ?? "all");
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    const total = COMPARISON_AXES.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % total;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    if (nextIndex < 0) return;

    const targetAxis = COMPARISON_AXES[nextIndex];
    if (!targetAxis) return;
    event.preventDefault();
    setActiveAxisId(targetAxis.id);
    tabRefs.current[targetAxis.id]?.focus();
  }

  function handleToggleEvidence(criterionId: string) {
    setExpandedEvidenceIds((prev) => {
      const next = new Set(prev);
      if (next.has(criterionId)) next.delete(criterionId);
      else next.add(criterionId);
      return next;
    });
  }

  return (
    <section
      aria-labelledby="comparison-matrix-heading"
      data-testid="competitor-comparison-matrix"
    >
      <h2
        id="comparison-matrix-heading"
        className="break-keep text-xl font-bold tracking-[-0.02em] text-fg sm:text-2xl"
      >
        {locale === "ko" ? "5대 제작 축 비교" : "Five production axes compared"}
      </h2>

      <PeerBenchmarkVisualBriefHud
        locale={locale}
        testId="comparison-matrix-visual-hud"
        buttonTestId="comparison-matrix-audio-btn"
        className="mt-4"
        title={
          locale === "ko"
            ? `${pick(activeAxis.tabLabel, locale)} · 항목 ${activeAxis.criteria.length}개 성숙도`
            : `${pick(activeAxis.tabLabel, locale)} · ${activeAxis.criteria.length} criteria balance`
        }
        segments={[
          {
            id: "current",
            label: locale === "ko" ? "현재 구현" : "Current",
            count: activeAxis.criteria.filter((c) => c.toonStudioEvidence.maturity === "current").length,
            tone: "good",
          },
          {
            id: "partial",
            label: locale === "ko" ? "전환·검증" : "Partial",
            count: activeAxis.criteria.filter((c) => c.toonStudioEvidence.maturity === "partial").length,
            tone: "warn",
          },
          {
            id: "target",
            label: locale === "ko" ? "향후 목표" : "Target",
            count: activeAxis.criteria.filter((c) => c.toonStudioEvidence.maturity === "target").length,
            tone: "accent",
          },
        ]}
      />

      {/* 5개 비교 축 탭 */}
      <div
        role="tablist"
        aria-label={locale === "ko" ? "비교 영역 선택" : "Select comparison axis"}
        className="mt-5 flex flex-wrap gap-2"
      >
        {COMPARISON_AXES.map((axis, index) => {
          const selected = axis.id === activeAxisId;
          return (
            <button
              key={axis.id}
              ref={(node) => { tabRefs.current[axis.id] = node; }}
              type="button"
              role="tab"
              id={`compare-tab-${axis.id}`}
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              aria-controls={`compare-panel-${axis.id}`}
              data-testid={`compare-axis-tab-${axis.id}`}
              onClick={() => setActiveAxisId(axis.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                FOCUS_RING_CLASS,
                selected
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              {pick(axis.tabLabel, locale)}
            </button>
          );
        })}
      </div>

      {/* 비교 묶음·도구·상태 범례는 한 곳에 접어 둔다. 접힌 줄에도 지금 무엇을 보는지는 적는다. */}
      <details className="intro-more mt-4" data-testid="compare-tool-picker">
        <summary className="gap-3">
          <span>{locale === "ko" ? "도구 고르기" : "Choose tools"}</span>
          <span className="text-xs font-semibold tabular-nums text-fg-2">
            {locale === "ko"
              ? `표시 중: ToonStudio + ${selectedOthers.length}종`
              : `Showing: ToonStudio + ${selectedOthers.length} tools`}
          </span>
        </summary>
        <div className="intro-more__body">
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <div>
              <p className="text-xs font-semibold text-fg-3">
                {locale === "ko" ? "비교 묶음 프리셋" : "Comparison presets"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={locale === "ko" ? "비교 묶음 프리셋" : "Comparison presets"}>
                {COMPETITOR_FOCUS_GROUPS.map((group) => {
                  const active = focusGroupId === group.id
                    && group.competitors.length === selectedOthers.length
                    && group.competitors.every((id) => selectedOthers.includes(id));
                  return (
                    <button
                      key={group.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`compare-group-${group.id}`}
                      onClick={() => handleSelectFocusGroup(group.id)}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                        FOCUS_RING_CLASS,
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                      )}
                    >
                      {pick(group.label, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-fg-3">
                {locale === "ko"
                  ? "비교할 도구 선택 (ToonStudio 기준 고정 · 최소 1종 유지)"
                  : "Toggle compared tools (ToonStudio pinned · minimum 1 competitor)"}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={locale === "ko" ? "비교 도구 선택" : "Toggle compared tools"}>
                {OTHER_COMPETITORS.map((profile) => {
                  const selected = selectedOthers.includes(profile.id);
                  const isLastSelected = selected && selectedOthers.length <= 1;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      aria-pressed={selected}
                      aria-disabled={isLastSelected || undefined}
                      data-testid={`compare-tool-toggle-${profile.id}`}
                      onClick={() => handleToggleCompetitor(profile.id)}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                        FOCUS_RING_CLASS,
                        selected
                          ? "border-line-strong bg-raised text-fg"
                          : "border-line/70 bg-card/50 text-fg-3 hover:text-fg-2",
                        isLastSelected && "cursor-not-allowed opacity-85",
                      )}
                    >
                      {profile.name}
                    </button>
                  );
                })}
              </div>
              <p
                role="status"
                aria-live="polite"
                className={minToolNotice ? "mt-2 text-xs font-medium text-warn" : "sr-only"}
              >
                {minToolNotice
                  ? (locale === "ko"
                      ? "비교하려면 ToonStudio 외에 최소 1개 도구를 선택해 두어야 해요."
                      : "Keep at least one competitor selected alongside ToonStudio.")
                  : ""}
              </p>
            </div>
          </div>
          <StatusLegend locale={locale} />
        </div>
      </details>

      {/* 활성 축 본문 */}
      <div
        role="tabpanel"
        id={`compare-panel-${activeAxis.id}`}
        aria-labelledby={`compare-tab-${activeAxis.id}`}
        className="mt-5"
      >
        <div className="max-w-3xl">
          <h3 className="break-keep text-lg font-bold text-fg sm:text-xl">
            {pick(activeAxis.title, locale)}
          </h3>
          <p className="mt-1 break-keep text-sm leading-6 text-fg-2">
            {pick(activeAxis.subtitle, locale)}
          </p>
        </div>

        {/* 축별 객관적 선택 가이드 */}
        <div
          data-testid={`compare-axis-guide-${activeAxis.id}`}
          className="mt-4 flex items-start gap-3 rounded-2xl bg-card px-4 py-3.5 text-sm leading-6 text-fg-2"
        >
          <Compass size={18} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p className="text-xs font-bold text-fg">
              {locale === "ko" ? "이 영역에서 언제 어떤 도구가 유리한가요?" : "When to choose which tool in this area"}
            </p>
            <p className="mt-1 break-keep">{pick(activeAxis.whenToUseGuide, locale)}</p>
          </div>
        </div>

        {/* 데스크톱: 구조화 비교 테이블 */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 비교표의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
        <div tabIndex={0} role="region" aria-label={locale === "ko" ? "도구 비교표" : "Tool comparison table"} className="mt-5 hidden overflow-x-auto rounded-2xl lg:block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-card/80">
                <th scope="col" className="w-[18rem] min-w-[15rem] px-4 py-3.5 align-bottom text-xs font-bold text-fg-2">
                  {locale === "ko" ? "비교 항목" : "Criterion"}
                </th>
                {visibleProfiles.map((profile) => (
                  <th
                    key={profile.id}
                    scope="col"
                    className={cn(
                      "min-w-[10.5rem] px-3.5 py-3.5 align-bottom",
                      profile.id === "toonstudio" ? "bg-accent-soft/60 text-accent" : "text-fg",
                    )}
                  >
                    <div className="text-sm font-bold">{profile.name}</div>
                    <div className="mt-0.5 text-xs font-medium text-fg-3">
                      {pick(profile.role, locale)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeAxis.criteria.map((criterion) => {
                const expanded = expandedEvidenceIds.has(criterion.id);
                const panelId = `compare-evidence-table-${criterion.id}`;
                return (
                  <Fragment key={criterion.id}>
                    <tr data-testid={`compare-row-${criterion.id}`} className="border-t border-line/70 align-top">
                      <th scope="row" className="px-4 py-4 font-normal">
                        <div className="break-keep text-sm font-bold text-fg">
                          {pick(criterion.title, locale)}
                        </div>
                        <p className="mt-1 break-keep text-xs leading-5 text-fg-2">
                          {pick(criterion.summary, locale)}
                        </p>
                        <EvidenceToggle
                          criterion={criterion}
                          locale={locale}
                          expanded={expanded}
                          panelId={panelId}
                          onToggle={() => handleToggleEvidence(criterion.id)}
                        />
                      </th>
                      {visibleProfiles.map((profile) => {
                        const cell = criterion.cells[profile.id];
                        return (
                          <td
                            key={profile.id}
                            className={cn(
                              "px-3.5 py-4",
                              profile.id === "toonstudio" ? "bg-accent-soft/30" : "bg-card/30",
                            )}
                          >
                            <StatusBadge status={cell.status} locale={locale} />
                            <div className="mt-2 break-keep text-xs font-semibold text-fg">
                              {pick(cell.label, locale)}
                            </div>
                            <p className="mt-1 break-keep text-xs leading-5 text-fg-2">
                              {pick(cell.detail, locale)}
                            </p>
                          </td>
                        );
                      })}
                    </tr>
                    {/* 근거는 좁은 첫 칸이 아니라 표 전체 폭 줄에 편다. */}
                    {expanded ? (
                      <tr data-testid={`compare-evidence-row-${criterion.id}`}>
                        <td colSpan={visibleProfiles.length + 1} className="px-4 pb-4">
                          <div className="sticky start-4 max-w-3xl">
                            <EvidencePanel criterion={criterion} locale={locale} id={panelId} />
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 모바일·태블릿: 좁은 화면용 구조화 카드 리스트 (DESIGN.md §5 준수) */}
        <div className="mt-5 space-y-5 lg:hidden">
          {activeAxis.criteria.map((criterion) => {
            const expanded = expandedEvidenceIds.has(criterion.id);
            const panelId = `compare-evidence-card-${criterion.id}`;
            return (
              <article
                key={criterion.id}
                className="rounded-2xl bg-card p-4"
              >
                <h4 className="break-keep text-base font-bold text-fg">
                  {pick(criterion.title, locale)}
                </h4>
                <p className="mt-1 break-keep text-xs leading-5 text-fg-2">
                  {pick(criterion.summary, locale)}
                </p>
                <dl className="mt-3 divide-y divide-line/60">
                  {visibleProfiles.map((profile) => {
                    const cell = criterion.cells[profile.id];
                    return (
                      <div
                        key={profile.id}
                        className={cn(
                          "py-3",
                          profile.id === "toonstudio" ? "rounded-xl bg-accent-soft/40 px-3" : undefined,
                        )}
                      >
                        <dt className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-fg">{profile.name}</span>
                          <StatusBadge status={cell.status} locale={locale} />
                        </dt>
                        <dd className="mt-1.5 text-xs leading-5 text-fg-2">
                          <strong className="font-semibold text-fg">{pick(cell.label, locale)}</strong>
                          {" — "}
                          {pick(cell.detail, locale)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
                <EvidenceToggle
                  criterion={criterion}
                  locale={locale}
                  expanded={expanded}
                  panelId={panelId}
                  onToggle={() => handleToggleEvidence(criterion.id)}
                />
                {expanded ? <EvidencePanel criterion={criterion} locale={locale} id={panelId} /> : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

import { QueryInput } from "@/shared/components/QueryInput";
import { engagementStatusText } from "./engagement-status-i18n";
import {
  CheckCircle2,
  ChevronDown,
  CirclePause,
  FileSpreadsheet,
  Headphones,
  Play,
  ChartNoAxesColumn,
  Clapperboard,
  Coins,
  Crown,
  CalendarClock,
  Rocket,
  Plus,
  Search,
  Trash2,
  UsersRound,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { CreatorGrowthExperimentForm } from "./CreatorGrowthExperimentForm";
import { GROWTH_METRIC_LABELS } from "./creator-growth-labels";
import { buildGrowthExperimentsCsv } from "./creator-growth-csv";
import { CreatorGrowthFiveLensPanel } from "./CreatorGrowthFiveLensPanel";
import { GrowthVariantVisualCompare } from "./GrowthVariantVisualCompare";
import { ReaderInsightSimulatorPanel } from "./ReaderInsightSimulatorPanel";
import {
  assessGrowthExperiment,
  normalizedGrowthMetrics,
  summarizeGrowthExperiments,
  type GrowthExperiment,
  type GrowthMetricEvent,
} from "./engagement-model";
import { useEngagement, useEngagementHydrated } from "./engagement-store";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

const GROWTH_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["creator-growth-lab"];
const GROWTH_VIDEO_BRIEF = NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find(
  (item) => item.id === "nbvid-motion-camera",
);
const GROWTH_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const MEDIA_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

const EVENT_BUTTONS: readonly { event: GrowthMetricEvent; label: string }[] = [
  { event: "impressions", label: "노출" },
  { event: "opens", label: "상세 열기" },
  { event: "starts", label: "읽기 시작" },
  { event: "completes", label: "완독" },
  { event: "subscribes", label: "구독" },
];

const GROWTH_LINKS = [
  { to: "/studio/analytics", label: ["독자 통계", "Analytics"], icon: ChartNoAxesColumn },
  { to: "/creator/revenue", label: ["수익·정산", "Revenue"], icon: Coins },
  { to: "/creator/membership", label: ["후원 등급", "Membership"], icon: Crown },
  { to: "/creator/early-access", label: ["선공개", "Early access"], icon: CalendarClock },
  { to: "/showcase/promo", label: ["예고편 만들기", "Make a trailer"], icon: Clapperboard },
  { to: "/studio/growth-ip", label: ["작가 성장", "Creator growth"], icon: Rocket },
] as const;

export type GrowthStatusFilter = "all" | GrowthExperiment["status"];

const STATUS_FILTER_OPTIONS: readonly { id: GrowthStatusFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "running", label: "진행 중" },
  { id: "draft", label: "초안" },
  { id: "paused", label: "일시 정지" },
  { id: "completed", label: "종료" },
];

function parseGrowthStatusFilter(raw: string | null): GrowthStatusFilter {
  return raw === "running" || raw === "draft" || raw === "paused" || raw === "completed" ? raw : "all";
}

function percent(value: number): string {
  return new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 1 }).format(value);
}

function statusLabel(status: GrowthExperiment["status"]): string {
  return {
    draft: "초안",
    running: "진행 중",
    paused: "일시 정지",
    completed: "종료",
  }[status];
}

function AudienceFunnel({ experiment }: { readonly experiment: GrowthExperiment }) {
  const totals = experiment.variants.reduce((sum, variant) => {
    const metrics = normalizedGrowthMetrics(variant.metrics);
    return {
      impressions: sum.impressions + metrics.impressions,
      opens: sum.opens + metrics.opens,
      starts: sum.starts + metrics.starts,
      completes: sum.completes + metrics.completes,
      subscribes: sum.subscribes + metrics.subscribes,
    };
  }, { impressions: 0, opens: 0, starts: 0, completes: 0, subscribes: 0 });
  const rows = [
    ["도달", totals.impressions],
    ["관심", totals.opens],
    ["읽기 시작", totals.starts],
    ["완독", totals.completes],
    ["구독", totals.subscribes],
  ] as const;
  const maximum = Math.max(1, totals.impressions);
  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UsersRound className="size-4 text-accent" aria-hidden="true" />
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">독자 흐름 · 단계별 집계</h3>
        </div>
        <span className="text-xs text-fg-3">5단계 익명 전환 (도달 → 구독)</span>
      </div>
      <div className="mt-3 rounded-xl border border-line/70 bg-card/70 px-3 py-2">
        <svg viewBox="0 0 600 84" className="h-auto w-full text-fg-2" aria-hidden="true">
          {rows.map(([label, count], idx) => {
            const pct = Math.round((count / maximum) * 100);
            const barHeight = Math.max(8, Math.round((count / maximum) * 38));
            const x = 16 + idx * 116;
            const y = 46 - barHeight;
            return (
              <g key={label} className={idx === rows.length - 1 ? "text-accent" : "text-fg-2"}>
                <rect
                  x={x}
                  y={y}
                  width="76"
                  height={barHeight}
                  rx="6"
                  fill="currentColor"
                  fillOpacity={idx === 0 ? 0.28 : Math.max(0.22, 0.85 - idx * 0.14)}
                />
                <text x={x + 38} y="62" textAnchor="middle" fill="currentColor" fontSize="11" fontWeight="600">
                  {label}
                </text>
                <text x={x + 38} y="76" textAnchor="middle" fill="currentColor" fontSize="10" fillOpacity="0.82">
                  {`${pct}%`}
                </text>
                {idx < rows.length - 1 ? (
                  <path
                    d={`M${x + 84} 32 H${x + 106} M${x + 101} 28 L${x + 106} 32 L${x + 101} 36`}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-2 text-xs">
        {rows.map(([label, count]) => (
          <li key={label} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1">
            <span className="font-semibold text-fg-2">{label}</span>
            <strong className="numeral tabular-nums text-fg">{count.toLocaleString("ko-KR")}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 노출에서 구독까지 줄어드는 폭을 막대 다섯 개로 보여 준다. */
function ProjectGrowthDashboard({ experiments, isKo }: { readonly experiments: readonly GrowthExperiment[]; readonly isKo: boolean }) {
  const summary = useMemo(() => summarizeGrowthExperiments(experiments), [experiments]);
  const steps = [
    [isKo ? "노출" : "Views", summary.impressions],
    [isKo ? "열기" : "Opens", summary.opens],
    [isKo ? "시작" : "Starts", summary.starts],
    [isKo ? "완독" : "Finishes", summary.completes],
    [isKo ? "구독" : "Subscribes", summary.subscribes],
  ] as const;
  const maximum = Math.max(1, ...steps.map(([, count]) => count));
  return (
    <dl aria-label={isKo ? "실험 전체 독자 흐름" : "Reader flow across experiments"} className="m-0 grid grid-cols-5 gap-2 sm:gap-3">
      {steps.map(([label, count]) => (
        <div key={label} className="grid min-w-0 gap-1.5 text-center">
          <dt className="order-3 text-xs text-fg-2">{label}</dt>
          <dd className="numeral order-1 m-0 text-sm font-bold tabular-nums text-fg sm:text-base">{count.toLocaleString(isKo ? "ko-KR" : "en-US")}</dd>
          <dd aria-hidden="true" className="order-2 m-0 flex h-20 items-end overflow-hidden rounded-lg bg-panel">
            <span className="block w-full rounded-lg bg-accent" style={{ height: `${Math.max(3, (count / maximum) * 100)}%` }} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ExperimentCard({ experiment }: { readonly experiment: GrowthExperiment }) {
  const updateStatus = useEngagement((state) => state.updateGrowthExperimentStatus);
  const applyHypothesisRemix = useEngagement((state) => state.applyGrowthExperimentHypothesisRemix);
  const recordMetric = useEngagement((state) => state.recordGrowthMetric);
  const deleteExperiment = useEngagement((state) => state.deleteGrowthExperiment);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const assessment = useMemo(() => assessGrowthExperiment(experiment), [experiment]);
  const leader = assessment.leaderId
    ? experiment.variants.find((variant) => variant.id === assessment.leaderId)
    : null;
  const metricDisabledReason = experiment.status !== "running"
    ? "실험을 '시작'하면 지표를 기록할 수 있어요."
    : undefined;

  return (
    <article className="rounded-3xl border border-line bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-bold text-fg-3">{statusLabel(experiment.status)}</span>
            <span className="rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">{GROWTH_METRIC_LABELS[experiment.primaryMetric]}</span>
          </div>
          <h2 className="mt-3 text-xl font-bold text-fg">{experiment.name}</h2>
          {experiment.hypothesis ? <p className="mt-1 whitespace-pre-line text-sm leading-6 text-fg-2 [word-break:keep-all]">{experiment.hypothesis}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {experiment.status !== "running" ? (
            <button type="button" onClick={() => updateStatus(experiment.id, "running")} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}><Play size={13} aria-hidden="true" /> 시작</button>
          ) : (
            <button type="button" onClick={() => updateStatus(experiment.id, "paused")} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}><CirclePause size={13} aria-hidden="true" /> 정지</button>
          )}
          <button type="button" onClick={() => updateStatus(experiment.id, "completed")} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}><CheckCircle2 size={13} aria-hidden="true" /> 종료</button>
          {confirmingDelete ? (
            <div role="group" aria-label="실험 삭제 확인" className="inline-flex items-center gap-1.5 rounded-xl border border-bad/40 bg-bad/10 px-2 py-1">
              <span className="px-1 text-xs font-semibold text-bad [word-break:keep-all]">삭제할까요?</span>
              <button
                type="button"
                data-testid={`growth-delete-confirm-${experiment.id}`}
                onClick={() => deleteExperiment(experiment.id)}
                className="min-h-11 rounded-lg bg-bad px-3 text-xs font-bold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                삭제 확인
              </button>
              <button
                type="button"
                data-testid={`growth-delete-cancel-${experiment.id}`}
                onClick={() => setConfirmingDelete(false)}
                className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                취소
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              aria-label="실험 삭제"
              title="실험 삭제"
              className="grid size-11 min-h-11 min-w-11 place-items-center rounded-lg border border-line text-fg-3 transition-colors hover:border-bad/40 hover:text-bad focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className={cn(
        "mt-5 rounded-2xl border p-4",
        assessment.state === "directional"
          ? "border-good/35 bg-good/10"
          : assessment.state === "collecting"
            ? "border-cool/30 bg-cool/10"
            : "border-warn/35 bg-warn/10",
      )}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm text-fg">
            {assessment.state === "directional" && leader
              ? `${leader.label}이 현재 방향성 우세`
              : assessment.state === "collecting"
                ? "표본 수집 중"
                : engagementStatusText("engagement.status.growthLab.diffUnavailable", "차이 확인 불가")}
          </strong>
          {assessment.confidence !== null ? <span className="text-xs font-bold text-fg-2">신뢰도 {percent(assessment.confidence)}</span> : null}
        </div>
        <p className="mt-1 text-xs leading-5 text-fg-2">{assessment.reason}</p>
      </div>

      <GrowthVariantVisualCompare
        experiment={experiment}
        assessment={assessment}
        metricLabel={GROWTH_METRIC_LABELS[experiment.primaryMetric]}
      />

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {assessment.results.map((result) => {
          const variant = experiment.variants.find((item) => item.id === result.variantId)!;
          return (
            <section key={result.variantId} className="rounded-2xl border border-line bg-panel p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-bold text-fg">{result.label}</h3>
                <span className="text-xs tabular-nums text-fg-3">노출 {result.sample.toLocaleString("ko-KR")}</span>
              </div>
              {variant.note ? (
                <p
                  data-testid={`growth-variant-note-${variant.id}`}
                  className="mt-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]"
                >
                  {variant.note}
                </p>
              ) : null}
              <dl className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">열기율</dt><dd className="mt-1 font-bold tabular-nums text-fg">{percent(result.openRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">시작률</dt><dd className="mt-1 font-bold tabular-nums text-fg">{percent(result.startRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">완독률</dt><dd className="mt-1 font-bold tabular-nums text-fg">{percent(result.completionRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">구독률</dt><dd className="mt-1 font-bold tabular-nums text-fg">{percent(result.subscribeRate)}</dd></div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {EVENT_BUTTONS.map((item) => (
                  <button
                    key={item.event}
                    type="button"
                    disabled={experiment.status !== "running"}
                    title={metricDisabledReason}
                    data-unavailable-reason={metricDisabledReason}
                    onClick={() => recordMetric(experiment.id, variant.id, item.event)}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    + {item.label}
                  </button>
                ))}
              </div>
              {metricDisabledReason ? (
                <p className="mt-2 text-xs text-warn [word-break:keep-all]">{metricDisabledReason}</p>
              ) : null}
            </section>
          );
        })}
      </div>

      <div className="mt-4">
        <AudienceFunnel experiment={experiment} />
      </div>

      <div className="mt-4">
        <CreatorGrowthFiveLensPanel
          experiment={experiment}
          onApplyHypothesis={(payload) =>
            applyHypothesisRemix(experiment.id, {
              hypothesis: payload.hypothesis,
              variantId: payload.variantId,
              variantNote: payload.variantNote,
            })
          }
        />
      </div>
    </article>
  );
}

export function CreatorGrowthLabPage() {
  useDocumentTitle("Creator Growth Lab");
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const isKo = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string) => (isKo ? koText : enText);
  const [searchParams, setSearchParams] = useSearchParams();
  const [videoOpen, setVideoOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const [readerSimulatorOpen, setReaderSimulatorOpen] = useState(false);

  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);
  const linkedProjectId = searchParams.get("projectId")?.trim() || null;
  const projectId = linkedProjectId ?? "local-project";
  const statusFilter = parseGrowthStatusFilter(searchParams.get("status"));
  const searchQuery = searchParams.get("q") ?? "";
  const hydrated = useEngagementHydrated();
  const allExperiments = useEngagement((state) => state.growthExperiments);
  const experiments = useMemo(
    () => allExperiments.filter((experiment) => experiment.projectId === projectId),
    [allExperiments, projectId],
  );
  const [formOpen, setFormOpen] = useState(false);

  const visibleExperiments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return experiments.filter((experiment) => {
      if (statusFilter !== "all" && experiment.status !== statusFilter) return false;
      if (!q) return true;
      return `${experiment.name} ${experiment.hypothesis ?? ""}`.toLowerCase().includes(q);
    });
  }, [experiments, searchQuery, statusFilter]);

  const syncFilterParams = (patch: { status?: GrowthStatusFilter; q?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextStatus = patch.status ?? statusFilter;
    const nextQ = patch.q ?? searchQuery;
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const handleExportCsv = () => {
    const target = visibleExperiments.length > 0 ? visibleExperiments : experiments;
    if (target.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildGrowthExperimentsCsv(target);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-growth-experiments-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Container
      size="wide"
      data-testid="creator-growth-lab-root"
      data-ui-experience={experienceLevel}
      className="py-4 sm:py-6"
    >
      <SceneHead
        scene="grow"
        size="strip"
        title={pick("성장 실험", "Growth lab")}
        action={formOpen ? undefined : { label: pick("새 실험", "New experiment"), icon: Plus, onSelect: () => setFormOpen(true) }}
        moreLabel={pick("더보기", "More")}
        more={[
          { id: "export-csv", label: pick("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: experiments.length === 0 },
          ...GROWTH_LINKS.map(({ to, label, icon }) => ({ id: to, to, label: pick(label[0], label[1]), icon })),
        ]}
      />
      {linkedProjectId ? (
        <PageExtra>
          <p className="m-0 text-sm text-fg-2">{pick("작품", "Project")} <strong className="text-fg">{linkedProjectId}</strong></p>
        </PageExtra>
      ) : null}
      {formOpen ? <CreatorGrowthExperimentForm projectId={projectId} onClose={() => setFormOpen(false)} /> : null}

      {experiments.length > 0 ? (
        <div className="mt-5"><ProjectGrowthDashboard experiments={experiments} isKo={isKo} /></div>
      ) : null}

      {experiments.length > 0 ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-3">
          <div role="group" aria-label="실험 상태 필터" className="flex flex-wrap gap-1.5">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`growth-status-filter-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => syncFilterParams({ status: opt.id })}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-bold transition-colors motion-reduce:transition-none [word-break:keep-all]",
                    active
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="relative w-full sm:w-64">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
            <QueryInput
              type="search"
              data-testid="growth-experiment-search"
              aria-label="실험 이름·가설 검색"
              value={searchQuery}
              onChange={(event) => syncFilterParams({ q: event.target.value })}
              placeholder="실험 이름·가설 검색"
              className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      ) : null}

      <div className="mt-6 space-y-5">
          {!hydrated ? (
            <p role="status" className="text-sm text-fg-2">{engagementStatusText("engagement.status.growthLab.loading", "성장 실험을 불러오는 중이에요…")}</p>
          ) : experiments.length === 0 ? (
            formOpen ? null : (
              <figure className="mx-auto grid max-w-md gap-3 text-center">
                <ScenePanel scene="weigh" ratio="photo" decorative className="rounded-2xl" />
                <figcaption className="font-semibold text-fg">{engagementStatusText("engagement.status.growthLab.emptyTitle", "두 안을 비교해 보세요")}</figcaption>
              </figure>
            )
          ) : visibleExperiments.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-base font-bold text-fg">{pick("맞는 실험이 없어요", "Nothing matches")}</p>
              <button
                type="button"
                data-testid="growth-filter-reset"
                onClick={() => syncFilterParams({ status: "all", q: "" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
              >
                {pick("조건 지우기", "Clear filters")}
              </button>
            </div>
          ) : visibleExperiments.map((experiment) => <ExperimentCard key={experiment.id} experiment={experiment} />)}
      </div>

      <details
        data-testid="creator-growth-telemetry-disclosure"
        className="group/growth-hud mt-6 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
        open={telemetryOpen}
        onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
          <span className="tabular-nums">
            {pick("성장 실험 상태 분포 · 오디오 요약", "Experiment status split & audio summary")}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/growth-hud:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="border-t border-line/70 py-3" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
          <SurfaceTelemetryAudioHud
            testId="creator-growth-telemetry-hud"
            audioButtonTestId="creator-growth-telemetry-audio-btn"
            active={telemetryOpen}
            locale={isKo ? "ko" : "en"}
            title={pick("성장 실험 상태 분포", "Growth experiment status split")}
            summaryBadge={pick(
              `전체 ${experiments.length}건 · 표시 ${visibleExperiments.length}건`,
              `${experiments.length} total · ${visibleExperiments.length} shown`,
            )}
            segments={[
              { id: "running", label: pick("진행 중", "Running"), value: experiments.filter((e) => e.status === "running").length, unit: pick("건", ""), tone: "good" },
              { id: "completed", label: pick("종료", "Completed"), value: experiments.filter((e) => e.status === "completed").length, unit: pick("건", ""), tone: "accent" },
              { id: "pending", label: pick("초안·정지", "Draft & paused"), value: experiments.filter((e) => e.status === "draft" || e.status === "paused").length, unit: pick("건", ""), tone: "cool" },
            ]}
          />
        </div>
      </details>

      {/* ReaderInsightSimulatorPanel 내부에 단일 <details>가 있으므로 바깥 토글은 버튼으로 구성해 중첩 <details> 0건을 유지한다. */}
      <section className="mt-6 scroll-mt-24 rounded-2xl border border-line bg-panel/60">
        <button
          type="button"
          data-testid="creator-growth-reader-simulator-toggle"
          aria-expanded={readerSimulatorOpen}
          aria-controls="creator-growth-reader-simulator-panel"
          onClick={() => setReaderSimulatorOpen((open) => !open)}
          className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-card text-accent">
            <UsersRound size={17} aria-hidden="true" />
          </span>
          <strong className="min-w-0 flex-1 break-keep text-sm font-bold text-fg sm:text-base">
            {pick("독자 반응 미리 보기", "Preview reader reactions")}
          </strong>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={cn(
              "shrink-0 text-accent transition-transform motion-reduce:transition-none",
              readerSimulatorOpen && "rotate-180",
            )}
          />
        </button>
        <div
          id="creator-growth-reader-simulator-panel"
          className={readerSimulatorOpen ? "border-t border-line p-4 sm:p-5" : "hidden"}
        >
          <ReaderInsightSimulatorPanel />
        </div>
      </section>

      <div className="mt-6">
        <AtelierPageVisualHero
          testId="creator-growth-atelier-visual-hero"
          imageSrc={GROWTH_HERO.src}
          imageAlt={pick(GROWTH_HERO.altKo, GROWTH_HERO.altEn)}
          eyebrow={pick(GROWTH_HERO.eyebrowKo, GROWTH_HERO.eyebrowEn)}
          title={pick(GROWTH_HERO.titleKo, GROWTH_HERO.titleEn)}
          subtitle={pick(GROWTH_HERO.subtitleKo, GROWTH_HERO.subtitleEn)}
          chips={GROWTH_HERO.chips.map((chip) => ({
            label: pick(chip.labelKo, chip.labelEn),
            value: pick(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={pick("판정 원칙 · 동영상·오디오 브리핑", "Evaluation rules, video & audio briefings")}
          disclosureCount={3}
        >
          <p className="m-0 [word-break:keep-all]">
            {pick(
              "표본과 통계적 차이가 충분할 때만 방향성을 판정하며 이 브라우저에 저장돼요. 클릭률 단독 자동 채택 없이 완독·구독 흐름을 함께 비교해요.",
              "Direction is called only once sample size and statistical contrast are sufficient, saved locally without CTR-only auto-selection.",
            )}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {GROWTH_VIDEO_BRIEF ? (
              <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
                <div className="overflow-hidden rounded-lg bg-canvas ring-1 ring-inset ring-line/40">
                  {videoOpen ? (
                    <video
                      data-testid="creator-growth-video-player"
                      controls
                      preload="none"
                      playsInline
                      poster={GROWTH_VIDEO_BRIEF.posterSrc}
                      src={GROWTH_VIDEO_BRIEF.videoSrc}
                      aria-label={pick(GROWTH_VIDEO_BRIEF.titleKo, GROWTH_VIDEO_BRIEF.titleEn)}
                      className="aspect-video w-full object-cover"
                    >
                      <track
                        kind="captions"
                        src="/audio/notebooklm-guides/guide-motion-camera.vtt"
                        srcLang={isKo ? "ko" : "en"}
                        label={pick("동영상 브리핑 자막", "Video briefing captions")}
                        default
                      />
                    </video>
                  ) : (
                    <img
                      src={GROWTH_VIDEO_BRIEF.posterSrc}
                      alt={pick(GROWTH_VIDEO_BRIEF.titleKo, GROWTH_VIDEO_BRIEF.titleEn)}
                      width={768}
                      height={432}
                      loading="lazy"
                      decoding="async"
                      className="aspect-video w-full object-cover"
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg [word-break:keep-all]">
                    {pick(GROWTH_VIDEO_BRIEF.titleKo, GROWTH_VIDEO_BRIEF.titleEn)} ({GROWTH_VIDEO_BRIEF.durationLabel})
                  </span>
                  <button
                    type="button"
                    data-testid="creator-growth-video-toggle"
                    aria-pressed={videoOpen}
                    onClick={() => setVideoOpen((open) => !open)}
                    className={`${MEDIA_TOGGLE_BTN_CLASS} ${
                      videoOpen
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {videoOpen ? <X size={14} aria-hidden="true" /> : <Video size={14} aria-hidden="true" />}
                    <span>{videoOpen ? pick("영상 닫기", "Close video") : pick("동영상 브리핑 재생", "Play video brief")}</span>
                  </button>
                </div>
              </div>
            ) : null}
            {GROWTH_AUDIO_GUIDE ? (
              <div className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-card p-3">
                <div className="overflow-hidden rounded-lg bg-canvas ring-1 ring-inset ring-line/40">
                  <img
                    src={GROWTH_AUDIO_GUIDE.cover}
                    alt={pick(GROWTH_AUDIO_GUIDE.titleKo, GROWTH_AUDIO_GUIDE.titleEn)}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="aspect-video w-full object-cover"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg [word-break:keep-all]">
                    {pick(GROWTH_AUDIO_GUIDE.titleKo, GROWTH_AUDIO_GUIDE.titleEn)}
                  </span>
                  <button
                    type="button"
                    data-testid="creator-growth-audio-toggle"
                    aria-pressed={audioOpen}
                    onClick={() => setAudioOpen((open) => !open)}
                    className={`${MEDIA_TOGGLE_BTN_CLASS} ${
                      audioOpen
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    <Headphones size={14} aria-hidden="true" />
                    <span>{audioOpen ? pick("오디오 닫기", "Close audio") : pick("오디오 가이드 듣기", "Listen to audio guide")}</span>
                  </button>
                </div>
                {audioOpen ? (
                  <audio
                    data-testid="creator-growth-audio-player"
                    controls
                    preload="none"
                    src={GROWTH_AUDIO_GUIDE.src}
                    aria-label={pick(GROWTH_AUDIO_GUIDE.titleKo, GROWTH_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={GROWTH_AUDIO_GUIDE.captionsSrc}
                      srcLang={isKo ? "ko" : "en"}
                      label={pick("오디오 가이드 자막", "Audio guide captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            ) : null}
          </div>
        </AtelierPageVisualHero>
      </div>
    </Container>
  );
}

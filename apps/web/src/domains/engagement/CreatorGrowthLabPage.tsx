import { engagementStatusText } from "./engagement-status-i18n";
import {
  CheckCircle2,
  CirclePause,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  Headphones,
  Play,
  Plus,
  Search,
  Trash2,
  UserPlus,
  UsersRound,
  Video,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";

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
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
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

const METRIC_LABELS: Record<GrowthExperiment["primaryMetric"], string> = {
  "open-rate": "상세 열기율",
  "start-rate": "읽기 시작률",
  "completion-rate": "완독률",
  "subscribe-rate": "구독 전환율",
};

const EVENT_BUTTONS: readonly { event: GrowthMetricEvent; label: string }[] = [
  { event: "impressions", label: "노출" },
  { event: "opens", label: "상세 열기" },
  { event: "starts", label: "읽기 시작" },
  { event: "completes", label: "완독" },
  { event: "subscribes", label: "구독" },
];

const GROWTH_LINKS: readonly (readonly [string, string])[] = [
  ["/studio/analytics", "창작자 애널리틱스"],
  ["/creator/revenue", "수익·정산 대시보드"],
  ["/creator/membership", "멤버십 설정"],
  ["/creator/early-access", "유료 미리보기"],
  ["/showcase/promo", "홍보 영상 만들기"],
  ["/studio/growth-ip", "작가 성장·IP 확장"],
];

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
            <strong className="numeral text-fg">{count.toLocaleString("ko-KR")}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProjectGrowthDashboard({ experiments }: { readonly experiments: readonly GrowthExperiment[] }) {
  const summary = useMemo(() => summarizeGrowthExperiments(experiments), [experiments]);
  const subscribeRate = summary.opens > 0 ? summary.subscribes / summary.opens : 0;
  return (
    <section aria-label="프로젝트 지표 요약">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-fg">프로젝트 지표 요약</h2>
          <p className="mt-1 text-xs leading-5 text-fg-3">
            실험 {summary.experimentCount.toLocaleString("ko-KR")}개 합산
          </p>
        </div>
        <span className="text-xs text-fg-3">집계 데이터만 표시</span>
      </div>
      <dl className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-panel p-4">
          <dt className="flex items-center gap-1.5 text-xs font-bold text-fg-2">
            <Eye size={14} className="text-fg-3" aria-hidden="true" /> 조회
          </dt>
          <dd className="numeral mt-2 text-2xl text-fg">{summary.opens.toLocaleString("ko-KR")}</dd>
          <dd className="mt-1 text-xs leading-5 text-fg-3">
            상세 열기 합계 · 노출 {summary.impressions.toLocaleString("ko-KR")}회 중
          </dd>
        </div>
        <div className="rounded-2xl border border-line bg-panel p-4">
          <dt className="flex items-center gap-1.5 text-xs font-bold text-fg-2">
            <UserPlus size={14} className="text-fg-3" aria-hidden="true" /> 구독
          </dt>
          <dd className="numeral mt-2 text-2xl text-fg">{summary.subscribes.toLocaleString("ko-KR")}</dd>
          <dd className="mt-1 text-xs leading-5 text-fg-3">
            구독 합계 · 상세 열기 대비 {percent(subscribeRate)}
          </dd>
        </div>
      </dl>
    </section>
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
            <span className="rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">{METRIC_LABELS[experiment.primaryMetric]}</span>
          </div>
          <h2 className="mt-3 text-xl font-bold text-fg">{experiment.name}</h2>
          {experiment.hypothesis ? <p className="mt-1 whitespace-pre-line text-sm leading-6 text-fg-2 [word-break:keep-all]">{experiment.hypothesis}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {experiment.status !== "running" ? (
            <button type="button" onClick={() => updateStatus(experiment.id, "running")} className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5" })}><Play size={13} aria-hidden="true" /> 시작</button>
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
        metricLabel={METRIC_LABELS[experiment.primaryMetric]}
      />

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {assessment.results.map((result) => {
          const variant = experiment.variants.find((item) => item.id === result.variantId)!;
          return (
            <section key={result.variantId} className="rounded-2xl border border-line bg-panel p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-bold text-fg">{result.label}</h3>
                <span className="text-xs text-fg-3">노출 {result.sample.toLocaleString("ko-KR")}</span>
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
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">열기율</dt><dd className="mt-1 font-bold text-fg">{percent(result.openRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">시작률</dt><dd className="mt-1 font-bold text-fg">{percent(result.startRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">완독률</dt><dd className="mt-1 font-bold text-fg">{percent(result.completionRate)}</dd></div>
                <div className="rounded-xl bg-card p-3"><dt className="text-fg-3">구독률</dt><dd className="mt-1 font-bold text-fg">{percent(result.subscribeRate)}</dd></div>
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
  const createExperiment = useEngagement((state) => state.createGrowthExperiment);
  const [name, setName] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [minimumSample, setMinimumSample] = useState("100");
  const [primaryMetric, setPrimaryMetric] = useState<GrowthExperiment["primaryMetric"]>("open-rate");
  const [variantA, setVariantA] = useState("A안");
  const [variantB, setVariantB] = useState("B안");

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

  const [formError, setFormError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedA = variantA.trim();
    const trimmedB = variantB.trim();
    const parsedMinSample = Number(minimumSample);
    if (!trimmedName) {
      setFormError("공백을 제외한 실험 이름을 입력해 주세요.");
      return;
    }
    if (!trimmedA || !trimmedB) {
      setFormError("A·B 변형 이름을 모두 입력해 주세요.");
      return;
    }
    if (!Number.isFinite(parsedMinSample) || !Number.isInteger(parsedMinSample) || parsedMinSample < 20 || parsedMinSample > 1_000_000) {
      setFormError("변형별 최소 노출은 20 이상 1,000,000 이하의 정수로 입력해 주세요.");
      return;
    }
    setFormError(null);
    createExperiment({
      projectId,
      name: trimmedName,
      hypothesis: hypothesis.trim(),
      minimumSample: parsedMinSample,
      primaryMetric,
      variantLabels: [trimmedA, trimmedB],
    });
    setName("");
    setHypothesis("");
  };

  return (
    <Container size="wide" className="py-8 sm:py-12">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight [word-break:keep-all] sm:text-4xl">성장 실험과 독자 전환 흐름</h1>
            {linkedProjectId ? (
              <p className="mt-1.5 text-xs text-fg-2">
                작품 <strong className="font-semibold text-fg">{linkedProjectId}</strong>
              </p>
            ) : null}
          </div>
          {experiments.length > 0 ? (
            <button
              type="button"
              data-testid="growth-export-csv"
              onClick={handleExportCsv}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 break-keep" })}
            >
              <FileSpreadsheet size={15} aria-hidden="true" />
              실험 리포트 CSV
            </button>
          ) : null}
        </div>
        <nav aria-label="창작자 성장·수익 바로가기" className="mt-3 flex flex-wrap gap-x-5 text-sm">
          {GROWTH_LINKS.map(([href, label]) => (
            <Link key={href} to={href} className="inline-flex min-h-11 items-center text-fg-2 underline-offset-4 hover:text-fg hover:underline">{label}</Link>
          ))}
        </nav>
      </header>

      <div className="mt-5">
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
          <p className="m-0">
            {pick(
              "표본과 통계적 차이가 충분할 때만 방향성을 판정하며 이 브라우저에 저장돼요. 클릭률 단독 자동 채택 없이 완독·구독 흐름을 함께 비교해요.",
              "Direction is called only once sample size and statistical contrast are sufficient, saved locally without CTR-only auto-selection.",
            )}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {GROWTH_VIDEO_BRIEF ? (
              <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
                <div className="overflow-hidden rounded-lg border border-line bg-canvas">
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
                  <span className="font-semibold text-fg">
                    {pick(GROWTH_VIDEO_BRIEF.titleKo, GROWTH_VIDEO_BRIEF.titleEn)} ({GROWTH_VIDEO_BRIEF.durationLabel})
                  </span>
                  <button
                    type="button"
                    data-testid="creator-growth-video-toggle"
                    aria-pressed={videoOpen}
                    onClick={() => setVideoOpen((open) => !open)}
                    className={`${MEDIA_TOGGLE_BTN_CLASS} ${
                      videoOpen
                        ? "border-accent bg-accent text-on-accent"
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
                <div className="overflow-hidden rounded-lg border border-line bg-canvas">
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
                  <span className="font-semibold text-fg">
                    {pick(GROWTH_AUDIO_GUIDE.titleKo, GROWTH_AUDIO_GUIDE.titleEn)}
                  </span>
                  <button
                    type="button"
                    data-testid="creator-growth-audio-toggle"
                    aria-pressed={audioOpen}
                    onClick={() => setAudioOpen((open) => !open)}
                    className={`${MEDIA_TOGGLE_BTN_CLASS} ${
                      audioOpen
                        ? "border-accent bg-accent text-on-accent"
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

      <SurfaceTelemetryAudioHud
        testId="creator-growth-telemetry-hud"
        title="성장 실험 상태 분포"
        summaryBadge={`전체 ${experiments.length}건 · 표시 ${visibleExperiments.length}건`}
        className="mt-5"
        segments={[
          { id: "running", label: "진행 중", value: experiments.filter((e) => e.status === "running").length, unit: "건", tone: "good" },
          { id: "completed", label: "종료", value: experiments.filter((e) => e.status === "completed").length, unit: "건", tone: "accent" },
          { id: "pending", label: "초안·정지", value: experiments.filter((e) => e.status === "draft" || e.status === "paused").length, unit: "건", tone: "cool" },
        ]}
      />

      <div className="mt-6">
        <ProjectGrowthDashboard experiments={experiments} />
      </div>

      <div className="mt-8">
        <ReaderInsightSimulatorPanel />
      </div>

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
                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-bold transition-colors break-keep",
                    active
                      ? "border-accent bg-accent-soft text-accent"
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
            <input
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

      <div className="mt-6 grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <form onSubmit={submit} className="rounded-3xl border border-line bg-card p-5 xl:sticky xl:top-[var(--site-header-sticky-offset,5rem)] xl:self-start">
          <div className="flex items-center gap-2">
            <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"><FlaskConical size={17} aria-hidden="true" /></span>
            <h2 className="font-bold text-fg">새 실험</h2>
          </div>
          <label className="mt-5 block text-xs font-bold text-fg-2">실험 이름<input required value={name} onChange={(event) => { setName(event.target.value); if (formError) setFormError(null); }} maxLength={120} placeholder="예: 1화 썸네일" className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" /></label>
          <label className="mt-3 block text-xs font-bold text-fg-2">가설<textarea value={hypothesis} onChange={(event) => setHypothesis(event.target.value)} maxLength={500} placeholder="캐릭터 얼굴을 크게 보여주면 상세 열기율이 높아질 것이다." className="mt-1.5 min-h-24 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm leading-6 text-fg" /></label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-bold text-fg-2">A 변형<input required value={variantA} onChange={(event) => { setVariantA(event.target.value); if (formError) setFormError(null); }} maxLength={80} className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" /></label>
            <label className="text-xs font-bold text-fg-2">B 변형<input required value={variantB} onChange={(event) => { setVariantB(event.target.value); if (formError) setFormError(null); }} maxLength={80} className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" /></label>
          </div>
          <label className="mt-3 block text-xs font-bold text-fg-2">주요 지표<select value={primaryMetric} onChange={(event) => setPrimaryMetric(event.target.value as GrowthExperiment["primaryMetric"])} className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg">{Object.entries(METRIC_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="mt-3 block text-xs font-bold text-fg-2">변형별 최소 노출<input type="number" required min="20" max="1000000" step="1" value={minimumSample} onChange={(event) => { setMinimumSample(event.target.value); if (formError) setFormError(null); }} className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" /></label>
          {formError ? <p role="alert" data-testid="growth-form-error" className="mt-3 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-xs font-semibold text-bad [word-break:keep-all]">{formError}</p> : null}
          <button type="submit" className={buttonClass({ className: "mt-5 min-h-11 w-full gap-1.5" })}><Plus size={15} aria-hidden="true" /> 실험 만들기</button>
        </form>

        <div className="space-y-5">
          {!hydrated ? (
            <p role="status" className="text-sm text-fg-2">{engagementStatusText("engagement.status.growthLab.loading", "성장 실험을 불러오는 중이에요…")}</p>
          ) : experiments.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line bg-card/50 p-12 text-center">
              <FlaskConical className="mx-auto size-11 text-fg-3" aria-hidden="true" />
              <h2 className="mt-4 text-lg font-bold text-fg">{engagementStatusText("engagement.status.growthLab.emptyTitle", "아직 성장 실험이 없어요")}</h2>
              <p className="mt-2 text-sm text-fg-3">왼쪽에서 비교할 두 변형과 최소 표본을 정해 시작하세요.</p>
            </div>
          ) : visibleExperiments.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line bg-card/50 p-10 text-center">
              <p className="text-base font-bold text-fg">선택한 상태·검색어와 일치하는 실험이 없어요</p>
              <button
                type="button"
                data-testid="growth-filter-reset"
                onClick={() => syncFilterParams({ status: "all", q: "" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
              >
                필터 초기화
              </button>
            </div>
          ) : visibleExperiments.map((experiment) => <ExperimentCard key={experiment.id} experiment={experiment} />)}
        </div>
      </div>
    </Container>
  );
}

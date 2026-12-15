import { BarChart3, CalendarClock, CheckCircle2, FileCheck2, ShieldCheck } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioPublicationAnalyticsDestinationSummary, StudioPublicationAnalyticsTimelinePoint } from "../../workspace/publication-analytics";
import type { StudioPublicationPreflightIssue, StudioPublicationPreflightResult } from "../../workspace/publication-preflight";
import type { StudioReleaseSchedule, StudioReleaseStatus } from "../../workspace/release-schedule";

type GateTone = "pass" | "warn" | "error";

function preflightGateKey(issue: StudioPublicationPreflightIssue): "spec" | "font" | "balloon" | "rights" {
  const hay = `${issue.code} ${issue.path} ${issue.message}`.toLowerCase();
  if (/font|typography|alt_text|폰트|서체/.test(hay)) return "font";
  if (/episode_qc|bubble|balloon|lettering|dialogue|speech|말풍선|대사|식자/.test(hay)) return "balloon";
  if (/rightsbom|non_commercial|rental_expired|rights_attribution|assistance_disclosure|community\./.test(hay)) return "rights";
  return "spec";
}

function gateToneColor(tone: GateTone): string {
  return tone === "error" ? "var(--color-bad)" : tone === "warn" ? "var(--color-warn)" : "var(--color-good)";
}

export function PublishingPreflightVisualStrip({ preflight, hasRightsBom }: {
  readonly preflight: StudioPublicationPreflightResult;
  readonly hasRightsBom: boolean;
}) {
  const gates = ([["spec", "규격"], ["font", "폰트"], ["balloon", "말풍선"], ["rights", "권리BOM"]] as const).map(([key, label]) => {
    const matched = preflight.issues.filter((issue) => preflightGateKey(issue) === key);
    const errors = matched.filter((i) => i.severity === "error").length;
    const warns = matched.filter((i) => i.severity === "warning").length;
    const tone: GateTone = errors > 0 ? "error" : warns > 0 ? "warn" : "pass";
    return { key, label, errors, warns, tone };
  });
  return (
    <div className="mt-2.5 rounded-xl border border-line bg-card/65 p-2.5" data-preflight-visual-strip="true">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg"><FileCheck2 size={13} className="text-accent" aria-hidden />출고 4대 사전 게이트</span>
        <span className="tabular-nums text-fg-3">{hasRightsBom ? "권리BOM 연결됨" : "기본 권리 점검"}</span>
      </div>
      <svg role="img" aria-label={`사전검사 게이트: ${gates.map((g) => `${g.label} ${g.tone === "error" ? `오류 ${g.errors}` : g.tone === "warn" ? `경고 ${g.warns}` : "통과"}`).join(", ")}`} viewBox="0 0 420 56" className="h-14 w-full">
        <line x1={48} y1={18} x2={372} y2={18} stroke="var(--color-line)" strokeWidth={2} strokeDasharray="3 3" />
        {gates.map((gate, idx) => {
          const cx = 52 + idx * 105;
          const color = gateToneColor(gate.tone);
          const countText = gate.errors > 0 ? `오류 ${gate.errors}` : gate.warns > 0 ? `경고 ${gate.warns}` : "통과";
          return (
            <g key={gate.key}>
              <rect x={cx - 44} y={4} width={88} height={46} rx={10} fill="var(--color-panel)" stroke={color} strokeOpacity={0.5} strokeWidth={1.25} />
              <circle cx={cx - 24} cy={19} r={6} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={1.5} />
              {gate.tone === "pass" && <path d={`M${cx - 27} 19 l2 2 l4 -4`} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />}
              {gate.tone === "warn" && <line x1={cx - 24} y1={16} x2={cx - 24} y2={22} stroke={color} strokeWidth={1.8} strokeLinecap="round" />}
              {gate.tone === "error" && <path d={`M${cx - 26.5} 16.5 l5 5 M${cx - 21.5} 16.5 l-5 5`} stroke={color} strokeWidth={1.6} strokeLinecap="round" />}
              <text x={cx - 12} y={23} fontSize={11} fontWeight={700} fill="var(--color-fg)">{gate.label}</text>
              <text x={cx} y={41} textAnchor="middle" fontSize={10} fontWeight={600} fill={color}>{countText}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function PublicationOperationsHeaderStrip() {
  return (
    <div className="mx-4 mt-2.5 flex items-center gap-3 rounded-xl border border-line bg-card/70 p-2 sm:mx-5" data-pubops-header-strip="true">
      <img src="/brand/workflow-20260928/publish-640.webp" alt="로컬 릴리스 일정과 성과 대조 작업 흐름" loading="lazy" decoding="async" className="h-11 w-20 shrink-0 rounded-lg border border-line object-cover" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-semibold text-fg">일정 캘린더 · 성과 대조 통합 기록</p>
        <p className="mt-0.5 truncate text-fg-3">현지 시간대 검증(.ics)과 로컬 CSV/수동 지표를 한 장표에서 비교해요.</p>
      </div>
      <span className="hidden shrink-0 items-center gap-1 rounded-full border border-good/35 bg-good/10 px-2.5 py-1 text-xs font-semibold text-good sm:inline-flex">
        <ShieldCheck size={12} aria-hidden /> 기기 내 보존
      </span>
    </div>
  );
}

const STATUS_META: readonly { key: StudioReleaseStatus; label: string; color: string }[] = [
  { key: "draft", label: "초안", color: "var(--color-fg-3)" },
  { key: "review", label: "검토", color: "var(--color-cool)" },
  { key: "ready", label: "준비", color: "var(--color-accent)" },
  { key: "scheduled", label: "예약", color: "var(--color-warn)" },
  { key: "published", label: "완료", color: "var(--color-good)" },
];

export function PublicationScheduleTimelineVisual({ schedule }: { readonly schedule: StudioReleaseSchedule }) {
  if (schedule.items.length === 0) return null;
  const total = schedule.items.length;
  const barWidth = 428;
  const counts = STATUS_META.map((meta) => ({ ...meta, count: schedule.items.filter((item) => item.status === meta.key).length }));
  const bars = counts.reduce<Array<{ key: StudioReleaseStatus; x: number; width: number; color: string }>>((acc, seg) => {
    if (seg.count === 0) return acc;
    const prevEnd = acc.length > 0 ? acc[acc.length - 1]!.x + acc[acc.length - 1]!.width : 16;
    const width = Math.min(Math.max(8, (seg.count / total) * barWidth), 444 - prevEnd);
    return [...acc, { key: seg.key, x: prevEnd, width, color: seg.color }];
  }, []);
  return (
    <div className="mt-3 rounded-xl border border-line bg-card/55 p-3" data-pubops-schedule-visual="true">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg"><CalendarClock size={13} className="text-accent" aria-hidden /> 일정 단계 분포</span>
        <span className="tabular-nums text-fg-3">총 {total}건</span>
      </div>
      <svg role="img" aria-label={`릴리스 일정 단계 분포: ${counts.map((c) => `${c.label} ${c.count}건`).join(", ")}`} viewBox="0 0 460 44" className="h-11 w-full">
        <rect x={16} y={6} width={barWidth} height={10} rx={5} fill="var(--color-panel)" stroke="var(--color-line)" strokeWidth={1} />
        {bars.map((bar) => <rect key={bar.key} x={bar.x} y={6} width={bar.width} height={10} rx={3} fill={bar.color} fillOpacity={0.85} />)}
        {counts.map((segment, idx) => (
          <g key={segment.key}>
            <circle cx={22 + idx * 88} cy={32} r={4} fill={segment.color} />
            <text x={30 + idx * 88} y={36} fontSize={10} fontWeight={600} fill="var(--color-fg-2)">{segment.label} {segment.count}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function PublicationAnalyticsChartVisual({ timeline, byDestination }: {
  readonly timeline: readonly StudioPublicationAnalyticsTimelinePoint[];
  readonly byDestination: readonly StudioPublicationAnalyticsDestinationSummary[];
}) {
  if (timeline.length === 0 && byDestination.length === 0) return null;
  const points = timeline.slice(-14);
  const maxViews = Math.max(1, ...points.map((point) => point.totals.views));
  const step = points.length > 0 ? 416 / points.length : 416;
  return (
    <div className="mt-3 rounded-xl border border-line bg-card/55 p-3" data-pubops-analytics-chart="true">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg"><BarChart3 size={13} className="text-accent" aria-hidden /> 조회·반응 추이 막대 차트</span>
        <span className="tabular-nums text-fg-3">{points.length > 0 ? `${points[0]!.date} ~ ${points[points.length - 1]!.date}` : "게시처 합계"}</span>
      </div>
      {points.length > 0 && (
        <svg role="img" aria-label={`최근 ${points.length}일 조회 추이 막대 그래프`} viewBox="0 0 460 88" className="h-22 w-full">
          <line x1={20} y1={72} x2={440} y2={72} stroke="var(--color-line)" strokeWidth={1} />
          <line x1={20} y1={38} x2={440} y2={38} stroke="var(--color-line)" strokeDasharray="3 3" strokeWidth={0.8} />
          {points.map((point, idx) => {
            const barW = Math.max(6, Math.min(22, step * 0.62));
            const x = 24 + idx * step + (step - barW) / 2;
            const h = Math.max(4, Math.round((point.totals.views / maxViews) * 58));
            const engageH = Math.max(2, Math.round(((point.totals.likes + point.totals.comments) / maxViews) * 58));
            return (
              <g key={point.date}>
                <rect x={x} y={72 - h} width={barW} height={h} rx={3} fill="var(--color-accent)" fillOpacity={0.78} />
                <rect x={x + barW * 0.2} y={72 - Math.min(h, engageH)} width={barW * 0.6} height={Math.min(h, engageH)} rx={2} fill="var(--color-cool)" fillOpacity={0.9} />
              </g>
            );
          })}
          <text x={22} y={84} fontSize={9} fill="var(--color-fg-3)">{points[0]?.date}</text>
          <text x={438} y={84} textAnchor="end" fontSize={9} fill="var(--color-fg-3)">{points[points.length - 1]?.date}</text>
        </svg>
      )}
    </div>
  );
}

const PIPELINE_STEPS: readonly { id: "export" | "delivery" | "share" | "production"; ko: string; en: string }[] = [
  { id: "export", ko: "승인본 저장", en: "Export ZIP" },
  { id: "delivery", ko: "공식 전달", en: "Deliver" },
  { id: "share", ko: "고정 공유", en: "Pinned share" },
  { id: "production", ko: "제작 연결", en: "Production" },
];

export function ReviewDeliveryPipelineStrip({ stage }: { readonly stage: "export" | "delivery" | "share" | "production" }) {
  const bt = useBilingual("PublishAndReviewVisualCards");
  const activeIdx = PIPELINE_STEPS.findIndex((s) => s.id === stage);
  return (
    <div className="rounded-xl border border-line bg-panel/75 p-2.5" data-review-delivery-pipeline={stage}>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-1.5">
          <img src="/brand/workflow-20260928/review-640.webp" alt={bt("검수 흐름 미리보기", "Review workflow preview")} loading="lazy" decoding="async" className="h-9 w-14 rounded-md border border-line object-cover" />
          <img src="/brand/workflow-20260928/rights-640.webp" alt={bt("권리·무결성 확인", "Rights and integrity check")} loading="lazy" decoding="async" className="h-9 w-14 rounded-md border border-line object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <CheckCircle2 size={13} className="text-good" aria-hidden />
            {bt("승인본 보관·전달·제작 연결 파이프라인", "Approved archive, delivery & production pipeline")}
          </p>
          <svg role="img" aria-label={bt("검수 전달 단계", "Review delivery stages")} viewBox="0 0 400 32" className="mt-1 h-8 w-full">
            <line x1={38} y1={14} x2={362} y2={14} stroke="var(--color-line)" strokeWidth={1.5} />
            {PIPELINE_STEPS.map((step, idx) => {
              const cx = 44 + idx * 104;
              const isCurrent = idx === activeIdx;
              const isPast = idx < activeIdx;
              const color = isCurrent ? "var(--color-accent)" : isPast ? "var(--color-good)" : "var(--color-fg-3)";
              return (
                <g key={step.id}>
                  <circle cx={cx} cy={14} r={isCurrent ? 6.5 : 5} fill={isCurrent || isPast ? color : "var(--color-card)"} fillOpacity={isCurrent ? 0.25 : 0.2} stroke={color} strokeWidth={1.5} />
                  <text x={cx} y={29} textAnchor="middle" fontSize={9.5} fontWeight={isCurrent ? 700 : 500} fill={isCurrent ? "var(--color-fg)" : "var(--color-fg-2)"}>{bt(step.ko, step.en)}</text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}

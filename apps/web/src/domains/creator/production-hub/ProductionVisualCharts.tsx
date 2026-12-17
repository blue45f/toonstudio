import { Building, Globe, KeyRound, ShieldCheck } from "lucide-react";
import { hubText } from "./production-hub-text";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

export interface RoleMatrixRow {
  readonly label: string;
  readonly view: boolean;
  readonly edit: boolean;
  readonly review: boolean;
  readonly publish: boolean;
}

export function RolePermissionMatrixVisual({ rows }: { readonly rows: readonly RoleMatrixRow[] }) {
  const visible = rows.slice(0, 6);
  return (
    <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-3">
        <img
          src="/brand/workflow-20260928/collaborate-640.webp"
          alt={hubText("제작 팀 역할 협업 안내 이미지")}
          loading="lazy"
          decoding="async"
          className="h-14 w-24 shrink-0 rounded-lg border border-line object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-fg">{hubText("역할별 권한 매트릭스 (조회 · 편집 · 검수 · 배포)")}</p>
          <p className="mt-0.5 text-xs text-fg-2">{hubText("배정된 역할의 허용 권한 범위를 한눈에 대조해요.")}</p>
        </div>
      </div>
      {visible.length > 0 ? (
        <div className="grid gap-1.5 text-xs">
          {visible.map((row, idx) => (
            <div key={`${row.label}-${idx}`} className="grid grid-cols-[1fr_repeat(4,auto)] items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5">
              <span className="truncate font-medium text-fg">{row.label}</span>
              {([["조회", row.view], ["편집", row.edit], ["검수", row.review], ["배포", row.publish]] as const).map(([cap, active]) => (
                <span key={cap} className="inline-flex items-center gap-1 text-fg-2">
                  <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true">
                    <circle cx={5} cy={5} r={4} fill={active ? "var(--color-good)" : "var(--color-line-strong)"} fillOpacity={active ? 0.9 : 0.35} />
                  </svg>{cap}
                </span>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function WorldviewHierarchyDiagram({
  worldviewCount, sharedItemCount, linkedWorkCount, activeTitle,
}: { readonly worldviewCount: number; readonly sharedItemCount: number; readonly linkedWorkCount: number; readonly activeTitle?: string }) {
  const nodes = [
    { x: 6, label: `조직 세계관 ${worldviewCount}`, color: "var(--color-accent)" },
    { x: 146, label: `공유 자료집 ${sharedItemCount}`, color: "var(--color-cool)" },
    { x: 286, label: `작품 연결 ${linkedWorkCount}`, color: "var(--color-good)" },
  ];
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="mb-2 text-xs font-semibold text-fg">
        {formatI18nTemplate(hubText("조직 세계관 → 공유 자료집 → 팀 작업실 · 작품 연결{v0}"), { v0: activeTitle ? ` (${activeTitle})` : "" })}
      </p>
      <svg viewBox="0 0 420 58" className="h-14 w-full" aria-hidden="true">
        {nodes.map((node, idx) => (
          <g key={node.label}>
            <rect x={node.x} y={8} width={126} height={42} rx={8} fill="var(--color-card)" stroke={node.color} strokeWidth={1.4} />
            <text x={node.x + 63} y={33} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-fg)">{node.label}</text>
            {idx < 2 ? <line x1={node.x + 126} y1={29} x2={node.x + 140} y2={29} stroke="var(--color-line-strong)" strokeWidth={1.8} /> : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function SsoAuthFlowDiagram({
  protocol, providerCount, linkedMemberCount,
}: { readonly protocol: "oidc" | "saml"; readonly providerCount: number; readonly linkedMemberCount: number }) {
  const steps = [
    { x: 6, label: "회사 계정 로그인", stroke: "var(--color-cool)" },
    { x: 148, label: protocol === "saml" ? "SAML IdP 서명 검증" : "OIDC 토큰 발급", stroke: "var(--color-accent)" },
    { x: 290, label: "조직 권한·도메인 매핑", stroke: "var(--color-good)" },
  ];
  return (
    <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <ShieldCheck className="size-3.5 text-good" aria-hidden="true" />{formatI18nTemplate(hubText("통합 인증(SSO) 연동 흐름 ({v0})"), { v0: protocol.toUpperCase() })}
        </span>
        <span className="inline-flex items-center gap-2 text-fg-2 tabular-nums">
          <span className="inline-flex items-center gap-1"><Globe className="size-3 text-cool" aria-hidden="true" />{formatI18nTemplate(hubText("제공자 {v0}"), { v0: providerCount })}</span>
          <span className="inline-flex items-center gap-1"><Building className="size-3 text-accent" aria-hidden="true" />{formatI18nTemplate(hubText("연결 구성원 {v0}명"), { v0: linkedMemberCount })}</span>
        </span>
      </div>
      <svg viewBox="0 0 420 48" className="h-12 w-full" aria-hidden="true">
        {steps.map((step, idx) => (
          <g key={step.label}>
            <rect x={step.x} y={6} width={124} height={36} rx={7} fill="var(--color-card)" stroke={step.stroke} strokeWidth={1.3} />
            <text x={step.x + 62} y={28} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="var(--color-fg)">{step.label}</text>
            {idx < 2 ? <line x1={step.x + 124} y1={24} x2={step.x + 142} y2={24} stroke="var(--color-line-strong)" strokeWidth={1.5} /> : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function CorporateSpendBreakdownBar({
  teamAmount, confirmedAmount, pendingAmount, overdueAmount,
}: { readonly teamAmount: number; readonly confirmedAmount: number; readonly pendingAmount: number; readonly overdueAmount: number }) {
  const total = Math.max(1, teamAmount + confirmedAmount + pendingAmount + overdueAmount);
  const segs = [
    { label: "팀 청구", val: teamAmount, color: "var(--color-cool)" },
    { label: "법인 확인", val: confirmedAmount, color: "var(--color-good)" },
    { label: "확인 대기", val: pendingAmount, color: "var(--color-warn)" },
    { label: "연체", val: overdueAmount, color: "var(--color-bad)" },
  ];
  const stacked = segs.reduce<{ x: number; w: number; label: string; color: string }[]>((acc, seg) => {
    const prevEnd = acc.length > 0 ? acc[acc.length - 1]!.x + acc[acc.length - 1]!.w : 0;
    const w = (seg.val / total) * 320;
    return [...acc, { x: prevEnd, w, label: seg.label, color: seg.color }];
  }, []);
  return (
    <div className="mb-3 space-y-1.5 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold text-fg"><KeyRound className="size-3.5 text-accent" aria-hidden="true" />{hubText("정산 구성 비중")}</span>
        <div className="flex flex-wrap gap-2 text-fg-2">
          {segs.map((s) => <span key={s.label}>{s.label} {Math.round((s.val / total) * 100)}%</span>)}
        </div>
      </div>
      <svg viewBox="0 0 320 12" className="h-3 w-full overflow-hidden rounded-full bg-card" aria-hidden="true">
        {stacked.map((s) => (s.w > 0 ? <rect key={s.label} x={s.x} y={0} width={s.w} height={12} fill={s.color} fillOpacity={0.85} /> : null))}
      </svg>
    </div>
  );
}

export function QuotationLifecycleStepper({
  draftCount, issuedCount, acceptedCount, convertedCount,
}: { readonly draftCount: number; readonly issuedCount: number; readonly acceptedCount: number; readonly convertedCount: number }) {
  const stages = [
    { label: `초안 (${draftCount})`, color: "var(--color-line-strong)", active: draftCount > 0 },
    { label: `견적 발행 (${issuedCount})`, color: "var(--color-cool)", active: issuedCount > 0 },
    { label: `승인 (${acceptedCount})`, color: "var(--color-accent)", active: acceptedCount > 0 },
    { label: `계약/청구 전환 (${convertedCount})`, color: "var(--color-good)", active: convertedCount > 0 },
  ];
  return (
    <svg viewBox="0 0 420 44" className="h-11 w-full rounded-xl border border-line bg-panel px-2" aria-hidden="true">
      {stages.map((st, idx) => (
        <g key={st.label}>
          <rect x={6 + idx * 103} y={8} width={95} height={28} rx={6} fill="var(--color-card)" stroke={st.active ? st.color : "var(--color-line)"} strokeWidth={st.active ? 1.5 : 1} />
          <text x={53 + idx * 103} y={26} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--color-fg)">{st.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function RiskSeverityHeatmapSvg({ risks }: { readonly risks: readonly { readonly probability: number; readonly impact: number }[] }) {
  const quads = [
    { label: "높음", count: risks.filter((r) => r.probability <= 3 && r.impact >= 4).length, x: 4, y: 4, color: "var(--color-warn)" },
    { label: "긴급", count: risks.filter((r) => r.probability >= 4 && r.impact >= 4).length, x: 112, y: 4, color: "var(--color-bad)" },
    { label: "관찰", count: risks.filter((r) => r.probability <= 3 && r.impact <= 3).length, x: 4, y: 44, color: "var(--color-good)" },
    { label: "주의", count: risks.filter((r) => r.probability >= 4 && r.impact <= 3).length, x: 112, y: 44, color: "var(--color-cool)" },
  ];
  return (
    <svg viewBox="0 0 220 84" className="h-20 w-52 shrink-0 rounded-xl border border-line bg-panel" aria-hidden="true">
      {quads.map((q) => (
        <g key={q.label}>
          <rect x={q.x} y={q.y} width={104} height={36} rx={6} fill={q.color} fillOpacity={q.count > 0 ? 0.2 : 0.06} stroke={q.color} strokeOpacity={0.55} />
          <text x={q.x + 10} y={q.y + 22} fontSize={10.5} fontWeight={600} fill="var(--color-fg)">{formatI18nTemplate(hubText("{v0}  {v1}건"), { v0: q.label, v1: q.count })}</text>
        </g>
      ))}
    </svg>
  );
}

export function ScheduleCapacityTimelineSvg({
  items,
}: { readonly items: readonly { readonly label: string; readonly startRatio: number; readonly spanRatio: number; readonly tone: "accent" | "good" | "warn" | "bad" }[] }) {
  const rows = items.slice(0, 4);
  if (rows.length === 0) return null;
  return (
    <svg viewBox="0 0 360 56" className="h-14 w-full rounded-xl border border-line bg-panel" aria-hidden="true">
      {rows.map((item, idx) => {
        const y = 6 + idx * 12;
        const barX = 112 + Math.min(0.9, Math.max(0, item.startRatio)) * 236;
        const barW = Math.max(14, Math.min(240 - (barX - 112), item.spanRatio * 236));
        const tone = item.tone === "bad" ? "var(--color-bad)" : item.tone === "warn" ? "var(--color-warn)" : item.tone === "good" ? "var(--color-good)" : "var(--color-accent)";
        return (
          <g key={`${item.label}-${idx}`}>
            <text x={10} y={y + 8} fontSize={9.5} fill="var(--color-fg-2)">{item.label.slice(0, 14)}</text>
            <rect x={112} y={y + 1} width={238} height={7} rx={3.5} fill="var(--color-card)" />
            <rect x={barX} y={y + 1} width={barW} height={7} rx={3.5} fill={tone} fillOpacity={0.85} />
          </g>
        );
      })}
    </svg>
  );
}

export function PriorityLaneStripSvg({
  lanes,
}: { readonly lanes: readonly { readonly label: string; readonly count: number; readonly tone: "bad" | "warn" | "good" | "cool" }[] }) {
  const total = Math.max(1, lanes.reduce((sum, lane) => sum + lane.count, 0));
  const stacked = lanes.reduce<{ x: number; w: number; label: string; tone: string }[]>((acc, lane) => {
    const prevEnd = acc.length > 0 ? acc[acc.length - 1]!.x + acc[acc.length - 1]!.w : 0;
    return [...acc, { x: prevEnd, w: (lane.count / total) * 320, label: lane.label, tone: lane.tone }];
  }, []);
  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-panel p-2.5">
      <div className="flex flex-wrap gap-3 text-xs text-fg-2 tabular-nums">
        {lanes.map((lane) => <span key={lane.label}>{lane.label} {lane.count}</span>)}
      </div>
      <svg viewBox="0 0 320 10" className="h-2.5 w-full overflow-hidden rounded-full bg-card" aria-hidden="true">
        {stacked.map((lane) => (lane.w > 0 ? <rect key={lane.label} x={lane.x} y={0} width={lane.w} height={10} fill={`var(--color-${lane.tone})`} fillOpacity={0.88} /> : null))}
      </svg>
    </div>
  );
}

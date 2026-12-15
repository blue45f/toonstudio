import { Activity, Compass, LayoutGrid } from "lucide-react";
import type { StudioDiagnosticsReport } from "../workspace/device-diagnostics";

type WorkspaceZone = "rail" | "canvas" | "inspector" | "bottom";

function inferWorkspaceZone(toolCommandId?: string | null, highlightZone?: WorkspaceZone): WorkspaceZone {
  if (highlightZone) return highlightZone;
  const id = (toolCommandId ?? "").toLowerCase();
  if (/layer|adjust|filter|color|inspector|material|vrm|bg3d|camera/.test(id)) return "inspector";
  if (/timeline|export|page|save|anim/.test(id)) return "bottom";
  if (/pan|zoom|hand|crop|canvas/.test(id)) return "canvas";
  if (id) return "rail";
  return "canvas";
}

export function StudioWorkspaceMiniMapCard({
  highlightZone,
  toolCommandId,
  compact = false,
  locale = "ko",
}: {
  readonly highlightZone?: WorkspaceZone;
  readonly toolCommandId?: string | null;
  readonly compact?: boolean;
  readonly locale?: string;
}) {
  const ko = locale.toLocaleLowerCase().startsWith("ko");
  const active = inferWorkspaceZone(toolCommandId, highlightZone);
  const fillFor = (zone: WorkspaceZone) => (active === zone ? "var(--color-accent)" : "var(--color-panel)");
  const strokeFor = (zone: WorkspaceZone) => (active === zone ? "var(--color-accent)" : "var(--color-line)");
  const opacityFor = (zone: WorkspaceZone) => (active === zone ? 0.24 : 0.9);
  const textFor = (zone: WorkspaceZone) => (active === zone ? "var(--color-fg)" : "var(--color-fg-2)");

  return (
    <div className="rounded-lg border border-line bg-card/75 p-2.5" data-workspace-minimap={active}>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <LayoutGrid size={13} className="text-accent" aria-hidden />
          {ko ? "작업화면 영역 안내" : "Workspace mini-map"}
        </span>
        <span className="text-fg-3">
          {ko ? "툴레일 · 캔버스 · 인스펙터 · 하단" : "Rail · Canvas · Inspector · Bottom"}
        </span>
      </div>
      <svg
        role="img"
        aria-label={ko ? "스튜디오 작업영역 미니맵: 툴레일, 캔버스, 인스펙터, 하단 컨트롤 위치" : "Studio workspace mini-map showing tool rail, canvas, inspector, and bottom controls"}
        viewBox="0 0 360 112"
        className={compact ? "h-20 w-full" : "h-24 w-full"}
      >
        <rect x={6} y={4} width={348} height={16} rx={4} fill="var(--color-raised)" stroke="var(--color-line)" strokeWidth={1} />
        <text x={180} y={15} textAnchor="middle" fontSize={8.5} fontWeight={600} fill="var(--color-fg-3)">
          {ko ? "상단 메뉴 · 빠른 저장 · 실행" : "Top bar · Save · Actions"}
        </text>
        <rect x={6} y={24} width={58} height={64} rx={5} fill={fillFor("rail")} fillOpacity={opacityFor("rail")} stroke={strokeFor("rail")} strokeWidth={active === "rail" ? 1.6 : 1} />
        <text x={35} y={59} textAnchor="middle" fontSize={10} fontWeight={700} fill={textFor("rail")}>{ko ? "툴레일" : "Rail"}</text>
        <rect x={70} y={24} width={206} height={64} rx={6} fill={fillFor("canvas")} fillOpacity={opacityFor("canvas")} stroke={strokeFor("canvas")} strokeWidth={active === "canvas" ? 1.6 : 1} />
        <rect x={92} y={34} width={162} height={44} rx={3} fill="none" stroke="var(--color-line)" strokeDasharray="3 3" strokeWidth={0.9} />
        <text x={173} y={59} textAnchor="middle" fontSize={11} fontWeight={700} fill={textFor("canvas")}>{ko ? "캔버스" : "Canvas"}</text>
        <rect x={282} y={24} width={72} height={64} rx={5} fill={fillFor("inspector")} fillOpacity={opacityFor("inspector")} stroke={strokeFor("inspector")} strokeWidth={active === "inspector" ? 1.6 : 1} />
        <text x={318} y={59} textAnchor="middle" fontSize={10} fontWeight={700} fill={textFor("inspector")}>{ko ? "인스펙터" : "Inspector"}</text>
        <rect x={6} y={92} width={348} height={16} rx={4} fill={fillFor("bottom")} fillOpacity={opacityFor("bottom")} stroke={strokeFor("bottom")} strokeWidth={active === "bottom" ? 1.6 : 1} />
        <text x={180} y={103} textAnchor="middle" fontSize={9} fontWeight={700} fill={textFor("bottom")}>{ko ? "하단 컨트롤 · 타임라인 / 페이지" : "Bottom controls · Timeline / Pages"}</text>
      </svg>
    </div>
  );
}

export function HelpStarterVisualBanner({
  compact = false,
  locale = "ko",
}: {
  readonly compact?: boolean;
  readonly locale?: string;
}) {
  const ko = locale.toLocaleLowerCase().startsWith("ko");
  return (
    <div className={compact ? "grid grid-cols-2 gap-2" : "grid gap-2 sm:grid-cols-2"} data-help-starter-visuals="true">
      <div className="flex items-center gap-2.5 rounded-lg border border-line bg-card/80 p-2">
        <img
          src="/images/hero-studio.webp"
          alt={ko ? "스튜디오 작업실 화면" : "Studio workspace overview"}
          loading="lazy"
          decoding="async"
          className={compact ? "h-10 w-14 shrink-0 rounded-md border border-line object-cover" : "h-14 w-24 shrink-0 rounded-lg border border-line object-cover"}
        />
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1 text-xs font-bold text-fg">
            <Compass size={12} className="text-accent" aria-hidden />
            {ko ? "작업실 둘러보기" : "Studio overview"}
          </p>
          <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-fg-3">
            {ko ? "도구 선택부터 컷 배치까지 한눈에 익혀요." : "Explore tools, layers, and page flow."}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2.5 rounded-lg border border-line bg-card/80 p-2">
        <img
          src="/brand/workflow-20260928/create-640.webp"
          alt={ko ? "작화 시작 가이드" : "Drawing start guide"}
          loading="lazy"
          decoding="async"
          className={compact ? "h-10 w-14 shrink-0 rounded-md border border-line object-cover" : "h-14 w-24 shrink-0 rounded-lg border border-line object-cover"}
        />
        <div className="min-w-0">
          <p className="text-xs font-bold text-fg">{ko ? "첫 컷 제작 흐름" : "First episode flow"}</p>
          <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-fg-3">
            {ko ? "스케치·채색·말풍선·저장을 차례로 연결해요." : "Connect sketch, color, lettering, and save."}
          </p>
        </div>
      </div>
    </div>
  );
}

export function DiagnosticsProbeGaugeCard({
  report,
  locale = "ko",
}: {
  readonly report: StudioDiagnosticsReport;
  readonly locale?: string;
}) {
  const ko = locale.toLocaleLowerCase().startsWith("ko");
  const total = Math.max(1, report.measuredCount + report.unmeasuredCount);
  const ratio = report.measuredCount / total;
  const pct = Math.round(ratio * 100);
  const arcLen = Math.PI * 52;
  const dashOffset = arcLen * (1 - ratio);
  const gaugeColor = ratio >= 0.75 ? "var(--color-good)" : "var(--color-warn)";

  return (
    <div className="rounded-xl border border-line bg-card p-3" data-diagnostics-probe-gauge="true">
      <div className="flex flex-wrap items-center gap-4">
        <svg role="img" aria-label={ko ? `진단 실측률 ${pct}%` : `Diagnostic measurement rate ${pct}%`} viewBox="0 0 132 82" className="h-20 w-32 shrink-0">
          <path d="M 14 70 A 52 52 0 0 1 118 70" fill="none" stroke="var(--color-line)" strokeWidth={10} strokeLinecap="round" />
          <path
            d="M 14 70 A 52 52 0 0 1 118 70"
            fill="none"
            stroke={gaugeColor}
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
          />
          <text x={66} y={56} textAnchor="middle" fontSize={18} fontWeight={700} fill="var(--color-fg)">{pct}%</text>
          <text x={66} y={71} textAnchor="middle" fontSize={9.5} fill="var(--color-fg-3)">{ko ? "실측 비율" : "Measured"}</text>
        </svg>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Activity size={13} className="text-accent" aria-hidden />
            {ko ? "항목별 실측 프로브 상태" : "Probe coverage by group"}
          </p>
          <div className="space-y-1">
            {report.groups.slice(0, 5).map((group) => {
              const measured = group.fields.filter((f) => f.measured).length;
              const groupTotal = Math.max(1, group.fields.length);
              return (
                <div key={group.id} className="flex items-center gap-2 text-xs">
                  <span className="w-24 shrink-0 truncate text-fg-2">{group.label}</span>
                  <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-panel">
                    <div className="h-full rounded-full bg-good" style={{ width: `${Math.round((measured / groupTotal) * 100)}%` }} />
                  </div>
                  <span className="w-10 shrink-0 text-right tabular-nums text-fg-3">{measured}/{group.fields.length}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

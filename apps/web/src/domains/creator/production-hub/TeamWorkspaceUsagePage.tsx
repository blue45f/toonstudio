import "./production-hub-i18n";
import "../studio-shell/creator-workflow-surfaces.css";
import { Download, Link2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type {
  TeamWorkspaceDetail,
  TeamWorkspaceRole,
  WorkspaceUsageResponse,
} from "@toonstudio/contracts/production-workspace";
import { useApp } from "@/shared/lib/store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { copyText } from "@/shared/lib/copy-text";
import { getTeamUsage, getTeamWorkspace } from "./team-workspace-api";
import {
  buildTeamWorkspaceUsageCsv,
  downloadTeamUsageCsv,
  parseUsageGaugeScopeParam,
  type UsageGaugeScope,
} from "./team-workspace-usage-csv";
import { getCurrentUiLocale, formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

const ROLE_LABELS: Record<TeamWorkspaceRole, { ko: string; en: string }> = {
  owner: { ko: "소유자", en: "Owner" },
  admin: { ko: "관리자", en: "Admin" },
  member: { ko: "구성원", en: "Member" },
  guest: { ko: "게스트", en: "Guest" },
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="creator-workflow-panel rounded-2xl border border-line bg-card p-5"><h2 className="mb-4 text-lg font-bold">{title}</h2>{children}</section>;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${Math.round((bytes / 1024 ** 3) * 10) / 10}GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${bytes}B`;
}

interface GaugeSpec {
  readonly key: string;
  readonly label: string;
  readonly current: number;
  readonly limit: number;
  readonly detail: string;
  readonly emptyNote?: string;
}

function UsageGauge({ gauge }: { gauge: GaugeSpec }) {
  const t = useT();
  const percent = gauge.limit > 0 ? Math.min(100, Math.round((gauge.current / gauge.limit) * 100)) : 0;
  const reached = gauge.limit > 0 && gauge.current >= gauge.limit;
  return <div>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="font-semibold">{gauge.label}</dt>
      <dd className="text-sm text-fg-2">{gauge.current} / {gauge.limit} · {percent}%</dd>
    </div>
    <div
      role="progressbar"
      aria-label={gauge.label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="mt-2 h-2 overflow-hidden rounded-full bg-raised"
    >
      <div className={`h-full rounded-full ${reached ? "bg-warn" : "bg-accent"}`} style={{ width: `${percent}%` }} />
    </div>
    <p className="mt-2 text-sm text-fg-2">{gauge.detail}</p>
    {gauge.current === 0 && gauge.emptyNote && <p className="mt-1 text-sm text-fg-3">{gauge.emptyNote}</p>}
    {reached && <p className="mt-1 text-sm text-warn">{t("productionHub.status.teamUsageLimitReached", "한도에 도달했어요. 새 항목을 추가하려면 기존 항목을 정리해 주세요. 기존 자료는 자동으로 삭제되지 않아요.")}</p>}
  </div>;
}

function UsagePageSkeleton() {
  return <div aria-hidden="true" data-testid="workspace-usage-page-skeleton" className="space-y-5 motion-reduce:animate-none">
    <section className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <div className="mb-4 h-7 w-40 rounded bg-raised" />
      <div className="space-y-5">
        {[0, 1, 2].map((index) => <div key={index}>
          <div className="flex justify-between gap-2"><div className="h-5 w-28 rounded bg-raised" /><div className="h-5 w-20 rounded bg-raised" /></div>
          <div className="mt-2 h-2 rounded-full bg-raised" />
          <div className="mt-2 h-4 w-2/3 rounded bg-raised" />
        </div>)}
      </div>
    </section>
    <section className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <div className="mb-4 h-7 w-48 rounded bg-raised" />
      <div className="space-y-3">{[0, 1, 2, 3].map((index) => <div key={index} className="h-5 w-3/4 rounded bg-raised" />)}</div>
    </section>
  </div>;
}

type UsagePageState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly detail: TeamWorkspaceDetail; readonly usage: WorkspaceUsageResponse }
  | { readonly kind: "forbidden"; readonly detail: TeamWorkspaceDetail }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly message: string };

export function TeamWorkspaceUsagePage() {
  const userId = useApp((state) => state.userId);
  const { workspaceId } = useParams<{ workspaceId: string }>();
  return <TeamWorkspaceUsageConsole key={`${userId ?? "signed-out"}:${workspaceId ?? ""}`} userId={userId} workspaceId={workspaceId ?? ""} />;
}

function TeamWorkspaceUsageConsole({ userId, workspaceId }: { userId: string | null; workspaceId: string }) {
  const bt = useBilingual("TeamWorkspaceUsagePage");
  const [state, setState] = useState<UsagePageState>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);

  const detailPath = `/team/people/${workspaceId}`;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setState({ kind: "loading" });
    void (async () => {
      let detail: TeamWorkspaceDetail;
      try {
        detail = await getTeamWorkspace(workspaceId);
      } catch (cause) {
        if (!active) return;
        if (httpStatus(cause) === 404) setState({ kind: "not-found" });
        else setState({ kind: "error", message: await getApiErrorMessage(cause, bt("워크스페이스를 불러오지 못했어요. 다시 시도해 주세요.", "Couldn't load the workspace.")) });
        return;
      }
      if (!active) return;
      try {
        const usage = await getTeamUsage(workspaceId);
        if (active) setState({ kind: "ready", detail, usage });
      } catch (cause) {
        if (!active) return;
        const status = httpStatus(cause);
        if (status === 403) setState({ kind: "forbidden", detail });
        else if (status === 404) setState({ kind: "not-found" });
        else setState({ kind: "error", message: await getApiErrorMessage(cause, bt("사용량을 불러오지 못했어요. 다시 시도해 주세요.", "Couldn't load usage.")) });
      }
    })();
    return () => { active = false; };
  }, [bt, userId, workspaceId, refresh]);

  const detail = state.kind === "ready" || state.kind === "forbidden" ? state.detail : null;

  return <div data-creator-workflow="team" data-route-ready="team-workspace-usage" className="min-h-dvh bg-canvas px-4 py-6 text-fg">
    <div className="mx-auto max-w-6xl space-y-5"><TeamAreaNavigation />
    <header className="flex flex-wrap items-end justify-between gap-3 pt-2">
      <div>
        <h1 className="text-2xl font-semibold">{detail ? formatI18nTemplate(bt("{v0} 사용량", "{v0} usage"), { v0: detail.workspace.name }) : bt("워크스페이스 사용량", "Workspace usage")}</h1>
        <p className="mt-2 text-sm text-fg-2">{bt("공통 이용 한도와 지금 쓰는 양을 함께 확인해요. 한도를 넘어도 기존 자료는 자동으로 지워지지 않아요.", "Check plan limits and current usage. Exceeding a limit never auto-deletes your existing data.")}</p>
      </div>
      <nav aria-label={bt("사용량 바로가기", "Usage shortcuts")} className="flex flex-wrap gap-x-4 text-sm">
        <Link className="inline-flex min-h-11 min-w-11 items-center justify-center text-fg-2 hover:text-fg hover:underline" to={detailPath}>{bt("워크스페이스 상세", "Workspace detail")}</Link>
        <Link className="inline-flex min-h-11 min-w-11 items-center justify-center text-fg-2 hover:text-fg hover:underline" to="/team/people">{bt("전체 팀", "All teams")}</Link>
      </nav>
    </header>

    {!userId ? <Section title={bt("로그인하면 사용량을 확인할 수 있어요", "Sign in to see usage")}>
      <p className="text-sm leading-6 text-fg-2">{bt("사용량은 워크스페이스 소유자와 관리자만 볼 수 있어요. 로그인한 뒤 다시 열어 주세요.", "Usage is visible only to workspace members, and among them only owners and admins. Sign in and open this page again.")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={buttonClass({ className: "min-h-11" })} onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "team-workspace-usage", mode: "login" })}>{bt("로그인하기", "Sign in")}</button>
        <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to="/team/people">{bt("팀 목록으로", "Go to teams")}</Link>
      </div>
    </Section> : <>
    {state.kind === "loading" && <><p role="status">{bt("사용량을 불러오는 중이에요.", "Loading usage…")}</p><UsagePageSkeleton /></>}
    {state.kind === "error" && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-bad p-4">
      <span>{state.message}</span>
      <button type="button" className="inline-flex min-h-11 items-center px-2 underline" onClick={() => setRefresh((value) => value + 1)}>{bt("다시 시도", "Retry")}</button>
    </div>}
    {state.kind === "not-found" && <Section title={bt("접근할 수 있는 워크스페이스가 없어요", "No workspace you can access")}>
      <p className="text-sm leading-6 text-fg-2">{bt("참여 중인 워크스페이스가 아니거나 주소가 잘못됐어요. 내가 속한 팀은 전체 팀 목록에서 확인할 수 있어요.", "You're not a member of this workspace, or the address is incorrect. Find your teams in the full list.")}</p>
      <Link className={`${buttonClass({ variant: "outline", className: "min-h-11" })} mt-4`} to="/team/people">{bt("전체 팀 보기", "View all teams")}</Link>
    </Section>}
    {state.kind === "forbidden" && state.detail && <Section title={bt("사용량은 관리자만 확인할 수 있어요", "Only admins can see usage")}>
      <p className="text-sm leading-6 text-fg-2">{formatI18nTemplate(bt("운영 사용량은 워크스페이스 소유자와 관리자만 볼 수 있어요. 지금은 {v0} 역할이라 볼 수 없어요.", "Operational usage is visible only to the workspace owner and admins. Your current role is {v0}."), { v0: bt(ROLE_LABELS[state.detail.workspace.role].ko, ROLE_LABELS[state.detail.workspace.role].en) })}</p>
      <p className="mt-2 text-sm leading-6 text-fg-2">{bt("구성원과 초대 현황은 워크스페이스 상세에서 계속 확인할 수 있어요.", "You can still check members and invites on the workspace detail page.")}</p>
      <Link className={`${buttonClass({ variant: "outline", className: "min-h-11" })} mt-4`} to={detailPath}>{bt("워크스페이스 상세로", "Go to workspace detail")}</Link>
    </Section>}
    {state.kind === "ready" && <UsageSections workspaceId={workspaceId} workspaceName={state.detail.workspace.name} usage={state.usage} />}
    </>}
    </div></div>;
}

function UsageSections({ workspaceId, workspaceName, usage }: { workspaceId: string; workspaceName: string; usage: WorkspaceUsageResponse }) {
  const bt = useBilingual("TeamWorkspaceUsagePage");
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = parseUsageGaugeScopeParam(searchParams.get("scope"));
  const [copiedLink, setCopiedLink] = useState<"idle" | "copied" | "failed">("idle");
  const { counters, policy } = usage;
  const resetLabel = new Date(usage.nextDailyResetAt).toLocaleString(getCurrentUiLocale(), { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const selectScope = (nextScope: UsageGaugeScope) => {
    setCopiedLink("idle");
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextScope === "all") next.delete("scope");
        else next.set("scope", nextScope);
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyUsageLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/team/people/${workspaceId}/usage${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok ? "copied" : "failed");
  };

  const handleExportUsageCsv = () => {
    const csv = buildTeamWorkspaceUsageCsv(workspaceName, usage, scope);
    downloadTeamUsageCsv("toonstudio-workspace-usage.csv", csv);
  };

  const gauges: readonly GaugeSpec[] = [
    {
      key: "projects",
      label: bt("연결한 작품", "Linked projects"),
      current: counters.projects,
      limit: policy.projectsPerWorkspace,
      detail: bt("이 워크스페이스에 연결된 제작 프로젝트 수예요.", "Production projects linked to this workspace."),
      emptyNote: bt("아직 연결한 작품이 없어요. 상세 화면에서 소유한 프로젝트를 연결할 수 있어요.", "No linked projects yet. Link an owned project from the detail page."),
    },
    {
      key: "members",
      label: bt("구성원 · 대기 초대", "Members & pending invites"),
      current: counters.members + counters.pendingInvites,
      limit: policy.membersPerWorkspace,
      detail: formatI18nTemplate(bt("구성원 {v0}명, 대기 초대 {v1}건이에요. 대기 중인 초대도 한도에 들어가요.", "{v0} member(s) · {v1} pending invites — pending invites count toward the limit too."), { v0: counters.members, v1: String(counters.pendingInvites) }),
      emptyNote: bt("아직 구성원이 없어요. 상세 화면에서 초대 링크를 만들 수 있어요.", "No members yet. Create an invite link from the detail page."),
    },
    {
      key: "owned",
      label: bt("소유 워크스페이스", "Owned workspaces"),
      current: counters.ownedWorkspaces,
      limit: policy.ownedWorkspaces,
      detail: bt("내가 소유한 워크스페이스 전체 개수예요.", "Workspaces you own in total."),
    },
  ];

  const visibleGauges = gauges.filter((g) => {
    const reached = g.limit > 0 && g.current >= g.limit;
    if (scope === "reached") return reached;
    if (scope === "available") return !reached;
    return true;
  });

  return <>
    <Section title={bt("현재 사용량", "Current usage")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={bt("사용량 상태 필터", "Usage status filter")} className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all" as const, ko: "전체 항목", en: "All gauges" },
              { id: "available" as const, ko: "여유 있음", en: "Within limit" },
              { id: "reached" as const, ko: "한도 도달", en: "At limit" },
            ]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scope === item.id}
              onClick={() => selectScope(item.id)}
              className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                scope === item.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {bt(item.ko, item.en)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleCopyUsageLink()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <Link2 className="size-4" aria-hidden="true" />
            {copiedLink === "copied" ? bt("사용량 링크 복사됨", "Copied link") : copiedLink === "failed" ? bt("복사하지 못했어요. 주소창에서 직접 복사해 주세요", "Copy failed. Copy it from the address bar") : bt("사용량 링크 복사", "Copy usage link")}
          </button>
          <button type="button" onClick={handleExportUsageCsv} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <Download className="size-4" aria-hidden="true" />
            {bt("사용량·한도 CSV", "Export usage CSV")}
          </button>
        </div>
      </div>
      {visibleGauges.length > 0 ? (
        <dl className="space-y-6">{visibleGauges.map((gauge) => <UsageGauge key={gauge.key} gauge={gauge} />)}</dl>
      ) : (
        <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">
          {bt("선택한 조건에 해당하는 항목이 없어요.", "No usage items match this filter.")}
        </p>
      )}
    </Section>
    <Section title={bt("공통 이용 한도", "Plan limits")}>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="font-semibold">{bt("원고 원본 저장 한도", "Manuscript original storage limit")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("워크스페이스당 {v0} · 소유자 전체 {v1}", "{v0} per workspace · {v1} per owner"), { v0: String(formatBytes(policy.workspaceOriginalBytes)), v1: String(formatBytes(policy.ownerOriginalBytes)) })}</dd>
          <dd className="mt-1 text-sm text-fg-3">{bt("저장 사용량은 아직 측정하지 않아요. 측정하지 않은 사용량을 0으로 표시하지 않아요.", "Storage usage isn't metered yet. Unmetered usage is not shown as zero.")}</dd></div>
        <div><dt className="font-semibold">{bt("이미지 한 장", "Per image")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("용량 {v0} · 최대 {v1} 화소", "{v0} · up to {v1} pixel(s)"), { v0: String(formatBytes(policy.imageBytes)), v1: policy.imagePixels.toLocaleString(getCurrentUiLocale()) })}</dd></div>
        <div><dt className="font-semibold">{bt("PDF 한 개", "Per PDF")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("용량 {v0} · 최대 {v1}쪽", "{v0} · up to {v1} page(s)"), { v0: String(formatBytes(policy.pdfBytes)), v1: String(policy.pdfPages) })}</dd></div>
        <div><dt className="font-semibold">{bt("하루 내보내기", "Daily exports")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("{v0}회 · 다음 초기화 {v1}", "{v0} per day · resets {v1}"), { v0: String(policy.dailyExports), v1: resetLabel })}</dd></div>
        <div><dt className="font-semibold">{bt("공유 링크", "Share links")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("동시 활성 {v0}개 · 기본 유지 {v1}일", "{v0} active · kept {v1} day(s) by default"), { v0: String(policy.activeShares), v1: policy.defaultShareDays })}</dd></div>
        <div><dt className="font-semibold">{bt("검수 보기 · 변환 작업", "Review views & conversion jobs")}</dt>
          <dd className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("비교 보기 {v0}개, 나란히 보기 {v1}개, 대기 작업 {v2}개, 동시 실행 {v3}개", "{v0} comparison views · {v1} side-by-side · {v2} queued jobs · {v3} running at once"), { v0: String(policy.comparisonViews), v1: String(policy.sideViews), v2: String(policy.queuedJobs), v3: String(policy.runningJobs) })}</dd></div>
      </dl>
    </Section>
    <Section title={bt("운영 정책", "Operation policy")}>
      <p className="text-sm leading-6 text-fg-2">{usage.operationMode === "free"
        ? bt("지금은 무료로 운영 중이에요. 외부 유료 AI와 사용량 과금 공급자는 제공하지 않아요.", "Currently on the free plan. External paid AI and metered providers are not offered.")
        : bt("유료 운영 정책이 적용돼 있어요. 실제 결제는 아직 지원하지 않아요.", "A paid policy is in effect. Actual billing is not available yet.")}</p>
      <p className="mt-2 text-xs text-fg-3">{formatI18nTemplate(bt("정책 {v0} · revision {v1} · 기존 작품 권한은 그대로예요.", "Policy {v0} · revision {v1} · existing project permissions are kept."), { v0: policy.version, v1: usage.policyRevision })}</p>
    </Section>
  </>;
}

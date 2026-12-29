import "../studio-shell/creator-workflow-surfaces.css";
import type { EffectiveOperationPolicy } from "@toonstudio/contracts/operation-policy";
import { BookOpen, Building2, ChevronDown, Download, Link2, LogIn, Ticket, UsersRound } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  isWorkspaceManager,
  type InvitableWorkspaceRole,
  type TeamWorkspaceCommandInput,
  type TeamWorkspaceDetail,
  type TeamWorkspaceSummary,
  type WorkspaceUsageResponse,
} from "@toonstudio/contracts/production-workspace";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useApp } from "@/shared/lib/store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getApiErrorMessage } from "@/platform/api";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import {
  normalizeCollaborationOnboardingCandidate,
  readCollaborationOnboardingCandidate,
  type CollaborationOnboardingCandidate,
} from "@/shared/lib/collaboration-onboarding";
import { copyText } from "@/shared/lib/copy-text";
import { inviteStudioTeamMember, type StudioTeamAssignableRole } from "../workspace/team-client";
import { listProductionProjects, type ProductionProjectSummary } from "./production-dashboard-api";
import {
  getEffectiveOperationPolicy,
  commandTeamWorkspace,
  createTeamWorkspace,
  getTeamUsage,
  getTeamWorkspace,
  listTeamWorkspaces,
} from "./team-workspace-api";
import {
  parseProductionRolePresetId,
  PRODUCTION_ROLE_PRESETS,
  productionRolePreset,
  type ProductionRolePreset,
} from "./production-manuscript-competitive-model";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { ATELIER_WARM_STYLES } from "./production-atelier-visuals";
import { AtelierProcessRibbon, AtelierTeamFlowStrip } from "./ProductionAtelierVisuals";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
import { MemberWorkAccessPanel } from "./MemberWorkAccessPanel";
import { TeamAccessGuide } from "./TeamAccessGuide";
import { TeamPeopleOverviewSkeleton, TeamPeopleOverviewStrip } from "./TeamPeopleOverview";
import { ProductionAvatar } from "./production-ui";
import {
  buildTeamWorkspaceCsv,
  downloadTeamWorkspaceCsv,
  parseMemberRoleFilterParam,
  type MemberRoleFilter,
} from "./team-workspace-csv";
import { getCurrentUiLocale, formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import {
  createStudioSpatialInviteFragment,
  type StudioSpatialInviteContext,
} from "../virtual-space/studio-spatial-invite-context";

interface BilingualCopy {
  readonly ko: string;
  readonly en: string;
}

const ROLE_LABELS: Record<"owner" | "admin" | "member" | "guest", BilingualCopy> = {
  owner: { ko: "소유자", en: "Owner" },
  admin: { ko: "관리자", en: "Admin" },
  member: { ko: "구성원", en: "Member" },
  guest: { ko: "게스트", en: "Guest" },
};

export type WorkspaceRoleTierId = "admin" | "editor" | "commenter" | "viewer" | "guest-link";
interface WorkspaceRoleTier {
  readonly id: WorkspaceRoleTierId;
  readonly label: BilingualCopy;
  readonly summary: BilingualCopy;
  readonly serverRole: InvitableWorkspaceRole;
  readonly projectRole: StudioTeamAssignableRole;
  readonly workspaceEnforced: boolean;
}
const WORKSPACE_ROLE_TIERS: readonly WorkspaceRoleTier[] = [
  { id: "admin", label: { ko: "관리자", en: "Admin" }, summary: { ko: "팀 설정, 초대, 구성원을 관리할 수 있어요.", en: "Can manage team settings, invites, and members." }, serverRole: "admin", projectRole: "admin", workspaceEnforced: true },
  { id: "editor", label: { ko: "편집자(원고 수정)", en: "Editor (edit manuscripts)" }, summary: { ko: "원고를 수정하고 검수에 제출할 수 있어요.", en: "Can edit manuscripts and submit them for review." }, serverRole: "member", projectRole: "editor", workspaceEnforced: false },
  { id: "commenter", label: { ko: "검수자(코멘트만)", en: "Reviewer (comments only)" }, summary: { ko: "원고는 수정할 수 없고 코멘트만 남길 수 있어요.", en: "Can only leave comments, not edit manuscripts." }, serverRole: "member", projectRole: "commenter", workspaceEnforced: false },
  { id: "viewer", label: { ko: "뷰어(열람만)", en: "Viewer (read-only)" }, summary: { ko: "원고를 보기만 할 수 있어요.", en: "Can only view manuscripts." }, serverRole: "member", projectRole: "viewer", workspaceEnforced: false },
  { id: "guest-link", label: { ko: "게스트(링크)", en: "Guest (link)" }, summary: { ko: "초대 링크로 들어오는 외부 참여자예요.", en: "External participant joining via an invite link." }, serverRole: "guest", projectRole: "commenter", workspaceEnforced: true },
];
const EDITOR_WORKSPACE_ROLE_TIER: WorkspaceRoleTier = WORKSPACE_ROLE_TIERS.find((tier) => tier.id === "editor")
  ?? { id: "editor", label: { ko: "편집자(원고 수정)", en: "Editor (edit manuscripts)" }, summary: { ko: "원고를 수정하고 검수에 제출할 수 있어요.", en: "Can edit manuscripts and submit them for review." }, serverRole: "member", projectRole: "editor", workspaceEnforced: false };
function workspaceRoleTier(id: string): WorkspaceRoleTier {
  return WORKSPACE_ROLE_TIERS.find((tier) => tier.id === id) ?? EDITOR_WORKSPACE_ROLE_TIER;
}
function tierFromPreset(preset: ProductionRolePreset): WorkspaceRoleTier {
  if (preset.workspaceRole === "admin") return workspaceRoleTier("admin");
  if (preset.workspaceRole === "guest") return workspaceRoleTier("guest-link");
  if (preset.projectRole === "commenter") return workspaceRoleTier("commenter");
  if (preset.projectRole === "viewer") return workspaceRoleTier("viewer");
  return workspaceRoleTier("editor");
}
const PRESET_PROCESS_SCOPE: Record<ProductionRolePreset["id"], BilingualCopy> = {
  "invite-producer": { ko: "전체 공정", en: "Full pipeline" },
  "invite-story-writer": { ko: "대본 공정", en: "Script stage" },
  "invite-storyboard": { ko: "콘티·연출 공정", en: "Storyboard & directing" },
  "invite-line-art": { ko: "선화 공정", en: "Line-art stage" },
  "invite-color": { ko: "채색 공정", en: "Coloring stage" },
  "invite-lettering": { ko: "식자·현지화 공정", en: "Lettering & localization" },
  "invite-external-reviewer": { ko: "고정 검수본", en: "Fixed review copy" },
};
const PRESET_LABELS_EN: Record<ProductionRolePreset["id"], string> = {
  "invite-producer": "PD · Editor",
  "invite-story-writer": "Story writer",
  "invite-storyboard": "Storyboard artist",
  "invite-line-art": "Line artist",
  "invite-color": "Colorist",
  "invite-lettering": "Lettering & localization",
  "invite-external-reviewer": "External reviewer",
};
const ASSIGNABLE_ROLE_LABELS: Record<StudioTeamAssignableRole, BilingualCopy> = {
  admin: { ko: "관리자", en: "Admin" },
  editor: { ko: "편집자", en: "Editor" },
  commenter: { ko: "검토자", en: "Reviewer" },
  viewer: { ko: "열람자", en: "Viewer" },
};
const focusOutlineClass = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
function TierEnforcementNote({ tier, className = "mt-2" }: { tier: WorkspaceRoleTier; className?: string }) {
  const bt = useBilingual("TeamWorkspacePage");
  return <p className={`${className} text-xs leading-6 text-fg-2 [word-break:keep-all]`}>
    {tier.workspaceEnforced
      ? formatI18nTemplate(bt("{v0} 역할은 워크스페이스 서버에서 적용돼요.", "The selected role ({v0}) is enforced by the workspace server."), { v0: bt(tier.label.ko, tier.label.en) })
      : formatI18nTemplate(bt("{v0} 역할은 워크스페이스 서버에 '{v1}' 역할로 등록돼요. 워크스페이스에서는 서버가 세부 역할을 구분하지 않아요. 작품 권한도 함께 초대하면 세부 역할이 작품마다 서버에서 적용돼요.", "The selected role ({v0}) registers as “{v1}” on the workspace server (not server-enforced at the workspace level). Inviting with project permissions enforces the granular role per project on the server."), { v0: bt(tier.label.ko, tier.label.en), v1: bt(ROLE_LABELS[tier.serverRole].ko, ROLE_LABELS[tier.serverRole].en) })}
  </p>;
}
const fieldClass = `min-h-11 rounded-lg border border-line bg-canvas px-3 text-fg ${focusOutlineClass}`;
function Card({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return <section id={id} className="creator-workflow-panel scroll-mt-6 rounded-2xl p-5" style={ATELIER_WARM_STYLES.subtlePaper}><h2 className="mb-4 text-lg font-bold [word-break:keep-all]">{title}</h2>{children}</section>;
}
function WorkspaceListSkeletonCard() {
  return <div aria-hidden="true" data-testid="workspace-list-skeleton-card" className="flex items-center gap-3 rounded-2xl p-4 motion-reduce:animate-none" style={ATELIER_WARM_STYLES.cardPaper}>
    <div className="size-10 shrink-0 rounded-full bg-raised" />
    <div className="min-w-0 flex-1">
      <div className="h-5 w-1/2 rounded bg-raised" />
      <div className="mt-2 h-4 w-3/4 rounded bg-raised" />
    </div>
  </div>;
}
function WorkspaceDetailSkeleton() {
  return <div aria-hidden="true" data-testid="workspace-detail-skeleton" className="space-y-5 motion-reduce:animate-none">
    <section className="creator-workflow-panel rounded-2xl p-5" style={ATELIER_WARM_STYLES.subtlePaper}>
      <div className="h-7 w-1/3 rounded bg-raised" />
      <div className="mt-3 h-5 w-1/4 rounded bg-raised" />
    </section>
    <section className="creator-workflow-panel rounded-2xl p-5" style={ATELIER_WARM_STYLES.subtlePaper}>
      <div className="mb-4 h-7 w-40 rounded bg-raised" />
      <div className="space-y-3">
        <div className="h-12 rounded-xl bg-raised/70" />
        <div className="h-12 rounded-xl bg-raised/70" />
      </div>
    </section>
    <section className="creator-workflow-panel rounded-2xl p-5" style={ATELIER_WARM_STYLES.subtlePaper}>
      <div className="mb-4 h-7 w-32 rounded bg-raised" />
      <div className="space-y-3">
        {[0, 1].map((index) => <div key={index} className="flex items-center gap-3 rounded-xl bg-raised/60 p-3">
          <div className="size-8 shrink-0 rounded-full bg-raised" />
          <div className="h-5 w-24 rounded bg-raised" />
          <div className="ml-auto h-5 w-16 rounded bg-raised" />
        </div>)}
      </div>
    </section>
  </div>;
}
function roleValue(value: string): InvitableWorkspaceRole { return value === "admin" || value === "guest" ? value : "member"; }
function UsageCard({ usage }: { usage: WorkspaceUsageResponse }) {
  const bt = useBilingual("TeamWorkspacePage");
  return <Card title={bt("사용량과 공통 이용 한도", "Usage and plan limits")}><dl className="grid gap-3 sm:grid-cols-3">
    <div className="rounded-2xl p-4" style={ATELIER_WARM_STYLES.cardPaper}><dt className="text-xs font-semibold text-fg-2 [word-break:keep-all]">{bt("소유 워크스페이스", "Owned workspaces")}</dt><dd className="mt-1 text-lg font-bold tabular-nums">{usage.counters.ownedWorkspaces} / {usage.policy.ownedWorkspaces}</dd></div>
    <div className="rounded-2xl p-4" style={ATELIER_WARM_STYLES.cardPaper}><dt className="text-xs font-semibold text-fg-2 [word-break:keep-all]">{bt("연결한 작품", "Linked projects")}</dt><dd className="mt-1 text-lg font-bold tabular-nums">{usage.counters.projects} / {usage.policy.projectsPerWorkspace}</dd></div>
    <div className="rounded-2xl p-4" style={ATELIER_WARM_STYLES.cardPaper}><dt className="text-xs font-semibold text-fg-2 [word-break:keep-all]">{bt("구성원·초대 예약", "Members & pending invites")}</dt><dd className="mt-1 text-lg font-bold tabular-nums">{usage.counters.members} + {usage.counters.pendingInvites} / {usage.policy.membersPerWorkspace}</dd></div>
  </dl>
  <ProductionHubDisclosure className="mt-3 border-0" label={bt("요금·측정 정책", "Plan & metering policy")} count={3}>
    <p>{usage.operationMode === "free" ? bt("지금은 무료로 운영 중이에요.", "Currently on the free plan.") : bt("유료 운영 정책이 적용돼 있어요. 실제 결제는 아직 지원하지 않아요.", "A paid policy is in effect. Actual billing is not available yet.")} {bt("한도를 넘어도 기존 자료를 자동으로 지우지 않아요.", "Exceeding a limit never auto-deletes your existing data.")}</p>
    <p>{bt("원고 저장량과 서버 변환량 측정은 준비 중이에요. 측정하지 않은 사용량을 0으로 표시하지 않아요. 외부 유료 AI는 제공하지 않아요.", "Manuscript storage metering and server conversion tracking are coming soon. Unmetered usage is not shown as zero. External paid AI is not offered.")}</p>
    <p className="text-fg-2">{formatI18nTemplate(bt("정책 {v0} · 기준판 {v1} · 기존 작품 권한은 그대로예요.", "Policy {v0} · edition {v1} · existing project permissions are kept."), { v0: usage.policy.version, v1: usage.policyRevision })}</p>
  </ProductionHubDisclosure></Card>;
}
function SignedOutTeamIntro() {
  const bt = useBilingual("TeamWorkspacePage");
  return <>
    <StatePicture className="mt-8" art="key" title={bt("로그인하면 팀을 만들 수 있어요", "Sign in to create a team")} />
    <PageExtra>
      <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt("초대를 받았다면 초대받은 이메일로 로그인한 뒤 초대 코드로 참여하세요. 로그인 없이도 샘플 프로젝트에서 역할과 권한 화면을 둘러볼 수 있어요.", "Got an invite? Sign in with the invited email and join with the code. Without signing in, you can explore roles in the sample project.")}</p>
    </PageExtra>
    <section
      aria-label={bt("화실 협업 흐름 미리보기", "Studio collaboration flow preview")}
      className="overflow-hidden rounded-2xl"
      style={ATELIER_WARM_STYLES.heroPaper}
    >
      <div className="h-1 w-full" style={ATELIER_WARM_STYLES.hairlineRibbon} aria-hidden="true" />
      <div className="space-y-4 p-4 sm:p-5">
        <AtelierTeamFlowStrip />
        <div className="border-t border-line/40 pt-3">
          <AtelierProcessRibbon />
        </div>
      </div>
    </section>
    <TeamRoleGuideDisclosure />
  </>;
}
/** TeamAccessGuide 내부에도 단일 <details>가 있으므로 바깥 토글은 버튼으로 구성해 중첩 <details> 0건을 유지한다. */
function TeamRoleGuideDisclosure() {
  const bt = useBilingual("TeamWorkspacePage");
  const { isExpert } = useStudioUiExperienceLevel();
  const [open, setOpen] = useState(isExpert);
  useEffect(() => {
    setOpen(isExpert);
  }, [isExpert]);
  return <section className="rounded-2xl" style={ATELIER_WARM_STYLES.cardPaper}>
      <button
        type="button"
        data-testid="team-role-guide-toggle"
        aria-expanded={open}
        aria-controls="team-role-guide-panel"
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-5 text-left text-sm font-bold text-fg [word-break:keep-all] ${focusOutlineClass}`}
      >
        <span>{bt("역할과 초대 방법 알아보기", "Learn about roles and invites")}</span>
        <ChevronDown className={`size-4 shrink-0 text-fg-2 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div id="team-role-guide-panel" className={open ? "border-t border-line/40 p-5" : "hidden"}><TeamAccessGuide /></div>
    </section>;
}
export function TeamWorkspacePage() {
  const userId = useApp((state) => state.userId);
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [searchParams] = useSearchParams();
  const onboardKey = searchParams.get("onboard") ?? "";
  return <TeamWorkspaceConsole key={`${userId ?? "signed-out"}:${workspaceId ?? "list"}:${onboardKey}`} userId={userId} />;
}
function TeamWorkspaceConsole({ userId }: { userId: string | null }) {
  const bt = useBilingual("TeamWorkspacePage");
  const session = useSession();
  const sessionUser = session.data?.user;
  const selfImageUrl = sessionUser && (!sessionUser.id || sessionUser.id === userId) ? sessionUser.image ?? null : null;
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const memberRoleFilter = parseMemberRoleFilterParam(searchParams.get("memberRole"));
  const [copiedTeamUrl, setCopiedTeamUrl] = useState<"idle" | "copied" | "failed">("idle");
  const onboardingId = searchParams.get("onboard") ?? "";
  const [onboarding] = useState<CollaborationOnboardingCandidate | null>(() => {
    const state = location.state as { collaborationOnboarding?: unknown } | null;
    const fromState = normalizeCollaborationOnboardingCandidate(state?.collaborationOnboarding);
    if (fromState?.applicationId === onboardingId) return fromState;
    try { return readCollaborationOnboardingCandidate(sessionStorage, onboardingId); }
    catch { return null; }
  });
  const requestedPreset = parseProductionRolePresetId(searchParams.get("rolePreset"));
  const invitePreset = productionRolePreset(requestedPreset ?? "invite-story-writer");
  const [operationPolicy, setOperationPolicy] = useState<EffectiveOperationPolicy | null>(null);
  const [items, setItems] = useState<readonly TeamWorkspaceSummary[]>([]);
  const [detail, setDetail] = useState<TeamWorkspaceDetail | null>(null);
  const [usage, setUsage] = useState<WorkspaceUsageResponse | null>(null);
  const [available, setAvailable] = useState<readonly ProductionProjectSummary[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [inviteTierId, setInviteTierId] = useState<WorkspaceRoleTierId>(() => tierFromPreset(invitePreset).id);
  const [inviteProjectWorkId, setInviteProjectWorkId] = useState("");
  const [inviteProjectRole, setInviteProjectRole] = useState<StudioTeamAssignableRole>("editor");
  const [inviteEntryKind, setInviteEntryKind] = useState<StudioSpatialInviteContext["kind"]>("team-lobby");
  const [inviteProjectId, setInviteProjectId] = useState("");
  const [onboardingProjectRole, setOnboardingProjectRole] = useState<StudioTeamAssignableRole>("editor");
  const [onboardingProjectInvited, setOnboardingProjectInvited] = useState(false);
  const [invitationLink, setInvitationLink] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [renameOpen, setRenameOpen] = useState(isExpert);

  useEffect(() => {
    setRenameOpen(isExpert);
  }, [isExpert]);

  const selectMemberRoleFilter = (nextRole: MemberRoleFilter) => {
    setCopiedTeamUrl("idle");
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextRole === "all") next.delete("memberRole");
        else next.set("memberRole", nextRole);
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyTeamUrl = async () => {
    const query = searchParams.toString();
    const url = `${window.location.origin}${location.pathname}${query ? `?${query}` : ""}`;
    const ok = await copyText(url);
    setCopiedTeamUrl(ok ? "copied" : "failed");
  };

  const handleExportTeamCsv = () => {
    const csv = buildTeamWorkspaceCsv(items, detail, memberRoleFilter);
    downloadTeamWorkspaceCsv("toonstudio-team-workspace.csv", csv);
  };

  useEffect(() => { const tier = tierFromPreset(invitePreset); setInviteTierId(tier.id); setInviteProjectRole(tier.projectRole); }, [invitePreset]);
  useEffect(() => {
    if (!userId) { setLoading(false); return; }
    let active = true;
    setLoading(true); setError(""); setDetail(null); setUsage(null);
    void (async () => {
      const [list, activePolicy] = await Promise.all([listTeamWorkspaces(), getEffectiveOperationPolicy()]);
      if (!active) return;
      setItems(list.workspaces); setOperationPolicy(activePolicy);
      if (workspaceId) {
        const data = await getTeamWorkspace(workspaceId);
        if (!active) return;
        setDetail(data); setName(data.workspace.name);
        if (onboarding) {
          setEmail((current) => current || onboarding.email);
          const firstProject = data.projects[0];
          if (firstProject) {
            setInviteProjectId((current) => current || firstProject.workId);
            setInviteEntryKind("project-space");
          }
        }
        if (isWorkspaceManager(data.workspace.role)) {
          const [quota, projects] = await Promise.all([getTeamUsage(workspaceId), listProductionProjects()]);
          if (active) { setUsage(quota); setAvailable(projects.projects.filter((project) => project.access.owner)); }
        }
      }
    })().catch(async (cause: unknown) => { const message = await getApiErrorMessage(cause, bt("워크스페이스를 불러오지 못했어요. 새로고침을 눌러 다시 시도해 주세요.", "Couldn't load the workspace.")); if (active) setError(message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bt, onboarding, userId, workspaceId, refresh]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); setRefresh((value) => value + 1); }
    catch (cause) { setError(await getApiErrorMessage(cause, bt("저장하지 못했어요. 새로고침한 뒤 다시 확인해 주세요.", "Couldn't save. Refresh and try again."))); }
    finally { setBusy(false); }
  }
  async function command(
    input: TeamWorkspaceCommandInput,
    entryOverride?: StudioSpatialInviteContext,
  ) {
    if (!detail) return;
    const result = await commandTeamWorkspace(detail.workspace.id, detail.workspace.revision, input);
    if (result.token) {
      const entryContext: StudioSpatialInviteContext = entryOverride ?? (inviteEntryKind === "project-space"
        ? { kind: "project-space", projectId: inviteProjectId }
        : inviteEntryKind === "interview-waiting"
          ? { kind: "interview-waiting" }
          : { kind: "team-lobby" });
      const fragment = createStudioSpatialInviteFragment(result.token, entryContext);
      setInvitationLink(`${window.location.origin}/team/people/join${fragment}`);
      setEmail("");
    } else if (result.invitationId) setNotice(bt("초대는 만들었지만 비밀 링크는 다시 보여 주지 않아요. 같은 이메일로 다시 발급해 주세요.", "The invite was created but the secret link won't be shown again. Re-issue it for the same email."));
    else setNotice(bt("변경 내용을 저장했어요.", "Changes saved."));
    if (input.type === "remove-member" && input.userId === userId) navigate("/team/people");
  }
  const manager = detail && isWorkspaceManager(detail.workspace.role);
  const inviteTier = workspaceRoleTier(inviteTierId);
  const onboardingProject = detail?.projects.find((project) => project.workId === inviteProjectId) ?? null;
  const visibleMembers = detail
    ? memberRoleFilter === "all"
      ? detail.members
      : detail.members.filter((m) => m.role === memberRoleFilter)
    : [];
  async function inviteOnboardingProjectAccess() {
    if (!onboarding || !onboardingProject) return;
    await inviteStudioTeamMember(onboardingProject.workId, {
      identity: onboarding.userId,
      role: onboardingProjectRole,
    });
    setOnboardingProjectInvited(true);
    setNotice(formatI18nTemplate(bt("{v0} 님에게 {v1} 작품 권한 초대를 보냈어요.", "Sent a project-permission invite for {v1} to {v0}."), { v0: onboarding.name, v1: onboardingProject.title }));
  }
  const heroChips = userId && detail
    ? [
        { label: bt("팀 인원", "Team size"), value: String(detail.workspace.memberCount) },
        { label: bt("대기 초대", "Pending"), value: String(detail.workspace.pendingInvites) },
        { label: bt("연결 작품", "Projects"), value: String(detail.workspace.projectCount) },
      ]
    : userId && !loading && items.length > 0
      ? [
          { label: bt("참여 팀", "Teams"), value: String(items.length) },
          { label: bt("총 인원", "Members"), value: String(items.reduce((sum, item) => sum + item.memberCount, 0)) },
          { label: bt("대기 초대", "Pending"), value: String(items.reduce((sum, item) => sum + item.pendingInvites, 0)) },
        ]
      : [
          { label: bt("팀 역할", "Team roles"), value: "4" },
          { label: bt("작품 권한", "Project access"), value: bt("분리", "Separate") },
        ];
  const onboardingRouteState = onboarding ? { collaborationOnboarding: onboarding } : undefined;
  return <div data-testid="team-workspace-root" data-creator-workflow="team" data-route-ready="team-workspace" data-ui-experience={experienceLevel} className="min-h-dvh bg-canvas px-4 py-4 text-fg sm:py-6">
    <div className="mx-auto max-w-6xl space-y-5">
    <SceneHead
      scene="crew"
      size="strip"
      title={bt("사람·권한 관리", "People & access")}
      corner={<TeamAreaNavigation />}
      action={userId ? undefined : { label: bt("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "team-workspace", mode: "login" }) }}
      moreLabel={bt("더보기", "More")}
      more={[
        ...(workspaceId ? [{ label: bt("전체 팀", "All teams"), icon: UsersRound, to: "/team/people" }] : []),
        { label: bt("초대 코드로 참여", "Join with an invite code"), icon: Ticket, to: "/team/people/join" },
        { label: bt("조직 홈", "Organization"), icon: Building2, to: "/team/organization" },
        ...(userId ? [
          { label: bt("팀 관리 링크 복사", "Copy team link"), icon: Link2, onSelect: () => void handleCopyTeamUrl() },
          { label: bt("팀·구성원 현황 CSV", "Export team CSV"), icon: Download, onSelect: handleExportTeamCsv },
        ] : [{ label: bt("샘플 팀 권한 둘러보기", "Explore the sample team"), icon: BookOpen, to: "/production/projects/sample-project/settings" }]),
      ]}
    />
    {copiedTeamUrl === "idle" ? null : <p role="status" className="text-sm text-fg-2">{copiedTeamUrl === "copied" ? bt("팀 관리 링크 복사됨", "Copied link") : bt("복사하지 못했어요. 주소창에서 직접 복사해 주세요", "Copy failed. Copy it from the address bar")}</p>}
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-bad p-4"><span>{error}</span><button type="button" className="inline-flex min-h-11 items-center px-2 underline" onClick={() => setRefresh((value) => value + 1)}>{bt("새로고침", "Refresh")}</button></div>}
    {notice && <p role="status">{notice}</p>}
    {operationPolicy && !operationPolicy.features["team-workspace"].enabled && <p role="status">{operationPolicy.features["team-workspace"].reason} {bt("기존 자료 조회와 접근 회수는 계속할 수 있어요.", "Existing data reads and access recovery remain available.")}</p>}
    {!userId ? <SignedOutTeamIntro /> : <>
    {invitationLink && <Card title={bt("초대 링크가 준비됐어요", "Invite link ready")}><p className="mb-2 text-sm">{bt("이메일은 보내지 않았어요. 받을 사람에게 직접 전해 주세요. 인증된 수신자만 수락할 수 있어요.", "No email was sent. Share this directly with the recipient. Only a verified recipient can accept.")}</p>
      <input aria-label={bt("새 초대 링크", "New invite link")} readOnly value={invitationLink} className={`${fieldClass} w-full`} onFocus={(event) => event.currentTarget.select()} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => { void copyText(invitationLink).then((ok) => { if (ok) setNotice(bt("초대 링크를 복사했어요.", "Invite link copied.")); else setError(bt("링크를 복사하지 못했어요. 링크를 선택해 직접 복사해 주세요.", "Could not copy the link. Select it and copy it manually.")); }); }}>{bt("초대 링크 복사", "Copy invite link")}</button>
        <button type="button" className="inline-flex min-h-11 items-center px-2 underline" onClick={() => setInvitationLink("")}>{bt("링크 숨기기", "Hide link")}</button>
      </div></Card>}
    {loading && <p role="status">{bt("워크스페이스를 불러오는 중이에요.", "Loading the workspace…")}</p>}
    {onboarding && !workspaceId && <Card title={formatI18nTemplate(bt("{v0} 님 합류 설정", "{v0} — join setup"), { v0: onboarding.name })}>
      <ProductionHubDisclosure className="mt-0 border-0" label={bt("지원자 합류 안내", "Applicant join note")} count={2}>
        <p>{bt("합류를 확정한 지원자예요. 아래에서 들어갈 팀을 고르거나 새 워크스페이스를 만든 뒤, 팀 초대와 작품 권한을 이 화면에서 함께 설정하세요.", "This applicant confirmed joining. Pick a team below or create a workspace, then set team invites and project permissions on this screen.")}</p>
        <p className="text-fg-3">{formatI18nTemplate(bt("지원서 {v0} · 계정 {v1}", "Application {v0} · account {v1}"), { v0: onboarding.applicationId, v1: onboarding.userId })}</p>
      </ProductionHubDisclosure>
    </Card>}
    {!workspaceId && loading && items.length === 0 && userId && <TeamPeopleOverviewSkeleton />}
    {!workspaceId && !loading && items.length > 0 && <TeamPeopleOverviewStrip items={items} />}
    {!workspaceId && <Card title={bt("내 워크스페이스", "My workspaces")}><div className="grid gap-3 sm:grid-cols-2">
      {loading && items.length === 0 && <><WorkspaceListSkeletonCard /><WorkspaceListSkeletonCard /></>}
      {items.map((item) => <Link key={item.id} className={`flex min-h-11 items-center gap-3 rounded-2xl p-4 transition-colors hover:bg-raised motion-reduce:transition-none ${focusOutlineClass}`} style={ATELIER_WARM_STYLES.cardPaper} to={`/team/people/${item.id}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`} state={onboardingRouteState}>
        <ProductionAvatar name={item.name} size="lg" />
        <span className="min-w-0"><strong className="block truncate">{item.name}</strong><span className="mt-1 block text-sm tabular-nums text-fg-2 [word-break:keep-all]">{bt(ROLE_LABELS[item.role].ko, ROLE_LABELS[item.role].en)} · {formatI18nTemplate(bt("접근 가능한 작품 {v0}개 · 구성원 {v1}명", "{v0} accessible projects · {v1} member(s)"), { v0: item.projectCount, v1: item.memberCount })}</span></span></Link>)}
      {!loading && items.length === 0 && <div data-testid="team-people-empty" className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <div className="min-w-0">
          <p>{bt("아직 참여한 팀이 없어요. 새 팀을 만들거나 초대를 수락해 주세요.", "No teams yet. Create one or accept an invite.")}</p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a className="inline-flex min-h-11 items-center font-semibold underline" href="#team-create-workspace">{bt("새 팀 만들기", "Create a team")}</a>
            <Link className="inline-flex min-h-11 items-center font-semibold underline" to="/team/people/join">{bt("초대 코드로 참여", "Join with an invite code")}</Link>
          </div>
        </div>
      </div>}</div>
      <form id="team-create-workspace" className="mt-5 flex flex-wrap gap-3" onSubmit={(event: FormEvent) => { event.preventDefault(); void run(async () => { const result = await createTeamWorkspace(name); navigate(`/team/people/${result.workspaceId}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`, { state: onboardingRouteState }); }); }}>
        <label className="flex flex-col gap-2">{bt("새 워크스페이스 이름", "New workspace name")}<input required maxLength={20} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} /></label>
        <button disabled={busy || !name.trim() || !operationPolicy?.features["team-workspace"].enabled} className={`${buttonClass({ className: "min-h-11" })} self-end`} type="submit">{bt("워크스페이스 만들기", "Create workspace")}</button></form></Card>}
    {!workspaceId && <TeamRoleGuideDisclosure />}
    {loading && workspaceId && !detail && <WorkspaceDetailSkeleton />}
    {detail && <><section className="overflow-hidden rounded-2xl" style={ATELIER_WARM_STYLES.heroPaper}>
      <div className="h-1 w-full" style={ATELIER_WARM_STYLES.hairlineRibbon} aria-hidden="true" />
      <div className="space-y-4 p-5">
        <div>
          <h2 className="text-lg font-bold [word-break:keep-all]">{detail.workspace.name}</h2>
          <p className="mt-1 text-sm text-fg-2 [word-break:keep-all]">{bt("현재 역할:", "Current role:")} <strong className="font-semibold text-fg">{bt(ROLE_LABELS[detail.workspace.role].ko, ROLE_LABELS[detail.workspace.role].en)}</strong></p>
        </div>
        <nav aria-label={bt("사람·권한 바로가기", "People & access shortcuts")} className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {detail.workspace.role !== "guest" && <a className={`inline-flex min-h-11 items-center rounded underline [word-break:keep-all] ${focusOutlineClass}`} href="#team-people-members">{bt("구성원 보기", "View members")}</a>}
          {manager && <a className={`inline-flex min-h-11 items-center rounded underline [word-break:keep-all] ${focusOutlineClass}`} href="#team-invite">{bt("사람 초대하기", "Invite people")}</a>}
          {manager && <Link className={`inline-flex min-h-11 items-center rounded underline [word-break:keep-all] ${focusOutlineClass}`} to={`/team/people/${detail.workspace.id}/usage`}>{bt("사용량 확인", "View usage")}</Link>}
        </nav>
        <div className="space-y-3 border-t border-line/40 pt-3.5">
          <AtelierProcessRibbon />
          <AtelierTeamFlowStrip />
        </div>
        {manager && <details
          data-testid="team-rename-disclosure"
          className="group/team-invite rounded-xl bg-panel/75"
          open={renameOpen}
          onToggle={(event) => setRenameOpen(event.currentTarget.open)}
        >
          <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 text-sm font-semibold text-fg transition-colors hover:bg-raised motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden ${focusOutlineClass}`}>
            <span>{bt("팀 이름 바꾸기", "Rename team")}</span>
            <ChevronDown className="size-4 shrink-0 text-fg-2 transition-transform group-open/team-invite:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <form className="flex flex-wrap gap-3 border-t border-line/40 p-3.5" onSubmit={(event) => { event.preventDefault(); void run(() => command({ type: "rename", name })); }}>
            <label className="flex flex-col gap-2 text-sm font-semibold [word-break:keep-all]">{bt("팀 이름", "Team name")}<input required maxLength={20} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} /></label>
            <button type="submit" disabled={busy || !name.trim()} className={`${buttonClass({ variant: "outline", className: "min-h-11" })} self-end`}>{bt("이름 저장", "Save name")}</button>
          </form>
        </details>}
      </div>
    </section>
    {manager && onboarding && <Card title={formatI18nTemplate(bt("{v0} 님 프로젝트 합류", "{v0} — project join"), { v0: onboarding.name })}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("초대 이메일", "Invite email")}<input type="email" className={fieldClass} value={email} maxLength={320} placeholder={bt("지원자 이메일", "Applicant email")} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("팀 역할", "Team role")}<select className={fieldClass} value={inviteTierId} onChange={(event) => setInviteTierId(workspaceRoleTier(event.target.value).id)}>
          {WORKSPACE_ROLE_TIERS.filter((tier) => tier.id !== "admin").map((tier) => <option key={tier.id} value={tier.id}>{bt(tier.label.ko, tier.label.en)}</option>)}
          {detail.workspace.role === "owner" && WORKSPACE_ROLE_TIERS.filter((tier) => tier.id === "admin").map((tier) => <option key={tier.id} value={tier.id}>{bt(tier.label.ko, tier.label.en)}</option>)}
        </select></label>
        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("대상 작품", "Target project")}<select className={fieldClass} value={inviteProjectId} onChange={(event) => setInviteProjectId(event.target.value)}><option value="">{bt("작품 선택", "Select a project")}</option>{detail.projects.map((project) => <option key={project.id} value={project.workId}>{project.title}</option>)}</select></label>
        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("작품 권한", "Project permission")}<select className={fieldClass} value={onboardingProjectRole} onChange={(event) => setOnboardingProjectRole(event.target.value as StudioTeamAssignableRole)}>{(Object.keys(ASSIGNABLE_ROLE_LABELS) as StudioTeamAssignableRole[]).map((role) => <option key={role} value={role}>{bt(ASSIGNABLE_ROLE_LABELS[role].ko, ASSIGNABLE_ROLE_LABELS[role].en)}</option>)}</select></label>
      </div>
      <TierEnforcementNote tier={inviteTier} />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !email.trim()} className={buttonClass({ className: "min-h-11" })} onClick={() => { void run(() => command({ type: "invite", email, role: inviteTier.serverRole }, onboardingProject ? { kind: "project-space", projectId: onboardingProject.workId } : { kind: "team-lobby" })); }}>{bt("1. 팀 초대 링크 만들기", "1. Create team invite link")}</button>
        <button type="button" disabled={busy || !onboardingProject || onboardingProjectInvited} className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => { void run(inviteOnboardingProjectAccess); }}>{onboardingProjectInvited ? bt("2. 작품 권한 초대 완료", "2. Project-permission invite sent") : bt("2. 작품 권한 초대", "2. Send project-permission invite")}</button>
        {onboardingProject && <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to={`/production/projects/${onboardingProject.id}/production`}>{bt("3. 첫 작업 배정", "3. Assign first task")}</Link>}
      </div>
      {!onboarding.email && <p className="mt-3 text-xs text-warn">{bt("지원 연락처가 이메일 형식이 아니에요. 팀 초대에 쓸 이메일을 확인해서 입력해 주세요. 작품 권한 초대는 계정 ID로도 보낼 수 있어요.", "The applicant contact isn't an email address. Enter a team invite email. Project-permission invites can use the account ID.")}</p>}
      <ProductionHubDisclosure className="mt-3 border-0" label={bt("합류 순서·권한 분리 안내", "Join flow & permission note")} count={2}>
        <p>{bt("채용한 사람을 팀에 넣고, 작품 권한을 주고, 첫 작업을 맡기는 순서예요. 권한은 하나씩 따로 적용되고, 이 화면에서 차례대로 끝낼 수 있어요.", "Carry hiring results into team membership, project access, and a first task. Each permission applies separately and can be completed in order on this screen.")}</p>
        <p className="text-fg-3">{bt("팀에 들어왔다고 원고 접근 권한이 생기지는 않아요. 작품 권한 초대를 수락한 뒤 제작 보드에서 실제 담당 역할과 작업을 배정하세요.", "Team membership alone doesn't grant manuscript access. After the project-permission invite is accepted, assign real roles and tasks on the production board.")}</p>
      </ProductionHubDisclosure>
    </Card>}
    {detail.workspace.role !== "guest" && <Card id="team-people-members" title={bt("구성원", "Members")}>
      <div role="group" aria-label={bt("구성원 역할 필터", "Member role filter")} className="mb-3 flex flex-wrap gap-1.5">
        {(
          [
            { id: "all" as const, ko: "전체 역할", en: "All roles" },
            { id: "owner" as const, ko: ROLE_LABELS.owner.ko, en: ROLE_LABELS.owner.en },
            { id: "admin" as const, ko: ROLE_LABELS.admin.ko, en: ROLE_LABELS.admin.en },
            { id: "member" as const, ko: ROLE_LABELS.member.ko, en: ROLE_LABELS.member.en },
            { id: "guest" as const, ko: ROLE_LABELS.guest.ko, en: ROLE_LABELS.guest.en },
          ]
        ).map((roleOption) => (
          <button
            key={roleOption.id}
            type="button"
            data-testid={`team-member-role-filter-${roleOption.id}`}
            aria-pressed={memberRoleFilter === roleOption.id}
            onClick={() => selectMemberRoleFilter(roleOption.id)}
            className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${focusOutlineClass} ${
              memberRoleFilter === roleOption.id ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
            }`}
          >
            {bt(roleOption.ko, roleOption.en)}
          </button>
        ))}
      </div>
      <ul className="space-y-3">{visibleMembers.map((member) => <li key={member.userId} className="flex flex-wrap items-center gap-3 rounded-xl p-3" style={ATELIER_WARM_STYLES.cardPaper}>
      <ProductionAvatar name={member.displayName} imageUrl={member.userId === userId ? selfImageUrl : null} /><strong className="mr-auto">{member.displayName}</strong><span>{bt(ROLE_LABELS[member.role].ko, ROLE_LABELS[member.role].en)}</span>
      {manager && member.role !== "owner" && (detail.workspace.role === "owner" || member.role !== "admin") && <>
        <select aria-label={formatI18nTemplate(bt("{v0} 역할", "{v0} — role"), { v0: member.displayName })} disabled={busy} value={member.role} className={fieldClass} onChange={(event) => { const role = roleValue(event.target.value); void run(() => command({ type: "change-member-role", userId: member.userId, role })); }}>
          {detail.workspace.role === "owner" && <option value="admin">{bt(ROLE_LABELS.admin.ko, ROLE_LABELS.admin.en)}</option>}<option value="member">{bt(ROLE_LABELS.member.ko, ROLE_LABELS.member.en)}</option><option value="guest">{bt(ROLE_LABELS.guest.ko, ROLE_LABELS.guest.en)}</option></select>
        <button type="button" disabled={busy} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })} onClick={() => { if (window.confirm(bt("팀에서 제외할까요? 따로 준 작품 권한은 작품 설정에서 관리해 주세요.", "Removes them from the team. Project permissions granted separately are managed in project settings."))) void run(() => command({ type: "remove-member", userId: member.userId })); }}>{bt("팀에서 제외", "Remove from team")}</button>
        {detail.workspace.role === "owner" && <button type="button" disabled={busy} className={`inline-flex min-h-11 items-center rounded px-2 underline [word-break:keep-all] ${focusOutlineClass}`} onClick={() => { if (window.confirm(formatI18nTemplate(bt("{v0}에게 팀 소유권을 이전할까요? 작품 소유권은 바뀌지 않아요.", "Transfer team ownership to {v0}? Project ownership stays unchanged."), { v0: member.displayName }))) void run(() => command({ type: "transfer-owner", userId: member.userId })); }}>{bt("소유권 이전", "Transfer ownership")}</button>}
      </>}</li>)}</ul>
      {visibleMembers.length === 0 && <p className="rounded-xl p-4 text-sm text-fg-2 [word-break:keep-all]" style={ATELIER_WARM_STYLES.cardPaper}>{bt("선택한 역할에 해당하는 구성원이 없어요.", "No members match the selected role.")}</p>}
      <ProductionHubDisclosure className="mt-3 border-0" label={bt("역할 구분 안내", "How roles are enforced")}>
        <p>{bt("여기 보이는 역할은 워크스페이스 서버가 적용하는 네 단계로, 소유자, 관리자, 구성원, 게스트가 있어요. 편집자, 검수자, 뷰어 같은 세부 역할은 워크스페이스 서버에 없어서 작품별 권한에서 서버가 적용해요.", "Shown roles are the four tiers the workspace server enforces (owner, admin, member, guest). Granular roles (editor, reviewer, viewer) aren't in the workspace server contract — they're enforced per project.")}</p>
      </ProductionHubDisclosure></Card>}
    {detail.workspace.role !== "guest" && <MemberWorkAccessPanel members={detail.members} projects={detail.projects} workspaceRoleLabels={ROLE_LABELS} />}
    {manager && <Card id="team-invite" title={bt("구성원 초대", "Invite members")}><div className="mb-4 rounded-2xl p-3" style={ATELIER_WARM_STYLES.cardPaper}>
      <div className="flex gap-2 overflow-x-auto pb-1">{PRODUCTION_ROLE_PRESETS.map((preset) => <button key={preset.id} type="button" data-testid={`team-invite-preset-${preset.id}`} aria-pressed={invitePreset.id === preset.id} className={`min-h-11 shrink-0 rounded-lg border px-3 text-xs font-bold transition-colors motion-reduce:transition-none [word-break:keep-all] ${focusOutlineClass} ${invitePreset.id === preset.id ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"}`} onClick={() => { const next = new URLSearchParams(searchParams); next.set("rolePreset", preset.id); setSearchParams(next, { replace: true }); const tier = tierFromPreset(preset); setInviteTierId(tier.id); setInviteProjectRole(tier.projectRole); }}>{bt(preset.label, PRESET_LABELS_EN[preset.id])}</button>)}</div>
      <ProductionHubDisclosure className="mt-2 border-0" label={bt("프리셋 허용·차단 범위", "Preset permissions & scope")} count={4}>
        <p className="font-semibold text-fg">{bt("초대 프리셋: 초대할 사람의 권한 묶음을 고르세요. 초대하기 전에 실제 워크스페이스 역할과 할 수 있는 일을 확인할 수 있어요.", "Invite preset · pick a permission bundle for the invitee. Check the actual workspace role and allowed actions before inviting.")}</p>
        <p>{bt("허용:", "Allowed:")} {invitePreset.allowedActions.join(" · ")}</p>
        <p className="text-fg-3">{bt("차단·별도 승인:", "Blocked / needs approval:")} {invitePreset.blockedActions.join(" · ")}</p>
        <p>{formatI18nTemplate(bt("공정 범위: {v0}", "Process scope: {v0}"), { v0: bt(PRESET_PROCESS_SCOPE[invitePreset.id].ko, PRESET_PROCESS_SCOPE[invitePreset.id].en) })} {bt("· 미리보기 전용, 서버 적용 없음", "· not server-enforced (preset preview)")}</p>
        <p className="text-fg-3">{bt("프리셋의 프로젝트 역할과 공정 범위는 미리보기라서 이 화면에서는 서버가 적용하지 않아요. 이 초대는 워크스페이스 역할만 적용하고, 작품별 권한을 자동으로 넓히지 않아요.", "Preset project roles and process scopes are previews and aren't enforced by the server on this screen. This invite only applies the workspace role — it doesn't widen per-project permissions.")}</p>
      </ProductionHubDisclosure>
    </div><form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void run(async () => {
        await command({ type: "invite", email, role: inviteTier.serverRole });
        if (inviteProjectWorkId) {
          try {
            await inviteStudioTeamMember(inviteProjectWorkId, { identity: email.trim(), role: inviteProjectRole });
          } catch {
            setNotice(bt("팀 초대는 만들었지만 작품 권한 초대는 보내지 못했어요. 작품 설정에서 권한을 다시 부여해 주세요.", "Team invite created, but the project-permission invite failed. Grant it again in project settings."));
            return;
          }
          setNotice(bt("팀 초대와 작품 권한 초대를 함께 만들었어요. 작품의 세부 역할은 작품 서버에서 적용돼요.", "Created both the team invite and the project-permission invite. The granular project role is enforced by the project server."));
        }
      }); }}>
      <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("초대받을 이메일", "Invitee email")}<input type="email" required maxLength={320} className={fieldClass} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("초대 역할", "Invite role")}<select className={fieldClass} value={inviteTierId} onChange={(event) => { const tier = workspaceRoleTier(event.target.value); setInviteTierId(tier.id); setInviteProjectRole(tier.projectRole); }}>
        {WORKSPACE_ROLE_TIERS.filter((tier) => detail.workspace.role === "owner" || tier.id !== "admin").map((tier) => <option key={tier.id} value={tier.id}>{bt(tier.label.ko, tier.label.en)}</option>)}
      </select></label>
      <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("작품 권한 함께 부여(선택)", "Grant project permission too (optional)")}<select className={fieldClass} value={inviteProjectWorkId} onChange={(event) => setInviteProjectWorkId(event.target.value)}>
        <option value="">{bt("부여하지 않음", "Don't grant")}</option>{detail.projects.map((project) => <option key={project.id} value={project.workId}>{project.title}</option>)}
      </select></label>
      {inviteProjectWorkId && <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("작품 역할(작품 서버에서 적용)", "Project role (server-enforced)")}<select className={fieldClass} value={inviteProjectRole} onChange={(event) => setInviteProjectRole(event.target.value as StudioTeamAssignableRole)}>
        {(Object.keys(ASSIGNABLE_ROLE_LABELS) as StudioTeamAssignableRole[]).map((role) => <option key={role} value={role}>{bt(ASSIGNABLE_ROLE_LABELS[role].ko, ASSIGNABLE_ROLE_LABELS[role].en)}</option>)}
      </select></label>}
      <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("수락 후 입장 안내", "Landing after accept")}<select className={fieldClass} value={inviteEntryKind}
        onChange={(event) => setInviteEntryKind(event.target.value === "project-space" || event.target.value === "interview-waiting" ? event.target.value : "team-lobby")}>
        <option value="team-lobby">{bt("팀 로비", "Team lobby")}</option><option value="project-space">{bt("프로젝트 협업 공간", "Project space")}</option><option value="interview-waiting">{bt("면접·협업 대기실", "Interview waiting room")}</option>
      </select></label>
      {inviteEntryKind === "project-space" && <label className="flex flex-col gap-2 [word-break:keep-all]">{bt("입장할 프로젝트", "Project to join")}<select required className={fieldClass} value={inviteProjectId} onChange={(event) => setInviteProjectId(event.target.value)}>
        <option value="">{bt("프로젝트 선택", "Select a project")}</option>{detail.projects.map((project) => <option key={project.id} value={project.workId}>{project.title}</option>)}
      </select></label>}
      <button type="submit" disabled={busy || !email.trim() || (inviteEntryKind === "project-space" && !inviteProjectId)} className={buttonClass({ className: "min-h-11 [word-break:keep-all]" })}>{bt("초대 링크 만들기", "Create invite link")}</button></form>
      <div className="mt-3 rounded-xl px-3.5 py-2.5" style={ATELIER_WARM_STYLES.cardPaper}>
        <TierEnforcementNote tier={inviteTier} className="mt-0" />
      </div>
      <ul className="mt-4 space-y-2">{detail.invites.map((invitation) => <li key={invitation.id} className="flex flex-wrap items-center gap-3"><ProductionAvatar name={invitation.email} size="sm" /><span className="tabular-nums [word-break:keep-all]">{invitation.email} · {bt(ROLE_LABELS[invitation.role].ko, ROLE_LABELS[invitation.role].en)} · {bt("만료", "Expires")} {new Date(invitation.expiresAt).toLocaleDateString(getCurrentUiLocale())}</span>
        <button type="button" disabled={busy} className={`inline-flex min-h-11 items-center rounded px-2 underline [word-break:keep-all] ${focusOutlineClass}`} onClick={() => { if (window.confirm(formatI18nTemplate(bt("{v0} 님의 초대를 취소할까요? 발급된 링크는 쓸 수 없게 돼요. 다시 초대하면 새 링크가 발급돼요.", "Cancel the invite for {v0}? The issued link will stop working. Re-inviting creates a new link."), { v0: invitation.email }))) void run(() => command({ type: "revoke-invite", invitationId: invitation.id })); }}>{bt("초대 취소", "Cancel invite")}</button></li>)}</ul>
      {detail.invites.length === 0 && <p data-testid="team-invites-empty" className="mt-4 text-sm text-fg-2">{bt("아직 대기 중인 초대가 없어요. 위에서 초대 링크를 만들면 여기에 표시돼요.", "No pending invites yet. Invites you create above will appear here.")}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/40 pt-3">
        <Link className="inline-flex min-h-11 items-center font-semibold underline" to="/team/people/join">{bt("합류 시트 열기", "Open the join sheet")}</Link>
      </div>
      <ProductionHubDisclosure className="mt-2 border-0" label={bt("초대 링크 유효기간·합류 안내", "Invite link rules & join sheet")} count={2}>
        <p>{bt("초대 링크는 7일 동안 쓸 수 있고, 대기 중인 초대도 구성원 한도에 들어가요. 같은 이메일로 다시 발급하면 이전 링크는 쓸 수 없어요. 이메일은 자동으로 보내지 않아요. 입장 안내는 도착할 곳만 알려 주고 프로젝트 권한을 새로 주지 않아요.", "Valid for 7 days; pending invites count toward the member limit. Re-issuing for the same email invalidates the old link. No email is auto-sent. The landing guide only sets the destination — it doesn't grant project permissions.")}</p>
        <p>{bt("초대 링크를 열면 합류 시트로 이동해요. 링크를 받은 사람은 합류 시트에서 초대 코드를 확인하고 수락해요. 코드만 받은 사람은 같은 화면에서 직접 입력하면 돼요.", "Invite links open the join sheet, where recipients review the code and accept. Anyone with only a code can enter it on the same sheet.")}</p>
      </ProductionHubDisclosure></Card>}
    <Card title={bt("연결한 제작 프로젝트", "Linked projects")}>
      <ul className="space-y-3">{detail.projects.map((project) => <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3" style={ATELIER_WARM_STYLES.cardPaper}>
        <Link className="inline-flex min-h-11 items-center font-semibold underline" to={`/production/projects/${project.id}/overview`}>{project.title}</Link>
        {manager && <button type="button" disabled={busy} onClick={() => { if (window.confirm(bt("팀 연결만 해제할까요? 작품과 작품 권한은 그대로 남아요.", "This only unlinks the team. The project and its permissions stay."))) void run(() => command({ type: "detach-project", projectId: project.id })); }} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{bt("연결 해제", "Unlink")}</button>}</li>)}</ul>
      {detail.projects.length === 0 && <p className="text-sm">{bt("열어 볼 수 있는 연결 작품이 없어요.", "No linked projects you can access.")}</p>}
      {manager && <div className="mt-4"><label className="flex flex-col gap-2">{bt("소유한 프로젝트 연결", "Link an owned project")}<select aria-label={bt("연결할 프로젝트", "Project to link")} className={fieldClass} disabled={busy} value="" onChange={(event) => { const projectId = event.target.value; if (projectId) void run(() => command({ type: "attach-project", projectId })); }}>
        <option value="">{bt("기존 프로젝트 선택", "Choose an existing project")}</option>{available.filter((item) => !detail.projects.some((project) => project.id === item.projectId)).map((project) => <option key={project.projectId} value={project.projectId}>{project.title}</option>)}</select></label>
        <Link to="/studio" className="mt-3 inline-flex min-h-11 items-center underline">{bt("작품 라이브러리·작품별 권한 관리", "Project library & per-project permissions")}</Link></div>}
      <ProductionHubDisclosure className="mt-3 border-0" label={bt("작품 권한 분리 안내", "Project access note")}>
        <p>{bt("팀을 연결해도 작품 열람 권한이 자동으로 생기지 않아요. 작품별 기존 구성원과 비공개 원고 권한은 그대로예요.", "Linking a team doesn't auto-grant project view permissions. Existing per-project members and private manuscript permissions are kept.")}</p>
      </ProductionHubDisclosure></Card>
    {usage && <UsageCard usage={usage} />}
    {detail.workspace.role !== "owner" && <button type="button" disabled={busy} className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => { if (window.confirm(bt("이 워크스페이스에서 나갈까요? 따로 받은 작품 접근 권한은 그대로예요.", "Leave this workspace? Your separate project access stays."))) void run(() => command({ type: "remove-member", userId })); }}>{bt("워크스페이스 나가기", "Leave workspace")}</button>}
    </>}</>}
    <AtelierPageVisualHero
      testId="team-workspace-visual-hero"
      imageSrc="/brand/atelier-page-heroes/hero-team-workspace.webp"
      imageAlt={bt("햇살이 드는 작업실의 원목 제도대 주위에 세 명의 창작자가 모여 콘티 시트를 함께 검토하는 수채화 일러스트", "Watercolor studio where three creators gather around a wooden drafting table reviewing storyboard sheets")}
      eyebrow={bt("사람·권한", "People & access")}
      title={bt("한곳에서 팀과 작품 권한 정리", "Organize teams and project access")}
      subtitle={bt("팀 소속과 작품별 원고 권한을 분리해 안전하게 협업해요.", "Collaborate safely by keeping team membership separate from manuscript access.")}
      chips={heroChips}
      disclosureLabel={bt("팀 관리 운영 안내", "Workspace operation guide")}
      disclosureCount={1}
    >
      <p>{operationPolicy?.notice ?? bt("팀에 누가 있는지, 누가 어떤 작품을 열 수 있는지 정해요.", "Decide who is on the team and which projects each person can open.")}</p>
    </AtelierPageVisualHero>
    </div></div>;
}

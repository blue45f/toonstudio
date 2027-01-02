import "../studio-shell/creator-workflow-surfaces.css";
import { Download, LayoutDashboard, Link2, LogIn, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { TeamWorkspaceRole, TeamWorkspaceSummary } from "@toonstudio/contracts/production-workspace";
import {
  isOrganizationManager,
  type InvitableOrganizationRole,
  type OrganizationDetail,
  type OrganizationInvitePreview,
  type OrganizationSummary,
} from "@toonstudio/contracts/production-organization";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useApp } from "@/shared/lib/store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getApiErrorMessage } from "@/platform/api";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { listTeamWorkspaces } from "./team-workspace-api";
import { OrganizationBackupPanel } from "./OrganizationBackupPanel";
import {
  OrganizationRoleMatrixCard,
  OrganizationRollupCard,
  OrganizationServerRoadmapCard,
} from "./OrganizationRoleCards";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
import { CorporateBillingPanel } from "./CorporateBillingPanel";
import { CorporateQuotationPanel } from "./CorporateQuotationPanel";
import { TeamSubscriptionPanel } from "./TeamSubscriptionPanel";
import { OrganizationCreditPoolPanel } from "./OrganizationCreditPoolPanel";
import { OrgWorldviewPanel } from "./OrgWorldviewPanel";
import { OrganizationSsoPanel } from "./OrganizationSsoPanel";
import {
  acceptOrganizationInvite,
  commandOrganization,
  createOrganization,
  getOrganization,
  listOrganizations,
  previewOrganizationInvite,
} from "./organization-api";
import { organizationDirectory } from "./organization-directory";
import {
  buildOrganizationHomeCsv,
  downloadOrganizationHomeCsv,
  parseOrgMemberRoleFilterParam,
  type OrganizationMemberRoleFilter,
} from "./organization-home-csv";
import {
  ORGANIZATION_KIND_LABELS,
  ORGANIZATION_ROLE_LABELS,
  organizationRoleCan,
  summarizeOrganizationRollup,
  type LocalOrganizationState,
  type OrganizationKind,
  type OrganizationRole,
} from "./organization-model";

const WORKSPACE_ROLE_LABELS: Record<TeamWorkspaceRole, { readonly ko: string; readonly en: string }> = {
  owner: { ko: "소유자", en: "Owner" },
  admin: { ko: "관리자", en: "Admin" },
  member: { ko: "구성원", en: "Member" },
  guest: { ko: "게스트", en: "Guest" },
};

const ROLES: readonly OrganizationRole[] = ["owner", "admin", "manager", "member", "guest"];
const INVITABLE_ROLES: readonly InvitableOrganizationRole[] = ["admin", "manager", "member", "guest"];

const fieldClass = "min-h-11 rounded-lg border border-line bg-canvas px-3 text-fg";

function Card({ title, children, hidden = false }: { title: string; children: ReactNode; hidden?: boolean }) {
  return <section hidden={hidden} className="creator-workflow-panel rounded-2xl border border-line bg-card p-5"><h2 className="mb-4 text-lg font-bold [word-break:keep-all]">{title}</h2>{children}</section>;
}

function kindValue(value: string): OrganizationKind {
  return value === "company" || value === "team-circle" ? value : "studio";
}

export function OrganizationHomePage() {
  const userId = useApp((state) => state.userId);
  return <OrganizationConsole key={userId ?? "signed-out"} userId={userId} />;
}

function OrganizationConsole({ userId }: { userId: string | null }) {
  const bt = useBilingual("OrganizationHomePage");
  const [searchParams, setSearchParams] = useSearchParams();
  const memberRoleFilter = parseOrgMemberRoleFilterParam(searchParams.get("memberRole"));
  const [copiedOrgUrl, setCopiedOrgUrl] = useState<"idle" | "copied" | "failed">("idle");
  const { activeScreen } = useTaskScreen({ ids: ["teams", "members", "invite", "notices", "settings", "worldview", "sso", "billing", "quotation", "subscription"] as const, defaultScreen: "teams" });
  const screens = [
    { id: "teams", label: bt("팀·현황", "Teams & overview") }, { id: "members", label: bt("구성원·초대", "Members & invitations") },
    { id: "invite", label: bt("초대 수락", "Accept an invite") }, { id: "notices", label: bt("공지", "Notices") },
    { id: "worldview", label: bt("세계관·공유", "Worldview & sharing") },
    { id: "sso", label: bt("회사 계정 로그인", "Company account login") },
    { id: "billing", label: bt("법인 결제·세금계산서", "Corporate billing & tax invoices") },
    { id: "quotation", label: bt("법인 견적서", "Corporate quotations") },
    { id: "subscription", label: bt("팀 구독", "Team subscription") },
    { id: "settings", label: bt("프로필·백업", "Profile & backup") },
  ];
  const [organizations, setOrganizations] = useState<readonly OrganizationSummary[]>([]);
  const [detail, setDetail] = useState<OrganizationDetail | null>(null);
  const [workspaces, setWorkspaces] = useState<readonly TeamWorkspaceSummary[]>([]);
  const [legacy, setLegacy] = useState<LocalOrganizationState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OrganizationKind>("studio");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState(false);
  const [noticeBody, setNoticeBody] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InvitableOrganizationRole>("member");
  const [inviteToken, setInviteToken] = useState("");
  const [copiedInviteToken, setCopiedInviteToken] = useState<"idle" | "copied" | "failed">("idle");
  const [acceptToken, setAcceptToken] = useState("");
  const [preview, setPreview] = useState<OrganizationInvitePreview | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selectMemberRoleFilter = (nextRole: OrganizationMemberRoleFilter) => {
    setCopiedOrgUrl("idle");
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

  const handleCopyOrganizationUrl = async () => {
    const query = searchParams.toString();
    const url = `${window.location.origin}/team/organization${query ? `?${query}` : ""}`;
    const ok = await copyText(url);
    setCopiedOrgUrl(ok ? "copied" : "failed");
  };

  const handleCopyInviteToken = async () => {
    if (!inviteToken) return;
    setCopiedInviteToken((await copyText(inviteToken)) ? "copied" : "failed");
  };

  const handleExportOrganizationCsv = () => {
    const csv = buildOrganizationHomeCsv(organizations, detail, workspaces, memberRoleFilter);
    downloadOrganizationHomeCsv("toonstudio-organization-rollup.csv", csv);
  };

  function selectOrganization(id: string | null) {
    selectedIdRef.current = id;
    setSelectedId(id);
  }

  useEffect(() => {
    if (!userId) { setLoading(false); return; }
    let active = true;
    setLoading(true); setError("");
    setLegacy(organizationDirectory.load(userId));
    void (async () => {
      try {
        const [orgResult, teamResult] = await Promise.all([listOrganizations(), listTeamWorkspaces()]);
        if (!active) return;
        setOrganizations(orgResult.organizations);
        setWorkspaces(teamResult.workspaces);
        const kept = selectedIdRef.current;
        const targetId = kept && orgResult.organizations.some((org) => org.id === kept)
          ? kept
          : orgResult.organizations[0]?.id ?? null;
        selectOrganization(targetId);
        setDetail(targetId ? await getOrganization(targetId) : null);
      } catch (cause) {
        const message = await getApiErrorMessage(cause, bt("조직 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "Couldn't load organization data."));
        if (active) setError(message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [bt, userId, refresh]);

  async function switchOrganization(id: string) {
    selectOrganization(id);
    setEditing(false);
    setPreview(null);
    setInviteToken("");
    setCopiedInviteToken("idle");
    setLoading(true);
    try {
      const nextDetail = await getOrganization(id);
      if (selectedIdRef.current !== id) return;
      setDetail(nextDetail);
    } catch (cause) {
      if (selectedIdRef.current !== id) return;
      setError(await getApiErrorMessage(cause, bt("조직 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "Couldn't load organization data.")));
    } finally {
      if (selectedIdRef.current === id) setLoading(false);
    }
  }

  async function runMutation(action: () => Promise<unknown>, successMessage: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError("");
    try {
      await action();
      setNotice(successMessage);
      setRefresh((value) => value + 1);
      return true;
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.", "Couldn't process that request.")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const profile = detail?.organization ?? null;
  const myRole = profile?.role ?? null;
  const canEdit = myRole ? organizationRoleCan(myRole, "edit-profile") : false;
  const canLinks = myRole ? organizationRoleCan(myRole, "manage-links") : false;
  const canNotice = myRole ? organizationRoleCan(myRole, "post-notice") : false;
  const canRollup = myRole ? organizationRoleCan(myRole, "view-rollup") : false;
  const canManageMembers = myRole ? isOrganizationManager(myRole) : false;
  const rollup = detail ? summarizeOrganizationRollup(workspaces, detail.linkedWorkspaceIds) : null;
  const visibleMembers = detail
    ? memberRoleFilter === "all"
      ? detail.members
      : detail.members.filter((m) => m.role === memberRoleFilter)
    : [];

  function submitProfile(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    if (detail && profile) {
      void runMutation(
        () => commandOrganization(profile.id, profile.revision, { type: "update-profile", name: trimmed, kind, description: description.trim() }),
        bt("조직 프로필을 저장했어요.", "Organization profile saved."),
      ).then((saved) => { if (saved) setEditing(false); });
    } else {
      void runMutation(async () => {
        const created = await createOrganization({ name: trimmed, kind, description: description.trim() });
        selectOrganization(created.organizationId);
      }, bt("조직을 만들었어요. 아래에서 소속 팀을 연결해 보세요.", "Organization created. Link your teams below."));
    }
  }

  function startEdit() {
    if (!profile) return;
    setName(profile.name); setKind(profile.kind); setDescription(profile.description); setEditing(true);
  }

  function submitNotice(event: FormEvent) {
    event.preventDefault();
    if (!detail || !profile) return;
    const body = noticeBody.trim();
    if (!body || busy) return;
    void runMutation(
      () => commandOrganization(profile.id, profile.revision, { type: "post-notice", body }),
      bt("공지를 등록했어요.", "Notice posted."),
    ).then((posted) => { if (posted) setNoticeBody(""); });
  }

  function submitInvite(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    const email = inviteEmail.trim();
    if (!email || busy) return;
    setBusy(true); setError(""); setCopiedInviteToken("idle");
    void (async () => {
      try {
        const result = await commandOrganization(profile.id, profile.revision, { type: "invite", email, role: inviteRole });
        setInviteToken(result.token ?? "");
        setInviteEmail("");
        setNotice(bt("초대를 만들었어요. 아래 토큰을 초대할 분에게 직접 전해 주세요.", "Invite created. Share the token below with the invitee directly."));
        setRefresh((value) => value + 1);
      } catch (cause) {
        setError(await getApiErrorMessage(cause, bt("초대를 만들지 못했어요. 잠시 후 다시 시도해 주세요.", "Couldn't create the invite.")));
      } finally {
        setBusy(false);
      }
    })();
  }

  async function submitPreview(event: FormEvent) {
    event.preventDefault();
    const token = acceptToken.trim();
    if (!token || busy) return;
    setBusy(true); setError("");
    try {
      setPreview(await previewOrganizationInvite(token));
    } catch (cause) {
      setPreview(null);
      setError(await getApiErrorMessage(cause, bt("쓸 수 있는 초대가 없어요. 초대받은 이메일로 로그인해 주세요.", "No usable invite. Sign in with the invited email.")));
    } finally {
      setBusy(false);
    }
  }

  async function submitAccept() {
    const token = acceptToken.trim();
    if (!token || busy) return;
    setBusy(true); setError("");
    try {
      const result = await acceptOrganizationInvite(token);
      selectOrganization(result.organizationId);
      setAcceptToken("");
      setPreview(null);
      setNotice(bt("조직에 합류했어요.", "You've joined the organization."));
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("초대를 수락하지 못했어요. 토큰을 확인하고 다시 시도해 주세요.", "Couldn't accept the invite.")));
    } finally {
      setBusy(false);
    }
  }

  async function importLegacy() {
    if (!legacy?.profile || busy) return;
    setBusy(true); setError("");
    try {
      const created = await createOrganization({ name: legacy.profile.name, kind: legacy.profile.kind, description: legacy.profile.description });
      let revision = created.revision;
      for (const workspaceId of legacy.linkedWorkspaceIds) {
        try {
          const linked = await commandOrganization(created.organizationId, revision, { type: "link-workspace", workspaceId });
          revision = linked.revision;
        } catch {
          // 권한이 없는 팀 연결은 건너뛴다.
        }
      }
      for (const item of [...legacy.notices].reverse()) {
        try {
          const posted = await commandOrganization(created.organizationId, revision, { type: "post-notice", body: item.body });
          revision = posted.revision;
        } catch {
          break;
        }
      }
      selectOrganization(created.organizationId);
      setNotice(bt("이 기기의 조직을 서버로 옮겼어요. 이제 어느 기기에서든 같은 조직이 보여요.", "Your on-device organization was imported to the server. It now looks the same on every device."));
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("조직을 가져오지 못했어요. 이 기기의 조직 정보는 그대로 있어요. 잠시 후 다시 시도해 주세요.", "Couldn't import the organization.")));
    } finally {
      setBusy(false);
    }
  }

  const profileForm = (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitProfile}>
      <label className="flex flex-col gap-2 text-sm font-semibold">{bt("조직 이름", "Organization name")}
        <input required maxLength={40} className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} placeholder={bt("예: 희준 스튜디오", "e.g. Heejun Studio")} /></label>
      <label className="flex flex-col gap-2 text-sm font-semibold">{bt("조직 종류", "Organization type")}
        <select className={fieldClass} value={kind} onChange={(event) => setKind(kindValue(event.target.value))}>
          {(Object.keys(ORGANIZATION_KIND_LABELS) as OrganizationKind[]).map((value) => (
            <option key={value} value={value}>{bt(ORGANIZATION_KIND_LABELS[value].ko, ORGANIZATION_KIND_LABELS[value].en)}</option>
          ))}
        </select></label>
      <label className="flex flex-col gap-2 text-sm font-semibold sm:col-span-2">{bt("소개", "Description")}
        <textarea maxLength={200} rows={2} className="rounded-lg border border-line bg-canvas px-3 py-2 text-fg" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={bt("어떤 작품을 만드는 조직인지 짧게 적어 주세요.", "A short line about what this organization makes.")} /></label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={!name.trim() || busy} className={buttonClass({ className: "min-h-11" })}>{profile ? bt("프로필 저장", "Save profile") : bt("조직 만들기", "Create organization")}</button>
        {profile && editing && <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => setEditing(false)}>{bt("취소", "Cancel")}</button>}
      </div>
    </form>
  );

  const heroChips = userId && profile && rollup && canRollup
    ? [
        { label: bt("소속 팀", "Teams"), value: String(rollup.teams.length) },
        { label: bt("작품", "Projects"), value: String(rollup.projectCount) },
        { label: bt("대기 초대", "Pending"), value: String(rollup.pendingInvites) },
      ]
    : [
        { label: bt("조직 역할", "Org roles"), value: "5" },
        { label: bt("원고 권한", "Manuscript access"), value: bt("분리", "Separate") },
      ];

  return (
    <div data-creator-workflow="organization" data-route-ready="organization-home" className="min-h-dvh bg-canvas px-4 py-4 text-fg sm:py-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <SceneHead
          scene="archbridge"
          size="strip"
          title={bt("조직", "Organization")}
          corner={<TeamAreaNavigation />}
          action={userId ? undefined : { label: bt("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "organization-home", mode: "login" }) }}
          moreLabel={bt("더보기", "More")}
          more={[
            { label: bt("사람·권한 관리", "People & access"), icon: UsersRound, to: "/team/people" },
            { label: bt("협업 홈", "Collaboration home"), icon: LayoutDashboard, to: "/team" },
            ...(userId ? [
              { label: bt("조직 화면 링크 복사", "Copy organization link"), icon: Link2, onSelect: () => void handleCopyOrganizationUrl() },
              { label: bt("조직·팀 현황 CSV", "Export organization CSV"), icon: Download, onSelect: handleExportOrganizationCsv },
            ] : []),
          ]}
        >
          <SceneSwitch
            label={bt("조직 작업 선택", "Organization task")}
            items={screens.map((screen) => {
              const next = new URLSearchParams(searchParams);
              if (screen.id === "teams") next.delete("view");
              else next.set("view", screen.id);
              const query = next.toString();
              return { ...screen, to: `/team/organization${query ? `?${query}` : ""}`, active: screen.id === activeScreen };
            })}
          />
        </SceneHead>
        {copiedOrgUrl === "idle" ? null : <p role="status" className="text-sm text-fg-2 [word-break:keep-all]">{copiedOrgUrl === "copied" ? bt("조직 화면 링크 복사됨", "Copied link") : bt("복사하지 못했어요. 주소창에서 직접 복사해 주세요", "Copy failed. Copy it from the address bar")}</p>}
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-organization-home.webp"
          imageAlt={bt("위층 제도실과 아래층 서재 회의실이 한 지붕 아래 놓인 2층 한옥풍 스튜디오 단면 수채화 일러스트", "Cutaway watercolor of a two-story hanok-inspired studio linking an upper drawing floor with a lower library meeting room")}
          eyebrow={bt("회사·스튜디오", "Company & studio")}
          title={bt("여러 팀을 한 지붕 아래로", "One roof for your studio teams")}
          subtitle={bt("조직은 팀을 묶어 보기만 하고 원고 권한은 건드리지 않아요.", "Group teams without changing project permissions.")}
          chips={heroChips}
          disclosureLabel={bt("조직 범위·권한 안내", "Organization scope & permissions")}
          disclosureCount={1}
        >
          <p className="[word-break:keep-all]">
            {bt("회사나 스튜디오 단위로 팀과 작품 현황을 모아 봐요. 조직은 기존 팀(워크스페이스)을 묶기만 하고, 팀과 작품 권한은 바꾸지 않아요.",
              "See your teams and projects rolled up at company or studio level. An organization only links existing teams (workspaces) — team and project permission contracts stay exactly as they are.")}
          </p>
        </AtelierPageVisualHero>

        {error && (
          <div role="alert" className="rounded-xl border border-bad p-4 [word-break:keep-all]">
            {error}
            <button type="button" className="ml-3 inline-flex min-h-11 items-center rounded-lg px-2.5 underline hover:bg-raised" onClick={() => setRefresh((value) => value + 1)}>{bt("다시 시도", "Retry")}</button>
          </div>
        )}
        {notice && <p role="status" className="rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-sm font-semibold text-fg [word-break:keep-all]">{notice}</p>}

        {!userId ? (
          <>
            <StatePicture className="mt-8" art="key" title={bt("로그인하면 팀을 조직으로 묶을 수 있어요", "Sign in to group your teams")} />
            <PageExtra>
              <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt("조직은 회사나 스튜디오별로 팀을 묶어요. 먼저 팀을 만든 뒤 이 화면에서 조직에 연결하세요.", "An organization groups things at company or studio level. Create a team first, then link it here.")}</p>
            </PageExtra>
          </>
        ) : (
          <>
            <div hidden={activeScreen !== "settings"}>
              <ProductionHubDisclosure className="mt-0" label={bt("저장 위치·원고 권한 분리 안내", "Storage & manuscript access note")}>
                <p className="[word-break:keep-all]">
                  {bt("조직 프로필, 연결, 구성원, 공지는 서버에 저장돼서 로그인한 기기 어디서나 똑같이 보여요. 조직 역할 권한은 서버가 직접 확인해요. 조직에 소속돼도 원고 접근 권한은 생기지 않아요. 작품 권한은 지금처럼 작품마다 따로 줘요.",
                    "The organization profile, links, members, and notices live on the server, so they look the same on every signed-in device. Organization roles are enforced by the server. Belonging to an organization never grants manuscript access — project permissions are still granted per project, as today.")}
                </p>
              </ProductionHubDisclosure>
            </div>

            {loading && <p role="status">{bt("조직 정보를 불러오는 중이에요.", "Loading organization…")}</p>}

            {organizations.length > 1 && (
              <Card title={bt("소속 조직", "Your organizations")}>
                <ul className="flex flex-wrap gap-2">
                  {organizations.map((org) => (
                    <li key={org.id}>
                      <button type="button" aria-pressed={org.id === selectedId} className={buttonClass({ variant: org.id === selectedId ? "solid" : "outline", size: "sm", className: "min-h-11" })} onClick={() => void switchOrganization(org.id)}>
                        {org.name} · {bt(ORGANIZATION_ROLE_LABELS[org.role].ko, ORGANIZATION_ROLE_LABELS[org.role].en)}
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {!detail && organizations.length === 0 && legacy?.profile && (
              <Card hidden={activeScreen !== "settings"} title={bt("이 기기의 조직 가져오기", "Import the organization on this device")}>
                <p className="text-sm leading-6 text-fg-2">{formatI18nTemplate(bt("\"{v0}\" 조직이 이 기기에만 저장돼 있어요. 서버로 가져오면 구성원을 초대하고 여러 기기에서 함께 쓸 수 있어요.", "An organization \"{v0}\" is stored only on this device. Import it to the server to unlock member invites and cross-device sync."), { v0: legacy.profile.name })}</p>
                <button type="button" disabled={busy} className={`${buttonClass({ className: "min-h-11" })} mt-4`} onClick={() => void importLegacy()}>{bt("서버로 가져오기", "Import to server")}</button>
              </Card>
            )}

            <Card hidden={Boolean(profile) && canRollup && activeScreen !== "settings"} title={bt("조직 프로필", "Organization profile")}>
              {profile && !editing ? (
                <div>
                  <p className="text-xl font-bold">{profile.name}</p>
                  <p className="mt-1 text-sm text-fg-2">{bt(ORGANIZATION_KIND_LABELS[profile.kind].ko, ORGANIZATION_KIND_LABELS[profile.kind].en)}{myRole && <> · {bt("내 역할", "Your role")}: {bt(ORGANIZATION_ROLE_LABELS[myRole].ko, ORGANIZATION_ROLE_LABELS[myRole].en)}</>}</p>
                  {profile.description && <p className="mt-2 text-sm leading-6 text-fg-2">{profile.description}</p>}
                  {canEdit && <button type="button" className={`${buttonClass({ variant: "outline", className: "min-h-11" })} mt-4`} onClick={startEdit}>{bt("프로필 편집", "Edit profile")}</button>}
                </div>
              ) : (
                <>
                  {!profile && !loading && <p className="mb-4 text-sm leading-6 text-fg-2">{bt("아직 만든 조직이 없어요. 회사나 스튜디오 이름으로 조직을 만들면 소속 팀을 한곳에 묶을 수 있어요.", "No organization yet. Create one under your company or studio name to group your teams in one place.")}</p>}
                  {!loading && (!profile || canEdit) && profileForm}
                </>
              )}
            </Card>

            {profile && rollup && canRollup && (
              <OrganizationRollupCard hidden={activeScreen !== "teams"} rollup={rollup} />
            )}

            {profile && detail && canRollup && (
              <Card hidden={activeScreen !== "settings"} title={bt("조직 백업·내보내기", "Organization backup & export")}>
                <OrganizationBackupPanel
                  local={{
                    profile,
                    notices: detail.notices,
                    linkedWorkspaceIds: detail.linkedWorkspaceIds,
                  }}
                  linkedTeams={rollup?.teams ?? []}
                />
              </Card>
            )}

            {detail && canRollup && (
              <Card hidden={activeScreen !== "teams"} title={bt("팀 연결", "Link teams")}>
                {!canLinks && <p className="mb-3 text-xs leading-6 text-fg-3 [word-break:keep-all]">{bt("팀 연결·해제는 조직 소유자와 운영 관리자만 바꿀 수 있어요.", "Only organization owners and admins can link or unlink teams.")}</p>}
                {workspaces.length === 0 && !loading && (
                  <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt("아직 참여한 팀이 없어요. 팀을 만들거나 초대를 수락하면 여기서 조직에 연결할 수 있어요.", "No teams yet. Create a team or accept an invite, then link it to this organization here.")} <Link className="inline-flex min-h-11 items-center underline" to="/team/people">{bt("팀 관리로 이동", "Go to team management")}</Link></p>
                )}
                <ul className="space-y-3">
                  {workspaces.map((workspace) => {
                    const linked = detail.linkedWorkspaceIds.includes(workspace.id);
                    return (
                      <li key={workspace.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                        <strong className="mr-auto">{workspace.name}</strong>
                        <span className="text-sm text-fg-2">{bt(WORKSPACE_ROLE_LABELS[workspace.role].ko, WORKSPACE_ROLE_LABELS[workspace.role].en)} · {formatI18nTemplate(bt("작품 {v0}개 · 구성원 {v1}명", "{v0} project(s) · {v1} member(s)"), { v0: workspace.projectCount, v1: workspace.memberCount })}</span>
                        <Link className="inline-flex min-h-11 items-center px-2 underline" to={`/team/people/${workspace.id}`}>{bt("팀 열기", "Open team")}</Link>
                        <button
                          type="button"
                          aria-pressed={linked}
                          disabled={!canLinks || busy}
                          className={buttonClass({ variant: linked ? "outline" : "solid", size: "sm", className: "min-h-11" })}
                          onClick={() => void runMutation(
                            () => commandOrganization(detail.organization.id, detail.organization.revision, { type: linked ? "unlink-workspace" : "link-workspace", workspaceId: workspace.id }),
                            linked ? bt("팀 연결을 해제했어요.", "Team unlinked.") : bt("팀을 조직에 연결했어요.", "Team linked to the organization."),
                          )}
                        >
                          {linked ? bt("연결 해제", "Unlink") : bt("조직에 연결", "Link to organization")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <ProductionHubDisclosure label={bt("팀 연결 범위 안내", "Team linking scope")}>
                  <p>{bt("연결은 조직 홈에서 모아 볼 범위만 정해요. 팀의 소유자, 구성원, 작품 권한은 바뀌지 않아요.", "Linking only sets what this organization home rolls up. Team ownership, members, and project permissions don't change.")}</p>
                </ProductionHubDisclosure>
              </Card>
            )}

            {detail && myRole === "guest" && !["teams", "invite", "settings"].includes(activeScreen) && (
              <Card title={bt("접근 권한 안내", "Access notice")}>
                <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
                  {bt("게스트 역할은 조직 프로필과 초대 수락만 볼 수 있어요. 이 메뉴를 쓰려면 조직 관리자에게 역할 변경을 요청해 주세요.", "Guests can view the organization profile and accept invites only. Ask an organization admin to upgrade your role to use this tab.")}
                </p>
              </Card>
            )}

            {detail && myRole && myRole !== "guest" && activeScreen === "worldview" && (
              <Card title={bt("조직 세계관·공유 소재", "Organization worldview & shared assets")}>
                <OrgWorldviewPanel organizationId={detail.organization.id} myRole={myRole} />
              </Card>
            )}

            {detail && myRole && myRole !== "guest" && activeScreen === "sso" && (
              <Card title={bt("회사 계정으로 한 번에 로그인", "Sign in with your company account")}>
                <OrganizationSsoPanel organizationId={detail.organization.id} myRole={myRole} />
              </Card>
            )}

            {detail && myRole && myRole !== "guest" && activeScreen === "billing" && (
              <Card title={bt("법인 결제·세금계산서", "Corporate billing & tax invoices")}>
                <CorporateBillingPanel organizationId={detail.organization.id} myRole={myRole} />
              </Card>
            )}

            {detail && myRole && myRole !== "guest" && activeScreen === "quotation" && (
              <Card title={bt("법인 견적서", "Corporate quotations")}>
                <CorporateQuotationPanel organizationId={detail.organization.id} myRole={myRole} />
              </Card>
            )}

            {detail && myRole && myRole !== "guest" && activeScreen === "subscription" && (
              <Card title={bt("팀 구독", "Team subscription")}>
                <TeamSubscriptionPanel organizationId={detail.organization.id} myRole={myRole} />
                <div className="mt-6 border-t border-line pt-6">
                  <OrganizationCreditPoolPanel
                    organizationId={detail.organization.id}
                    myRole={myRole}
                    members={detail.members}
                  />
                </div>
              </Card>
            )}

            {detail && myRole !== "guest" && (
              <Card hidden={activeScreen !== "members"} title={bt("조직 구성원", "Organization members")}>
                <div role="group" aria-label={bt("조직 구성원 역할 필터", "Organization member role filter")} className="mb-3 flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "all" as const, ko: "전체 역할", en: "All roles" },
                      ...ROLES.map((r) => ({ id: r, ko: ORGANIZATION_ROLE_LABELS[r].ko, en: ORGANIZATION_ROLE_LABELS[r].en })),
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={memberRoleFilter === opt.id}
                      onClick={() => selectMemberRoleFilter(opt.id)}
                      className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                        memberRoleFilter === opt.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
                      }`}
                    >
                      {bt(opt.ko, opt.en)}
                    </button>
                  ))}
                </div>
                <ul className="space-y-3">
                  {visibleMembers.map((member) => (
                    <li key={member.userId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                      <strong className="mr-auto">{member.displayName}{member.userId === userId && <span className="ml-2 text-xs text-fg-3">{bt("(나)", "(you)")}</span>}</strong>
                      <span className="text-sm text-fg-2">{bt(ORGANIZATION_ROLE_LABELS[member.role].ko, ORGANIZATION_ROLE_LABELS[member.role].en)}</span>
                      {canManageMembers && member.role !== "owner" && (
                        <>
                          <label className="sr-only" htmlFor={`org-role-${member.userId}`}>{bt("역할 변경", "Change role")}</label>
                          <select
                            id={`org-role-${member.userId}`}
                            className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg"
                            value={member.role}
                            disabled={busy}
                            onChange={(event) => void runMutation(
                              () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "change-member-role", userId: member.userId, role: event.target.value as InvitableOrganizationRole }),
                              bt("구성원 역할을 바꿨어요.", "Member role updated."),
                            )}
                          >
                            {INVITABLE_ROLES.map((role) => (
                              <option key={role} value={role}>{bt(ORGANIZATION_ROLE_LABELS[role].ko, ORGANIZATION_ROLE_LABELS[role].en)}</option>
                            ))}
                          </select>
                          <button type="button" disabled={busy} className="inline-flex min-h-11 items-center px-2 underline" onClick={() => void runMutation(
                            () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "remove-member", userId: member.userId }),
                            bt("구성원을 내보냈어요.", "Member removed."),
                          )}>{bt("내보내기", "Remove")}</button>
                          {myRole === "owner" && (
                            <button type="button" disabled={busy} className="inline-flex min-h-11 items-center px-2 underline" onClick={() => {
                              if (!window.confirm(bt("대표 권한을 이 구성원에게 넘길까요? 회원님은 운영 관리자가 돼요.", "Transfer the owner role to this member? You will become an admin."))) return;
                              void runMutation(
                                () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "transfer-owner", userId: member.userId }),
                                bt("대표 권한을 넘겼어요.", "Ownership transferred."),
                              );
                            }}>{bt("대표로 이전", "Make owner")}</button>
                          )}
                        </>
                      )}
                      {member.userId === userId && member.role !== "owner" && (
                        <button type="button" disabled={busy} className="inline-flex min-h-11 items-center px-2 underline" onClick={() => void runMutation(
                          () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "remove-member", userId: member.userId }),
                          bt("조직에서 나갔어요.", "You left the organization."),
                        )}>{bt("나가기", "Leave")}</button>
                      )}
                    </li>
                  ))}
                </ul>
                {visibleMembers.length === 0 && (
                  <p className="rounded-lg border border-dashed border-line p-4 text-sm text-fg-2">
                    {bt("선택한 역할에 해당하는 조직 구성원이 없어요.", "No organization members match the selected role.")}
                  </p>
                )}

                {canManageMembers && (() => {
                  const usedSeats = detail.organization.memberCount + detail.organization.pendingInvites;
                  const memberLimit = detail.organization.memberLimit;
                  const seatSuspended = memberLimit === 0;
                  const seatFull = memberLimit !== undefined && usedSeats >= memberLimit;
                  return (
                    <>
                      {memberLimit !== undefined && (
                        <p id="org-seat-limit-status" role="status" className={`mt-5 rounded-lg border p-3 text-xs leading-5 [word-break:keep-all] ${seatFull ? "border-warn/40 bg-warn/10 text-fg" : "border-line bg-panel text-fg-2"}`}>
                          {seatSuspended
                            ? bt("팀 구독이 중단되어 새 초대를 만들 수 없어요. 팀 구독 탭에서 상태를 확인해 주세요.", "New invites are paused because the team subscription is suspended. Check the Team subscription tab.")
                            : formatI18nTemplate(
                              bt("현재 인원 {v0}명 / 상한 {v1}석 (대기 초대 {v2}건 포함 {v3}/{v1}석){v4}", "Members {v0} / limit {v1} seats (including {v2} pending: {v3}/{v1}){v4}"),
                              {
                                v0: detail.organization.memberCount,
                                v1: memberLimit,
                                v2: detail.organization.pendingInvites,
                                v3: usedSeats,
                                v4: seatFull ? bt(" · 좌석이 가득 찼어요.", " · Seat limit reached.") : "",
                              },
                            )}
                        </p>
                      )}
                      <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={submitInvite}>
                        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("이메일로 초대", "Invite by email")}
                          <input type="email" required autoComplete="off" maxLength={320} className={fieldClass} value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="name@example.com" /></label>
                        <label className="flex flex-col gap-2 text-sm font-semibold">{bt("부여할 역할", "Role to grant")}
                          <select className={fieldClass} value={inviteRole} onChange={(event) => setInviteRole(event.target.value as InvitableOrganizationRole)}>
                            {INVITABLE_ROLES.map((role) => (
                              <option key={role} value={role} disabled={role === "admin" && myRole !== "owner"}>{bt(ORGANIZATION_ROLE_LABELS[role].ko, ORGANIZATION_ROLE_LABELS[role].en)}</option>
                            ))}
                          </select></label>
                        <button type="submit" disabled={!inviteEmail.trim() || busy || seatFull} aria-describedby={memberLimit !== undefined ? "org-seat-limit-status" : undefined} className={`${buttonClass({ className: "min-h-11" })} self-end`}>{bt("초대 만들기", "Create invite")}</button>
                      </form>
                      {inviteToken && (
                        <div className="mt-3 rounded-lg border border-line p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold [word-break:keep-all]">{bt("초대 토큰 (한 번만 보여요)", "Invite token (shown once)")}</p>
                            <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} onClick={() => void handleCopyInviteToken()}>
                              {copiedInviteToken === "copied" ? bt("토큰 복사됨", "Token copied") : bt("토큰 복사", "Copy token")}
                            </button>
                          </div>
                          <code className="mt-1 block break-all text-sm">{inviteToken}</code>
                          {copiedInviteToken !== "idle" && (
                            <p role="status" className="mt-1.5 text-xs font-medium text-fg-2 [word-break:keep-all]">
                              {copiedInviteToken === "copied" ? bt("초대 토큰을 클립보드에 복사했어요.", "Invite token copied to clipboard.") : bt("복사하지 못했어요. 위 토큰을 직접 선택해 복사해 주세요.", "Copy failed. Select and copy the token above.")}
                            </p>
                          )}
                          <p className="mt-1 text-xs leading-6 text-fg-3 [word-break:keep-all]">{bt("초대할 분에게 이 토큰을 직접 전해 주세요. 받은 분이 이 화면 아래 '초대 수락'에 토큰을 붙여 넣으면 합류해요. 토큰은 7일 동안 쓸 수 있어요.", "Share this token with the invitee directly. They paste it into “Accept an invite” below to join. The token is valid for 7 days.")}</p>
                        </div>
                      )}
                      {detail.invites.length > 0 && (
                        <ul className="mt-4 space-y-2">
                          {detail.invites.map((invite) => (
                            <li key={invite.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                              <span className="mr-auto">{invite.email} · {bt(ORGANIZATION_ROLE_LABELS[invite.role].ko, ORGANIZATION_ROLE_LABELS[invite.role].en)}</span>
                              <span className="text-fg-3">{new Date(invite.expiresAt).toLocaleDateString(getCurrentUiLocale())} {bt("만료", "expires")}</span>
                              <button type="button" disabled={busy} className="inline-flex min-h-11 items-center px-2 underline" onClick={() => void runMutation(
                                () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "revoke-invite", invitationId: invite.id }),
                                bt("초대를 취소했어요.", "Invite revoked."),
                              )}>{bt("초대 취소", "Revoke")}</button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  );
                })()}
              </Card>
            )}

            <Card hidden={activeScreen !== "invite"} title={bt("초대 수락", "Accept an invite")}>
              <form className="flex flex-col gap-3" onSubmit={submitPreview}>
                <label className="flex flex-col gap-2 text-sm font-semibold">{bt("초대 토큰", "Invite token")}
                  <input required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={43} className={fieldClass} value={acceptToken} onChange={(event) => { setAcceptToken(event.target.value); setPreview(null); }} placeholder={bt("전달받은 토큰을 붙여 넣으세요", "Paste the token you received")} /></label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" disabled={acceptToken.trim().length !== 43 || busy} className={buttonClass({ variant: "outline", className: "min-h-11" })}>{bt("초대 확인", "Check invite")}</button>
                  {acceptToken.length > 0 && (
                    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => { setAcceptToken(""); setPreview(null); }}>{bt("입력 지우기", "Clear")}</button>
                  )}
                </div>
                <p className="text-xs leading-5 text-fg-3 tabular-nums [word-break:keep-all]">
                  {formatI18nTemplate(bt("43자 초대 토큰을 정확히 입력하면 ‘초대 확인’이 활성화돼요. ({v0}/43)", "Enter the full 43-character invite token to enable Check invite. ({v0}/43)"), { v0: String(acceptToken.trim().length) })}
                </p>
              </form>
              {preview && (
                <div className="mt-4 rounded-lg border border-line p-3 text-sm leading-6">
                  <p><strong>{preview.organizationName}</strong> · {bt(ORGANIZATION_KIND_LABELS[preview.kind].ko, ORGANIZATION_KIND_LABELS[preview.kind].en)}</p>
                  <p className="text-fg-2">{formatI18nTemplate(bt("부여 역할: {v0} · 초대한 사람: {v1} · 만료: {v2}", "Role: {v0} · Invited by: {v1} · Expires: {v2}"), { v0: bt(ORGANIZATION_ROLE_LABELS[preview.role].ko, ORGANIZATION_ROLE_LABELS[preview.role].en), v1: preview.inviterName, v2: new Date(preview.expiresAt).toLocaleDateString(getCurrentUiLocale()) })}</p>
                  {preview.alreadyMember
                    ? <p className="mt-2 text-fg-2">{bt("이미 이 조직의 구성원이에요.", "You are already a member of this organization.")}</p>
                    : <button type="button" disabled={busy} className={`${buttonClass({ className: "min-h-11" })} mt-2`} onClick={() => void submitAccept()}>{bt("초대 수락하고 합류", "Accept and join")}</button>}
                </div>
              )}
            </Card>

            <OrganizationRoleMatrixCard hidden={activeScreen !== "settings"} />

            {profile && detail && canRollup && (
              <Card hidden={activeScreen !== "notices"} title={bt("조직 공지", "Organization notices")}>
                {canNotice && (
                  <form className="flex flex-col gap-3" onSubmit={submitNotice}>
                    <label className="flex flex-col gap-2 text-sm font-semibold">{bt("새 공지", "New notice")}
                      <textarea maxLength={300} rows={2} className="rounded-lg border border-line bg-canvas px-3 py-2 text-fg" value={noticeBody} onChange={(event) => setNoticeBody(event.target.value)} placeholder={bt("예: 다음 주 월요일 전체 회의", "e.g. All-hands next Monday")} /></label>
                    <button type="submit" disabled={!noticeBody.trim() || busy} className={`${buttonClass({ className: "min-h-11" })} self-start`}>{bt("공지 등록", "Post notice")}</button>
                  </form>
                )}
                {detail.notices.length === 0
                  ? <p className="mt-4 text-sm text-fg-2">{bt("아직 등록한 공지가 없어요.", "No notices yet.")}</p>
                  : <ul className="mt-4 space-y-2">{detail.notices.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-line p-3">
                      <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm leading-6">{item.body}</p>
                      <span className="text-xs text-fg-3">{item.authorName} · {new Date(item.createdAt).toLocaleDateString(getCurrentUiLocale())}</span>
                      {canNotice && <button type="button" disabled={busy} className="inline-flex min-h-11 items-center px-2 underline" onClick={() => void runMutation(
                        () => commandOrganization(detail.organization.id, detail.organization.revision, { type: "delete-notice", noticeId: item.id }),
                        bt("공지를 삭제했어요.", "Notice deleted."),
                      )}>{bt("삭제", "Delete")}</button>}
                    </li>
                  ))}</ul>}
                <ProductionHubDisclosure label={bt("공지 저장 안내", "Notice storage note")}>
                  <p>{bt("공지는 서버에 저장돼 조직 구성원 모두에게 똑같이 보여요.", "Notices are stored on the server and shown identically to every organization member.")}</p>
                </ProductionHubDisclosure>
              </Card>
            )}

            <OrganizationServerRoadmapCard hidden={activeScreen !== "settings"} />
          </>
        )}
      </div>
    </div>
  );
}

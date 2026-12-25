import { ArrowLeft, Ban, Check, ChevronDown, Clipboard, Crown, FileSpreadsheet, Save, Search, Trash2, UserCog, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import {
  COMMUNITY_CAFE_KINDS,
  communityCafeRoleRank,
} from "@/shared/lib/types";
import type {
  CommunityCafe,
  CommunityCafeBan,
  CommunityCafeInvite,
  CommunityCafeJoinPolicy,
  CommunityCafeJoinRequest,
  CommunityCafeKind,
  CommunityCafeMember,
  CommunityCafeModerationLog,
  CommunityCafePostingPolicy,
  CommunityCafeRole,
  CommunityCafeVisibility,
  CreatedCommunityCafeInvite,
} from "@/shared/lib/types";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SceneEmpty } from "./public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { LoadingState } from "@/shared/components/LoadingState";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { useApp } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { api, getApiErrorMessage } from "@/platform/api";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import {
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  CAFE_JOIN_POLICY_LABEL_KEYS,
  CAFE_KIND_LABEL_KEYS,
  CAFE_POSTING_POLICY_LABEL_KEYS,
  CAFE_ROLE_LABEL_KEYS,
  CAFE_VISIBILITY_LABEL_KEYS,
} from "./community-cafe-labels";
import {
  CAFE_MANAGE_COPY as COPY,
  formatCafeManageDate,
  rulesToText,
  textToRules,
  type MemberRoleFilter,
} from "./cafe-manage-copy";
import { buildCafeModerationLogsCsv } from "./cafe-moderation-log-csv";
import { CafeModerationVisualHud } from "./CafeModerationVisualHud";

const ROWS_SHOWN = 5;

const MODERATION_ACTION_LABELS: Readonly<Record<string, { readonly ko: string; readonly en: string }>> = {
  ROLE_UPDATE: { ko: "역할 변경", en: "Role updated" },
  POST_REMOVE: { ko: "게시글 삭제", en: "Post removed" },
  REPLY_REMOVE: { ko: "댓글 삭제", en: "Reply removed" },
  MEMBER_BAN: { ko: "회원 차단", en: "Member banned" },
  MEMBER_UNBAN: { ko: "차단 해제", en: "Member unbanned" },
  INVITE_CREATE: { ko: "초대 링크 생성", en: "Invite created" },
  INVITE_REVOKE: { ko: "초대 링크 폐기", en: "Invite revoked" },
  SETTINGS_UPDATE: { ko: "설정 변경", en: "Settings updated" },
  OWNERSHIP_TRANSFER: { ko: "소유권 이전", en: "Ownership transferred" },
  JOIN_APPROVE: { ko: "가입 승인", en: "Join approved" },
  JOIN_REJECT: { ko: "가입 거절", en: "Join rejected" },
  CAFE_ARCHIVE: { ko: "커뮤니티 보관", en: "Community archived" },
  "member-role-updated": { ko: "역할 변경", en: "Role updated" },
  "post-removed": { ko: "게시글 삭제", en: "Post removed" },
  "reply-removed": { ko: "댓글 삭제", en: "Reply removed" },
  "member-banned": { ko: "회원 차단", en: "Member banned" },
  "member-unbanned": { ko: "차단 해제", en: "Member unbanned" },
  "invite-created": { ko: "초대 링크 생성", en: "Invite created" },
  "invite-revoked": { ko: "초대 링크 폐기", en: "Invite revoked" },
  "settings-updated": { ko: "설정 변경", en: "Settings updated" },
  "ownership-transferred": { ko: "소유권 이전", en: "Ownership transferred" },
  "join-request-approved": { ko: "가입 승인", en: "Join approved" },
  "join-request-rejected": { ko: "가입 거절", en: "Join rejected" },
  "community-created": { ko: "커뮤니티 개설", en: "Community created" },
  "community-archived": { ko: "커뮤니티 보관", en: "Community archived" },
  "member-joined": { ko: "회원 가입", en: "Member joined" },
  "member-joined-by-invite": { ko: "초대로 가입", en: "Joined by invite" },
  "member-left": { ko: "회원 탈퇴", en: "Member left" },
};

function formatModerationActionLabel(action: string, isEnglish: boolean): string {
  const entry = MODERATION_ACTION_LABELS[action] ?? MODERATION_ACTION_LABELS[action.toUpperCase()];
  if (entry) return isEnglish ? entry.en : entry.ko;
  return action;
}

function ShowMore({ label, onClick }: { readonly label: string; readonly onClick: () => void }) {
  return <button type="button" onClick={onClick} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold text-fg-2 hover:text-fg sm:w-auto sm:px-5"><ChevronDown size={16} aria-hidden />{label}</button>;
}

export function CafeManagePage() {
  const { slug = "" } = useParams();
  const userId = useApp((state) => state.userId);
  return <CafeManagement key={JSON.stringify([slug, userId])} slug={slug} userId={userId} />;
}

function CafeManagement({ slug, userId }: { slug: string; userId: string | null }) {
  useBilingualI18nRevision();
  const t = useT();
  const language = useI18n((state) => state.lang);
  const isEnglish = (normalizeLocaleCode(language) ?? "").startsWith("en");
  const pageLang = isEnglish ? "en" : "ko";
  const dateLocale = isEnglish ? "en-US" : "ko-KR";

  const navigate = useNavigate();
  const sessionToken = useApp((state) => state.sessionToken);
  const authHeaders = useMemo(
    () => (sessionToken ? { "x-user-id": sessionToken } : undefined),
    [sessionToken],
  );

  const [cafe, setCafe] = useState<CommunityCafe | null>(null);
  const [members, setMembers] = useState<CommunityCafeMember[]>([]);
  const [requests, setRequests] = useState<CommunityCafeJoinRequest[]>([]);
  const [invites, setInvites] = useState<CommunityCafeInvite[]>([]);
  const [bans, setBans] = useState<CommunityCafeBan[]>([]);
  const [logs, setLogs] = useState<CommunityCafeModerationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedCommunityCafeInvite | null>(null);
  const [inviteUses, setInviteUses] = useState(10);
  const [inviteDays, setInviteDays] = useState(7);
  const [banReasonInput, setBanReasonInput] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState<MemberRoleFilter>("all");
  const [logSearch, setLogSearch] = useState("");
  const [allMembers, setAllMembers] = useState(false);
  const [allLogs, setAllLogs] = useState(false);
  const { hash } = useLocation();
  const [refreshTick, setRefreshTick] = useState(0);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [genre, setGenre] = useState("");
  const [kind, setKind] = useState<CommunityCafeKind>("genre");
  const [visibility, setVisibility] = useState<CommunityCafeVisibility>("public");
  const [joinPolicy, setJoinPolicy] = useState<CommunityCafeJoinPolicy>("open");
  const [postingPolicy, setPostingPolicy] = useState<CommunityCafePostingPolicy>("members");
  const [tags, setTags] = useState("");
  const [rules, setRules] = useState("");

  const banReason = banReasonInput || t(COPY.banReasonDefault);
  const formatCafeDate = (value: string | null) => formatCafeManageDate(value, dateLocale, t(COPY.dateNone));

  useDocumentTitle(cafe ? t(COPY.manageTitle, { name: cafe.name }) : t(COPY.manageDocDefault));

  useEffect(() => {
    if (!slug || !userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setCafe(null);
    setError(null);
    api
      .get<CommunityCafe>(`/community/cafes/${encodeURIComponent(slug)}`, { headers: authHeaders })
      .then(async (nextCafe) => {
        if (!nextCafe.viewerCanModerate) throw new Error(t(COPY.noPermission));
        if (cancelled) return;
        setCafe(nextCafe);
        setName(nextCafe.name);
        setDescription(nextCafe.description);
        setGenre(nextCafe.genre);
        setKind(nextCafe.kind);
        setVisibility(nextCafe.visibility);
        setJoinPolicy(nextCafe.joinPolicy);
        setPostingPolicy(nextCafe.postingPolicy);
        setTags(nextCafe.tags.join(", "));
        setRules(rulesToText(nextCafe.rules));

        const moderatorCalls = [
          api.get<CommunityCafeMember[]>(`/community/cafes/${encodeURIComponent(slug)}/members`, { headers: authHeaders }),
          api.get<CommunityCafeBan[]>(`/community/cafes/${encodeURIComponent(slug)}/bans`, { headers: authHeaders }),
          api.get<CommunityCafeModerationLog[]>(`/community/cafes/${encodeURIComponent(slug)}/moderation-logs`, { headers: authHeaders }),
        ] as const;
        const managementCalls = nextCafe.viewerCanManage
          ? [
              api.get<CommunityCafeJoinRequest[]>(`/community/cafes/${encodeURIComponent(slug)}/join-requests`, { headers: authHeaders }),
              api.get<CommunityCafeInvite[]>(`/community/cafes/${encodeURIComponent(slug)}/invites`, { headers: authHeaders }),
            ] as const
          : null;
        const [[nextMembers, nextBans, nextLogs], managerData] = await Promise.all([
          Promise.all(moderatorCalls),
          managementCalls ? Promise.all(managementCalls) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setMembers(nextMembers);
        setBans(nextBans);
        setLogs(nextLogs);
        if (managerData) {
          setRequests(managerData[0]);
          setInvites(managerData[1]);
        }
      })
      .catch(async (caught) => {
        const nextError = await getApiErrorMessage(caught, t(COPY.loadError));
        if (!cancelled) setError(nextError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authHeaders, refreshTick, slug, userId, t]);

  const isOwner = cafe?.viewerRole === "owner";
  const canManage = Boolean(cafe?.viewerCanManage);
  const listedInvites = useMemo(
    () => invites.filter((invite) => !invite.revokedAt),
    [invites],
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((member) => {
      if (memberRoleFilter === "staff" && member.role === "member") return false;
      if (memberRoleFilter === "member" && member.role !== "member") return false;
      if (q && !member.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [memberRoleFilter, memberSearch, members]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((log) => {
      const label = formatModerationActionLabel(log.action, isEnglish);
      return `${log.action} ${label} ${log.actorName} ${log.targetUserId ?? ""}`.toLowerCase().includes(q);
    });
  }, [isEnglish, logSearch, logs]);

  function handleExportLogsCsv() {
    if (filteredLogs.length === 0) return;
    const csv = buildCafeModerationLogsCsv(filteredLogs, isEnglish);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `cafe-moderation-logs-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  async function runAction(key: string, action: () => Promise<void>, success: string) {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (caught) {
      setError(await getApiErrorMessage(caught, t(COPY.actionError)));
    } finally {
      setBusyKey(null);
    }
  }

  async function saveSettings() {
    await runAction(
      "settings",
      async () => {
        const updated = await api.patch<CommunityCafe>(
          `/community/cafes/${encodeURIComponent(slug)}`,
          {
            name,
            description,
            genre,
            kind,
            visibility,
            joinPolicy,
            postingPolicy,
            tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
            rules: textToRules(rules),
          },
          { headers: authHeaders },
        );
        setCafe(updated);
      },
      t(COPY.savedSettings),
    );
  }

  async function reviewRequest(requestId: string, decision: "approve" | "reject") {
    await runAction(
      `request:${requestId}`,
      async () => {
        await api.patch(
          `/community/cafes/${encodeURIComponent(slug)}/join-requests/${encodeURIComponent(requestId)}`,
          { decision },
          { headers: authHeaders },
        );
        setRequests((current) => current.filter((request) => request.id !== requestId));
        if (decision === "approve") setRefreshTick((tick) => tick + 1);
      },
      t(decision === "approve" ? COPY.approvedRequest : COPY.rejectedRequest),
    );
  }

  async function updateRole(member: CommunityCafeMember, role: CommunityCafeRole) {
    await runAction(
      `role:${member.userId}`,
      async () => {
        const updated = await api.patch<CommunityCafeMember>(
          `/community/cafes/${encodeURIComponent(slug)}/members/${encodeURIComponent(member.userId)}`,
          { role },
          { headers: authHeaders },
        );
        setMembers((current) => current.map((item) => (item.userId === updated.userId ? updated : item)));
      },
      t(COPY.roleChanged, { name: member.name }),
    );
  }

  async function transferOwnership(member: CommunityCafeMember) {
    if (!globalThis.confirm(t(COPY.confirmTransfer, { name: member.name }))) return;
    await runAction(
      `owner:${member.userId}`,
      async () => {
        const updated = await api.post<CommunityCafe>(
          `/community/cafes/${encodeURIComponent(slug)}/ownership`,
          { userId: member.userId },
          { headers: authHeaders },
        );
        setCafe(updated);
        setRefreshTick((tick) => tick + 1);
      },
      t(COPY.ownershipTransferred),
    );
  }

  async function banMember(member: CommunityCafeMember) {
    if (!globalThis.confirm(t(COPY.confirmBan, { name: member.name }))) return;
    await runAction(
      `ban:${member.userId}`,
      async () => {
        const ban = await api.post<CommunityCafeBan>(
          `/community/cafes/${encodeURIComponent(slug)}/bans`,
          { userId: member.userId, reason: banReason },
          { headers: authHeaders },
        );
        setBans((current) => [ban, ...current.filter((item) => item.userId !== ban.userId)]);
        setMembers((current) => current.filter((item) => item.userId !== member.userId));
      },
      t(COPY.memberBanned, { name: member.name }),
    );
  }

  async function createInvite() {
    await runAction(
      "invite:create",
      async () => {
        const invite = await api.post<CreatedCommunityCafeInvite>(
          `/community/cafes/${encodeURIComponent(slug)}/invites`,
          { maxUses: inviteUses, expiresInDays: inviteDays },
          { headers: authHeaders },
        );
        setCreatedInvite(invite);
        setInvites((current) => [invite, ...current]);
      },
      t(COPY.inviteCreated),
    );
  }

  async function copyInvite() {
    if (!createdInvite) return;
    const url = new URL(createdInvite.sharePath, globalThis.location.origin).toString();
    await navigator.clipboard.writeText(url);
    setNotice(t(COPY.linkCopied));
  }

  async function revokeInvite(inviteId: string) {
    await runAction(
      `invite:${inviteId}`,
      async () => {
        await api.delete(`/community/cafes/${encodeURIComponent(slug)}/invites/${encodeURIComponent(inviteId)}`, { headers: authHeaders });
        setInvites((current) => current.map((invite) => invite.id === inviteId ? { ...invite, revokedAt: new Date().toISOString() } : invite));
      },
      t(COPY.inviteRevoked),
    );
  }

  async function unban(userIdToUnban: string) {
    await runAction(
      `unban:${userIdToUnban}`,
      async () => {
        await api.delete(`/community/cafes/${encodeURIComponent(slug)}/bans/${encodeURIComponent(userIdToUnban)}`, { headers: authHeaders });
        setBans((current) => current.filter((ban) => ban.userId !== userIdToUnban));
      },
      t(COPY.unbanned),
    );
  }

  async function archiveCommunity() {
    if (!globalThis.confirm(t(COPY.confirmArchive))) return;
    await runAction(
      "archive",
      async () => {
        await api.delete(`/community/cafes/${encodeURIComponent(slug)}`, { headers: authHeaders });
        navigate(`/community/cafes/${encodeURIComponent(slug)}`);
      },
      t(COPY.archivedCafe),
    );
  }

  if (!userId) {
    return <Container size="wide" className="py-10"><div data-route-blocked="sign-in"><SceneEmpty scene="key" text={t(COPY.signInRequired)} action={{ label: t(COPY.goBack), to: `/community/cafes/${encodeURIComponent(slug)}` }} /></div></Container>;
  }
  if (loading) {
    return <Container size="wide" className="py-10"><LoadingState /></Container>;
  }
  if (error && !cafe) {
    return (
      <Container size="wide" className="py-16">
        <ErrorState title={t(COPY.loadError)} message={error} onRetry={() => setRefreshTick((tick) => tick + 1)} />
        <div className="mt-4 text-center">
          <Link href={`/community/cafes/${encodeURIComponent(slug)}`} className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 py-2 text-xs text-fg">{t(COPY.goBack)}</Link>
        </div>
      </Container>
    );
  }
  if (!cafe) return null;

  const moreLabel = (count: number) => pageLang === "ko" ? `${count}개 더 보기` : `${count} more`;
  const sections = [
    ...(canManage ? [
      { id: "cafe-manage-settings", label: t(COPY.navSettings) },
      { id: "cafe-manage-requests", label: `${t(COPY.navRequests)}${requests.length > 0 ? ` ${requests.length}` : ""}` },
      { id: "cafe-manage-invites", label: t(COPY.navInvites) },
    ] : []),
    { id: "cafe-manage-members", label: canManage ? t(COPY.navMembersRoles) : t(COPY.navMembers) },
    { id: "cafe-manage-bans", label: t(COPY.navBans) },
    { id: "cafe-manage-logs", label: t(COPY.navLogs) },
    ...(isOwner && cafe.status === "active" ? [{ id: "cafe-manage-danger", label: t(COPY.navDanger) }] : []),
  ];
  const wanted = hash.slice(1) || (canManage && requests.length > 0 ? "cafe-manage-requests" : "cafe-manage-members");
  const section = sections.find((entry) => entry.id === wanted) ?? sections.find((entry) => entry.id === "cafe-manage-members");
  const shownMembers = allMembers ? filteredMembers : filteredMembers.slice(0, ROWS_SHOWN);
  const shownLogs = allLogs ? filteredLogs : filteredLogs.slice(0, ROWS_SHOWN);

  return (
    <div lang={pageLang}>
      <Container size="wide" className="py-8 lg:py-10 [word-break:keep-all]">
        <SceneHead
          scene="awning"
          size="strip"
          title={t(COPY.manageTitle, { name: cafe.name })}
          moreLabel={pageLang === "ko" ? "더보기" : "More"}
          more={[
            { label: t(COPY.backToCafe), icon: ArrowLeft, to: `/community/cafes/${encodeURIComponent(slug)}` },
            ...(logs.length > 0 ? [{ label: t(COPY.exportLogsCsv), icon: FileSpreadsheet, disabled: filteredLogs.length === 0, onSelect: handleExportLogsCsv }] : []),
          ]}
        />

          <AtelierPageVisualHero
            testId="hero-cafe-manage"
            imageSrc="/brand/atelier-page-heroes/hero-cafe-manage.webp"
            imageAlt={t(COPY.heroImageAlt)}
            eyebrow={t(CAFE_KIND_LABEL_KEYS[cafe.kind])}
            title={t(COPY.heroHeadline)}
            subtitle={t(COPY.heroSubtitle)}
            chips={[
              { label: t(COPY.chipRoleLabel), value: cafe.viewerRole ? t(CAFE_ROLE_LABEL_KEYS[cafe.viewerRole]) : t(COPY.roleNone) },
              { label: t(COPY.chipStatusLabel), value: cafe.status === "archived" ? t(COPY.statusArchived) : t(COPY.statusActive) },
              { label: t(COPY.chipMembersLabel), value: String(members.length || cafe.memberCount) },
            ]}
            disclosureLabel={t(COPY.heroGuideLabel)}
            disclosureCount={2}
          >
            <p className="m-0">{t(COPY.myRole, { role: cafe.viewerRole ? t(CAFE_ROLE_LABEL_KEYS[cafe.viewerRole]) : t(COPY.roleNone) })}</p>
            <p className="m-0">{t(COPY.heroGuideNote)}</p>
          </AtelierPageVisualHero>

        <PageExtra>
        <CafeModerationVisualHud
          staffCount={members.filter((m) => m.role !== "member").length}
          regularMemberCount={members.filter((m) => m.role === "member").length}
          pendingRequestCount={requests.length}
          activeInviteCount={listedInvites.length}
          banCount={bans.length}
        />
        </PageExtra>

        {(notice || error) && <div role={error ? "alert" : "status"} className={`mb-5 rounded-xl border px-4 py-3 text-sm ${error ? "border-bad/30 bg-bad/10 text-bad" : "border-good/30 bg-good/10 text-good"}`}>{error ?? notice}</div>}

        <nav aria-label={t(COPY.navAria)} className="mb-4 mt-5">
          <MoreMenu
            label={t(COPY.navAria)}
            text={section?.label}
            items={sections.map((entry) => ({ id: entry.id, label: entry.label, to: `#${entry.id}`, active: entry.id === section?.id }))}
          />
        </nav>

        <div>
          {canManage && (
            <section id="cafe-manage-settings" hidden={section?.id !== "cafe-manage-settings"} aria-labelledby="cafe-manage-settings-title" className="scroll-mt-24">
              <h2 id="cafe-manage-settings-title" className="sr-only">{t(COPY.navSettings)}</h2>
                <div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-fg-3">{t(COPY.formName)}<input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg" /></label>
                    <label className="text-xs text-fg-3">{t(COPY.formKind)}<select value={kind} onChange={(event) => setKind(event.target.value as CommunityCafeKind)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg">{COMMUNITY_CAFE_KINDS.map((value) => <option key={value} value={value}>{t(CAFE_KIND_LABEL_KEYS[value])}</option>)}</select></label>
                    <label className="text-xs text-fg-3 sm:col-span-2">{t(COPY.formDescription)}<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} className="mt-1 w-full resize-none rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg" /></label>
                    <label className="text-xs text-fg-3">{t(COPY.formGenre)}<select value={genre} onChange={(event) => setGenre(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg"><option value="">{t(COPY.formGenreAny)}</option>{GENRES.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                    <label className="text-xs text-fg-3">{t(COPY.formTags)}<input value={tags} onChange={(event) => setTags(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg" /></label>
                    <label className="text-xs text-fg-3">{t(COPY.formVisibility)}<select value={visibility} onChange={(event) => setVisibility(event.target.value as CommunityCafeVisibility)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg">{Object.keys(CAFE_VISIBILITY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_VISIBILITY_LABEL_KEYS[value as CommunityCafeVisibility])}</option>)}</select></label>
                    <label className="text-xs text-fg-3">{t(COPY.formJoinPolicy)}<select value={joinPolicy} onChange={(event) => setJoinPolicy(event.target.value as CommunityCafeJoinPolicy)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg">{Object.keys(CAFE_JOIN_POLICY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_JOIN_POLICY_LABEL_KEYS[value as CommunityCafeJoinPolicy])}</option>)}</select></label>
                    <label className="text-xs text-fg-3 sm:col-span-2">{t(COPY.formPostingPolicy)}<select value={postingPolicy} onChange={(event) => setPostingPolicy(event.target.value as CommunityCafePostingPolicy)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg">{Object.keys(CAFE_POSTING_POLICY_LABEL_KEYS).map((value) => <option key={value} value={value}>{t(CAFE_POSTING_POLICY_LABEL_KEYS[value as CommunityCafePostingPolicy])}</option>)}</select></label>
                    <details className="rounded-xl border border-line bg-canvas/45 px-3 py-2 sm:col-span-2 [word-break:keep-all]">
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-medium text-fg-2">
                        <span>{t(COPY.formRules)} <span className="text-fg-3/70">{t(COPY.formRulesHint)}</span></span>
                      </summary>
                      <p className="mt-1 mb-0 text-xs leading-5 text-fg-3 [word-break:keep-all]">
                        {isEnglish
                          ? "Write one rule per line as Title|Description. Example: No spoilers|Tag latest episode posts."
                          : "한 줄에 하나씩 '제목|설명' 형식으로 적어 주세요. 예: 스포일러 주의|최신 화 내용은 제목에 [스포]를 붙여 주세요."}
                      </p>
                      <label className="mt-2 block text-xs text-fg-3">
                        <span className="sr-only">{t(COPY.formRules)} {t(COPY.formRulesHint)}</span>
                        <textarea
                          value={rules}
                          onChange={(event) => setRules(event.target.value)}
                          rows={4}
                          placeholder={isEnglish ? "Respect members|Keep feedback constructive.\nNo spoilers|Tag latest episode posts." : "서로 존중하기|비난 대신 작품을 응원해 주세요.\n스포일러 주의|최신 화 내용은 [스포] 표기"}
                          className="mt-1 w-full resize-none rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-fg"
                        />
                      </label>
                    </details>
                  </div>
                  <button type="button" onClick={() => void saveSettings()} disabled={Boolean(busyKey)} className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-on-accent disabled:opacity-45"><Save size={14} />{t(COPY.saveSettings)}</button>
                </div>
            </section>
          )}

          {canManage && (
            <section id="cafe-manage-requests" hidden={section?.id !== "cafe-manage-requests"} aria-labelledby="cafe-manage-requests-title" className="scroll-mt-24">
              <h2 id="cafe-manage-requests-title" className="sr-only">{t(COPY.navRequests)}</h2>
                <div className="space-y-2">
                  {requests.length === 0 ? <p className="m-0 text-xs text-fg-3">{t(COPY.requestsNone)}</p> : requests.map((request) => (
                    <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 py-3">
                      <div><div className="text-sm font-medium">{request.userName}</div><p className="mt-1 mb-0 text-xs text-fg-3">{request.message || t(COPY.requestNoMessage)}</p></div>
                      <div className="flex gap-2"><button type="button" onClick={() => void reviewRequest(request.id, "reject")} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs text-fg-3"><X size={13} />{t(COPY.reject)}</button><button type="button" onClick={() => void reviewRequest(request.id, "approve")} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/45 px-3 py-1.5 text-sm font-semibold text-accent"><Check size={13} />{t(COPY.approve)}</button></div>
                    </div>
                  ))}
                </div>
            </section>
          )}

          <section id="cafe-manage-members" hidden={section?.id !== "cafe-manage-members"} aria-labelledby="cafe-manage-members-title" className="scroll-mt-24">
            <h2 id="cafe-manage-members-title" className="sr-only">{canManage ? t(COPY.navMembersRoles) : t(COPY.navMembers)}</h2>
            {members.length > 0 && (
              <details className="group rounded-xl border border-line bg-canvas/45 px-3 py-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg-2 [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="inline-flex items-center gap-1.5">
                    <Search size={15} aria-hidden className="text-accent" />
                    {isEnglish ? "Member search · Role filter" : "멤버 검색 · 역할 필터"}
                  </span>
                  <ChevronDown size={15} aria-hidden className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 pt-2">
                  <label className="relative min-w-0 flex-1 sm:max-w-xs">
                    <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
                    <input
                      type="search"
                      data-testid="cafe-manage-member-search"
                      value={memberSearch}
                      onChange={(event) => setMemberSearch(event.target.value)}
                      placeholder={t(COPY.memberSearchPlaceholder)}
                      aria-label={t(COPY.memberSearchPlaceholder)}
                      className="min-h-11 w-full rounded-lg border border-line bg-canvas pl-9 pr-3 text-xs text-fg"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      ["all", t(COPY.memberRoleAll)],
                      ["staff", t(COPY.memberRoleStaff)],
                      ["member", t(COPY.memberRoleRegular)],
                    ] as const).map(([roleKey, label]) => (
                      <button
                        key={roleKey}
                        type="button"
                        data-testid={`cafe-manage-role-${roleKey}`}
                        aria-pressed={memberRoleFilter === roleKey}
                        onClick={() => setMemberRoleFilter(roleKey)}
                        className={`min-h-11 rounded-full border px-3 text-xs font-medium transition-colors ${
                          memberRoleFilter === roleKey
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-canvas text-fg-2 hover:border-accent/45"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </details>
            )}
            <div className="mt-3 divide-y divide-line/70">
              {members.length === 0 ? (
                <p className="py-4 text-xs text-fg-3">{t(COPY.membersNone)}</p>
              ) : filteredMembers.length === 0 ? (
                <p className="py-4 text-xs text-fg-3">{t(COPY.membersFilteredNone)}</p>
              ) : shownMembers.map((member) => {
                const outranksMember = communityCafeRoleRank(cafe.viewerRole) > communityCafeRoleRank(member.role);
                const canChangeRole = canManage && outranksMember && member.role !== "owner" && member.userId !== userId;
                const canBan = outranksMember && member.role !== "owner" && member.userId !== userId;
                const roles: readonly CommunityCafeRole[] = isOwner ? ["member", "moderator", "admin"] : ["member", "moderator"];
                const memberActions: MoreItem[] = [
                  ...(canChangeRole ? roles.map((role) => ({ id: `role-${role}`, label: t(CAFE_ROLE_LABEL_KEYS[role]), icon: UserCog, active: member.role === role, disabled: member.role === role, onSelect: () => void updateRole(member, role) })) : []),
                  ...(isOwner && member.role !== "owner" ? [{ id: "ownership", label: t(COPY.ownership), icon: Crown, onSelect: () => void transferOwnership(member) }] : []),
                  ...(canBan ? [{ id: "ban", label: t(COPY.ban), icon: Ban, danger: true, onSelect: () => void banMember(member) }] : []),
                ];
                return (
                  <div key={member.userId} data-testid={`cafe-manage-member-${member.userId}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {member.name}
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${member.role === "owner" ? "border border-accent/40 bg-accent-soft text-accent" : member.role === "admin" || member.role === "moderator" ? "border border-line bg-raised text-fg-2" : "border border-line bg-canvas/50 text-fg-3"}`}>
                          {t(CAFE_ROLE_LABEL_KEYS[member.role])}
                        </span>
                      </div>
                      <span className="mt-1 block text-xs text-fg-3 tabular-nums">{t(COPY.joinedAt, { date: formatCafeDate(member.joinedAt) })}</span>
                    </div>
                    {memberActions.length > 0 ? <MoreMenu label={t(COPY.changeRoleAria, { name: member.name })} items={memberActions} /> : null}
                  </div>
                );
              })}
            </div>
            {shownMembers.length < filteredMembers.length ? <ShowMore label={moreLabel(filteredMembers.length - shownMembers.length)} onClick={() => setAllMembers(true)} /> : null}
            <SiteDisclosure icon={Ban} title={t(COPY.banReasonLabel)} className="mt-4">
              <label className="block max-w-md text-xs text-fg-3"><span className="sr-only">{t(COPY.banReasonLabel)}</span><input value={banReasonInput} onChange={(event) => setBanReasonInput(event.target.value)} placeholder={t(COPY.banReasonDefault)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg" /></label>
            </SiteDisclosure>
          </section>

          {canManage && (
            <section id="cafe-manage-invites" hidden={section?.id !== "cafe-manage-invites"} aria-labelledby="cafe-manage-invites-title" className="scroll-mt-24">
              <h2 id="cafe-manage-invites-title" className="sr-only">{t(COPY.navInvites)}</h2>
                <div>
                  <div className="flex flex-wrap items-end gap-2"><label className="text-xs text-fg-3">{t(COPY.inviteUses)}<input type="number" min={1} max={100} value={inviteUses} onChange={(event) => setInviteUses(Number(event.target.value))} className="mt-1 block min-h-11 w-24 rounded-lg border border-line bg-canvas px-2 py-2 text-sm text-fg" /></label><label className="text-xs text-fg-3">{t(COPY.inviteDays)}<input type="number" min={1} max={30} value={inviteDays} onChange={(event) => setInviteDays(Number(event.target.value))} className="mt-1 block min-h-11 w-24 rounded-lg border border-line bg-canvas px-2 py-2 text-sm text-fg" /></label><button type="button" onClick={() => void createInvite()} className="min-h-11 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-on-accent">{t(COPY.createInvite)}</button></div>
                  {createdInvite && <div className="mt-3 rounded-xl border border-accent/35 bg-accent-soft p-3"><p className="m-0 text-xs font-semibold text-accent">{t(COPY.inviteNewCode)}</p><code className="mt-1 block break-all text-xs text-fg">{createdInvite.code}</code><button type="button" onClick={() => void copyInvite()} className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/30 px-2.5 py-1 text-xs text-accent"><Clipboard size={12} />{t(COPY.copyLink)}</button></div>}
                  <div className="mt-3 space-y-2">{listedInvites.length === 0 ? <p className="m-0 text-xs text-fg-3">{t(COPY.invitesNone)}</p> : listedInvites.map((invite) => <div key={invite.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3 text-xs"><span>{t(COPY.inviteMeta, { used: invite.useCount, max: invite.maxUses, date: formatCafeDate(invite.expiresAt) })}</span><button type="button" onClick={() => void revokeInvite(invite.id)} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-bad"><Trash2 size={12} />{t(COPY.revoke)}</button></div>)}</div>
                </div>
            </section>
          )}

          <section id="cafe-manage-bans" hidden={section?.id !== "cafe-manage-bans"} aria-labelledby="cafe-manage-bans-title" className="scroll-mt-24">
              <h2 id="cafe-manage-bans-title" className="sr-only">{t(COPY.navBans)}</h2>
              <div className="space-y-2">{bans.length === 0 ? <p className="m-0 text-xs text-fg-3">{t(COPY.bansNone)}</p> : bans.map((ban) => <div key={ban.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"><div><div className="text-sm font-medium">{ban.userName}</div><p className="m-0 text-xs text-fg-3">{t(COPY.banMeta, { reason: ban.reason, date: formatCafeDate(ban.expiresAt) })}</p></div><button type="button" onClick={() => void unban(ban.userId)} className="min-h-11 rounded-lg border border-line px-2.5 py-1.5 text-xs text-fg-2">{t(COPY.unban)}</button></div>)}</div>
          </section>

          <section id="cafe-manage-logs" hidden={section?.id !== "cafe-manage-logs"} aria-labelledby="cafe-manage-logs-title" className="scroll-mt-24">
            <h2 id="cafe-manage-logs-title" className="sr-only">{t(COPY.navLogs)}</h2>
            {logs.length > 0 && (
              <label className="relative mt-3 block max-w-xs">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
                <input
                  type="search"
                  data-testid="cafe-manage-log-search"
                  value={logSearch}
                  onChange={(event) => setLogSearch(event.target.value)}
                  placeholder={t(COPY.logSearchPlaceholder)}
                  aria-label={t(COPY.logSearchPlaceholder)}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas pl-9 pr-3 text-xs text-fg"
                />
              </label>
            )}
            <div className="mt-3 space-y-2">{logs.length === 0 ? <p className="m-0 text-xs text-fg-3">{t(COPY.logsNone)}</p> : filteredLogs.length === 0 ? <p className="m-0 text-xs text-fg-3">{t(COPY.logsFilteredNone)}</p> : shownLogs.map((log) => <div key={log.id} data-testid={`cafe-manage-log-${log.id}`} className="border-b border-line/70 py-2"><div className="flex flex-wrap items-center justify-between gap-2"><span title={log.action} className="inline-flex items-center rounded-md border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-fg [word-break:keep-all]">{formatModerationActionLabel(log.action, isEnglish)}</span><time className="text-xs text-fg-3 tabular-nums">{formatCafeDate(log.createdAt)}</time></div><span className="mt-1 block text-xs text-fg-3">{log.actorName}{log.targetUserId ? ` → ${log.targetUserId}` : ""}</span></div>)}</div>
            {shownLogs.length < filteredLogs.length ? <ShowMore label={moreLabel(filteredLogs.length - shownLogs.length)} onClick={() => setAllLogs(true)} /> : null}
          </section>

          {isOwner && cafe.status === "active" && (
            <section id="cafe-manage-danger" hidden={section?.id !== "cafe-manage-danger"} aria-labelledby="cafe-manage-danger-title" className="scroll-mt-24">
              <h2 id="cafe-manage-danger-title" className="sr-only">{t(COPY.navDanger)}</h2>
                <div>
                  <p className="m-0 text-xs text-fg-3">{t(COPY.dangerDescription)}</p>
                  <button type="button" onClick={() => void archiveCommunity()} className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/35 px-3 py-2 text-xs font-semibold text-bad"><Trash2 size={13} />{t(COPY.archiveCafe)}</button>
                </div>
            </section>
          )}
        </div>
      </Container>
    </div>
  );
}

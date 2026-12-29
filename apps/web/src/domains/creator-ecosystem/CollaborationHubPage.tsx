import { QueryInput } from "@/shared/components/QueryInput";
import { restStatusText } from "../../shared/rest-status-i18n";
import { Brush, Building2, ChevronDown, Compass, Download, Inbox, LogIn, Send, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { CreatorArtBand } from "./CollaborationCreatorArt";
import { buildCollaborationCreatorsCsv, downloadCollaborationCsv, filterPublicCreators, parseCollaborationTypeFilter } from "./collaboration-hub-csv";
import { CollaborationProposalListSection, type CollaborationProposalItem } from "./CollaborationProposalListSection";
import { CollaborationTaskSwitch } from "./CollaborationTaskSwitch";
import { CreatorEcosystemLayout } from "./CreatorEcosystemLayout";
import { ATELIER_ECOSYSTEM_PAGE_HEROES_24 } from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SectionArt } from "@/shared/components/section-art";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useTaskScreen } from "@/shared/components/use-task-screen";

import { COLLABORATION_TYPES, COLLABORATION_TYPE_LABELS } from "@/shared/lib/types";
import { api, getApiErrorMessage } from "@/platform/api";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import type { BusinessVerificationStatus, CollaborationProposalStatus, CollaborationType } from "@/shared/lib/types";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";

const SCOPE = "domains.creator-ecosystem.CollaborationHubPage";
const COLLABORATION_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["collaboration-hub"];
const FIELD_LABEL = "mb-1.5 block text-xs font-bold text-fg-2 [word-break:keep-all]";

const COLLABORATION_TYPE_EN: Record<CollaborationType, string> = {
  goods: "Goods · merch", video: "Video · short-form", brand: "Brand collab", advertising: "Ads · branded webtoon",
  publishing: "Publishing · print", animation: "Animation", game: "Game · interactive", popup_event: "Pop-up · exhibition · event",
  overseas_license: "Overseas license", adaptation: "Film · drama adaptation", other: "Other · IP collab",
};

const VERIFICATION_EN: Record<BusinessVerificationStatus, string> = { draft: "Draft", pending: "Under review", verified: "Verified", rejected: "Needs revision" };
const VERIFICATION_KO: Record<BusinessVerificationStatus, string> = { draft: "작성 중", pending: "인증 검토 중", verified: "인증 완료", rejected: "보완 필요" };

interface CreatorDirectoryItem {
  userId: string;
  name: string;
  avatar: string | null;
  acceptedTypes: CollaborationType[];
  acceptUnverified: boolean;
  note: string;
}

interface Preference {
  discoverable: boolean;
  acceptedTypes: CollaborationType[];
  acceptUnverified: boolean;
  note: string;
}

interface BusinessProfile {
  organization: string;
  website: string;
  contactEmail: string;
  evidenceNote: string;
  verificationStatus: BusinessVerificationStatus;
  reviewNote?: string;
}

interface Proposal {
  id: string;
  senderId: string;
  targetCreatorId: string;
  type: CollaborationType;
  organization: string;
  contactEmail: string;
  senderVerificationStatus: BusinessVerificationStatus;
  title: string;
  summary: string;
  budgetMinWon: number;
  budgetMaxWon: number;
  currency: string;
  territories: string[];
  exclusive: boolean;
  durationMonths: number;
  projectUrl: string;
  rightsRequested: string[];
  status: CollaborationProposalStatus;
  createdAt: string;
  sender?: { id: string; name: string | null; avatar: string | null } | null;
  targetCreator?: { id: string; name: string | null; avatar: string | null } | null;
}

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-bold transition-colors motion-reduce:transition-none hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all]";
const SOFT_CTA = `${BUTTON} border-accent/60 bg-accent-soft text-accent hover:bg-accent-soft/80`;
const INPUT = "min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg";
const TEXTAREA = "w-full rounded-xl border border-line bg-canvas px-3 py-3 text-sm text-fg";
const EMPTY_PREFERENCE: Preference = { discoverable: false, acceptedTypes: [], acceptUnverified: false, note: "" };
const EMPTY_BUSINESS: BusinessProfile = { organization: "", website: "", contactEmail: "", evidenceNote: "", verificationStatus: "draft" };

export function CollaborationHubPage() {
  const bt = useBilingual(SCOPE);
  const [searchParams, setSearchParams] = useSearchParams();
  const creatorQuery = searchParams.get("q") ?? "";
  const creatorTypeFilter = parseCollaborationTypeFilter(searchParams.get("collabType"));
  const { activeScreen, navigateScreen } = useTaskScreen({ ids: ["creators", "canvas", "proposal", "inbox", "sent", "settings", "business"] as const, defaultScreen: "creators" });
  const screens = [
    { id: "creators", label: bt("작가 찾기", "Find creators") }, { id: "canvas", label: bt("공동 캔버스", "Co-drawing canvas") },
    { id: "proposal", label: bt("제안 작성", "Write a proposal") }, { id: "inbox", label: bt("받은 제안", "Received proposals") },
    { id: "sent", label: bt("보낸 제안", "Sent proposals") }, { id: "settings", label: bt("수신 설정", "Proposal settings") },
    { id: "business", label: bt("기업 인증", "Business verification") },
  ];
  const { pathname, search } = useLocation();
  const userId = useApp((state) => state.userId);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const [creators, setCreators] = useState<CreatorDirectoryItem[]>([]);
  const [preference, setPreference] = useState<Preference>(EMPTY_PREFERENCE);
  const [business, setBusiness] = useState<BusinessProfile>(EMPTY_BUSINESS);
  const [inbox, setInbox] = useState<CollaborationProposalItem[]>([]);
  const [sent, setSent] = useState<CollaborationProposalItem[]>([]);
  const [selectedCreatorId, setSelectedCreatorId] = useState("");
  const [proposalType, setProposalType] = useState<CollaborationType>("goods");
  const [proposalTitle, setProposalTitle] = useState("");
  const [proposalSummary, setProposalSummary] = useState("");
  const [budgetMin, setBudgetMin] = useState("0");
  const [budgetMax, setBudgetMax] = useState("0");
  const [territories, setTerritories] = useState(bt("대한민국", "South Korea"));
  const [rightsRequested, setRightsRequested] = useState("");
  const [durationMonths, setDurationMonths] = useState("12");
  const [exclusive, setExclusive] = useState(false);
  const [projectUrl, setProjectUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const typeLabel = useCallback((type: CollaborationType) => bt(COLLABORATION_TYPE_LABELS[type], COLLABORATION_TYPE_EN[type]), [bt]);

  const updateCreatorFilters = (nextQuery: string, nextType: CollaborationType | "all") => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextQuery.trim()) next.set("q", nextQuery); else next.delete("q");
      if (nextType !== "all") next.set("collabType", nextType); else next.delete("collabType");
      return next;
    }, { replace: true });
  };

  const filteredCreators = useMemo(
    () => filterPublicCreators(creators, creatorQuery, creatorTypeFilter, typeLabel),
    [creators, creatorQuery, creatorTypeFilter, typeLabel],
  );
  const isDirectoryFiltered = creatorQuery.trim().length > 0 || creatorTypeFilter !== "all";
  const verifiedOnlyCount = useMemo(
    () => filteredCreators.filter((creator) => !creator.acceptUnverified).length,
    [filteredCreators],
  );
  const openUnverifiedCount = filteredCreators.length - verifiedOnlyCount;
  const hudLocale: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";

  const selectedCreator = useMemo(
    () => creators.find((item) => item.userId === selectedCreatorId) ?? null,
    [creators, selectedCreatorId],
  );

  const refreshPublicCreators = useCallback(async () => {
    try {
      const result = await api.get<{ items: CreatorDirectoryItem[] }>("/creator-ecosystem/collaboration/creators");
      setCreators(result.items);
      setSelectedCreatorId((current) => current || result.items[0]?.userId || "");
    } catch (cause) {
      setError(await getApiErrorMessage(cause, restStatusText("rest.status.collaboration.creatorsLoadFailed", "협업 가능한 작가를 불러오지 못했어요.")));
    }
  }, []);

  const refreshPrivate = useCallback(async () => {
    if (!userId) return;
    try {
      const [prefResult, businessResult, inboxResult, sentResult] = await Promise.all([
        api.get<{ item: Preference }>("/creator-ecosystem/collaboration/me/preferences"),
        api.get<{ item: BusinessProfile | null }>("/creator-ecosystem/collaboration/me/business-profile"),
        api.get<{ items: Proposal[] }>("/creator-ecosystem/collaboration/me/inbox"),
        api.get<{ items: Proposal[] }>("/creator-ecosystem/collaboration/me/sent"),
      ]);
      setPreference(prefResult.item ?? EMPTY_PREFERENCE);
      setBusiness(businessResult.item ?? EMPTY_BUSINESS);
      setInbox(inboxResult.items);
      setSent(sentResult.items);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, restStatusText("rest.status.collaboration.settingsLoadFailed", "협업 설정을 불러오지 못했어요.")));
    }
  }, [userId]);

  useEffect(() => { setTelemetryOpen(isExpert); }, [isExpert]);
  useEffect(() => { void refreshPublicCreators(); }, [refreshPublicCreators]);
  useEffect(() => { void refreshPrivate(); }, [refreshPrivate]);

  function toggleAcceptedType(type: CollaborationType) {
    setPreference((current) => ({
      ...current,
      acceptedTypes: current.acceptedTypes.includes(type)
        ? current.acceptedTypes.filter((item) => item !== type)
        : [...current.acceptedTypes, type],
    }));
  }

  async function savePreference() {
    setBusy("preference");
    setError("");
    try {
      const result = await api.put<{ item: Preference }>("/creator-ecosystem/collaboration/me/preferences", preference);
      setPreference(result.item);
      setNotice(bt("제안 수신 설정을 저장했어요.", "Saved your proposal receiving settings."));
      await refreshPublicCreators();
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("제안 수신 설정을 저장하지 못했어요.", "Couldn't save your proposal receiving settings.")));
    } finally {
      setBusy("");
    }
  }

  async function saveBusiness() {
    setBusy("business");
    setError("");
    try {
      const result = await api.put<{ item: BusinessProfile }>(
        "/creator-ecosystem/collaboration/me/business-profile",
        { ...business, consentAccepted: true },
      );
      setBusiness(result.item);
      setNotice(bt("기업·단체 정보를 저장했어요. 변경된 정보는 다시 인증이 필요해요.", "Saved your organization info. Changed info needs re-verification."));
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("기업·단체 정보를 저장하지 못했어요.", "Couldn't save your organization info.")));
    } finally {
      setBusy("");
    }
  }

  async function submitVerification() {
    setBusy("verify");
    setError("");
    try {
      const result = await api.post<{ item: BusinessProfile }>("/creator-ecosystem/collaboration/me/business-profile/submit-verification");
      setBusiness(result.item);
      setNotice(bt("기업 인증 검토를 요청했어요.", "Requested business verification review."));
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("기업 인증 요청을 처리하지 못했어요.", "Couldn't process the verification request.")));
    } finally {
      setBusy("");
    }
  }

  async function sendProposal() {
    if (!selectedCreator) {
      setError(bt("제안을 받을 작가를 선택해 주세요.", "Choose a creator to send the proposal to."));
      return;
    }
    setBusy("proposal");
    setError("");
    try {
      await api.post("/creator-ecosystem/collaboration/proposals", {
        targetCreatorId: selectedCreator.userId,
        type: proposalType,
        title: proposalTitle,
        summary: proposalSummary,
        budgetMinWon: Number(budgetMin || 0),
        budgetMaxWon: Number(budgetMax || 0),
        currency: "KRW",
        territories: territories.split(",").map((value) => value.trim()).filter(Boolean),
        exclusive,
        durationMonths: Number(durationMonths || 0),
        projectUrl,
        rightsRequested: rightsRequested.split(",").map((value) => value.trim()).filter(Boolean),
        consentAccepted: true,
      });
      setProposalTitle("");
      setProposalSummary("");
      setRightsRequested("");
      setProjectUrl("");
      setNotice(bt("협업 제안을 전송했어요.", "Sent the collaboration proposal."));
      await refreshPrivate();
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("협업 제안을 보내지 못했어요.", "Couldn't send the collaboration proposal.")));
    } finally {
      setBusy("");
    }
  }

  async function changeProposalStatus(id: string, status: CollaborationProposalStatus) {
    setBusy(id);
    setError("");
    try {
      await api.patch(`/creator-ecosystem/collaboration/proposals/${id}/status`, { status });
      await refreshPrivate();
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("제안 상태를 변경하지 못했어요.", "Couldn't change the proposal status.")));
    } finally {
      setBusy("");
    }
  }

  return (
    <div data-testid="collaboration-hub-root" data-ui-experience={experienceLevel}>
    <CreatorEcosystemLayout
      scene="clothesline"
      title={screens.find((screen) => screen.id === activeScreen)?.label ?? bt("협업", "Collaboration")}
      intro={bt(
        "굿즈·영상·출판·게임 등 IP 제안을 기업 인증·예산·권리 조건과 함께 주고받아요.",
        "Exchange IP proposals for goods, video, publishing, and games with clear verification, budget, and rights.",
      )}
      action={userId ? undefined : { label: bt("로그인", "Sign in"), icon: LogIn, to: `/auth/login?next=${encodeURIComponent(`${pathname}${search}`)}` }}
      more={[
        { id: "collaboration-csv", label: bt("공개 작가 CSV", "Export creators CSV"), icon: Download, disabled: !filteredCreators.length, onSelect: () => downloadCollaborationCsv("toonstudio-collaboration-creators.csv", buildCollaborationCreatorsCsv(filteredCreators, typeLabel)) },
      ]}
      corner={<CollaborationTaskSwitch screens={screens} activeScreen={activeScreen} />}
    >
      {!userId ? (
        <PageExtra><p>
          {bt(
            "작가 제안 설정, 기업 인증, 제안 송수신은 로그인 후 사용할 수 있어요. 공개된 협업 가능 작가 목록은 아래에서 확인할 수 있어요.",
            "Proposal settings, business verification, and sending/receiving proposals need sign-in. The public creator directory is listed below.",
          )}
        </p></PageExtra>
      ) : null}

      {notice ? <p role="status" className="rounded-xl border border-good/30 bg-good/10 p-4 text-sm">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm">{error}</p> : null}

      <section hidden={activeScreen !== "creators"} className="rounded-2xl border border-line bg-panel p-5">
        <h2 className="sr-only">{bt("협업 가능한 작가", "Open for collaboration")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <QueryInput
            type="search"
            className={`${INPUT} sm:col-span-2`}
            value={creatorQuery}
            aria-label={bt("협업 작가 검색", "Search open creators")}
            placeholder={bt("작가명, 협업 메모, 분야 검색", "Search creator name, note, or type")}
            onChange={(event) => updateCreatorFilters(event.target.value, creatorTypeFilter)}
          />
          <div className="flex gap-2">
            <select
              className={INPUT}
              value={creatorTypeFilter}
              aria-label={bt("협업 유형 필터", "Filter by proposal type")}
              onChange={(event) => updateCreatorFilters(creatorQuery, parseCollaborationTypeFilter(event.target.value))}
            >
              <option value="all">{bt("전체 제안 유형", "All proposal types")}</option>
              {COLLABORATION_TYPES.map((type) => (
                <option key={type} value={type}>{typeLabel(type)}</option>
              ))}
            </select>
            {isDirectoryFiltered ? (
              <button type="button" className={`${BUTTON} shrink-0`} onClick={() => updateCreatorFilters("", "all")}>
                {bt("초기화", "Reset")}
              </button>
            ) : null}
          </div>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredCreators.map((creator) => (
            <button
              key={creator.userId}
              type="button"
              onClick={() => { setSelectedCreatorId(creator.userId); if (userId) navigateScreen("proposal"); }}
              className={selectedCreatorId === creator.userId
                ? "overflow-hidden rounded-2xl border border-accent bg-accent-soft p-4 text-left"
                : "overflow-hidden rounded-2xl border border-line p-4 text-left hover:bg-raised"}
            >
              <CreatorArtBand creator={creator} />
              <span className="font-bold">{creator.name}</span>
              <span className="mt-2 block text-xs leading-5 text-fg-3">{creator.note || bt("협업 제안을 받고 있어요.", "Accepting collaboration proposals.")}</span>
              <span className="mt-3 flex flex-wrap gap-1.5">
                {creator.acceptedTypes.slice(0, 4).map((type) => (
                  <span key={type} className="rounded-full bg-raised px-2 py-1 text-xs">{typeLabel(type)}</span>
                ))}
              </span>
              <span className="mt-3 block text-xs text-fg-3">
                {creator.acceptUnverified ? bt("미인증 제안 허용", "Accepts unverified proposals") : bt("인증 기업 제안만", "Verified businesses only")}
              </span>
            </button>
          ))}
        </div>
        {creators.length > 0 && !filteredCreators.length ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-canvas/60 p-5 text-sm text-fg-2">
            <span>{bt("선택한 검색 조건과 일치하는 공개 작가가 없어요.", "No listed creators match the active filter.")}</span>
            <button type="button" className={BUTTON} onClick={() => updateCreatorFilters("", "all")}>
              {bt("필터 초기화", "Reset filters")}
            </button>
          </div>
        ) : null}
        {!creators.length ? (
          <div className="mt-5 flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line bg-canvas/60 px-6 py-12 text-center">
            <ScenePanel scene="drying" playback="still" decorative className="w-full max-w-xs" />
            <div>
              <h3 className="text-lg font-bold">{bt("아직 공개된 협업 가능 작가가 없어요", "No creators are listed yet")}</h3>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2">
                {bt(
                  "작가님이 먼저 프로필을 공개하면 제안이 시작돼요. 제안 수신 설정에서 협업 가능 목록에 올라가 보세요.",
                  "Proposals start when creators publish their profiles. List yourself from the proposal settings above.",
                )}
              </p>
            </div>
            {userId ? (
              <button
                type="button"
                onClick={() => navigateScreen("settings")}
                className={SOFT_CTA}
              >
                <Compass size={16} className="mr-1" aria-hidden="true" />
                {bt("프로필 공개 설정하기", "Publish my profile")}
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section hidden={activeScreen !== "canvas"} aria-labelledby="collab-canvas-title" className="rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Brush size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="collab-canvas-title" className="text-xl font-bold [word-break:keep-all]">{bt("실시간 공동 캔버스", "Live co-drawing canvas")}</h2>
              <p className="mt-1 text-sm text-fg-2 [word-break:keep-all]">{bt("링크 공유로 동료와 실시간 드로잉을 시작해요.", "Share a link to co-draw live.")}</p>
            </div>
          </div>
          <SectionArt image="community" className="hidden h-24 w-44 shrink-0 lg:block" />
          <Link to="/studio/canvas" className={`${SOFT_CTA} shrink-0`}>{bt("공동 캔버스 열기", "Open the co-drawing canvas")}</Link>
        </div>
      </section>

      {userId ? (
        <section id="collab-preference" hidden={activeScreen !== "settings" && activeScreen !== "business"}>
          <article hidden={activeScreen !== "settings"} className="rounded-2xl border border-line bg-panel p-5">
            <div className="flex items-center gap-2">
              <Inbox size={20} className="text-accent" aria-hidden="true" />
              <h2 className="text-xl font-bold">{bt("작가 제안 수신 설정", "Creator proposal settings")}</h2>
            </div>
            <label className="mt-5 flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={preference.discoverable}
                onChange={(event) => setPreference((value) => ({ ...value, discoverable: event.target.checked }))}
              />
              {bt("협업 가능 작가 목록에 내 프로필 공개", "List my profile in the open creator directory")}
            </label>
            <fieldset className="mt-4">
              <legend className={FIELD_LABEL}>{bt("수신할 협업 유형", "Accepted proposal types")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {COLLABORATION_TYPES.map((type) => (
                  <label key={type} className="flex min-h-11 items-center gap-2 rounded-xl border border-line p-3 text-sm">
                    <input
                      type="checkbox"
                      checked={preference.acceptedTypes.includes(type)}
                      onChange={() => toggleAcceptedType(type)}
                    />
                    {typeLabel(type)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="mt-4 flex min-h-11 items-center gap-3 py-1 text-sm">
              <input type="checkbox" checked={preference.acceptUnverified} onChange={(event) => setPreference((value) => ({ ...value, acceptUnverified: event.target.checked }))} />
              <span>{bt("미인증 기업·단체의 제안도 허용", "Also allow proposals from unverified organizations")}</span>
            </label>
            <div className="mt-4">
              <label htmlFor="collab-preference-note" className={FIELD_LABEL}>
                {bt("협업 안내 메모 (선택)", "Collaboration note (optional)")}
              </label>
              <textarea id="collab-preference-note" className={`${TEXTAREA} min-h-24`} value={preference.note} maxLength={500} onChange={(event) => setPreference((value) => ({ ...value, note: event.target.value }))} placeholder={bt("예: 국내 굿즈, 비독점 콜라보 우선 검토", "E.g. domestic goods, non-exclusive collabs preferred")} />
            </div>
            <button type="button" className={`${BUTTON} mt-4 bg-accent text-on-accent`} disabled={busy === "preference"} onClick={() => void savePreference()}>{bt("수신 설정 저장", "Save settings")}</button>
          </article>

          <article hidden={activeScreen !== "business"} className="rounded-2xl border border-line bg-panel p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Building2 size={20} className="text-accent" aria-hidden="true" />
                <h2 className="text-xl font-bold">{bt("기업 · 단체 인증", "Business · organization verification")}</h2>
              </div>
              <span className="rounded-full bg-raised px-3 py-1 text-xs font-bold">{bt(VERIFICATION_KO[business.verificationStatus], VERIFICATION_EN[business.verificationStatus])}</span>
            </div>
            <div className="mt-5 grid gap-3">
              <div>
                <label htmlFor="collab-business-org" className={FIELD_LABEL}>{bt("기업·단체명 *", "Organization name *")}</label>
                <input id="collab-business-org" className={INPUT} value={business.organization} onChange={(event) => setBusiness((value) => ({ ...value, organization: event.target.value }))} placeholder={bt("기업·단체명", "Organization name")} />
              </div>
              <div>
                <label htmlFor="collab-business-website" className={FIELD_LABEL}>{bt("공식 웹사이트", "Official website")}</label>
                <input id="collab-business-website" className={INPUT} type="url" value={business.website} onChange={(event) => setBusiness((value) => ({ ...value, website: event.target.value }))} placeholder={bt("https:// 공식 웹사이트", "https:// official website")} />
              </div>
              <div>
                <label htmlFor="collab-business-email" className={FIELD_LABEL}>{bt("업무용 이메일 *", "Work email *")}</label>
                <input id="collab-business-email" className={INPUT} type="email" value={business.contactEmail} onChange={(event) => setBusiness((value) => ({ ...value, contactEmail: event.target.value }))} placeholder={bt("업무용 이메일", "Work email")} />
              </div>
              <div>
                <label htmlFor="collab-business-evidence" className={FIELD_LABEL}>{bt("사업·확인 정보", "Verification details")}</label>
                <textarea id="collab-business-evidence" className={`${TEXTAREA} min-h-28`} value={business.evidenceNote} onChange={(event) => setBusiness((value) => ({ ...value, evidenceNote: event.target.value }))} placeholder={bt("사업 분야, 담당 조직, 확인 가능한 공개 정보 등을 적어 주세요.", "Business field, responsible team, verifiable public info, etc.")} />
              </div>
            </div>
            {business.reviewNote ? <p className="mt-3 rounded-xl bg-raised p-3 text-xs text-fg-2">{bt("검토 메모", "Review note")}: {business.reviewNote}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={busy === "business"} onClick={() => void saveBusiness()}>{bt("정보 저장", "Save info")}</button>
              <button type="button" className={`${BUTTON} border-accent text-accent`} disabled={busy === "verify" || business.verificationStatus === "pending" || business.verificationStatus === "verified"} onClick={() => void submitVerification()}>
                <ShieldCheck size={16} className="mr-1" aria-hidden="true" />
                {bt("인증 요청", "Request verification")}
              </button>
            </div>
          </article>
        </section>
      ) : null}

      {userId ? (
        selectedCreator ? (
          <section hidden={activeScreen !== "proposal"} className="rounded-2xl border border-line bg-panel p-5">
            <div className="flex items-center gap-2">
              <Send size={20} className="text-accent" aria-hidden="true" />
              <h2 className="text-xl font-bold [word-break:keep-all]">{bt(`${selectedCreator.name}에게 구조화된 제안 보내기`, `Send a structured proposal to ${selectedCreator.name}`)}</h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {bt("예산은 원(KRW) 단위이며 미정이면 0으로 둘 수 있어요. 권리 기간은 개월(기본 12개월) 단위예요.", "Budgets are in KRW (use 0 if negotiable). Rights duration is in months (12 months by default).")}
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="collab-proposal-type" className={FIELD_LABEL}>{bt("제안 유형", "Proposal type")}</label>
                <select id="collab-proposal-type" className={INPUT} value={proposalType} onChange={(event) => setProposalType(event.target.value as CollaborationType)}>
                  {selectedCreator.acceptedTypes.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="collab-proposal-title" className={FIELD_LABEL}>{bt("제안 제목 *", "Proposal title *")}</label>
                <input id="collab-proposal-title" className={INPUT} value={proposalTitle} onChange={(event) => setProposalTitle(event.target.value)} placeholder={bt("제안 제목", "Proposal title")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-budget-min" className={FIELD_LABEL}>{bt("최소 예산 (원 · 0은 협의)", "Min budget (KRW · 0 = negotiable)")}</label>
                <input id="collab-proposal-budget-min" className={`${INPUT} tabular-nums`} type="number" min={0} value={budgetMin} onChange={(event) => setBudgetMin(event.target.value)} placeholder={bt("최소 예산(원)", "Min budget (KRW)")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-budget-max" className={FIELD_LABEL}>{bt("최대 예산 (원 · 0은 협의)", "Max budget (KRW · 0 = negotiable)")}</label>
                <input id="collab-proposal-budget-max" className={`${INPUT} tabular-nums`} type="number" min={0} value={budgetMax} onChange={(event) => setBudgetMax(event.target.value)} placeholder={bt("최대 예산(원)", "Max budget (KRW)")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-territories" className={FIELD_LABEL}>{bt("사용 지역 (쉼표 구분)", "Territories (comma-separated)")}</label>
                <input id="collab-proposal-territories" className={INPUT} value={territories} onChange={(event) => setTerritories(event.target.value)} placeholder={bt("사용 지역, 쉼표 구분", "Territories, comma-separated")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-duration" className={FIELD_LABEL}>{bt("권리 기간 (개월 · 기본 12)", "Rights period (months · default 12)")}</label>
                <input id="collab-proposal-duration" className={`${INPUT} tabular-nums`} type="number" min={0} max={120} value={durationMonths} onChange={(event) => setDurationMonths(event.target.value)} placeholder={bt("권리 기간(개월)", "Rights period (months)")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-rights" className={FIELD_LABEL}>{bt("요청 권리 (쉼표 구분)", "Rights requested (comma-separated)")}</label>
                <input id="collab-proposal-rights" className={INPUT} value={rightsRequested} onChange={(event) => setRightsRequested(event.target.value)} placeholder={bt("필요 권리: 상품화권, 영상화권 등", "Rights needed: merchandising, adaptation, …")} />
              </div>
              <div>
                <label htmlFor="collab-proposal-url" className={FIELD_LABEL}>{bt("프로젝트 참고 링크 (선택)", "Project link (optional)")}</label>
                <input id="collab-proposal-url" className={INPUT} type="url" value={projectUrl} onChange={(event) => setProjectUrl(event.target.value)} placeholder={bt("https:// 프로젝트 자료 (선택)", "https:// project materials (optional)")} />
              </div>
            </div>
            <div className="mt-3">
              <label htmlFor="collab-proposal-summary" className={FIELD_LABEL}>{bt("제안 상세 내용 *", "Proposal details *")}</label>
              <textarea id="collab-proposal-summary" className={`${TEXTAREA} min-h-36`} value={proposalSummary} onChange={(event) => setProposalSummary(event.target.value)} placeholder={bt("프로젝트 목적, 예상 제작물, 일정, 수익배분 또는 지급 방식 등 핵심 조건을 구체적으로 적어 주세요.", "Describe the goal, deliverables, schedule, and revenue/payment terms in detail.")} />
            </div>
            <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={exclusive} onChange={(event) => setExclusive(event.target.checked)} />
              {bt("독점 권리를 요청하는 제안", "This proposal requests exclusive rights")}
            </label>
            <button type="button" className={`${BUTTON} mt-4 bg-accent text-on-accent`} disabled={busy === "proposal"} onClick={() => void sendProposal()}>{bt("제안 보내기", "Send proposal")}</button>
          </section>
        ) : (
          <section hidden={activeScreen !== "proposal"} className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line bg-panel px-6 py-10 text-center [word-break:keep-all]">
            <Send size={22} className="text-accent" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-fg">{bt("먼저 제안할 작가를 골라 주세요", "Choose a creator first")}</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-fg-2">
                {bt("작가 목록에서 협업할 작가를 선택하면 제안서 작성 화면으로 바로 이어져요.", "Pick a creator from the directory to open the structured proposal form.")}
              </p>
            </div>
            <button type="button" onClick={() => navigateScreen("creators")} className={SOFT_CTA}>
              {bt("작가 목록 보기", "Browse creators")}
            </button>
          </section>
        )
      ) : null}

      {userId ? (
        <section hidden={activeScreen !== "inbox" && activeScreen !== "sent"}>
          <CollaborationProposalListSection
            hidden={activeScreen !== "inbox"}
            title={bt("받은 제안", "Received proposals")}
            emptyArt="inbox"
            items={inbox}
            busy={busy}
            mode="inbox"
            onStatus={changeProposalStatus}
            navigateScreen={navigateScreen}
          />
          <CollaborationProposalListSection
            hidden={activeScreen !== "sent"}
            title={bt("보낸 제안", "Sent proposals")}
            emptyArt="sent"
            items={sent}
            busy={busy}
            mode="sent"
            onStatus={changeProposalStatus}
            navigateScreen={navigateScreen}
          />
        </section>
      ) : null}

      <details
        data-testid="collaboration-hub-telemetry-disclosure"
        className="group/collab-telemetry rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
        open={telemetryOpen}
        onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
          <span>{bt("협업 디렉터리 현황 · 오디오 요약", "Collaboration directory stats & audio")}</span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/collab-telemetry:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="border-t border-line/70 py-3" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
          <SurfaceTelemetryAudioHud
            testId="collaboration-hub-telemetry-hud"
            audioButtonTestId="collaboration-hub-audio-btn"
            active={telemetryOpen}
            locale={hudLocale}
            title={bt("협업 디렉터리 현황", "Collaboration directory pulse")}
            briefLabel={bt("현황 읽어주기", "Read stats aloud")}
            summaryBadge={bt(`공개 ${filteredCreators.length}명`, `${filteredCreators.length} listed`)}
            segments={[
              { id: "verified", label: bt("인증 전용", "Verified only"), value: verifiedOnlyCount, tone: "good" },
              { id: "unverified", label: bt("일반 허용", "Open intake"), value: openUnverifiedCount, tone: "accent" },
              { id: "threads", label: bt("내 제안함", "My threads"), value: inbox.length + sent.length, tone: "cool" },
            ]}
          />
        </div>
      </details>

      <AtelierPageVisualHero
        testId="collaboration-hub-atelier-hero"
        imageSrc={COLLABORATION_HERO.src}
        imageAlt={bt(COLLABORATION_HERO.altKo, COLLABORATION_HERO.altEn)}
        eyebrow={bt(COLLABORATION_HERO.eyebrowKo, COLLABORATION_HERO.eyebrowEn)}
        title={bt(COLLABORATION_HERO.titleKo, COLLABORATION_HERO.titleEn)}
        subtitle={bt(COLLABORATION_HERO.subtitleKo, COLLABORATION_HERO.subtitleEn)}
        chips={COLLABORATION_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("협업 운영 기준", "Collaboration norms")}
        disclosureCount={1}
      >
        <p className="m-0 [word-break:keep-all]">
          {bt(
            "직접 공개하고 제안 유형을 선택한 프로필만 표시하며, 기본값은 인증 기업 제안만 받도록 유지해요.",
            "Only self-published profiles with chosen proposal types appear here, and verified-only intake is the safest default.",
          )}
        </p>
      </AtelierPageVisualHero>
    </CreatorEcosystemLayout>
    </div>
  );
}

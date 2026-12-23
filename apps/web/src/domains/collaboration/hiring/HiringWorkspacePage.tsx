import { QueryInput } from "@/shared/components/QueryInput";
import { Check, FileSpreadsheet, FileUser, Link2, Megaphone, RotateCcw, Search } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { CollabField, CollabLogin, CollabNotice, collabButton, collabInput, collabPrimary } from "../collaboration-ui";

import { CreatorActivityPanel, CreatorCareerPanel } from "./CreatorCareerPanel";
import { CreatorMeetingPanel } from "./CreatorMeetingPanel";
import { CreatorTeamsPanel } from "./CreatorTeamsPanel";
import { HiringInvitationInbox } from "./HiringCampaignPanel";
import { HiringAvailabilityPanel } from "./HiringAvailabilityPanel";
import { HiringOffersPanel } from "./HiringOffersPanel";
import { hiringClient } from "./hiring-client";
import { ResumeEditor } from "./ResumeEditor";
import { emptyResume } from "./hiring-form-values";
import { ResumePreview } from "./ResumePreview";
import { CollaborationStepConfirmSpecSuite } from "./CollaborationStepConfirmSpecSuite";
import { WebtoonAssistantOutsourcingSuite } from "./WebtoonAssistantOutsourcingSuite";
import { buildHiringResumeInventoryCsv, parseHiringResumeBlockFilter, type HiringResumeBlockFilter } from "./hiring-workspace-csv";
import "./hiring.css";

import type { HiringResume, HiringResumeInput, HiringResumeVersion } from "../../../../../../packages/contracts/src/creator-hiring";

import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { useApp } from "@/shared/lib/store";

const LazyHandoffProofGuestDiffPanel = lazyRetry(
  () => import("./HandoffProofGuestDiffPanel").then((m) => ({ default: m.HandoffProofGuestDiffPanel })),
  "HandoffProofGuestDiffPanel",
);

const SCOPE = "domains.collaboration.hiring.HiringWorkspacePage";

const PANEL_KEYS = ["resumes", "availability", "career", "invitations", "offers", "rooms", "teams", "activity", "outsourcing"] as const;
type WorkspacePanel = (typeof PANEL_KEYS)[number];

const PANEL_KO: Record<WorkspacePanel, string> = {
  resumes: "이력서",
  availability: "작업 가능",
  career: "경력·전시",
  invitations: "초대함",
  offers: "제안·예약",
  rooms: "면접·회의",
  teams: "팀·그룹",
  activity: "활동 기록",
  outsourcing: "파트별 외주·계약 규격",
};
const PANEL_EN: Record<WorkspacePanel, string> = {
  resumes: "Resumes",
  availability: "Availability",
  career: "Career · showcase",
  invitations: "Invitations",
  offers: "Offers · bookings",
  rooms: "Interviews · meetings",
  teams: "Teams",
  activity: "Activity",
  outsourcing: "Part outsourcing · contracts",
};
const PANEL_GROUPS: readonly { readonly label: [string, string]; readonly panels: readonly WorkspacePanel[] }[] = [
  { label: ["내 프로필", "My profile"], panels: ["resumes", "availability", "career"] },
  { label: ["채용 파이프라인", "Hiring pipeline"], panels: ["invitations", "offers", "rooms", "outsourcing"] },
  { label: ["운영", "Operations"], panels: ["teams", "activity"] },
] as const;

export function HiringWorkspacePage() {
  const bt = useBilingual(SCOPE);
  const actor = useApp((state) => state.userId);
  // 폰은 아래 메뉴·팀 탭과 함께 한 화면에 들도록 낮은 띠, 넓은 화면은 큰 장면.
  const narrow = useMediaQuery(SCENE_NARROW);
  return (
    <Container size="wide" className="py-8 sm:py-10">
      <TeamAreaNavigation />
      {/* 쪽 머리: 원고를 사이에 둔 작가와 갈매기, 제목, 할 일 하나(공개 구인). */}
      <SceneHead scene="seat" size={narrow ? "strip" : "hero"} className="my-5" title={bt("인재·지원", "Talent")}
        action={{ label: bt("공개 구인", "Open gigs"), icon: Megaphone, to: "/collaborate" }} />
      {actor ? <WorkspaceContent key={actor} actor={actor} /> : <CollabLogin />}
    </Container>
  );
}

function WorkspaceContent({ actor }: { actor: string }) {
  const bt = useBilingual(SCOPE);
  const [params, setParams] = useSearchParams();
  const [handoffProofOpen, setHandoffProofOpen] = useState(false);
  const [copiedPanelLink, setCopiedPanelLink] = useState(false);
  const requested = params.has("room") ? "rooms" : params.get("panel") ?? "resumes";
  const panel: WorkspacePanel = (PANEL_KEYS as readonly string[]).includes(requested) ? requested as WorkspacePanel : "resumes";
  function navigate(next: WorkspacePanel) {
    const query = new URLSearchParams(params);
    query.set("panel", next);
    if (next !== "rooms") query.delete("room");
    setParams(query);
  }
  async function handleCopyPanelLink() {
    const qs = new URLSearchParams(params);
    qs.set("panel", panel);
    const ok = await copyText(`${window.location.origin}/collaborate/workspace?${qs.toString()}`);
    if (ok) {
      setCopiedPanelLink(true);
      window.setTimeout(() => setCopiedPanelLink(false), 2000);
    }
  }
  return <div className="space-y-6">
    <nav aria-label={bt("인재·지원 관리 메뉴", "Talent & application menu")} className="hiring-panel-nav grid gap-3 lg:grid-cols-3">
      {PANEL_GROUPS.map((group) => <section key={group.label[0]} className="rounded-2xl border border-line bg-panel p-3">
        <h2 className="px-1 pb-2 text-xs font-bold text-fg-3">{bt(group.label[0], group.label[1])}</h2>
        <div className="hiring-panel-nav-buttons flex flex-wrap gap-2">{group.panels.map((key) => <button key={key} type="button" className={panel === key ? collabPrimary : collabButton} aria-pressed={panel === key} onClick={() => navigate(key)}>{bt(PANEL_KO[key], PANEL_EN[key])}</button>)}</div>
      </section>)}
    </nav>
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" data-testid="hiring-workspace-copy-link" className={collabButton} onClick={() => { void handleCopyPanelLink(); }}>
        {copiedPanelLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
        {copiedPanelLink ? bt("현재 탭 주소 복사됨", "Tab link copied") : bt("현재 탭 주소 복사", "Copy current tab link")}
      </button>
    </div>
    {panel === "resumes" && <ResumeWorkspace />}
    {panel === "availability" && <HiringAvailabilityPanel />}
    {panel === "invitations" && <HiringInvitationInbox />}
    {panel === "offers" && <HiringOffersPanel actor={actor} />}
    {panel === "teams" && <CreatorTeamsPanel actor={actor} />}
    {panel === "rooms" && <CreatorMeetingPanel actor={actor} />}
    {panel === "career" && <CreatorCareerPanel onResumeCreated={() => navigate("resumes")} />}
    {panel === "activity" && <CreatorActivityPanel />}
    {panel === "outsourcing" && (
      <div className="space-y-6">
        <WebtoonAssistantOutsourcingSuite />
        <CollaborationStepConfirmSpecSuite />
        <details
          data-testid="hiring-outsourcing-handoff-proof-disclosure"
          onToggle={(event) => {
            if (event.currentTarget.open) setHandoffProofOpen(true);
          }}
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <summary
            onClick={() => setHandoffProofOpen(true)}
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span>{bt("납품 권리 증명 · 게스트 검수 링크 · 픽셀 변경 비교", "Delivery rights proof · Guest review link · Visual diff")}</span>
            <span className="font-mono text-xs text-fg-3">{bt("납품 검증 도구", "Delivery tools")}</span>
          </summary>
          {handoffProofOpen ? (
            <div className="mt-4 border-t border-line pt-4">
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("납품 검증 도구를 여는 중…", "Opening delivery tools…")}</p>}>
                <LazyHandoffProofGuestDiffPanel workTitle={bt("외주 원고 납품 검수", "Outsourced manuscript handoff")} />
              </Suspense>
            </div>
          ) : null}
        </details>
      </div>
    )}
  </div>;
}

function ResumeWorkspace() {
  const bt = useBilingual(SCOPE);
  const [params, setParams] = useSearchParams();
  const searchQuery = params.get("q") ?? "";
  const blockFilter: HiringResumeBlockFilter = parseHiringResumeBlockFilter(params.get("blocked"));
  const [items, setItems] = useState<HiringResume[] | null>(null), [reload, setReload] = useState(0);
  const [edit, setEdit] = useState<{ id: string | null; input: HiringResumeInput } | null>(null);
  const [versions, setVersions] = useState<HiringResumeVersion[] | null>(null), [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void hiringClient.resumes(controller.signal).then((value) => { if (!controller.signal.aborted) setItems(value); }).catch(async (cause) => { const message = await getApiErrorMessage(cause, bt("이력서를 불러오지 못했어요.", "Couldn't load resumes.")); if (!controller.signal.aborted) setError(message); });
    return () => controller.abort();
  }, [reload, bt]);
  async function act(work: () => Promise<unknown>, message: string) {
    if (busy) return; setBusy(true); setError(""); setNote("");
    try { await work(); setReload((value) => value + 1); setNote(message); } catch (cause) { setError(await getApiErrorMessage(cause, bt("처리하지 못했어요. 다시 시도해 주세요.", "Couldn't process it. Please try again."))); } finally { setBusy(false); }
  }
  function updateResumeQuery(nextQ: string, nextBlocked: HiringResumeBlockFilter) {
    const next = new URLSearchParams(params);
    if (nextQ.trim()) next.set("q", nextQ);
    else next.delete("q");
    if (nextBlocked !== "all") next.set("blocked", nextBlocked);
    else next.delete("blocked");
    setParams(next, { replace: true });
  }
  const visibleItems = useMemo(() => {
    if (!items) return null;
    const normalizedQ = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (blockFilter === "ready" && item.submissionBlocked) return false;
      if (blockFilter === "blocked" && !item.submissionBlocked) return false;
      if (!normalizedQ) return true;
      const haystack = `${item.title} ${item.currentVersion.content.penName} ${item.currentVersion.content.roles.join(" ")} ${item.currentVersion.content.tools.join(" ")}`.toLowerCase();
      return haystack.includes(normalizedQ);
    });
  }, [blockFilter, items, searchQuery]);
  function handleExportResumesCsv() {
    const source = visibleItems && visibleItems.length > 0 ? visibleItems : (items ?? []);
    if (source.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildHiringResumeInventoryCsv(source);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-resumes-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const hasResumeFilters = Boolean(searchQuery.trim() || blockFilter !== "all");
  const version = versions?.find((item) => item.id === selected);
  function startCreate() { setEdit({ id: null, input: emptyResume() }); setVersions(null); }
  return <div className="space-y-6 text-fg"><header className="space-y-3"><h2 className="text-2xl font-bold">{bt("내 비공개 이력서", "My private resumes")}</h2><p className="text-sm text-fg-3">{bt("최대 30개 이력서와 이력서당 100개 버전을 보관해요. 공고에서 제출할 버전과 포트폴리오를 직접 선택하세요.", "Keep up to 30 resumes, 100 versions each. Choose which version and portfolio to submit per gig.")}</p><div className="flex flex-wrap items-center gap-2"><button className={collabPrimary} disabled={busy} onClick={startCreate}>{bt("새 이력서 작성", "Write a new resume")}</button>{items && items.length > 0 && <button type="button" data-testid="hiring-resume-export-csv" className={collabButton} onClick={handleExportResumesCsv}><FileSpreadsheet size={16} aria-hidden="true" />{bt("이력서 목록 CSV", "Export resumes CSV")}</button>}</div></header>
    {items && items.length > 0 ? (
      <SurfaceTelemetryAudioHud
        testId="hiring-workspace-telemetry-hud"
        audioButtonTestId="hiring-workspace-audio-btn"
        locale={bt("ko", "en") === "en" ? "en" : "ko"}
        title={bt("비공개 이력서 제출 준비 현황", "Resume submission readiness")}
        summaryBadge={bt(`${visibleItems?.length ?? 0}/${items.length}건`, `${visibleItems?.length ?? 0}/${items.length} shown`)}
        segments={[
          { id: "ready", label: bt("제출 가능", "Ready"), value: items.filter((i) => !i.submissionBlocked).length, tone: "good" },
          { id: "blocked", label: bt("권리 제한", "Blocked"), value: items.filter((i) => i.submissionBlocked).length, tone: "warn" },
          { id: "visible", label: bt("필터 일치", "Filtered"), value: visibleItems?.length ?? 0, tone: "accent" },
        ]}
      />
    ) : null}
    {items && items.length > 0 && (
      <section className="grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end">
        <CollabField label={bt("이력서·필명·도구 검색", "Search title, pen name, or tools")}>
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 mt-1 -translate-y-1/2 text-fg-3" />
            <QueryInput type="search" data-testid="hiring-resume-search" className={`${collabInput} pl-9`} value={searchQuery} onChange={(event) => updateResumeQuery(event.target.value, blockFilter)} placeholder={bt("이력서 제목, 필명, 역할 검색", "Search resume title, pen name, role")} />
          </div>
        </CollabField>
        <CollabField label={bt("제출 상태 필터", "Submission readiness")}>
          <select data-testid="hiring-resume-status-filter" className={collabInput} value={blockFilter} onChange={(event) => updateResumeQuery(searchQuery, parseHiringResumeBlockFilter(event.target.value))}>
            <option value="all">{bt("전체 이력서", "All resumes")}</option>
            <option value="ready">{bt("제출 가능", "Ready to submit")}</option>
            <option value="blocked">{bt("제출 제한됨", "Submission blocked")}</option>
          </select>
        </CollabField>
        {hasResumeFilters && (
          <button type="button" data-testid="hiring-resume-filter-reset" className={collabButton} onClick={() => updateResumeQuery("", "all")}>
            <RotateCcw size={15} aria-hidden="true" />
            {bt("필터 초기화", "Reset filters")}
          </button>
        )}
      </section>
    )}
    {error && <CollabNotice error>{error}<button className={`${collabButton} ml-3`} onClick={() => { setError(""); setReload((value) => value + 1); }}>{bt("다시 불러오기", "Reload")}</button></CollabNotice>}{note && <CollabNotice>{note}</CollabNotice>}
    {!items && !error && <div role="status" aria-label={bt("이력서를 불러오는 중", "Loading resumes")} className="grid gap-4 md:grid-cols-2"><div className="skeleton h-36 rounded-xl" /><div className="skeleton h-36 rounded-xl" /></div>}
    {items?.length === 0 && (
      <ActionableEmptyState
        icon={FileUser}
        art="team"
        title={bt("저장한 이력서가 없어요.", "No saved resumes yet.")}
        description={bt("첫 이력서를 작성해 두면 공고에서 원하는 버전을 골라 바로 지원할 수 있어요.", "Write your first resume now and you'll be able to pick a version and apply right from any gig post.")}
        primary={{ href: "/collaborate/positions", label: bt("모집 조건 둘러보기", "Browse open positions") }}
      >
        <button type="button" className={collabPrimary} disabled={busy} onClick={startCreate}>
          {bt("첫 이력서 작성하기", "Write my first resume")}
        </button>
      </ActionableEmptyState>
    )}
    {items && items.length > 0 && visibleItems?.length === 0 && (
      <p role="status" className="rounded-xl border border-dashed border-line bg-panel p-6 text-center text-sm text-fg-3">
        {bt("선택한 검색·상태 조건에 맞는 이력서가 없어요.", "No resumes match your current search and status filters.")}
      </p>
    )}
    {edit && <ResumeEditor key={`${edit.id}:${edit.input.expectedRevision}`} initial={edit.input} busy={busy} onCancel={() => setEdit(null)} onSave={(input) => { void act(async () => { await hiringClient.save(edit.id, input); setEdit(null); setVersions(null); }, bt("새 버전을 저장했어요. 기존 제출본은 바뀌지 않아요.", "Saved a new version. Existing submissions stay unchanged.")); }} />}
    <ul className="grid gap-4 md:grid-cols-2">{visibleItems?.map((item) => <li key={item.id} className="space-y-3 rounded-xl border border-line bg-panel p-5"><h3 className="text-lg font-bold">{item.title}</h3>{item.submissionBlocked && <p className="text-sm text-danger">{bt("원본 경력의 권리가 철회되어 제출할 수 없는 이력서예요.", "This resume can't be submitted because rights to the source career record were revoked.")}</p>}<p className="text-sm">{bt(`버전 ${item.revision} · ${new Date(item.updatedAt).toLocaleString("ko-KR")}`, `v${item.revision} · ${new Date(item.updatedAt).toLocaleString("en-US")}`)}</p><div className="flex flex-wrap gap-2"><button className={collabButton} disabled={busy} onClick={() => { setVersions(null); setEdit({ id: item.id, input: { title: item.title, content: item.currentVersion.content, expectedRevision: item.revision } }); }}>{bt("수정", "Edit")}</button><button className={collabButton} disabled={busy} onClick={() => { void act(async () => { const list = await hiringClient.versions(item.id); setVersions(list); setSelected(list[0]?.id ?? ""); setEdit(null); }, bt("저장한 버전을 불러왔어요.", "Loaded the saved versions.")); }}>{bt("버전·미리보기", "Versions · preview")}</button><button className={collabButton} disabled={busy} onClick={() => { if (globalThis.confirm(bt("모든 이력서 버전과 파생 제출본 내용을 지울까요? 별도 지원 메시지·연락처는 남아요. 함께 지우려면 해당 공고에서 지원을 철회해 주세요.", "Delete all versions of this resume and derived submissions? Separate application messages and contacts remain; withdraw the application on the post to remove those too."))) void act(async () => { await hiringClient.remove(item.id, item.revision); setVersions(null); setEdit(null); }, bt("이력서와 파생 제출본 내용을 삭제했어요. 지원 메시지·연락처는 해당 공고에서 지원 철회로 지울 수 있어요.", "Deleted the resume and derived submissions. Remove application messages and contacts by withdrawing on the post.")); }}>{bt("삭제", "Delete")}</button></div></li>)}</ul>
    {versions && <section className="space-y-4"><CollabField label={bt("저장 버전", "Saved versions")}><select className={collabInput} value={selected} onChange={(event) => setSelected(event.target.value)}>{versions.map((item) => <option key={item.id} value={item.id}>{bt(`버전 ${item.revision} · ${new Date(item.createdAt).toLocaleString("ko-KR")}`, `v${item.revision} · ${new Date(item.createdAt).toLocaleString("en-US")}`)}</option>)}</select></CollabField><button className={collabButton} onClick={() => globalThis.print()}>{bt("인쇄·PDF 저장", "Print · save PDF")}</button>{version && <ResumePreview content={version.content} />}</section>}
  </div>;
}

import { FileSpreadsheet, RotateCcw, Search, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  buildCollaborationModerationCsv,
  parseModerationVisibilityFilter,
  type ModerationVisibilityFilter,
} from "./collaboration-moderation-csv";
import { CollabField, CollabLogin, CollabNotice, collabButton, collabInput } from "./collaboration-ui";
import { useAdminGate } from "../admin/public/admin-client";
import type { CollaborationReport } from "@toonstudio/contracts/collaboration";
import Link from "@/shared/navigation/router-link";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getApiErrorMessage } from "@/platform/api";
import { collaborationClient } from "@/platform/collaboration-client";
import { Container } from "@/shared/components/section";

const SCOPE = "domains.collaboration.CollaborationModerationPage";

export function CollaborationModerationPage() {
  const bt = useBilingual(SCOPE);
  const { gate, uid } = useAdminGate();
  useDocumentTitle(bt("구인·의뢰 신고 검토 · ToonStudio", "Gig & commission report review · ToonStudio"));
  return <Container size="wide" className="max-w-4xl py-10">
    <Link href="/collaborate" className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent transition-colors hover:bg-accent-soft">{bt("구인·의뢰로 돌아가기", "Back to gigs & commissions")}</Link>
    <h1 className="mt-6 text-3xl font-bold text-fg">{bt("신고 검토", "Report review")}</h1>
    <p className="mt-3 text-sm text-fg-3">{bt("운영자 전용 · 삭제되지 않은 공고의 최근 신고 100건", "Moderator-only · latest 100 reports on non-deleted posts")}</p>
    <div className="mt-6">
      {gate.kind === "admin" ? <Reports key={uid ?? "admin"} />
        : gate.kind === "loading" ? <p role="status">{bt("운영자 권한을 확인하고 있어요.", "Checking moderator access…")}</p>
        : gate.kind === "guest" ? <CollabLogin />
        : gate.kind === "forbidden" ? <CollabNotice error>{bt("운영자만 접근할 수 있어요.", "Moderators only.")}</CollabNotice>
        : <CollabNotice error>{gate.message || bt("권한을 확인하지 못했어요.", "Couldn't verify access.")} <button type="button" className={`${collabButton} ml-3`} onClick={() => window.location.reload()}>{bt("다시 시도", "Retry")}</button></CollabNotice>}
    </div>
  </Container>;
}
function Reports() {
  const bt = useBilingual(SCOPE);
  const [params, setParams] = useSearchParams();
  const searchQuery = params.get("q") ?? "";
  const visibilityFilter: ModerationVisibilityFilter = parseModerationVisibilityFilter(
    params.get("visibility"),
  );
  const [items, setItems] = useState<CollaborationReport[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void collaborationClient.reports(controller.signal).then((result) => {
      if (!Array.isArray(result)) throw new Error(bt("신고 목록 응답을 확인하지 못했어요.", "Couldn't verify the report list response."));
      if (!controller.signal.aborted) { setItems(result); setError(""); }
    }).catch(async (reason) => { const message = await getApiErrorMessage(reason, bt("신고를 불러오지 못했어요.", "Couldn't load reports.")); if (!controller.signal.aborted) setError(message); });
    return () => controller.abort();
  }, [refresh, bt]);
  async function moderate(item: CollaborationReport) {
    if (busy) return;
    setBusy(true);
    try { await collaborationClient.moderate(item.postId, !item.hidden); setRefresh((value) => value + 1); }
    catch (reason) { setError(await getApiErrorMessage(reason, bt("공개 여부를 변경하지 못했어요.", "Couldn't change visibility."))); }
    finally { setBusy(false); }
  }
  function updateFilters(nextQ: string, nextVis: ModerationVisibilityFilter) {
    const next = new URLSearchParams(params);
    if (nextQ.trim()) next.set("q", nextQ);
    else next.delete("q");
    if (nextVis !== "all") next.set("visibility", nextVis);
    else next.delete("visibility");
    setParams(next, { replace: true });
  }
  const visibleItems = useMemo(() => {
    if (!items) return null;
    const needle = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (visibilityFilter === "visible" && item.hidden) return false;
      if (visibilityFilter === "hidden" && !item.hidden) return false;
      if (!needle) return true;
      return `${item.title} ${item.reason} ${item.postId}`.toLowerCase().includes(needle);
    });
  }, [items, searchQuery, visibilityFilter]);
  function handleExportReportsCsv() {
    const source = visibleItems && visibleItems.length > 0 ? visibleItems : (items ?? []);
    if (source.length === 0) return;
    const csv = buildCollaborationModerationCsv(source);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-collab-reports-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const hasActiveFilters = Boolean(searchQuery.trim() || visibilityFilter !== "all");
  return <div className="space-y-4">
    {error && <CollabNotice error>{error}<button type="button" className={`${collabButton} ml-3`} onClick={() => setRefresh((value) => value + 1)}>{bt("다시 불러오기", "Reload")}</button></CollabNotice>}
    {!items && !error && <div role="status" aria-label={bt("신고를 불러오는 중", "Loading reports")} className="space-y-4"><div className="skeleton h-40 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /></div>}
    {items && items.length > 0 ? (
      <SurfaceTelemetryAudioHud
        testId="collab-moderation-telemetry-hud"
        audioButtonTestId="collab-moderation-audio-btn"
        locale={bt("ko", "en") === "en" ? "en" : "ko"}
        title={bt("신고 공고 공개·차단 분포", "Reported post visibility split")}
        summaryBadge={bt(`${visibleItems?.length ?? 0}/${items.length}건`, `${visibleItems?.length ?? 0}/${items.length} shown`)}
        segments={[
          { id: "visible", label: bt("공개 유지", "Visible"), value: items.filter((i) => !i.hidden).length, tone: "good" },
          { id: "hidden", label: bt("비공개 전환", "Hidden"), value: items.filter((i) => i.hidden).length, tone: "warn" },
          { id: "filtered", label: bt("필터 일치", "Filtered"), value: visibleItems?.length ?? 0, tone: "accent" },
        ]}
      />
    ) : null}
    {items && items.length > 0 && (
      <section className="grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[minmax(0,1fr)_200px_auto_auto] sm:items-end">
        <CollabField label={bt("신고 제목·사유 검색", "Search title or reason")}>
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 mt-1 -translate-y-1/2 text-fg-3" />
            <input type="search" data-testid="collab-mod-search" value={searchQuery} onChange={(event) => updateFilters(event.target.value, visibilityFilter)} placeholder={bt("공고 제목, 사유 검색", "Search post title or reason")} className={`${collabInput} pl-9`} />
          </div>
        </CollabField>
        <CollabField label={bt("공개 상태", "Visibility")}>
          <select data-testid="collab-mod-visibility-filter" value={visibilityFilter} onChange={(event) => updateFilters(searchQuery, parseModerationVisibilityFilter(event.target.value))} className={collabInput}>
            <option value="all">{bt("전체 신고", "All reports")}</option>
            <option value="visible">{bt("공개 중", "Visible")}</option>
            <option value="hidden">{bt("비공개 처리됨", "Hidden")}</option>
          </select>
        </CollabField>
        {hasActiveFilters && (
          <button type="button" data-testid="collab-mod-filter-reset" className={collabButton} onClick={() => updateFilters("", "all")}>
            <RotateCcw size={15} aria-hidden="true" />
            {bt("초기화", "Reset")}
          </button>
        )}
        <button type="button" data-testid="collab-mod-export-csv" className={collabButton} onClick={handleExportReportsCsv}>
          <FileSpreadsheet size={15} aria-hidden="true" />
          {bt("신고 감사 CSV", "Export CSV")}
        </button>
      </section>
    )}
    {items?.length === 0 && (
      <ActionableEmptyState
        icon={ShieldCheck}
        art="generic"
        title={bt("접수된 신고가 없어요", "No reports received")}
        description={bt("현재 검토 대기 중인 구인·의뢰 신고가 없어요. 새로운 신고가 접수되면 여기에 표시돼요.", "No gig or commission reports are waiting for review. New reports will appear here.")}
        primary={{ href: "/collaborate", label: bt("구인·의뢰 게시판 보기", "View the gigs board") }}
        secondary={{ href: "/collaborate/new", label: bt("공고 등록하기", "Post a gig") }}
      />
    )}
    {items && items.length > 0 && visibleItems?.length === 0 && (
      <p role="status" className="rounded-2xl border border-dashed border-line bg-panel p-6 text-center text-sm text-fg-3">
        {bt("현재 검색·상태 필터 조건과 일치하는 신고가 없어요.", "No reports match your current search and visibility filters.")}
      </p>
    )}
    {visibleItems?.map((item, index) => <article key={`${item.postId}:${index}`} className="rounded-2xl border border-line bg-panel p-5">
      <Link href={`/collaborate/${item.postId}`} className="inline-flex min-h-11 items-center text-lg font-bold text-fg hover:text-accent">{item.title}</Link>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-fg-2">{item.reason}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-fg-3">{new Date(item.createdAt).toLocaleString("ko-KR")} · {item.hidden ? bt("비공개", "Hidden") : bt("공개 중", "Visible")}</span><button type="button" disabled={busy} className={collabButton} onClick={() => { void moderate(item); }}>{item.hidden ? bt("공개 복원", "Restore visibility") : bt("공고 비공개", "Hide post")}</button></div>
    </article>)}
  </div>;
}

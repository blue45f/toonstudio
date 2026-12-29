import { COMMUNITY_SCOPE_LABEL_WITH_ALL } from "@toonstudio/contracts/community-ui";
import { ArrowLeft, Ban, CheckCircle2, Download, Eye, EyeOff, ImageOff, MessagesSquare, RefreshCw, Search, ShieldAlert, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { adminButtonClass, adminFetch, AdminApiError } from "../../platform/http/admin-console-client";
import {
  getSharedAssetContent,
  listSharedAssetModerationQueue,
  moderateSharedAsset,
} from "../../platform/http/admin-creator-moderation-api";
import { useAdminGate } from "../../platform/http/admin-gate-state";
import { verifyStudioSharedAssetContent } from "../../shared/lib/admin-shared-asset-verify";
import { useI18n, useT } from "../../shared/lib/i18n";
import { formatI18nTemplate, translateCurrentStaticSourceText } from "../../shared/lib/i18n-bilingual-copy";
import { cn, relativeDate } from "../../shared/lib/utils";
import Link, { Container, useDocumentTitle } from "../../shared/ui/primitives";

import {
  buildAdminAssetReportsCsv,
  buildAdminCommunityPostsCsv,
  downloadAdminCsv as downloadAdminCommunityCsv,
  parseAdminCommunityScopeParam,
  parseAdminCommunityVisibilityParam,
  type CommunityVisibilityFilter,
} from "./admin-console-model";
import { loadAdminI18nLocale } from "./admin-i18n-loader";
import { AdminDialog, AdminEmptyState, AdminGateFallback } from "./components/admin-ui";
import { AdminConsoleVisualHud } from "./components/AdminConsoleVisualHud";
import { CreatorMarketplaceModerationBoard } from "./components/CreatorMarketplaceModerationBoard";
import {
  ParticipationCollaborationReview,
  type ParticipationReviewPageRequest,
  type ParticipationReviewPageResult,
} from "./ParticipationCollaborationPanel";

import type { SharedAssetModerationQueueItem } from "../../platform/http/admin-creator-moderation-api";
import type { FanCafeScopeFilter } from "@toonstudio/contracts/types";


/** 관리자 HTTP 권한 판정은 이 adapter가 소유하고 참여 도메인에는 결과만 전달한다. */
async function loadParticipationReviewPage({ actorId, limit, before, signal }: ParticipationReviewPageRequest): Promise<ParticipationReviewPageResult> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("before", before);
  try {
    return { kind: "loaded", data: await adminFetch<unknown>(`/community-participation?${params.toString()}`, actorId, { signal }) };
  } catch (error: unknown) {
    if (error instanceof AdminApiError && (error.status === 401 || error.status === 403)) return { kind: "forbidden" };
    throw error;
  }
}

interface ModerationPost {
  id: string;
  scope: string;
  targetId: string;
  targetLabel: string;
  kind: string;
  title: string;
  excerpt: string;
  imageCount: number;
  hidden: boolean;
  createdAt: string | null;
  author: { id: string; name: string | null; email: string | null };
  replyCount: number;
}
// 커뮤니티 모더레이션 분할 라우트(/admin/community) — 게시글 숨김/해제·첨부 제거·완전 삭제.
export function AdminCommunityPage() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  useDocumentTitle(t("admin.community.title"));
  const { gate, uid } = useAdminGate();

  useEffect(() => {
    void loadAdminI18nLocale(lang);
  }, [lang]);

  return (
    <Container size="wide" className="py-10">
      <header className="mb-8">
        <p className="eyebrow flex items-center gap-1.5 text-accent">
          <MessagesSquare size={13} /> {t("admin.community.eyebrow")}
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{t("admin.community.title")}</h1>
        <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-fg-3">
          {t("admin.community.desc")}
        </p>
        <Link href="/admin" className="mt-3 inline-flex min-h-11 items-center gap-1 text-xs font-medium text-accent">
          <ArrowLeft size={13} />
          {t("admin.members.backToConsole")}
        </Link>
      </header>

      <AdminGateFallback gate={gate} />
      {gate.kind === "admin" && uid && (
        <div className="space-y-10">
          <ParticipationCollaborationReview currentUserId={uid} verifiedAdministratorId={gate.me.id} loadPage={loadParticipationReviewPage} />
          <CreatorMarketplaceModerationBoard />
          <AssetModerationBoard />
          <ModerationBoard uid={uid} />
        </div>
      )}
    </Container>
  );
}


function AssetModerationBoard() {
  const [items, setItems] = useState<SharedAssetModerationQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inspectionBusyId, setInspectionBusyId] = useState<string | null>(null);
  const [originalInspection, setOriginalInspection] = useState<{
    assetId: string;
    dataUrl: string;
  } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const t = useT();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    listSharedAssetModerationQueue({ status: "open", limit: 20 })
      .then((data) => {
        if (alive) setItems(data);
      })
      .catch((reason) => {
        if (alive) setError(reason instanceof Error ? reason.message : "Error loading reports.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [refreshTick]);

  async function review(
    item: SharedAssetModerationQueueItem,
    status: "published" | "under_review" | "rejected"
  ) {
    if (busyId) return;
    setBusyId(item.reportId);
    setError(null);
    try {
      await moderateSharedAsset(item.asset.id, { status, note: notes[item.reportId]?.trim() || undefined });
      if (status === "under_review") {
        setItems((current) => current.map((candidate) => candidate.reportId === item.reportId
          ? { ...candidate, asset: { ...candidate.asset, moderationStatus: status } }
          : candidate));
      } else {
        setItems((current) => current.filter((candidate) => candidate.asset.id !== item.asset.id));
        setOriginalInspection((current) => current?.assetId === item.asset.id ? null : current);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Status update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function inspectOriginal(item: SharedAssetModerationQueueItem) {
    if (originalInspection?.assetId === item.asset.id) {
      setOriginalInspection(null);
      return;
    }
    if (inspectionBusyId) return;
    setInspectionBusyId(item.asset.id);
    setError(null);
    try {
      const content = await getSharedAssetContent(item.asset.id);
      const verified = await verifyStudioSharedAssetContent(item.asset, content);
      setOriginalInspection({ assetId: item.asset.id, dataUrl: verified.dataUrl });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Error inspecting original.");
    } finally {
      setInspectionBusyId(null);
    }
  }

  return (
    <section aria-labelledby="asset-moderation-title">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow flex items-center gap-1.5 text-warn"><ShieldAlert size={13} aria-hidden="true" /> {t("admin.community.assetReportsEyebrow", "에셋 신고 검토")}</p>
          <h2 id="asset-moderation-title" className="mt-1 text-xl font-bold text-fg">{t("admin.community.assetReportsTitle")}</h2>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">{t("admin.community.assetReportsDesc")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!items.length}
            onClick={() => downloadAdminCommunityCsv("toonstudio-admin-asset-reports.csv", buildAdminAssetReportsCsv(items))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
          >
            <Download size={13} aria-hidden="true" />
            신고 에셋 CSV
          </button>
          <button type="button" onClick={() => setRefreshTick((tick) => tick + 1)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised">
            <RefreshCw size={13} className={cn(loading && "animate-spin motion-reduce:animate-none")} /> {t("admin.community.refreshReports")}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="mb-3 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{error}</p>}
      {loading ? (
        <div className="space-y-2.5">{Array.from({ length: 3 }).map((_, index) => <div key={index} className="skeleton h-40 rounded-xl" />)}</div>
      ) : error && items.length === 0 ? null : items.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldAlert size={20} />}
          title={t("admin.community.noAssetReports")}
        />
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const busy = busyId === item.reportId;
            const showingOriginal = originalInspection?.assetId === item.asset.id;
            const loadingOriginal = inspectionBusyId === item.asset.id;
            return (
              <li key={item.reportId} className="grid gap-4 rounded-2xl border border-line bg-card/60 p-4 sm:grid-cols-[9rem_1fr]">
                <div className="space-y-2">
                  <div className="flex h-36 items-center justify-center overflow-hidden rounded-xl border border-line bg-raised/50">
                    <img
                      src={showingOriginal ? originalInspection.dataUrl : item.asset.previewDataUrl}
                      alt={item.asset.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(inspectionBusyId && !loadingOriginal)}
                    aria-pressed={showingOriginal}
                    onClick={() => void inspectOriginal(item)}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
                  >
                    <Eye size={12} />
                    {loadingOriginal ? t("admin.community.verifying") : showingOriginal ? t("admin.community.previewData") : t("admin.community.verifyOriginal")}
                  </button>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
                    <span className="rounded-full bg-bad/10 px-2 py-0.5 font-semibold text-bad">{item.reason}</span>
                    <span>{item.asset.licenseLabel ?? item.asset.license}</span>
                    {item.asset.containsAi && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-accent">AI</span>}
                    <span className="ml-auto">{translateCurrentStaticSourceText("domains.admin.AdminCommunityPage", "en", "Reports ")}{item.asset.reportCount ?? 1}</span>
                  </div>
                  <h3 className="mt-2 truncate text-sm font-bold text-fg">{item.asset.name}</h3>
                  <p className="mt-1 text-xs text-fg-3">{item.asset.author.name} · {item.reporter.id}</p>
                  {item.details && <p className="mt-2 rounded-lg bg-raised/60 px-3 py-2 text-xs leading-relaxed text-fg-2">{item.details}</p>}
                  <input
                    value={notes[item.reportId] ?? ""}
                    onChange={(event) => setNotes((current) => ({ ...current, [item.reportId]: event.target.value.slice(0, 500) }))}
                    placeholder={t("admin.community.notePlaceholder")}
                    className="mt-3 min-h-11 w-full rounded-lg border border-line bg-canvas/50 px-3 text-xs text-fg outline-none focus:border-accent"
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void review(item, "published")} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-good/40 px-3 text-xs font-semibold text-good hover:bg-good/10 disabled:opacity-45"><CheckCircle2 size={13} /> {t("admin.community.approveAsset")}</button>
                    <button type="button" disabled={busy} onClick={() => void review(item, "under_review")} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/40 px-3 text-xs font-semibold text-warn hover:bg-warn/10 disabled:opacity-45"><ShieldAlert size={13} /> {t("admin.community.reviewAsset")}</button>
                    <button type="button" disabled={busy} onClick={() => void review(item, "rejected")} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/40 px-3 text-xs font-semibold text-bad hover:bg-bad/10 disabled:opacity-45"><Ban size={13} /> {t("admin.community.rejectAsset")}</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ModerationBoard({ uid }: { uid: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = parseAdminCommunityScopeParam(searchParams.get("scope"));
  const visibility = parseAdminCommunityVisibilityParam(searchParams.get("visibility"));
  const urlQuery = searchParams.get("q") ?? "";
  const [posts, setPosts] = useState<ModerationPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState<{ basedOn: string; text: string } | null>(null);
  const searchText = searchDraft?.basedOn === urlQuery ? searchDraft.text : urlQuery;
  const queryText = urlQuery.trim();
  const [refreshTick, setRefreshTick] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: "clearAttachments"; post: ModerationPost }
    | { kind: "deletePost"; post: ModerationPost }
    | null
  >(null);
  const t = useT();

  const updateFilterUrl = (patch: {
    scope?: FanCafeScopeFilter;
    visibility?: CommunityVisibilityFilter;
    q?: string;
  }) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (patch.scope === "all") next.delete("scope");
      else if (patch.scope !== undefined) next.set("scope", patch.scope);
      if (patch.visibility === "all") next.delete("visibility");
      else if (patch.visibility !== undefined) next.set("visibility", patch.visibility);
      if (patch.q !== undefined) {
        const q = patch.q.trim();
        if (q) next.set("q", q); else next.delete("q");
      }
      return next;
    }, { replace: true });
  };

  const scopeFilters: { value: FanCafeScopeFilter; label: string }[] = (
    ["all", "title", "author", "pencafe", "cafe"] as const
  ).map((value) => ({ value, label: COMMUNITY_SCOPE_LABEL_WITH_ALL[value] }));

  const visibilityFilters = [
    { value: "all", label: t("admin.revenue.filterAll") },
    { value: "visible", label: t("admin.plans.statusActive") },
    { value: "hidden", label: t("admin.community.hidePost") },
  ] as const;

  useEffect(() => {
    const q = searchText.trim();
    if (q === queryText) return;
    const timer = setTimeout(() => {
      setSearchDraft(null);
      setSearchParams((prev) => {
        const currentQ = prev.get("q") ?? "";
        if (currentQ === q) return prev;
        const next = new URLSearchParams(prev);
        if (q) next.set("q", q); else next.delete("q");
        return next;
      }, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [queryText, searchText, setSearchParams]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ limit: "100" });
    if (scope !== "all") params.set("scope", scope);
    if (visibility !== "all") params.set("visibility", visibility);
    if (queryText) params.set("q", queryText);
    adminFetch<{ items: ModerationPost[] }>(`/community/posts?${params.toString()}`, uid)
      .then((data) => alive && setPosts(data.items ?? []))
      .catch((e: AdminApiError) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [queryText, refreshTick, scope, uid, visibility]);

  async function run(postId: string, action: () => Promise<void>) {
    if (busyId) return;
    setBusyId(postId);
    setActionError(null);
    setActionNotice(null);
    try {
      await action();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Failed.");
    } finally {
      setBusyId(null);
    }
  }

  function toggleHidden(post: ModerationPost) {
    const nextHidden = !post.hidden;
    void run(post.id, async () => {
      await adminFetch(`/content/fan_post/${encodeURIComponent(post.id)}/visibility`, uid, {
        method: "POST",
        body: JSON.stringify({ hidden: nextHidden }),
      });
      setPosts((current) => current.map((item) => (item.id === post.id ? { ...item, hidden: nextHidden } : item)));
      setActionNotice(
        nextHidden
          ? `“${post.title}” 게시글을 숨김 처리했어요.`
          : `“${post.title}” 게시글 숨김을 해제했어요.`,
      );
    });
  }

  async function confirmDestructiveAction() {
    if (!pendingConfirm || busyId) return;
    const { kind, post } = pendingConfirm;
    await run(post.id, async () => {
      if (kind === "clearAttachments") {
        await adminFetch(`/community/posts/${encodeURIComponent(post.id)}/attachments/clear`, uid, { method: "POST" });
        setPosts((current) => current.map((item) => (item.id === post.id ? { ...item, imageCount: 0 } : item)));
        setActionNotice(`“${post.title}” 게시글의 첨부 이미지 ${post.imageCount}개를 제거했어요.`);
      } else {
        await adminFetch(`/community/posts/${encodeURIComponent(post.id)}`, uid, { method: "DELETE" });
        setPosts((current) => current.filter((item) => item.id !== post.id));
        setActionNotice(`“${post.title}” 게시글을 영구 삭제했어요.`);
      }
      setPendingConfirm(null);
    });
  }

  const isFiltered = scope !== "all" || visibility !== "all" || Boolean(searchText.trim());

  const exportPostsCsv = () => {
    const csvRows = posts.map((post) => ({
      id: post.id,
      scope: COMMUNITY_SCOPE_LABEL_WITH_ALL[(post.scope as FanCafeScopeFilter) ?? "all"] ?? post.scope,
      targetLabel: post.targetLabel,
      title: post.title,
      authorName: post.author.name,
      authorEmail: post.author.email,
      hidden: post.hidden,
      imageCount: post.imageCount,
      replyCount: post.replyCount,
      createdAt: post.createdAt,
    }));
    downloadAdminCommunityCsv("toonstudio-admin-community-posts.csv", buildAdminCommunityPostsCsv(csvRows));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-canvas/40 px-3 text-xs">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchDraft({ basedOn: urlQuery, text: event.target.value })}
            maxLength={80}
            aria-label={t("admin.community.searchPostPlaceholder")}
            placeholder={t("admin.community.searchPostPlaceholder")}
            className="min-h-11 w-56 min-w-0 border-none bg-transparent text-xs outline-none placeholder:text-fg-3"
          />
        </div>
        <div className="inline-flex flex-wrap rounded-xl border border-line bg-raised/40">
          {scopeFilters.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateFilterUrl({ scope: option.value })}
              aria-pressed={scope === option.value}
              className={cn(
                "inline-flex min-h-11 items-center px-3 text-xs font-medium transition-colors first:rounded-l-xl last:rounded-r-xl",
                scope === option.value ? "bg-accent text-on-accent" : "text-fg-3 hover:text-fg"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-xl border border-line bg-raised/40">
          {visibilityFilters.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateFilterUrl({ visibility: option.value as CommunityVisibilityFilter })}
              aria-pressed={visibility === option.value}
              className={cn(
                "inline-flex min-h-11 items-center px-3 text-xs font-medium transition-colors first:rounded-l-xl last:rounded-r-xl",
                visibility === option.value ? "bg-accent text-on-accent" : "text-fg-3 hover:text-fg"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        {isFiltered ? (
          <button
            type="button"
            onClick={() => {
              setSearchDraft(null);
              updateFilterUrl({ scope: "all", visibility: "all", q: "" });
            }}
            className="inline-flex min-h-11 items-center rounded-xl border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised"
          >
            필터 초기화
          </button>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!posts.length}
            onClick={exportPostsCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45"
          >
            <Download size={13} aria-hidden="true" />
            게시글 CSV
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((tick) => tick + 1)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line px-3 text-xs text-fg-3 transition-colors hover:bg-raised hover:text-fg"
          >
            <RefreshCw size={13} aria-hidden="true" className={cn(loading && "animate-spin motion-reduce:animate-none")} /> {t("admin.members.refresh")}
          </button>
        </div>
      </div>

      {!loading && posts.length > 0 ? (
        <AdminConsoleVisualHud
          title={t("admin.community.title")}
          alertActive={Boolean(error || actionError)}
          segments={[
            {
              id: "visible",
              label: t("admin.plans.statusActive"),
              count: posts.filter((p) => !p.hidden).length,
              tone: "good",
            },
            {
              id: "hidden",
              label: t("admin.community.hidePost"),
              count: posts.filter((p) => p.hidden).length,
              tone: "warn",
            },
            {
              id: "attachments",
              label: "Img",
              count: posts.filter((p) => p.imageCount > 0).length,
              tone: "muted",
            },
          ]}
        />
      ) : null}

      {actionNotice && (
        <p role="status" className="rounded-lg border border-good/35 bg-good/10 px-3 py-2 text-xs font-medium text-good">
          {actionNotice}
        </p>
      )}

      {(error || actionError) && (
        <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{error ?? actionError}</p>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="skeleton h-24 rounded-xl" />
          ))}
        </div>
      ) : error && posts.length === 0 ? null : posts.length === 0 ? (
        <AdminEmptyState
          icon={<MessagesSquare size={20} />}
          title={t("admin.community.noPosts")}
        />
      ) : (
        <ul className="space-y-2.5">
          {posts.map((post) => {
            const busy = busyId === post.id;
            return (
              <li
                key={post.id}
                className={cn("rounded-xl border border-line bg-card/60 p-4", post.hidden && "opacity-75")}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
                  <span className="rounded-full border border-line bg-raised/45 px-2 py-0.5 font-medium">
                    {COMMUNITY_SCOPE_LABEL_WITH_ALL[(post.scope as FanCafeScopeFilter) ?? "all"] ?? post.scope} ·{" "}
                    {post.targetLabel}
                  </span>
                  {post.hidden && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 font-medium text-warn">
                      <EyeOff size={10} aria-hidden="true" /> {t("admin.community.hidePost")}
                    </span>
                  )}
                  {post.imageCount > 0 && (
                    <span className="rounded-full bg-raised/60 px-2 py-0.5">{translateCurrentStaticSourceText("domains.admin.AdminCommunityPage", "en", "Img ")}{post.imageCount}</span>
                  )}
                  <span className="ml-auto">{post.createdAt ? relativeDate(post.createdAt) : "—"}</span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-fg">
                  {post.hidden ? (
                    post.title
                  ) : (
                    <Link
                      href={formatI18nTemplate(translateCurrentStaticSourceText("domains.admin.AdminCommunityPage", "en", "/community/post/{v0}"), { v0: String(encodeURIComponent(post.id)) })}
                      className="transition-colors hover:text-accent"
                    >
                      {post.title}
                    </Link>
                  )}
                </h3>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-3">{post.excerpt}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-3">
                  <span>
                    {post.author.name ?? "—"}
                    {post.author.email ? ` · ${post.author.email}` : ""}
                  </span>
                  <span>· {post.replyCount}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleHidden(post)}
                    disabled={busy}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/45 hover:text-accent disabled:opacity-45"
                  >
                    {post.hidden ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
                    {post.hidden ? t("admin.community.unhidePost") : t("admin.community.hidePost")}
                  </button>
                  {post.imageCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPendingConfirm({ kind: "clearAttachments", post })}
                      disabled={busy}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-fg-2 transition-colors hover:border-warn/45 hover:text-warn disabled:opacity-45"
                    >
                      <ImageOff size={13} aria-hidden="true" />
                      {t("admin.community.clearAttachments")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPendingConfirm({ kind: "deletePost", post })}
                    disabled={busy}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-fg-3 transition-colors hover:border-bad/45 hover:text-bad disabled:opacity-45"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    {t("admin.community.deletePost")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AdminDialog
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        title={
          pendingConfirm?.kind === "clearAttachments"
            ? t("admin.community.clearAttachments")
            : t("admin.community.deletePost")
        }
        description={
          pendingConfirm?.kind === "clearAttachments"
            ? `“${pendingConfirm.post.title}” 게시글에 첨부된 이미지 ${pendingConfirm.post.imageCount}개를 모두 제거합니다. 제거된 첨부 이미지는 되돌릴 수 없어요.`
            : pendingConfirm
              ? `“${pendingConfirm.post.title}” 게시글과 연결된 댓글을 영구 삭제합니다. 삭제 후에는 복구할 수 없어요.`
              : undefined
        }
        size="sm"
        busy={Boolean(busyId)}
        footer={
          <>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => setPendingConfirm(null)}
              className={adminButtonClass("ghost")}
            >
              {t("admin.plans.cancel")}
            </button>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => void confirmDestructiveAction()}
              className={adminButtonClass("danger")}
            >
              {pendingConfirm?.kind === "clearAttachments"
                ? t("admin.community.clearAttachments")
                : t("admin.community.deletePost")}
            </button>
          </>
        }
      />
    </div>
  );
}

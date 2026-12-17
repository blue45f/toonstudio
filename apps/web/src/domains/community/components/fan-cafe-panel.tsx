import {
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  Bell,
  MessageCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  FanCafeComposerColumn,
  FanCafeSpaceGuide,
  FanCafeStarterEmpty,
} from "./fan-cafe-composer";
import {
  KIND_ITEMS,
  TAG_CHIP_LIMIT,
  type FanCafeComposeLock,
  type FanCafeKindFilter,
} from "./fan-cafe-constants";
import { refreshFanCafeFeed } from "./fan-cafe-feed-refresh";
import { CafeBoardFeed } from "./CafeBoardFeed";
import { FanCafeFilterToggle } from "./fan-cafe-filter-toggle";
import FanPostCard from "./fan-cafe-post-card";
import { FanPostCardSkeleton } from "./fan-cafe-post-card-skeleton";
import { useCommunityItems, useCommunityRefreshRevision, useCommunityVisibilityKey } from "../use-community-visibility";
import { FAN_CAFE_SEARCH_LIMIT, useFanCafeSearch, type FanCafeRouteSearch } from "./use-fan-cafe-search";

import { getCommunityActorKey, useCommunityActorKey } from "./community-draft-scope";
import { FanCafeIncomingDraft } from "./FanCafeIncomingDraft";
import { canApplyIncomingFanCafeDraft, type IncomingFanCafeDraft } from "./fan-cafe-incoming-draft-model";
import { useFanCafeComposerDraft } from "./use-fan-cafe-composer-draft";
import { useFanCafePostSubmission } from "./use-fan-cafe-post-submission";
import { CommunityAttachmentComposer } from "../attachments/CommunityAttachmentComposer";
import { useCommunityUploads } from "../attachments/use-community-uploads";

import type { FanCafePost, FanCafeScopeFilter } from "@/shared/lib/types";

import { api, getApiErrorMessage } from "@/platform/api";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { getMemberBlockVisibilityKey } from "@/domains/community/public/member-block-visibility";
import {
  COMMUNITY_SCOPE_LABEL_WITH_ALL,
  FAN_CAFE_SCOPE_COPY,
} from "@/shared/lib/community-ui";
import { ensureArray } from "@/shared/lib/http-safe";
import {
  ATTACHMENT_MAX_COUNT,
  fileToAttachmentDataUrl,
} from "@/shared/lib/image-attach";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

export { FanPostImages } from "./fan-cafe-images";
export { FanPostReplySection } from "./fan-cafe-reply-section";
export type { FanCafeComposeLock };

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("FanCafePanel", ko, en);
const POSTS_LOAD_ERROR = () => bi("커뮤니티 글을 불러오지 못했어요.", "Couldn't load community posts.");
const MORE_POSTS_LOAD_ERROR = () => bi("글을 더 불러오지 못했어요.", "Couldn't load more posts.");
const SORT_ORDER = ["recent", "popular"] as const;

/** 빈 목록일 때 보여줄 안내 카드 — 전달한 페이지에서만 ActionableEmptyState로 렌더링된다. */
export type FanCafeEmptyGuide = {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly primary: { readonly href: string; readonly label: string };
  readonly secondary?: { readonly href: string; readonly label: string };
};

type FanCafePanelProps = {
  scope: FanCafeScopeFilter;
  targetId?: string;
  targetLabel: string;
  compact?: boolean;
  initialKind?: FanCafeKindFilter;
  feedFirst?: boolean;
  composeLock?: FanCafeComposeLock | null;
  emptyGuide?: FanCafeEmptyGuide;
  /** 글을 쓸 수 없는 통합 피드에서 "대화 공간 고르기" 안내를 숨긴다(페이지가 같은 입구를 이미 보여줄 때). */
  hideSpaceGuide?: boolean;
  /** 정렬·종류·태그·자동 갱신을 거르기 단추 하나 안에 접는다. */
  collapseFilters?: boolean;
  routeSearch?: FanCafeRouteSearch;
  onTopLevelReplyDelta?: (post: FanCafePost, delta: number) => void;
  onTopLevelPostCreated?: (post: FanCafePost) => void;
  incomingDraft?: IncomingFanCafeDraft | null;
  onIncomingDraftChange?: (draft: IncomingFanCafeDraft) => void;
  onIncomingPostCreated?: (post: FanCafePost) => void;
};

export function FanCafePanel(props: FanCafePanelProps) {
  const actorKey = useCommunityActorKey();
  return <FanCafePanelContent key={JSON.stringify([actorKey, props.scope, props.targetId])} {...props} />;
}

function FanCafePanelContent({
  scope,
  targetId,
  targetLabel,
  compact = false,
  initialKind = "all",
  feedFirst = false,
  composeLock = null,
  emptyGuide,
  hideSpaceGuide = false,
  collapseFilters = false,
  routeSearch,
  onTopLevelReplyDelta,
  onTopLevelPostCreated,
  incomingDraft = null,
  onIncomingDraftChange,
  onIncomingPostCreated,
}: FanCafePanelProps) {
  useBilingualI18nRevision();
  const actorKey = useCommunityActorKey();
  const userId = getAuthUserId();
  const sessionToken = useApp((s) => s.userId === userId ? s.sessionToken : null);
  const visibilityKey = useCommunityVisibilityKey();
  const refreshRevision = useCommunityRefreshRevision();
  const [posts, setPosts] = useCommunityItems<FanCafePost>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<FanCafeKindFilter>(initialKind);
  const draft = useFanCafeComposerDraft(userId, scope, targetId, initialKind === "all" ? "talk" : initialKind);
  const { title, setTitle, text, setText, tags, setTags, images, setImages, composeKind, setComposeKind,
    previewing, setPreviewing, draftSavedAt, pendingDraft, applyPendingDraft, discardPendingDraft, clearSubmittedDraft } = draft;
  const [sort, setSort] = useState<"popular" | "recent">("recent");
  const { searchField, queryText, resetSearch } = useFanCafeSearch(routeSearch);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedTagState, setSelectedTagState] = useState<{ context: string; tag: string | null }>({
    context: "",
    tag: null,
  });
  const [attachBusy, setAttachBusy] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(() => collapseFilters && Boolean(routeSearch?.query));
  const showFilters = !collapseFilters || filtersOpen;
  const [refreshTick, setRefreshTick] = useState(0);
  const [showMyPostsOnly, setShowMyPostsOnly] = useState(false);
  const [postPulse, setPostPulse] = useState(0);
  const postsRequestRef = useRef<{ signature: string; signal?: AbortSignal; ready: boolean }>({ signature: "", ready: false });
  const postPulseTimerRef = useRef<number | null>(null);
  const loadedPagesRef = useRef(1);
  const selectedTagContext = `${scope}|${targetId ?? ""}`;

  function applyTopLevelReplyDelta(postItem: FanCafePost, delta: number) {
    if (!Number.isFinite(delta) || delta === 0) return;
    setPosts((current) => {
      const nextPosts = current.map((item) =>
        item.id === postItem.id ? { ...item, replyCount: Math.max(0, item.replyCount + delta) } : item,
      );
      const changed = nextPosts.some((post, index) => post !== current[index]);
      if (!changed) return current;
      if (sort !== "popular") return nextPosts;
      return nextPosts
        .slice()
        .sort((a, b) => b.replyCount - a.replyCount || b.createdAt.localeCompare(a.createdAt));
    });
    onTopLevelReplyDelta?.(postItem, delta);
  }

  const selectedTag = selectedTagState.context === selectedTagContext ? selectedTagState.tag : null;
  const postTagSuggests = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      const counted = new Set<string>();
      for (const rawTag of post.tags) {
        const tag = String(rawTag ?? "")
          .replace(/^#/, "")
          .trim()
          .toLowerCase();
        if (!tag || counted.has(tag)) continue;
        counted.add(tag);
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    if (selectedTag && !counts.has(selectedTag)) counts.set(selectedTag, 0);
    return [...counts.entries()]
      .sort(([a, aCount], [b, bCount]) => Number(b === selectedTag) - Number(a === selectedTag)
        || bCount - aCount || a.localeCompare(b))
      .slice(0, TAG_CHIP_LIMIT);
  }, [posts, selectedTag]);

  const showOnlyMine = Boolean(showMyPostsOnly && userId);
  const defaultKind = feedFirst ? initialKind : "all";
  const hasActiveFilters = filterKind !== defaultKind || Boolean(selectedTag || queryText || showOnlyMine);

  function setSelectedTagFilter(tag: string | null) {
    setLoading(true);
    setLoadError(null);
    setError(null);
    setSelectedTagState({ context: selectedTagContext, tag });
  }

  const apiQuery = useMemo(() => {
    const params = new URLSearchParams({ scope, sort });
    if (scope !== "all" && targetId) params.set("targetId", targetId);
    if (filterKind !== "all") params.set("kind", filterKind);
    if (selectedTag) params.set("tag", selectedTag);
    if (showOnlyMine) params.set("mine", "true");
    return params.toString();
  }, [filterKind, scope, selectedTag, showOnlyMine, sort, targetId]);

  const requestSignature = JSON.stringify([scope, targetId, filterKind, sort, selectedTag, queryText, showOnlyMine, userId, visibilityKey]);

  const canComposePost = scope !== "all" && Boolean(targetId);
  const isUnifiedFlat = scope === "all" && hideSpaceGuide;
  const showSideColumn = canComposePost || !hideSpaceGuide;
  const authHeaders = useMemo(() => (sessionToken ? { "x-user-id": sessionToken } : undefined), [sessionToken]);
  const fileUploads = useCommunityUploads({ actorKey, slug: scope === "cafe" ? targetId : undefined,
    enabled: scope === "cafe" && Boolean(userId && targetId) && !composeLock, headers: authHeaders,
    attachments: draft.attachments, onChange: draft.setAttachments });
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const refresh = () => {
      if (document.visibilityState === "visible") {
        setLoading(true);
        setLoadError(null);
        setError(null);
        setRefreshTick((current) => current + 1);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [autoRefreshEnabled]);

  useEffect(() => {
    if (!postPulse) return;
    if (postPulseTimerRef.current) globalThis.clearTimeout(postPulseTimerRef.current);
    postPulseTimerRef.current = window.setTimeout(() => setPostPulse(0), 5500);
    return () => {
      if (postPulseTimerRef.current) {
        globalThis.clearTimeout(postPulseTimerRef.current);
        postPulseTimerRef.current = null;
      }
    };
  }, [postPulse]);

  useEffect(() => {
    return () => {
      if (postPulseTimerRef.current) {
        globalThis.clearTimeout(postPulseTimerRef.current);
        postPulseTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const isContextChanged = postsRequestRef.current.signature !== requestSignature;
    if (isContextChanged) loadedPagesRef.current = 1;
    const controller = new AbortController();
    const request = { signature: requestSignature, signal: controller.signal, ready: false };
    postsRequestRef.current = request;
    const resetTimer = globalThis.setTimeout(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setLoadError(null);
      if (isContextChanged) {
        setError(null);
        setPostPulse(0);
        setPosts([]);
        setHasMore(false);
        setNextCursor(null);
      }
    }, 0);
    const requestedPages = isContextChanged ? 1 : loadedPagesRef.current;
    refreshFanCafeFeed({ query: apiQuery, search: queryText, pages: requestedPages,
      signal: controller.signal, headers: authHeaders, errorMessage: POSTS_LOAD_ERROR() })
      .then((data) => {
        if (controller.signal.aborted) return;
        globalThis.clearTimeout(resetTimer);
        request.ready = true;
        loadedPagesRef.current = data.pages;
        const nextItems = data.items;
        let incomingPosts = 0;

        setPosts((currentPosts) => {
          if (!isContextChanged && sort === "recent" && currentPosts.length > 0) {
            const currentIds = new Set(currentPosts.map((post) => post.id));
            incomingPosts = nextItems.filter((post) => !currentIds.has(post.id)).length;
          }
          return nextItems;
        });

        if (!isContextChanged && incomingPosts > 0) setPostPulse(incomingPosts);
        setNextCursor(data.nextCursor ?? null);
        setHasMore(Boolean(data.hasMore));
        setLoadError(null);
      })
      .catch(async (caught) => {
        if ((caught as Error).name === "AbortError") return;
        const message = await getApiErrorMessage(caught, POSTS_LOAD_ERROR());
        if (!controller.signal.aborted) {
          if (isContextChanged) {
            setPosts([]);
            setHasMore(false);
            setNextCursor(null);
          }
          setLoadError(message);
        }
      })
      .finally(() => {
        globalThis.clearTimeout(resetTimer);
        if (!controller.signal.aborted) { setLoading(false); setLoadingMore(false); }
      });
    return () => {
      globalThis.clearTimeout(resetTimer);
      controller.abort();
    };
  }, [apiQuery, authHeaders, queryText, refreshTick, refreshRevision, requestSignature, setPosts, sort, visibilityKey]);

  async function loadMore() {
    const { signal, signature, ready } = postsRequestRef.current;
    if (!ready || !signal || signal.aborted || signature !== requestSignature || !nextCursor || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError(null);
    const params = new URLSearchParams(apiQuery);
    if (queryText) params.set("q", queryText);
    params.set("limit", "20");
    params.set("cursor", nextCursor);
    try {
      const data = await api.get<{
        items?: unknown;
        nextCursor?: string | null;
        hasMore?: boolean;
      }>(`/community/posts?${params.toString()}`, {
        signal, headers: authHeaders,
        errorMessage: MORE_POSTS_LOAD_ERROR(),
      });
      if (signal.aborted) return;
      if (!Array.isArray(data.items)) throw new Error("invalid payload");
      const nextItems = ensureArray<FanCafePost>(data.items);
      loadedPagesRef.current += 1;
      setPosts((current) => {
        const ids = new Set(current.map((post) => post.id));
        return [...current, ...nextItems.filter((post) => !ids.has(post.id))];
      });
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch (caught) {
      if (signal.aborted) return;
      const message = await getApiErrorMessage(caught, MORE_POSTS_LOAD_ERROR());
      if (!signal.aborted) setError(message);
    } finally {
      if (!signal.aborted) setLoadingMore(false);
    }
  }

  async function attachFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setAttachBusy(true);
    try {
      const incoming = [...files].slice(0, ATTACHMENT_MAX_COUNT - images.length);
      if (incoming.length === 0) {
        setError(`이미지는 최대 ${ATTACHMENT_MAX_COUNT}장까지 첨부할 수 있어요.`);
        return;
      }
      const converted: string[] = [];
      for (const file of incoming) converted.push(await fileToAttachmentDataUrl(file));
      setImages((current) => [...current, ...converted].slice(0, ATTACHMENT_MAX_COUNT));
    } catch (err) {
      setError(err instanceof Error ? err.message : "이미지를 처리하지 못했어요.");
    } finally {
      setAttachBusy(false);
    }
  }

  const { submit, isSubmittingPost } = useFanCafePostSubmission({
    actorKey, userId, scope, targetId, targetLabel, draft, headers: authHeaders, sort, setPosts, setError,
    canSubmitAttachments: fileUploads.canSubmit,
    canApplyList: () => postsRequestRef.current.signature === requestSignature && getMemberBlockVisibilityKey() === visibilityKey,
    matchesFilter: (created) => (filterKind === "all" || filterKind === created.kind)
      && (!selectedTag || created.tags.some((tag) => tag.toLowerCase() === selectedTag))
      && (!queryText || `${created.title} ${created.text}`.toLowerCase().includes(queryText)),
    clearSubmittedDraft, onCreated: (created, submitted) => {
      onTopLevelPostCreated?.(created);
      if (incomingDraft && submitted.incomingDraftId === incomingDraft.id) onIncomingPostCreated?.(created);
    }, onSaved: () => setRefreshTick((current) => current + 1),
  });

  function refreshNow() {
    setLoading(true);
    setLoadError(null);
    setError(null);
    setRefreshTick((current) => current + 1);
  }

  const headingTitle = scope === "cafe" || scope === "pencafe" || scope === "all" ? targetLabel : `${targetLabel} ${bi("대화방", "Board")}`;
  const composer = canComposePost ? (
    <div className="space-y-3">
      {incomingDraft && userId && !composeLock && <FanCafeIncomingDraft key={incomingDraft.id}
        incoming={incomingDraft} onChange={onIncomingDraftChange} applied={draft.incomingDraftId === incomingDraft.id}
        blocked={isSubmittingPost || fileUploads.blocked || !canApplyIncomingFanCafeDraft(draft)}
        onApply={(incoming) => { if (getCommunityActorKey() === actorKey && !isSubmittingPost && !fileUploads.blocked) draft.applyIncomingDraft(incoming); }} />}
    <FanCafeComposerColumn
      userId={userId}
      composeLock={composeLock}
      composeKind={composeKind}
      onComposeKindChange={setComposeKind}
      title={title}
      onTitleChange={setTitle}
      text={text}
      onTextChange={setText}
      tags={tags}
      onTagsChange={setTags}
      images={images}
      onRemoveImage={(index) => setImages((current) => current.filter((_, i) => i !== index))}
      onAttachFiles={(files) => void attachFiles(files)}
      attachBusy={attachBusy || fileUploads.blocked}
      fileAttachments={scope === "cafe" ? <CommunityAttachmentComposer text={draft.text} onTextChange={draft.setText} files={draft.attachments} uploads={fileUploads}
        disabled={isSubmittingPost || Boolean(pendingDraft)} /> : undefined}
      previewing={previewing}
      onTogglePreview={() => setPreviewing((current) => !current)}
      isSubmittingPost={isSubmittingPost}
      onSubmit={(sourceEl) => void submit(sourceEl)}
      draftSavedAt={draftSavedAt}
      pendingDraft={pendingDraft}
      onApplyDraft={applyPendingDraft}
      onDiscardDraft={discardPendingDraft}
      error={error}
    />
    </div>
  ) : !hideSpaceGuide ? (
    <div>
      <FanCafeSpaceGuide />
      {error && <p role="alert" className="mt-3 text-xs text-bad">{error}</p>}
    </div>
  ) : error ? (
    <p role="alert" className="text-xs text-bad">{error}</p>
  ) : null;
  return (
    <section
      className={cn(
        isUnifiedFlat
          ? "space-y-4"
          : "space-y-4 rounded-2xl border border-line bg-panel/35 p-4 sm:p-5",
      )}
    >
      <CampusObjectSource
        objects={posts.slice(0, 24).map((post) => ({
          id: post.id,
          title: post.title || post.text.slice(0, 80),
          href: `/community/post/${encodeURIComponent(post.id)}`,
          kind: "community-post",
          exposure: "public",
        }))}
      />

      {!isUnifiedFlat && !feedFirst ? (
        <div className="flex flex-col gap-2 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-accent">{COMMUNITY_SCOPE_LABEL_WITH_ALL[scope]}</p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-fg [word-break:keep-all] sm:text-xl">
              {headingTitle}
            </h2>
            <p className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-fg-2">
              {FAN_CAFE_SCOPE_COPY[scope]}
            </p>
          </div>
          <p className="shrink-0 text-xs text-fg-3">
            {translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "게시글 ")}
            <span className="font-medium tabular-nums text-fg-2">{posts.length}</span>
          </p>
        </div>
      ) : null}

      {/* 단일 통합 필터 툴바: 검색 + 8px 세그먼트 정렬(최신순 | 인기순) + 새로고침 + 평면 분류/태그 칩 */}
      <div className="conversation-controls space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {collapseFilters ? (
            <button type="button" aria-expanded={filtersOpen} aria-controls="fan-cafe-filters" onClick={() => setFiltersOpen((open) => !open)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-fg-2 aria-expanded:border-accent/55 aria-expanded:text-fg">
              <SlidersHorizontal size={16} aria-hidden="true" />
              {bi("거르기", "Filter")}
              {queryText || filterKind !== "all" || selectedTag || sort !== "recent" ? <span aria-hidden="true" className="size-2 rounded-full bg-accent" /> : null}
            </button>
          ) : null}
          {showFilters ? <div id="fan-cafe-filters" className="relative min-w-0 flex-1 basis-full sm:basis-60">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
            <input
              ref={searchInputRef}
              {...searchField}
              maxLength={FAN_CAFE_SEARCH_LIMIT}
              aria-label={bi("팬카페 글 검색 (제목·본문 키워드)", "Search fan cafe posts (title and body)")}
              placeholder={bi("제목·본문 검색", "Search title and body")}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas pl-9 pr-8 text-base sm:text-sm text-fg outline-none transition-colors duration-150 placeholder:text-fg-3 focus:border-accent motion-reduce:transition-none"
            />
            {searchField.value ? (
              <button
                type="button"
                onClick={() => { resetSearch(); searchInputRef.current?.focus(); }}
                aria-label={bi("검색어 지우기", "Clear search")}
                className="absolute right-0 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-md text-fg-3 hover:text-fg"
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div> : null}

          {showFilters ? <div
            role="group"
            aria-label={bi("정렬 기준", "Sort order")}
            className="inline-flex min-h-11 items-center gap-0.5 rounded-[10px] border border-line bg-panel p-1"
          >
            {SORT_ORDER.map((value) => {
              const active = sort === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (active) return;
                    setLoading(true);
                    setLoadError(null);
                    setError(null);
                    setSort(value);
                  }}
                  className={cn(
                    "min-h-11 min-w-11 whitespace-nowrap rounded-lg px-3 text-xs transition-colors duration-150 motion-reduce:transition-none",
                    active ? "bg-raised font-semibold text-fg" : "font-medium text-fg-3 hover:text-fg",
                  )}
                >
                  {value === "recent" ? bi("최신순", "Newest") : bi("인기순", "Popular")}
                </button>
              );
            })}
          </div> : null}

          {userId && showFilters ? (
            <FanCafeFilterToggle
              checked={showOnlyMine}
              onChange={(checked) => {
                setLoading(true);
                setLoadError(null);
                setError(null);
                setShowMyPostsOnly(checked);
              }}
              label={bi("내 글만 보기", "Only my posts")}
              className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2"
            />
          ) : null}

          <div className="ml-auto flex items-center gap-1.5">
            {postPulse > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent-soft px-2 py-1 text-xs tabular-nums text-accent">
                <Bell size={12} aria-hidden="true" />
                {translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "새 글 ")}
                {postPulse}
                {translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "개 반영")}
              </span>
            ) : null}
            {showFilters ? <FanCafeFilterToggle
              checked={autoRefreshEnabled}
              onChange={setAutoRefreshEnabled}
              label={bi("자동 갱신", "Auto sync")}
              className={cn("relative min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-transparent px-2.5 text-xs text-fg-3 hover:text-fg-2", collapseFilters ? "inline-flex" : "hidden sm:inline-flex")}
            /> : null}
            {showFilters ? <button
              type="button"
              onClick={refreshNow}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-transparent px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
            >
              <RefreshCw size={13} className={cn(loading && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
              {bi("새로고침", "Refresh")}
            </button> : null}
          </div>
        </div>

        {showFilters ? <div
          className="conversation-topics flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={bi("글 종류와 태그", "Post types and tags")}
        >
          {KIND_ITEMS.map((item) => {
            const active = filterKind === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (active) return;
                  setLoading(true);
                  setLoadError(null);
                  setError(null);
                  setFilterKind(item.value);
                }}
                className={cn(
                  "inline-flex min-h-11 min-w-11 shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none",
                  active
                    ? "border-accent/55 bg-accent-soft text-accent"
                    : "border-line bg-transparent text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                {bi(item.label, item.labelEn)}
              </button>
            );
          })}

          {postTagSuggests.length > 0 ? (
            <>
              <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />
              {postTagSuggests.map(([tag, count]) => {
                const active = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTagFilter(active ? null : tag)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 snap-start items-center whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none",
                      active
                        ? "border-accent/55 bg-accent-soft text-accent"
                        : "border-line bg-transparent text-fg-3 hover:bg-raised hover:text-fg",
                    )}
                  >
                    #{tag}
                    {!loading && !loadError && <span className="conversation-tag-count" aria-hidden="true">{count}</span>}
                  </button>
                );
              })}
            </>
          ) : null}
        </div> : null}
        {isUnifiedFlat && showFilters && !loading && !loadError && posts.length > 0 && (
          <p className="conversation-count" aria-live="polite">
            {bi(`불러온 글 ${posts.length}개`, `${posts.length} posts loaded`)}
            {postTagSuggests.length > 0 && bi(" · 태그 숫자는 이 목록의 글 수예요.", " · Tag counts refer to this list.")}
          </p>
        )}
      </div>

      <div className={cn("grid gap-4", showSideColumn && !compact && (feedFirst ? "lg:grid-cols-[1.35fr_0.65fr]" : "lg:grid-cols-[0.9fr_1.1fr]"))}>
        {!feedFirst && composer}

        <div className="flex flex-col gap-3">
          {!loading && loadError && posts.length > 0 ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel/60 px-3.5 py-2 text-xs text-fg-2"
            >
              <span className="min-w-0 flex-1">최신 글을 확인하지 못해 마지막으로 불러온 목록을 표시해요.</span>
              <button
                type="button"
                onClick={refreshNow}
                className="min-h-11 rounded-lg border border-line bg-raised px-2.5 font-medium text-fg transition-colors duration-150 hover:border-accent/50 motion-reduce:transition-none"
              >
                다시 확인
              </button>
            </div>
          ) : null}

          {loading && posts.length === 0 ? (
            <>
              <FanPostCardSkeleton />
              <FanPostCardSkeleton />
            </>
          ) : loadError && posts.length === 0 ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-4 py-4 sm:px-5"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-fg">{POSTS_LOAD_ERROR()}</p>
                <p className="mt-1 text-xs leading-relaxed text-fg-2">
                  {`${loadError} ${bi("현재 글이 없다는 뜻은 아닙니다.", "This doesn't mean there are no posts.")}`}
                </p>
              </div>
              <button
                type="button"
                onClick={refreshNow}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-raised px-3.5 text-xs font-medium text-fg transition-colors duration-150 hover:border-accent/50 motion-reduce:transition-none"
              >
                <RefreshCw size={14} aria-hidden="true" />
                {bi("다시 시도", "Retry")}
              </button>
            </div>
          ) : posts.length === 0 ? (
            scope === "all" && filterKind === "all" && !selectedTag && !queryText && !showOnlyMine ? (
              <FanCafeStarterEmpty />
            ) : emptyGuide && !hasActiveFilters ? (
              <ActionableEmptyState
                icon={emptyGuide.icon}
                title={emptyGuide.title}
                description={emptyGuide.description}
                primary={emptyGuide.primary}
                secondary={emptyGuide.secondary}
                art="generic"
              />
            ) : (
              <div className="rounded-xl border border-dashed border-line bg-panel/35 px-5 py-8 text-center">
                <MessageCircle className="mx-auto mb-2.5 text-fg-3" size={20} aria-hidden="true" />
                <p className="text-sm font-medium text-fg">
                  {hasActiveFilters
                    ? bi("검색 조건에 맞는 글이 없어요.", "No posts match your filters.")
                    : translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "아직 팬카페 글이 없어요.")}
                </p>
                <p className="mt-1 text-xs text-fg-3">
                  {hasActiveFilters
                    ? bi("검색어나 필터를 바꿔 다른 대화를 찾아보세요.", "Try another keyword or reset your filters.")
                    : translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "첫 해석이나 응원을 남겨보세요.")}
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      resetSearch();
                      setFilterKind(defaultKind);
                      setSelectedTagFilter(null);
                      setShowMyPostsOnly(false);
                    }}
                    className="mt-4 min-h-11 rounded-lg border border-line bg-raised px-4 text-xs font-medium text-fg-2 transition-colors duration-150 hover:text-fg motion-reduce:transition-none"
                  >
                    {bi("검색 조건 초기화", "Reset filters")}
                  </button>
                ) : null}
              </div>
            )
          ) : scope === "cafe" && targetId ? (
            <CafeBoardFeed key={requestSignature} slug={targetId} userId={userId} posts={posts} compact={compact}
              busy={loading || loadingMore || Boolean(loadError)}
              onReplyCreated={applyTopLevelReplyDelta}
              onDeleted={(id) => setPosts((current) => current.filter((post) => post.id !== id))}
              verifyMine={async (signal) => {
                const params = new URLSearchParams(apiQuery);
                params.set("mine", "true");
                const data = await refreshFanCafeFeed({
                  query: params.toString(), search: queryText, pages: loadedPagesRef.current,
                  signal, headers: authHeaders, errorMessage: POSTS_LOAD_ERROR(),
                });
                return data.items;
              }}
            />
          ) : (
            <div key={`${filterKind}-${sort}-${selectedTag ?? "all"}`} className="ink-cascade flex flex-col gap-3" data-ink-stagger>
              {posts.map((post) => (
                <FanPostCard
                  key={post.id}
                  post={post}
                  compact={compact}
                  onReplyCreated={(replyPost, delta) => applyTopLevelReplyDelta(replyPost, delta)}
                  onDeleted={(id) => setPosts((current) => current.filter((p) => p.id !== id))}
                />
              ))}
            </div>
          )}

          {loadingMore ? (
            <FanPostCardSkeleton />
          ) : hasMore ? (
            <button
              type="button"
              onClick={loadMore}
              className="min-h-11 rounded-lg border border-line bg-panel px-3.5 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none"
            >
              {translateCurrentStaticSourceText("domains.community.components.fan.cafe.panel", "ko", "더 보기")}
            </button>
          ) : null}
        </div>
        {feedFirst && composer}
      </div>
    </section>
  );
}

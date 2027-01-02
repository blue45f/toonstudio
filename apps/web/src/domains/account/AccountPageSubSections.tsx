import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Eye,
  FolderHeart,
  Heart,
  Loader2,
  MessageCircle,
  PenLine,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AuthModal } from "@/domains/auth/public/account-auth-modal";
import { listWorks, type WorkSummary } from "@/platform/creator-client";
import { CoverImage } from "@/shared/components/cover-image";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  creatorRoleDefinition,
  creatorText,
  type CreatorRoleProfile,
} from "@/shared/lib/creator-role-contract";
import { useT } from "@/shared/lib/i18n";
import {
  formatI18nTemplate,
  getActiveI18nLocale,
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn, formatCount, relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccountPage", ko, en);

const INSET_MEDIA_OUTLINE =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";

// ── 로그아웃 상태 안내 ──────────────────────────────
export function SignInPrompt() {
  const [modal, setModal] = useState(false);
  const t = useT();
  return (
    <Container size="prose" className="py-10 sm:py-16">
      <div className="account-sign-in">
        <span className="account-sign-in-mark" aria-hidden>
          <UserRound size={24} />
        </span>
        <h1 className="relative text-lg font-bold text-fg [word-break:keep-all]">{t("account.signIn.title")}</h1>
        <p className="relative mt-1.5 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {t("account.signIn.message")}
        </p>
        <button
          type="button"
          onClick={() => setModal(true)}
          className={buttonClass({ variant: "solid", className: "relative mt-5 min-h-11 gap-1.5 [word-break:keep-all]" })}
        >
          <UserRound size={16} />
          {t("account.signIn.cta")}
        </button>
      </div>
      {modal && <AuthModal onClose={() => setModal(false)} />}
    </Container>
  );
}

// ── 내 게시물(창작물) 그리드 ───────────────────────────
function PostCard({ work }: { work: WorkSummary }) {
  return (
    <Link
      href={formatI18nTemplate(translateCurrentStaticSourceText("domains.account.AccountPage", "en", "/showcase/work/{v0}"), { v0: String(work.id) })}
      className="account-post group/account-post flex min-w-0 flex-col"
    >
      <div className={`relative aspect-[3/4] overflow-hidden bg-raised/40 ${INSET_MEDIA_OUTLINE}`}>
        <CoverImage
          src={work.cover}
          alt=""
          className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover/account-post:scale-[1.03] motion-reduce:transition-none"
          fallback={
            <span className="account-post-fallback grid h-full w-full place-items-center">
              <PenLine size={28} aria-hidden="true" />
            </span>
          }
        />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 py-3">
        <h3 className="line-clamp-2 text-sm font-semibold leading-tight text-fg group-hover/account-post:text-accent [word-break:keep-all]">
          {work.title}
        </h3>
        <div className="account-post-stats mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 text-xs tabular-nums text-fg-3">
          <span className="inline-flex items-center gap-1">
            <Heart size={12} aria-hidden="true" className={cn(work.liked && "fill-accent text-accent")} />
            <span className="sr-only">{bi("좋아요", "Likes")}</span>
            <span className="numeral tabular-nums">{formatCount(work.likes)}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageCircle size={12} aria-hidden="true" />
            <span className="sr-only">{bi("댓글", "Comments")}</span>
            <span className="numeral tabular-nums">{formatCount(work.comments)}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Eye size={12} aria-hidden="true" />
            <span className="sr-only">{bi("조회", "Views")}</span>
            <span className="numeral tabular-nums">{formatCount(work.views)}</span>
          </span>
          <span className="ml-auto shrink-0 tabular-nums">{relativeDate(work.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}

function workText(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

type WorkOrder = "original" | "title" | "likes" | "views" | "comments";

function isWorkOrder(value: string): value is WorkOrder {
  return ["original", "title", "likes", "views", "comments"].includes(value);
}

const INITIAL_ACCOUNT_WORKS_LIMIT = 3;

function PublishedWorks({ works }: { works: readonly WorkSummary[] }) {
  const { isExpert } = useStudioUiExperienceLevel();
  const [moreWorksOpen, setMoreWorksOpen] = useState(isExpert);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<WorkOrder>("original");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMoreWorksOpen(isExpert);
  }, [isExpert]);
  const needle = workText(query);
  const visible = works.filter((work) => !needle ||
    [work.title, work.seriesTitle, ...(work.tags ?? [])].some((value) => value && workText(value).includes(needle)));
  if (order === "title") {
    const collator = new Intl.Collator(getActiveI18nLocale(), { numeric: true, sensitivity: "base" });
    visible.sort((a, b) => collator.compare(a.title, b.title));
  } else if (order !== "original") {
    visible.sort((a, b) => b[order] - a[order]);
  }
  const clear = () => {
    setQuery("");
    input.current?.focus();
  };
  const limitInitial = !needle && visible.length > INITIAL_ACCOUNT_WORKS_LIMIT;
  const primaryWorks = limitInitial ? visible.slice(0, INITIAL_ACCOUNT_WORKS_LIMIT) : visible;
  const extraWorks = limitInitial ? visible.slice(INITIAL_ACCOUNT_WORKS_LIMIT) : [];

  return (
    <>
      {works.length > 1 && (
        <div className="account-works-controls">
          <div>
            <input
              ref={input}
              type="search"
              className="min-h-11"
              aria-label={bi("내 공개 작품 검색", "Search published works")}
              placeholder={bi("작품명, 시리즈, 태그", "Title, series or tag")}
              aria-controls="account-works"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            {query && (
              <button
                type="button"
                className="min-h-11 min-w-11"
                onClick={clear}
                aria-label={bi("작품 검색어 지우기", "Clear work search")}
              >
                <X size={17} aria-hidden />
              </button>
            )}
          </div>
          <select
            className="min-h-11 [word-break:keep-all]"
            aria-label={bi("내 작품 정렬", "Sort works")}
            value={order}
            onChange={(event) => {
              const next = event.currentTarget.value;
              if (isWorkOrder(next)) setOrder(next);
            }}
          >
            <option value="original">{bi("기본 순서", "Default order")}</option>
            <option value="title">{bi("작품명순", "By title")}</option>
            <option value="views">{bi("조회 많은 순", "Most viewed")}</option>
            <option value="likes">{bi("좋아요 많은 순", "Most liked")}</option>
            <option value="comments">{bi("댓글 많은 순", "Most comments")}</option>
          </select>
          <p role="status" aria-atomic="true" className="tabular-nums">
            <span className="sr-only">{bi("표시된 작품", "Works shown")}</span>
            {visible.length} / {works.length}
          </p>
        </div>
      )}
      <div id="account-works" data-account-works-primary-grid="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {primaryWorks.map((work) => <PostCard key={work.id} work={work} />)}
      </div>
      {extraWorks.length > 0 ? (
        <details
          className="group/account-more-works mt-4 border-y border-line bg-transparent"
          data-account-more-works="true"
          open={moreWorksOpen}
          onToggle={(event) => setMoreWorksOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
            <span className="inline-flex items-center gap-2">
              <span>{bi("나머지 공개 작품 보기", "Show remaining published works")}</span>
              <span className="text-xs font-semibold tabular-nums text-fg-2">
                {bi(`${extraWorks.length}편`, `${extraWorks.length}`)}
              </span>
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-2 transition-transform duration-150 group-open/account-more-works:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="pb-4 pt-2">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {extraWorks.map((work) => <PostCard key={work.id} work={work} />)}
            </div>
          </div>
        </details>
      ) : null}
      {!visible.length && (
        <div className="account-empty">
          <p className="[word-break:keep-all]">{bi("조건에 맞는 작품이 없어요.", "No works match your search.")}</p>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={clear}>{bi("모든 작품 보기", "Show all works")}</button>
        </div>
      )}
    </>
  );
}

export function PostsTab({ userId }: { userId: string }) {
  const t = useT();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [works, setWorks] = useState<WorkSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listWorks({ userId }, controller.signal)
      .then((result) => {
        if (alive) setWorks(result);
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : tRef.current("account.posts.errorTitle"));
        setWorks([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [userId, reloadKey]);

  if (error) {
    return (
      <ErrorState
        title={t("account.posts.errorTitle")}
        message={error}
        onRetry={() => setReloadKey((value) => value + 1)}
      />
    );
  }
  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="overflow-hidden rounded-2xl border border-line bg-panel/30">
            <span className="skeleton block aspect-[3/4]" />
            <div className="space-y-2 p-3">
              <span className="skeleton block h-4 w-full" />
              <span className="skeleton block h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (works.length === 0) {
    return (
      <div className="account-empty">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl border border-line bg-panel text-fg-3">
          <PenLine size={22} aria-hidden="true" />
        </span>
        <p className="text-sm font-medium text-fg [word-break:keep-all]">{t("account.posts.emptyTitle")}</p>
        <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{t("account.posts.emptyMessage")}</p>
        <Link
          href="/studio"
          className={buttonClass({ size: "sm", variant: "outline", className: "mt-4 min-h-11 gap-1.5 [word-break:keep-all]" })}
        >
          <PenLine size={14} aria-hidden="true" />
          {t("account.posts.cta")}
        </Link>
      </div>
    );
  }
  return <PublishedWorks key={userId} works={works} />;
}

// ── 내 활동(로컬 스토어 요약) ───────────────────────────
function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Star;
  label: string;
  value: number;
}) {
  return (
    <div className="account-stat flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="numeral text-2xl font-bold leading-none tabular-nums text-fg">{value}</p>
        <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{label}</p>
      </div>
    </div>
  );
}

export function ActivityTab() {
  const t = useT();
  const hydrated = useHydrated();
  const { isExpert } = useStudioUiExperienceLevel();
  const [detailsOpen, setDetailsOpen] = useState(isExpert);
  const reviews = useApp((s) => s.reviews);
  const reads = useApp((s) => s.reads);
  const collections = useApp((s) => s.collections);

  useEffect(() => {
    setDetailsOpen(isExpert);
  }, [isExpert]);

  if (!hydrated) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <span key={i} className="skeleton block h-[4.5rem] rounded-2xl" />
        ))}
      </div>
    );
  }

  const reviewCount = Object.keys(reviews).length;
  const readEntries = Object.entries(reads);
  const wantCount = readEntries.filter(([, s]) => s === "want").length;
  const readingCount = readEntries.filter(([, s]) => s === "reading").length;
  const doneCount = readEntries.filter(([, s]) => s === "done").length;
  const collectionCount = collections.length;

  // 최근 리뷰(createdAt 기준 내림차순) — 작품 메타가 로컬에 없어 titleId로 상세 링크만 제공.
  const recentReviews = Object.values(reviews)
    .slice()
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, 6);

  const empty =
    reviewCount === 0 && wantCount === 0 && readingCount === 0 && doneCount === 0 && collectionCount === 0;

  if (empty) {
    return (
      <div className="account-empty">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl border border-line bg-panel text-fg-3">
          <Star size={22} aria-hidden="true" />
        </span>
        <p className="text-sm font-medium text-fg [word-break:keep-all]">{t("account.activity.emptyTitle")}</p>
        <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{t("account.activity.emptyMessage")}</p>
        <Link
          href="/ranking"
          className={buttonClass({ size: "sm", variant: "outline", className: "mt-4 min-h-11 gap-1.5 [word-break:keep-all]" })}
        >
          {t("account.activity.viewTitlesCta")}
        </Link>
      </div>
    );
  }

  return (
    <div className="account-activity space-y-6">
      <div data-account-activity-primary-stats="true" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard icon={BookOpen} label={t("account.activity.stat.reading")} value={readingCount} />
        <StatCard icon={CheckCircle2} label={t("account.activity.stat.done")} value={doneCount} />
        <StatCard icon={Star} label={t("account.activity.stat.reviews")} value={reviewCount} />
      </div>

      <details
        className="group/account-activity-details border-y border-line bg-transparent"
        data-account-activity-details="true"
        open={detailsOpen}
        onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
          <span className="inline-flex items-center gap-2">
            <span>{bi("세부 활동 · 최근 리뷰 보기", "Detailed stats & recent reviews")}</span>
            <span className="text-xs font-normal tabular-nums text-fg-2">
              {bi(`관심 ${wantCount} · 컬렉션 ${collectionCount}`, `Want ${wantCount} · Lists ${collectionCount}`)}
            </span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/account-activity-details:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-5 border-t border-line/60 py-4">
          <div className="grid grid-cols-2 gap-3">
            <StatCard icon={Bookmark} label={t("account.activity.stat.want")} value={wantCount} />
            <StatCard icon={FolderHeart} label={t("account.activity.stat.collections")} value={collectionCount} />
          </div>

          {recentReviews.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-fg-3 [word-break:keep-all]">
                {t("account.activity.recentReviewsTitle")}
              </h2>
              <ul className="space-y-2">
                {recentReviews.map((review) => (
                  <li key={review.titleId}>
                    <Link
                      href={formatI18nTemplate(translateCurrentStaticSourceText("domains.account.AccountPage", "en", "/title/{v0}"), { v0: String(review.titleId) })}
                      className="flex min-h-11 items-start gap-3 border-t border-line/60 px-2 py-3 transition-colors hover:bg-raised/40 motion-reduce:transition-none"
                    >
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent">
                        <Star size={12} className="fill-accent" />
                        {review.rating.toFixed(1)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm text-fg-2 [word-break:keep-all]">
                          {review.text || `(${t("account.activity.recentNoText")})`}
                        </p>
                        {review.createdAt && (
                          <p className="mt-1 text-xs tabular-nums text-fg-3">{relativeDate(review.createdAt)}</p>
                        )}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {t("account.activity.storageHint").split("{link}")[0]}
            <Link href="/library" className="text-accent underline-offset-2 hover:underline">
              {t("route.library")}
            </Link>
            {t("account.activity.storageHint").split("{link}")[1]}
          </p>
        </div>
      </details>
    </div>
  );
}

// ── 공개 프로필 미리보기 ─────────────────────────
// 저장 전 입력값이 다른 사용자에게 어떻게 보이는지 실시간으로 보여준다.
export function ProfilePreview({
  name,
  bio,
  image,
  fallbackInitial,
  creatorRoleProfile,
  dirty,
  userId,
}: {
  name: string;
  bio: string;
  image: string | null;
  fallbackInitial: string;
  creatorRoleProfile: CreatorRoleProfile;
  dirty: boolean;
  userId: string | null;
}) {
  const locale = getActiveI18nLocale();
  const primaryRole = creatorRoleDefinition(creatorRoleProfile.primaryRole);
  return (
    <section
      aria-labelledby="profile-preview-title"
      className="account-preview-card"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line/60 px-4 py-3">
        <h2 id="profile-preview-title" tabIndex={-1} className="text-sm font-semibold text-fg [word-break:keep-all]">
          {bi("공개 프로필 미리보기", "Public profile preview")}
        </h2>
        {dirty ? (
          <span className="inline-flex items-center rounded-full border border-warn/40 bg-warn/10 px-2.5 py-1 text-xs font-bold text-warn [word-break:keep-all]">
            {bi("저장 전", "Unsaved changes")}
          </span>
        ) : null}
      </div>
      <div className="p-4">
        <div className="flex items-center gap-3">
          {image ? (
            <img
              src={image}
              alt=""
              className={`size-12 shrink-0 rounded-full object-cover ${INSET_MEDIA_OUTLINE}`}
            />
          ) : (
            <span
              aria-hidden
              className={`grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-lg font-bold text-accent ${INSET_MEDIA_OUTLINE}`}
            >
              {fallbackInitial}
            </span>
          )}
          <div className="min-w-0 flex-1 [word-break:keep-all]">
            <p className="text-sm font-bold text-fg">
              {name.trim() || bi("이름을 입력해 주세요", "Enter a display name")}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-xs leading-5 text-fg-2">
              {bio.trim() || bi("소개가 아직 없어요", "No bio yet")}
            </p>
          </div>
        </div>
        {creatorRoleProfile.roleVisibility && primaryRole ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className="inline-flex min-h-7 items-center rounded-full border border-accent/35 bg-accent-soft px-2.5 text-xs font-bold text-accent [word-break:keep-all]">
              {creatorText(primaryRole.label, locale)}
            </span>
          </div>
        ) : (
          <p className="mt-3 text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {bi(
              "직무 정보는 공개 프로필에 표시되지 않아요.",
              "Role information is hidden from the public profile.",
            )}
          </p>
        )}
        <p className="mt-3 text-xs leading-5 text-fg-3 [word-break:keep-all]">
          {bi(
            "다른 사용자에게는 이렇게 보여요. 저장하기 전에는 반영되지 않아요.",
            "This is how other users see you. Changes apply after saving.",
          )}
        </p>
        {userId ? (
          <Link
            href={`/u/${encodeURIComponent(userId)}`}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
          >
            {bi("공개 프로필 열기", "View public profile")}
          </Link>
        ) : null}
      </div>
    </section>
  );
}

// ── 계정 탈퇴 확인 다이얼로그 ──────────────────────
// window.confirm 대신 포커스 관리가 되는 인페이지 모달을 사용한다.
export function DeleteAccountDialog({
  open,
  deleting,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: (confirmation: string) => void;
}) {
  const t = useT();
  const [confirmation, setConfirmation] = useState("");
  const confirmationPhrase = bi("계정 삭제", "DELETE ACCOUNT");
  const confirmationMatches =
    confirmation.trim() === "계정 삭제" ||
    confirmation.trim() === "DELETE ACCOUNT";
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute("disabled"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t("settings.data.cancel")}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-scrim/65"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-title"
        aria-describedby="delete-account-desc"
        className="relative w-full max-w-md rounded-2xl border border-bad/30 bg-panel p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-bad/10 text-bad">
            <AlertTriangle size={20} aria-hidden />
          </span>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t("settings.data.cancel")}
            className="grid min-h-11 min-w-11 size-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        <h2 id="delete-account-title" className="mt-4 text-lg font-bold text-fg [word-break:keep-all]">
          {t("account.profile.deleteTitle")}
        </h2>
        <p id="delete-account-desc" className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          {t("account.profile.confirmDelete")}
        </p>
        <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{t("account.profile.deleteDesc")}</p>
        <p className="mt-3 rounded-xl border border-bad/30 bg-bad/5 px-3.5 py-2.5 text-xs font-semibold leading-5 text-bad [word-break:keep-all]">
          {bi("탈퇴 후에는 계정을 복구할 수 없어요.", "You cannot recover your account after deletion.")}
        </p>
        <label className="mt-4 block text-sm text-fg-2">
          {bi(
            `계속하려면 "${confirmationPhrase}"를 입력해 주세요.`,
            `Type "${confirmationPhrase}" to continue.`,
          )}
          <input
            className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-base text-fg"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
          />
        </label>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50 motion-reduce:transition-none [word-break:keep-all]"
          >
            {t("settings.data.cancel")}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(confirmation.trim())}
            disabled={deleting || !confirmationMatches}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-bad px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50 motion-reduce:transition-none [word-break:keep-all]"
          >
            {deleting ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Trash2 size={16} aria-hidden />}
            {deleting ? t("account.profile.deleting") : t("account.profile.deleteTitle")}
          </button>
        </div>
      </div>
    </div>
  );
}

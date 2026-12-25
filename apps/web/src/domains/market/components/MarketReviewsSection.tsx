import {
  Cloud,
  LoaderCircle,
  PackageCheck,
  Palette,
  PenTool,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Star,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketSocial } from "../hooks/use-market-social";
import { useMarketPhotoReviews } from "../hooks/use-market-photo-reviews";
import { useMarketReviewPhotoDraft } from "../hooks/use-market-review-photo-draft";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { canBypassMarketPurchaseForStudio } from "../models/market-price";
import { MarketReviewPhotoFields } from "./MarketReviewPhotoFields";
import { MarketReviewPhotos } from "./MarketReviewPhotos";
import { MarketReviewCurationBadge, MarketReviewCurationControl } from "./MarketReviewCurationControl";
import { useMarketCardPrice } from "./use-market-card-price";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { creatorMarketplaceReviewPlacementPriority } from "@/shared/lib/creator-marketplace-review-curation-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import type {
  CreatorMarketplaceSocialAuthorBadge,
  CreatorMarketplaceSocialReview,
  CreatorMarketplaceSocialReviewQualification,
} from "@/shared/lib/creator-marketplace-social-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface MarketReviewsSectionProps {
  resourceId: string;
  record?: CreatorMarketplaceResourceRecord;
  onOpenAcquisition?: () => void;
}

type ReviewSort = "helpful" | "newest" | "rating" | "ratingAsc";

const ROLE_TAGS = [
  "현역 웹툰 작가",
  "어시스턴트",
  "콘티/데생 작가",
  "일러스트레이터",
  "웹툰 지망생",
] as const;
const REVIEW_TAGS = [
  "선화 최적",
  "작업 속도 단축",
  "필압 우수",
  "3D 구도 편리",
  "색감 통일성",
  "레이어 분리 깔끔",
] as const;

function formatDate(value: string): string {
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(value));
  } catch {
    return value.slice(0, 10);
  }
}

function Stars({ value, size = "size-3.5" }: { value: number; size?: string }) {
  return (
    <span role="img" className="flex" aria-label={`${value}점`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          className={cn(
            size,
            index < Math.round(value)
              ? "fill-accent text-accent"
              : "text-line-strong",
          )}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function AuthorBadge({ badge }: { badge: CreatorMarketplaceSocialAuthorBadge }) {
  if (badge === "publisher") {
    return <span className="rounded bg-accent/15 px-1.5 py-0.5 text-xs font-semibold text-accent">배급자</span>;
  }
  if (badge === "studio-verified") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-good/15 px-1.5 py-0.5 text-xs font-semibold text-good">
        <ShieldCheck className="size-2.5" aria-hidden="true" /> Studio 설치 확인
      </span>
    );
  }
  if (badge === "library-member") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-cool/15 px-1.5 py-0.5 text-xs font-medium text-cool">
        <Cloud className="size-2.5" aria-hidden="true" /> 계정 소장
      </span>
    );
  }
  return null;
}

function QualificationBadge({
  qualification,
  installedVersion,
}: {
  qualification: CreatorMarketplaceSocialReviewQualification;
  installedVersion: string | null;
}) {
  return qualification === "studio" ? (
    <span className="inline-flex items-center gap-1 rounded-md border border-good/30 bg-good/10 px-2 py-1 text-xs font-semibold text-good">
      <ShieldCheck className="size-3" aria-hidden="true" />
      Studio 설치 확인{installedVersion ? ` v${installedVersion}` : ""}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-md border border-cool/30 bg-cool/10 px-2 py-1 text-xs font-semibold text-cool">
      <PackageCheck className="size-3" aria-hidden="true" /> 계정 소장 확인
    </span>
  );
}

function VerifiedPurchaseBadge() {
  const t = useBilingual("MarketReviewsSection");
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-1 text-xs font-semibold text-fg [word-break:keep-all]"
      title={t("취소·환불되지 않은 유료 결제 내역을 확인했어요.", "Confirmed a paid purchase with no cancellation or refund.")}
    >
      <ReceiptText className="size-3 shrink-0" aria-hidden="true" />
      {t("유료 구매 인증", "Verified paid purchase")}
    </span>
  );
}

function sortReviews(
  reviews: readonly CreatorMarketplaceSocialReview[],
  sort: ReviewSort,
): CreatorMarketplaceSocialReview[] {
  return [...reviews].sort((left, right) => {
    const placement = creatorMarketplaceReviewPlacementPriority(left.curation?.placement ?? "normal")
      - creatorMarketplaceReviewPlacementPriority(right.curation?.placement ?? "normal");
    if (placement) return placement;
    if (sort === "rating") {
      return right.rating - left.rating
        || right.helpfulCount - left.helpfulCount
        || right.createdAt.localeCompare(left.createdAt);
    }
    if (sort === "ratingAsc") {
      return left.rating - right.rating
        || right.helpfulCount - left.helpfulCount
        || right.createdAt.localeCompare(left.createdAt);
    }
    if (sort === "newest") return right.createdAt.localeCompare(left.createdAt);
    return right.helpfulCount - left.helpfulCount
      || right.createdAt.localeCompare(left.createdAt);
  });
}

// A fresh `[]` each render hands every memo below a new dependency identity, so they
// recompute every render and memoise nothing. One frozen empty keeps it stable while
// `data` is still loading.
const NO_REVIEWS: readonly CreatorMarketplaceSocialReview[] = Object.freeze([]);

function ReviewInstallAction({
  record,
  studioHref,
  acquired,
  onOpenAcquisition,
}: {
  readonly record?: CreatorMarketplaceResourceRecord;
  readonly studioHref: string;
  readonly acquired: boolean;
  readonly onOpenAcquisition?: () => void;
}) {
  const bt = useBilingual("MarketReviewsSection");
  if (!record) {
    return (
      <Link href={studioHref} className="ml-auto inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
        {bt("Studio에서 설치", "Install in Studio")}
      </Link>
    );
  }
  return (
    <ReviewRecordInstallAction
      record={record}
      studioHref={studioHref}
      acquired={acquired}
      onOpenAcquisition={onOpenAcquisition}
    />
  );
}

function ReviewRecordInstallAction({
  record,
  studioHref,
  acquired,
  onOpenAcquisition,
}: {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly studioHref: string;
  readonly acquired: boolean;
  readonly onOpenAcquisition?: () => void;
}) {
  const bt = useBilingual("MarketReviewsSection");
  const price = useMarketCardPrice(record);
  if (price.kind === "pending" && !acquired) {
    return (
      <button
        type="button"
        disabled
        className="ml-auto inline-flex min-h-11 items-center font-semibold text-fg-3 opacity-60"
      >
        {bt("가격 확인 중…", "Checking price…")}
      </button>
    );
  }
  if (!canBypassMarketPurchaseForStudio(price.kind, acquired)) {
    return onOpenAcquisition ? (
      <button
        type="button"
        onClick={onOpenAcquisition}
        className="ml-auto inline-flex min-h-11 items-center font-semibold text-accent hover:underline"
      >
        {bt("구매하고 설치", "Buy & install")}
      </button>
    ) : (
      <a href="#market-get" className="ml-auto inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
        {bt("구매·보관 안내", "View purchase & save")}
      </a>
    );
  }
  return (
    <Link href={studioHref} className="ml-auto inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
      {bt("Studio에서 설치", "Install in Studio")}
    </Link>
  );
}

function MarketReviewsContent({ resourceId, record, onOpenAcquisition }: MarketReviewsSectionProps) {
  const t = useT();
  const bt = useBilingual("MarketReviewsSection");
  const session = useSession();
  const authenticated = session.status === "authenticated";
  const ownerId = authenticated ? session.data.user.id || null : null;
  const social = useMarketSocial(
    resourceId,
    authenticated ? session.data.user.id : "guest",
  );
  const { isAcquired } = useMarketLibrary();
  const acquired = isAcquired(resourceId);
  const [sort, setSort] = useState<ReviewSort>("helpful");
  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [roleTag, setRoleTag] = useState<string>(ROLE_TAGS[0]);
  const [tags, setTags] = useState<string[]>([]);
  const [photoOnly, setPhotoOnly] = useState(false);
  const photoDraft = useMarketReviewPhotoDraft(resourceId, ownerId);
  const photoSupported = social.data?.reviewPhotos?.enabled === true;
  const photoReviews = useMarketPhotoReviews(resourceId, ownerId, photoOnly && photoSupported);
  const request = useRef<symbol | null>(null);
  const mounted = useRef(false);
  const prevAcquiredRef = useRef(acquired);
  const prevPhotoSupportedRef = useRef(photoSupported);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current = null; }; }, []);

  const { refresh: refreshSocial } = social;
  const { begin: beginPhotoDraft, changed: photoDraftChanged } = photoDraft;

  useEffect(() => {
    const prev = prevAcquiredRef.current;
    prevAcquiredRef.current = acquired;
    if (!prev && acquired) {
      void refreshSocial();
    }
  }, [acquired, refreshSocial]);

  const reviews = social.data?.reviews ?? NO_REVIEWS;
  const displayed = useMemo(() => {
    if (photoOnly) return photoReviews.items.map((item) => ({ ...item.review, attachments: item.attachments }));
    const filtered = reviews.filter((review) => {
      if (starFilter !== null && Math.round(review.rating) !== starFilter) return false;
      if (roleFilter && review.roleTag !== roleFilter) return false;
      return true;
    });
    return sortReviews(filtered, sort);
  }, [photoOnly, photoReviews.items, reviews, roleFilter, sort, starFilter]);
  const mine = social.data?.viewer.myReviewId
    ? reviews.find((review) => review.id === social.data?.viewer.myReviewId) ?? null
    : null;
  const stats = social.data?.stats ?? {
    average: 0,
    totalCount: 0,
    recommendPercentage: 0,
    distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
  };
  const viewer = social.data?.viewer;

  useEffect(() => {
    const prev = prevPhotoSupportedRef.current;
    prevPhotoSupportedRef.current = photoSupported;
    if (!prev && photoSupported && formOpen && !photoDraftChanged && viewer?.canReview && ownerId && getAuthUserId() === ownerId) {
      beginPhotoDraft(mine?.attachments ?? []);
    }
  }, [beginPhotoDraft, formOpen, mine?.attachments, ownerId, photoDraftChanged, photoSupported, viewer?.canReview]);

  const studioHandoff = useMarketStudioHandoff(record ?? {
    id: resourceId,
    kind: "asset",
    resourceVersion: social.data?.resourceVersion ?? "1.0.0",
  });
  const curationSupported = viewer?.canCurateReviews !== undefined;
  const pending = social.pendingAction !== null;

  function openEditor(): void {
    if (!viewer?.canReview || !ownerId || getAuthUserId() !== ownerId) return;
    setRating(mine?.rating ?? 5);
    setTitle(mine?.title ?? "");
    setContent(mine?.content ?? "");
    setRoleTag(mine?.roleTag || ROLE_TAGS[0]);
    setTags(mine ? [...mine.tags] : []);
    photoDraft.begin(mine?.attachments ?? []);
    setFormOpen(true);
  }

  function closeEditor(): void {
    photoDraft.cancel();
    setFormOpen(false);
  }

  function refreshReviews(): void {
    void social.refresh();
    if (photoOnly) void photoReviews.refresh();
  }

  async function changeReview(action: () => Promise<void>, deleted = false): Promise<void> {
    if (!ownerId || getAuthUserId() !== ownerId) return;
    await action();
    if (!mounted.current || getAuthUserId() !== ownerId) return;
    if (deleted) {
      closeEditor();
      photoReviews.invalidate();
    }
    if (photoOnly) void photoReviews.refresh();
  }

  function toggleTag(tag: string): void {
    setTags((current) => current.includes(tag)
      ? current.filter((item) => item !== tag)
      : current.length >= 5
        ? current
        : [...current, tag]);
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!viewer?.canReview || !ownerId || getAuthUserId() !== ownerId || !title.trim() || !content.trim() || pending || request.current !== null || !photoDraft.ready || (photoDraft.changed && !photoSupported)) return;
    const attachmentIds = photoSupported && photoDraft.changed ? photoDraft.startSave() : undefined;
    if (attachmentIds === null) return;
    const identity = Symbol("market-review-save");
    request.current = identity;
    const active = () => request.current === identity && getAuthUserId() === ownerId;
    try {
      await social.saveReview({
        rating,
        title: title.trim(),
        content: content.trim(),
        roleTag,
        tags,
        ...(attachmentIds !== undefined ? { attachmentIds: [...attachmentIds] } : {}),
      });
      if (active()) {
        photoDraft.markSaved();
        setFormOpen(false);
        photoReviews.invalidate();
        if (photoOnly) void photoReviews.refresh();
      }
    } catch {
      // The shared store exposes the server-owned error below the form.
    } finally {
      if (active()) request.current = null;
    }
  }

  return (
    <section
      aria-labelledby="market-reviews-heading"
      className="min-w-0 rounded-xl border border-line bg-card p-5 [word-break:keep-all] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <h2 id="market-reviews-heading" className="flex items-center gap-2 text-base font-bold text-fg sm:text-lg">
            <Star className="size-4 fill-accent text-accent" aria-hidden="true" />
            {bt("검증 평점 & 활용 리뷰", "Verified ratings & reviews")}
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">
            {bt(
              "브러시와 필터, 팔레트는 실제 Studio 설치를 확인한 뒤 평가해요. 아직 설치 영수증을 지원하지 않는 종류는 계정 소장 확인으로 구분해 과장 없이 표시해요.",
              "Brushes, filters, and palettes require verified Studio installation; other kinds are clearly marked as verified library ownership.",
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={refreshReviews}
            disabled={social.status === "loading" || photoReviews.loading}
            aria-label={bt("리뷰 새로고침", "Refresh reviews")}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 min-w-11" })}
          >
            <RefreshCw className={cn("size-3.5", social.status === "loading" && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => formOpen ? closeEditor() : openEditor()}
            disabled={!viewer?.canReview || pending}
            className={buttonClass({
              variant: formOpen ? "outline" : "solid",
              size: "sm",
              className: "min-h-11 gap-1.5 whitespace-normal [word-break:keep-all] disabled:cursor-not-allowed disabled:opacity-45",
            })}
          >
            <PenTool className="size-3.5" aria-hidden="true" />
            {formOpen ? bt("작성 취소", "Cancel") : mine ? bt("내 리뷰 수정", "Edit my review") : bt("리뷰 작성", "Write review")}
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 rounded-xl border border-line/60 bg-panel/30 p-4 sm:grid-cols-[180px_minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center border-b border-line/50 pb-4 text-center sm:border-b-0 sm:border-r sm:pb-0 sm:pr-4">
          <strong className="numeral tnum text-4xl text-fg">{stats.average.toFixed(1)}</strong>
          <Stars value={stats.average} size="size-4" />
          <span className="mt-1 text-xs text-fg-2">{stats.totalCount}개 검증 평가 · {stats.recommendPercentage}% 추천</span>
        </div>
        <div className="space-y-1">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const key = String(star) as "1" | "2" | "3" | "4" | "5";
            const count = stats.distribution[key];
            const width = stats.totalCount ? Math.round((count / stats.totalCount) * 100) : 0;
            const active = starFilter === star;
            return (
              <button
                key={star}
                type="button"
                aria-pressed={active}
                aria-label={`${star}점 ${count}개 · 리뷰 필터`}
                disabled={photoOnly}
                onClick={() => setStarFilter((prev) => (prev === star ? null : star))}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-xs transition-colors disabled:opacity-50",
                  active
                    ? "bg-accent/15 font-semibold text-accent"
                    : "hover:bg-raised/70",
                )}
              >
                <span className={cn("w-6", active ? "text-accent" : "text-fg-3")}>{star}점</span>{" "}
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${width}%` }} />
                </div>{" "}
                <span className="numeral tnum w-10 text-right text-fg-3">{count}개</span>
              </button>
            );
          })}
        </div>
      </div>

      {viewer ? (
        <div className={cn(
          "mt-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 text-xs",
          viewer.canReview ? "border-good/35 bg-good/10 text-good" : "border-line bg-panel text-fg-2",
        )}>
          {viewer.canReview ? (
            <>
              {viewer.reviewQualification === "studio"
                ? <ShieldCheck className="size-4" aria-hidden="true" />
                : <PackageCheck className="size-4" aria-hidden="true" />}
              <strong>
                {viewer.reviewQualification === "studio"
                  ? "Studio 설치 확인 완료 · 리뷰 작성 가능"
                  : "계정 소장 확인 완료 · 리뷰 작성 가능"}
              </strong>
            </>
          ) : viewer.reviewRequirement === "login" ? (
            <span>로그인 후 리뷰 자격을 확인해요.</span>
          ) : viewer.reviewRequirement === "publisher-cannot-review" ? (
            <span>{t("market.reviews.publisherCannotRate", "배급자는 자기 리소스에 평점을 남길 수 없어요.")}</span>
          ) : viewer.reviewRequirement === "add-to-library" ? (
            <>
              <Cloud className="size-4 text-cool" aria-hidden="true" />
              <span>{bt("먼저 계정 라이브러리에 이 패키지를 추가해 주세요.", "Add this package to your account library first.")}</span>
              <span className="ml-auto flex flex-wrap items-center gap-2">
                {onOpenAcquisition ? (
                  <button type="button" onClick={onOpenAcquisition} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                    {bt("내 소재에 추가", "Save to library")}
                  </button>
                ) : null}
                <button type="button" onClick={() => void social.refresh()} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                  {bt("자격 다시 확인", "Re-check eligibility")}
                </button>
              </span>
            </>
          ) : (
            <>
              <Palette className="size-4 text-accent" aria-hidden="true" />
              <span>{bt("Studio에서 실제 설치를 완료하면 리뷰가 열려요.", "Complete installation in Studio to unlock reviews.")}</span>
              <ReviewInstallAction
                record={record}
                studioHref={studioHandoff.href}
                acquired={acquired}
                onOpenAcquisition={onOpenAcquisition}
              />
            </>
          )}
        </div>
      ) : null}

      {formOpen && viewer?.canReview ? (
        <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4 rounded-xl border border-accent/40 bg-panel/70 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-fg">{mine ? "내 활용 리뷰 수정" : "활용 리뷰 남기기"}</h3>
          <fieldset>
            <legend className="text-xs font-semibold text-fg">별점</legend>
            <div className="mt-1 flex gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button key={star} type="button" disabled={pending} onClick={() => setRating(star)} aria-label={`${star}점`} aria-pressed={rating === star} className="flex min-h-11 min-w-11 items-center justify-center rounded p-0.5 focus-visible:ring-2 focus-visible:ring-accent">
                  <Star className={cn("size-6", star <= rating ? "fill-accent text-accent" : "text-line-strong")} aria-hidden="true" />
                </button>
              ))}
            </div>
          </fieldset>
          <label className="block text-xs font-semibold text-fg">
            작업 역할
            <select value={roleTag} disabled={pending} onChange={(event) => setRoleTag(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-base sm:max-w-xs sm:text-sm">
              {ROLE_TAGS.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold text-fg">
            리뷰 제목
            <input value={title} disabled={pending} onChange={(event) => setTitle(event.target.value)} maxLength={80} required placeholder="예: 선화 작업 시간이 확실히 줄었어요" className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-card px-3 text-base sm:text-sm" />
          </label>
          <label className="block text-xs font-semibold text-fg">
            실제 적용 경험
            <textarea value={content} disabled={pending} onChange={(event) => setContent(event.target.value)} rows={4} maxLength={1_000} required placeholder="어떤 컷과 설정에서 사용했는지, 품질·성능·호환성의 장단점을 구체적으로 남겨 주세요." className="mt-1 block w-full rounded-xl border border-line bg-card p-3 text-base leading-relaxed sm:text-sm" />
          </label>
          <fieldset>
            <legend className="text-xs font-semibold text-fg">핵심 키워드</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {REVIEW_TAGS.map((tag) => (
                <button key={tag} type="button" disabled={pending} onClick={() => toggleTag(tag)} aria-pressed={tags.includes(tag)} className={cn("min-h-11 rounded-md border px-2 py-1 text-xs [word-break:keep-all]", tags.includes(tag) ? "border-accent bg-accent/15 text-accent" : "border-line bg-card text-fg-3")}>
                  #{tag}
                </button>
              ))}
            </div>
          </fieldset>
          {photoSupported || photoDraft.changed ? <MarketReviewPhotoFields draft={photoDraft} disabled={pending || !photoSupported} /> : null}
          {photoDraft.changed && !photoSupported ? <p role="alert" className="text-xs leading-5 text-fg-2">{bt("사진 첨부 가능 상태를 다시 확인한 뒤 리뷰를 등록해 주세요.", "Refresh photo availability before submitting this review.")}</p> : null}
          <div className="flex justify-end gap-2 border-t border-line/60 pt-3">
            <button type="button" onClick={closeEditor} disabled={pending} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>취소</button>
            <button type="submit" disabled={!title.trim() || !content.trim() || pending || !photoDraft.ready || (photoDraft.changed && !photoSupported)} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1.5 disabled:opacity-40" })}>
              {social.pendingAction === "review:save" ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {mine ? "리뷰 수정" : "리뷰 등록"}
            </button>
          </div>
        </form>
      ) : null}

      {social.error ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2">
          <span>{social.error}</span>
          <button
            type="button"
            onClick={refreshReviews}
            className="ml-auto inline-flex min-h-11 items-center font-semibold text-accent hover:underline"
          >
            {t("market.state.retry", "다시 시도")}
          </button>
        </div>
      ) : null}

      {!formOpen && photoDraft.issue === "cleanup-failed" ? <div role="alert" className="mt-3 text-xs leading-5 text-fg-2">{bt("임시 사진 정리를 확인하지 못했어요.", "Temporary photo cleanup could not be confirmed.")}<button type="button" onClick={() => void photoDraft.retryCleanup()} className="ml-2 inline-flex min-h-11 items-center font-semibold text-accent underline">{bt("정리 다시 시도", "Retry cleanup")}</button></div> : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-xs text-fg-2">{bt("검증된 사용자 리뷰", "Verified user reviews")}</strong>
          {photoSupported || photoOnly ? <button type="button" aria-pressed={photoOnly} onClick={() => { setPhotoOnly((previous) => { if (previous) photoReviews.invalidate(); return !previous; }); setStarFilter(null); setRoleFilter(""); }} className={buttonClass({ variant: photoOnly ? "solid" : "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}>{bt("포토 리뷰", "Photo reviews")}</button> : null}
          {starFilter !== null || roleFilter ? (
            <button
              type="button"
              onClick={() => {
                setStarFilter(null);
                setRoleFilter("");
              }}
              className="min-h-11 rounded-md border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent hover:bg-accent/20"
            >
              {bt("리뷰 필터 초기화", "Reset review filters")}
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            aria-label={bt("작업 역할 필터", "Filter by role")}
            disabled={photoOnly}
            className="min-h-11 rounded-lg border border-line bg-panel px-2 text-base text-fg disabled:opacity-50 sm:text-xs"
          >
            <option value="">{bt("전체 역할", "All roles")}</option>
            {ROLE_TAGS.map((tag) => (
              <option key={tag} value={tag}>{tag}</option>
            ))}
          </select>
          <select value={photoOnly ? "newest" : sort} disabled={photoOnly} onChange={(event) => setSort(event.target.value as ReviewSort)} aria-label={bt("리뷰 정렬", "Sort reviews")} className="min-h-11 rounded-lg border border-line bg-panel px-2 text-base text-fg disabled:opacity-50 sm:text-xs">
            <option value="helpful">{bt("도움순", "Most helpful")}</option>
            <option value="newest">{bt("최신순", "Newest")}</option>
            <option value="rating">{bt("평점 높은순", "Highest rated")}</option>
            <option value="ratingAsc">{bt("평점 낮은순", "Lowest rated")}</option>
          </select>
        </div>
      </div>

      {curationSupported ? <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt("운영자가 지정한 추천·하단 배치를 우선하고, 같은 배치에서는 선택한 순서를 적용해요.", "Team-selected featured and last placements take priority. The selected order applies within each placement.")}</p> : null}
      {photoOnly ? <div className="mt-3 space-y-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {!photoSupported ? <div role="alert" className="rounded-lg border border-warn/40 bg-warn/10 p-3">
          <p>{bt("지금 포토 리뷰를 불러올 수 없어요. 다시 확인하거나 일반 리뷰를 확인해 주세요.", "Photo reviews are unavailable. Check again or return to all reviews.")}</p>
          {photoReviews.items.length > 0 ? <p className="mt-1">{bt("아래에는 앞서 불러온 포토 리뷰를 표시해요. 최신 상태를 확인하지 못했어요.", "Previously loaded photo reviews are shown below. Their latest status could not be confirmed.")}</p> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={social.status === "loading"} onClick={() => void social.refresh()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}>{bt("포토 리뷰 다시 확인", "Check photo availability")}</button>
            <button type="button" onClick={() => { photoReviews.invalidate(); setPhotoOnly(false); }} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 [word-break:keep-all]" })}>{bt("일반 리뷰로 돌아가기", "Return to all reviews")}</button>
          </div>
        </div> : <>
          <p>{curationSupported ? bt("전체 공개 리뷰에서 사진을 불러와요. 같은 배치의 포토 리뷰는 최신순이에요.", "Photos are loaded from all public reviews, newest first within each placement.") : bt("전체 공개 리뷰에서 사진이 포함된 리뷰를 최신순으로 불러와요.", "Photo reviews are loaded newest first from all public reviews.")}{photoReviews.loaded ? ` ${bt(`전체 ${photoReviews.totalCount}개 · ${photoReviews.items.length}개 표시`, `${photoReviews.items.length} of ${photoReviews.totalCount} shown`)}` : ""}</p>
          {photoReviews.error ? <div role="alert">{photoReviews.error}<button type="button" onClick={() => void (photoReviews.nextCursor ? photoReviews.loadMore() : photoReviews.refresh())} className="ml-2 inline-flex min-h-11 items-center font-semibold text-accent underline">{bt("다시 시도", "Try again")}</button></div> : null}
        </>}
      </div> : null}

      <div className="mt-3 space-y-3.5">
        {(photoOnly ? photoSupported && !photoReviews.error && (photoReviews.loading || !photoReviews.loaded) && displayed.length === 0 : social.status === "loading" && !social.data) ? (
          <div role="status" className="rounded-xl border border-line bg-panel/40 p-6 text-center text-xs text-fg-3">{t("market.reviews.loading", "리뷰를 불러오는 중…")}</div>
        ) : (photoOnly ? (!photoSupported || !photoReviews.loaded || photoReviews.error) && displayed.length === 0 : social.status === "error" && !social.data) ? null : displayed.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-panel/50 py-8 text-center text-xs text-fg-2">{photoOnly ? bt("아직 공개된 포토 리뷰가 없어요.", "There are no public photo reviews yet.") : t("market.reviews.emptyVerified", "아직 검증된 활용 리뷰가 없어요.")}</div>
        ) : displayed.map((review) => (
          <article key={review.id} className="rounded-xl border border-line/60 bg-panel/30 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <strong className="text-xs text-fg">{review.author.name}</strong>
                  <AuthorBadge badge={review.author.badge} />
                  {review.roleTag ? <span className="text-xs text-fg-3">· {review.roleTag}</span> : null}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Stars value={review.rating} />
                  <time dateTime={review.createdAt} className="text-xs text-fg-3">{formatDate(review.createdAt)} · 대상 v{review.sourceResourceVersion}</time>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => void changeReview(() => social.toggleReviewHelpful(review.id)).catch(() => undefined)} disabled={!authenticated || review.isMine || pending} aria-pressed={review.helpfulByViewer} title={review.isMine ? t("market.reviews.ownReviewHelpful", "내 리뷰에는 도움 반응을 남길 수 없어요.") : undefined} className={cn("inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md border px-2 py-1 text-xs disabled:opacity-50", review.helpfulByViewer ? "border-accent bg-accent/15 text-accent" : "border-line bg-card text-fg-3")}>
                  <ThumbsUp className="size-3" aria-hidden="true" /> 도움 {review.helpfulCount || ""}
                </button>
                {review.canDelete ? (
                  <button type="button" onClick={() => void changeReview(() => social.deleteReview(), true).catch(() => undefined)} disabled={pending} aria-label="내 리뷰 삭제" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded p-1.5 text-fg-3 hover:text-warn disabled:opacity-40">
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <QualificationBadge qualification={review.qualification} installedVersion={review.installedResourceVersion} />
              {review.verifiedPurchase === true ? <VerifiedPurchaseBadge /> : null}
              <MarketReviewCurationBadge curation={review.curation} />
            </div>
            <h3 className="mt-3 text-sm font-bold text-fg">{review.title}</h3>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-fg-2">{review.content}</p>
            <MarketReviewPhotos resourceId={resourceId} attachments={review.attachments ?? []} />
            {viewer?.canCurateReviews && ownerId ? <MarketReviewCurationControl key={JSON.stringify([review.id, ownerId, getAuthSessionRevision()])} reviewId={review.id} ownerId={ownerId} onChanged={refreshReviews} /> : null}
            {review.tags.length ? (
              <ul className="mt-2.5 flex flex-wrap gap-1">{review.tags.map((tag) => <li key={tag} className="rounded bg-raised/80 px-1.5 py-0.5 text-xs text-fg-3">#{tag}</li>)}</ul>
            ) : null}
          </article>
        ))}
      </div>
      {photoOnly && photoSupported && photoReviews.nextCursor ? <button type="button" onClick={() => void photoReviews.loadMore()} disabled={photoReviews.loading} className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11 w-full gap-2 [word-break:keep-all]" })}>{photoReviews.loading ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}{bt("포토 리뷰 더 보기", "Load more photo reviews")}</button> : null}
    </section>
  );
}

/** 계정이나 소재를 바꾸는 즉시 이전 작성문과 비공개 사진 초안을 숨긴다. */
export function MarketReviewsSection({ resourceId, record, onOpenAcquisition }: MarketReviewsSectionProps) {
  const session = useSession();
  const ownerId = session.status === "authenticated" ? session.data.user.id || null : null;
  return (
    <MarketReviewsContent
      key={JSON.stringify([resourceId, ownerId])}
      resourceId={resourceId}
      record={record}
      onOpenAcquisition={onOpenAcquisition}
    />
  );
}

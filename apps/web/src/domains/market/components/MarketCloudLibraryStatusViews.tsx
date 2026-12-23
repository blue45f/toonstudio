import { LoaderCircle, Package, Search, SearchX, ShieldAlert } from "lucide-react";

import { MarketAccountEntryActions } from "./MarketAccountEntryActions";

import { StatePicture } from "@/domains/auth/public/StatePicture";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const MARKET_CLOUD_LIBRARY_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["market-cloud-library"];

export function StatusCard({
  icon: Icon,
  text,
  spin = false,
}: {
  readonly icon: typeof LoaderCircle;
  readonly text: string;
  readonly spin?: boolean;
}) {
  return (
    <div
      role="status"
      className="mt-8 flex items-center justify-center gap-2 rounded-xl border border-line bg-card p-8 text-sm text-fg-2"
    >
      <Icon
        className={cn("size-4", spin && "animate-spin motion-reduce:animate-none")}
        aria-hidden="true"
      />
      {text}
    </div>
  );
}

export function ErrorBanner({ message }: { readonly message: string }) {
  return (
    <div
      role="alert"
      className="mt-4 flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-fg [word-break:keep-all]"
    >
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function RetryCard({
  title,
  onRetry,
}: {
  readonly title: string;
  readonly onRetry: () => void;
}) {
  const t = useBilingual("MarketCloudLibraryPage.RetryCard");
  return (
    <div className="mt-8 rounded-2xl border border-line bg-card p-8 text-center [word-break:keep-all]">
      <ShieldAlert size={40} className="mx-auto text-bad" aria-hidden="true" />
      <h2 className="mt-3 text-base font-bold text-fg">{title}</h2>
      <button
        type="button"
        onClick={onRetry}
        className={buttonClass({ variant: "solid", size: "sm", className: "mt-4 min-h-11" })}
      >
        {t("다시 시도", "Try again")}
      </button>
    </div>
  );
}

export function LibrarySkeleton() {
  const t = useBilingual("MarketCloudLibraryPage.LibrarySkeleton");
  return (
    <div
      role="status"
      aria-label={t("소장 소재를 불러오는 중", "Loading owned assets")}
      className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} aria-hidden="true" className="rounded-xl border border-line bg-card p-4">
          <div className="skeleton h-4 w-2/3" />
          <div className="skeleton mt-3 h-3 w-full" />
          <div className="skeleton mt-2 h-3 w-4/5" />
          <div className="skeleton mt-6 h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

export function GuestLibraryStatusView({ embedded }: { readonly embedded: boolean }) {
  const t = useBilingual("MarketCloudLibraryPage");
  return (
    <section className="mt-8 grid justify-items-center gap-4 text-center [word-break:keep-all]">
      <StatePicture
        art="key"
        title={t("로그인하면 소장한 소재가 보여요", "Sign in to see the assets you own")}
      />
      <p className="m-0 max-w-md text-sm leading-relaxed text-fg-2">
        {t(
          "로그인하면 기기를 바꿔도 소장 목록을 이어서 확인할 수 있어요. 로그인 전에도 무료 소재와 마켓 탐색은 바로 이용할 수 있어요.",
          "Sign in to sync your owned assets across devices. Free starter materials and market browsing stay open without signing in.",
        )}
      </p>
      <MarketAccountEntryActions source="market-library" />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link
          href="/studio/assets?view=essentials"
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
        >
          <Package className="size-4" aria-hidden="true" />
          {t("무료 소재 바로 쓰기", "Use free materials")}
        </Link>
        <Link
          href="/market/browse"
          className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 gap-1.5" })}
        >
          <Search className="size-4" aria-hidden="true" />
          {t("마켓 둘러보기", "Browse market")}
        </Link>
      </div>
      {embedded ? null : (
        <PageExtra>
          <p className="m-0 text-sm leading-6 text-fg-2">
            {t("찜 목록과는 따로 관리돼요.", "Saved wishlist items are managed separately.")}
          </p>
        </PageExtra>
      )}
    </section>
  );
}

export function EmptyFilteredLibraryView({
  hasMore,
  onClear,
}: {
  readonly hasMore: boolean;
  readonly onClear: () => void;
}) {
  const t = useBilingual("MarketCloudLibraryPage");
  return (
    <div className="market-library-empty [word-break:keep-all]">
      <SearchX size={36} className="mx-auto text-fg-3" aria-hidden="true" />
      <h2>
        {t(
          "불러온 소재에서 일치하는 소재를 찾지 못했어요",
          "No matching materials in the loaded assets",
        )}
      </h2>
      <p>
        {hasMore
          ? t(
              "아직 확인하지 않은 소재가 있어요. 아래에서 더 불러오거나 검색 조건을 줄여보세요.",
              "There are assets you haven't checked yet. Load more below or loosen your search filters.",
            )
          : t(
              "이름을 짧게 입력하거나 종류·상태 필터를 해제해 보세요.",
              "Try a shorter name or clear the kind and status filters.",
            )}
      </p>
      <button
        type="button"
        onClick={onClear}
        className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
      >
        {t("검색 조건 모두 해제", "Clear all search filters")}
      </button>
    </div>
  );
}

export function CloudLibraryHeroBanner() {
  const t = useBilingual("MarketCloudLibraryPage");
  return (
    <div className="mt-5 mb-5">
      <AtelierPageVisualHero
        testId="market-cloud-library-visual-hero"
        imageSrc={MARKET_CLOUD_LIBRARY_HERO.src}
        imageAlt={t(MARKET_CLOUD_LIBRARY_HERO.altKo, MARKET_CLOUD_LIBRARY_HERO.altEn)}
        eyebrow={t(MARKET_CLOUD_LIBRARY_HERO.eyebrowKo, MARKET_CLOUD_LIBRARY_HERO.eyebrowEn)}
        title={t(MARKET_CLOUD_LIBRARY_HERO.titleKo, MARKET_CLOUD_LIBRARY_HERO.titleEn)}
        subtitle={t(MARKET_CLOUD_LIBRARY_HERO.subtitleKo, MARKET_CLOUD_LIBRARY_HERO.subtitleEn)}
        chips={MARKET_CLOUD_LIBRARY_HERO.chips.map((c) => ({
          label: t(c.labelKo, c.labelEn),
          value: t(c.valueKo, c.valueEn),
        }))}
        disclosureLabel={t(
          "소장 · 기기 설치 · 보관은 어떻게 다른가요?",
          "How do owning, device install, and archiving differ?",
        )}
        disclosureCount={3}
      >
        <p className="m-0">
          <strong>{t("소장", "Owning")}</strong>
          {t(
            "은 로그인 계정에 저장된 권한이에요. 기기를 바꿔도 같은 계정에서 확인할 수 있어요.",
            " is a right stored on your login account. It stays available on the same account even if you change devices.",
          )}
        </p>
        <p className="m-0">
          <strong>{t("설치", "Install")}</strong>
          {t(
            "는 이 기기·브라우저에서 확인해요. 계정의 과거 설치 이력만으로 현재 기기에 설치됐다고 표시하지 않아요.",
            " is confirmed on this device and browser. Past install history on the account alone does not mark it as installed on the current device.",
          )}
        </p>
        <p className="m-0">
          <strong>{t("보관", "Archiving")}</strong>
          {t(
            "은 목록을 정리하는 기능이에요. 소장 권한이나 설치 파일을 삭제하지 않으며 언제든 복원할 수 있어요.",
            " only tidies up the list. It never deletes ownership rights or installed files and can be restored at any time.",
          )}
        </p>
      </AtelierPageVisualHero>
    </div>
  );
}

export function HighlightedMissingBanner({
  resourceId,
  onDismiss,
}: {
  readonly resourceId: string;
  readonly onDismiss: () => void;
}) {
  const t = useBilingual("MarketCloudLibraryPage");
  return (
    <div
      role="status"
      className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-fg [word-break:keep-all]"
    >
      <span>
        {t(
          "선택한 소재가 현재 목록에 없어요. 보관됨 탭을 확인하거나 마켓 상세에서 다시 담아 보세요.",
          "The selected asset is not in this list. Check the archived tab or open the market page to add it.",
        )}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/market/resource/${encodeURIComponent(resourceId)}`}
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
        >
          {t("소재 상세 열기", "Open detail")}
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
        >
          {t("닫기", "Dismiss")}
        </button>
      </div>
    </div>
  );
}

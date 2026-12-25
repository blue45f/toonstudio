import { useEffect, useState } from "react";
import type {
  CommercePublicConfig,
  MarketplaceCommerceQuote,
} from "@toonstudio/contracts/commerce";
import { api, httpStatus } from "@/platform/api";
import { isAbortError } from "@/platform/api-error";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

const KRW_FORMATTER = new Intl.NumberFormat("ko-KR");

export interface StudioCommerceConfig {
  readonly operationMode: "free" | "paid";
  readonly defaultMarketPriceKrw: number;
}

export type StudioCommunityActionQuote = Pick<
  MarketplaceCommerceQuote,
  "operationMode" | "checkoutRequired" | "alreadyEntitled" | "amount"
>;

export interface CommunityRecordPricingState {
  readonly isPaid: boolean;
  readonly priceKrw: number | null;
  readonly isEntitled: boolean;
  readonly requiresPurchase: boolean;
  readonly priceBadgeLabel: string | null;
  readonly purchaseHref: string;
  readonly purchaseActionLabel: string;
}

export interface CommunityRecordPricingContext {
  readonly ownedRelease?: CreatorMarketplaceOwnedRelease;
  readonly cloudLibraryItem?: CreatorMarketplaceCloudLibraryItem;
  readonly commerceConfig?: StudioCommerceConfig | null;
  readonly currentStudioPath?: string | null;
}

/** 오픈 리다이렉트를 막기 위해 `/studio` 하위 상대 경로(pathname+search)만 허용한다. */
export function sanitizeStudioReturnToPath(rawPath?: string | null): string | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (
    trimmed.length === 0
    || trimmed.length > 500
    || !trimmed.startsWith("/studio")
    || trimmed.startsWith("//")
    || /[\r\n\\]/u.test(trimmed)
  ) {
    return null;
  }
  const nextChar = trimmed.charAt("/studio".length);
  if (nextChar !== "" && nextChar !== "/" && nextChar !== "?") {
    return null;
  }
  return trimmed;
}

function readRecordPriceKrw(record: CreatorMarketplaceResourceRecord): number | null {
  const catalogPrice = record.catalog?.priceKrw;
  if (typeof catalogPrice === "number" && Number.isSafeInteger(catalogPrice) && catalogPrice >= 0) {
    return catalogPrice;
  }
  const directPrice = (record as { readonly priceKrw?: unknown }).priceKrw;
  if (typeof directPrice === "number" && Number.isSafeInteger(directPrice) && directPrice >= 0) {
    return directPrice;
  }
  return null;
}

export function fetchStudioCommerceConfig(
  signal?: AbortSignal,
): Promise<StudioCommerceConfig> {
  return api
    .get<CommercePublicConfig>("/commerce/config", { cache: "no-store", retry: 0, signal })
    .then((config) => ({
      operationMode: config.operationMode === "paid" ? "paid" : "free",
      defaultMarketPriceKrw:
        typeof config.defaultMarketPriceKrw === "number"
        && Number.isSafeInteger(config.defaultMarketPriceKrw)
        && config.defaultMarketPriceKrw >= 0
          ? config.defaultMarketPriceKrw
          : 0,
    }));
}

export function fetchStudioMarketplaceQuote(
  resourceId: string,
  signal?: AbortSignal,
): Promise<StudioCommunityActionQuote> {
  return api.get<MarketplaceCommerceQuote>(
    `/commerce/market/${encodeURIComponent(resourceId)}/quote`,
    { cache: "no-store", retry: 0, signal },
  );
}

/**
 * 스튜디오 커뮤니티 패널이 열릴 때 서버 커머스 운영 모드(`/commerce/config`)를 동기화한다.
 * `sort=newest` 목록에 `catalog.priceKrw`가 생략돼도 유료 운영 모드에서는 가격 게이트가 작동한다.
 */
export function useStudioCommerceConfig(enabled: boolean): StudioCommerceConfig | null {
  const [config, setConfig] = useState<StudioCommerceConfig | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let controller: AbortController | null = null;
    const load = () => {
      controller?.abort();
      const next = new AbortController();
      controller = next;
      void fetchStudioCommerceConfig(next.signal)
        .then((loaded) => {
          if (active && !next.signal.aborted) setConfig(loaded);
        })
        .catch(() => {
          // 이전 free 설정이 남지 않도록 비우고 실행 시점 견적 재검증에서 fail-closed로 판정한다.
          if (active && !next.signal.aborted) setConfig(null);
        });
    };
    load();
    if (typeof window !== "undefined") {
      window.addEventListener("toonspectrum:commerce-config-changed", load);
    }
    return () => {
      active = false;
      controller?.abort();
      if (typeof window !== "undefined") {
        window.removeEventListener("toonspectrum:commerce-config-changed", load);
      }
    };
  }, [enabled]);

  return config;
}

/**
 * 유료 리소스가 스튜디오 내 무료 설치/적용으로 우회되지 않도록 가격과 보유 권한을 판정한다.
 * 소유자(isOwner / ownedRelease) 또는 계정 보관함(cloudLibraryItem)에 이미 보유한 경우에만
 * 로컬 설치 및 적용을 허용한다.
 */
export function resolveCommunityRecordPricing(
  record: CreatorMarketplaceResourceRecord,
  context: CommunityRecordPricingContext = {},
): CommunityRecordPricingState {
  const explicitPriceKrw = readRecordPriceKrw(record);
  const accessPaid = (record as { readonly access?: string }).access === "paid";
  const serverPaidDefault =
    explicitPriceKrw === null
    && context.commerceConfig?.operationMode === "paid"
    && !record.isOwner
    && typeof context.commerceConfig.defaultMarketPriceKrw === "number"
    && Number.isSafeInteger(context.commerceConfig.defaultMarketPriceKrw)
    && context.commerceConfig.defaultMarketPriceKrw > 0
      ? context.commerceConfig.defaultMarketPriceKrw
      : null;
  const priceKrw = explicitPriceKrw ?? serverPaidDefault;
  const isPaid = (typeof priceKrw === "number" && priceKrw > 0) || accessPaid;
  const isEntitled = !isPaid
    || Boolean(record.isOwner)
    || Boolean(context.ownedRelease)
    || Boolean(context.cloudLibraryItem);
  const formattedPrice = typeof priceKrw === "number" && priceKrw > 0
    ? `₩${KRW_FORMATTER.format(priceKrw)}`
    : null;
  const priceBadgeLabel = !isPaid ? null : (formattedPrice ?? "유료");
  const baseDetailPath = `/market/resource/${encodeURIComponent(record.id)}`;
  const rawStudioPath = context.currentStudioPath !== undefined
    ? context.currentStudioPath
    : typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : null;
  const returnTo = sanitizeStudioReturnToPath(rawStudioPath);
  const purchaseHref = returnTo
    ? `${baseDetailPath}?returnTo=${encodeURIComponent(returnTo)}`
    : baseDetailPath;
  const purchaseActionLabel = formattedPrice
    ? `${formattedPrice} · 마켓에서 구매`
    : "유료 · 마켓에서 확인";

  return {
    isPaid,
    priceKrw: isPaid ? priceKrw : 0,
    isEntitled,
    requiresPurchase: isPaid && !isEntitled,
    priceBadgeLabel,
    purchaseHref,
    purchaseActionLabel,
  };
}

export type CommunityActionEntitlementResult =
  | Readonly<{ allowed: true }>
  | Readonly<{ allowed: false; message: string }>;

/**
 * 로컬 설치·소재 삽입 직전에 서버 견적(`/commerce/market/:id/quote`)을 다시 확인한다.
 * 유료 운영 모드이거나 유료 가격이 명시된 리소스에서 견적이 미보유·오류이면 fail-closed로 차단한다.
 */
export async function verifyCommunityRecordActionQuote(
  record: CreatorMarketplaceResourceRecord,
  options: {
    readonly commerceConfig?: StudioCommerceConfig | null;
    readonly ownedRelease?: CreatorMarketplaceOwnedRelease;
    readonly signal?: AbortSignal;
    readonly fetchQuote?: (
      resourceId: string,
      signal?: AbortSignal,
    ) => Promise<StudioCommunityActionQuote>;
  } = {},
): Promise<CommunityActionEntitlementResult> {
  if (record.isOwner || options.ownedRelease) {
    return { allowed: true };
  }
  const explicitPriceKrw = readRecordPriceKrw(record);
  const accessPaid = (record as { readonly access?: string }).access === "paid";
  const explicitlyPaid = (typeof explicitPriceKrw === "number" && explicitPriceKrw > 0) || accessPaid;
  if (options.commerceConfig?.operationMode === "free" && !explicitlyPaid) {
    return { allowed: true };
  }

  const detailPath = `/market/resource/${encodeURIComponent(record.id)}`;
  const readQuote = options.fetchQuote ?? fetchStudioMarketplaceQuote;
  try {
    const quote = await readQuote(record.id, options.signal);
    if (quote.alreadyEntitled) return { allowed: true };
    if (quote.checkoutRequired || (quote.operationMode === "paid" && quote.amount > 0)) {
      return {
        allowed: false,
        message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 먼저 마켓 상세(${detailPath})에서 구매·획득한 뒤 다시 시도해 주세요.`,
      };
    }
    if (!quote.checkoutRequired && quote.amount === 0 && (!explicitlyPaid || quote.operationMode === "free")) {
      return { allowed: true };
    }
    return {
      allowed: false,
      message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 먼저 마켓 상세(${detailPath})에서 구매·획득한 뒤 다시 시도해 주세요.`,
    };
  } catch (caught: unknown) {
    if (options.signal?.aborted || isAbortError(caught)) throw caught;
    const status = httpStatus(caught)
      ?? (caught && typeof caught === "object" && "status" in caught && typeof (caught as { status?: unknown }).status === "number"
        ? (caught as { status: number }).status
        : null);
    const confirmedFreeMode = options.commerceConfig?.operationMode === "free";
    const failClosed =
      !confirmedFreeMode
      || explicitlyPaid
      || status === null
      || status === 401
      || status === 403
      || status === 429
      || status >= 500;
    if (!failClosed) {
      return { allowed: true };
    }
    return {
      allowed: false,
      message: resolveJosa`“${record.name}”의 유료 보유 권한을 확인하지 못해 설치를 중단했어요. 마켓 상세(${detailPath})에서 보유 상태를 확인한 뒤 다시 시도해 주세요.`,
    };
  }
}

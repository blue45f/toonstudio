import type {
  CommercePublicConfig,
  MarketplaceCommerceQuote,
} from "@toonstudio/contracts/commerce";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import type { CreatorMarketplaceCloudLibraryPage } from "@/shared/lib/creator-marketplace-cloud-library-contract";

import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import type {
  StudioMarketplaceDeepLinkResult,
  StudioMarketplaceEntitlementCheckResult,
} from "./marketplace-deep-link";
import type {
  StudioMarketplacePackApplyActions,
  StudioMarketplacePackApplyResult,
} from "./marketplace-deep-link-auto-apply";

type PaidCapableMarketplaceRecord = CreatorMarketplaceResourceRecord & {
  readonly priceKrw?: number;
  readonly operationMode?: "free" | "paid";
};

export type StudioCommerceConfigSnapshot = Pick<
  CommercePublicConfig,
  "operationMode" | "defaultMarketPriceKrw"
>;

export type StudioMarketplaceQuoteSnapshot = Pick<
  MarketplaceCommerceQuote,
  "operationMode" | "checkoutRequired" | "alreadyEntitled" | "amount"
> & {
  readonly priceKrw?: number;
};

export function isPaidMarketplaceResourceRecord(
  record: CreatorMarketplaceResourceRecord,
): boolean {
  const candidate = record as PaidCapableMarketplaceRecord;
  const priceKrw =
    typeof candidate.catalog?.priceKrw === "number"
      ? candidate.catalog.priceKrw
      : typeof candidate.priceKrw === "number"
        ? candidate.priceKrw
        : 0;
  return priceKrw > 0 || candidate.operationMode === "paid";
}

function isAuthDeniedError(caught: unknown): boolean {
  if (!caught || typeof caught !== "object") return false;
  const status = (caught as { status?: unknown; statusCode?: unknown }).status
    ?? (caught as { statusCode?: unknown }).statusCode;
  if (status === 401 || status === 403) return true;
  if (caught instanceof Error) {
    return /\b(?:401|403|unauthorized|forbidden)\b/iu.test(caught.message)
      || caught.name === "UnauthorizedError"
      || caught.name === "ForbiddenError";
  }
  return false;
}

function blockedPaidResult(
  recordName: string,
  detailPath: string,
  hasAuthenticatedSession: boolean,
): StudioMarketplaceEntitlementCheckResult {
  return {
    allowed: false,
    message: hasAuthenticatedSession
      ? resolveJosa`“${recordName}”은(는) 유료 리소스예요. 먼저 마켓 상세(${detailPath})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`
      : resolveJosa`“${recordName}”은(는) 유료 리소스예요. 먼저 로그인하고 마켓 상세(${detailPath})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`,
  };
}

async function fetchServerCommerceConfig(): Promise<StudioCommerceConfigSnapshot> {
  const { api } = await import("@/platform/api");
  return api.get<CommercePublicConfig>("/commerce/config", { cache: "no-store" });
}

async function fetchServerMarketplaceQuote(
  resourceId: string,
): Promise<StudioMarketplaceQuoteSnapshot> {
  const { api } = await import("@/platform/api");
  return api.get<MarketplaceCommerceQuote>(
    `/commerce/market/${encodeURIComponent(resourceId)}/quote`,
    { cache: "no-store" },
  );
}

async function verifyCloudLibraryEntitlement(
  record: CreatorMarketplaceResourceRecord,
  detailPath: string,
  listCloudLibrary: NonNullable<StudioMarketplaceEntitlementCheckOptions["listCloudLibrary"]>,
): Promise<StudioMarketplaceEntitlementCheckResult> {
  const logicalPackId = creatorMarketplaceStudioPackId(record);
  try {
    const page = await listCloudLibrary({
      view: "all",
      limit: 2,
      logicalPackId,
    });
    const entitled = page.items.some((item) => item.logicalPackId === logicalPackId);
    if (entitled) return { allowed: true };
    return blockedPaidResult(record.name, detailPath, true);
  } catch (caught: unknown) {
    if (isAuthDeniedError(caught)) {
      return {
        allowed: false,
        message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 로그인 상태를 확인하고 마켓 상세(${detailPath})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`,
      };
    }
    return {
      allowed: false,
      message: resolveJosa`“${record.name}”의 유료 보유 권한을 확인하지 못했어요. 마켓 상세(${detailPath})에서 보유 상태를 확인한 뒤 다시 시도해 주세요.`,
    };
  }
}

export interface StudioMarketplaceEntitlementCheckOptions {
  readonly hasAuthenticatedSession: boolean;
  readonly listCloudLibrary?: (params: {
    readonly view: "all";
    readonly limit: number;
    readonly logicalPackId: string;
  }) => Promise<Pick<CreatorMarketplaceCloudLibraryPage, "items">>;
  readonly getCommerceConfig?: () => Promise<StudioCommerceConfigSnapshot | null>;
  readonly getMarketplaceQuote?: (
    resourceId: string,
  ) => Promise<StudioMarketplaceQuoteSnapshot | null>;
}

/**
 * 서버 커머스 설정(`/commerce/config`)과 리소스 견적(`/commerce/market/:id/quote`)을 기준으로
 * 유료 리소스 보유 권한을 확인한다. 유료 모드에서 견적·권한 확인이 실패하면 fail-closed로 차단한다.
 */
export async function verifyStudioMarketplaceDeepLinkEntitlement(
  record: CreatorMarketplaceResourceRecord,
  options: StudioMarketplaceEntitlementCheckOptions,
): Promise<StudioMarketplaceEntitlementCheckResult> {
  if (record.isOwner) {
    return { allowed: true };
  }
  const detailPath = `/market/resource/${encodeURIComponent(record.id)}`;
  const recordMarkedPaid = isPaidMarketplaceResourceRecord(record);
  const fetchConfig = options.getCommerceConfig ?? fetchServerCommerceConfig;
  const fetchQuote = options.getMarketplaceQuote ?? fetchServerMarketplaceQuote;

  let commerceConfig: StudioCommerceConfigSnapshot | null = null;
  let configError: unknown = null;
  try {
    commerceConfig = await fetchConfig();
  } catch (caught: unknown) {
    configError = caught;
  }

  const serverPaidMode = commerceConfig?.operationMode === "paid";
  const serverConfirmedFreeMode = commerceConfig?.operationMode === "free";

  if (serverConfirmedFreeMode && !recordMarkedPaid) {
    return { allowed: true };
  }

  let quote: StudioMarketplaceQuoteSnapshot | null = null;
  let quoteError: unknown = null;
  try {
    quote = await fetchQuote(record.id);
  } catch (caught: unknown) {
    quoteError = caught;
  }

  if (quote) {
    if (quote.alreadyEntitled) {
      return { allowed: true };
    }
    const quoteRequiresCheckout =
      quote.checkoutRequired
      || (quote.operationMode === "paid" && quote.amount > 0);
    if (quoteRequiresCheckout) {
      return blockedPaidResult(record.name, detailPath, options.hasAuthenticatedSession);
    }
    if (!quote.checkoutRequired && quote.amount === 0 && !recordMarkedPaid) {
      return { allowed: true };
    }
  }

  const paidContext =
    serverPaidMode
    || recordMarkedPaid
    || quote?.operationMode === "paid";

  if (paidContext) {
    if (isAuthDeniedError(quoteError) || isAuthDeniedError(configError)) {
      return {
        allowed: false,
        message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 로그인 상태를 확인하고 마켓 상세(${detailPath})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`,
      };
    }
    if (!options.hasAuthenticatedSession) {
      return blockedPaidResult(record.name, detailPath, false);
    }
    if (serverPaidMode && quoteError !== null) {
      return {
        allowed: false,
        message: resolveJosa`“${record.name}”의 유료 보유 권한을 확인하지 못했어요. 마켓 상세(${detailPath})에서 보유 상태를 확인한 뒤 다시 시도해 주세요.`,
      };
    }
    if (options.listCloudLibrary) {
      return verifyCloudLibraryEntitlement(record, detailPath, options.listCloudLibrary);
    }
    return {
      allowed: false,
      message: resolveJosa`“${record.name}”의 유료 보유 권한을 확인하지 못했어요. 마켓 상세(${detailPath})에서 보유 상태를 확인한 뒤 다시 시도해 주세요.`,
    };
  }

  if (isAuthDeniedError(quoteError) || isAuthDeniedError(configError)) {
    return {
      allowed: false,
      message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 로그인 상태를 확인하고 마켓 상세(${detailPath})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`,
    };
  }

  const { loadOfficialStarterMarketplaceRecordFallback } = await import(
    "./marketplace-deep-link-auto-apply"
  );
  const officialStarter = await loadOfficialStarterMarketplaceRecordFallback(record.id);
  if (officialStarter) {
    return { allowed: true };
  }

  return {
    allowed: false,
    message: resolveJosa`“${record.name}”의 유료 보유 권한을 확인하지 못했어요. 마켓 상세(${detailPath})에서 보유 상태를 확인한 뒤 다시 시도해 주세요.`,
  };
}

/**
 * 서버 조회가 404(NotFoundError)를 포함한 오류로 실패할 때,
 * 공식 스타터 카탈로그에 등록된 정본 ID라면 로컬 스타터 레코드로 안전하게 폴백한다.
 */
export async function loadStudioMarketplaceDeepLinkResource(
  resourceId: string,
  fetchResource: (id: string) => Promise<CreatorMarketplaceResourceRecord | null>,
): Promise<CreatorMarketplaceResourceRecord | null> {
  try {
    const fetched = await fetchResource(resourceId);
    if (fetched) return fetched;
    const { loadOfficialStarterMarketplaceRecordFallback } = await import(
      "./marketplace-deep-link-auto-apply"
    );
    return await loadOfficialStarterMarketplaceRecordFallback(resourceId);
  } catch (caught: unknown) {
    const { loadOfficialStarterMarketplaceRecordFallback } = await import(
      "./marketplace-deep-link-auto-apply"
    );
    const starter = await loadOfficialStarterMarketplaceRecordFallback(resourceId);
    if (starter) return starter;
    throw caught;
  }
}

/**
 * 다중 항목 내장 팩에서 특정 `entryId`가 지정된 경우 해당 단일 항목으로 좁혀
 * 카탈로그 열기 호출자가 정확히 요청한 항목을 열도록 보장한다.
 */
export function selectBundledPackEntryForCatalog(
  pack: StudioCreatorPackDefinition,
  entryId?: string,
): StudioCreatorPackDefinition {
  const normalizedEntryId = entryId?.trim();
  if (!normalizedEntryId || pack.entries.length <= 1) return pack;
  const matched = pack.entries.find((entry) => entry.id === normalizedEntryId);
  if (!matched) return pack;
  return {
    ...pack,
    entries: [matched],
    runtimeDescriptor: {
      ...pack.runtimeDescriptor,
      budget: {
        ...pack.runtimeDescriptor.budget,
        entries: 1,
      },
    },
  };
}

/** 딥링크 실행 시점에 필요한 지연 모듈 묶음을 한 번에 로드한다. */
export async function loadStudioMarketplaceDeepLinkRuntime() {
  const [
    { getCreatorMarketplaceResource },
    {
      projectCreatorMarketplaceRecordToStudioPack,
      projectCreatorMarketplaceRecordToAssets,
    },
    { installStudioCreatorPackProduct },
    { browserStudioCreatorPackStorage },
    { openStudioMarketplaceCatalog },
    { createStudioMarketplaceImageRecord },
    { getProductStudioMarketplaceRuntimeCompatibility },
    { synchronizeStudioCommunityMarketplaceInstalledPack },
  ] = await Promise.all([
    import("@/platform/creator-marketplace-client"),
    import("../workspace/community-marketplace"),
    import("../workspace/creator-pack-product-runtime"),
    import("../studio-creator-pack-runtime"),
    import("./marketplace-catalog-open"),
    import("./marketplace-assets"),
    import("./marketplace-runtime-compatibility"),
    import("../workspace/community-marketplace-cloud-sync"),
  ]);
  const storage = browserStudioCreatorPackStorage();
  const compatibilityContext =
    await getProductStudioMarketplaceRuntimeCompatibility();
  return {
    getCreatorMarketplaceResource,
    projectCreatorMarketplaceRecordToStudioPack,
    projectCreatorMarketplaceRecordToAssets,
    installStudioCreatorPackProduct,
    openStudioMarketplaceCatalog,
    createStudioMarketplaceImageRecord,
    synchronizeStudioCommunityMarketplaceInstalledPack,
    storage,
    compatibilityContext,
  };
}

/**
 * 설치가 끝난 패키지를 중복 API 조회 없이 `outcome.record`에서 바로 투영해 Studio 도구에 적용한다.
 */
export async function applyInstalledMarketplaceDeepLinkReceipt(
  outcome: StudioMarketplaceDeepLinkResult,
  options: Readonly<{
    entryId?: string;
    colorHex?: string;
    isCurrent: () => boolean;
    actions: StudioMarketplacePackApplyActions;
  }>,
): Promise<StudioMarketplacePackApplyResult | null> {
  if (outcome.status !== "success" || outcome.receipt?.kind !== "package-installed") {
    return null;
  }
  const [
    { projectCreatorMarketplaceRecordToStudioPack },
    { getProductStudioMarketplaceRuntimeCompatibility },
    {
      applyInstalledStudioCreatorPackNow,
      loadOfficialStarterMarketplaceRecordFallback,
    },
  ] = await Promise.all([
    import("../workspace/community-marketplace"),
    import("./marketplace-runtime-compatibility"),
    import("./marketplace-deep-link-auto-apply"),
  ]);
  const rec = outcome.record
    ?? (await loadOfficialStarterMarketplaceRecordFallback(outcome.receipt.resourceId));
  if (!rec || !options.isCurrent()) return null;
  const compat = await getProductStudioMarketplaceRuntimeCompatibility();
  if (!options.isCurrent()) return null;
  const proj = projectCreatorMarketplaceRecordToStudioPack(rec, compat);
  if (proj.status !== "installable" || !options.isCurrent()) return null;
  return applyInstalledStudioCreatorPackNow(proj.pack, options.actions, {
    entryId: options.entryId,
    colorHex: options.colorHex,
  });
}

/** 딥링크 완료 결과를 상태 배너·오류·메뉴 닫기로 정직하게 반영한다. */
export async function settleStudioMarketplaceDeepLinkOutcome(
  outcome: StudioMarketplaceDeepLinkResult,
  options: Readonly<{
    entryId?: string;
    colorHex?: string;
    isCurrent: () => boolean;
    actions: StudioMarketplacePackApplyActions;
    closeAssetMenuIfOpen: () => void;
    setError: (message: string | null) => void;
    setStatusNotice: (message: string | null) => void;
    announceDrawingShortcut: (message: string) => void;
  }>,
): Promise<void> {
  if (!options.isCurrent() || outcome.status === "stale") return;
  if (outcome.status !== "success") {
    options.setStatusNotice(null);
    options.setError(outcome.message);
    return;
  }
  if (outcome.receipt?.kind === "package-installed") {
    const applied = await applyInstalledMarketplaceDeepLinkReceipt(outcome, {
      entryId: options.entryId,
      colorHex: options.colorHex,
      isCurrent: options.isCurrent,
      actions: options.actions,
    });
    if (!options.isCurrent()) return;
    if (applied?.status === "applied") {
      options.closeAssetMenuIfOpen();
      options.setError(null);
      options.setStatusNotice(applied.message);
      options.announceDrawingShortcut(applied.message);
      return;
    }
    if (applied?.status === "skipped") {
      options.closeAssetMenuIfOpen();
      return;
    }
    if (applied?.status === "missing" || applied?.status === "error") {
      options.setStatusNotice(null);
      options.setError(applied.message);
      return;
    }
  }
  options.setError(null);
  options.setStatusNotice(outcome.message);
}

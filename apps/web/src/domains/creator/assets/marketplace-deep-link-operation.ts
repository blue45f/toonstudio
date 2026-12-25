import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import type {
  StudioMarketplaceDeepLinkDependencies,
  StudioMarketplaceDeepLinkResult,
  StudioMarketplaceInstallGuard,
  StudioMarketplaceInstallProgress,
} from "./marketplace-deep-link";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  loadStudioMarketplaceDeepLinkResource,
  loadStudioMarketplaceDeepLinkRuntime,
  settleStudioMarketplaceDeepLinkOutcome,
  verifyStudioMarketplaceDeepLinkEntitlement,
} from "./marketplace-deep-link-entitlement";

const SUCCESSFUL_INSTALL_STATUSES = new Set([
  "installed",
  "already-installed",
  "bundled",
]);

function isAccountConfirmableKind(
  kind: CreatorMarketplaceResourceRecord["kind"],
): boolean {
  // The dynamically loaded synchronizer validates the same closed set again before any request.
  return kind === "brush" || kind === "filter" || kind === "palette";
}

function caughtMessage(caught: unknown): string {
  if (
    caught instanceof Error
    && (caught.name === "NotFoundError" || caught.message === "not-found")
  ) {
    return "마켓 리소스를 찾지 못했어요. 삭제됐거나 공개가 끝났을 수 있어요.";
  }
  if (caught instanceof Error && caught.message.trim()) return caught.message;
  return "네트워크와 기기 저장소 상태를 확인한 뒤 마켓에서 다시 시도해 주세요.";
}

function staleResult(resourceId: string): StudioMarketplaceDeepLinkResult {
  return {
    status: "stale",
    message: "이미 끝난 Studio 작업의 마켓 설치 결과라서 반영하지 않았어요.",
    resourceId,
  };
}

class StudioMarketplaceStaleInstallError extends Error {
  constructor() {
    super("Studio marketplace install operation is stale");
    this.name = "StudioMarketplaceStaleInstallError";
  }
}

function isPaidUnownedResourceRecord(
  record: CreatorMarketplaceResourceRecord,
): boolean {
  if (record.isOwner) return false;
  const candidate = record as CreatorMarketplaceResourceRecord & {
    readonly priceKrw?: number;
    readonly operationMode?: "free" | "paid";
  };
  const priceKrw =
    typeof candidate.catalog?.priceKrw === "number"
      ? candidate.catalog.priceKrw
      : typeof candidate.priceKrw === "number"
        ? candidate.priceKrw
        : 0;
  return priceKrw > 0 || candidate.operationMode === "paid";
}

function selectProjectedAssetForEntry<TAsset>(
  record: CreatorMarketplaceResourceRecord,
  assets: readonly TAsset[],
  entryId: string | undefined,
): TAsset | undefined {
  const normalizedEntryId = entryId?.trim();
  if (!normalizedEntryId || assets.length <= 1) return assets[0];

  const assetIdOf = (candidate: TAsset): string | null => {
    if (typeof candidate === "string") return candidate;
    if (candidate && typeof candidate === "object" && "id" in candidate) {
      const id = (candidate as { id?: unknown }).id;
      return typeof id === "string" ? id : null;
    }
    return null;
  };

  const direct = assets.find((candidate) => assetIdOf(candidate) === normalizedEntryId);
  if (direct !== undefined) return direct;

  const entries = Array.isArray(record.entries) ? record.entries : [];
  const entryIndex = entries.findIndex((entry) => entry.id === normalizedEntryId);
  if (entryIndex >= 0) {
    const entry = entries[entryIndex]!;
    let targetAssetId: string | null = null;
    if (entry.delivery.mode === "builtin-ref") {
      targetAssetId = entry.delivery.runtimeRef.startsWith("studio-asset:")
        ? entry.delivery.runtimeRef.slice("studio-asset:".length)
        : entry.delivery.runtimeRef;
    } else if (
      entry.delivery.mode === "procedural-recipe"
      || entry.delivery.mode === "portable-json"
    ) {
      const recipeId = entry.delivery.payload?.definition?.recipeId;
      if (typeof recipeId === "string") targetAssetId = recipeId;
    }
    if (targetAssetId) {
      const byRecipe = assets.find((candidate) => assetIdOf(candidate) === targetAssetId);
      if (byRecipe !== undefined) return byRecipe;
    }
    if (entryIndex < assets.length) return assets[entryIndex];
  }

  return assets[0];
}

/**
 * 실제 마켓 레코드 투영·설치는 딥링크가 존재할 때만 필요하다. Studio 기본 엔트리는
 * query 소비와 수명주기 guard만 보유하고, 이 실행기는 dependency 로딩과 병렬로 가져온다.
 */
export async function applyStudioMarketplaceDeepLinkOperation<TPack, TAsset>(
  resourceId: string,
  dependencies: StudioMarketplaceDeepLinkDependencies<TPack, TAsset>,
  options: Readonly<{
    isCurrent?: () => boolean;
    reportProgress?: (progress: StudioMarketplaceInstallProgress) => void;
    entryId?: string;
  }> = {},
): Promise<StudioMarketplaceDeepLinkResult> {
  const normalizedResourceId = resourceId.trim();
  const normalizedEntryId = options.entryId?.trim() || undefined;
  const isCurrent = options.isCurrent ?? (() => true);
  const reportProgress = (progress: StudioMarketplaceInstallProgress) => {
    if (isCurrent()) options.reportProgress?.(progress);
  };
  if (!normalizedResourceId) {
    return {
      status: "error",
      message: "설치할 마켓 리소스 ID가 비어 있어요. 마켓에서 다시 선택해 주세요.",
      resourceId: normalizedResourceId,
    };
  }

  if (!isCurrent()) return staleResult(normalizedResourceId);

  try {
    reportProgress({
      phase: "downloading",
      message: "마켓에서 패키지와 매니페스트를 내려받고 있어요…",
    });
    const record = await dependencies.loadResource(normalizedResourceId);
    if (!isCurrent()) return staleResult(normalizedResourceId);
    if (!record) {
      return {
        status: "error",
        message: "마켓 리소스를 찾지 못했어요. 삭제됐거나 공개가 끝났을 수 있어요.",
        resourceId: normalizedResourceId,
      };
    }

    reportProgress({
      phase: "validating",
      message: `“${record.name}” 패키지의 무결성과 Studio 호환성을 확인하고 있어요…`,
      resourceName: record.name,
    });

    const installGuard: StudioMarketplaceInstallGuard = {
      isCurrent,
      assertCurrent: () => {
        if (!isCurrent()) throw new StudioMarketplaceStaleInstallError();
      },
    };
    installGuard.assertCurrent();

    if (dependencies.verifyEntitlement) {
      const entitlement = await dependencies.verifyEntitlement(record, installGuard);
      if (!isCurrent()) return staleResult(normalizedResourceId);
      if (!entitlement.allowed) {
        return {
          status: "error",
          message: entitlement.message,
          resourceId: normalizedResourceId,
        };
      }
    } else if (isPaidUnownedResourceRecord(record)) {
      return {
        status: "error",
        message: resolveJosa`“${record.name}”은(는) 유료 리소스예요. 먼저 마켓 상세(/market/resource/${encodeURIComponent(record.id)})에서 구매·획득한 뒤 Studio에서 불러와 주세요.`,
        resourceId: normalizedResourceId,
      };
    }

    if (record.kind === "asset") {
      const projection = dependencies.projectAssets(record);
      const asset = selectProjectedAssetForEntry(record, projection.assets, normalizedEntryId);
      if (!asset) {
        return {
          status: "error",
          message: resolveJosa`“${record.name}”을(를) 캔버스에 삽입할 수 없어요. ${
            projection.reason ?? "현재 Studio에서 안전하게 쓸 수 있는 소재가 없어요."
          }`,
          resourceId: normalizedResourceId,
        };
      }
      if (!isCurrent()) return staleResult(normalizedResourceId);
      reportProgress({
        phase: "applying",
        message: `“${record.name}” 소재를 현재 캔버스에 적용하고 있어요…`,
        resourceName: record.name,
      });
      const inserted = await dependencies.insertAsset(asset, record);
      if (!isCurrent()) return staleResult(normalizedResourceId);
      if (!inserted) {
        return {
          status: "error",
          message: resolveJosa`“${record.name}”을(를) 삽입하지 못했어요. 캔버스 잠금과 저장 상태를 확인해 주세요.`,
          resourceId: normalizedResourceId,
        };
      }
      return {
        status: "success",
        message: `“${record.name}” 소재를 현재 캔버스에 삽입했어요.`,
        resourceId: normalizedResourceId,
        record,
        receipt: {
          kind: "asset-inserted",
          resourceId: normalizedResourceId,
          resourceKind: "asset",
          authority: "studio-canvas",
        },
      };
    }

    const projection = dependencies.projectPack(record);
    if (projection.status !== "installable") {
      return {
        status: "error",
        message: resolveJosa`“${record.name}”을(를) 설치할 수 없어요. ${projection.reason}`,
        resourceId: normalizedResourceId,
      };
    }

    installGuard.assertCurrent();
    reportProgress({
      phase: "installing",
      message: resolveJosa`“${record.name}”을(를) 기기 Studio 저장소에 설치하고 있어요…`,
      resourceName: record.name,
    });
    const installResult = await dependencies.installPack(projection.pack, installGuard);
    if (!isCurrent()) return staleResult(normalizedResourceId);
    if (!SUCCESSFUL_INSTALL_STATUSES.has(installResult.status)) {
      return {
        status: "error",
        message: `“${record.name}” 설치 실패 · ${installResult.message}`,
        resourceId: normalizedResourceId,
      };
    }

    if (installResult.status === "bundled") {
      reportProgress({
        phase: "opening-catalog",
        message: `“${record.name}”의 Studio 카탈로그를 열고 있어요…`,
        resourceName: record.name,
      });
      const catalogResult = normalizedEntryId
        ? await dependencies.openBundledPackCatalog(projection.pack, record, normalizedEntryId)
        : await dependencies.openBundledPackCatalog(projection.pack, record);
      if (!isCurrent()) return staleResult(normalizedResourceId);
      if (catalogResult.status !== "opened") {
        return {
          status: "error",
          message: `“${record.name}”의 내장 카탈로그를 열 수 없어요. ${catalogResult.message}`,
          resourceId: normalizedResourceId,
        };
      }
      return {
        status: "success",
        message: `“${record.name}” · ${catalogResult.message}`,
        resourceId: normalizedResourceId,
        record,
        receipt: {
          kind: "catalog-opened",
          resourceId: normalizedResourceId,
          resourceKind: record.kind as Exclude<CreatorMarketplaceResourceRecord["kind"], "asset">,
          authority: "studio-catalog",
        },
      };
    }

    const installReceipt = {
      kind: "package-installed" as const,
      resourceId: normalizedResourceId,
      resourceKind: record.kind as Exclude<CreatorMarketplaceResourceRecord["kind"], "asset">,
      authority: "studio-local-library" as const,
      installStatus: installResult.status as "installed" | "already-installed",
    };

    if (
      dependencies.synchronizeInstalledPack
      && isAccountConfirmableKind(record.kind)
    ) {
      try {
        reportProgress({
          phase: "synchronizing",
          message: `“${record.name}” 설치를 계정 라이브러리와 동기화하고 있어요…`,
          resourceName: record.name,
        });
        const accountSync = await dependencies.synchronizeInstalledPack(
          record,
          projection.pack,
          installGuard,
        );
        if (!isCurrent()) return staleResult(normalizedResourceId);
        return {
          status: "success",
          message: `“${record.name}” · ${installResult.message} ${accountSync.message} 소재 메뉴의 커뮤니티 목록에서 상태를 확인할 수 있어요.`,
          resourceId: normalizedResourceId,
          record,
          receipt: installReceipt,
          accountSync,
        };
      } catch (caught) {
        if (caught instanceof StudioMarketplaceStaleInstallError || !isCurrent()) {
          return staleResult(normalizedResourceId);
        }
        const syncIssue = caughtMessage(caught);
        return {
          status: "success",
          message: `“${record.name}” · ${installResult.message} 로컬 설치는 유지되지만 계정 설치 확인은 동기화하지 못했어요. 아래 재시도를 누르면 계정 기록만 다시 맞출 수 있어요.`,
          resourceId: normalizedResourceId,
          record,
          receipt: installReceipt,
          accountSync: {
            status: "retry-required",
            message: syncIssue,
          },
        };
      }
    }

    return {
      status: "success",
      message: `“${record.name}” · ${installResult.message} 소재 메뉴의 커뮤니티 목록에서 상태를 확인할 수 있어요.`,
      resourceId: normalizedResourceId,
      record,
      receipt: installReceipt,
    };
  } catch (caught) {
    if (caught instanceof StudioMarketplaceStaleInstallError || !isCurrent()) {
      return staleResult(normalizedResourceId);
    }
    return {
      status: "error",
      message: `마켓 리소스를 Studio로 가져오지 못했어요. ${caughtMessage(caught)}`,
      resourceId: normalizedResourceId,
    };
  }
}

/**
 * 로컬 패키지를 다시 확인한 뒤 계정 설치 영수증만 복구한다. 이 경로는 설치 후 동기화가
 * 실패해 사용자가 재시도 버튼을 누를 때만 필요하므로 Studio 기본 엔트리에 포함하지 않는다.
 */
export async function retryStudioMarketplaceCloudSyncOperation(
  record: CreatorMarketplaceResourceRecord,
  pack: StudioCreatorPackDefinition,
  signal: AbortSignal,
): Promise<Readonly<{ message: string }>> {
  const [
    { inspectStudioCreatorPackInstallStateProduct },
    { browserStudioCreatorPackStorage },
    { synchronizeStudioCommunityMarketplaceInstalledPack },
  ] = await Promise.all([
    import("../workspace/creator-pack-product-runtime"),
    import("../studio-creator-pack-runtime"),
    import("../workspace/community-marketplace-cloud-sync"),
  ]);
  signal.throwIfAborted();
  const localState = await inspectStudioCreatorPackInstallStateProduct(
    pack,
    {
      storage: browserStudioCreatorPackStorage(),
      signal,
      isInstallCurrent: () => !signal.aborted,
    },
  );
  signal.throwIfAborted();
  if (localState !== "installed") {
    throw new Error("현재 기기에서 이 정확한 패키지 설치를 더 이상 확인할 수 없어요.");
  }
  return synchronizeStudioCommunityMarketplaceInstalledPack(
    record,
    pack,
    { signal },
  );
}

import { ChevronDown, UserRound } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from "react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { CreatorMarketplaceReportAction } from "@/domains/market/public/creator-marketplace-report-action";
import { deleteCreatorMarketplaceResource, getCreatorMarketplaceResource, listCreatorMarketplaceCloudLibrary, listCreatorMarketplaceOwnedHeads, listCreatorMarketplaceResources, publishCreatorMarketplaceResource, setCreatorMarketplaceCloudLibraryArchived } from "@/platform/creator-marketplace-client";
import { NotFoundError } from "@/platform/use-api-resource";
import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";
import {
  CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS,
  type CreatorMarketplaceCloudLibraryItem,
  type CreatorMarketplaceCloudLibraryView,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";
import { type CreatorMarketplaceOwnedRelease, type CreatorMarketplaceResourceKind, type CreatorMarketplaceResourceLicense, type CreatorMarketplaceResourceRecord, type CreatorMarketplaceResourceRelistReceipt } from "@/shared/lib/creator-marketplace-resource-contract";
import { isCreatorMarketplaceSemver } from "@/shared/lib/creator-marketplace-semver";
import { cx } from "@/shared/lib/cx";
import { useT } from "@/shared/lib/i18n";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StudioAsset } from "./assets/asset-library";
import { createStudioMarketplaceImageRecord } from "./assets/marketplace-assets";
import type { StudioMarketplaceRuntimeCompatibilityContext } from "./assets/marketplace-runtime-compatibility";
import type { StudioSavedBrush } from "./brush/studio-brush-library";
import { STUDIO_BRUSH_LIBRARY_CHANGED_EVENT } from "./brush/studio-brush-library-events";
import {
  openProductBrushLibraryRepository,
  readAllBrushesFromRepository,
} from "./brush/studio-brush-library-sqlite-repository";
import type { StudioNamedPalette } from "./color/palette-library";
import { getProductStudioPaletteSqliteRepository } from "./color/palette-sqlite-repository";
import { loadStudioCloudLibraryEntries } from "./community-marketplace/cloud-library-loader";
import { StudioCloudLibraryUnavailableCard } from "./community-marketplace/CloudLibraryUnavailableCard";
import { CommunityRecordApplyAction } from "./community-marketplace/CommunityRecordApplyAction";
import { CommunityRecordCardView } from "./community-marketplace/CommunityRecordCardView";
import { resolveCommunityRecordPricing, useStudioCommerceConfig, verifyCommunityRecordActionQuote, type StudioCommerceConfig } from "./community-marketplace/paid-resource-gate";
import { dispatchStudioMarketLibraryChanged, errorText, evictCachedMarketResource, FOCUS, hasExactCreatorMarketplacePublicEvidence, localizeText, marketplaceImageAssetName, nextMarketplaceTabView, tText, type StudioCloudLibraryEntry } from "./community-marketplace/marketplace-constants";
import { useMarketplaceBrowseController } from "./community-marketplace/marketplace-listing-loader";
import { MarketplacePanelBrowseView } from "./community-marketplace/MarketplacePanelBrowseView";
import { runAssetInsertAction, runCloudConfirmationRetry, runInstallPackAction, useRecordFocusRestoreEffects } from "./community-marketplace/record-install-controller";
import { ShareResourceFormFields } from "./community-marketplace/ShareResourceFormFields";
import { useOwnedCandidateHead, useShareFilterPresets } from "./community-marketplace/use-owned-candidate-head";
import { frozenStatus2Text } from "./status-i18n/studio-collaboration-publish-status-i18n";
import { frozenD1Text } from "./status-i18n/studio-community-live-status-i18n";
import {
  browserStudioCreatorPackStorage,
  inspectStudioCreatorPackInstallState,
  type StudioCreatorPackInstallState,
} from "./studio-creator-pack-runtime";
import {
  createStudioCommunityPublishManifest,
  listStudioCommunityShareCandidates,
  projectCreatorMarketplaceRecordToAssets,
  projectCreatorMarketplaceRecordToStudioPack,
  studioCommunityShareCandidateIdentity,
  studioCommunityShareCandidateLegacyIdentity,
  type StudioCommunityShareCandidate,
} from "./workspace/community-marketplace";
import { synchronizeStudioCommunityMarketplaceInstalledPack } from "./workspace/community-marketplace-cloud-sync";
import type { StudioCommunityMarketplaceView } from "./workspace/community-marketplace-view";
import {
  inspectStudioCreatorPackInstallStateProduct,
  installStudioCreatorPackProduct,
  uninstallStudioCreatorPackProduct,
} from "./workspace/creator-pack-product-runtime";

type PublicRevalidationAction = "localInstall" | "assetInsert";

function publicRevalidationActionLabel(action: PublicRevalidationAction): string {
  return action === "localInstall"
    ? frozenD1Text("studio.frozenD1.community.actionLocalInstall", "로컬 설치를")
    : frozenD1Text("studio.frozenD1.community.actionAssetInsert", "소재 삽입을");
}

class PublicRevalidationError extends Error {} // 상품명이 든 완결 문장이라 설치 실패 표시에서 이름을 다시 붙이지 않는다.
function publicRevalidationError(
  record: CreatorMarketplaceResourceRecord,
  action: PublicRevalidationAction,
  caught: unknown,
): Error {
  const actionLabel = publicRevalidationActionLabel(action);
  if (caught instanceof NotFoundError) {
    return new PublicRevalidationError(frozenD1Text(
      "studio.frozenD1.community.revalidationNotFound",
      { name: record.name, action: actionLabel },
      "{name}의 공개 상태를 더 이상 확인할 수 없어 {action} 중단했어요. 관리자 숨김, 배급자 목록 내림 또는 배급자 계정 상태 변경일 수 있어요. 공개 목록을 새로고침한 뒤 다시 시도해 주세요."));
  }
  return new PublicRevalidationError(frozenD1Text(
    "studio.frozenD1.community.revalidationUnconfirmed",
    {
      name: record.name,
      action: actionLabel,
      detail: errorText(caught, frozenD1Text("studio.frozenD1.community.revalidationDetailFallback", "네트워크 상태를 확인해 주세요.")),
    },
    "{name}의 현재 공개 상태를 다시 확인하지 못해 {action} 안전하게 중단했어요. {detail} 다시 시도해 주세요."));
}

function unavailableCloudEntryReason(entry: StudioCloudLibraryEntry): string {
  const { item, issue } = entry;
  return item.catalog.state === "unavailable"
    ? ({
        moderated: frozenStatus2Text("studio.frozenStatus2.community.reasonModerated", "관리자 검수로 숨겨진 패키지예요."),
        "owner-delisted": frozenStatus2Text("studio.frozenStatus2.community.reasonDelisted", "배급자가 현재 공개 목록에서 내린 패키지예요."),
        "publisher-unavailable": frozenStatus2Text("studio.frozenStatus2.community.reasonPublisherUnavailable", "배급자 계정을 현재 사용할 수 없어요."),
        removed: frozenStatus2Text("studio.frozenStatus2.community.reasonRemoved", "현재 공개 카탈로그에서 제거된 패키지예요."),
      } as const)[item.catalog.reason]
    : issue ?? frozenStatus2Text("studio.frozenStatus2.community.releaseUnavailable", "현재 공개 릴리스를 사용할 수 없어요.");
}

function CommunityRecordCard({
  record,
  cloudLibraryItem,
  commerceConfig,
  compatibilityContext,
  onUseAsset,
  ownedRelease,
  onDelist,
  onRelisted,
  onStatus,
  onInstallStateChanged,
  onCloudChanged,
  cloudMembershipPending = false,
  cloudMembershipButtonRef,
  onCloudMembershipChange,
  refreshToken,
}: {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly cloudLibraryItem?: CreatorMarketplaceCloudLibraryItem;
  readonly commerceConfig?: StudioCommerceConfig | null;
  readonly compatibilityContext: StudioMarketplaceRuntimeCompatibilityContext | null;
  readonly onUseAsset?: (asset: StudioAsset) => boolean;
  readonly ownedRelease?: CreatorMarketplaceOwnedRelease;
  readonly onDelist?: (release: CreatorMarketplaceOwnedRelease) => Promise<boolean>;
  readonly onRelisted?: (
    release: CreatorMarketplaceOwnedRelease,
    receipt: CreatorMarketplaceResourceRelistReceipt,
  ) => void;
  readonly onStatus: (message: string, error: boolean) => void;
  readonly onInstallStateChanged: () => void;
  readonly onCloudChanged?: () => void;
  readonly cloudMembershipPending?: boolean;
  readonly cloudMembershipButtonRef?: (button: HTMLButtonElement | null) => void;
  readonly onCloudMembershipChange?: (
    item: CreatorMarketplaceCloudLibraryItem,
    trigger: HTMLButtonElement,
  ) => void;
  readonly refreshToken: number;
}) {
  const compatibilityPending = compatibilityContext === null;
  const pendingCompatibilityReason = "현재 Studio와 기기 엔진의 호환성을 확인하고 있어요.";
  const projection = compatibilityContext
    ? projectCreatorMarketplaceRecordToStudioPack(record, compatibilityContext)
    : { status: "unsupported" as const, pack: null, reason: pendingCompatibilityReason };
  const assetProjection = compatibilityContext
    ? projectCreatorMarketplaceRecordToAssets(record, compatibilityContext)
    : { assets: [], unsupportedCount: record.entries.length, reason: pendingCompatibilityReason };
  const [selectedAssetId, setSelectedAssetId] = useState(assetProjection.assets[0]?.id ?? "");
  const storage = browserStudioCreatorPackStorage();
  const usesSqlCatalog = projection.status === "installable"
    && (
      projection.pack.metadata.kind === "filter"
      || projection.pack.metadata.kind === "brush"
      || projection.pack.metadata.kind === "palette"
    );
  const [installState, setInstallState] = useState<StudioCreatorPackInstallState | null>(() =>
    projection.status !== "installable"
      ? null
      : usesSqlCatalog
        ? "available"
        : inspectStudioCreatorPackInstallState(projection.pack, storage),
  );
  const [installPending, setInstallPending] = useState(compatibilityPending || usesSqlCatalog);
  const [publicActionPending, setPublicActionPending] = useState<"asset" | "install" | null>(null);
  const [cloudSyncPending, setCloudSyncPending] = useState(false);
  const [cloudSyncIssue, setCloudSyncIssue] = useState<string | null>(null);
  const cloudOperationGenerationRef = useRef(0);
  const publicActionGenerationRef = useRef(0);
  const publicActionControllerRef = useRef<AbortController | null>(null);
  const assetActionButtonRef = useRef<HTMLButtonElement | null>(null);
  const assetFocusRestoreRef = useRef(false);
  const installActionButtonRef = useRef<HTMLButtonElement | null>(null);
  const installFocusRestoreRef = useRef(false);
  const cloudSyncButtonRef = useRef<HTMLButtonElement | null>(null);
  const cloudSyncFocusRestoreRef = useRef(false);
  const cloudSyncFocusOriginRef = useRef<HTMLButtonElement | null>(null);
  const cloudSyncSucceededRef = useRef(false);
  const { ready: sessionReady, status: sessionStatus } = useSession();
  const cloudAuthenticated = sessionReady && sessionStatus === "authenticated";

  useEffect(() => {
    const effectProjection = compatibilityContext
      ? projectCreatorMarketplaceRecordToStudioPack(record, compatibilityContext)
      : null;
    if (!effectProjection || effectProjection.status !== "installable") {
      setInstallState(null);
      setInstallPending(compatibilityContext === null);
      return;
    }
    let active = true;
    setInstallPending(true);
    void inspectStudioCreatorPackInstallStateProduct(effectProjection.pack, { storage })
      .then((state) => { if (active) setInstallState(state); })
      .catch((error: unknown) => {
        if (active) {
          const storeLabel = usesSqlCatalog ? frozenStatus2Text("studio.frozenStatus2.community.storeSqlCatalog", "로컬 SQL 카탈로그") : frozenStatus2Text("studio.frozenStatus2.community.storeDeviceStorage", "기기 저장소");
          onStatus(frozenStatus2Text("studio.frozenStatus2.community.installStateReadFailed", { name: record.name, store: storeLabel, detail: error instanceof Error ? error.message : String(error) }, "{name} · {store} 상태를 읽지 못했어요: {detail}"), true);
        }
      })
      .finally(() => { if (active) setInstallPending(false); });
    return () => { active = false; };
  }, [compatibilityContext, onStatus, record, refreshToken, storage, usesSqlCatalog]);

  const installed = installState === "installed";
  const bundled = installState === "bundled";
  const installBlocked = installState === "invalid" || installState === "conflict" || installState === "downgrade-blocked";
  const selectedAsset = assetProjection.assets.find((asset) => asset.id === selectedAssetId) ?? assetProjection.assets[0] ?? null;
  const t = useT();
  const confirmableInStudio = CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS.some((candidate) => candidate === record.kind);
  const cloudConfirmationCurrent = cloudLibraryItem?.confirmation.state === "confirmed"
    && cloudLibraryItem.confirmation.releaseId === record.id
    && cloudLibraryItem.confirmation.manifestHash === record.manifestHash;
  const cloudConfirmationNeeded = Boolean(cloudLibraryItem && confirmableInStudio && !cloudConfirmationCurrent);
  const publicEvidenceKey = [
    record.id, record.schemaVersion, record.publisher.id, record.packageId, record.kind,
    record.resourceVersion, record.minimumStudioVersion, record.manifestHash, record.manifestByteSize,
    creatorMarketplaceStudioPackId(record),
  ].join("\u0000");
  const pricing = resolveCommunityRecordPricing(record, { ownedRelease, cloudLibraryItem, commerceConfig });
  const installActionLabel = bundled
    ? localizeText(t, "Studio 내장됨", "studio.community.install.builtIn")
    : installed
      ? localizeText(t, "기기에서 제거", "studio.community.install.remove")
      : installState === "update"
        ? localizeText(t, "업데이트 설치", "studio.community.install.update")
        : installState === "repair-required"
          ? localizeText(t, "설치 복구", "studio.community.install.repair")
          : installBlocked
            ? localizeText(t, "호환성 확인 필요", "studio.community.install.compatibilityCheck")
            : pricing.isPaid
              ? localizeText(t, "설치", "studio.community.install.paid")
              : localizeText(t, "무료 설치", "studio.community.install.free");

  useEffect(() => () => {
    cloudOperationGenerationRef.current += 1;
    publicActionGenerationRef.current += 1;
    publicActionControllerRef.current?.abort();
    publicActionControllerRef.current = null;
  }, [publicEvidenceKey]);

  useRecordFocusRestoreEffects({
    installFocusRestoreRef, installPending, cloudSyncPending, publicActionPending,
    installActionButtonRef, installState, refreshToken,
    cloudSyncFocusRestoreRef, cloudSyncSucceededRef, cloudSyncButtonRef,
    cloudSyncFocusOriginRef, cloudSyncIssue, assetFocusRestoreRef, assetActionButtonRef,
  });

  async function revalidateExactPublicRecord(
    action: PublicRevalidationAction,
    controller: AbortController,
    generation: number,
  ): Promise<CreatorMarketplaceResourceRecord | null> {
    let current: CreatorMarketplaceResourceRecord;
    try {
      current = await getCreatorMarketplaceResource(record.id, controller.signal);
    } catch (caught: unknown) {
      if (controller.signal.aborted || publicActionGenerationRef.current !== generation) return null;
      const { loadOfficialStarterMarketplaceRecordFallback } = await import("./assets/marketplace-deep-link-auto-apply");
      const starter = await loadOfficialStarterMarketplaceRecordFallback(record.id);
      if (starter && hasExactCreatorMarketplacePublicEvidence(record, starter)) {
        current = starter;
      } else {
        throw publicRevalidationError(record, action, caught);
      }
    }
    if (controller.signal.aborted || publicActionGenerationRef.current !== generation) return null;
    if (!hasExactCreatorMarketplacePublicEvidence(record, current)) {
      throw new PublicRevalidationError(frozenD1Text(
        "studio.frozenD1.community.revalidationEvidenceChanged",
        { name: record.name, action: publicRevalidationActionLabel(action) },
        "{name}의 현재 공개 릴리스 증거가 이 카드와 달라 {action} 중단했어요. 공개 목록을 새로고침한 뒤 정확한 최신 릴리스에서 다시 시도해 주세요."));
    }
    const entitlement = await verifyCommunityRecordActionQuote(current, { commerceConfig, ownedRelease, signal: controller.signal });
    if (controller.signal.aborted || publicActionGenerationRef.current !== generation) return null;
    if (!entitlement.allowed) throw new PublicRevalidationError(entitlement.message);
    return current;
  }

  async function synchronizeVerifiedLocalInstall(): Promise<string> {
    if (projection.status !== "installable") {
      throw new Error(frozenStatus2Text("studio.frozenStatus2.community.installEvidenceMissing", "설치 가능한 패키지 증거를 찾을 수 없어요."));
    }
    const synchronized = await synchronizeStudioCommunityMarketplaceInstalledPack(record, projection.pack);
    onCloudChanged?.();
    return synchronized.message;
  }

  const syncInstallFailed = (caught: unknown) => errorText(
    caught,
    frozenStatus2Text("studio.frozenStatus2.community.syncInstallFailed", "계정 라이브러리 설치 확인을 동기화하지 못했어요."),
  );

  const retryCloudConfirmation = () => runCloudConfirmationRetry({
    canRetry: projection.status === "installable" && cloudAuthenticated && !cloudSyncPending,
    cloudSyncButtonRef, cloudSyncFocusOriginRef, cloudSyncFocusRestoreRef, cloudSyncSucceededRef,
    cloudOperationGenerationRef, setCloudSyncPending, setCloudSyncIssue,
    verifyInstalled: async () => {
      if (projection.status !== "installable") return;
      const verifiedState = await inspectStudioCreatorPackInstallStateProduct(projection.pack, { storage });
      if (verifiedState !== "installed") {
        throw new Error(frozenStatus2Text("studio.frozenStatus2.community.installVerifyFailed", "현재 기기에서 이 정확한 패키지 설치를 확인할 수 없어요."));
      }
    },
    synchronizeVerifiedLocalInstall,
    recordName: record.name,
    onStatus,
    formatSyncIssue: syncInstallFailed,
    formatKeptSyncFailed: (issue) => frozenStatus2Text("studio.frozenStatus2.community.localKeptSyncFailed", { name: record.name, issue }, "{name} · 로컬 설치는 그대로 유지돼요. 계정 설치 확인 실패: {issue}"),
  });

  const handleInstall = () => runInstallPackAction({
    canRun: !pricing.requiresPurchase && projection.status === "installable" && !installPending && !cloudSyncPending && !publicActionControllerRef.current,
    installed, cloudAuthenticated, recordName: record.name,
    installActionButtonRef, installFocusRestoreRef, cloudOperationGenerationRef,
    publicActionGenerationRef, publicActionControllerRef, setPublicActionPending,
    setInstallPending, setCloudSyncPending, setCloudSyncIssue,
    revalidateExactPublicRecord: (controller, generation) => revalidateExactPublicRecord(
      "localInstall",
      controller,
      generation,
    ),
    executePackMutation: async (removing) => {
      if (projection.status !== "installable") throw new Error("not-installable");
      return removing
        ? uninstallStudioCreatorPackProduct(projection.pack, { storage })
        : installStudioCreatorPackProduct(projection.pack, { storage });
    },
    synchronizeVerifiedLocalInstall,
    onStatus,
    onInstallStateChanged,
    formatSyncIssue: syncInstallFailed,
    formatAltKeptSyncFailed: (message, issue) => frozenStatus2Text("studio.frozenStatus2.community.localKeptSyncFailedAlt", { name: record.name, message, issue }, "{name} · {message} 로컬 설치는 유지되지만 계정 동기화는 실패했어요: {issue}"),
    formatCaughtError: (caught) => (caught instanceof PublicRevalidationError ? caught.message : `${record.name} · ${errorText(caught, "로컬 설치를 끝내지 못했어요. 잠시 뒤 다시 설치해 주세요.")}`),
  });

  const handleUseAsset = () => runAssetInsertAction({
    selectedAsset: pricing.requiresPurchase ? null : selectedAsset, onUseAsset, publicActionPending, publicActionControllerRef,
    assetFocusRestoreRef, assetActionButtonRef, publicActionGenerationRef,
    setPublicActionPending,
    revalidateExactPublicRecord: (controller, generation) => revalidateExactPublicRecord(
      "assetInsert",
      controller,
      generation,
    ),
    createAssetRecord: createStudioMarketplaceImageRecord,
    onStatus,
    formatSuccessMessage: (asset) => tText(t, resolveJosa`${marketplaceImageAssetName(asset)}을(를) 현재 캔버스 위치에 넣었어요.`, "studio.community.useAsset.success", { resourceName: marketplaceImageAssetName(asset) }),
    formatRejectedMessage: (asset) => tText(t, resolveJosa`${marketplaceImageAssetName(asset)}을(를) 넣지 못했어요. 캔버스 잠금과 저장 상태를 확인해 주세요.`, "studio.community.useAsset.failed", { resourceName: marketplaceImageAssetName(asset) }),
    formatErrorMessage: (caught) => errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.assetInsertFailed", { name: record.name }, "{name} 소재 삽입을 완료하지 못했어요.")),
  });

  return (
    <CommunityRecordCardView
      t={t}
      record={record}
      refreshToken={refreshToken}
      title={<h3 className="text-xs font-bold text-fg">{record.name}</h3>}
      reportAction={<CreatorMarketplaceReportAction record={record} compact className="mt-2" />}
      cloudLibraryItem={cloudLibraryItem}
      ownedRelease={ownedRelease}
      commerceConfig={commerceConfig}
      onDelist={onDelist}
      onRelisted={onRelisted}
      cloudMembershipPending={cloudMembershipPending}
      cloudMembershipButtonRef={cloudMembershipButtonRef}
      onCloudMembershipChange={onCloudMembershipChange}
      compatibilityPending={compatibilityPending}
      pendingCompatibilityReason={pendingCompatibilityReason}
      assetProjection={assetProjection}
      projectionStatus={projection.status}
      projectionReason={projection.reason}
      selectedAsset={selectedAsset}
      onSelectAsset={setSelectedAssetId}
      onUseAssetEnabled={Boolean(onUseAsset)}
      assetActionButtonRef={assetActionButtonRef}
      onUseAsset={() => { void handleUseAsset(); }}
      installActionButtonRef={installActionButtonRef}
      onInstall={() => { void handleInstall(); }}
      bundled={bundled}
      installed={installed}
      installBlocked={installBlocked}
      installPending={installPending}
      cloudSyncPending={cloudSyncPending}
      publicActionPending={publicActionPending}
      installActionLabel={installActionLabel}
      cloudAuthenticated={cloudAuthenticated}
      cloudSyncIssue={cloudSyncIssue}
      cloudConfirmationNeeded={cloudConfirmationNeeded}
      cloudSyncButtonRef={cloudSyncButtonRef}
      onRetryCloudConfirmation={() => { void retryCloudConfirmation(); }}
      applyAction={<CommunityRecordApplyAction pack={projection.status === "installable" ? projection.pack : null} bundled={bundled} installed={installed} onStatus={onStatus} />}
    />
  );
}

export function ShareResourceForm({
  onPublished,
}: {
  readonly onPublished: (record: CreatorMarketplaceResourceRecord, successMessage: string) => void;
}) {
  const t = useT();
  const releaseVersionInputId = useId();
  const mountedRef = useRef(false);
  const submissionGenerationRef = useRef(0);
  const versionTouchedRef = useRef(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const { filterPresets, filterLoadError } = useShareFilterPresets(refreshToken);
  const [brushes, setBrushes] = useState<readonly StudioSavedBrush[]>([]);
  const [palettes, setPalettes] = useState<readonly StudioNamedPalette[]>([]);
  const [creativeLoadError, setCreativeLoadError] = useState<string | null>(null);

  const { ready: sessionReady, status: sessionStatus } = useSession();
  const isAuthenticated = sessionReady && sessionStatus === "authenticated";

  useEffect(() => {
    let active = true;
    const paletteRepository = getProductStudioPaletteSqliteRepository();
    async function loadCreativeLibraries(): Promise<void> {
      const errors: string[] = [];
      let storedBrushes: readonly StudioSavedBrush[] = [];
      let storedPalettes: readonly StudioNamedPalette[] = [];
      try {
        const brushProduct = await openProductBrushLibraryRepository();
        if (brushProduct.authority !== "sqlite") {
          throw new Error(frozenStatus2Text("studio.frozenStatus2.community.brushAuthorityUnavailable", "브러시 SQLite/OPFS 권위를 사용할 수 없어요."));
        }
        storedBrushes = await readAllBrushesFromRepository(brushProduct.repository);
      } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
      try {
        storedPalettes = await paletteRepository.list();
      } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
      if (active) { setBrushes(storedBrushes); setPalettes(storedPalettes); setCreativeLoadError(errors.length > 0 ? errors.join(" · ") : null); }
    }
    void loadCreativeLibraries();
    const reload = () => { void loadCreativeLibraries(); };
    const unsubscribe = paletteRepository.subscribe(reload);
    if (typeof window !== "undefined") window.addEventListener(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, reload);
    return () => { active = false; unsubscribe(); if (typeof window !== "undefined") window.removeEventListener(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, reload); };
  }, [refreshToken]);

  const candidates = listStudioCommunityShareCandidates({
    brushes,
    filters: filterPresets,
    palettes,
  });
  const candidateKey = (candidate: StudioCommunityShareCandidate) => `${candidate.kind}:${candidate.id}`;
  const [selectedCandidateKey, setSelectedCandidateKey] = useState(candidates[0] ? candidateKey(candidates[0]) : "");
  const [description, setDescription] = useState("");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [resourceVersion, setResourceVersion] = useState("1.0.0");
  const [license, setLicense] = useState<CreatorMarketplaceResourceLicense>("toonstudio-standard");
  const [attributionText, setAttributionText] = useState("");
  const [containsAi, setContainsAi] = useState(false);
  const [ownsRights, setOwnsRights] = useState(false);
  const [notMarketplaceDerivative, setNotMarketplaceDerivative] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [status, setStatus] = useState<{ message: string; error: boolean } | null>(null);
  const [ownedHeadRetryToken, setOwnedHeadRetryToken] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; submissionGenerationRef.current += 1; };
  }, []);

  const candidate = candidates.find((item) => candidateKey(item) === selectedCandidateKey) ?? candidates[0] ?? null;
  const candidateV2 = candidate ? studioCommunityShareCandidateIdentity({ id: candidate.id, kind: candidate.kind }) : null;
  const candidateLegacy = candidate ? studioCommunityShareCandidateLegacyIdentity({ id: candidate.id, kind: candidate.kind }) : null;
  const { ownedHead, ownedHeadStatus, ownedHeadError, resolvedIdentity } = useOwnedCandidateHead({
    candidatePackageId: isAuthenticated ? (candidateV2?.packageId ?? null) : null,
    candidateEntryId: isAuthenticated ? (candidateV2?.entryId ?? null) : null,
    candidateLegacyPackageId: isAuthenticated ? (candidateLegacy?.packageId ?? null) : null,
    candidateLegacyEntryId: isAuthenticated ? (candidateLegacy?.entryId ?? null) : null,
    ownedHeadRetryToken,
    versionTouchedRef,
    setResourceVersion,
    messages: {
      headConflict: frozenStatus2Text("studio.frozenStatus2.community.headConflict", "이 후보에 v2와 legacy package 이력이 모두 있어 안전한 후속 릴리스를 결정할 수 없어요. 두 패키지 이력을 확인해 주세요."),
      headLoadFailed: (caught) => errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.headLoadFailed", "현재 패키지 릴리스를 확인하지 못했어요.")),
    },
  });

  const attributionRequired = license === "cc-by-4.0" || license === "cc-by-nc-4.0";
  const normalizedResourceVersion = resourceVersion.trim();
  const resourceVersionValid = isCreatorMarketplaceSemver(normalizedResourceVersion);
  const ready = Boolean(candidate)
    && isAuthenticated
    && ownedHeadStatus === "ready"
    && resolvedIdentity !== null
    && !ownedHead?.hidden
    && resourceVersionValid
    && ownsRights
    && notMarketplaceDerivative
    && (!attributionRequired || attributionText.trim().length > 0)
    && !publishing;

  async function handlePublish(event: FormEvent) {
    event.preventDefault();
    if (!candidate || !resolvedIdentity || !ready) return;
    const submissionGeneration = submissionGenerationRef.current + 1;
    submissionGenerationRef.current = submissionGeneration;
    const canApplySubmissionResult = () => mountedRef.current && submissionGenerationRef.current === submissionGeneration;
    setPublishing(true);
    setStatus(null);
    try {
      const manifest = await createStudioCommunityPublishManifest(candidate, {
        resourceVersion: normalizedResourceVersion,
        description,
        releaseNotes,
        license,
        attributionText,
        containsAi,
        creatorOwnsRights: ownsRights,
        recognizableMarketplaceDerivative: !notMarketplaceDerivative,
        resolvedIdentity,
      });
      const published = await publishCreatorMarketplaceResource(manifest);
      if (!canApplySubmissionResult()) return;
      const successMessage = tText(t, '"{resourceName}"을(를) 마켓에 게시했어요.', "studio.community.share.publishSuccess", { resourceName: published.name });
      setStatus({ message: successMessage, error: false });
      onPublished(published, successMessage);
    } catch (caught) {
      if (!canApplySubmissionResult()) return;
      setStatus({ message: errorText(caught, t("studio.community.share.publishError")), error: true });
    } finally {
      if (canApplySubmissionResult()) setPublishing(false);
    }
  }

  return (
    <ShareResourceFormFields
      t={t}
      isAuthenticated={isAuthenticated}
      releaseVersionInputId={releaseVersionInputId}
      refreshToken={refreshToken}
      filterLoadError={filterLoadError}
      creativeLoadError={creativeLoadError}
      candidates={candidates}
      selectedCandidate={candidate}
      candidateKey={candidateKey}
      ownedHeadStatus={ownedHeadStatus}
      ownedHeadError={ownedHeadError}
      ownedHead={ownedHead}
      resourceVersion={resourceVersion}
      resourceVersionValid={resourceVersionValid}
      description={description}
      releaseNotes={releaseNotes}
      license={license}
      containsAi={containsAi}
      attributionRequired={attributionRequired}
      attributionText={attributionText}
      ownsRights={ownsRights}
      notMarketplaceDerivative={notMarketplaceDerivative}
      ready={ready}
      publishing={publishing}
      status={status}
      aiIncludedLabel={t("studio.community.share.aiIncludedLabel")}
      ownershipStatement={t("studio.community.share.ownershipStatement")}
      derivativeStatement={t("studio.community.share.derivativeStatement")}
      onSubmit={handlePublish}
      onSelectCandidate={(key) => { versionTouchedRef.current = false; setSelectedCandidateKey(key); setResourceVersion("1.0.0"); }}
      onRefreshCandidates={() => setRefreshToken((value) => value + 1)}
      onRetryOwnedHead={() => setOwnedHeadRetryToken((value) => value + 1)}
      onResourceVersionChange={(value) => { versionTouchedRef.current = true; setResourceVersion(value); }}
      onDescriptionChange={setDescription}
      onReleaseNotesChange={setReleaseNotes}
      onLicenseChange={setLicense}
      onContainsAiChange={setContainsAi}
      onAttributionTextChange={setAttributionText}
      onOwnsRightsChange={setOwnsRights}
      onNotDerivativeChange={setNotMarketplaceDerivative}
    />
  );
}

export function StudioCommunityMarketplacePanel({
  onUseAsset,
  initialOpen = false,
  initialView = "community",
}: {
  readonly onUseAsset?: (asset: StudioAsset) => boolean;
  readonly initialOpen?: boolean;
  readonly initialView?: StudioCommunityMarketplaceView;
}): ReactElement {
  const searchId = useId();
  const tabBaseId = useId();
  const [open, setOpen] = useState(initialOpen);
  const [view, setView] = useState<StudioCommunityMarketplaceView>(initialView);
  const [kind, setKind] = useState<CreatorMarketplaceResourceKind | "all">("all");
  const [queryDraft, setQueryDraft] = useState("");
  const [query, setQuery] = useState("");
  const [libraryView, setLibraryView] = useState<CreatorMarketplaceCloudLibraryView>("active");
  const [status, setStatus] = useState<{ message: string; error: boolean } | null>(null);
  const [compatibilityReloadToken, setCompatibilityReloadToken] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshToken, setRefreshToken] = useState(0);
  const commerceConfig = useStudioCommerceConfig(open);
  const marketplaceTabRefs = useRef<Partial<Record<StudioCommunityMarketplaceView, HTMLButtonElement | null>>>({});
  const t = useT();
  const reportRecordStatus = useCallback((message: string, statusError: boolean) => {
    setStatus({ message, error: statusError });
  }, []);
  const refreshInstallStates = useCallback(() => {
    setRefreshToken((value) => value + 1);
  }, []);

  const {
    records, libraryEntries, libraryMutationId, setLibraryMutationId,
    ownedReleaseById, setOwnedReleaseById, hasMore, loading, loadingMore, error,
    compatibilityContext, compatibilityIssue, libraryMutationControllerRef,
    libraryFocusRestoreRef, confirmedPublishedRecordRef, loadMore,
    transitionMarketplaceView, setLibraryViewButtonRef, setLibraryMembershipButtonRef,
  } = useMarketplaceBrowseController({
    open, view, libraryView, kind, query, reloadToken, compatibilityReloadToken, status, setView, setStatus,
    fetchers: {
      fetchOwnedHeads: listCreatorMarketplaceOwnedHeads,
      fetchCloudLibrary: (input, signal) => loadStudioCloudLibraryEntries(input, signal, listCreatorMarketplaceCloudLibrary, {
        evidenceMismatch: frozenStatus2Text("studio.frozenStatus2.community.evidenceMismatch", "계정 라이브러리와 공개 카탈로그의 패키지 증거가 일치하지 않아요."),
        releaseLoadFailed: (caught) => errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.releaseLoadFailed", "현재 공개 릴리스를 불러오지 못했어요.")),
      }),
      fetchPublicResources: listCreatorMarketplaceResources,
    },
    formatCompatibilityIssue: (context, caught) => {
      if (!context) return errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.compatCheckFailed", "기기 엔진 호환성을 확인하지 못했어요."));
      if (context.supportedEngines === null) return frozenStatus2Text("studio.frozenStatus2.community.compatMeasureFailedFull", "기기 엔진 측정을 완료하지 못해 설치 호환성을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
      if (context.unverifiedEngines.length > 0) {
        return context.supportedEngines.length > 0
          ? frozenStatus2Text("studio.frozenStatus2.community.compatMeasureFailedPartial", "일부 기기 엔진 측정을 완료하지 못했어요. 확인된 엔진용 자료는 계속 사용할 수 있고, 측정되지 않은 엔진이 필요한 자료만 설치를 보류해요.")
          : frozenStatus2Text("studio.frozenStatus2.community.compatMeasureFailedFull", "기기 엔진 측정을 완료하지 못해 설치 호환성을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
      }
      return null;
    },
    formatLoadError: (activeView, caught) => errorText(
      caught,
      activeView === "mine"
        ? t("studio.community.error.loadMine")
        : activeView === "library"
          ? frozenStatus2Text("studio.frozenStatus2.community.libraryLoadFailed", "계정 마켓 라이브러리를 불러오지 못했어요.")
          : t("studio.community.error.loadCommunity"),
    ),
    formatLoadMoreError: (caught) => errorText(caught, t("studio.community.error.loadMore")),
  });

  function handleMarketplaceTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentView: StudioCommunityMarketplaceView,
  ): void {
    const nextView = nextMarketplaceTabView(currentView, event.key);
    if (!nextView) return;
    event.preventDefault();
    transitionMarketplaceView(nextView);
    marketplaceTabRefs.current[nextView]?.focus();
  }

  async function delistOwnedRelease(release: CreatorMarketplaceOwnedRelease): Promise<boolean> {
    const record = release.resource;
    setStatus(null);
    try {
      await deleteCreatorMarketplaceResource(record.id);
      evictCachedMarketResource(record.id);
      setOwnedReleaseById((current) => ({ ...current, [record.id]: { ...release, delistedAt: new Date().toISOString() } }));
      setStatus({ message: frozenStatus2Text("studio.frozenStatus2.community.delisted", { name: record.name }, "\"{name}\"을(를) 마켓 목록에서 내렸어요. 카드와 비공개 릴리스 이력은 내 공유 목록에 유지돼요."), error: false });
      return true;
    } catch (caught) {
      setStatus({ message: errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.delistFailed", "공유 리소스를 마켓 목록에서 내리지 못했어요.")), error: true });
      return false;
    }
  }

  async function changeCloudLibraryMembership(
    item: CreatorMarketplaceCloudLibraryItem,
    trigger: HTMLButtonElement,
  ): Promise<void> {
    if (libraryMutationId) return;
    libraryFocusRestoreRef.current = document.activeElement === trigger ? { itemId: item.id, origin: trigger, target: "action" } : null;
    const archived = item.membership === "active";
    const controller = new AbortController();
    libraryMutationControllerRef.current?.abort();
    libraryMutationControllerRef.current = controller;
    setLibraryMutationId(item.id);
    setStatus(null);
    try {
      const receipt = await setCreatorMarketplaceCloudLibraryArchived(item.id, archived, controller.signal);
      if (controller.signal.aborted) return;
      if (receipt.libraryItemId !== item.id || receipt.logicalPackId !== item.logicalPackId) {
        throw new Error(frozenStatus2Text("studio.frozenStatus2.community.membershipEvidenceMismatch", "계정 라이브러리 변경 응답의 패키지 증거가 일치하지 않아요."));
      }
      setStatus({ message: receipt.changed ? (archived ? frozenStatus2Text("studio.frozenStatus2.community.archivedToLibrary", { name: item.name }, "\"{name}\"을(를) 계정 라이브러리에 보관했어요. 이 기기의 로컬 설치는 제거하지 않았어요.") : frozenStatus2Text("studio.frozenStatus2.community.restoredToActive", { name: item.name }, "\"{name}\"을(를) 계정 라이브러리의 활성 목록으로 복원했어요. 로컬 설치 상태는 별도로 유지돼요.")) : archived ? frozenStatus2Text("studio.frozenStatus2.community.alreadyArchived", { name: item.name }, "\"{name}\"은(는) 이미 계정 라이브러리에 보관되어 있어요.") : frozenStatus2Text("studio.frozenStatus2.community.alreadyActive", { name: item.name }, "\"{name}\"은(는) 이미 계정 라이브러리의 활성 목록에 있어요."), error: false });
      if (receipt.changed && libraryFocusRestoreRef.current) {
        libraryFocusRestoreRef.current = { ...libraryFocusRestoreRef.current, itemId: item.id, target: receipt.membership };
      }
      if (receipt.changed) {
        dispatchStudioMarketLibraryChanged(getAuthUserId());
        setReloadToken((value) => value + 1);
      }
    } catch (caught: unknown) {
      if (controller.signal.aborted) return;
      setStatus({ message: errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.membershipChangeFailed", "계정 라이브러리 보관 상태를 변경하지 못했어요.")), error: true });
    } finally {
      if (libraryMutationControllerRef.current === controller) {
        libraryMutationControllerRef.current = null;
        setLibraryMutationId(null);
      }
    }
  }

  function applyRelistReceipt(release: CreatorMarketplaceOwnedRelease, receipt: CreatorMarketplaceResourceRelistReceipt): void {
    evictCachedMarketResource(release.resource.id);
    setOwnedReleaseById((current) => ({ ...current, [release.resource.id]: { ...release, delistedAt: receipt.delistedAt } }));
    setStatus({ message: receipt.changed ? frozenStatus2Text("studio.frozenStatus2.community.relisted", { name: release.resource.name }, "\"{name}\"을(를) 다시 공개했어요.") : frozenStatus2Text("studio.frozenStatus2.community.alreadyPublic", { name: release.resource.name }, "\"{name}\"은(는) 이미 공개 중이에요."), error: false });
  }

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setQuery(queryDraft.trim());
  }

  return (
    <section aria-label={t("studio.community.panel.aria")} data-studio-community-marketplace className="mb-3 overflow-hidden rounded-lg border border-line bg-panel">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/community-market">
        <summary className={cx("flex min-h-12 cursor-pointer list-none items-center gap-2.5 px-3 py-2 [&::-webkit-details-marker]:hidden", FOCUS)}>
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-accent/25 bg-accent-soft text-accent">
            <UserRound size={17} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block text-xs text-fg">{t("studio.community.panel.label")}</strong>
            <span className="mt-0.5 block truncate text-xs text-fg-3">{t("studio.community.panel.subtitle")}</span>
          </span>
          <ChevronDown size={15} className="shrink-0 text-fg-3 transition-transform group-open/community-market:rotate-180" aria-hidden />
        </summary>
        {open ? (
          <div className="border-t border-line p-2.5">
            <div role="tablist" aria-label={t("studio.community.panel.tabAria")} className="grid grid-cols-4 gap-1">
              {([["community", t("studio.community.panel.tab.community")], ["library", "계정 보관함"], ["mine", t("studio.community.panel.tab.mine")], ["share", t("studio.community.panel.tab.share")]] as const).map(([id, label]) => (
                <button
                  ref={(button) => { marketplaceTabRefs.current[id] = button; }}
                  key={id}
                  id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-{v1}-tab"), { v0: String(tabBaseId), v1: String(id) })}
                  type="button" role="tab" aria-selected={view === id}
                  aria-controls={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-{v1}-panel"), { v0: String(tabBaseId), v1: String(id) })}
                  tabIndex={view === id ? 0 : -1}
                  onKeyDown={(event) => handleMarketplaceTabKeyDown(event, id)}
                  onClick={() => { transitionMarketplaceView(id); }}
                  className={cx("min-h-11 rounded-lg border px-2 text-xs font-bold", FOCUS, view === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}
                >{label}</button>
              ))}
            </div>
            {view === "share" ? (
              <div id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-share-panel"), { v0: String(tabBaseId) })} role="tabpanel" aria-labelledby={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-share-tab"), { v0: String(tabBaseId) })} className="mt-2">
                <ShareResourceForm onPublished={(published, successMessage) => { confirmedPublishedRecordRef.current = published; transitionMarketplaceView("mine", [published]); setStatus({ message: successMessage, error: false }); setReloadToken((value) => value + 1); }} />
              </div>
            ) : (
              <MarketplacePanelBrowseView
                t={t} tabBaseId={tabBaseId} searchId={searchId} view={view} libraryView={libraryView} queryDraft={queryDraft} kind={kind}
                loading={loading} loadingMore={loadingMore} hasMore={hasMore} error={error} libraryEntries={libraryEntries} records={records}
                compatibilityContext={compatibilityContext} compatibilityIssue={compatibilityIssue}
                setLibraryViewButtonRef={setLibraryViewButtonRef} onSelectLibraryView={setLibraryView}
                onQueryDraftChange={setQueryDraft} onClearSearch={() => { setQueryDraft(""); setQuery(""); }} onApplySearch={applySearch}
                onSelectKind={setKind} onReload={() => setReloadToken((value) => value + 1)}
                onRetryCompatibility={() => setCompatibilityReloadToken((value) => value + 1)} onLoadMore={() => { void loadMore(); }}
                renderLibraryEntry={(entry) => entry.record ? (
                  <CommunityRecordCard key={entry.item.id} record={entry.record} cloudLibraryItem={entry.item} commerceConfig={commerceConfig} compatibilityContext={compatibilityContext} onUseAsset={onUseAsset} refreshToken={refreshToken} onStatus={reportRecordStatus} onInstallStateChanged={refreshInstallStates} onCloudChanged={() => setReloadToken((value) => value + 1)} cloudMembershipPending={libraryMutationId === entry.item.id} cloudMembershipButtonRef={(button) => setLibraryMembershipButtonRef(entry.item.id, button)} onCloudMembershipChange={(item, trigger) => { void changeCloudLibraryMembership(item, trigger); }} />
                ) : (
                  <StudioCloudLibraryUnavailableCard key={entry.item.id} entry={entry} reason={unavailableCloudEntryReason(entry)} membershipPending={libraryMutationId === entry.item.id} membershipButtonRef={(button) => setLibraryMembershipButtonRef(entry.item.id, button)} onMembershipChange={(item, trigger) => { void changeCloudLibraryMembership(item, trigger); }} />
                )}
                renderRecord={(record) => (
                  <CommunityRecordCard key={record.id} record={record} commerceConfig={commerceConfig} compatibilityContext={compatibilityContext} onUseAsset={onUseAsset} ownedRelease={ownedReleaseById[record.id]} onDelist={ownedReleaseById[record.id] ? delistOwnedRelease : undefined} onRelisted={ownedReleaseById[record.id] ? applyRelistReceipt : undefined} refreshToken={refreshToken} onStatus={reportRecordStatus} onInstallStateChanged={refreshInstallStates} />
                )}
              />
            )}
            {status ? <p role={status.error ? "alert" : "status"} className={cx("mt-2 rounded-lg border px-2.5 py-2 text-xs leading-relaxed", status.error ? "border-bad/25 bg-bad/10 text-bad" : "border-good/25 bg-good/10 text-good")}>{status.message}</p> : null}
          </div>
        ) : null}
      </details>
    </section>
  );
}

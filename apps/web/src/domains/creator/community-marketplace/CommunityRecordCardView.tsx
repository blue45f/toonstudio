import {
  BadgeCheck,
  Box,
  Brush,
  Cloud,
  Cuboid,
  Filter,
  LayoutTemplate,
  LoaderCircle,
  Palette,
  UserRound,
} from "lucide-react";
import type { ReactNode, RefObject } from "react";

import {
  CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS,
  type CreatorMarketplaceCloudLibraryItem,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceRecord,
  CreatorMarketplaceResourceRelistReceipt,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import type { StudioMarketplaceImageAsset } from "../assets/marketplace-assets";
import {
  StudioOwnedLifecycleBadge,
  StudioOwnedPackageHistory,
  StudioOwnedReleaseLifecycleActions,
} from "../StudioCommunityMarketplaceLifecycle";
import {
  CONTROL,
  FOCUS,
  KIND_LABEL,
  KIND_LABEL_FALLBACK,
  LICENSE_LABEL,
  LICENSE_LABEL_FALLBACK,
  localizeText,
  marketplaceImageAssetName,
  PRIMARY,
  tText,
  type StudioCommunityT,
} from "./marketplace-constants";
import { resolveCommunityRecordPricing, type StudioCommerceConfig } from "./paid-resource-gate";

export interface CommunityRecordCardViewProps {
  readonly t: StudioCommunityT;
  readonly record: CreatorMarketplaceResourceRecord;
  readonly refreshToken: number;
  readonly title: ReactNode;
  readonly reportAction: ReactNode;
  readonly cloudLibraryItem?: CreatorMarketplaceCloudLibraryItem;
  readonly ownedRelease?: CreatorMarketplaceOwnedRelease;
  readonly commerceConfig?: StudioCommerceConfig | null;
  readonly onDelist?: (release: CreatorMarketplaceOwnedRelease) => Promise<boolean>;
  readonly onRelisted?: (
    release: CreatorMarketplaceOwnedRelease,
    receipt: CreatorMarketplaceResourceRelistReceipt,
  ) => void;
  readonly cloudMembershipPending: boolean;
  readonly cloudMembershipButtonRef?: (button: HTMLButtonElement | null) => void;
  readonly onCloudMembershipChange?: (
    item: CreatorMarketplaceCloudLibraryItem,
    trigger: HTMLButtonElement,
  ) => void;
  readonly compatibilityPending: boolean;
  readonly pendingCompatibilityReason: string;
  readonly assetProjection: {
    readonly assets: readonly StudioMarketplaceImageAsset[];
    readonly reason: string | null;
  };
  readonly projectionStatus: string;
  readonly projectionReason: string | null;
  readonly selectedAsset: StudioMarketplaceImageAsset | null;
  readonly onSelectAsset: (id: string) => void;
  readonly onUseAssetEnabled: boolean;
  readonly assetActionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly onUseAsset: () => void;
  readonly installActionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly onInstall: () => void;
  readonly bundled: boolean;
  readonly installed: boolean;
  readonly installBlocked: boolean;
  readonly installPending: boolean;
  readonly cloudSyncPending: boolean;
  readonly publicActionPending: "asset" | "install" | null;
  readonly installActionLabel: string;
  readonly cloudAuthenticated: boolean;
  readonly cloudSyncIssue: string | null;
  readonly cloudConfirmationNeeded: boolean;
  readonly cloudSyncButtonRef: RefObject<HTMLButtonElement | null>;
  readonly onRetryCloudConfirmation: () => void;
  readonly applyAction?: ReactNode;
}

export function CommunityRecordCardView({
  t,
  record,
  refreshToken,
  title,
  reportAction,
  cloudLibraryItem,
  ownedRelease,
  commerceConfig,
  onDelist,
  onRelisted,
  cloudMembershipPending,
  cloudMembershipButtonRef,
  onCloudMembershipChange,
  compatibilityPending,
  pendingCompatibilityReason,
  assetProjection,
  projectionStatus,
  projectionReason,
  selectedAsset,
  onSelectAsset,
  onUseAssetEnabled,
  assetActionButtonRef,
  onUseAsset,
  installActionButtonRef,
  onInstall,
  bundled,
  installed,
  installBlocked,
  installPending,
  cloudSyncPending,
  publicActionPending,
  installActionLabel,
  cloudAuthenticated,
  cloudSyncIssue,
  cloudConfirmationNeeded,
  cloudSyncButtonRef,
  onRetryCloudConfirmation,
  applyAction,
}: CommunityRecordCardViewProps) {
  const isConfirmableKind = CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS.some(
    (kind) => kind === record.kind,
  );
  const pricing = resolveCommunityRecordPricing(record, {
    ownedRelease,
    cloudLibraryItem,
    commerceConfig,
  });
  return (
    <article
      data-studio-community-resource={record.id}
      data-studio-community-refresh={refreshToken}
      className="rounded-lg border border-line bg-card p-2.5"
    >
      <div className="flex items-start gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-accent/25 bg-accent-soft text-accent">
          {record.kind === "asset" ? <BadgeCheck size={16} aria-hidden /> : null}
          {record.kind === "brush" ? <Brush size={16} aria-hidden /> : null}
          {record.kind === "filter" ? <Filter size={16} aria-hidden /> : null}
          {record.kind === "palette" ? <Palette size={16} aria-hidden /> : null}
          {record.kind === "template" ? <LayoutTemplate size={16} aria-hidden /> : null}
          {record.kind === "3d-preset" ? <Box size={16} aria-hidden /> : null}
          {record.kind === "3d-asset" ? <Cuboid size={16} aria-hidden /> : null}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            {title}
            <span
              className={cx(
                "rounded-full border px-1.5 py-0.5 text-xs font-bold",
                pricing.isPaid
                  ? "border-accent/35 bg-accent-soft text-accent"
                  : "border-good/30 bg-good/10 text-good",
              )}
            >
              {pricing.priceBadgeLabel ?? t("studio.community.record.free")}
            </span>
            <span className="rounded-full border border-line px-1.5 py-0.5 text-xs font-semibold text-fg-3">
              {localizeText(t, KIND_LABEL_FALLBACK[record.kind], KIND_LABEL[record.kind])}
            </span>
            {ownedRelease ? <StudioOwnedLifecycleBadge release={ownedRelease} /> : null}
            {record.containsAi ? (
              <span className="rounded-full border border-warn/30 bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn">
                {t("studio.community.tag.aiIncluded")}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-fg-3">
            <UserRound size={10} aria-hidden />
            {record.publisher.name} · v{record.resourceVersion}
          </p>
        </div>
      </div>
      {record.description ? (
        <p className="mt-2 text-xs leading-relaxed text-fg-2">{record.description}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        <span className="rounded-md border border-line bg-panel px-1.5 py-1 text-fg-2">
          {localizeText(t, LICENSE_LABEL_FALLBACK[record.license], LICENSE_LABEL[record.license])}
        </span>
        <span className="rounded-md border border-line bg-panel px-1.5 py-1 text-fg-3">
          {tText(t, "{count}개 항목", "studio.community.record.entryCount", { count: record.entries.length })}
        </span>
        {record.tags.slice(0, 3).map((tag) => (
          <span key={tag} className="rounded-md border border-line bg-panel px-1.5 py-1 text-fg-3">
            #{tag}
          </span>
        ))}
      </div>
      {cloudLibraryItem ? (
        <div className="mt-2 rounded-md border border-cool/25 bg-cool/10 px-2 py-1.5">
          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-fg-2">
            <Cloud size={12} className="mt-0.5 shrink-0 text-cool" aria-hidden />
            <span>
              {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리 ")}
              {cloudLibraryItem.membership === "active"
                ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "활성")
                : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "보관")}
              {cloudLibraryItem.confirmation.state === "confirmed"
                ? formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", " · Studio v{v0} 설치 확인 이력"), { v0: String(cloudLibraryItem.confirmation.resourceVersion) })
                : isConfirmableKind
                  ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", " · 확인된 Studio 설치 없음")
                  : " · Studio에서 바로 열기 가능"}
              {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", ". 이 기기의 설치 상태는 아래 로컬 버튼으로 따로 확인해요.")}
            </span>
          </p>
          {onCloudMembershipChange ? (
            <button
              ref={cloudMembershipButtonRef}
              type="button"
              disabled={cloudMembershipPending}
              onClick={(event) => onCloudMembershipChange(cloudLibraryItem, event.currentTarget)}
              className={cx(
                "mt-1.5 min-h-11 w-full rounded-md border border-cool/30 px-2 text-xs font-bold text-cool hover:bg-cool/10 disabled:cursor-not-allowed disabled:opacity-50",
                FOCUS,
              )}
            >
              {cloudMembershipPending
                ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 보관 상태 변경 중…")
                : cloudLibraryItem.membership === "active"
                  ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리에 보관")
                  : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리로 복원")}
            </button>
          ) : null}
        </div>
      ) : null}
      {record.attributionText ? (
        <p className="mt-2 rounded-md border border-line bg-panel px-2 py-1.5 text-xs leading-relaxed text-fg-3">
          {tText(t, "출처 표시: {value}", "studio.community.record.attribution", { value: record.attributionText })}
        </p>
      ) : null}
      {record.license === "cc-by-nc-4.0" ? (
        <p className="mt-2 rounded-md border border-warn/25 bg-warn/10 px-2 py-1.5 text-xs font-semibold text-warn">
          {t("studio.community.record.nonCommercialNotice")}
        </p>
      ) : null}
      {pricing.requiresPurchase ? (
        <a
          href={pricing.purchaseHref}
          data-community-paid-gate={record.id}
          className={cx("mt-2 inline-flex min-h-11 w-full items-center justify-center", PRIMARY, FOCUS)}
        >
          {pricing.purchaseActionLabel}
        </a>
      ) : compatibilityPending ? (
        <p role="status" className="mt-2 flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1.5 text-xs leading-relaxed text-fg-2">
          <LoaderCircle size={12} className="shrink-0 animate-spin" aria-hidden />
          {pendingCompatibilityReason}
        </p>
      ) : record.kind === "asset" && assetProjection.assets.length > 0 ? (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
          <select
            value={selectedAsset?.id ?? ""}
            onChange={(event) => onSelectAsset(event.target.value)}
            disabled={publicActionPending === "asset"}
            aria-label={tText(t, "{resourceName} 소재 선택", "studio.community.record.selectAssetAria", { resourceName: record.name })}
            className={CONTROL}
          >
            {assetProjection.assets.map((asset) => (
              <option key={asset.id} value={asset.id}>{marketplaceImageAssetName(asset)}</option>
            ))}
          </select>
          <button
            ref={assetActionButtonRef}
            type="button"
            onClick={onUseAsset}
            disabled={!onUseAssetEnabled || publicActionPending === "asset"}
            className={PRIMARY}
          >
            {publicActionPending === "asset"
              ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "공개 상태 확인 중…")
              : t("studio.community.record.addToCanvas")}
          </button>
        </div>
      ) : projectionStatus === "installable" ? (
        <button
          ref={installActionButtonRef}
          type="button"
          onClick={onInstall}
          disabled={bundled || installBlocked || installPending || cloudSyncPending || publicActionPending !== null}
          className={cx("mt-2 w-full", installed ? `${CONTROL} border-bad/30 text-bad hover:bg-bad/10` : PRIMARY)}
        >
          {publicActionPending === "install"
            ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "공개 상태 확인 중…")
            : installPending
              ? cloudSyncPending
                ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "로컬 설치 완료 · 계정 확인 중…")
                : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "로컬 SQL 확인 중…")
              : installActionLabel}
        </button>
      ) : (
        <p className="mt-2 rounded-md border border-warn/25 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-warn">
          {record.kind === "asset" ? assetProjection.reason : projectionReason}
        </p>
      )}
      {pricing.requiresPurchase ? null : applyAction}
      {projectionStatus === "installable" && installed && cloudAuthenticated && (cloudSyncIssue || cloudConfirmationNeeded) ? (
        <button
          ref={cloudSyncButtonRef}
          type="button"
          onClick={onRetryCloudConfirmation}
          disabled={cloudSyncPending || installPending}
          className={cx("mt-2 w-full", CONTROL)}
        >
          {cloudSyncPending ? (
            <LoaderCircle size={13} className="mr-1 inline animate-spin" aria-hidden />
          ) : (
            <Cloud size={13} className="mr-1 inline" aria-hidden />
          )}
          {cloudSyncPending
            ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 설치 확인 중…")
            : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 설치 확인 다시 동기화")}
        </button>
      ) : null}
      {cloudSyncIssue ? (
        <p role="alert" className="mt-2 rounded-md border border-warn/25 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-warn">
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "로컬 설치는 그대로 남아 있어요. 계정 동기화만 다시 시도하세요: ")}{cloudSyncIssue}
        </p>
      ) : null}
      {reportAction}
      {ownedRelease && onDelist && onRelisted ? (
        <>
          <StudioOwnedReleaseLifecycleActions release={ownedRelease} onDelist={onDelist} onRelisted={onRelisted} />
          <StudioOwnedPackageHistory head={ownedRelease} />
        </>
      ) : null}
    </article>
  );
}

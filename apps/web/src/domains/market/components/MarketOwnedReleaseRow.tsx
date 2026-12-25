import {
  ArrowUpRight,
  Edit,
  Eye,
  EyeOff,
  History,
  LoaderCircle,
  Palette,
} from "lucide-react";

import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { formatMarketByteSize, marketKindMeta, marketLicenseMeta } from "../models/market-kind";

import { MarketplaceAuthoringInstallAction } from "./MarketplaceAuthoringInstallAction";
import { MarketResourceCover } from "./MarketResourceCover";

import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { LoadingState } from "@/shared/components/LoadingState";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface OwnedReleaseStatusView {
  readonly label: string;
  readonly className: string;
  readonly detail: string;
}

function OwnedStudioLink({ record }: { readonly record: CreatorMarketplaceResourceRecord }) {
  const t = useBilingual("MarketOwnedResourcesPage");
  const handoff = useMarketStudioHandoff(record, "no-verified-receipt", {
    returnTo: "/market/manage",
  });
  return (
    <Link href={handoff.href} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>
      <Palette className="size-3.5" aria-hidden="true" />
      {t("스튜디오", "Studio")}
    </Link>
  );
}

export interface MarketOwnedReleaseRowProps {
  readonly item: CreatorMarketplaceOwnedRelease;
  readonly index: number;
  readonly state: OwnedReleaseStatusView;
  readonly selected: boolean;
  readonly bulkBusy: boolean;
  readonly pendingId: string | null;
  readonly bulkPending: string | null;
  readonly historyOpen: boolean;
  readonly historyLoading: boolean;
  readonly historyItems: readonly CreatorMarketplaceOwnedRelease[];
  readonly historyHasMore?: boolean;
  readonly historyLoadingMore?: boolean;
  readonly onToggleSelected: (id: string) => void;
  readonly onOpenPreview: (record: CreatorMarketplaceResourceRecord) => void;
  readonly onOpenReleaseModal: (record: CreatorMarketplaceResourceRecord) => void;
  readonly onToggleHistory: (packageId: string) => void;
  readonly onLoadMoreHistory?: (packageId: string) => void;
  readonly onToggleListing: (item: CreatorMarketplaceOwnedRelease) => void;
}

export function MarketOwnedReleaseRow({
  item,
  index,
  state,
  selected,
  bulkBusy,
  pendingId,
  bulkPending,
  historyOpen,
  historyLoading,
  historyItems,
  historyHasMore = false,
  historyLoadingMore = false,
  onToggleSelected,
  onOpenPreview,
  onOpenReleaseModal,
  onToggleHistory,
  onLoadMoreHistory,
  onToggleListing,
}: MarketOwnedReleaseRowProps) {
  const t = useBilingual("MarketOwnedResourcesPage");
  const record = item.resource;
  const kind = marketKindMeta(record.kind);
  const license = marketLicenseMeta(record.license);
  const moderated = item.packageModeration.state === "hidden";
  const publiclyAvailable = !moderated && item.delistedAt === null;

  return (
    <li key={record.id} {...introItemProps(index)} className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <label
            className={cn(
              "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg",
              moderated || bulkBusy ? "cursor-not-allowed" : "cursor-pointer hover:bg-raised",
            )}
          >
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-accent"
              checked={selected}
              disabled={moderated || bulkBusy}
              onChange={() => onToggleSelected(record.id)}
              aria-label={t(`${record.name} 선택`, `Select ${record.name}`)}
              title={moderated ? t("관리자 숨김 상태는 제작자가 변경할 수 없어요.", "A hidden-by-admin state cannot be changed by the creator.") : undefined}
            />
          </label>
          <span className="relative size-11 shrink-0 overflow-hidden rounded-xl" aria-hidden="true">
            <MarketResourceCover record={record} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-bold text-fg">{record.name}</h2>
              <span className="numeral tnum rounded bg-accent/15 px-1.5 py-0.5 text-xs font-bold text-accent">
                v{record.resourceVersion}
              </span>
              <span className={cn("rounded px-1.5 py-0.5 text-xs font-bold", state.className)}>
                {state.label}
              </span>
            </div>
            <p className="mt-1 line-clamp-1 text-xs text-fg-3">
              {record.description || t("설명 없음", "No description")}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-3">
              <span>{kind.label}</span>
              <span>{license.label}</span>
              <span>{t(`${record.entries.length}개 항목`, `${record.entries.length} entries`)}</span>
              <span>{t(`명세 ${formatMarketByteSize(record.manifestByteSize)}`, `manifest ${formatMarketByteSize(record.manifestByteSize)}`)}</span>
              <span>{state.detail}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPreview(record)}
            aria-label={t(`미리보기 · ${record.name}`, `Preview · ${record.name}`)}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            {t("미리보기", "Preview")}
          </button>
          <button
            type="button"
            disabled={moderated || bulkBusy}
            onClick={() => onOpenReleaseModal(record)}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
          >
            <Edit className="size-3.5" aria-hidden="true" />
            {t("새 버전 배포", "New release")}
          </button>
          <button
            type="button"
            aria-expanded={historyOpen}
            onClick={() => onToggleHistory(record.packageId)}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
          >
            <History className="size-3.5" aria-hidden="true" />
            {t("릴리스 이력", "History")}
          </button>
          <button
            type="button"
            disabled={moderated || pendingId !== null || bulkPending !== null}
            onClick={() => onToggleListing(item)}
            title={moderated ? t("관리자 숨김 상태는 제작자가 변경할 수 없어요.", "A hidden-by-admin state cannot be changed by the creator.") : undefined}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
          >
            {pendingId === record.id ? (
              <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : item.delistedAt ? (
              <Eye className="size-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="size-3.5" aria-hidden="true" />
            )}
            {item.delistedAt ? t("재공개", "Relist") : t("공개 목록에서 내리기", "Remove from public list")}
          </button>

          {publiclyAvailable ? (
            <>
              <Link href={`/market/resource/${encodeURIComponent(record.id)}`} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>
                {t("상세", "Details")}
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
              <OwnedStudioLink record={record} />
            </>
          ) : null}
        </div>
      </div>

      {historyOpen ? (
        <div className="rounded-xl border border-line bg-panel/70 px-3.5 py-2.5 text-xs">
          {historyLoading ? (
            <LoadingState variant="rows" rowCount={2} label={t("버전 이력을 불러오는 중…", "Loading release history…")} />
          ) : (
            <>
              <ul className="space-y-1.5">
                {historyItems.map((rel) => (
                  <li key={rel.resource.id} className="flex flex-wrap items-center justify-between gap-2 text-fg-2">
                    <span className="font-mono font-bold text-fg">
                      #{rel.releaseOrdinal} · v{rel.resource.resourceVersion}
                    </span>
                    <span className="truncate text-fg-3">{rel.resource.name}</span>
                    <span className="text-xs text-fg-3">
                      {rel.delistedAt ? t("비공개", "Unlisted") : t("기록 유지", "Recorded")} · {rel.resource.createdAt.slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
              {historyHasMore && onLoadMoreHistory ? (
                <button
                  type="button"
                  disabled={historyLoadingMore}
                  onClick={() => onLoadMoreHistory(record.packageId)}
                  className={buttonClass({ variant: "outline", size: "sm", className: "mt-2.5 min-h-11 gap-1.5 [word-break:keep-all]" })}
                >
                  {historyLoadingMore ? (
                    <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  ) : null}
                  {historyLoadingMore
                    ? t("이전 버전 불러오는 중…", "Loading older versions…")
                    : t("이전 버전 더 보기", "Load older versions")}
                </button>
              ) : null}
            </>
          )}
          {publiclyAvailable ? (
            <MarketplaceAuthoringInstallAction record={record} className="mt-3" />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

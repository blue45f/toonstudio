import type { CommerceOrderPublicEntry } from "@toonstudio/contracts/commerce";
import { ArrowUpRight, Eye, ReceiptText, RotateCcw } from "lucide-react";

import { useMarketDeviceInstall } from "../hooks/use-market-device-install";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { marketKindMeta } from "../models/market-kind";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

function ResolvedOrderStudioApplyLink({
  record,
}: {
  readonly record: CreatorMarketplaceResourceRecord;
}) {
  const deviceInstall = useMarketDeviceInstall(record);
  const studioHandoff = useMarketStudioHandoff(record, deviceInstall.state, {
    returnTo: "/market/orders",
  });
  return (
    <Link
      href={studioHandoff.href}
      className={buttonClass({
        variant: "solid",
        size: "sm",
        className: "min-h-11 gap-1 text-xs [word-break:keep-all]",
      })}
    >
      {studioHandoff.actionLabel}
    </Link>
  );
}

function FallbackOrderStudioApplyLink({
  resourceId,
}: {
  readonly resourceId: string;
}) {
  const t = useBilingual("MarketOrdersPage");
  const studioHandoff = useMarketStudioHandoff(
    {
      id: resourceId,
      kind: "asset",
      resourceVersion: "1.0.0",
    },
    "no-verified-receipt",
    { returnTo: "/market/orders" },
  );
  return (
    <Link
      href={studioHandoff.href}
      className={buttonClass({
        variant: "solid",
        size: "sm",
        className: "min-h-11 gap-1 text-xs [word-break:keep-all]",
      })}
    >
      {t("스튜디오에서 적용", "Apply in Studio")}
    </Link>
  );
}

export function MarketOrderResourceBadge({
  record,
}: {
  readonly record: CreatorMarketplaceResourceRecord | null;
}) {
  if (!record) return null;
  const kind = marketKindMeta(record.kind);
  return (
    <span className="inline-flex items-center rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">
      {kind.label} · v{record.resourceVersion}
    </span>
  );
}

export function MarketOrderResourceActions({
  order,
  resourceId,
  record,
  canApplyToStudio,
  onQuickPreview,
  onOpenReceipt,
  onRequestCancel,
}: {
  readonly order: CommerceOrderPublicEntry;
  readonly resourceId: string | null;
  readonly record: CreatorMarketplaceResourceRecord | null;
  readonly canApplyToStudio: boolean;
  readonly onQuickPreview: (record: CreatorMarketplaceResourceRecord) => void;
  readonly onOpenReceipt: (order: CommerceOrderPublicEntry) => void;
  readonly onRequestCancel: (order: CommerceOrderPublicEntry) => void;
}) {
  const t = useBilingual("MarketOrdersPage");
  const canSelfCancel = order.status === "DONE" && order.cancelable === true;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canApplyToStudio && record ? (
        <ResolvedOrderStudioApplyLink record={record} />
      ) : canApplyToStudio && resourceId ? (
        <FallbackOrderStudioApplyLink resourceId={resourceId} />
      ) : null}
      {record ? (
        <button
          type="button"
          onClick={() => onQuickPreview(record)}
          aria-label={t(`미리보기 · ${record.name}`, `Preview · ${record.name}`)}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 gap-1 text-xs [word-break:keep-all]",
          })}
        >
          <Eye className="size-3.5" aria-hidden="true" />
          {t("미리보기", "Preview")}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => onOpenReceipt(order)}
        aria-label={t(`영수증 보기 · ${order.productName}`, `View receipt · ${order.productName}`)}
        className={buttonClass({
          variant: "outline",
          size: "sm",
          className: "min-h-11 gap-1 text-xs [word-break:keep-all]",
        })}
      >
        <ReceiptText className="size-3.5" aria-hidden="true" />
        {t("영수증 보기", "View receipt")}
      </button>
      {canSelfCancel ? (
        <button
          type="button"
          onClick={() => onRequestCancel(order)}
          aria-label={t(`결제 취소 · ${order.productName}`, `Cancel order · ${order.productName}`)}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 gap-1 border-bad/40 text-xs text-bad hover:bg-bad/10 [word-break:keep-all]",
          })}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {t("결제 취소", "Cancel order")}
        </button>
      ) : null}
      {resourceId ? (
        <Link
          href={`/market/resource/${encodeURIComponent(resourceId)}`}
          className={buttonClass({
            variant: "ghost",
            size: "sm",
            className: "min-h-11 gap-1 text-xs [word-break:keep-all]",
          })}
        >
          {t("소재 상세", "Asset details")}
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

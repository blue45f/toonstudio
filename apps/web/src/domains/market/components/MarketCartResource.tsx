import { LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { getMarketplaceCommerceQuote } from "../commerce-api";
import { getMarketCartOwnerKey } from "../hooks/use-market-cart";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { resolveCurrentMarketAcquisitionRecord } from "../models/market-acquisition-target";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import { isMarketQuoteForRecord, isNativePurchaseUnavailable, nativePurchaseUnavailableMessage } from "../models/market-quote";
import { MarketAcquisitionModal } from "./MarketAcquisitionModal";
import { MarketResourceCover } from "./MarketResourceCover";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

export interface MarketCartRowQuote {
  readonly resourceId: string;
  readonly record: CreatorMarketplaceResourceRecord;
  readonly amount: number;
  readonly checkoutRequired: boolean;
  readonly alreadyEntitled: boolean;
}

interface MarketCartResourceProps {
  readonly resourceId: string;
  readonly ownerKey: string;
  readonly onRemove: (resourceId: string) => void;
  readonly onQuoteChange?: (resourceId: string, state: MarketCartRowQuote | null) => void;
}

interface PreparationIdentity {
  readonly ownerKey: string;
  readonly source: CreatorMarketplaceResourceRecord;
  readonly attempt: number;
}

type Preparation = PreparationIdentity & (
  | { readonly status: "error" }
  | {
    readonly status: "ready";
    readonly record: CreatorMarketplaceResourceRecord;
    readonly quote: MarketplaceCommerceQuote;
    readonly updated: boolean;
  }
);

function CartAcquisition({ record, onClose, onAcquired }: {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly onClose: () => void;
  readonly onAcquired: () => void;
}) {
  const studioHandoff = useMarketStudioHandoff(record);
  return <MarketAcquisitionModal open record={record} studioHandoff={studioHandoff} onClose={onClose} onAcquiredSuccess={onAcquired} />;
}

/** 각 행은 조회만 수행한다. 획득과 결제는 기존 단일 소재 흐름에서 다시 검증한다. */
export function MarketCartResource({ resourceId, ownerKey, onRemove, onQuoteChange }: MarketCartResourceProps) {
  const bt = useBilingual("MarketCartResource");
  const detail = useMarketResourceDetail(resourceId);
  const [attempt, setAttempt] = useState(0);
  const [preparation, setPreparation] = useState<Preparation | null>(null);
  const [acquisitionOpen, setAcquisitionOpen] = useState(false);
  const source = detail.record;
  const current = preparation?.ownerKey === ownerKey
    && preparation.source === source && preparation.attempt === attempt
    ? preparation : null;
  const ready = !detail.loading && !detail.staleSavedAt && !detail.error && !detail.notFound
    && current?.status === "ready" ? current : null;
  const record = ready?.record ?? source;
  const availableOwner = getMarketCartOwnerKey() === ownerKey;

  useEffect(() => {
    if (!source || detail.loading || detail.staleSavedAt || detail.error || detail.notFound
      || getMarketCartOwnerKey() !== ownerKey) return;
    const controller = new AbortController();
    const active = () => !controller.signal.aborted && getMarketCartOwnerKey() === ownerKey;
    void resolveCurrentMarketAcquisitionRecord(source, { signal: controller.signal })
      .then(async (resolved) => {
        if (!active()) return;
        const quote = await getMarketplaceCommerceQuote(resolved.record.id, controller.signal);
        if (!active()) return;
        if (!isMarketQuoteForRecord(quote, resolved.record)) throw new Error("Invalid marketplace quote");
        setPreparation({ ownerKey, source, attempt, status: "ready", record: resolved.record, quote, updated: resolved.redirectedToCurrentHead });
      })
      .catch(() => {
        if (active()) setPreparation({ ownerKey, source, attempt, status: "error" });
      });
    return () => { controller.abort(); };
  }, [attempt, detail.error, detail.loading, detail.notFound, detail.staleSavedAt, ownerKey, source]);

  useEffect(() => {
    if (!onQuoteChange) return;
    if (!ready || !availableOwner) {
      onQuoteChange(resourceId, null);
      return;
    }
    onQuoteChange(resourceId, {
      resourceId,
      record: ready.record,
      amount: ready.quote.amount,
      checkoutRequired: ready.quote.checkoutRequired,
      alreadyEntitled: ready.quote.alreadyEntitled,
    });
  }, [availableOwner, onQuoteChange, ready, resourceId]);

  useEffect(() => {
    if (!onQuoteChange) return undefined;
    return () => { onQuoteChange(resourceId, null); };
  }, [onQuoteChange, resourceId]);

  if (!availableOwner) return null;

  const failed = Boolean(detail.notFound || detail.error || detail.staleSavedAt || current?.status === "error");
  const checking = !ready && !failed;
  const name = record?.name ?? bt("소재 정보를 불러오지 못했어요", "Material information is unavailable");
  const controlClass = buttonClass({ variant: "solid", size: "sm", className: "min-h-11 w-full whitespace-normal [word-break:keep-all]" });
  const retry = () => {
    setAcquisitionOpen(false);
    setAttempt((value) => value + 1);
    detail.reload();
  };

  return (
    <article className="rounded-xl border border-line bg-card p-4 [word-break:keep-all]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {record ? <div className="relative aspect-square w-20 min-w-0 shrink-0 overflow-hidden rounded-lg border border-line"><MarketResourceCover record={record} /></div> : null}
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-sm font-bold text-fg">
            {record ? <Link href={`/market/resource/${encodeURIComponent(record.id)}`} className="inline-flex min-h-11 min-w-11 max-w-full items-center break-words hover:text-accent">{name}</Link> : name}
          </h2>
          {record ? <p className="mt-1 text-xs leading-5 text-fg-2">{record.publisher.name} · {marketKindMeta(record.kind).label} · v{record.resourceVersion}</p> : null}
          {record ? <p className="mt-1 text-xs leading-5 text-fg-3">{marketLicenseMeta(record.license).label}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => { if (getMarketCartOwnerKey() === ownerKey) onRemove(resourceId); }}
          aria-label={bt(`${name} 장바구니에서 제거`, `Remove ${name} from cart`)}
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 shrink-0 gap-1.5" })}
        >
          <Trash2 className="size-4" aria-hidden="true" />{bt("제거", "Remove")}
        </button>
      </div>

      {checking ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-fg-2"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{bt("현재 공개 버전과 가격을 확인하는 중…", "Checking the current release and price…")}</p> : null}
      {failed ? (
        <div role="alert" className="mt-4 rounded-lg border border-warn/30 bg-panel p-3 text-sm text-fg-2">
          <p>{detail.notFound
            ? bt("현재 공개되지 않은 소재예요. 담아 둔 항목은 유지됩니다.", "This material is not currently listed. It remains in your cart.")
            : bt("현재 가격과 이용 가능 여부를 확인하지 못했어요. 다시 확인한 뒤 진행해 주세요.", "The current price and availability could not be verified. Check again before continuing.")}</p>
          <button type="button" onClick={retry} className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11 gap-1.5" })}><RefreshCw className="size-4" aria-hidden="true" />{bt("다시 확인", "Check again")}</button>
        </div>
      ) : null}

      {ready ? (
        <div className="mt-4 space-y-3">
          {ready.updated ? <p className="text-xs leading-5 text-fg-2">{bt(`현재 공개 버전 v${ready.record.resourceVersion}으로 진행합니다. 받기 전에 최신 이용 조건을 확인해 주세요.`, `Continue with the current release, v${ready.record.resourceVersion}. Review its current terms before acquiring it.`)}</p> : null}
          <p className="text-base font-bold text-fg tabular-nums">
            {ready.quote.alreadyEntitled
              ? bt("추가 결제 없음", "No additional payment")
              : ready.quote.amount === 0
                ? bt("무료", "Free")
                : new Intl.NumberFormat("ko-KR", { style: "currency", currency: "KRW", maximumFractionDigits: 0 }).format(ready.quote.amount)}
          </p>
          {ownerKey === "guest" ? (
            <button type="button" className={controlClass} onClick={() => { if (getMarketCartOwnerKey() === ownerKey) requestAuthModalOpen({ reason: "protected-action", source: "market-cart", mode: "login" }); }}>{bt("로그인하고 진행", "Sign in to continue")}</button>
          ) : ready.quote.checkoutRequired ? (
            ready.quote.checkoutEnabled ? (
              <Link href={`/market/checkout/${encodeURIComponent(ready.record.id)}`} className={controlClass} onClick={(event) => { if (getMarketCartOwnerKey() !== ownerKey) event.preventDefault(); }}>{bt("이 소재 결제하기", "Checkout this material")}</Link>
            ) : <p role="status" className="rounded-lg border border-line bg-panel p-3 text-sm text-fg-2">{isNativePurchaseUnavailable(ready.quote) ? nativePurchaseUnavailableMessage(bt) : bt("현재 이 소재의 결제를 진행할 수 없어요. 잠시 후 다시 확인해 주세요.", "Checkout is currently unavailable for this material. Try again later.")}</p>
          ) : (
            <button type="button" className={controlClass} onClick={() => { if (getMarketCartOwnerKey() === ownerKey) setAcquisitionOpen(true); }}>{ready.quote.alreadyEntitled ? bt("내 소재에 추가하고 Studio 열기", "Add to My assets and open Studio") : bt("무료로 받고 Studio 열기", "Acquire for free and open Studio")}</button>
          )}
          <p className="text-xs leading-5 text-fg-3">{bt("이 소재만 개별 진행합니다. 최종 가격과 이용 조건은 다음 화면에서 확인하세요.", "Continue with this material individually. Review the final price and terms on the next screen.")}</p>
        </div>
      ) : null}
      {acquisitionOpen && ready && ownerKey !== "guest" ? (
        <CartAcquisition
          record={ready.record}
          onClose={() => setAcquisitionOpen(false)}
          onAcquired={() => { if (getMarketCartOwnerKey() === ownerKey) onRemove(resourceId); }}
        />
      ) : null}
    </article>
  );
}

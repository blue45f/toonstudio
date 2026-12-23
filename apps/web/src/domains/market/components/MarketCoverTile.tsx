import { MarketResourceCover } from "./MarketResourceCover";
import { useMarketCardPrice } from "./use-market-card-price";
import "./market-cover-tile.css";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

export interface MarketCoverTileProps {
  readonly record: CreatorMarketplaceResourceRecord;
  /** 돌아올 목록 주소. */
  readonly returnTo?: string;
}

/** 그림과 이름·가격이 있는 소재 한 칸. 자세한 것과 찜하기는 누른 뒤에 있다. */
export function MarketCoverTile({ record, returnTo }: MarketCoverTileProps) {
  const t = useBilingual("MarketCoverTile");
  const price = useMarketCardPrice(record);
  return (
    <Link
      {...{ href: `/market/resource/${encodeURIComponent(record.id)}`, ...(returnTo ? { state: { marketReturnTo: returnTo } } : {}) }}
      className="market-cover-tile"
      aria-label={t(`${record.name} · ${price.label} 상세 보기`, `View ${record.name} · ${price.label}`)}
    >
      <span className="market-cover-tile__art" aria-hidden="true"><MarketResourceCover record={record} /></span>
      <span className="market-cover-tile__name">{record.name}</span>
      <span className="market-cover-tile__price" data-market-price={price.kind}>{price.label}</span>
    </Link>
  );
}

export function MarketCoverGrid({ children, label }: { readonly children: ReactNode; readonly label?: string }) {
  return <ul className="market-cover-grid" {...(label ? { "aria-label": label } : {})}>{children}</ul>;
}

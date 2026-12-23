import { formatMarketPriceKrw } from "../models/market-price";

import { MarketResourceCover } from "./MarketResourceCover";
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

/** 그림과 이름만 있는 소재 한 칸. 자세한 것과 찜하기는 누른 뒤에 있다. */
export function MarketCoverTile({ record, returnTo }: MarketCoverTileProps) {
  const t = useBilingual("MarketCoverTile");
  const price = record.catalog?.priceKrw;
  return (
    <Link
      {...{ href: `/market/resource/${encodeURIComponent(record.id)}`, ...(returnTo ? { state: { marketReturnTo: returnTo } } : {}) }}
      className="market-cover-tile"
      aria-label={t(`${record.name} 상세 보기`, `View ${record.name}`)}
    >
      <span className="market-cover-tile__art" aria-hidden="true"><MarketResourceCover record={record} /></span>
      <span className="market-cover-tile__name" aria-hidden="true">{record.name}</span>
      {price ? <span className="market-cover-tile__price" aria-hidden="true">{t(formatMarketPriceKrw(price), `KRW ${price.toLocaleString("en-US")}`)}</span> : null}
    </Link>
  );
}

export function MarketCoverGrid({ children, label }: { readonly children: ReactNode; readonly label?: string }) {
  return <ul className="market-cover-grid" {...(label ? { "aria-label": label } : {})}>{children}</ul>;
}

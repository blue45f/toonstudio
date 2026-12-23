import { ChartColumn, Coins, PackageCheck, PackagePlus, Store, type LucideIcon } from "lucide-react";

import { SELLER_CENTER_TABS, type SellerCenterTabId } from "../models/market-seller-center";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";

const PLACE_ICONS: Readonly<Record<SellerCenterTabId, LucideIcon>> = {
  center: Store,
  register: PackagePlus,
  packages: PackageCheck,
};

/** 판매자 센터·소재 등록·패키지 관리 세 화면의 더보기에 같은 순서로 두는 판매 이동 항목. */
export function marketSellerMoreItems(
  t: (ko: string, en: string) => string,
  current: SellerCenterTabId,
): readonly MoreItem[] {
  return [
    ...SELLER_CENTER_TABS.map((tab): MoreItem => ({
      id: tab.id,
      label: t(...tab.label),
      icon: PLACE_ICONS[tab.id],
      to: tab.href,
      active: tab.id === current,
    })),
    { label: t("수익·정산", "Revenue"), icon: ChartColumn, to: "/creator/revenue" },
    { label: t("포인트 지갑", "Points wallet"), icon: Coins, to: "/asset-points" },
  ];
}

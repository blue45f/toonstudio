/**
 * 창작자 수익·멤버십·선공개·구독 화면을 오가는 이름표 하나.
 * 지금 화면 이름이 보이고, 누르면 나머지가 열린다. 그림 머리의 왼쪽 위(corner)에 둔다.
 */
import { CalendarClock, ChartColumn, Coins, Crown, HeartHandshake, Store, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type CreatorMonetizationRoute =
  | "/creator/revenue"
  | "/creator/membership"
  | "/creator/early-access"
  | "/memberships";

const PLACES: ReadonlyArray<{
  readonly href: string;
  readonly label: readonly [string, string];
  readonly icon: LucideIcon;
}> = [
  { href: "/creator/revenue", label: ["수익·정산", "Revenue"], icon: ChartColumn },
  { href: "/creator/membership", label: ["후원 등급", "Tiers"], icon: Crown },
  { href: "/creator/early-access", label: ["선공개", "Early access"], icon: CalendarClock },
  { href: "/memberships", label: ["내 구독", "Subscriptions"], icon: HeartHandshake },
  { href: "/market/seller", label: ["판매자 센터", "Seller center"], icon: Store },
  { href: "/asset-points", label: ["포인트 지갑", "Points wallet"], icon: Coins },
  { href: "/studio/growth", label: ["그로스 랩", "Growth lab"], icon: TrendingUp },
];

export interface CreatorMonetizationNavProps {
  readonly current: CreatorMonetizationRoute;
  readonly className?: string;
}

export function CreatorMonetizationNav({ current, className }: CreatorMonetizationNavProps) {
  const bt = useBilingual("CreatorMonetizationNav");
  return (
    <SceneSwitch
      label={bt("수익·멤버십", "Earnings")}
      className={className}
      items={PLACES.map((place) => ({
        id: place.href,
        label: bt(...place.label),
        icon: place.icon,
        to: place.href,
        active: place.href === current,
      }))}
    />
  );
}

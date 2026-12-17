import { Layers, Scale, Sparkles, Wrench, type LucideIcon } from "lucide-react";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { usePathname } from "@/shared/navigation/navigation";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AboutSectionNav", ko, en);

interface AboutNavItem {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly label: readonly [string, string];
  /** 하위 경로도 이 항목의 위치로 표시한다. */
  readonly includesDescendants?: boolean;
}

const ABOUT_ITEMS: readonly AboutNavItem[] = [
  { href: "/about", icon: Sparkles, label: ["서비스 소개", "Service"] },
  { href: "/about/workflow", icon: Layers, label: ["웹툰 제작 과정", "Webtoon workflow"] },
  { href: "/about/technology", icon: Wrench, label: ["기술과 신뢰", "Technology & trust"], includesDescendants: true },
  { href: "/about/principles", icon: Scale, label: ["제품 원칙", "Product principles"] },
];

/** 서비스·제작 과정·기술·제품 원칙 사이를 오가는 이름표 하나. 지금 있는 곳의 이름이 보인다. */
export function AboutSectionNav({ className }: { readonly className?: string }) {
  useBilingualI18nRevision();
  const pathname = trimTrailingSlashes(usePathname()) || "/";

  return (
    <SceneSwitch
      label={bi("소개", "About")}
      className={className}
      items={ABOUT_ITEMS.map((item) => ({
        label: bi(...item.label),
        icon: item.icon,
        to: item.href,
        active: pathname === item.href || (Boolean(item.includesDescendants) && pathname.startsWith(`${item.href}/`)),
      }))}
    />
  );
}

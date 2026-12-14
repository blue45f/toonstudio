import { useRef } from "react";

import { HeaderPrimaryNavigationEntry } from "./site-header-primary-entry";
import { HEADER_PRIMARY_NAVIGATION, type HeaderSectionId } from "./site-header-navigation";
import { useHeaderInkIndicator } from "./use-header-ink-indicator";

/** 내 작업과 연재 관리를 나란히 두고, 가상 스튜디오는 한 번에 연다. */
const HEADER_LINK_IDS: readonly (typeof HEADER_PRIMARY_NAVIGATION)[number]["id"][] = ["studio", "production", "virtual-studio", "explore", "learn"];
/** 시작·작업 목록에서는 작업에 바로 필요한 세 목적지만 펼친다. */
const CREATOR_HUB_LINK_IDS: typeof HEADER_LINK_IDS = ["studio", "production", "virtual-studio"];

/** PC 폭으로 돌아오면 메뉴와 측정 훅을 함께 다시 붙여 현재 구역의 밑줄을 복원한다. */
export function DesktopHeaderNavigation({
  label,
  locale,
  currentSection,
  isActive,
  creatorHub,
}: {
  readonly label: string;
  readonly locale: string;
  readonly currentSection: HeaderSectionId | null;
  readonly isActive: (href: string, exact?: boolean) => boolean;
  readonly creatorHub: boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const inkStyle = useHeaderInkIndicator(navRef, currentSection);
  const visibleLinks = creatorHub ? CREATOR_HUB_LINK_IDS : HEADER_LINK_IDS;

  return (
    <nav ref={navRef} aria-label={label} className="site-header__primary">
      {HEADER_PRIMARY_NAVIGATION.filter((item) => visibleLinks.includes(item.id)).map((item) => (
        <HeaderPrimaryNavigationEntry key={item.id} item={item} locale={locale} currentSection={currentSection} isActive={isActive} />
      ))}
      <span className="site-header__ink" aria-hidden="true" style={inkStyle} data-visible={currentSection ? "true" : undefined} />
    </nav>
  );
}

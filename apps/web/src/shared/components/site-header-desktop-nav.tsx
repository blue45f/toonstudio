import { useRef } from "react";

import { HeaderPrimaryNavigationEntry } from "./site-header-primary-entry";
import { HEADER_PRIMARY_NAVIGATION, type HeaderSectionId } from "./site-header-navigation";
import { useHeaderInkIndicator } from "./use-header-ink-indicator";

/** PC 폭으로 돌아오면 메뉴와 측정 훅을 함께 다시 붙여 현재 구역의 밑줄을 복원한다. */
export function DesktopHeaderNavigation({
  label,
  locale,
  currentSection,
  isActive,
}: {
  readonly label: string;
  readonly locale: string;
  readonly currentSection: HeaderSectionId | null;
  readonly isActive: (href: string, exact?: boolean) => boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const inkStyle = useHeaderInkIndicator(navRef, currentSection);

  return (
    <nav ref={navRef} aria-label={label} data-section={currentSection ?? undefined} className="site-header__primary">
      {HEADER_PRIMARY_NAVIGATION.map((item) => (
        <HeaderPrimaryNavigationEntry key={item.id} item={item} locale={locale} currentSection={currentSection} isActive={isActive} />
      ))}
      <span className="site-header__ink" aria-hidden="true" style={inkStyle} data-visible={currentSection ? "true" : undefined} />
    </nav>
  );
}

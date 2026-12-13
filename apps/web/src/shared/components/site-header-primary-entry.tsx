import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import {
  headerNavigationChildren,
  type HeaderPrimaryNavigationItem,
  type HeaderSectionId,
} from "./site-header-navigation";
import { siteNavigationText } from "./site-navigation";
import { resolveShellJourneySummary } from "./workspace/page-role-journey-shell-lite";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";

/** One top-level header destination, with an optional hover panel.
 * The panel opens on pointer hover and on ArrowDown from the trigger (focus alone
 * never opens it, so Tab moves trigger to trigger), and open
 * state is mirrored in React state so the trigger exposes `aria-expanded`,
 * Escape closes the panel and returns focus to the trigger, matching the
 * mobile menu's pattern. It is `visibility: hidden` while closed so its
 * links stay out of the tab order.
 *
 * 1차 표시는 글자 링크만 둔다. 현재 위치는 잉크 밑줄(헤더 공용 표시)이 맡고, 아이콘과
 * 설명은 패널 안에서만 보인다. 묶음이 둘 이상이면 제목이 있는 2단 패널로 그린다. */
export function HeaderPrimaryNavigationEntry({
  item,
  locale,
  currentSection,
  isActive,
}: {
  readonly item: HeaderPrimaryNavigationItem;
  readonly locale: string;
  readonly currentSection: HeaderSectionId | null;
  readonly isActive: (href: string, exact?: boolean) => boolean;
}) {
  // 구역이 하나로 정해지므로 최상위 강조도 항상 한 곳뿐이다. 하위 항목은 그 구역 안에서만 표시한다.
  const highlighted = currentSection === item.id;
  const children = headerNavigationChildren(item);
  const hasPanel = children.length > 0;
  const activeChild = highlighted ? children.find((child) => isActive(child.href, child.exact)) : undefined;
  const label = siteNavigationText(item.label, locale);
  const itemRole = resolveShellJourneySummary(item.href);
  const [open, setOpen] = useState(false);
  const submenuId = useId();
  const triggerRef = useRef<HTMLAnchorElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const focusFirstOnOpenRef = useRef(false);
  const groups = item.groups ?? [];
  const wide = groups.length > 1;

  useLayoutEffect(() => {
    if (!open || !focusFirstOnOpenRef.current) return;
    focusFirstOnOpenRef.current = false;
    const trigger = triggerRef.current;
    const first = firstLinkRef.current;
    const ownerWindow = trigger?.ownerDocument.defaultView;
    if (!trigger || !first || !ownerWindow) return;

    // Some browsers keep the newly opened panel hidden until its transition starts.
    // Stop retrying if the user tabs away, closes the menu, or leaves the page.
    const deadline = ownerWindow.performance.now() + 500;
    let frame = 0;
    const focusOnceVisible = () => {
      if (!first.isConnected || trigger.ownerDocument.activeElement !== trigger) return;
      first.focus({ preventScroll: true });
      if (trigger.ownerDocument.activeElement === trigger && ownerWindow.performance.now() < deadline) {
        frame = ownerWindow.requestAnimationFrame(focusOnceVisible);
      }
    };
    focusOnceVisible();
    return () => ownerWindow.cancelAnimationFrame(frame);
  }, [open]);

  function closeFromKeyboard(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || !open) return;
    event.preventDefault();
    event.stopPropagation();
    focusFirstOnOpenRef.current = false;
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  const link = (
    <Link
      ref={triggerRef}
      href={item.href}
      aria-current={highlighted ? (isActive(item.href, true) ? "page" : "true") : undefined}
      aria-haspopup={hasPanel ? "true" : undefined}
      aria-expanded={hasPanel ? open : undefined}
      aria-controls={hasPanel ? submenuId : undefined}
      title={siteNavigationText(item.description, locale)}
      data-navigation-entry={item.id}
      data-journey-stage={itemRole.stageNumber}
      data-accent-tone={itemRole.accentTone}
      className="site-header__primary-link group"
      onKeyDown={hasPanel ? (event) => {
        if (event.key !== "ArrowDown" || event.nativeEvent.isComposing) {
          closeFromKeyboard(event);
          return;
        }
        event.preventDefault();
        if (open) {
          firstLinkRef.current?.focus({ preventScroll: true });
        } else {
          focusFirstOnOpenRef.current = true;
          setOpen(true);
        }
      } : undefined}
    >
      <span>{label}</span>
      {hasPanel ? (
        <ChevronDown size={13} aria-hidden="true" className="site-header__chevron" data-open={open || undefined} />
      ) : null}
    </Link>
  );

  if (!hasPanel) return link;

  let childIndex = 0;
  return (
    <div
      className="group relative"
      // 초점만 지나가서는 열지 않는다(디스클로저 패턴). 키보드는 ↓로, 포인터는 올리면 연다.
      // 그래야 Tab이 열린 패널의 하위 링크를 모두 거치지 않고 다음 머리 항목으로 간다.
      onMouseEnter={() => {
        setOpen(true);
      }}
      onMouseLeave={(event) => {
        if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-app-tooltip-layer="true"]')) return;
        if (!event.currentTarget.contains(event.currentTarget.ownerDocument.activeElement)) setOpen(false);
      }}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        focusFirstOnOpenRef.current = false;
        setOpen(false);
      }}
    >
      {link}
      <div
        inert={!open}
        data-app-tooltip-exclude="true"
        className="site-header__panel"
        data-open={open || undefined}
        data-wide={wide || undefined}
      >
        <div id={submenuId} className="site-header__panel-body">
          {groups.map((group) => (
            <div key={group.id} className="site-header__panel-group">
              {wide ? <p className="site-header__panel-heading">{siteNavigationText(group.label, locale)}</p> : null}
              <ul aria-label={wide ? siteNavigationText(group.label, locale) : label}>
                {group.children.map((child) => {
                  const childActive = activeChild?.id === child.id;
                  const ChildIcon = child.icon;
                  const childRole = resolveShellJourneySummary(child.href);
                  const index = childIndex++;
                  return (
                    <li key={child.id} style={{ "--ink-i": index } as CSSProperties}>
                      <Link
                        ref={index === 0 ? firstLinkRef : undefined}
                        href={child.href}
                        aria-current={childActive ? "page" : undefined}
                        data-journey-stage={childRole.stageNumber}
                        data-accent-tone={childRole.accentTone}
                        className={cx("site-header__panel-link", childActive && "is-current")}
                        onKeyDown={closeFromKeyboard}
                      >
                        {/* 아이콘은 중립색 선 하나, 이름 옆 단계 배지는 그리지 않는다(항목 뜻과 어긋나는 장식). */}
                        <span className="site-header__panel-icon" aria-hidden="true">
                          <ChildIcon size={16} strokeWidth={1.5} aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="site-header__panel-label">{siteNavigationText(child.label, locale)}</span>
                          <span className="site-header__panel-description">{siteNavigationText(child.description, locale)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

import { ChevronDown, PanelTop } from "lucide-react";
import { Suspense, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { SpectrumNavIcon } from "./icons/SpectrumNavIcon";
import { resolveSpectrumNavDomain } from "./icons/spectrum-nav-domain";
import {
  headerNavigationChildren,
  type HeaderPrimaryNavigationItem,
  type HeaderSectionId,
} from "./site-header-navigation";
import { siteNavigationText } from "./site-navigation";
import { resolveShellJourneySummary } from "./workspace/page-role-journey-shell-lite";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const SiteToolIcon = lazyRetry(() => import("./icons/SiteToolIcon").then(({ SiteToolIcon }) => ({
  default: SiteToolIcon,
})), "HeaderToolIcon");

/** Tab은 머리글을 순서대로 지난다. ↓로 열면 첫 항목으로 이동하고 Esc로 닫으면 원래 링크로 돌아온다. */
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
  const [openedBy, setOpenedBy] = useState<"keyboard" | "pointer" | null>(null);
  const open = openedBy !== null;
  const submenuId = useId();
  const triggerRef = useRef<HTMLAnchorElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const groups = item.groups ?? [];
  const wide = groups.length > 1;

  useLayoutEffect(() => {
    if (openedBy !== "keyboard") return;
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    // 관찰 중 키를 한 번 더 누르거나 다른 곳을 선택하면 예약한 이동은 취소한다.
    const doc = trigger.ownerDocument;
    let frame = 0;
    let remaining = 3;
    function cancel() {
      window.cancelAnimationFrame(frame);
      doc.removeEventListener("keydown", cancel, true);
      doc.removeEventListener("pointerdown", cancel, true);
    }
    const focusFirst = () => {
      if (!trigger.isConnected || !panel.isConnected || doc.activeElement !== trigger) return;
      if (!panel.inert) panel.querySelector<HTMLAnchorElement>("a[href]")?.focus({ preventScroll: true });
    };
    const afterLayout = () => {
      focusFirst();
      if (doc.activeElement === trigger && --remaining > 0) frame = window.requestAnimationFrame(afterLayout);
      else cancel();
    };
    doc.addEventListener("keydown", cancel, true);
    doc.addEventListener("pointerdown", cancel, true);
    focusFirst();
    // 첫 배치 후에도 머리글에 남은 경우만 재시도한다. Tab으로 이동한 초점은 되찾지 않는다.
    frame = window.requestAnimationFrame(afterLayout);
    return cancel;
  }, [openedBy]);

  function closeFromKeyboard(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpenedBy(null);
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
        event.stopPropagation();
        triggerRef.current = event.currentTarget;
        if (openedBy === "keyboard") {
          panelRef.current?.querySelector<HTMLAnchorElement>("a[href]")?.focus({ preventScroll: true });
        } else {
          setOpenedBy("keyboard");
        }
      } : undefined}
    >
      <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={PanelTop} size={18} className="site-header__primary-icon" bare />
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
        setOpenedBy((current) => current ?? "pointer");
      }}
      onMouseLeave={(event) => {
        if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-app-tooltip-layer="true"]')) return;
        if (!event.currentTarget.contains(event.currentTarget.ownerDocument.activeElement)) setOpenedBy(null);
      }}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setOpenedBy(null);
      }}
    >
      {link}
      <div
        ref={panelRef}
        inert={!open}
        data-app-tooltip-exclude="true"
        className="site-header__panel"
        data-open={open || undefined}
        data-keyboard-open={openedBy === "keyboard" || undefined}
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
                  const childDomain = resolveSpectrumNavDomain(child.id, child.href);
                  const index = childIndex++;
                  return (
                    <li key={child.id} style={{ "--ink-i": index } as CSSProperties}>
                      <Link
                        href={child.href}
                        aria-current={childActive ? "page" : undefined}
                        data-journey-stage={childRole.stageNumber}
                        data-accent-tone={childRole.accentTone}
                        className={cx("site-header__panel-link", childActive && "is-current")}
                        onKeyDown={closeFromKeyboard}
                      >
                        <span
                          className="site-header__panel-icon spectrum-duotone-icon spectrum-nav-badge"
                          data-spectrum-domain={childDomain}
                          data-icon-scale="sm"
                          aria-hidden="true"
                        >
                          {open ? (
                            <Suspense fallback={<ChildIcon aria-hidden="true" size={18} />}>
                              <SiteToolIcon id={child.id} href={child.href} domain={childDomain} fallbackIcon={ChildIcon} size={18} bare />
                            </Suspense>
                          ) : <ChildIcon aria-hidden="true" size={18} />}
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

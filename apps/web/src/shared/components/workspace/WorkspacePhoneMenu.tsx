import { useEffect, useRef, type ComponentProps } from "react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { MobileHeaderNavigation } from "../site-header-mobile-nav";
import { useWorkspaceMoreItems } from "./use-workspace-more-items";
import { workspaceMoreEntry } from "./workspace-more-entry-point";

export type WorkspacePhoneMenuProps = Omit<ComponentProps<typeof MobileHeaderNavigation>, "workspaceTools">;

function ToolBody({ item }: { readonly item: MoreItem }) {
  const Icon = item.icon;
  return <>
    {Icon ? <Icon size={22} strokeWidth={1.8} aria-hidden="true" /> : null}
    <span>{item.label}</span>
  </>;
}

/** 폰 작업 화면의 전체 메뉴. 머리의 ⋯에 있던 일이 한 묶음으로 들어 있다. 검색·음악·도움말은 메뉴에 이미 있어 뺀다. */
export function WorkspacePhoneMenu(props: WorkspacePhoneMenuProps) {
  const { menuOpen, closeMenu, closeForUtility = closeMenu } = props;
  const bt = useBilingual("WorkspacePhoneMenu");
  const { items, panels } = useWorkspaceMoreItems({});
  const pending = useRef<(() => void) | null>(null);

  // 메뉴가 배경 차단과 초점 가드를 거둔 뒤에 창을 연다. 창은 닫힐 때 여기서 준 자리로 초점을 돌려준다.
  useEffect(() => {
    const open = pending.current;
    if (menuOpen || !open) return;
    pending.current = null;
    workspaceMoreEntry()?.focus({ preventScroll: true });
    open();
  }, [menuOpen]);

  const choose = (item: MoreItem) => {
    if (item.active !== undefined) {
      item.onSelect?.();
      closeMenu();
      return;
    }
    pending.current = item.onSelect ?? null;
    closeForUtility();
  };

  return <>
    <MobileHeaderNavigation
      {...props}
      workspaceTools={
        <section className="site-menu-dock__group" aria-label={bt("작업 화면", "Workspace")}>
          {items.map((item) => item.to
            ? <Link key={item.id ?? item.label} href={item.to} className="site-menu-dock__item"><ToolBody item={item} /></Link>
            : <button key={item.id ?? item.label} type="button" className="site-menu-dock__item" data-workspace-tool={item.id}
                aria-pressed={item.active} onClick={() => choose(item)}><ToolBody item={item} /></button>)}
        </section>
      }
    />
    {panels}
  </>;
}

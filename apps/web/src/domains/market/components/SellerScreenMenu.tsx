import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";

export interface SellerScreenMenuProps {
  readonly label: string;
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly activeScreen: string;
  readonly defaultScreen: string;
}

/** 판매자 센터 안의 작업 화면을 이름표 하나로 고른다. 고른 화면은 주소의 view에 남는다. */
export function SellerScreenMenu({ label, items, activeScreen, defaultScreen }: SellerScreenMenuProps) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const nav = useRef<HTMLElement>(null);
  const previousScreen = useRef(activeScreen);
  useEffect(() => {
    if (previousScreen.current === activeScreen) return;
    previousScreen.current = activeScreen;
    nav.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [activeScreen]);

  const current = items.find((item) => item.id === activeScreen)?.label ?? label;
  return (
    <nav ref={nav} aria-label={label} className="my-5">
      <MoreMenu
        label={`${label}: ${current}`}
        text={current}
        items={items.map((item) => {
          const next = new URLSearchParams(searchParams);
          if (item.id === defaultScreen) next.delete("view");
          else next.set("view", item.id);
          const query = next.toString();
          return { id: item.id, label: item.label, active: item.id === activeScreen, to: `${location.pathname}${query ? `?${query}` : ""}${location.hash}` };
        })}
      />
    </nav>
  );
}

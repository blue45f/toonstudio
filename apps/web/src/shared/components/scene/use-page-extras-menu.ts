import { Info } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { MoreItem } from "./MoreMenu";

/** 더보기와 소개 판이 나눠 쓰는 열림 상태. 여는 곳(⋯)과 닫는 곳(판)이 달라 위에서 잡아 준다. */
export interface PageExtrasControl {
  readonly open: boolean;
  /** 더보기에서 고를 때마다 는다. 바뀌면 닫기 단추로 초점이 간다. */
  readonly request: number;
  readonly setOpen: (open: boolean) => void;
  readonly setFilled: (filled: boolean) => void;
  /** 닫고 초점을 더보기 단추로 돌려준다. */
  readonly close: (panel: HTMLElement | null) => void;
}

/**
 * 더보기가 있는 머리는 소개·소리·숫자를 그 메뉴의 맨 끝 항목으로 연다.
 * `append(items)`를 MoreMenu에, `control`과 `inMenu`를 PageExtrasDock에 준다.
 */
export function usePageExtrasMenu() {
  const bt = useBilingual("PageExtrasDock");
  const [open, setOpen] = useState(false);
  const [filled, setFilled] = useState(false);
  const [request, setRequest] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<{ panel: HTMLElement | null } | null>(null);

  useLayoutEffect(() => {
    if (open || !pendingFocus.current) return;
    const { panel } = pendingFocus.current;
    pendingFocus.current = null;
    // 닫기 단추가 DOM에서 제거된 뒤 초점을 복원한다. 전환 도중의 초점은 믿지 않는다.
    if (!panel?.isConnected) return;
    const stage = panel.closest("header, .post-stage, .work-stage");
    const currentOpener = opener.current;
    const target = currentOpener?.isConnected && currentOpener.matches(".more-menu__trigger")
      && (!stage || stage.contains(currentOpener))
      ? currentOpener
      : stage?.querySelector<HTMLElement>(".more-menu__trigger:not([data-named])")
        ?? stage?.querySelector<HTMLElement>(".more-menu__trigger");
    const doc = panel.ownerDocument;
    const active = doc.activeElement;
    if (active && active !== doc.body && active !== doc.documentElement && active !== target
      && !panel.contains(active)) return;
    target?.focus({ preventScroll: true });
  }, [open]);

  const show = () => {
    // 메뉴는 창을 여는 항목을 부르기 전에 초점을 제 단추에 돌려놓는다.
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
    setRequest((count) => count + 1);
  };
  const append = (items: readonly MoreItem[]): readonly MoreItem[] => (
    items.length > 0 && filled
      ? [...items, { id: "page-extras", label: bt("소개·소리·숫자", "Intro, sound, and numbers"), icon: Info, opensPanel: true, onSelect: show }]
      : items
  );
  const close = (panel: HTMLElement | null) => {
    pendingFocus.current = { panel };
    setOpen(false);
  };
  const control: PageExtrasControl = { open, request, setOpen, setFilled, close };
  return { append, control };
}

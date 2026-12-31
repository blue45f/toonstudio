import { Info, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { openPageExtras, PAGE_EXTRAS_PANEL, usePageExtraPlace } from "./page-extras-host";
import type { PageExtrasRank } from "./page-extras-host";
import type { PageExtrasControl } from "./use-page-extras-menu";
import "./scene.css";

export interface PageExtraProps {
  readonly children: ReactNode;
  /** 그림 머리가 없는 화면에서 대신 보일 모양. 없으면 children을 제자리에 둔다. */
  readonly inline?: ReactNode;
  /** 안에 소개 카드(AtelierPageVisualHero)가 들어 있으면 켠다. 쪽 머리의 단추에만 들어간다. */
  readonly headOnly?: boolean;
}

/** 화면의 할 일이 아닌 보조 내용. 그림 머리가 있으면 귀퉁이 단추 안으로 들어간다. */
export function PageExtra({ children, inline, headOnly = false }: PageExtraProps) {
  const { anchor, place } = usePageExtraPlace(headOnly);
  return (
    <>
      <span ref={anchor} hidden data-page-extra-anchor="" />
      {place?.kind === "docked" ? createPortal(children, place.panel) : null}
      {place?.kind === "nested" ? children : null}
      {place?.kind === "inline" ? inline ?? children : null}
    </>
  );
}

/** 접으면 소리도 함께 멈춘다. 보이지 않는 곳에서 계속 울리면 끌 방법이 없다. */
function hush(panel: HTMLElement | null) {
  panel?.querySelectorAll<HTMLMediaElement>("audio, video").forEach((media) => media.pause());
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

export interface PageExtrasDockProps {
  readonly rank?: PageExtrasRank;
  /** 다른 곳에서 모여드는 것 말고, 처음부터 담아 둘 내용. */
  readonly children?: ReactNode;
  /** 더보기와 함께 쓰는 머리에서 usePageExtrasMenu가 주는 상태. */
  readonly control?: PageExtrasControl;
  /** 여는 길이 더보기 안에 있다. 단추는 판이 열린 동안 닫기로만 보인다. */
  readonly inMenu?: boolean;
}

/** 그림 귀퉁이의 작은 단추 하나. 담긴 것이 없으면 단추도 없다. 더보기가 있으면 닫기 단추만 남는다. */
export function PageExtrasDock({ rank = "head", children, control, inMenu = false }: PageExtrasDockProps) {
  const bt = useBilingual("PageExtrasDock");
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(0);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = control ? control.open : ownOpen;
  const setOpen = control ? control.setOpen : setOwnOpen;
  const filled = count > 0 || Boolean(children);
  const shown = open && filled;
  const request = control?.request ?? 0;
  const setFilled = control?.setFilled;

  useLayoutEffect(() => (panel.current ? openPageExtras(panel.current, rank, setCount) : undefined), [rank]);

  // 보조 내용은 늦게 들어온다. 담긴 것이 생기는 때 더보기에도 항목이 생긴다.
  useLayoutEffect(() => { setFilled?.(filled); }, [filled, setFilled]);

  useLayoutEffect(() => { if (shown && request > 0) trigger.current?.focus(); }, [request, shown]);

  const close = () => {
    hush(panel.current);
    if (control && inMenu) {
      control.close(panel.current);
      return;
    }
    setOpen(false);
    trigger.current?.focus();
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });

  useEffect(() => {
    if (!shown) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      const mine = focused === trigger.current || panel.current?.contains(focused);
      if (event.key !== "Escape" || event.defaultPrevented || !mine) return;
      closeRef.current();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown]);

  const toggle = () => {
    if (shown) close();
    else setOpen(true);
  };
  const name = inMenu
    ? bt("소개·소리·숫자 닫기", "Close intro, sound, and numbers")
    : bt("소개·소리·숫자", "Intro, sound, and numbers");

  return (
    <>
      {filled && (shown || !inMenu) ? (
        <button
          ref={trigger}
          type="button"
          className="page-extras__trigger"
          aria-expanded={inMenu ? undefined : shown}
          aria-controls={id}
          aria-label={name}
          onClick={toggle}
        >
          {shown ? <X size={18} aria-hidden="true" /> : <Info size={18} aria-hidden="true" />}
        </button>
      ) : null}
      <div ref={panel} id={id} className="page-extras__panel" data-open={shown} {...{ [PAGE_EXTRAS_PANEL]: "" }}>
        {children}
      </div>
    </>
  );
}

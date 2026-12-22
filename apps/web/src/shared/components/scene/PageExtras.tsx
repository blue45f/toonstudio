import { Info, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { openPageExtras, PAGE_EXTRAS_PANEL, usePageExtraPlace } from "./page-extras-host";
import type { PageExtrasRank } from "./page-extras-host";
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
}

/** 그림 귀퉁이의 작은 단추 하나. 담긴 것이 없으면 단추도 없다. */
export function PageExtrasDock({ rank = "head", children }: PageExtrasDockProps) {
  const bt = useBilingual("PageExtrasDock");
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const filled = count > 0 || Boolean(children);
  const shown = open && filled;

  useLayoutEffect(() => (panel.current ? openPageExtras(panel.current, rank, setCount) : undefined), [rank]);

  useEffect(() => {
    if (!shown) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      const mine = focused === trigger.current || panel.current?.contains(focused);
      if (event.key !== "Escape" || event.defaultPrevented || !mine) return;
      hush(panel.current);
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown]);

  const toggle = () => {
    if (shown) hush(panel.current);
    setOpen(!shown);
  };

  return (
    <>
      {filled ? (
        <button
          ref={trigger}
          type="button"
          className="page-extras__trigger"
          aria-expanded={shown}
          aria-controls={id}
          aria-label={bt("소개·소리·숫자", "Intro, sound, and numbers")}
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

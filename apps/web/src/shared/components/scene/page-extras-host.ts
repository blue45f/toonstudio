import { useLayoutEffect, useRef, useState } from "react";

/** 그림 귀퉁이의 단추 하나와, 그 안으로 모일 보조 내용(소개, 소리, 숫자)을 잇는다. */

/** head: 쪽 머리(SceneHead)의 단추. card: 쪽 머리가 없는 화면에서 소개 카드가 대신 여는 단추. */
export type PageExtrasRank = "head" | "card";

interface Dock {
  readonly panel: HTMLElement;
  readonly rank: PageExtrasRank;
  readonly onCount: (count: number) => void;
  count: number;
}

/** docked: 단추 안으로 옮긴다. nested: 이미 단추 안이다. inline: 모을 곳이 없어 제자리에 둔다. */
export type PageExtraPlace =
  | { readonly kind: "docked"; readonly panel: HTMLElement }
  | { readonly kind: "nested" }
  | { readonly kind: "inline" };

/** 대화창 안의 내용이 뒤 화면의 단추로 넘어가지 않게, 같은 울타리 안에서만 모은다. */
const SCOPE = "[role='dialog'], [role='alertdialog'], dialog, [data-route-stage-key]";
export const PAGE_EXTRAS_PANEL = "data-page-extras-panel";

const docks: Dock[] = [];
const followers = new Set<() => void>();

function recheckAll() {
  for (const recheck of Array.from(followers)) recheck();
}

function dockFor(anchor: HTMLElement, headOnly: boolean): Dock | undefined {
  const scope = anchor.closest(SCOPE) ?? anchor.ownerDocument.body;
  const near = docks.filter((dock) => scope.contains(dock.panel));
  return near.find((dock) => dock.rank === "head") ?? (headOnly ? undefined : near[0]);
}

/** 모을 자리를 연다. 담긴 개수가 바뀔 때마다 알려 준다. */
export function openPageExtras(panel: HTMLElement, rank: PageExtrasRank, onCount: (count: number) => void): () => void {
  const dock: Dock = { panel, rank, onCount, count: 0 };
  docks.push(dock);
  recheckAll();
  return () => {
    docks.splice(docks.indexOf(dock), 1);
    recheckAll();
  };
}

/** 보조 내용이 어디에 놓일지 알려 준다. 그림 머리가 늦게 나타나거나 사라져도 다시 정한다. */
export function followPageExtras(
  anchor: HTMLElement, headOnly: boolean, onPlace: (place: PageExtraPlace) => void,
): () => void {
  if (anchor.closest(`[${PAGE_EXTRAS_PANEL}]`)) {
    onPlace({ kind: "nested" });
    return () => undefined;
  }
  let current: Dock | null | undefined;
  const move = (next: Dock | null) => {
    if (current) { current.count -= 1; current.onCount(current.count); }
    current = next;
    if (next) { next.count += 1; next.onCount(next.count); }
  };
  const recheck = () => {
    const next = dockFor(anchor, headOnly) ?? null;
    if (next === current) return;
    move(next);
    onPlace(next ? { kind: "docked", panel: next.panel } : { kind: "inline" });
  };
  followers.add(recheck);
  recheck();
  return () => {
    followers.delete(recheck);
    move(null);
  };
}

/**
 * anchor를 제자리에 두고 place를 읽는다. 첫 그리기 전에 정해지므로 화면이 튀지 않는다.
 * headOnly는 스스로 장면이 될 수 있는 내용이 쓴다. 제 단추 안으로 저를 옮기는 되돌이를 막는다.
 */
export function usePageExtraPlace(headOnly = false) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<PageExtraPlace | null>(null);
  useLayoutEffect(
    () => (anchor.current ? followPageExtras(anchor.current, headOnly, setPlace) : undefined),
    [headOnly],
  );
  return { anchor, place };
}

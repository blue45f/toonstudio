import { useEffect } from "react";

const FOLD_SELECTOR = "details[data-eng-disclosure], details[data-site-disclosure]";
/** 챕터처럼 늦게 불러오는 본문이 나타날 때까지 기다리는 시간. */
const WAIT_FOR_TARGET_MS = 8000;

/** 잘못 인코딩된 주소(#%E0 등)에서도 예외 없이 앵커 id를 읽는다. */
export function hashTargetId(hash: string): string {
  const raw = hash.slice(1);
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function revealTarget(root: HTMLElement, id: string): boolean {
  const target = document.getElementById(id);
  if (!target || !root.contains(target)) return false;
  // 대상 자체가 접기면 그것을, 아니면 안쪽 첫 접기를 연다. 그다음 감싸고 있는 접기를 모두 연다.
  const own = target.matches(FOLD_SELECTOR) ? target : target.querySelector(FOLD_SELECTOR);
  let opened = false;
  const open = (element: Element | null | undefined): void => {
    if (!(element instanceof HTMLDetailsElement) || element.open) return;
    element.open = true;
    opened = true;
  };
  open(own);
  let ancestor = target.parentElement?.closest(FOLD_SELECTOR);
  while (ancestor) {
    open(ancestor);
    ancestor = ancestor.parentElement?.closest(FOLD_SELECTOR);
  }
  if (opened) target.scrollIntoView({ block: "start" });
  return true;
}

/**
 * 주소의 #앵커가 가리키는 항목을 펼친 채 보여 준다. 한 쪽 안의 링크(hashchange)와 라우터 이동(`hash`)을 모두 따른다.
 * 본문이 늦게 도착하면 나타날 때까지 잠시 지켜본다.
 */
export function useRevealEngineeringTarget(rootId: string | null, hash: string): void {
  useEffect(() => {
    if (rootId === null) return undefined;
    let observer: MutationObserver | null = null;
    let timer = 0;
    const stop = (): void => {
      observer?.disconnect();
      observer = null;
      window.clearTimeout(timer);
    };
    const follow = (value: string): void => {
      stop();
      const id = hashTargetId(value);
      const root = document.getElementById(rootId);
      if (!id || !root || revealTarget(root, id)) return;
      observer = new MutationObserver(() => {
        if (revealTarget(root, id)) stop();
      });
      observer.observe(root, { childList: true, subtree: true });
      timer = window.setTimeout(stop, WAIT_FOR_TARGET_MS);
    };
    const onHashChange = (): void => follow(window.location.hash);
    follow(window.location.hash || hash);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      stop();
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [rootId, hash]);
}

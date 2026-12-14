import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

const keyboardReveals = new Set<() => void>();
const revealBeforeTab = (event: KeyboardEvent) => {
  if (event.key !== "Tab") return;
  // Commit all pending boundaries together before native focus navigation.
  flushSync(() => { for (const reveal of keyboardReveals) reveal(); });
};

/** 화면 밖의 카드만 늦춘다. 탭으로 이동할 때는 순방향·역방향 모두 원래 순서대로 탐색한다. */
export function DiscoverBelowFold({ children, reserve, eager = false }: {
  readonly children: ReactNode;
  readonly reserve: string;
  readonly eager?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(eager);
  // 더보기·필터로 한 번 공개한 내용은 접은 뒤에도 같은 카드와 입력 상태를 유지한다.
  if (eager && !ready) setReady(true);
  const visible = eager || ready;
  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    // Loading is independent of motion preferences. A small lead prepares the
    // next rail on scroll without mounting offscreen cards on mobile entry.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setReady(true);
      observer.disconnect();
    }, { rootMargin: "80px 0px", threshold: 0 });
    observer.observe(node);
    const reveal = () => setReady(true);
    if (keyboardReveals.size === 0) window.addEventListener("keydown", revealBeforeTab, true);
    keyboardReveals.add(reveal);
    return () => {
      observer.disconnect();
      keyboardReveals.delete(reveal);
      if (keyboardReveals.size === 0) window.removeEventListener("keydown", revealBeforeTab, true);
    };
  }, [visible]);

  return <div ref={ref}>{visible ? children : <div aria-hidden="true" className={reserve} />}</div>;
}

import { useEffect, useState, type RefObject } from "react";

/** 요소가 화면(앞뒤 여유 포함)에 들어와 있는지. IntersectionObserver 가 없으면 보이는 것으로 본다. */
export function useCharacterElementVisible(
  ref: RefObject<Element | null>, enabled: boolean, rootMargin = "160px 0px",
): boolean {
  const [observed, setObserved] = useState(false);
  const supported = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !supported || !node) return;
    const observer = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) setObserved(latest.isIntersecting);
    }, { rootMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, ref, rootMargin, supported]);
  return enabled && (!supported || observed);
}

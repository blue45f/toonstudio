import { useEffect, useRef, useState } from "react";

/**
 * static: 리빌 없이 끝 상태로 그린다(모션 감소·직접 고른 "차분히"·관찰자 없음).
 * pending: 화면에 들어오기 전. 제목 줄과 카드는 보이는 채로 8px 아래에 있다(투명하게 숨기지 않는다).
 * shown: 한 번 들어온 뒤. 다시 숨기지 않는다.
 */
export type HomeBandRevealState = "static" | "pending" | "shown";

/**
 * 밴드가 화면에 처음 들어올 때 한 번만 등장 연출을 켠다. 연출은 CSS가 맡고,
 * 여기서는 상태 속성만 바꾼다(스크롤마다 다시 그리지 않는다).
 */
export function useHomeBandReveal<T extends HTMLElement>(motionAllowed: boolean) {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(false);
  const observable = typeof IntersectionObserver !== "undefined";
  const armed = motionAllowed && observable;

  useEffect(() => {
    const element = ref.current;
    if (!armed || shown || !element) return;
    // 화면 아래 20% 앞에서 미리 켠다. 빠르게 튕겨 내려도 자리를 잡은 뒤에 보인다.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { rootMargin: "0px 0px 20% 0px", threshold: 0 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [armed, shown]);

  const state: HomeBandRevealState = !armed ? "static" : shown ? "shown" : "pending";
  return { ref, state };
}

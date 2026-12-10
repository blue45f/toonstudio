import { useCallback, useEffect, useRef, useState } from "react";

import { reducedMotion } from "@/shared/hooks/use-in-view";

export interface CelebrateBurstShot {
  /** 연달아 눌러도 매번 새 컷으로 그리도록 올라가는 번호. */
  readonly key: number;
  readonly origin: { readonly x: number; readonly y: number };
}

/** 효과선(200ms)·도장(220ms)이 그어지고 사라질 때까지. */
const BURST_LIFETIME_MS = 720;

/**
 * 축하 한 컷의 수명. `fire(단추)`로 단추 한가운데에 한 번 그리고 잠시 뒤 걷는다.
 * OS 모션 감소면 그리지 않는다 — 소리·진동은 `useCelebrate`가 따로 맡는다(같은 정책).
 */
export function useCelebrateBurst(): { readonly shot: CelebrateBurstShot | null; readonly fire: (target: HTMLElement) => void } {
  const [shot, setShot] = useState<CelebrateBurstShot | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const fire = useCallback((target: HTMLElement) => {
    if (reducedMotion()) return;
    const origin = { x: target.offsetWidth / 2, y: target.offsetHeight / 2 };
    setShot((previous) => ({ key: (previous?.key ?? 0) + 1, origin }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShot(null), BURST_LIFETIME_MS);
  }, []);

  return { shot, fire };
}

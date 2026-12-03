import { Suspense, useEffect, useRef, useState } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { useHomeBandReveal } from "./use-home-band-reveal";

const LazyHomeTenSecondProofStrip = lazyRetry(
  () => import("../home-identity-proof/HomeTenSecondProofStrip").then((module) => ({ default: module.HomeTenSecondProofStrip })),
  "HomeTenSecondProofStrip",
);

/** 패드가 화면에 가까워졌을 때(한 화면 앞) 처음 마운트한다. 관찰자가 없으면 바로 마운트한다. */
function useMountWhenNear<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const observable = typeof IntersectionObserver !== "undefined";
  const [near, setNear] = useState(!observable);
  useEffect(() => {
    const element = ref.current;
    if (near || !element || !observable) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: "100% 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, observable]);
  return { ref, near };
}

/** B 밴드 — 10초 직접 해 보기. 스케치 패드 하나가 주인공이다. */
export function HomeTryBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const { ref, state } = useHomeBandReveal<HTMLElement>(motionAllowed);
  const mount = useMountWhenNear<HTMLDivElement>();

  return (
    <section ref={ref} className="hb-band hb-try" data-home-band="try" data-reveal={state} aria-labelledby="home-try-title">
      <div className="hb-head">
        <h2 id="home-try-title" className="hb-title">
          <span className="hb-line"><span>{bi("10초만 그려 보세요.", "Try it for ten seconds.")}</span></span>
        </h2>
        <p className="hb-lede hb-rise">{bi("로그인도 설치도 없이, 여기서 바로.", "No sign-up, no install. Right here.")}</p>
      </div>
      <div ref={mount.ref} className="hb-try-stage hb-rise" data-home-try-pad={mount.near ? "mounted" : "waiting"}>
        {mount.near ? (
          <Suspense fallback={<div className="hb-try-placeholder" aria-hidden="true" />}>
            <LazyHomeTenSecondProofStrip />
          </Suspense>
        ) : (
          <div className="hb-try-placeholder" aria-hidden="true" />
        )}
      </div>
    </section>
  );
}

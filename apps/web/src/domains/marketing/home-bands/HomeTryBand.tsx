import { Suspense, useEffect, useRef, useState } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { HOME_TRY_ANCHOR } from "./home-bands-content";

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

/** 바로 그려 보는 칸. 큰 종이 한 장이 주인공이고, 안내 글 대신 유령 선이 첫 획을 한 번 그어 보인다. */
export function HomeTryBand({ motionAllowed }: { readonly motionAllowed: boolean }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const mount = useMountWhenNear<HTMLDivElement>();

  return (
    <section
      id={HOME_TRY_ANCHOR}
      tabIndex={-1}
      className="home-try"
      data-home-band="try"
      data-home-motion={motionAllowed ? "on" : "off"}
      aria-labelledby="home-try-title"
    >
      <h2 id="home-try-title" className="home-try__tag">{bi("해보기", "Try it")}</h2>
      <div ref={mount.ref} className="home-try__stage" data-home-try-pad={mount.near ? "mounted" : "waiting"}>
        {mount.near ? (
          <Suspense fallback={<div className="home-try__placeholder" aria-hidden="true" />}>
            <LazyHomeTenSecondProofStrip ghost={motionAllowed} />
          </Suspense>
        ) : (
          <div className="home-try__placeholder" aria-hidden="true" />
        )}
      </div>
    </section>
  );
}

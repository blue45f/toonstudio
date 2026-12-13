import { useEffect, useState, type ReactNode } from "react";

import { useInView } from "@/shared/hooks/use-in-view";

/** 화면 밖의 카드만 늦춘다. 탭으로 이동할 때는 순방향·역방향 모두 원래 순서대로 탐색한다. */
export function DiscoverBelowFold({ children, reserve }: {
  readonly children: ReactNode;
  readonly reserve: string;
}) {
  const [ref, nearby] = useInView({ margin: "240px 0px", amount: 0 });
  const [tabbing, setTabbing] = useState(false);
  const ready = nearby || tabbing;
  useEffect(() => {
    if (ready) return;
    const reveal = (event: KeyboardEvent) => {
      if (event.key === "Tab") setTabbing(true);
    };
    window.addEventListener("keydown", reveal, true);
    return () => window.removeEventListener("keydown", reveal, true);
  }, [ready]);

  return <div ref={ref}>{ready ? children : <div aria-hidden="true" className={reserve} />}</div>;
}

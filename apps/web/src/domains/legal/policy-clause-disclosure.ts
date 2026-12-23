import { useEffect } from "react";

/** 조항 펼침을 한꺼번에 열고 닫는다. 본문은 그대로이고 접힘 상태만 바뀐다. */
export function setAllPolicyClauses(open: boolean): void {
  document.querySelectorAll<HTMLDetailsElement>("details.policy-clause").forEach((node) => {
    node.open = open;
  });
}

/** 주소의 #조항이 닫힌 조항을 가리키면 그 조항을 연다. 인쇄 전에는 전부 연다. */
export function usePolicyClauseDisclosure(): void {
  useEffect(() => {
    const openHash = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      const clause = document.getElementById(id)?.querySelector<HTMLDetailsElement>("details.policy-clause");
      if (clause) clause.open = true;
    };
    const openAll = () => setAllPolicyClauses(true);
    openHash();
    // 이미 가 있는 조항 링크를 다시 누르면 hashchange 없이 popstate만 온다.
    window.addEventListener("popstate", openHash);
    window.addEventListener("beforeprint", openAll);
    return () => {
      window.removeEventListener("popstate", openHash);
      window.removeEventListener("beforeprint", openAll);
    };
  }, []);
}

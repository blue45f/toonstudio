import { useEffect } from "react";

/** 주소의 #항목 이 닫힌 펼침 안에 있으면 그 펼침을 연다. 인쇄 전에는 전부 연다. */
export function useLegalHashDisclosure(): void {
  useEffect(() => {
    const openHash = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      const own = target?.querySelector<HTMLDetailsElement>("details.legal-clause");
      if (own) own.open = true;
      const parent = target?.closest<HTMLDetailsElement>("details");
      if (parent) parent.open = true;
    };
    const openAll = () => document.querySelectorAll<HTMLDetailsElement>("details.legal-clause").forEach((node) => { node.open = true; });
    openHash();
    window.addEventListener("hashchange", openHash);
    window.addEventListener("beforeprint", openAll);
    return () => {
      window.removeEventListener("hashchange", openHash);
      window.removeEventListener("beforeprint", openAll);
    };
  }, []);
}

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
    // 이미 그 #항목에 있으면 hashchange가 나지 않는다. 닫아 둔 펼침을 같은 링크로 다시 열 수 있게 직접 연다.
    const openSameHash = (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (link?.hash && link.hash === window.location.hash && link.pathname === window.location.pathname) openHash();
    };
    openHash();
    window.addEventListener("hashchange", openHash);
    document.addEventListener("click", openSameHash);
    window.addEventListener("beforeprint", openAll);
    return () => {
      window.removeEventListener("hashchange", openHash);
      document.removeEventListener("click", openSameHash);
      window.removeEventListener("beforeprint", openAll);
    };
  }, []);
}

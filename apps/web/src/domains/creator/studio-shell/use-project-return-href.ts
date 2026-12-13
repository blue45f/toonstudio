import { useEffect, useState } from "react";

/** 선택이 바뀐 렌더부터 이전 주소를 숨기고, 문서 판독기는 경로가 있는 경우에만 불러온다. */
export function useProjectReturn(id?: string, doc?: string | null, owner?: string | null) {
  const [saved, setSaved] = useState<{
    readonly id: string;
    readonly doc: string;
    readonly owner: string | null | undefined;
    readonly target: { readonly href: string; readonly title: string };
  } | null>(null);
  useEffect(() => {
    if (!id || !doc) return;
    let active = true;
    let stop: (() => void) | undefined;
    void import("./watch-manuscript-return").then(({ watchManuscriptReturn }) => {
      if (!active) return;
      stop = watchManuscriptReturn(id, doc, (href, title) => {
        if (active) setSaved(href && title ? { id, doc, target: { href, title }, owner } : null);
      });
    }).catch(() => {
      if (active) setSaved(null);
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [id, doc, owner]);
  return saved && saved.id === id && saved.doc === doc && saved.owner === owner ? saved.target : null;
}

export function useProjectReturnHref(id?: string, doc?: string | null, owner?: string | null) {
  return useProjectReturn(id, doc, owner)?.href ?? null;
}

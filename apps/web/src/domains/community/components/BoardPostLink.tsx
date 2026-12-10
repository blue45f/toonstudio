import { useId, useState } from "react";
import { Check, Link2 } from "lucide-react";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("creationShare", ko, en);

/** 게시가 확인된 작성자용 내부 주소. 초대, 공개 공유 메타데이터, 파일 URL을 만들지 않는다. */
export function BoardPostLink({ postId }: { readonly postId: string }) {
  useBilingualI18nRevision();
  const hint = useId();
  const [state, setState] = useState<"idle" | "pending" | "copied" | "manual">("idle");
  if (!postId || postId === "." || postId === "..") return null;
  const address = `${window.location.origin}/community/post/${encodeURIComponent(postId)}`;
  async function copy() {
    setState("pending");
    try {
      if (!navigator.clipboard?.writeText) { setState("manual"); return; }
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch { setState("manual"); }
  }
  return <div className="mt-3 min-w-0 space-y-2 text-sm [word-break:keep-all]">
    <button type="button" disabled={state === "pending"} aria-describedby={hint} onClick={() => { void copy(); }}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      {state === "copied" ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}
      {bi("보드 글 링크 복사", "Copy board post link")}
    </button>
    <p id={hint} className="text-fg-2">{bi("링크를 받아도 이 글을 볼 권한이 있어야 열 수 있어요.", "Recipients still need permission to view this post.")}</p>
    <div role="status" className="text-fg">
      {state === "copied" && bi("글 링크를 복사했어요.", "Post link copied.")}
      {state === "manual" && <label className="grid min-w-0 gap-2">
        {bi("자동으로 복사할 수 없어요. 아래 주소를 직접 복사하세요.", "Copy the address below manually.")}
        <input readOnly value={address} onFocus={(event) => event.currentTarget.select()}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-fg" />
      </label>}
    </div>
  </div>;
}

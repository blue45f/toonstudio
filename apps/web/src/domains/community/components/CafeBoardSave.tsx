import { Check, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { getCommunityActorKey, useCommunityActorKey } from "./community-draft-scope";
import { useCommunityVisibilityKey } from "../use-community-visibility";
import { getMemberBlockVisibilityKey } from "../public/member-block-visibility";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { FanCafePost } from "@/shared/lib/types";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-medium text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

type SaveProps = {
  posts: readonly FanCafePost[];
  userId: string;
  slug: string;
  verifyMine: (signal: AbortSignal) => Promise<readonly FanCafePost[]>;
};

function SelectPost({ checked, onChange, label }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return <label className="flex min-h-11 cursor-pointer items-center rounded-md focus-within:outline-2 focus-within:outline-accent">
    <span className="relative grid size-11 shrink-0 place-items-center">
      <input type="checkbox" className="absolute inset-0 size-11 cursor-pointer opacity-0" checked={checked}
        onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden className="pointer-events-none grid size-5 place-items-center rounded border border-fg">
        {checked && <Check size={16} />}
      </span>
    </span>
    <span className="min-w-0">{label}</span>
  </label>;
}

export function CafeBoardSave({ posts, userId, slug, verifyMine }: SaveProps) {
  const t = useBilingual("domains.community.CafeBoardSave");
  const actorKey = useCommunityActorKey();
  const visibilityKey = useCommunityVisibilityKey();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const downloads = useRef(new Map<string, number>());

  useEffect(() => {
    const urls = downloads.current;
    return () => {
      controller.current?.abort();
      for (const [url, timeout] of urls) {
        window.clearTimeout(timeout);
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const ownerIsCurrent = () => getAuthUserId() === userId && getCommunityActorKey() === actorKey
    && getMemberBlockVisibilityKey() === visibilityKey;

  async function download(format: "txt" | "json") {
    if (controller.current || !ownerIsCurrent() || !selected.length) return;
    const request = new AbortController();
    controller.current = request;
    setSaving(true);
    setFailed(false);
    try {
      // 저장 직전에 같은 그룹의 내 글을 재조회한다. 삭제·수정·권한 변경 시 이전 사본을 쓰지 않는다.
      const latest = await verifyMine(request.signal);
      if (request.signal.aborted || !ownerIsCurrent()) return;
      const current = new Map(latest.map((post) => [post.id, post]));
      const chosen = new Set(selected);
      const rows = posts.filter((post) => chosen.has(post.id)).map((post) => {
        const fresh = current.get(post.id);
        if (!fresh || fresh.scope !== "cafe" || fresh.targetId !== slug || fresh.author.id !== userId
          || fresh.title !== post.title || fresh.text !== post.text || fresh.createdAt !== post.createdAt
          || typeof fresh.title !== "string" || typeof fresh.text !== "string" || !Number.isFinite(Date.parse(fresh.createdAt))) {
          throw new Error("선택한 글이 변경됐어요.");
        }
        return { createdAt: new Date(fresh.createdAt).toISOString(), title: fresh.title, text: fresh.text };
      });
      if (rows.length !== chosen.size) throw new Error("선택한 글을 찾을 수 없어요.");
      const file = format === "json"
        ? new Blob([JSON.stringify(rows, null, 2)], { type: "application/json;charset=utf-8" })
        : new Blob([rows.map((row) => `${row.createdAt}\n${row.title}\n\n${row.text}`).join("\n\n—\n\n")], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(file);
      downloads.current.set(url, window.setTimeout(() => {
        URL.revokeObjectURL(url);
        downloads.current.delete(url);
      }, 30_000));
      const link = document.createElement("a");
      link.href = url;
      link.download = `my-board-posts.${format}`;
      link.click();
    } catch {
      if (!request.signal.aborted && ownerIsCurrent()) setFailed(true);
    } finally {
      controller.current = null;
      if (!request.signal.aborted && ownerIsCurrent()) setSaving(false);
    }
  }

  return <div className="border-t border-line pt-2">
    <button type="button" aria-expanded={open} disabled={saving} className={`${button} inline-flex items-center gap-2`}
      onClick={() => { setOpen(!open); setSelected([]); setFailed(false); }}>
      <Download size={16} aria-hidden />{t("내 글 저장", "Save my posts")}
    </button>
    {open && <fieldset className="mt-2 min-w-0 space-y-1" disabled={saving}>
      <legend className="text-xs leading-5">{t("선택한 내 글의 게시 시각(UTC), 제목, 본문만 저장해요.", "Only the time (UTC), title and text of your selected posts are saved.")}</legend>
      <SelectPost checked={selected.length === posts.length} label={t("내 글 모두 선택", "Select all my posts")}
        onChange={(checked) => setSelected(checked ? posts.map((post) => post.id) : [])} />
      <div className="max-h-56 overflow-y-auto rounded-lg border border-line bg-canvas px-2">
        {posts.map((post) => <SelectPost key={post.id} checked={selected.includes(post.id)} label={post.title}
          onChange={(checked) => setSelected(checked ? [...selected, post.id] : selected.filter((id) => id !== post.id))} />)}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={!selected.length} className={button} onClick={() => void download("txt")}>{t("TXT 저장", "Save TXT")}</button>
        <button type="button" disabled={!selected.length} className={button} onClick={() => void download("json")}>{t("JSON 저장", "Save JSON")}</button>
        <span role="status">{saving ? t("글 확인 중…", "Checking posts…") : `${t("선택", "Selected")} ${selected.length} / ${posts.length}`}</span>
      </div>
      {failed && <p role="alert">{t("저장하지 못했어요. 새로고침한 뒤 글을 다시 선택해 주세요.", "Could not save. Refresh and select the posts again.")}</p>}
    </fieldset>}
  </div>;
}

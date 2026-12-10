import { useEffect, useRef, useState } from "react";
import { Download, Play, X } from "lucide-react";
import { CommunityAttachmentSchema, COMMUNITY_ATTACHMENT_MAX_COUNT, type CommunityAttachment } from "@toonstudio/contracts/community-attachments";

import { getCommunityActorKey, useCommunityActorKey } from "../components/community-draft-scope";
import { useCommunityRefreshRevision, useCommunityVisibilityKey } from "../use-community-visibility";
import { communityAttachmentSize } from "./CommunityAttachmentComposer";
import { readCommunityAttachment } from "./community-attachment-api";
import type { FanCafePost } from "@/shared/lib/types";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("CommunityAttachments", ko, en);

export function CommunityPostAttachments({ post }: { readonly post: FanCafePost }) {
  const actorKey = useCommunityActorKey();
  const visibility = useCommunityVisibilityKey();
  const revision = useCommunityRefreshRevision();
  if (post.attachmentsAvailable === false) {
    return <p role="status" className="mt-3 text-xs text-fg-3">{bi("첨부 목록을 확인할 수 없어요. 잠시 후 글을 새로 불러와 주세요.", "Attachments are unavailable. Reload the post later.")}</p>;
  }
  if (!post.attachments?.length) return null;
  const parsed = post.attachments.map((value) => CommunityAttachmentSchema.safeParse(value));
  if (parsed.length > COMMUNITY_ATTACHMENT_MAX_COUNT || parsed.some((value) => !value.success)
    || new Set(post.attachments.map((file) => file.id)).size !== post.attachments.length) {
    return <p role="alert" className="mt-3 text-xs text-bad">{bi("첨부 정보를 확인하지 못했어요.", "The attachment information could not be verified.")}</p>;
  }
  return <ul className="mt-3 space-y-2" aria-label={bi("첨부 파일", "Attachments")}>
    {post.attachments.map((file) => <AttachmentItem key={JSON.stringify([actorKey, visibility, revision, post.id, file])}
      actorKey={actorKey} postId={post.id} file={file} />)}
  </ul>;
}

function AttachmentItem({ actorKey, postId, file }: { readonly actorKey: string; readonly postId: string; readonly file: CommunityAttachment }) {
  const userId = getAuthUserId();
  const sessionToken = useApp((state) => state.userId === userId ? state.sessionToken : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    active.current = true;
    const ownedUrls = urls.current;
    const pendingTimers = timers.current;
    return () => { active.current = false; request.current?.abort();
      for (const timer of pendingTimers) globalThis.clearTimeout(timer);
      for (const url of ownedUrls) URL.revokeObjectURL(url);
      ownedUrls.clear(); };
  }, []);

  async function load(play: boolean): Promise<void> {
    if (request.current || !active.current || getCommunityActorKey() !== actorKey) return;
    const controller = new AbortController();
    request.current = controller; setBusy(true); setError(null);
    const timeout = globalThis.setTimeout(() => controller.abort(), 45_000);
    const current = () => active.current && getCommunityActorKey() === actorKey && !controller.signal.aborted;
    try {
      const blob = await readCommunityAttachment(postId, file, sessionToken ? { "x-user-id": sessionToken } : undefined, controller.signal);
      if (!current()) return;
      const url = URL.createObjectURL(blob); urls.current.add(url);
      if (play) setVideoUrl(url);
      else {
        const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.fileName; anchor.click();
        const timer = globalThis.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); timers.current.delete(timer); }, 60_000);
        timers.current.add(timer);
      }
    } catch (caught) {
      if (active.current && getCommunityActorKey() === actorKey) setError(controller.signal.aborted
        ? bi("다운로드가 중단됐어요. 다시 시도해 주세요.", "The download stopped. Please try again.")
        : caught instanceof Error ? caught.message : bi("파일을 불러오지 못했어요.", "The file could not be loaded."));
    } finally { globalThis.clearTimeout(timeout); if (request.current === controller) request.current = null;
      if (active.current && getCommunityActorKey() === actorKey) setBusy(false); }
  }

  function closeVideo(): void {
    if (videoUrl) { URL.revokeObjectURL(videoUrl); urls.current.delete(videoUrl); setVideoUrl(null); }
  }
  const video = file.contentType.startsWith("video/");
  return <li className="rounded-lg border border-line bg-raised/40 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 flex-1"><p className="break-all text-xs font-medium text-fg">{file.fileName}</p>
        <p className="mt-1 text-xs text-fg-3">{communityAttachmentSize(file.byteLength)}</p></div>
      <div className="flex flex-wrap gap-1">
        {video && !videoUrl && <button type="button" disabled={busy} onClick={() => void load(true)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-accent disabled:opacity-45">
          <Play size={14} aria-hidden="true" />{bi("영상 보기", "Watch video")}</button>}
        <button type="button" disabled={busy} onClick={() => void load(false)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-fg-2 disabled:opacity-45">
          <Download size={14} aria-hidden="true" />{bi("다운로드", "Download")}</button>
      </div>
    </div>
    {busy && <div className="flex items-center gap-2"><p role="status" className="text-xs text-fg-3">{bi("파일을 불러오는 중…", "Loading file…")}</p>
      <button type="button" onClick={() => request.current?.abort()} className="min-h-11 rounded-lg px-3 text-xs text-fg-2">{bi("중단", "Stop")}</button></div>}
    {videoUrl && <div className="mt-2 space-y-2"><video controls preload="metadata" src={videoUrl} aria-label={file.fileName}
      className="max-h-96 w-full rounded-lg bg-canvas" onError={() => setError(bi("이 브라우저에서 재생할 수 없어요. 다운로드해서 확인해 주세요.", "This browser cannot play the video. Download it to view it."))} />
      <button type="button" onClick={closeVideo} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-fg-2">
        <X size={14} aria-hidden="true" />{bi("영상 닫기", "Close video")}</button></div>}
    {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
  </li>;
}

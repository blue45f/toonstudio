import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Download, Play, X } from "lucide-react";
import { CommunityAttachmentSchema, COMMUNITY_ATTACHMENT_MAX_COUNT, type CommunityAttachment } from "@toonstudio/contracts/community-attachments";

import { getCommunityActorKey, useCommunityActorKey } from "../components/community-draft-scope";
import { useCommunityRefreshRevision, useCommunityVisibilityKey } from "../use-community-visibility";
import { communityAttachmentSize } from "./community-attachment-format";
import { readCommunityAttachment } from "./community-attachment-api";
import { videoDescription } from "./community-video-description";
import { parseCommunityCaptions, videoCaptionFile, type CommunityCaptions } from "./community-video-captions";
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
  const files = post.attachments;
  return <ul className="mt-3 space-y-2" aria-label={bi("첨부 파일", "Attachments")}>
    {files.map((file) => {
      const sidecar = videoCaptionFile(file, files);
      return <AttachmentItem key={JSON.stringify([actorKey, visibility, revision, post.id, file, sidecar])}
        actorKey={actorKey} postId={post.id} file={file} sidecar={sidecar}
        description={file.contentType.startsWith("video/") ? videoDescription(file.fileName, files, post.text)?.value.trim() : undefined} />;
    })}
  </ul>;
}

function AttachmentItem({ actorKey, postId, file, sidecar, description }: {
  readonly description: string | undefined;
  readonly actorKey: string;
  readonly postId: string;
  readonly file: CommunityAttachment;
  readonly sidecar: CommunityAttachment | undefined;
}) {
  const userId = getAuthUserId();
  const sessionToken = useApp((state) => state.userId === userId ? state.sessionToken : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [captions, setCaptions] = useState<{ url: string; transcript: string } | null>(null);
  const [showCaptions, setShowCaptions] = useState(true);
  const [trackError, setTrackError] = useState(false);
  const attachCaptions = useCallback((node: HTMLTrackElement | null) => {
    if (node?.track) node.track.mode = showCaptions ? "showing" : "disabled";
  }, [showCaptions]);
  const [playing, setPlaying] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const attachPlayer = useCallback((node: HTMLVideoElement | null) => {
    player.current = node;
    // 현재 재생 상태와 다음 로드의 기본 상태를 함께 무음으로 고정한다.
    if (node) { node.defaultMuted = true; node.muted = true; }
  }, []);
  const previewDescription = useId();
  const descriptionId = useId();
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
      const headers = sessionToken ? { "x-user-id": sessionToken } : undefined;
      let parsed: CommunityCaptions | null = null;
      if (play && sidecar) {
        // 자막과 영상 각각의 열람 권한을 확인한 뒤에만 브라우저에 표시한다.
        const text = await readCommunityAttachment(postId, sidecar, headers, controller.signal);
        if (!current()) return;
        const bytes = await text.arrayBuffer();
        if (!current()) return;
        try { parsed = parseCommunityCaptions(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
        catch { parsed = null; }
      }
      const blob = await readCommunityAttachment(postId, file, headers, controller.signal);
      if (!current()) return;
      const url = URL.createObjectURL(blob); urls.current.add(url);
      if (play) {
        if (parsed) {
          const trackUrl = URL.createObjectURL(new Blob([parsed.vtt], { type: "text/vtt" }));
          urls.current.add(trackUrl);
          setCaptions({ url: trackUrl, transcript: parsed.transcript });
        }
        setVideoUrl(url);
      } else {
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
    player.current?.pause();
    if (captions) { URL.revokeObjectURL(captions.url); urls.current.delete(captions.url); setCaptions(null); }
    setShowCaptions(true); setTrackError(false);
    if (videoUrl) { URL.revokeObjectURL(videoUrl); urls.current.delete(videoUrl); setVideoUrl(null); setPlaying(false); }
  }
  async function playPreview(restart = false): Promise<void> {
    const video = player.current;
    if (!video) return;
    if (restart || video.ended) video.currentTime = 0;
    if (!restart && !video.paused) { video.pause(); return; }
    try { await video.play(); }
    catch (caught) {
      if (active.current && getCommunityActorKey() === actorKey) setError(caught instanceof Error ? caught.message
        : bi("미리보기를 재생하지 못했어요. 원본을 다운로드해 주세요.", "Preview playback failed. Please download the original file."));
    }
  }
  const video = file.contentType.startsWith("video/");
  return <li className="rounded-lg border border-line bg-raised/40 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 flex-1"><p className="break-all text-xs font-medium text-fg">{file.fileName}</p>
        <p className="mt-1 text-xs text-fg-3">{communityAttachmentSize(file.byteLength)}</p></div>
      <div className="flex flex-wrap gap-1">
        {video && !videoUrl && <button type="button" disabled={busy} onClick={() => void load(true)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-accent disabled:opacity-45">
          <Play size={14} aria-hidden="true" />{bi("무음 미리보기", "Silent preview")}</button>}
        <button type="button" disabled={busy} onClick={() => void load(false)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs text-fg-2 disabled:opacity-45">
          <Download size={14} aria-hidden="true" />{bi("다운로드", "Download")}</button>
      </div>
    </div>
    {description && <details className="mt-2 rounded-lg bg-canvas px-3 text-xs leading-relaxed text-fg">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">{bi("영상 설명 읽기", "Read video description")}</summary>
      <p id={descriptionId} className="pb-3 text-sm [word-break:keep-all] [overflow-wrap:anywhere]">{description}</p>
    </details>}
    {busy && <div className="flex items-center gap-2"><p role="status" className="text-xs text-fg-3">{bi("파일을 불러오는 중…", "Loading file…")}</p>
      <button type="button" onClick={() => request.current?.abort()} className="min-h-11 rounded-lg px-3 text-xs text-fg-2">{bi("중단", "Stop")}</button></div>}
    {videoUrl && <div className="mt-2 space-y-2"><video ref={attachPlayer} muted playsInline disableRemotePlayback disablePictureInPicture preload="metadata" src={videoUrl}
      aria-label={`${file.fileName} · ${bi("무음 미리보기", "Silent preview")}`} aria-describedby={description ? [previewDescription, descriptionId].join(" ") : previewDescription}
      className="max-h-96 w-full rounded-lg bg-canvas" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onError={() => setError(bi("이 브라우저에서 재생할 수 없어요. 다운로드해서 확인해 주세요.", "This browser cannot play the video. Download it to view it."))}>
      {captions && <track ref={attachCaptions} default kind="captions" srcLang="und" label={bi("첨부 자막", "Attached captions")}
        src={captions.url} onError={(event) => { event.stopPropagation(); setTrackError(true); }} />}
      </video>
      <p id={previewDescription} className="text-xs leading-relaxed text-fg-2">{bi("무음 미리보기예요. 소리는 원본을 다운로드해 재생해 주세요. 업로드한 원본 파일은 변경하지 않아요.",
        "This is a silent preview. Download the original file to play its audio. Your uploaded file is unchanged.")}</p>
      <div className="flex flex-wrap gap-2">
        {captions && !trackError && <button type="button" onClick={() => setShowCaptions((shown) => !shown)}
          className="min-h-11 min-w-11 rounded-lg px-3 text-xs text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {showCaptions ? bi("자막 끄기", "Hide captions") : bi("자막 켜기", "Show captions")}
        </button>}
        <button type="button" onClick={() => void playPreview()} className="min-h-11 min-w-11 rounded-lg px-3 text-xs text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {playing ? bi("미리보기 일시정지", "Pause preview") : bi("미리보기 재생", "Play preview")}</button>
        <button type="button" onClick={() => void playPreview(true)} className="min-h-11 min-w-11 rounded-lg px-3 text-xs text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {bi("처음부터 재생", "Replay from start")}</button>
        <button type="button" onClick={closeVideo} className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-3 text-xs text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <X size={14} aria-hidden="true" />{bi("영상 닫기", "Close video")}</button>
      </div>
      {sidecar && !captions && <p role="status" className="text-xs leading-relaxed text-fg-2">{bi("자막을 읽을 수 없어요. 첨부된 TXT 파일의 WebVTT 형식을 확인해 주세요.",
        "Captions could not be read. Check the WebVTT format in the attached TXT file.")}</p>}
      {trackError && <p role="status" className="text-xs leading-relaxed text-fg-2">{bi("이 브라우저에서 자막을 표시할 수 없어요. 전체 자막을 펼쳐 읽어 주세요.",
        "This browser cannot display captions. Open the transcript to read them.")}</p>}
      {captions && <details className="rounded-lg bg-canvas px-3 text-xs leading-relaxed text-fg">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">{bi("전체 자막 보기", "View transcript")}</summary>
        <textarea readOnly rows={7} className="mb-3 w-full min-w-0 resize-y rounded-lg border border-line bg-canvas p-2 text-fg [word-break:keep-all]"
          aria-label={bi("시간별 자막", "Timed transcript")} value={captions.transcript} />
      </details>}
    </div>}
    {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
  </li>;
}

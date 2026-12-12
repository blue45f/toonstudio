import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioAiComicDirectorSessionDocument } from "../ai/studio-ai-comic-director-session";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope } from "../ai/studio-comic-auth-scope";
import { exportComicChapter, inspectComicChapter, prepareComicChapterPublication, type ChapterFormat } from "./comic-chapter-export";

type Action = ChapterFormat | "publish" | "video";
interface Props { session: StudioAiComicDirectorSessionDocument; disabled: boolean; onOpenPublish?: (href: string) => void }

export default function ComicChapterExport({ session, disabled, onOpenPublish }: Props) {
  const bt = useBilingual("ComicChapterExport");
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<Action>();
  const [seconds, setSeconds] = useState(3);
  const [progress, setProgress] = useState(0);
  const [reviewed, setReviewed] = useState<Props["session"]>();
  const [message, setMessage] = useState("");
  useLayoutEffect(() => {
    setBusy(undefined);
    setReviewed(undefined);
    setMessage("");
    return () => { pending.current?.abort(); pending.current = null; };
  }, [session, disabled]);

  if (session.cover || !session.scenes.length) return null;
  const { ready, blocked, pages, stale } = inspectComicChapter(session);
  const checked = reviewed === session;
  const save = async (format: Action) => {
    if (pending.current || disabled || !ready || !checked) return;
    const request = new AbortController();
    pending.current = request;
    const auth = captureStudioComicAuthScope();
    const unsubscribe = abortOnStudioComicAuthScopeChange(auth, request);
    setProgress(0);
    setBusy(format);
    setMessage("");
    try {
      if (format === "publish") {
        if (!onOpenPublish) return;
        const href = await prepareComicChapterPublication(session, auth.userId, request.signal);
        request.signal.throwIfAborted();
        onOpenPublish(href);
        return;
      }
      const [file, { downloadBlob }] = await Promise.all([
        format === "video" ? import("./comic-chapter-video").then(({ exportComicChapterVideo }) =>
          exportComicChapterVideo(session, seconds, request.signal, setProgress))
          : exportComicChapter(session, format, request.signal),
        import("../export/studio-export"),
      ]);
      request.signal.throwIfAborted();
      downloadBlob(file.blob, file.fileName);
      setMessage(bt("다운로드를 시작했어요.", "Download started."));
    } catch (error) {
      if (request.signal.aborted) return;
      if (format === "video") {
        setMessage(error instanceof DOMException && error.name === "NotSupportedError"
          ? bt("이 브라우저는 WebM 저장을 지원하지 않아요. PDF나 PNG로 저장해 주세요.", "WebM is unavailable in this browser. Save as PDF or PNG.")
          : bt("영상 저장에 실패했어요. 대사를 확인하거나 컷당 시간을 줄여 다시 시도해 주세요.", "Check the dialogue or shorten each panel and retry."));
        return;
      }
      setMessage(bt("회차 파일을 만들지 못했어요. 이미지와 대사 길이, 페이지 크기를 확인해 주세요.",
        "Could not create the file. Check the images, dialogue length and page dimensions."));
    } finally {
      unsubscribe();
      if (pending.current === request) { pending.current = null; setBusy(undefined); }
    }
  };

  return <section className="mt-4 min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 text-sm [word-break:keep-all]">
    <h3 className="font-bold">{bt("회차 내보내기", "Export episode")}</h3>
    <p className="text-fg-2">{pages.length}{bt("페이지", " pages")} · {session.scenes.length}{bt("컷", " panels")} · {bt("이 기기에서 만들어요.", "Created on this device.")}</p>
    {!ready ? <p role="status" className="break-words text-fg-2">{stale
      ? bt("회차 승인 후 원고가 바뀌었어요. 현재 버전을 다시 검토해 주세요.", "This episode changed after approval. Review the current version.")
      : <>{bt("제작 보드에서 다음 컷의 최신 그림을 승인해 주세요.", "Approve the latest artwork for these panels on the production board.")} {blocked.join(", ")}</>}
    </p> : <>
      <details><summary className="min-h-11 cursor-pointer py-3">{bt("그림과 대사 확인", "Review artwork and dialogue")}</summary>
        <ol className="max-h-80 space-y-2 overflow-y-auto">{session.scenes.map((scene, index) =>
          <li key={index} className="flex items-start gap-2"><span>{index + 1}</span>
            <img loading="lazy" className="w-20 shrink-0" src={scene.imageDataUrl} alt={scene.summary} />
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{scene.dialogue}</span>
          </li>)}</ol>
      </details>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5 shrink-0" checked={checked} disabled={disabled || Boolean(busy)}
          onChange={e => setReviewed(e.target.checked ? session : undefined)} />
        {bt("이 버전의 컷 순서와 대사를 확인했어요.", "I reviewed the panel order and dialogue in this version.")}
      </label>
      <div className="flex flex-wrap gap-2">{(["pdf", "zip"] as const).map(format =>
        <button key={format} type="button" className="min-h-11 rounded-lg border border-line bg-panel px-3 font-semibold hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
          disabled={disabled || !checked || Boolean(busy)} onClick={() => void save(format)}>
          {format === "pdf" ? bt("PDF 저장", "Save PDF") : bt("페이지별 PNG ZIP 저장", "Save PNG pages as ZIP")}
        </button>)}
      </div>
      <details className="rounded-lg border border-line px-3">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{bt("회차 영상 저장", "Save episode video")}</summary>
        <p className="text-fg-2">720 × 1280 · {bt("그림과 대사를 순서대로 보여 주는 무음 영상", "Silent video of panels and dialogue in order")}</p>
        <div className="my-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">{bt("컷당 시간", "Per panel")}
            <select className="min-h-11 min-w-16 rounded-lg border border-line bg-panel px-2" value={seconds}
              onChange={e => setSeconds(Number(e.target.value))} disabled={disabled || Boolean(busy)}>
              {[2, 3, 5].map(n => <option key={n} value={n}>{n}{bt("초", "s")}</option>)}
            </select>
          </label>
          <button type="button" className="min-h-11 rounded-lg border border-line bg-panel px-3 font-semibold hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            disabled={disabled || !checked || Boolean(busy)} onClick={() => void save("video")}>
            {bt("WebM 저장", "Save WebM")} · {session.scenes.length * seconds}{bt("초", "s")}
          </button>
          {busy === "video" && <button type="button" className="min-h-11 rounded-lg border border-line px-3"
            onClick={() => { pending.current?.abort(); setMessage(bt("영상 저장을 취소했어요.", "Video export cancelled.")); }}>
            {bt("영상 저장 취소", "Cancel video export")}
          </button>}
        </div>
      </details>
      {onOpenPublish && !session.remixSourceWorkId && <>
        <button type="button" className="min-h-11 rounded-lg border border-line bg-accent px-3 font-semibold text-on-accent disabled:opacity-50"
          disabled={disabled || !checked || Boolean(busy)} onClick={() => void save("publish")}>
          {bt("게시 화면에서 새 초안 열기", "Open as a new publishing draft")}
        </button>
        <p className="text-xs text-fg-2">{bt("이 기기에서 비공개로 시작합니다. 게시 화면에서 제작 방식과 공개 범위를 확인하세요.",
          "Starts private on this device. Check credits and visibility in the publishing screen.")}</p>
      </>}
      <p role="status" className="text-fg-2">{busy === "video" ? <>{bt("영상 만드는 중", "Encoding video")} · {progress}%</>
        : busy ? bt("전체 페이지를 준비하고 있어요…", "Preparing all pages…") : message}</p>
    </>}
  </section>;
}

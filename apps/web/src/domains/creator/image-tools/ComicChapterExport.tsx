import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioAiComicDirectorSessionDocument } from "../ai/studio-ai-comic-director-session";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope } from "../ai/studio-comic-auth-scope";
import { exportComicChapter, inspectComicChapter, type ChapterFormat } from "./comic-chapter-export";

interface Props { session: StudioAiComicDirectorSessionDocument; disabled: boolean }

export default function ComicChapterExport({ session, disabled }: Props) {
  const bt = useBilingual("ComicChapterExport");
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<ChapterFormat>();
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
  const save = async (format: ChapterFormat) => {
    if (pending.current || disabled || !ready || !checked) return;
    const request = new AbortController();
    pending.current = request;
    const unsubscribe = abortOnStudioComicAuthScopeChange(captureStudioComicAuthScope(), request);
    setBusy(format);
    setMessage("");
    try {
      const [file, { downloadBlob }] = await Promise.all([
        exportComicChapter(session, format, request.signal), import("../export/studio-export"),
      ]);
      request.signal.throwIfAborted();
      downloadBlob(file.blob, file.fileName);
      setMessage(bt("다운로드를 시작했어요.", "Download started."));
    } catch {
      if (!request.signal.aborted) setMessage(bt("회차 파일을 만들지 못했어요. 이미지와 대사 길이, 페이지 크기를 확인해 주세요.",
        "Could not create the file. Check the images, dialogue length and page dimensions."));
    } finally {
      unsubscribe();
      if (pending.current === request) { pending.current = null; setBusy(undefined); }
    }
  };

  return <section className="mt-4 min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 text-sm [word-break:keep-all]">
    <h3 className="font-bold">{bt("회차 내려받기", "Download episode")}</h3>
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
      <p role="status" className="text-fg-2">{busy ? bt("전체 페이지를 준비하고 있어요…", "Preparing all pages…") : message}</p>
    </>}
  </section>;
}

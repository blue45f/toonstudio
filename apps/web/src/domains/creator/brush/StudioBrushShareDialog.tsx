import * as Dialog from "@radix-ui/react-dialog";
import { Download, FileJson, Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isShareCancellation } from "@/shared/lib/share";

import { downloadBlob } from "../export/studio-export";
import { brushFileName, writeBrushJson, type StudioSavedBrush } from "./studio-brush-library";

type PreparedBrush = { readonly state: "loading" | "failed" }
  | { readonly state: "ready"; readonly file: File };
type Notice = "sharing" | "cancelled" | "returned" | "share-failed" | "download-started" | "download-failed";

const ACTION = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60 aria-disabled:opacity-60";

function supportsFileShare(file: File): boolean {
  try {
    return typeof navigator.share === "function"
      && typeof navigator.canShare === "function"
      && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** 원본을 준비한 뒤 다음 사용자 입력에서 공유 API를 직접 호출한다. */
export function StudioBrushShareDialog({ brush, trigger, onClose }: {
  readonly brush: StudioSavedBrush;
  readonly trigger: HTMLButtonElement;
  readonly onClose: () => void;
}) {
  const bt = useBilingual("StudioBrushShareDialog");
  const [prepared, setPrepared] = useState<PreparedBrush>({ state: "loading" });
  const [prepareAttempt, setPrepareAttempt] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const active = useRef(false);
  const sharing = useRef(false);
  const shareAction = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let current = true;
    active.current = true;
    async function prepare(): Promise<void> {
      try {
        const exported = brush.originalSource
          ? await (await import("./studio-brush-original-source-store")).prepareStudioBrushSourceExport(brush)
          : brush;
        const file = new File([writeBrushJson(exported)], brushFileName(brush), { type: "application/json" });
        if (current) setPrepared({ state: "ready", file });
      } catch {
        if (current) setPrepared({ state: "failed" });
      }
    }
    void prepare();
    return () => { current = false; active.current = false; };
  }, [brush, prepareAttempt]);

  const file = prepared.state === "ready" ? prepared.file : null;
  const available = file !== null && supportsFileShare(file);
  async function shareFile(): Promise<void> {
    if (!file || sharing.current) return;
    if (!supportsFileShare(file)) { setNotice("share-failed"); return; }
    sharing.current = true;
    setNotice("sharing");
    try {
      await navigator.share({ title: brush.name, files: [file] });
      if (active.current) setNotice("returned");
    } catch (error) {
      if (active.current) setNotice(isShareCancellation(error) ? "cancelled" : "share-failed");
    } finally {
      sharing.current = false;
      if (active.current) shareAction.current?.focus({ preventScroll: true });
    }
  }

  function downloadFile(): void {
    if (!file || sharing.current) return;
    try {
      downloadBlob(file, file.name);
      setNotice("download-started");
    } catch {
      setNotice("download-failed");
    }
  }

  const status = {
    sharing: bt("시스템 공유의 응답을 기다리고 있어요.", "Waiting for system sharing to return."),
    cancelled: bt("공유 화면에서 돌아왔어요. 같은 파일을 다시 공유하거나 받을 수 있어요.", "Sharing was dismissed. You can share the same file again or download it."),
    returned: bt("시스템 공유 요청이 반환됐어요. 선택한 앱에서 파일을 확인해 주세요.", "The system share request returned. Check for the file in the app you selected."),
    "share-failed": bt("시스템 공유를 열지 못했어요. 다시 열거나 파일을 받아 주세요.", "Could not open system sharing. Try again or download the file."),
    "download-started": bt("다운로드를 요청했어요. 브라우저의 다운로드 목록에서 파일을 확인해 주세요.", "Download requested. Check for the file in your browser’s downloads."),
    "download-failed": bt("다운로드를 시작할 수 없어요. 브라우저 설정을 확인한 뒤 다시 시도해 주세요.", "Could not start the download. Check your browser settings and try again."),
  };
  const failed = notice === "share-failed" || notice === "download-failed";

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[180] bg-[oklch(0.12_0.012_70/0.72)] backdrop-blur-sm" />
        <Dialog.Content
          className="fixed bottom-0 left-1/2 z-[181] max-h-[calc(100dvh-1rem)] w-full max-w-md -translate-x-1/2 overflow-y-auto overscroll-contain rounded-t-3xl border border-line-strong bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl focus:outline-none sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-2rem)] sm:-translate-y-1/2 sm:rounded-3xl sm:p-6"
          onCloseAutoFocus={(event) => { if (trigger.isConnected) { event.preventDefault(); trigger.focus({ preventScroll: true }); } }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-lg font-bold text-fg">{bt("브러시 설정 공유", "Share brush settings")}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-fg-3">{bt("이 브러시의 설정 파일을 다른 앱에 보내거나 브라우저에서 받을 수 있어요.", "Send this brush settings file to another app or download it in your browser.")}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label={bt("공유 닫기", "Close sharing")} className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <X size={20} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div className="my-4 flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent-soft p-3">
            <FileJson size={22} className="shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 break-all">
              <p className="font-semibold text-fg">{file?.name ?? brushFileName(brush)}</p>
              <p className="text-sm text-fg-3">{bt("브러시 설정 JSON", "Brush settings JSON")}</p>
            </div>
          </div>
          {prepared.state === "loading" ? <p role="status" className="text-sm text-fg-3">{bt("설정 파일을 준비하고 있어요.", "Preparing the settings file.")}</p> : null}
          {prepared.state === "failed" ? (
            <>
              <p role="alert" className="mb-3 text-sm text-bad">{bt("설정 파일을 준비할 수 없어요. 원본 자료가 이 브라우저에 있는지 확인해 주세요.", "Could not prepare the settings file. Check that the original asset is available in this browser.")}</p>
              <button type="button" className={ACTION} onClick={() => { setPrepared({ state: "loading" }); setPrepareAttempt((n) => n + 1); }}>{bt("파일 다시 준비", "Prepare file again")}</button>
            </>
          ) : null}
          {file ? (
            <>
              {!available ? <p className="mb-3 text-sm text-fg-3">{bt("이 브라우저에서는 JSON 파일 공유 지원을 확인할 수 없어요.", "This browser could not confirm support for sharing JSON files.")}</p> : null}
              <div className="flex flex-wrap gap-2">
                {available ? <button ref={shareAction} type="button" className={`${ACTION} bg-accent text-on-accent`} aria-disabled={notice === "sharing" || undefined} onClick={() => void shareFile()}><Share2 size={16} aria-hidden="true" />{bt("시스템 공유 열기", "Open system sharing")}</button> : null}
                <button type="button" className={`${ACTION} ${available ? "text-fg" : "bg-accent text-on-accent"}`} disabled={notice === "sharing"} onClick={downloadFile}><Download size={16} aria-hidden="true" />{bt("파일 받기", "Download file")}</button>
              </div>
              {notice ? <p role={failed ? "alert" : "status"} className={`mt-3 text-sm ${failed ? "text-bad" : "text-fg-2"}`}>{status[notice]}</p> : null}
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

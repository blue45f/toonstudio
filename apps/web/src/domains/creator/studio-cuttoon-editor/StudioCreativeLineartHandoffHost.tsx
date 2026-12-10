import { useContext, useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { appendStudioCreativeLineart, studioLineartCurrentPage, studioLineartEditorReady, type StudioLineartEditor } from "./studio-creative-lineart-append";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 py-2 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** 라이브러리에서 원고를 연 것만으로 변경하지 않는다. 현재 페이지의 명시적 확인만 삽입을 시작한다. */
export function StudioCreativeLineartHandoffHost({ id, editor }: { readonly id: string; readonly editor: StudioLineartEditor }) {
  const bt = useBilingual("studio.creative.lineartHandoff");
  const document = useContext(StudioDocumentLayoutContext);
  const current = useRef({ editor, documentKey: document?.documentKey ?? null });
  current.current = { editor, documentKey: document?.documentKey ?? null };
  const running = useRef<AbortController | null>(null);
  const scope = JSON.stringify([editor.studioAuthUserId, editor.workId, editor.currentPageId, editor.pagesHi, editor.masterEditMode,
    editor.pageEditLocked, editor.collaborationDocumentLocked, editor.importWorkspaceReady, document?.documentKey]);
  const [progress, setProgress] = useState<{ scope: string; phase: "idle" | "busy" | "done" | "closed" }>({ scope, phase: "idle" });
  const [message, setMessage] = useState("");
  const [completedCount, setCompletedCount] = useState(0);
  const pending = studioLineartHandoffs.get(id, editor.studioAuthUserId);
  const setPhase = (next: typeof progress.phase) => setProgress({ scope, phase: next });
  const page = studioLineartCurrentPage(editor);
  const currentBinding = page && document?.documentKey ? JSON.stringify([
    editor.studioAuthUserId, document.documentKey, editor.workId, page.id, page.canvasH,
  ]) : null;
  const targetMatches = pending?.binding === null || pending?.binding === currentBinding;
  const completedHere = pending?.applied && targetMatches;
  const phase = completedHere ? "done" : progress.scope === scope ? progress.phase : "idle";
  const ready = studioLineartEditorReady(editor) && Boolean(document?.documentKey) && targetMatches;
  useLayoutEffect(() => () => { running.current?.abort(); running.current = null; },
    [id, editor.studioAuthUserId, editor.workId, editor.currentPageId, editor.pagesHi, editor.masterEditMode,
      editor.pageEditLocked, editor.collaborationDocumentLocked, editor.importWorkspaceReady, document?.documentKey]);

  async function insert() {
    if (!ready || running.current || !pending || pending.applied) return;
    const controller = new AbortController(); running.current = controller;
    setPhase("busy"); setMessage("");
    try {
      const result = await appendStudioCreativeLineart({ id, editor: () => current.current.editor,
        documentKey: () => current.current.documentKey, signal: controller.signal });
      if (running.current !== controller) return;
      setCompletedCount(result.count); setPhase("done");
      current.current.editor.setSelectedId(result.firstId); current.current.editor.setTool("select");
    } catch (cause) {
      if (running.current !== controller) return;
      if (studioLineartHandoffs.get(id, editor.studioAuthUserId)?.applied) setPhase("done");
      else { setPhase("idle"); setMessage(cause instanceof Error ? cause.message : String(cause)); }
    } finally { if (running.current === controller) running.current = null; }
  }
  if (!pending || phase === "closed" || (pending.applied && !completedHere)) return null;
  const working = phase === "busy" && running.current !== null;
  return <section data-studio-creative-lineart-handoff="true" aria-label={bt("선화 전달", "Line art handoff")}
    className="fixed inset-x-3 z-[70] mx-auto grid max-w-3xl gap-2 overflow-y-auto overscroll-contain break-keep rounded-xl border border-line bg-panel p-3 text-sm text-fg shadow-xl"
    style={{ top: "calc(max(var(--studio-immersive-menubar-block, 4.25rem), env(safe-area-inset-top, 0px)) + 0.75rem)",
      maxHeight: "calc(100dvh - max(var(--studio-immersive-menubar-block, 4.25rem), env(safe-area-inset-top, 0px)) - env(safe-area-inset-bottom, 0px) - 1.5rem)" }}>
    <h2 className="font-semibold">{bt("제작 결과를 편집 가능한 선화로", "Trace the result into editable line art")}</h2>
    <p className="break-words text-fg-2">{pending.name}</p>
    {phase === "done" ? <p role="status">{bt(`선화 조각 ${completedCount || pending.result?.elements.length || 0}개를 페이지에 추가했어요. 원고의 실행 취소로 되돌릴 수 있어요. 저장 상태는 원고에서 확인해 주세요.`, `Added ${completedCount || pending.result?.elements.length || 0} line art pieces. Use manuscript undo to revert. Check the manuscript's save status.`)}</p>
      : <>
        <p>{bt("어두운 영역을 단색 채움 패스로 트레이싱해 점을 편집할 수 있어요. 최대 1024픽셀로 분석하므로 색상과 작은 디테일은 단순화됩니다.", "Traces dark regions into single-color filled paths with editable points. Analysis uses up to 1024 pixels per side, simplifying color and small details.")}</p>
        <p className="text-fg-2">{bt("원본 이미지는 유지해요. 전달은 이 탭에서 10분간 유효하며 새로고침하면 사라져요.", "The original image is preserved. This handoff lasts ten minutes in this tab and is cleared on reload.")}</p>
        <p>{bt("추가할 원고", "Destination manuscript")}: {editor.title || bt("제목 없는 원고", "Untitled manuscript")} · {bt("현재 페이지", "Current page")} {page ? (editor.pagesHistoryRef.current[editor.pagesHiRef.current]?.findIndex((item) => item.id === page.id) ?? -1) + 1 : "—"}</p>
        {!ready ? <p role="status">{targetMatches ? bt("같은 계정으로 저장 원고의 편집 가능한 페이지를 열어 주세요. 마스터 페이지에서는 추가할 수 없어요.", "Open an editable page of a saved manuscript with the same account. Master pages are unavailable.") : bt("처음 트레이싱을 시작한 원고·페이지에서 다시 시도해 주세요. 원본과 완료된 트레이싱은 다운로드할 수 있어요.", "Retry on the manuscript and page where tracing started. The original and completed trace remain available to download.")}</p> : null}
        {working ? <p role="status">{bt("선화를 트레이싱하는 중…", "Tracing line art…")}</p> : null}
        {message && progress.scope === scope ? <p role="alert">{message}</p> : null}
      </>}
    <div className="flex flex-wrap gap-2">
      {phase !== "done" ? <button type="button" className={BUTTON} disabled={!ready || working || pending.applied} onClick={() => void insert()}>{bt("이 페이지에 추가", "Add to this page")}</button> : null}
      {working ? <button type="button" className={BUTTON} onClick={() => { running.current?.abort(); running.current = null; setPhase("idle"); setMessage(bt("트레이싱을 취소했어요. 원본은 유지했어요.", "Tracing cancelled. The original is preserved.")); }}>{bt("트레이싱 취소", "Cancel tracing")}</button> : null}
      <button type="button" className={BUTTON} onClick={() => download(pending.blob, pending.name)}>{bt("원본 다운로드", "Download original")}</button>
      {pending.result ? <button type="button" className={BUTTON} onClick={() => download(new Blob([pending.result?.svg ?? ""], { type: "image/svg+xml" }), "traced-lineart.svg")}>{bt("트레이싱 SVG 다운로드", "Download traced SVG")}</button> : null}
      <button type="button" className={BUTTON} onClick={() => { running.current?.abort(); running.current = null; studioLineartHandoffs.discard(id, editor.studioAuthUserId); setPhase("closed"); }}>{bt("전달 닫기", "Close handoff")}</button>
    </div>
  </section>;
}

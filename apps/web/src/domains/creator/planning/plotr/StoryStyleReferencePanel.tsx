import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrDocumentState } from "./plotr-types";
import { readStoryImageFile } from "./story-image-raster";
import { storyImageFingerprint } from "./story-image-generation";

export function StoryStyleReferencePanel({ document, onChange, disabled = false }: {
  readonly document: PlotrDocumentState; readonly onChange: (document: PlotrDocumentState) => void; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.styleReferences");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const latest = useRef({ document, onChange, disabled }); latest.current = { document, onChange, disabled };
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const sources = document.artStyle.referenceImages ?? [];
  const upload = async (files: readonly File[]) => {
    if (busy || disabled || !files.length) return;
    setError(null);
    if (sources.length + files.length > 3) { setError(bt("화풍 참조는 최대 3장까지 첨부할 수 있어요.", "Attach at most three style references.")); return; }
    const fingerprint = storyImageFingerprint([document.projectId, sources]);
    const controller = new AbortController(); pending.current = controller; setBusy(true);
    try {
      const additions: string[] = []; for (const file of files) additions.push(await readStoryImageFile(file, controller.signal));
      if (controller.signal.aborted || pending.current !== controller || latest.current.disabled) return;
      const current = latest.current.document;
      if (fingerprint !== storyImageFingerprint([current.projectId, current.artStyle.referenceImages ?? []])) throw new Error(bt("화풍 참조가 바뀌어 업로드를 적용하지 않았어요. 다시 첨부해 주세요.", "Style references changed. Attach the images again."));
      if (new Set([...sources, ...additions]).size !== sources.length + additions.length) throw new Error(bt("같은 이미지가 중복되어 있어요.", "The same image is attached more than once."));
      latest.current.onChange({ ...current, artStyle: { ...current.artStyle, referenceImages: [...sources, ...additions] }, updatedAtIso: new Date().toISOString() });
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("화풍 참조를 가져오지 못했어요.", "Could not import style references.")); }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); } }
  };
  return <section aria-label={bt("화풍 참조 이미지", "Style reference images")} className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{bt("참조의 선화·색감·채색만 생성에 전달해요. 인물과 구도는 별도 참조를 따르며, 기존 이미지에는 화풍 변경을 실행해야 반영돼요.", "References guide line work, color and rendering. Character and composition references remain separate. Use Restyle to apply changes to an existing image.")}</p>
    <div className="grid grid-cols-3 gap-2">{sources.map((source, index) => <div key={`${index}:${source.length}`} className="min-w-0 space-y-1">
      <img src={source} alt={bt(`화풍 참조 ${index + 1}`, `Style reference ${index + 1}`)} className="aspect-square w-full rounded object-contain" onError={() => setError(bt("화풍 참조를 표시하지 못했어요. 원본 파일을 확인해 주세요.", "A style reference could not be displayed. Check its original file."))} />
      <button type="button" disabled={disabled || busy} className="min-h-11 w-full rounded-lg border border-line bg-panel px-1 text-xs disabled:opacity-50" aria-label={bt(`화풍 참조 ${index + 1} 삭제`, `Remove style reference ${index + 1}`)} onClick={() => onChange({ ...document, artStyle: { ...document.artStyle, referenceImages: sources.filter((_, i) => i !== index) }, updatedAtIso: new Date().toISOString() })}>{bt("삭제", "Remove")}</button>
    </div>)}</div>
    <label className="grid min-h-11 gap-1">{bt(`화풍 참조 첨부 (${sources.length}/3)`, `Attach style references (${sources.length}/3)`)}<input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={disabled || busy || sources.length >= 3} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg" onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void upload(files); }} /></label>
    {busy && <p role="status">{bt("화풍 참조를 확인하고 있어요…", "Checking style references…")}</p>}{error && <p role="alert" className="break-words">{error}</p>}
  </section>;
}

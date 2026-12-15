import { useLayoutEffect, useRef, useState } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrDocumentState } from "./story-beat-types";
import { readStoryImageFile } from "./story-image-raster";
import { storyImageFingerprint } from "./story-image-generation";
import { storyDocumentContentKey } from "./story-document-validation";
import type { StoryStyleDocumentChange } from "./story-style-recipe";
import { StoryStyleRecipePanel } from "./StoryStyleRecipePanel";
import { useStoryStyleAuth } from "./use-story-style-auth";

export function StoryStyleReferencePanel({ document, onChange, disabled = false, readCurrent }: {
  readonly document: PlotrDocumentState; readonly onChange: StoryStyleDocumentChange; readonly disabled?: boolean;
  readonly readCurrent?: () => PlotrDocumentState;
}) {
  const bt = useBilingual("studio.story.styleReferences");
  const { actorId, authRevision } = useStoryStyleAuth(); const boundary = JSON.stringify([document.projectId, actorId, authRevision]);
  const [busyBoundary, setBusy] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ boundary: string; text: string } | null>(null);
  const busy = busyBoundary === boundary; const error = errorState?.boundary === boundary ? errorState.text : null;
  const setError = (text: string | null) => setErrorState(text ? { boundary, text } : null);
  const latest = useRef({ document, onChange, disabled, readCurrent }); latest.current = { document, onChange, disabled, readCurrent };
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { pending.current?.abort(); pending.current = null; }, [boundary]);
  const sources = document.artStyle.referenceImages ?? [];
  const readDocument = () => latest.current.readCurrent?.() ?? latest.current.document;
  const changeReferences = async (prepare: (signal: AbortSignal, current: readonly string[]) => Promise<readonly string[]>) => {
    if (pending.current || latest.current.disabled || actorId !== getAuthUserId() || authRevision !== getAuthSessionRevision()) return;
    const initial = readDocument(); const startingActor = actorId; const startingAuthRevision = authRevision;
    const fingerprint = storyImageFingerprint([initial.projectId, initial.artStyle.referenceImages ?? []]);
    const controller = new AbortController(); pending.current = controller; setBusy(boundary); setError(null);
    const guard = () => pending.current === controller && !controller.signal.aborted && !latest.current.disabled && startingActor === getAuthUserId() && startingAuthRevision === getAuthSessionRevision()
      && fingerprint === storyImageFingerprint([readDocument().projectId, readDocument().artStyle.referenceImages ?? []]);
    try {
      const references = await prepare(controller.signal, initial.artStyle.referenceImages ?? []);
      if (!guard()) throw new Error(bt("화풍 참조가 바뀌어 변경을 적용하지 않았어요. 다시 시도해 주세요.", "Style references changed. The change was not applied. Try again."));
      if (references.length > 3 || new Set(references).size !== references.length) throw new Error(bt("화풍 참조는 서로 다른 이미지 3장까지 첨부할 수 있어요.", "Attach at most three distinct style references."));
      const current = readDocument(); const beforeKey = storyDocumentContentKey(current);
      const commitGuard = () => guard() && storyDocumentContentKey(readDocument()) === beforeKey;
      const accepted = await latest.current.onChange({ ...current, artStyle: { ...current.artStyle, referenceImages: references }, updatedAtIso: new Date().toISOString() }, commitGuard);
      if (accepted === false) throw new Error(bt("화풍 참조 변경을 저장하지 못했어요. 원본 파일을 유지하고 다시 시도해 주세요.", "The style reference change could not be saved. Keep the original file and try again."));
    } catch (cause) { if (!controller.signal.aborted && pending.current === controller) setError(cause instanceof Error ? cause.message : bt("화풍 참조를 가져오지 못했어요.", "Could not import style references.")); }
    finally { if (pending.current === controller) { pending.current = null; setBusy(null); } }
  };
  const upload = async (files: readonly File[]) => {
    if (!files.length) return;
    if (sources.length + files.length > 3) { setError(bt("화풍 참조는 최대 3장까지 첨부할 수 있어요.", "Attach at most three style references.")); return; }
    await changeReferences(async (signal, current) => {
      const additions: string[] = [];
      for (const file of files) additions.push(await readStoryImageFile(file, signal));
      return [...current, ...additions];
    });
  };
  return <section aria-label={bt("화풍 참조 이미지", "Style reference images")} className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{bt("참조의 선화·색감·채색만 생성에 전달해요. 인물과 구도는 별도 참조를 따르며, 기존 이미지에는 화풍 변경을 실행해야 반영돼요.", "References guide line work, color and rendering. Character and composition references remain separate. Use Restyle to apply changes to an existing image.")}</p>
    <div className="grid grid-cols-3 gap-2">{sources.map((source, index) => <div key={`${index}:${source.length}`} className="min-w-0 space-y-1">
      <img src={source} alt={bt(`화풍 참조 ${index + 1}`, `Style reference ${index + 1}`)} className="aspect-square w-full rounded object-contain" onError={() => setError(bt("화풍 참조를 표시하지 못했어요. 원본 파일을 확인해 주세요.", "A style reference could not be displayed. Check its original file."))} />
      <button type="button" disabled={disabled || busy} className="min-h-11 w-full rounded-lg border border-line bg-panel px-1 text-xs disabled:opacity-50" aria-label={bt(`화풍 참조 ${index + 1} 삭제`, `Remove style reference ${index + 1}`)} onClick={() => void changeReferences(async (_signal, current) => current.filter((_, i) => i !== index))}>{bt("삭제", "Remove")}</button>
    </div>)}</div>
    <label className="grid min-h-11 gap-1">{bt(`화풍 참조 첨부 (${sources.length}/3)`, `Attach style references (${sources.length}/3)`)}<input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={disabled || busy || sources.length >= 3} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg" onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void upload(files); }} /></label>
    {busy && <p role="status">{bt("화풍 참조를 확인하고 있어요…", "Checking style references…")}</p>}{error && <p role="alert" className="break-words">{error}</p>}
    <StoryStyleRecipePanel document={document} onChange={onChange} readCurrent={readCurrent} disabled={disabled || busy} />
  </section>;
}

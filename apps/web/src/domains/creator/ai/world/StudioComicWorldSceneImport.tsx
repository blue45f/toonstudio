import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioAiComicDirectorSessionDocument } from "../studio-ai-comic-director-session";
import { studioComicWorldDraftFromScene } from "./studio-comic-world-draft";
import { StudioComicWorldDraftButton } from "./StudioComicWorldDraftButton";

export function StudioComicWorldSceneImport({ session, disabled }: {
  readonly session: StudioAiComicDirectorSessionDocument;
  readonly disabled?: boolean;
}) {
  const bt = useBilingual("StudioComicWorldSceneImport");
  const sources = session.scenes.flatMap((scene, index) => {
    const source = studioComicWorldDraftFromScene(scene, index);
    return source ? [{ index, source: { ...source, id: `${session.id}:${source.id}` } }] : [];
  });
  return <section aria-label={bt("완성한 컷에서 장소 저장", "Save places from completed panels")} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-4 [word-break:keep-all]">
    <h3 className="text-sm font-bold">{bt("완성한 컷에서 장소 저장", "Save places from completed panels")}</h3>
    <p className="text-sm text-fg-2">{bt("현재 선택한 그림과 원문을 새 장소 초안으로 가져와 검토할 수 있어요. 원본 컷과 그림 후보는 유지돼요.", "Review the currently selected artwork and source text as a new place draft. The original panel and artwork candidates stay intact.")}</p>
    {!sources.length && <p className="text-sm text-fg-2">{bt("현재 선택한 완성 그림이 없어요. 편집기에서 그림 후보를 선택한 뒤 돌아와 주세요.", "No completed artwork is currently selected. Select a candidate in the editor, then return.")}</p>}
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">{sources.map(({ index, source }) => <article key={index} className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-3">
      <h4 className="text-sm font-semibold">{bt(`${index + 1}번 컷`, `Panel ${index + 1}`)}</h4>
      <img src={source.referenceImage ?? undefined} alt={bt(`${index + 1}번 컷의 현재 선택 그림`, `Currently selected artwork for panel ${index + 1}`)} className="max-h-48 w-full rounded-lg object-contain" loading="lazy" />
      <StudioComicWorldDraftButton source={source} disabled={disabled} label={bt(`${index + 1}번 컷을 장소 초안으로 검토`, `Review panel ${index + 1} as a place draft`)} />
    </article>)}</div>
  </section>;
}

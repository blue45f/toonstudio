import { isAllowedImageDataUrl } from "@toonstudio/contracts/image-attach";
import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import type { StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioComicScenePlacePicker, type StudioComicWorldScenePatch } from "./StudioComicScenePlacePicker";
import type { StudioComicWorldLibrary } from "./studio-comic-world-scene";

export function StudioComicWorldSceneList({ scenes, library, disabled, onChange, selection }: {
  readonly scenes: readonly ScenarioPreviewItem[];
  readonly library: StudioComicWorldLibrary;
  readonly disabled?: boolean;
  readonly selection?: StudioComicWorldSelection;
  readonly onChange: (index: number, issued: ScenarioPreviewItem, patch: StudioComicWorldScenePatch) => Promise<void>;
}) {
  const bt = useBilingual("StudioComicWorldSceneList");
  if (scenes.length === 0) return null;
  return <ol aria-label={bt("컷 구성 미리보기", "Panel plan preview")} className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
    {scenes.map((scene, index) => <li key={index} className="min-w-0 space-y-2 rounded-xl border border-line bg-card p-3 [overflow-wrap:anywhere] [word-break:keep-all]">
      <h3 className="mb-2 text-sm font-bold">{index + 1}{bt("컷", ". panel")} · {scene.summary}</h3>
      {scene.sourceScript && <p className="text-xs text-fg-2">{formatI18nTemplate(
        bt("원고 {page}페이지 · {panel}컷", "Source page {page} · panel {panel}"),
        { page: scene.sourceScript.page, panel: scene.sourceScript.panel },
      )}</p>}
      {isAllowedImageDataUrl(scene.imageDataUrl) && <img src={scene.imageDataUrl} alt={bt("선택한 컷 그림", "Selected panel artwork")}
        className="max-h-48 w-full rounded-lg object-contain" loading="lazy" />}
      {scene.dialogue && <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-3 text-fg-2 focus-visible:outline-2 focus-visible:outline-accent">{bt("대사 확인", "Review dialogue")}</summary>
        <pre className="whitespace-pre-wrap font-sans leading-relaxed">{scene.dialogue}</pre>
      </details>}
      <StudioComicScenePlacePicker library={library} scene={scene} disabled={disabled} selection={selection}
        onChange={patch => onChange(index, scene, patch)} />
    </li>)}
  </ol>;
}

import type { ScenarioPreviewItem } from "../../studio-scenario-layout";
import type { StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
  return <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
    {scenes.map((scene, index) => <article key={index} className="min-w-0 rounded-xl border border-line bg-card p-3 [overflow-wrap:anywhere] [word-break:keep-all]">
      <h3 className="mb-2 text-sm font-bold">{index + 1}{bt("컷", ". panel")} · {scene.summary}</h3>
      <StudioComicScenePlacePicker library={library} scene={scene} disabled={disabled} selection={selection}
        onChange={patch => onChange(index, scene, patch)} />
    </article>)}
  </div>;
}

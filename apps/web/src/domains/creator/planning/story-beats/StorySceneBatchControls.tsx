import { Clapperboard, Play } from "lucide-react";
import { useState } from "react";
import { storyProductionScenes, storySceneCutIds } from "./story-scene-batch";
import { storyEmptyCutsForBatch } from "./use-story-image-generation";

import type { PlotrDocumentState } from "./story-beat-types";

const BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export function StorySceneBatchControls({ document, initialSceneId, selectedCutIds, disabled, onAssign, onGenerate }: {
  readonly document: PlotrDocumentState;
  readonly initialSceneId?: string;
  readonly selectedCutIds: readonly string[];
  readonly disabled: boolean;
  readonly onAssign: (sceneId: string | null) => void;
  readonly onGenerate: (sceneId: string) => void;
}) {
  const [requestedSceneId, setRequestedSceneId] = useState(initialSceneId ?? "");
  const scenes = storyProductionScenes(document);
  const scene = scenes.find((item) => item.id === requestedSceneId);
  const sceneId = scene?.id ?? "";
  const memberIds = sceneId ? storySceneCutIds(document, sceneId) : [];
  const ready = storyEmptyCutsForBatch(document.cuts, memberIds).length;
  const selected = new Set(selectedCutIds);
  const selectedCount = document.cuts.filter((cut) => selected.has(cut.id)).length;
  const hasAssignedSelection = document.cuts.some((cut) => selected.has(cut.id) && cut.productionSceneId);

  if (scenes.length === 0 && !hasAssignedSelection) return null;

  return (
    <section aria-label="장면별 콘티 작업" className="space-y-2 rounded-xl border border-line bg-panel p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
        <Clapperboard size={16} aria-hidden="true" /> 장면별 콘티
      </h3>
      <p className="text-xs leading-relaxed text-fg-2">
        장면 지도에서 만든 장면에 컷을 묶고, 선택한 장면의 빈 컷만 채워요. 기존 그림은 건드리지 않아요.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-0 max-w-full text-xs text-fg-2">
          <span className="sr-only">작업할 장면</span>
          <select value={sceneId} onChange={(event) => setRequestedSceneId(event.target.value)}
            className="min-h-11 max-w-full rounded-lg border border-line bg-card px-3 text-fg">
            <option value="">장면을 고르세요</option>
            {scenes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.titleKo || "이름 없는 장면"} · {document.spatialBoard.boards[item.boardId]?.titleKo}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={`${BUTTON} border-line bg-card text-fg`}
          disabled={disabled || !sceneId || selectedCount === 0} onClick={() => onAssign(sceneId)}>
          선택 {selectedCount}컷 연결
        </button>
        {hasAssignedSelection ? (
          <button type="button" className={`${BUTTON} border-line bg-card text-fg`}
            disabled={disabled} onClick={() => onAssign(null)}>선택 컷 연결 해제</button>
        ) : null}
        <button type="button" className={`${BUTTON} border-accent bg-accent text-on-accent`}
          disabled={disabled || ready === 0} onClick={() => onGenerate(sceneId)}>
          <Play size={14} aria-hidden="true" /> 이 장면의 빈 컷 생성 ({ready}컷)
        </button>
      </div>
      {scene ? (
        <p role="status" className="break-words text-xs font-medium text-fg-2">
          {scene.titleKo || "이름 없는 장면"} · 연결 {memberIds.length}컷 · 이번 요청 {ready}컷
        </p>
      ) : null}
    </section>
  );
}

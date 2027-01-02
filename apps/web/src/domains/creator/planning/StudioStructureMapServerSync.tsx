/**
 * 구조 지도를 서버 문서와 연결한다. 기기 저장은 오프라인 사본으로 남기고,
 * 서버 리비전이 팀 작업의 기준이 된다. 검토·게스트는 읽기 전용이다.
 */
import { Suspense, useState } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioProjectDocumentSyncBar } from "../project/StudioProjectDocumentSyncBar";
import { useStudioProjectDocumentSync } from "../project/use-studio-project-document-sync";
import {
  createStoryStructureMap,
  normalizeStoryStructureMap,
  type StoryStructureMap,
} from "./story-structure-map-model";
import {
  loadStoryStructureMap,
  saveStoryStructureMap,
  storyStructureMapStorageKey,
} from "./story-structure-map-storage";

const LazyStoryStructureMap = lazyRetry(() => import("./StudioStoryStructureMap").then((m) => ({ default: m.StudioStoryStructureMap })), "StudioStoryStructureMap");

export function StudioStructureMapServerSync(props: {
  readonly ownerId: string;
  readonly projectId: string;
}) {
  const storageKey = storyStructureMapStorageKey(props.projectId);
  const [map, setMap] = useState<StoryStructureMap>(
    () => loadStoryStructureMap(storageKey) ?? createStoryStructureMap("새 작품"),
  );
  const sync = useStudioProjectDocumentSync({
    kind: "story-structure-map",
    ownerId: props.ownerId,
    projectId: props.projectId,
    document: map,
    onRemoteDocument: (document) => {
      const next = normalizeStoryStructureMap(document);
      setMap(next);
      saveStoryStructureMap(storageKey, next);
    },
  });
  const readOnly = sync.permissions !== null && !sync.canWrite;
  return (
    <div className="space-y-2">
      <StudioProjectDocumentSyncBar kind="story-structure-map" sync={sync} />
      <fieldset disabled={readOnly} className="min-w-0">
        <Suspense fallback={<p role="status" className="rounded-xl border border-line bg-panel p-4 text-xs text-fg-2">구조 지도를 불러오는 중…</p>}>
          <LazyStoryStructureMap
            value={map}
            readOnly={readOnly}
            onChange={(next) => { setMap(next); saveStoryStructureMap(storageKey, next); }}
          />
        </Suspense>
      </fieldset>
    </div>
  );
}

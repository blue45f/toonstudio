import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { EasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { easyComicAssetUrls } from "./easy-comic-artwork-assets";
import type { EasyComicLibraryController } from "./easy-comic-project-controller";
import { loadEasyComicAssets } from "./easy-comic-project-storage";

interface LoadedArtwork {
  readonly controller: EasyComicLibraryController;
  readonly key: string;
  readonly assets: readonly EasyComicArtworkAsset[];
  readonly failed: boolean;
}
const EMPTY: readonly EasyComicArtworkAsset[] = [];

/** 주 보관함의 수명·자동 저장·revision을 그대로 사용한다. 별도 프로젝트 사본은 만들지 않는다. */
export function useEasyComicProject(controller: EasyComicLibraryController) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [loaded, setLoaded] = useState<LoadedArtwork | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ids = state.project.panels.flatMap(panel => panel.artwork ? [panel.artwork.assetId] : []);
  const key = JSON.stringify([state.project.id, ids]);
  const hasArtwork = ids.length > 0;
  useEffect(() => {
    controller.activate();
    void controller.load();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const snapshot = controller.getSnapshot();
      if (snapshot.dirty || snapshot.saving) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => { window.removeEventListener("beforeunload", beforeUnload); controller.dispose(); };
  }, [controller]);
  useEffect(() => {
    if (state.phase !== "ready" || !hasArtwork) return;
    let cancelled = false;
    const current = () => !cancelled && controller.isActive();
    void loadEasyComicAssets(controller.actorId, controller.getSnapshot().project, { canAccess: current }).then(assets => {
      if (current()) setLoaded({ controller, key, assets, failed: false });
    }).catch(() => {
      if (current()) setLoaded({ controller, key, assets: EMPTY, failed: true });
    });
    return () => { cancelled = true; };
  }, [controller, key, hasArtwork, state.phase, attempt]);
  const matching = loaded?.controller === controller && loaded.key === key ? loaded : null;
  const assets = hasArtwork ? matching?.assets ?? EMPTY : EMPTY;
  const assetDataUrls = useMemo(() => easyComicAssetUrls(assets), [assets]);
  return {
    state, assets, assetDataUrls, loadingAssets: hasArtwork && !matching, assetError: hasArtwork && matching?.failed,
    retryAssets: () => { setLoaded(null); setAttempt(previous => previous + 1); },
  };
}

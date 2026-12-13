import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { AssetShelfEntry } from "./StudioBg3dAssetShelf";

interface ShelfState {
  readonly scope: string;
  readonly placedAssetIds: readonly string[];
  readonly pendingAssetId: string | null;
  readonly placementNotice: string | null;
}

function emptyShelf(scope: string): ShelfState {
  return { scope, placedAssetIds: [], pendingAssetId: null, placementNotice: null };
}

/** 소재장을 닫았다 열어도 진행 중인 작업은 한 번만 실행하고, 다른 장면에 결과를 표시하지 않는다. */
export function useStudioBg3dShelfPlacement(
  scope: string,
  insert: ((entry: AssetShelfEntry) => boolean | Promise<boolean>) | undefined,
  notify: (notice: string) => void,
) {
  const bt = useBilingual("StudioBg3dAssetShelf");
  const request = useRef<symbol | null>(null);
  const [saved, setSaved] = useState<ShelfState>(() => emptyShelf(scope));
  const state = saved.scope === scope ? saved : emptyShelf(scope);
  if (saved.scope !== scope) setSaved(state);
  useEffect(() => () => { request.current = null; }, [scope]);

  const place = async (entry: AssetShelfEntry) => {
    if (!insert || request.current) return;
    const current = Symbol(entry.id);
    request.current = current;
    const label = bt(entry.titleKo, entry.titleEn);
    const pending = bt(`“${label}” 배치 중…`, `Placing "${label}"…`);
    const remaining = state.placedAssetIds.filter(id => id !== entry.id);
    setSaved({ scope, placedAssetIds: remaining, pendingAssetId: entry.id, placementNotice: pending });
    notify(pending);
    let placed: boolean;
    try {
      const result = insert(entry);
      placed = (typeof result === "boolean" ? result : await result) === true;
    } catch {
      placed = false;
    }
    if (request.current !== current) return;
    request.current = null;
    const notice = placed
      ? bt(`“${label}” 항목을 현재 3D 장면에 배치했어요.`, `Placed "${label}" into the active 3D scene.`)
      : bt(`“${label}” 배치에 실패했어요. 같은 카드를 눌러 다시 시도하세요.`, `Could not place "${label}". Select the card to retry.`);
    setSaved({
      scope,
      pendingAssetId: null,
      placementNotice: notice,
      placedAssetIds: placed ? [...remaining, entry.id] : remaining,
    });
    notify(notice);
  };

  return {
    placedAssetIds: state.placedAssetIds,
    pendingAssetId: state.pendingAssetId,
    placementNotice: state.placementNotice,
    onInsertAsset: insert ? place : undefined,
  };
}

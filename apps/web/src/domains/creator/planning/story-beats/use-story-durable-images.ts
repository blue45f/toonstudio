import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { listeners as sessionListeners } from "@/domains/auth/public/session/auth-session-store";
import { subscribeUnifiedAiAux } from "@/shared/ai/unified-ai-settings";
import { personalInferenceScope } from "../../ai/personal-inference-client";
import type { PlotrDocumentState } from "./story-beat-types";
import { createStoryDurableStorage, storyImageReceiptActive } from "./story-durable-image-storage";
import { createStoryDurableImageManager } from "./story-durable-image-manager";

function subscribe(listener: () => void) {
  const stop = subscribeUnifiedAiAux(listener); sessionListeners.add(listener); window.addEventListener("storage", listener);
  return () => { stop(); sessionListeners.delete(listener); window.removeEventListener("storage", listener); };
}
export function useStoryDurableImages(document: PlotrDocumentState, onChange: (document: PlotrDocumentState, guard?: () => boolean) => boolean | void | Promise<boolean | void>, readOnly = false, readCurrent?: () => PlotrDocumentState) {
  const scope = useSyncExternalStore(subscribe, personalInferenceScope, personalInferenceScope);
  const latest = useRef({ document, onChange, readOnly, readCurrent }); latest.current = { document, onChange, readOnly, readCurrent };
  const mounted = useRef(true);
  const projectId = document.projectId;
  const manager = useMemo(() => createStoryDurableImageManager({ scope, projectId, storage: createStoryDurableStorage(scope, projectId),
    current: () => personalInferenceScope() === scope && (latest.current.readCurrent?.() ?? latest.current.document).projectId === projectId,
    // 제품 원고의 권위 ref는 React props보다 먼저 갱신되므로 결과 검증·병합 때 직접 읽는다.
    read: () => latest.current.readCurrent?.() ?? latest.current.document,
    apply: async (next, guard) => { if (latest.current.readOnly || guard?.() === false) return false; return await latest.current.onChange(next, guard) !== false; },
  }), [scope, projectId]);
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
  useLayoutEffect(() => {
    mounted.current = true; manager.activate();
    return () => { mounted.current = false; manager.dispose(); };
  }, [manager]);
  useEffect(() => {
    const refresh = async () => {
      if (window.document.hidden || manager.getSnapshot().busy) return;
      await manager.load();
      if (!mounted.current) return;
      const active = manager.getSnapshot().receipts.find(storyImageReceiptActive);
      if (active) await manager.refresh(active.id); // 재접속은 GET 조회만 하며 자동 제출하지 않는다.
    };
    void refresh(); const timer = setInterval(() => { void refresh(); }, 10_000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [manager]);
  async function download(id: string) {
    const blob = await manager.download(id);
    if (!blob || !mounted.current || personalInferenceScope() !== scope || (latest.current.readCurrent?.() ?? latest.current.document).projectId !== projectId) return;
    const url = URL.createObjectURL(blob); const anchor = window.document.createElement("a");
    anchor.href = url; anchor.download = `story-images-${id}.zip`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { ...snapshot, manager, download };
}

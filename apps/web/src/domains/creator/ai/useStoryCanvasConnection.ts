import { useContext, useEffect, useRef } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { useStudioLiveCanvasBridge } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import type { TgToTdExportPackage } from "./story-cut-splitter-suite";

/** 기존 열린 원고의 bridge를 사용하며 별도의 원고 사본·전역 쓰기 포트를 만들지 않는다. */
export function useStoryCanvasConnection(blocked = false) {
  const bridge = useStudioLiveCanvasBridge();
  const lifecycle = useContext(StudioDocumentRuntimeContext);
  const session = useSession();
  const workspaceId = session.ready && lifecycle
    ? JSON.stringify(["story", session.data?.user?.id ?? "guest", lifecycle.documentKey])
    : undefined;
  const alive = useRef(true);
  const instanceId = lifecycle?.instanceId;
  const latest = useRef({ bridge, workspaceId, blocked, instanceId, epoch: 0 });
  const previous = latest.current;
  const scopeChanged = previous.workspaceId !== workspaceId || previous.instanceId !== instanceId
    || previous.bridge?.projectId !== bridge?.projectId || previous.bridge?.currentPageId !== bridge?.currentPageId
    || previous.blocked !== blocked;
  // 같은 페이지나 권한 상태로 돌아와도 그 전에 시작한 요청은 다시 유효해지지 않는다.
  latest.current = { bridge, workspaceId, blocked, instanceId, epoch: previous.epoch + (scopeChanged ? 1 : 0) };
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; latest.current.epoch += 1; };
  }, []);

  const onOpenScenes = bridge && workspaceId ? async (story: TgToTdExportPackage): Promise<boolean> => {
    const scope = workspaceId;
    const pageId = bridge.currentPageId;
    const projectId = bridge.projectId;
    const epoch = latest.current.epoch;
    const canEdit = () => alive.current && latest.current.epoch === epoch && latest.current.workspaceId === scope && !latest.current.blocked
      && latest.current.bridge?.projectId === projectId && latest.current.bridge?.currentPageId === pageId;
    if (!canEdit()) return false;
    const { importStoryPanels } = await import("../cuttoon-edit/storyboard-story-import");
    if (!canEdit()) return false;
    return importStoryPanels({
      story, canvasWidth: studioPageCanvasWidth(bridge.pages.find((page) => page.id === pageId)), canEdit,
      readPages: () => {
        const current = latest.current.bridge;
        return current?.readPages?.() ?? current?.pages ?? [];
      },
      commitPages: (pages) => latest.current.bridge?.commitPages(pages) ?? false,
      onApplied: (id) => latest.current.bridge?.setCurrentPageId?.(id),
    });
  } : undefined;
  return { workspaceId, onOpenScenes };
}

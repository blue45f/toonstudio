import { useEffect, useRef, useState, type RefObject } from "react";
import type { El } from "../studio-element-model";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";
import type { PixelSelection } from "../studio-selection-tools";

/** 비동기 라벨링 중 레이어·페이지·소스가 바뀌면 이전 획은 문서에 쓰지 않는다. */
export function useStudioGapRepairPen<Ticket>(options: {
  selectedId: string | null;
  currentPageId: string;
  masterEditMode: boolean;
  selectedIdRef: RefObject<string | null>;
  activeElementsRef: RefObject<El[]>;
  captureStudioMutationTicket: () => Ticket;
  canApplyStudioMutation: (ticket: Ticket) => boolean;
  isLatestLayerContentMutationLocked: (id: string) => boolean;
  patchEl: (id: string, patch: Partial<El>) => boolean;
  pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: boolean };
  setError: (message: string | null) => void;
  announceDrawingShortcut: (message: string) => void;
}) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setTargetId(null);
    setBusy(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [options.selectedId, options.currentPageId, options.masterEditMode]);
  function disarm() {
    request.current?.abort();
    request.current = null;
    setTargetId(null);
    setBusy(false);
  }
  function arm() {
    const target = options.activeElementsRef.current.find(el => el.id === options.selectedIdRef.current);
    if (options.masterEditMode || target?.type !== "image" || target.isAnimatedGif || (target.frames?.length ?? 0) > 1
      || options.isLatestLayerContentMutationLocked(target.id) || studioWorkAssetDestructiveEditReason(target)
      || studioLinked3dPassDestructiveEditReason(target)) return false;
    setTargetId(target.id);
    options.announceDrawingShortcut("작은 빈틈 위에 펜을 그어 주변색으로 보정하세요.");
    return true;
  }
  async function finish(id: string, stroke: PixelSelection) {
    if (id !== targetId || request.current) return;
    const target = options.activeElementsRef.current.find(el => el.id === id);
    if (target?.type !== "image") return;
    const ticket = options.captureStudioMutationTicket();
    const allowed = () => options.canApplyStudioMutation(ticket) && options.selectedIdRef.current === id
      && options.activeElementsRef.current.find(el => el.id === id) === target && !options.isLatestLayerContentMutationLocked(id);
    if (!allowed()) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const { applyGapRepairStroke } = await import("./studio-gap-repair-pen");
      const src = await applyGapRepairStroke(target, stroke, controller.signal);
      if (src && !controller.signal.aborted && allowed() && options.patchEl(id, { src } as Partial<El>)) {
        options.pixelSelectionDocumentHistoryOwnsLatestEditRef.current = true;
        options.setError(null);
      }
    } catch (error) {
      if (!controller.signal.aborted) options.setError(error instanceof Error ? error.message : "빈틈을 보정할 수 없어요.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }
  return { targetId, busy, arm, disarm, finish: targetId ? finish : undefined };
}

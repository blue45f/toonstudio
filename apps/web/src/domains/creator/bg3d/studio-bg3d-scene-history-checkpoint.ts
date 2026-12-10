import { createStudioBg3dHistorySnapshot, studioBg3dHistoryDocumentAtView } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dDebouncedHistory, type StudioBg3dHistoryCommandRefs, type StudioBg3dHistoryTransitionReceipt } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

/** 타이머가 실행되는 순간에도 촬영·제스처 잠금을 확인해 임시 컷을 undo 정본에 넣지 않는다. */
export function scheduleStudioBg3dSceneHistoryCheckpoint(input: {
  readonly refs: StudioBg3dHistoryCommandRefs;
  readonly scene: Parameters<typeof createStudioBg3dHistorySnapshot>[0];
  readonly isBlocked: () => boolean;
  readonly readView: () => StudioBg3dCameraSettings | null;
  readonly onCommit: (receipt: StudioBg3dHistoryTransitionReceipt) => void;
}): () => void {
  const timer = setTimeout(() => {
    if (input.isBlocked()) return;
    const view = input.readView() ?? input.scene.document.camera;
    const next = createStudioBg3dHistorySnapshot({ ...input.scene,
      document: studioBg3dHistoryDocumentAtView(input.scene.document, view) });
    const current = input.refs.historyCommandTimelineRef.current?.readState()
      ?? input.refs.historyRef.current[input.refs.historyIndexRef.current] ?? next;
    input.onCommit(commitStudioBg3dDebouncedHistory(input.refs, {
      rebasedCurrent: { ...current, document: studioBg3dHistoryDocumentAtView(current.document, view) }, next,
    }));
  }, 400);
  return () => clearTimeout(timer);
}

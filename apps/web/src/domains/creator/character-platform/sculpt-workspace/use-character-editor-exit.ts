import { useLayoutEffect, useRef, type RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { linkedCutCameraMatches } from "../../vrm/studio-vrm-linked-cut-frame";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";

interface Editor {
  readonly open: boolean;
  readonly h: StudioVrmPoserHost;
  readonly authoring: CharacterAuthoringAuthorityHookResult;
  readonly scope: object;
  readonly account: { readonly userId: string | null; readonly authGeneration: number };
  readonly placement: StudioVrmSceneDocument | undefined;
  readonly returning: boolean;
  readonly switching: boolean;
  readonly onClose: () => void;
}

function available(editor: Editor) {
  const { userId, authGeneration } = useApp.getState();
  return editor.open && !editor.switching && !editor.h.isCapturing && !editor.h.insertPreparationMessage
    && userId === editor.account.userId && authGeneration === editor.account.authGeneration;
}

/** 사용자가 요청한 닫기만 처리한다. 장면 복귀와 연결 컷의 연기는 원본 자동 저장 대상이 아니다. */
export function useCharacterEditorExit(exit: RefObject<(() => void) | null>, editor: Editor) {
  const bt = useBilingual("StudioCharacterShaper");
  const latest = useRef<Editor | null>(null);
  const pending = useRef<{ scope: object; session: object } | null>(null);

  useLayoutEffect(() => {
    latest.current = editor;
    exit.current = () => {
      if (!available(editor)) return;
      const { h, scope, placement, returning, authoring } = editor;
      const { authority } = authoring;
      const session = authority.documentSession;
      if (pending.current?.scope === scope && pending.current.session === session) return;
      const snapshot = authority.getSnapshot();
      const camera = placement && authoring.hydrated && h.status === "ready" && !h.pendingPoseDataRef?.current
        ? h.viewportApiRef?.current?.readCamera() : null;
      const cameraMoved = camera && placement && !linkedCutCameraMatches(placement.camera, camera);
      const edited = snapshot.canUndo || snapshot.canRedo || snapshot.previewDocument || h.canUndo || h.canRedo;
      if (!edited && !cameraMoved && !authoring.openLatest) {
        editor.onClose();
        return;
      }
      if (returning) {
        if (window.confirm(bt("저장하지 않은 변경을 버리고 장면으로 돌아갈까요?",
          "Discard unsaved changes and return to the scene?"))) editor.onClose();
        return;
      }

      const finish = (saved: boolean) => {
        const live = latest.current;
        if (!live || !available(live) || live.scope !== scope || live.returning !== returning
          || live.authoring.authority !== authority || live.h.vrm !== h.vrm || authority.documentSession !== session
          || authority.getSnapshot() !== snapshot
          || (camera && !linkedCutCameraMatches(camera, live.h.viewportApiRef?.current?.readCamera() ?? null))) return;
        if (!saved) {
          if (!window.confirm(bt("저장하지 않은 변경이 있어요. 이 창의 변경을 버리고 닫을까요?",
            "Some changes are not saved. Discard the changes in this window and close?"))) return;
        } else if (placement && !window.confirm(bt("컷에 반영하지 않은 변경을 버리고 닫을까요?",
          "Discard changes that have not been applied to the cut and close?"))) return;
        live.onClose();
      };

      if (authoring.openLatest || authoring.restoreRequired || !authoring.hydrated || snapshot.previewDocument) {
        finish(false);
        return;
      }
      if (!edited || (authoring.persistenceStatus === "saved" && authoring.snapshot.document === snapshot.document)) {
        finish(true);
        return;
      }
      // 자동 저장 대기 중에는 같은 편집본의 요청을 함께 기다린다. 다른 배역으로 넘어가면 결과를 소비하지 않는다.
      const request = { scope, session };
      pending.current = request;
      const settle = (saved: boolean) => {
        if (pending.current !== request) return;
        pending.current = null;
        finish(saved);
      };
      void authoring.saveNow().then(settle, () => settle(false));
    };
    return () => {
      latest.current = null;
      exit.current = null;
    };
  }, [bt, editor, exit]);
}

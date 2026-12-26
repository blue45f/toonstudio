import { useCallback, useRef, useState } from "react";

import type { QuickExpressionPresetId } from "./studio-3d-tactile-pose-controls";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import type { StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import type { StudioMannequinSpec } from "./studio-mannequin-model";
import type { StudioMannequinPose } from "./studio-mannequin-poses";
import { resolveUndoRedoSemanticStep } from "./studio-mannequin-semantic-persistence";
import {
  createStudioPoseHistory, pruneConflictingPoseRedo, recordStudioPoseHistory, type StudioMannequinPoseSemanticMeta,
  type StudioPoseDocumentSnapshot, type StudioPoseHistory, type StudioPoseIndependentEdit,
} from "./studio-pose-history";

type Cell<T> = { current: T };

/** 두 인물의 편집기가 같은 주인공 이력을 갱신한다. 새 편집과 실행 취소는 구분한다. */
export function useStudioPoseHistoryState() {
  const poseHistoryRef = useRef<StudioPoseHistory>(createStudioPoseHistory());
  const [poseHistorySnapshot, setPoseHistorySnapshot] = useState(poseHistoryRef.current);
  const replace = useCallback((history: StudioPoseHistory) => {
    if (history === poseHistoryRef.current) return;
    poseHistoryRef.current = history;
    setPoseHistorySnapshot(history);
  }, []);
  const clearPoseHistory = useCallback(() => replace(createStudioPoseHistory()), [replace]);
  const branchHistory = useCallback((edit: StudioPoseIndependentEdit) => {
    replace(pruneConflictingPoseRedo(poseHistoryRef.current, edit));
  }, [replace]);
  const onPartnerEdit = useCallback(() => branchHistory("partner"), [branchHistory]);
  return { poseHistoryRef, poseHistorySnapshot, setPoseHistorySnapshot, replace, clearPoseHistory, branchHistory, onPartnerEdit };
}

/** 주인공 이력의 포즈·손·표정을 같은 시점에 읽고, 해당 조작이 바꾼 부분만 복원한다. */
export function useStudioMannequinPoseHistory({
  history, poseRef, expressionRef, handsRef, jointLocksRef, spec, readCurrentSemanticMeta, applySemanticMeta, commitPose, syncExpression, readDocument,
}: {
  readonly history: ReturnType<typeof useStudioPoseHistoryState>;
  readonly poseRef: Cell<StudioMannequinPose>;
  readonly expressionRef: Cell<QuickExpressionPresetId>;
  readonly handsRef: Cell<StudioMannequinHandState>;
  readonly jointLocksRef: Cell<StudioMannequinJointLockMap>;
  readonly spec: StudioMannequinSpec;
  readonly readCurrentSemanticMeta: () => StudioMannequinPoseSemanticMeta;
  readonly applySemanticMeta: (meta: StudioMannequinPoseSemanticMeta) => void;
  readonly commitPose: (pose: StudioMannequinPose, source: "gaze" | "panel") => void;
  readonly syncExpression: () => void;
  readonly readDocument: () => StudioPoseDocumentSnapshot;
}) {
  const { poseHistoryRef, replace } = history;
  const [activeExpression, setActiveExpression] = useState(expressionRef.current);

  const record = useCallback((meta: StudioMannequinPoseSemanticMeta) => {
    replace(recordStudioPoseHistory(poseHistoryRef.current, poseRef.current, meta));
  }, [poseHistoryRef, poseRef, replace]);
  const recordPoseHistory = useCallback((hands?: StudioMannequinHandState, linkedEdit?: symbol, gazeOnly?: boolean,
    duo?: StudioMannequinPoseSemanticMeta["duo"]) => {
    record({ ...readCurrentSemanticMeta(), hands, linkedEdit, gazeOnly, duo, contactBody: spec.params });
  }, [readCurrentSemanticMeta, record, spec.params]);

  const readDocumentMeta = useCallback(() => ({
    ...readCurrentSemanticMeta(), hands: handsRef.current, expression: expressionRef.current,
  }), [expressionRef, handsRef, readCurrentSemanticMeta]);

  // 저장·콘티 복원은 같은 이벤트 안에서 스냅샷을 읽으므로 렌더를 기다리지 않는다.
  const restoreExpression = useCallback((value: QuickExpressionPresetId) => {
    expressionRef.current = value;
    setActiveExpression(value);
  }, [expressionRef]);
  const changeExpression = useCallback((value: QuickExpressionPresetId) => {
    if (value === expressionRef.current) return;
    record({ expression: expressionRef.current, expressionOnly: true });
    restoreExpression(value);
    syncExpression();
  }, [expressionRef, record, restoreExpression, syncExpression]);

  const stepHistory = useCallback((direction: "undo" | "redo", restoreDocument: (snapshot: StudioPoseDocumentSnapshot) => void) => {
    const document = readDocument();
    const resolved = resolveUndoRedoSemanticStep({
      direction, history: poseHistoryRef.current, currentPose: poseRef.current,
      currentMeta: { ...readDocumentMeta(), document, contactBody: spec.params,
        duo: { partner: document.state.partner ?? null, partnerHistory: document.partnerHistory, posePreset: document.posePreset } },
      spec, locks: jointLocksRef.current,
    });
    if (!resolved) return;
    replace(resolved.history);
    if (resolved.meta.document) {
      restoreDocument(resolved.meta.document);
      return;
    }
    if (resolved.meta.expression) restoreExpression(resolved.meta.expression);
    if (resolved.meta.expressionOnly) {
      syncExpression();
      return;
    }
    applySemanticMeta(resolved.meta);
    commitPose(resolved.pose, resolved.meta.gazeOnly ? "gaze" : "panel");
  }, [applySemanticMeta, commitPose, jointLocksRef, poseHistoryRef, poseRef, readDocument, readDocumentMeta, replace, restoreExpression, spec, syncExpression]);

  return {
    recordPoseHistory, stepHistory, activeExpression, restoreExpression, changeExpression,
    recordDocumentHistory: () => record({ document: readDocument() }),
  };
}

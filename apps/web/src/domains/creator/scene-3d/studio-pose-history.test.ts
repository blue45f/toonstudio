import { describe, expect, it } from "vitest";

import {
  canRedoStudioPose,
  canUndoStudioPose,
  createStudioPoseHistory,
  describeStudioPoseHistory,
  nextLinkedPoseEdit,
  pruneConflictingPoseRedo,
  recordStudioPoseHistory,
  redoStudioPoseHistory,
  STUDIO_POSE_HISTORY_MAX_DEPTH,
  undoStudioPoseHistory,
  type StudioPoseHistory,
  type StudioPoseDocumentSnapshot,
} from "./studio-pose-history";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import {
  createStudioMannequinRestPose,
  type StudioMannequinPose,
} from "./studio-mannequin-poses";

function poseWithSpine(xDeg: number): StudioMannequinPose {
  const rad = (xDeg * Math.PI) / 180;
  return { joints: { spine: [rad, 0, 0] }, pelvisOffset: [0, 0, 0] };
}

describe("studio-pose-history (되돌리기/다시실행)", () => {
  it("새 편집이 덮일 첫 지점 앞까지만 다시 실행하고 그 앞의 일반 포즈와 시선은 보존한다", () => {
    const document: StudioPoseDocumentSnapshot = {
      state: { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() },
      partnerHistory: createStudioPoseHistory(), morphBase: null, bodyPreset: "neutral", posePreset: null,
    };
    const duo = { partner: null, partnerHistory: document.partnerHistory, posePreset: null };
    const gaze = { gazeOnly: true, linkedEdit: Symbol("시선") };
    const history: StudioPoseHistory<number> = {
      past: [0], future: [1, 2, 3, 4, 5, 6],
      futureMeta: [undefined, gaze, { duo }, undefined, { document }, { expression: "sad", expressionOnly: true }],
    };
    for (const edit of ["partner", "body"] as const) {
      const branch = pruneConflictingPoseRedo(history, edit);
      expect(branch.past).toBe(history.past);
      expect(branch.future).toEqual([1, 2]);
      expect(branch.futureMeta).toEqual([undefined, gaze]);
      expect(pruneConflictingPoseRedo(branch, edit)).toBe(branch);
    }
    const camera = pruneConflictingPoseRedo(history, "camera");
    expect(camera.future).toEqual([1, 2, 3, 4]);
    expect(camera.futureMeta).toEqual([undefined, gaze, { duo }, undefined]);
    expect(pruneConflictingPoseRedo({ past: [0], future: [1], futureMeta: [{ document }] }, "camera"))
      .toEqual({ past: [0], future: [] });
    expect(history.future).toHaveLength(6);
  });

  it("가져온 문서의 양손과 표정은 함께 복원하고 별도 표정 조작은 손 이력을 만들지 않는다", () => {
    const hands = { fingerPose: {}, leftSplayDeg: {}, rightSplayDeg: { index: 12 } };
    const nextHands = { ...hands, rightSplayDeg: { index: -7 } };
    const before = { hands, expression: "calm" } as const;
    const imported = { hands: nextHands, expression: "sad" } as const;
    const snapshot = recordStudioPoseHistory(createStudioPoseHistory<number>(), 0, before);
    const changed = recordStudioPoseHistory(snapshot, 1, { expression: "sad", expressionOnly: true });
    const face = undoStudioPoseHistory(changed, 1, { ...imported, expression: "smile" });
    if (!face) throw new Error("표정 편집이 기록되지 않았습니다.");
    expect(face.meta).toEqual({ expression: "sad", expressionOnly: true });
    const previous = undoStudioPoseHistory(face.history, 1, imported);
    if (!previous) throw new Error("문서 가져오기가 기록되지 않았습니다.");
    expect(previous.meta).toEqual(before);
    const document = redoStudioPoseHistory(previous.history, 0, before);
    if (!document) throw new Error("가져온 문서를 다시 실행할 수 없습니다.");
    expect(document.meta).toEqual(imported);
    expect(redoStudioPoseHistory(document.history, 1, imported)?.meta).toEqual({ expression: "smile", expressionOnly: true });
  });

  it("함께 적용한 손 명령은 undo와 redo 중에도 원래의 짝만 가리킨다", () => {
    const linkedEdit = Symbol("두 인형의 손");
    const first = recordStudioPoseHistory(createStudioPoseHistory<number>(), 0, { linkedEdit });
    const second = recordStudioPoseHistory(first, 1);
    expect(nextLinkedPoseEdit(second, "undo")).toBeUndefined();
    const single = undoStudioPoseHistory(second, 2);
    if (!single) throw new Error("단독 편집이 기록되지 않았어요.");
    expect(nextLinkedPoseEdit(single.history, "undo")).toBe(linkedEdit);
    expect(nextLinkedPoseEdit(single.history, "redo")).toBeUndefined();
    const both = undoStudioPoseHistory(single.history, single.pose);
    if (!both) throw new Error("공동 편집이 기록되지 않았어요.");
    expect(nextLinkedPoseEdit(both.history, "redo")).toBe(linkedEdit);
    const redo = redoStudioPoseHistory(both.history, both.pose);
    if (!redo) throw new Error("공동 편집을 다시 실행할 수 없어요.");
    expect(nextLinkedPoseEdit(redo.history, "undo")).toBe(linkedEdit);
    expect(nextLinkedPoseEdit(redo.history, "redo")).toBeUndefined();
  });

  it("빈 히스토리는 되돌리기·다시실행이 불가능하다", () => {
    const history = createStudioPoseHistory();
    expect(canUndoStudioPose(history)).toBe(false);
    expect(canRedoStudioPose(history)).toBe(false);
    expect(undoStudioPoseHistory(history, createStudioMannequinRestPose())).toBeNull();
    expect(redoStudioPoseHistory(history, createStudioMannequinRestPose())).toBeNull();
  });

  it("기록 → 되돌리기 → 다시실행 순서로 포즈가 오간다", () => {
    const rest = createStudioMannequinRestPose();
    const poseA = poseWithSpine(10);
    const poseB = poseWithSpine(30);

    let history: StudioPoseHistory = createStudioPoseHistory();
    history = recordStudioPoseHistory(history, rest);
    history = recordStudioPoseHistory(history, poseA);

    const undone = undoStudioPoseHistory(history, poseB);
    expect(undone).not.toBeNull();
    expect(undone?.pose).toBe(poseA);
    expect(canUndoStudioPose(undone!.history)).toBe(true);
    expect(canRedoStudioPose(undone!.history)).toBe(true);

    const undone2 = undoStudioPoseHistory(undone!.history, undone!.pose);
    expect(undone2?.pose).toBe(rest);
    expect(canUndoStudioPose(undone2!.history)).toBe(false);

    const redone = redoStudioPoseHistory(undone2!.history, undone2!.pose);
    expect(redone?.pose).toBe(poseA);
    const redone2 = redoStudioPoseHistory(redone!.history, redone!.pose);
    expect(redone2?.pose).toBe(poseB);
    expect(canRedoStudioPose(redone2!.history)).toBe(false);
  });

  it("새 결정을 내리면 다시실행 스택이 비워진다", () => {
    const rest = createStudioMannequinRestPose();
    const poseA = poseWithSpine(10);
    const poseB = poseWithSpine(20);
    const poseC = poseWithSpine(40);

    let history = recordStudioPoseHistory(createStudioPoseHistory(), rest);
    const undone = undoStudioPoseHistory(history, poseA);
    expect(canRedoStudioPose(undone!.history)).toBe(true);

    history = recordStudioPoseHistory(undone!.history, poseB);
    expect(canRedoStudioPose(history)).toBe(false);
    expect(canUndoStudioPose(history)).toBe(true);
    // 다시실행 스택이 비워졌으므로 poseA 로는 돌아갈 수 없다.
    const back = undoStudioPoseHistory(history, poseC);
    expect(back?.pose).toBe(poseB);
  });

  it(`최대 ${STUDIO_POSE_HISTORY_MAX_DEPTH}개를 넘지 않는다`, () => {
    let history = createStudioPoseHistory();
    for (let i = 0; i < STUDIO_POSE_HISTORY_MAX_DEPTH + 10; i += 1) {
      history = recordStudioPoseHistory(history, poseWithSpine(i));
    }
    const summary = describeStudioPoseHistory(history);
    expect(summary.undoCount).toBe(STUDIO_POSE_HISTORY_MAX_DEPTH);
    expect(summary.canUndo).toBe(true);
    expect(summary.canRedo).toBe(false);
    expect(summary.redoCount).toBe(0);
  });

  it("상태 요약을 돌려준다", () => {
    const rest = createStudioMannequinRestPose();
    const history = recordStudioPoseHistory(createStudioPoseHistory(), rest);
    expect(describeStudioPoseHistory(history)).toEqual({
      canUndo: true,
      canRedo: false,
      undoCount: 1,
      redoCount: 0,
    });
  });

  it("손 접촉·콘트라포스토 메타데이터를 되돌리기·다시실행 전 구간에서 포즈와 함께 정확히 보존한다", () => {
    const rest = createStudioMannequinRestPose();
    const poseLeftContra = poseWithSpine(12);
    const poseChinContact = poseWithSpine(24);

    let history = createStudioPoseHistory();
    history = recordStudioPoseHistory(history, rest);
    expect("pastMeta" in history).toBe(false);

    history = recordStudioPoseHistory(history, poseLeftContra, {
      contrapposto: "left",
    });
    expect(history.pastMeta).toEqual([undefined, { contrapposto: "left" }]);

    const undone1 = undoStudioPoseHistory(history, poseChinContact, {
      contrapposto: "left",
      handContacts: { right: "chin" },
    });
    expect(undone1?.pose).toBe(poseLeftContra);
    expect(undone1?.meta).toEqual({ contrapposto: "left" });

    const undone2 = undoStudioPoseHistory(undone1!.history, undone1!.pose, undone1!.meta);
    expect(undone2?.pose).toBe(rest);
    expect(undone2?.meta).toBeUndefined();

    const redone1 = redoStudioPoseHistory(undone2!.history, undone2!.pose, undone2!.meta);
    expect(redone1?.pose).toBe(poseLeftContra);
    expect(redone1?.meta).toEqual({ contrapposto: "left" });

    const redone2 = redoStudioPoseHistory(redone1!.history, redone1!.pose, redone1!.meta);
    expect(redone2?.pose).toBe(poseChinContact);
    expect(redone2?.meta).toEqual({
      contrapposto: "left",
      handContacts: { right: "chin" },
    });
  });

  it("몸만 바꾼 단계는 양방향 이력에 별도로 편집한 손가락 상태를 끼워 넣지 않는다", () => {
    const hands = { fingerPose: { right: { index: [12, 30, 42] as const } }, leftSplayDeg: {}, rightSplayDeg: { index: 8 } };
    const handHistory = recordStudioPoseHistory(createStudioPoseHistory(), poseWithSpine(0), { hands });
    const bodyHistory = recordStudioPoseHistory(handHistory, poseWithSpine(12), { contrapposto: "left" });
    const liveHands = { ...hands, leftSplayDeg: { index: -9 } };
    const undone = undoStudioPoseHistory(bodyHistory, poseWithSpine(24), { contrapposto: "right", hands: liveHands });
    if (!undone) throw new Error("몸 포즈의 되돌리기 단계가 없습니다.");
    expect(undone.meta).toEqual({ contrapposto: "left" });
    expect(undone.history.futureMeta).toEqual([{ contrapposto: "right" }]);

    const redone = redoStudioPoseHistory(undone.history, undone.pose, { contrapposto: "left", hands: liveHands });
    expect(redone?.meta).toEqual({ contrapposto: "right" });
    expect(redone?.history.pastMeta).toEqual([{ hands }, { contrapposto: "left" }]);
  });
});

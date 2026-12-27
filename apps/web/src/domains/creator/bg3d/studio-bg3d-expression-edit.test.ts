import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { bindStudioBg3dExpressionEdit } from "./studio-bg3d-expression-edit";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";
import { applyStageFaceWeights } from "./studio-stage-character-controls";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

const joy = { enabled: true, weight: 1, targets: [{ targetKey: "joy", weightOffset: 0.85 }] };
const blink = (weight: number): StudioBg3dMorphLayer => ({
  ...joy, targets: [...joy.targets, { targetKey: "blink", weightOffset: weight }],
});

function fixture() {
  const scene: StudioBg3dCanonicalDocumentSnapshot = {
    revision: 0, primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    customModels: [{
      id: "lead", modelId: "lead-file", position: [1, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1],
    }],
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const timeline = resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(scene));
  const live = { current: scene };
  const h: Parameters<typeof bindStudioBg3dExpressionEdit>[0] = {
    physicsRuntimeSourceRef: live, updateCustomModelMorph: vi.fn(),
    replaceCanonicalDocumentState: ({ customModels }) => {
      if (!customModels) throw new Error("인물 변경 누락");
      live.current = { ...live.current, revision: live.current.revision + 1, customModels: [...customModels] };
      return live.current;
    },
    commitImmediateHistoryTransition: (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("표정 변경 전 장면 누락");
      const after = createStudioBg3dHistorySnapshot({ primitives, customModels, document });
      commitStudioBg3dHistoryTransition(refs, { before, after, ...options });
    },
  };
  const canEdit = vi.fn(() => true);
  const blocked = vi.fn(() => false);
  const bind = () => bindStudioBg3dExpressionEdit(h, canEdit, blocked);
  bind();
  const select = () => ({
    ...h, selectedIds: new Set(["lead"]), selectedCustomModel: live.current.customModels[0],
    selectedModelMorphTargets: [{ key: "joy", name: "joy" }, { key: "blink", name: "blink" }],
    genericModelClassifications: new Map([["lead-file", "character"]]),
  });
  const step = (direction: "undo" | "redo") => {
    const snapshot = stepStudioBg3dCommandHistory(refs, direction)?.state;
    if (!snapshot) throw new Error("기록 누락");
    h.replaceCanonicalDocumentState({ customModels: snapshot.customModels });
    return snapshot.customModels[0]?.morph;
  };
  return { h, select, timeline, step, live, bind, canEdit, blocked };
}

describe("인물 표정과 장면 실행 취소", () => {
  it("프리셋·한 번의 눈 감기·초기화를 각각 즉시 한 단계로 기록하고 다시 실행한다", () => {
    const { h, timeline, select, step, live, bind } = fixture();
    const keys = new Set(["joy", "blink"]);
    expect(applyStageFaceWeights(select(), "lead", keys, [{ key: "joy", weight: 0.85 }])).toBe(true);
    expect(timeline.cursor).toBe(1);
    for (const weight of [0.1, 0.25, 0.55]) {
      bind();
      expect(applyStageFaceWeights(select(), "lead", new Set(["blink"]), [{ key: "blink", weight }], true)).toBe(true);
      expect(live.current.customModels[0]?.morph).toEqual(blink(weight));
      expect(h.stageCharacterGesture?.current).toBe(live.current);
      expect(timeline.cursor).toBe(1);
    }
    h.finishStageFaceGesture?.("lead");
    h.finishStageFaceGesture?.("lead");
    expect(timeline.cursor).toBe(2);
    expect(applyStageFaceWeights(select(), "lead", keys, [])).toBe(true);
    expect(live.current.customModels[0]?.morph).toBeUndefined();
    expect(timeline.cursor).toBe(3);
    expect(step("undo")).toEqual(blink(0.55));
    expect(step("undo")).toEqual(joy);
    expect(step("undo")).toBeUndefined();
    expect(step("redo")).toEqual(joy);
    expect(step("redo")).toEqual(blink(0.55));
    expect(step("redo")).toBeUndefined();
    expect(live.current.customModels[0]?.position).toEqual([1, 0, 2]);
  });

  it("잠금과 중복 입력을 거부하고, 변경 도중 복원한 장면에 이전 표정 기록을 남기지 않는다", () => {
    const { h, timeline, live, blocked, canEdit } = fixture();
    const initial = live.current;
    blocked.mockReturnValueOnce(true);
    expect(h.updateCustomModelMorph("lead", joy, "expression")).toBe(false);
    canEdit.mockReturnValueOnce(false);
    expect(h.updateCustomModelMorph("lead", joy, "expression-drag")).toBe(false);
    expect(live.current).toBe(initial);
    expect(h.updateCustomModelMorph("lead", joy, "expression")).toBe(true);
    expect(h.updateCustomModelMorph("lead", joy, "expression")).toBe(false);
    expect(h.updateCustomModelMorph("lead", blink(0.4), "expression-drag")).toBe(true);
    h.replaceCanonicalDocumentState({ customModels: initial.customModels });
    h.finishStageFaceGesture?.("lead");
    expect(h.stageCharacterGesture).toBeNull();
    expect(timeline.cursor).toBe(1);
    expect(live.current.customModels[0]?.morph).toBeUndefined();
  });

  it("기존 일반 모델의 변형 편집을 인물 표정 명령으로 기록하지 않는다", () => {
    const { h, timeline, live } = fixture();
    expect(h.updateCustomModelMorph("lead", joy)).toBe(true);
    expect(live.current.customModels[0]?.morph).toEqual(joy);
    expect(timeline.cursor).toBe(0);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StageDialoguePairBoundary } from "./StageDialoguePairBoundary";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dShot } from "./studio-bg3d-scene-document";
import { stageModelContentKey, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(cleanup);
const original = "sha256:" + webtoonStageModel("seoyun", "mobile").sha256;
const incoming = "sha256:" + webtoonStageModel("dahye", "mobile").sha256;
const a = stageModelContentKey("first", original);
const b = stageModelContentKey("second", original);
const next = stageModelContentKey("first", incoming);

function SelectPair({ replaced }: { replaced: boolean }) {
  const pair = useStageDialoguePair({
    customModels: [{ id: "first", modelId: replaced ? "incoming" : "original" }, { id: "second", modelId: "twin" }],
    attachmentByStorageModelIdRef: { current: new Map([
      ["original", { hash: original }], ["twin", { hash: original }], ["incoming", { hash: incoming }],
    ]) },
  });
  return <button type="button" onClick={() => pair.choose([b, a])}>
    {pair.cast.stale ? "빈자리" : pair.cast.slots.map(actor => actor?.model?.modelId).join("/")}
  </button>;
}

function scene(replaced: boolean, key: string, id = "speech") {
  const shot: StudioBg3dShot = {
    id, name: "인사", dialogue: { actorKeys: [key, b], firstOnLeft: true, subject: "first" },
  };
  return <StageDialoguePairBoundary shots={[shot]}><SelectPair replaced={replaced} /></StageDialoguePairBoundary>;
}

it("저장한 컷과 선택 순서가 반대여도 바꾼 배역만 따라가며 취소와 재실행을 반영한다", () => {
  const { rerender } = render(scene(false, a));
  const button = screen.getByRole("button");
  fireEvent.click(button);
  expect(button.textContent).toBe("twin/original");
  rerender(scene(true, next));
  expect(button.textContent).toBe("twin/incoming");
  rerender(scene(false, a));
  expect(button.textContent).toBe("twin/original");
  rerender(scene(true, next));
  expect(button.textContent).toBe("twin/incoming");
});

it.each([
  [a, "speech"], [next, "another"], [stageModelContentKey("different", incoming), "speech"],
  [stageModelContentKey("first", "sha256:" + "a".repeat(64)), "speech"], ["unknown", "speech"],
])("다른 구도나 검증되지 않은 인물로는 저장한 두 사람을 대체하지 않는다 (%#)", (key, id) => {
  const { rerender } = render(scene(false, a));
  const button = screen.getByRole("button");
  fireEvent.click(button);
  rerender(scene(true, key, id));
  expect(button.textContent).toBe("빈자리");
});

it.each(["studio.bg3d.model.recast", "studio.bg3d.model.import"])(
  "세 명 중 직접 고른 대화쌍은 저장한 구도가 없어도 명시적으로 교체한 자리만 따라간다 · %s", commandId => {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const hash = "sha256:" + "a".repeat(64);
    const files = new Map([["first", { hash }], ["second", { hash: original }], ["third", { hash: original }], ["cast", { hash: incoming }]]);
    const before = {
      customModels: ["first", "second", "third"].map((id, i) => ({ ...createBgCustomModelInstance(id, i), id })),
      document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, primitives: [],
    };
    const after = { ...before, customModels: before.customModels.map(item => item.id === "first" ? { ...item, modelId: "cast" } : item) };
    const h = {
      ...refs, customModels: before.customModels, attachmentByStorageModelIdRef: { current: files },
      genericModelClassifications: new Map(Array.from(files.keys(), id => [id, "character"] as const)),
    };
    function Choose({ host }: { host: StageDialogueHost }) {
      const pair = useStageDialoguePair(host);
      return <button type="button" onClick={() => pair.choose([stageModelContentKey("third", original), stageModelContentKey("first", hash)])}>
        {pair.cast.stale ? "빈자리" : pair.cast.slots.map(slot => slot?.model?.modelId).join("/")}
      </button>;
    }
    const view = () => <StageDialoguePairBoundary h={h}><Choose host={h} /></StageDialoguePairBoundary>;
    resetStudioBg3dCommandHistory(refs, before);
    const { rerender } = render(view());
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(button.textContent).toBe("third/first");
    commitStudioBg3dHistoryTransition(refs, { before, after, commandId });
    h.customModels = after.customModels;
    rerender(view());
    const expected = commandId === "studio.bg3d.model.recast" ? "third/cast" : "빈자리";
    expect(button.textContent).toBe(expected);
    for (const action of ["undo", "redo"] as const) {
      const state = stepStudioBg3dCommandHistory(refs, action)?.state;
      if (!state) throw new Error("대화쌍의 배역 변경 이력이 없습니다.");
      h.customModels = [...state.customModels];
      rerender(view());
      expect(button.textContent).toBe(action === "undo" ? "third/first" : expected);
    }
  },
);

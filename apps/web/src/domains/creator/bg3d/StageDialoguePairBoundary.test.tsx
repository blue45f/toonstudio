// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StageDialoguePairBoundary } from "./StageDialoguePairBoundary";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { stageModelContentKey } from "./studio-stage-dialogue-pair";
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

import { describe, expect, it } from "vitest";
import { suggestStageShotIntent } from "./studio-stage-shot-note";

describe("대사와 지문 단서로 컷의 상황만 제안", () => {
  it.each([
    ["정우가 쪽지를 내민다.", "showObject"],
    ["민아가 말한다. “헉, 뭐라고?”", "surprise"],
    ["포기하지 않을 거야.", "resolve"],
    ["우리는 마주 보며 인사를 했다.", "conversation"],
    ["She holds up the letter.", "showObject"],
    ["I WON’T give up.", "resolve"],
    ["What happened?!", "surprise"],
    ["He whispers.", "conversation"],
  ])("%s", (line, expected) => {
    expect(suggestStageShotIntent(line)).toBe(expected);
  });

  it.each(["", "  ", "교문 옆 가로수", "놀라지 않았다.", "not surprised", "history", "x".repeat(160) + "헉"])(
    "단서가 없거나 부정하는 경우 임의로 선택하지 않는다 · %s",
    line => expect(suggestStageShotIntent(line)).toBeUndefined(),
  );
});

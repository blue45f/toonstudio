import { describe, expect, it } from "vitest";

import { learningResourceScene } from "./learning-resource-scenes";
import { CURATED_LEARNING_RESOURCES } from "./learning-resources";

describe("강좌·자료 장면", () => {
  it("같은 화면에서 머리 그림과 자료 카드의 장면이 하나도 겹치지 않는다", () => {
    const scenes = ["shelf", ...CURATED_LEARNING_RESOURCES.map(learningResourceScene)];
    expect(new Set(scenes).size).toBe(scenes.length);
  });

  it("아직 장면을 정하지 않은 자료는 형식 그림으로 보인다", () => {
    expect(learningResourceScene({ id: "new-video", format: "video" })).toBe("film");
  });
});

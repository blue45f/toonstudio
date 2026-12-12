import { describe, expect, it } from "vitest";

import { hasStagePlacement } from "./studio-stage-dialogue-pair";

describe("공유 배역의 배치 준비 상태", () => {
  it("원고 ID만 도착했거나 좌표·회전이 유효하지 않을 때는 촬영과 배치에서 제외한다", () => {
    const identity = { elementId: "hana", runtimeKey: "model" };
    const stageTransform = { position: [1, 0, -2] as const, rotationY: 0 };
    expect(hasStagePlacement({ elementId: identity.elementId })).toBe(false);
    expect(hasStagePlacement(identity)).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform, runtimeKey: " " })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform: { ...stageTransform, rotationY: NaN } })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform: { ...stageTransform, position: [1, 0, Infinity] } })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform })).toBe(true);
  });
});

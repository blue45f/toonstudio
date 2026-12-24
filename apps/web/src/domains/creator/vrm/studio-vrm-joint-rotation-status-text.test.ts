import { afterEach, describe, expect, it, vi } from "vitest";

import { jointRotationBlockedText } from "./studio-vrm-joint-rotation-status-text";

const language = vi.hoisted(() => ({ current: "ko" }));
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...await importOriginal<object>(), getLang: () => language.current,
}));
afterEach(() => { language.current = "ko"; });

const free = {
  webcamActive: false, idleAnimation: false, isCapturing: false, persistentIkReconciling: false, movingLimb: false, pinsInPlace: true,
};
const BLOCKS = [
  { isCapturing: true }, { webcamActive: true }, { idleAnimation: true }, { persistentIkReconciling: true }, { movingLimb: true },
  { pinsInPlace: false },
];

describe("관절을 돌릴 수 없을 때의 안내", () => {
  it("막는 것이 없으면 아무 말도 하지 않는다", () => {
    expect(jointRotationBlockedText(free)).toBeNull();
  });

  it("까닭마다 다른 안내에 할 일을 함께 적는다", () => {
    const texts = BLOCKS.map((block) => jointRotationBlockedText({ ...free, ...block }));
    expect(new Set(texts).size).toBe(BLOCKS.length);
    for (const text of texts) expect(text).toMatch(/주세요\.$/u);
  });

  it("고정점을 맞추는 동안에는 아직 제자리가 아니어도 닿지 않는다고 하지 않는다", () => {
    expect(jointRotationBlockedText({ ...free, persistentIkReconciling: true, pinsInPlace: false })).toContain("맞추는 중");
  });

  it("영어 화면에는 영어로 안내한다", () => {
    language.current = "en";
    for (const block of BLOCKS) expect(jointRotationBlockedText({ ...free, ...block })).not.toMatch(/[가-힣{}]/u);
  });
});

import { describe, expect, it } from "vitest";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { planStagePictureExpression, type StageExpressionPart } from "./studio-stage-picture-expression";

const all = new Set<StageExpressionPart>(["eyes", "mouth", "brows"]);
const face = (names: string[]) => resolveStageFaceSupport(names.map((name, index) => ({ name, key: "k" + index }))).fields;
const fields = face(["facs:mouthSmile", "facs:mouthFrown", "facs:browInnerUp", "facs:browDown",
  "eyeBlinkLeft", "eyeBlinkRight", "jawOpen", "eyeBlink", "coat"]);

describe("원화 표정을 배역이 지원하는 부위에만 맞추기", () => {
  it("입가만 바꾸면 눈썹과 기존 시선·의상은 변경 대상에서 제외한다", () => {
    const plan = planStagePictureExpression(fields, { mouth: -0.52, leftEye: 1, innerBrow: 1 }, new Set(["mouth"]), 1);
    expect([...plan.keys]).toEqual(["k0", "k1"]);
    expect(plan.weights).toEqual([{ key: "k1", weight: 0.5 }]);
    expect(plan.preview).toEqual({ mouth: -0.5 });
    expect(plan.available).toEqual(all);
  });
  it("개별 눈과 양쪽 눈 키가 공존하면 한쪽만 감고 두 눈을 중복 적용하지 않는다", () => {
    const plan = planStagePictureExpression(fields, { leftEye: 0.9, rightEye: 0.02 }, all, 1.5);
    expect(plan.weights).toEqual([{ key: "k4", weight: 1 }]);
    expect([...plan.keys]).toEqual(["k4", "k5"]);
    expect(plan.preview).toEqual({ leftEye: 1, rightEye: 0 });
  });
  it("두 눈만 지원하는 배역은 윙크를 양쪽 감기로 바꾸지 않는다", () => {
    const pair = face(["eyeBlink"]);
    expect(planStagePictureExpression(pair, { leftEye: 0.93, rightEye: 0.01 }, all, 1).weights).toEqual([]);
    expect(planStagePictureExpression(pair, { leftEye: 0.93 }, all, 1).keys.size).toBe(0);
    expect(planStagePictureExpression(pair, { leftEye: 0.93, rightEye: 0.52 }, all, 1).preview)
      .toEqual({ leftEye: 0.5, rightEye: 0.5 });
  });
  it("유효하지 않은 검출값과 미지원 방향은 원래 채널을 덮지 않는다", () => {
    const input = { jaw: Number.NaN, mouth: -0.8, leftEye: 2, rightEye: Number.NEGATIVE_INFINITY };
    expect(planStagePictureExpression(face(["jawOpen", "mouthSmile", "eyeBlinkLeft", "eyeBlinkRight"]), input, all, 1)
      .keys.size).toBe(0);
  });
  it("다른 근육의 음수 방향과 입 벌림을 구별하고 강도를 조절한다", () => {
    const plan = planStagePictureExpression(fields, { jaw: 1, innerBrow: -0.52 }, all, 0.5);
    expect(plan.weights).toEqual([{ key: "k3", weight: 0.25 }, { key: "k6", weight: 0.5 }]);
    expect(plan.preview).toEqual({ innerBrow: -0.25, jaw: 0.5 });
  });
});

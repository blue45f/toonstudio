import { describe, expect, it } from "vitest";

import { buildLocalScriptCuts } from "./studio-assist-local-script";

// buildLocalScriptCuts의 공개 결과에서 장면 분리 결과를 읽는다.
// 컷 수를 지정하지 않으면 장면 수만큼 컷이 만들어져 각 컷의 visualAction이 분리된 장면과 같다.
function visualActions(input: string): string[] {
  return buildLocalScriptCuts(input, "테스트").cuts.map((cut) => cut.visualAction);
}

describe("buildLocalScriptCuts 장면 분리", () => {
  it("문장 종결 부호+공백에서 장면을 나눈다", () => {
    expect(visualActions("비가 내렸다. 바람이 불었다. 하늘이 맑아졌다.")).toEqual([
      "비가 내렸다.",
      "바람이 불었다.",
      "하늘이 맑아졌다.",
    ]);
  });

  it("따옴표 안의 문장 부호에서는 나누지 않는다", () => {
    expect(visualActions("“정말 오랜만이야. 잘 지냈어?” 그가 말했다. 문이 열렸다.")).toEqual([
      "“정말 오랜만이야. 잘 지냈어?” 그가 말했다.",
      "문이 열렸다.",
    ]);
  });

  it("분리 지점 뒤에 여는 따옴표가 오면 나누지 않는다", () => {
    expect(visualActions("비가 내렸다. “우산을 가져가.” 그가 말했다.")).toEqual([
      "비가 내렸다. “우산을 가져가.” 그가 말했다.",
    ]);
  });

  it("작은따옴표 대사 안의 문장 부호에서는 나누지 않는다", () => {
    expect(visualActions("'안녕. 오랜만이야.' 그가 말했다. 문이 닫혔다.")).toEqual([
      "'안녕. 오랜만이야.' 그가 말했다.",
      "문이 닫혔다.",
    ]);
  });

  it("닫히지 않은 따옴표 뒤의 문장 부호에서는 나눈다", () => {
    expect(visualActions("“안녕. 세상아. 또 만났네.")).toEqual([
      "“안녕.",
      "세상아.",
      "또 만났네.",
    ]);
  });

  it("닫히지 않은 따옴표가 있는 긴 입력도 빠르게 처리한다", () => {
    const started = Date.now();
    const result = buildLocalScriptCuts("“" + "a".repeat(5000), "테스트");
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.cuts.length).toBeGreaterThan(0);
  });

  it("여는 따옴표만 반복된 적대적 입력도 빠르게 처리한다", () => {
    const started = Date.now();
    const result = buildLocalScriptCuts("“".repeat(5000), "테스트");
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.cuts.length).toBeGreaterThan(0);
  });
});

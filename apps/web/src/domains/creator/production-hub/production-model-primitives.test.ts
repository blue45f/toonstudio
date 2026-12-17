import { describe, expect, it } from "vitest";

import { isRecord, parseProductionTimeMs, roundProductionMetric } from "./production-model-primitives";
import { productionScopeEpisodeId } from "./production-scope-episode";

describe("제작 모델 기본 판정", () => {
  it("배열과 null은 레코드가 아니다", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord("x")).toBe(false);
  });

  it("읽을 수 없는 시각은 null이다", () => {
    expect(parseProductionTimeMs("2026-12-17T00:00:00Z")).toBe(Date.parse("2026-12-17T00:00:00Z"));
    expect(parseProductionTimeMs(null)).toBeNull();
    expect(parseProductionTimeMs(undefined)).toBeNull();
    expect(parseProductionTimeMs("")).toBeNull();
    expect(parseProductionTimeMs("not-a-date")).toBeNull();
  });

  it("기본 한 자리, 지정하면 그 자릿수까지 반올림한다", () => {
    expect(roundProductionMetric(1.25)).toBe(1.3);
    expect(roundProductionMetric(1.234, 2)).toBe(1.23);
    expect(roundProductionMetric(2.5, 0)).toBe(3);
  });

  it("범위 자체나 조상의 회차 id를 찾는다", () => {
    expect(productionScopeEpisodeId({ kind: "episode", id: "ep-1", ancestors: [] })).toBe("ep-1");
    expect(
      productionScopeEpisodeId({
        kind: "cut",
        id: "cut-1",
        ancestors: [
          { kind: "scene", id: "scene-1" },
          { kind: "episode", id: "ep-2" },
        ],
      }),
    ).toBe("ep-2");
    expect(productionScopeEpisodeId({ kind: "project", id: "p-1", ancestors: [] })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  formatConsistencyRate,
  summarizeCharacterConsistency,
  type ConsistencySample,
} from "./character-consistency-rate";

const sample = (over: Partial<ConsistencySample>): ConsistencySample => ({
  episodeId: "ep-1", characterId: "hero", cutId: "cut-1",
  face: "kept", outfit: "kept", ...over,
});

describe("캐릭터 일관성 유지율", () => {
  it("표본이 없으면 비율을 만들지 않는다", () => {
    const summary = summarizeCharacterConsistency("hero", []);
    expect(summary.face.rate).toBeNull();
    expect(formatConsistencyRate(summary.face)).toBe("측정 표본 없음");
  });

  it("미측정은 분모에서 빼고 회차별로 나눈다", () => {
    const summary = summarizeCharacterConsistency("hero", [
      sample({ cutId: "c1" }),
      sample({ cutId: "c2", face: "changed", outfit: "unmeasured" }),
      sample({ cutId: "c3", episodeId: "ep-2", face: "unmeasured" }),
      sample({ cutId: "c4", characterId: "other", face: "changed" }),
    ]);
    expect(summary.face).toEqual({ measured: 2, kept: 1, rate: 0.5 });
    expect(summary.outfit).toEqual({ measured: 2, kept: 2, rate: 1 });
    expect(summary.episodes.map((e) => e.episodeId)).toEqual(["ep-1", "ep-2"]);
  });
});

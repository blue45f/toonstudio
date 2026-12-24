import { describe, expect, it } from "vitest";

import {
  buildColorizeLayerGuarantee,
  validateColorizeLayerSplit,
} from "./colorize-layer-guarantee";

function rgba(width: number, height: number, alpha: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < out.length; i += 4) out[i] = alpha;
  return out;
}

const SKIPPED = [{ layer: "highlight", reason: "원본에 정보가 없어요." }] as const;

describe("채색 층 분리 보장", () => {
  it("기기 채색은 선화·음영·밑색 분리, 하이라이트는 사유와 함께 없음이다", () => {
    const guarantee = buildColorizeLayerGuarantee({
      source: "on-device-split",
      separatedKinds: ["line", "shading", "flat-color"],
    });
    expect(guarantee.level).toBe("full");
    expect(guarantee.separatedCount).toBe(3);
    expect(guarantee.rows.map((row) => row.state)).toEqual([
      "separated",
      "separated",
      "separated",
      "missing",
    ]);
    expect(guarantee.warningKo).toBeNull();
  });

  it("서버 채색은 한 장으로 합쳐진 것으로 정직하게 보인다", () => {
    const guarantee = buildColorizeLayerGuarantee({ source: "cloud-flat" });
    expect(guarantee.level).toBe("flat");
    expect(guarantee.separatedCount).toBe(0);
    expect(guarantee.summaryKo).toContain("층 분리 없음");
    expect(guarantee.warningKo).toContain("자동 채색 힌트");
    expect(guarantee.rows.find((row) => row.kind === "line")?.state).toBe("merged");
  });

  it("분리 결과가 조건을 갖추면 검증을 통과한다", () => {
    const result = validateColorizeLayerSplit({
      width: 2,
      height: 2,
      layers: [
        { id: "line", rgba: rgba(2, 2, 255) },
        { id: "shading", rgba: rgba(2, 2, 255) },
        { id: "color", rgba: rgba(2, 2, 255) },
      ],
      skipped: SKIPPED,
    });
    expect(result.ok).toBe(true);
    expect(result.issuesKo).toEqual([]);
    expect(result.guarantee.level).toBe("full");
  });

  it("층 누락·순서·빈 선화·사유 누락을 문제로 적는다", () => {
    const result = validateColorizeLayerSplit({
      width: 2,
      height: 2,
      layers: [
        { id: "color", rgba: rgba(2, 2, 255) },
        { id: "line", rgba: rgba(2, 2, 0) },
      ],
      skipped: [],
    });
    expect(result.ok).toBe(false);
    expect(result.issuesKo.join(" ")).toContain("음영 층이 없어요");
    expect(result.issuesKo.join(" ")).toContain("층 순서");
    expect(result.issuesKo.join(" ")).toContain("선화 층이 비어 있어요");
    expect(result.issuesKo.join(" ")).toContain("하이라이트");
  });

  it("크기가 다른 층은 통과시키지 않는다", () => {
    const result = validateColorizeLayerSplit({
      width: 2,
      height: 2,
      layers: [
        { id: "line", rgba: rgba(2, 2, 255) },
        { id: "shading", rgba: rgba(1, 1, 255) },
        { id: "color", rgba: rgba(2, 2, 255) },
      ],
      skipped: SKIPPED,
    });
    expect(result.ok).toBe(false);
    expect(result.issuesKo.join(" ")).toContain("음영 층 크기");
  });
});

import { describe, expect, it } from "vitest";

import { evaluateLocalizeWebtoonBubbleHealth, mapArtDirectorIssuesToProductionLayers } from "./ai-webtoon-storyboard-assist";

describe("AI 결과에 덧붙이는 정보", () => {
  it("아트 디렉터가 찾은 문제를 고칠 레이어로 나누고, 한 말풍선에 넣기 긴 번역을 센다", () => {
    const actions = mapArtDirectorIssuesToProductionLayers({
      issues: [
        {
          id: "issue-1",
          category: "perspective",
          severity: "high",
          confidence: "high",
          title: "소실점 어긋남",
          detail: "배경 투시선이 인물 발밑과 어긋납니다.",
          fix: "3D 카메라 수평선을 재정렬하세요.",
          region: null,
        },
        {
          id: "issue-2",
          category: "contrast",
          severity: "medium",
          confidence: "high",
          title: "역광 대비 부족",
          detail: "인물 실루엣이 배경에 묻힙니다.",
          fix: "림라이트 레이어를 추가하세요.",
          region: null,
        },
      ],
    });
    expect(actions).toHaveLength(2);
    expect(actions[0]?.targetLayerId).toBe("background-3d");
    expect(actions[1]?.targetLayerId).toBe("cel-shading-light");

    const health = evaluateLocalizeWebtoonBubbleHealth({
      lines: [
        {
          index: 1,
          source: "짧은 대사",
          translation: "Short line.",
          shorter: null,
          note: null,
          missing: false,
        },
        {
          index: 2,
          source: "긴 대사",
          translation:
            "This translated line is intentionally very long so that it exceeds forty-two characters in a single bubble.",
          shorter: null,
          note: null,
          missing: false,
        },
      ],
    });
    expect(health.totalLines).toBe(2);
    expect(health.mobileSafeLineCount).toBe(1);
    expect(health.mobileOverflowLineIndices).toEqual([2]);
    expect(health.readinessScore).toBe(50);
  });
});

import { describe, expect, it } from "vitest";
import type { BubbleEl, DrawEl, El, FrameEl } from "../studio-element-model";
import { auditEpisodeContinuity } from "./cut-episode-continuity-auditor";

const makeFrame = (id: string, x: number, y: number, bgColor = "#ffffff", summary?: string): FrameEl => ({
  id, type: "frame", x, y, width: 800, height: 600, bgColor, ...(summary ? { storyBeat: { type: "setup", summary } } : {}),
});

const makeBubble = (
  id: string, text: string, x: number, y: number, tail: BubbleEl["tail"] = "left", variant: BubbleEl["variant"] = "speech",
): BubbleEl => ({
  id, type: "bubble", variant, text, x, y, width: 220, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0, tail,
});

describe("cut-episode-continuity-auditor", () => {
  it("표시 중인 컷이 없으면 점수 100점과 빈 목록을 반환한다", () => {
    const stroke: DrawEl = { id: "draw-1", type: "draw", points: [0, 0, 50, 50], stroke: "#000000", strokeWidth: 2 };
    const report = auditEpisodeContinuity([stroke, { ...makeFrame("f-off", 0, 0), hidden: true }]);
    expect(report.frameCount).toBe(0);
    expect(report.continuityScore).toBe(100);
    expect(report.issues).toEqual([]);
  });

  it("전환 키워드 없는 배경 밝기 급변을 time-of-day-jump로 감지한다", () => {
    const flagged = auditEpisodeContinuity([makeFrame("f-1", 0, 0, "#f5f5f5"), makeFrame("f-2", 0, 700, "#101420")]);
    expect(flagged.issues.some((it) => it.kind === "time-of-day-jump" && it.frameId === "f-2")).toBe(true);
    expect(flagged.continuityScore).toBeLessThan(100);

    const excused = auditEpisodeContinuity([
      makeFrame("f-1", 0, 0, "#f5f5f5"),
      makeFrame("f-2", 0, 700, "#101420", "어린 시절 회상"),
    ]);
    expect(excused.issues.some((it) => it.kind === "time-of-day-jump")).toBe(false);
  });

  it("같은 화자 구역의 존댓말과 반말 급변을 speech-level-drift로 감지한다", () => {
    const elements: El[] = [
      makeFrame("f-1", 0, 0),
      makeBubble("b-1", "잠깐 기다려 주세요.", 100, 100, "left"),
      makeFrame("f-2", 0, 700),
      makeBubble("b-2", "지금 뭐해?", 100, 800, "left"),
    ];
    const drift = auditEpisodeContinuity(elements).issues.find((it) => it.kind === "speech-level-drift");
    expect(drift?.frameId).toBe("f-2");
    expect(drift?.relatedFrameId).toBe("f-1");
    expect(drift?.severity).toBe("critical");
  });

  it("반전 키워드 없이 꼬리 방향이 바뀌거나 엇갈리면 asymmetry-flip-risk로 감지한다", () => {
    const acrossFrames = auditEpisodeContinuity([
      makeFrame("f-1", 0, 0),
      makeBubble("b-1", "좋아요.", 100, 100, "left"),
      makeFrame("f-2", 0, 700),
      makeBubble("b-2", "알겠어요.", 480, 800, "right"),
    ]);
    expect(acrossFrames.issues.some((it) => it.kind === "asymmetry-flip-risk" && it.frameId === "f-2")).toBe(true);

    const intraFrame = auditEpisodeContinuity([
      makeFrame("f-cross", 0, 0),
      makeBubble("b-a", "이쪽이에요.", 80, 100, "right"),
      makeBubble("b-b", "저쪽이에요.", 480, 100, "left"),
    ]);
    expect(intraFrame.issues.some((it) => it.kind === "asymmetry-flip-risk" && it.frameId === "f-cross")).toBe(true);

    const withReversalCue = auditEpisodeContinuity([
      makeFrame("f-1", 0, 0),
      makeBubble("b-1", "좋아요.", 100, 100, "left"),
      makeFrame("f-2", 0, 700, "#ffffff", "뒤돌아서 마주 본다"),
      makeBubble("b-2", "알겠어요.", 480, 800, "right"),
    ]);
    expect(withReversalCue.issues.some((it) => it.kind === "asymmetry-flip-risk")).toBe(false);
  });

  it("소품이 직후 2컷 연속 사라지면 prop-drop 주의를 1회 보고한다", () => {
    const drops = auditEpisodeContinuity([
      makeFrame("f-1", 0, 0),
      makeBubble("b-1", "그 안경을 벗어 봐요.", 100, 100, "left"),
      makeFrame("f-2", 0, 700),
      makeBubble("b-2", "왜 그래요?", 100, 800, "left"),
      makeFrame("f-3", 0, 1400),
      makeBubble("b-3", "대답해 봐요.", 100, 1500, "left"),
      makeFrame("f-4", 0, 2100),
      makeBubble("b-4", "아무 말도 없어요.", 100, 2200, "left"),
    ]).issues.filter((it) => it.kind === "prop-drop");
    expect(drops).toHaveLength(1);
    expect(drops[0]?.severity).toBe("warn");
    expect(drops[0]?.frameId).toBe("f-3");
    expect(drops[0]?.relatedFrameId).toBe("f-1");
  });

  it("중간 명도 배경이 잠금 팔레트와 RGB 거리 0.25를 넘으면 palette-shift로 감지한다", () => {
    const report = auditEpisodeContinuity(
      [
        makeFrame("f-white", 0, 0, "#ffffff"),
        makeFrame("f-black", 0, 700, "#101010", "어린 시절 회상"),
        makeFrame("f-mid-ok", 0, 1400, "#4c6a92"),
        makeFrame("f-mid-bad", 0, 2100, "#b8453a"),
      ],
      { lockedPaletteHexes: ["#45658e", "#2d3b4e"] },
    );
    const shifts = report.issues.filter((it) => it.kind === "palette-shift");
    expect(shifts).toHaveLength(1);
    expect(shifts[0]?.frameId).toBe("f-mid-bad");
    expect(report.continuityScore).toBeGreaterThanOrEqual(0);
    expect(report.continuityScore).toBeLessThanOrEqual(100);
  });
});

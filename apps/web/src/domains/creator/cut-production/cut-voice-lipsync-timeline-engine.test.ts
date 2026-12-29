import { describe, expect, it } from "vitest";
import type { BubbleEl, DrawEl, El, FrameEl, TextEl } from "../studio-element-model";
import { CUT_VISEME_TO_VRM_MAP, buildCutVoiceAndLipsyncTimeline } from "./cut-voice-lipsync-timeline-engine";

const makeFrame = (id: string, x: number, y: number, width = 800, height = 600): FrameEl => ({
  id, type: "frame", x, y, width, height, bgColor: "#ffffff",
});

const makeBubble = (
  id: string, text: string, x: number, y: number, variant: BubbleEl["variant"] = "speech",
): BubbleEl => ({
  id, type: "bubble", variant, text, x, y, width: 220, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0,
});

const makeText = (id: string, text: string, x: number, y: number, extra?: Partial<TextEl>): TextEl => ({
  id, type: "text", text, x, y, width: 180, fontSize: 32, fill: "#111111", rotation: 0, ...extra,
});

describe("cut-voice-lipsync-timeline-engine", () => {
  it("빈 요소나 숨긴 컷만 있으면 안전한 정적 자막 폴백을 반환한다", () => {
    const result = buildCutVoiceAndLipsyncTimeline([{ ...makeFrame("f-hidden", 0, 0), hidden: true }]);
    expect(result.segmentCount).toBe(0);
    expect(result.totalDurationSec).toBe(0);
    expect(result.segments).toEqual([]);
    expect(result.reducedMotionFallback.mode).toBe("static-captions");
  });

  it("컷을 y, x 순으로 정렬하고 DrawEl·숨긴 말풍선을 안전하게 건너뛴다", () => {
    const stroke: DrawEl = { id: "draw-1", type: "draw", points: [0, 0, 120, 80], stroke: "#000000", strokeWidth: 4 };
    const elements: El[] = [
      stroke,
      makeFrame("f-2", 0, 700),
      makeFrame("f-1b", 900, 0),
      makeFrame("f-1a", 0, 0),
      makeBubble("b-1a", "가나다", 100, 100),
      { ...makeBubble("b-hidden", "숨김", 100, 150), hidden: true },
      makeBubble("b-2", "모두 멈춰!", 100, 800, "shout"),
    ];

    const timeline = buildCutVoiceAndLipsyncTimeline(elements);
    expect(timeline.segments.map((seg) => seg.frameId)).toEqual(["f-1a", "f-1b", "f-2"]);
    expect(timeline.segments[0]?.dialogueText).toBe("가나다");
    expect(timeline.segments[1]?.dialogueText).toBe("");
    expect(timeline.segments[2]?.dialogueText).toBe("모두 멈춰!");
    expect(timeline.segments[1]?.startSec).toBeCloseTo(timeline.segments[0]!.durationSec, 2);
    expect(timeline.totalDurationSec).toBeCloseTo(timeline.segments.reduce((acc, s) => acc + s.durationSec, 0), 2);
  });

  it("한글 초·중·종성을 분해해 aa/ee/oo/fv/closed 립싱크 키프레임을 만든다", () => {
    const timeline = buildCutVoiceAndLipsyncTimeline([makeFrame("f-1", 0, 0), makeBubble("b-1", "아 이 우 ㅂ!", 100, 100)]);
    const keyframes = timeline.segments[0]!.lipsyncKeyframes;
    const visemes = keyframes.map((k) => k.viseme);

    expect(visemes).toContain("aa");
    expect(visemes).toContain("ee");
    expect(visemes).toContain("oo");
    expect(visemes).toContain("fv");
    expect(visemes).toContain("closed");
    expect(keyframes[keyframes.length - 1]?.viseme).toBe("closed");

    for (let i = 1; i < keyframes.length; i += 1) {
      expect(keyframes[i]!.timeSec).toBeGreaterThanOrEqual(keyframes[i - 1]!.timeSec);
      expect(CUT_VISEME_TO_VRM_MAP[keyframes[i]!.viseme]).toBeDefined();
    }
  });

  it("말풍선 variant에 따라 속도와 피치를 조정하고 SFX 텍스트를 별도 큐로 분리한다", () => {
    const timeline = buildCutVoiceAndLipsyncTimeline(
      [
        makeFrame("f-shout", 0, 0),
        makeBubble("b-shout", "도망쳐!", 120, 120, "shout"),
        makeText("sfx-1", "쾅!!", 200, 300, { stroke: "#000000", strokeWidth: 4, fontStyle: "bold" }),
        makeFrame("f-thought", 0, 700),
        makeBubble("b-thought", "정말 괜찮을까...", 120, 820, "thought"),
      ],
      { minCutDurationSec: 2.0 },
    );
    const shoutSeg = timeline.segments[0]!;
    const thoughtSeg = timeline.segments[1]!;

    expect(shoutSeg.speechRate).toBeGreaterThan(thoughtSeg.speechRate);
    expect(shoutSeg.speechPitch).toBeGreaterThan(thoughtSeg.speechPitch);
    expect(shoutSeg.sfxCues).toHaveLength(1);
    expect(shoutSeg.sfxCues[0]?.text).toBe("쾅!!");
    expect(shoutSeg.sfxCues[0]?.intensity).toBeGreaterThan(0.5);
    expect(shoutSeg.dialogueText).toBe("도망쳐!");
    expect(shoutSeg.durationSec).toBeGreaterThanOrEqual(2.0);
    expect(thoughtSeg.durationSec).toBeGreaterThanOrEqual(2.0);
  });

  it("VRM 매핑 테이블이 5종 비짐을 모두 정규화된 0..1 값으로 제공한다", () => {
    for (const id of ["closed", "aa", "ee", "oo", "fv"] as const) {
      for (const value of Object.values(CUT_VISEME_TO_VRM_MAP[id])) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
    expect(CUT_VISEME_TO_VRM_MAP.closed).toEqual({ aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 });
  });
});

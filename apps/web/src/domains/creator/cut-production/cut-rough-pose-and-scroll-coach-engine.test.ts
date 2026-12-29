import { describe, expect, it } from "vitest";
import type { BubbleEl, DrawEl, El, FrameEl, ImageEl } from "../studio-element-model";
import { createCutRgbaBuffer, type CutRgbaBuffer } from "./cut-production-types";
import {
  analyzeEpisodeScrollRetentionAndHook, analyzeHandDrawnRoughStoryboardRgba, applyScrollRetentionRhythmAutofix,
  exportSeriesBibleAndProvenanceBundle, extractMannequinPoseAndHandFromImageRgba, importSeriesBibleBundle, SERIES_BIBLE_MAX_BYTES,
} from "./cut-rough-pose-and-scroll-coach-engine";

function fillRect(buf: CutRgbaBuffer, x0: number, y0: number, x1: number, y1: number, r = 24, g = 24, b = 28, a = 255): void {
  for (let y = Math.max(0, y0); y <= Math.min(buf.height - 1, y1); y += 1)
    for (let x = Math.max(0, x0); x <= Math.min(buf.width - 1, x1); x += 1) {
      const i = (y * buf.width + x) * 4;
      buf.data[i] = r; buf.data[i + 1] = g; buf.data[i + 2] = b; buf.data[i + 3] = a;
    }
}
const makeWhiteBuf = (w = 100, h = 100): CutRgbaBuffer => { const b = createCutRgbaBuffer(w, h); fillRect(b, 0, 0, w - 1, h - 1, 255, 255, 255, 255); return b; };
type FrameNode = Extract<El, { type: "frame" }>;
type BubbleNode = Extract<El, { type: "bubble" }>;
type DrawNode = Extract<El, { type: "draw" }>;
const makeFrame = (id: string, y: number, height: number, width = 760, extra: Partial<FrameNode> = {}): FrameNode => ({ id, type: "frame", x: 20, y, width, height, ...extra });
const makeBubble = (id: string, y: number, text: string, frameClipId?: string, extra: Partial<BubbleNode> = {}): BubbleNode =>
  ({ id, type: "bubble", variant: "speech", text, x: 80, y, width: 320, height: 110, fill: "#FFFFFF", textFill: "#1E1C24", rotation: 0, ...(frameClipId ? { frameClipId } : {}), ...extra });
const makeDraw = (id: string, points: number[], frameClipId?: string): DrawNode => ({ id, type: "draw", points, stroke: "#1E1C24", strokeWidth: 3, ...(frameClipId ? { frameClipId } : {}) });

describe("analyzeHandDrawnRoughStoryboardRgba", () => {
  it("infers empty canvas, two-shot separation, and high/low horizon angles", () => {
    const empty = analyzeHandDrawnRoughStoryboardRgba(makeWhiteBuf());
    expect(empty.estimatedSubjectCount).toBe(0); expect(empty.tensionScore).toBe(0);

    const twoShot = makeWhiteBuf();
    fillRect(twoShot, 8, 49, 92, 50); fillRect(twoShot, 14, 24, 30, 82); fillRect(twoShot, 70, 24, 86, 82);
    const twoRes = analyzeHandDrawnRoughStoryboardRgba(twoShot);
    expect(twoRes.estimatedSubjectCount).toBeGreaterThanOrEqual(2);
    expect(twoRes.shotType).toBe("two-shot"); expect(twoRes.recommendedCameraAngle).toBe("eye"); expect(twoRes.recommendedLensId).toBe("standard");

    const high = makeWhiteBuf(); fillRect(high, 6, 20, 94, 21); fillRect(high, 40, 42, 60, 82);
    const highRes = analyzeHandDrawnRoughStoryboardRgba(high);
    expect(highRes.horizonYRatio).toBeLessThan(0.32); expect(highRes.recommendedCameraAngle).toBe("high"); expect(highRes.shotType).toBe("high-angle");

    const low = makeWhiteBuf(); fillRect(low, 6, 78, 94, 79); fillRect(low, 36, 16, 64, 74);
    const lowRes = analyzeHandDrawnRoughStoryboardRgba(low);
    expect(lowRes.horizonYRatio).toBeGreaterThan(0.68); expect(lowRes.recommendedCameraAngle).toBe("low"); expect(lowRes.shotType).toBe("low-angle");
  });

  it("distinguishes extreme-closeup density, full-shot span, and bust-shot", () => {
    const closeup = makeWhiteBuf(); fillRect(closeup, 14, 14, 86, 86);
    const closeRes = analyzeHandDrawnRoughStoryboardRgba(closeup);
    expect(closeRes.shotType).toBe("extreme-closeup"); expect(closeRes.recommendedLensId).toBe("telephoto");
    expect(closeRes.tensionScore).toBeGreaterThanOrEqual(65); expect(closeRes.recommendedMood).toBe("dramatic-rim");

    const full = makeWhiteBuf(); fillRect(full, 42, 6, 58, 92);
    const fullRes = analyzeHandDrawnRoughStoryboardRgba(full);
    expect(fullRes.shotType).toBe("full-shot"); expect(fullRes.recommendedLensId).toBe("wide");

    const bust = makeWhiteBuf(); fillRect(bust, 34, 26, 66, 68);
    const bustRes = analyzeHandDrawnRoughStoryboardRgba(bust);
    expect(bustRes.shotType).toBe("bust-shot"); expect(bustRes.tensionScore).toBeLessThan(closeRes.tensionScore);
    expect(analyzeHandDrawnRoughStoryboardRgba(makeWhiteBuf(2, 2)).horizonYRatio).toBe(0.5);
  });
});

describe("extractMannequinPoseAndHandFromImageRgba", () => {
  it("extracts torso PCA tilt, arm raise, leg stride, and fist/open/pointing hand curls", () => {
    const empty = extractMannequinPoseAndHandFromImageRgba(createCutRgbaBuffer(64, 64), "left");
    expect(empty.confidence).toBe(0); expect(empty.handCurls.left).toBeDefined(); expect(empty.handCurls.right).toBeUndefined();

    const tiltedRight = createCutRgbaBuffer(100, 120);
    for (let y = 18; y <= 98; y += 1) { const cx = Math.round(50 + (58 - y) * 0.42); fillRect(tiltedRight, cx - 7, y, cx + 7, y); }
    fillRect(tiltedRight, 10, 14, 34, 28); fillRect(tiltedRight, 20, 90, 36, 112); fillRect(tiltedRight, 66, 90, 82, 112);
    const poseRes = extractMannequinPoseAndHandFromImageRgba(tiltedRight, "both");
    expect(poseRes.torsoTiltDeg).toBeGreaterThan(8);
    expect(poseRes.jointRotationsDeg.spine[2]).toBe(poseRes.torsoTiltDeg);
    expect(Math.abs(poseRes.jointRotationsDeg.shoulderL[2])).toBeGreaterThan(Math.abs(poseRes.jointRotationsDeg.shoulderR[2]));
    expect(poseRes.jointRotationsDeg.kneeL[0]).toBeGreaterThan(15); expect(poseRes.confidence).toBeGreaterThan(0.5);

    const tiltedLeft = createCutRgbaBuffer(100, 120);
    for (let y = 18; y <= 98; y += 1) { const cx = Math.round(50 - (58 - y) * 0.42); fillRect(tiltedLeft, cx - 7, y, cx + 7, y); }
    expect(extractMannequinPoseAndHandFromImageRgba(tiltedLeft, "left").torsoTiltDeg).toBeLessThan(-8);

    const fist = createCutRgbaBuffer(80, 80); fillRect(fist, 22, 22, 58, 58);
    const fistRes = extractMannequinPoseAndHandFromImageRgba(fist, "right");
    expect(fistRes.detectedHandKind).toBe("fist"); expect(fistRes.handCurls.right!.index).toBeGreaterThan(0.8);

    const open = createCutRgbaBuffer(80, 80); fillRect(open, 20, 44, 60, 72);
    for (const fx of [20, 30, 40, 50, 58]) fillRect(open, fx, 10, fx + 3, 46);
    const openRes = extractMannequinPoseAndHandFromImageRgba(open, "right");
    expect(openRes.detectedHandKind).toBe("open"); expect(openRes.handCurls.right!.middle).toBeLessThan(0.2);

    const pointing = createCutRgbaBuffer(80, 80); fillRect(pointing, 20, 46, 60, 74); fillRect(pointing, 36, 8, 44, 48);
    const pointRes = extractMannequinPoseAndHandFromImageRgba(pointing, "right");
    expect(pointRes.detectedHandKind).toBe("pointing");
    expect(pointRes.handCurls.right!.index).toBeLessThan(0.2); expect(pointRes.handCurls.right!.middle).toBeGreaterThan(0.85);
  });
});

describe("analyzeEpisodeScrollRetentionAndHook & applyScrollRetentionRhythmAutofix", () => {
  it("flags drop-off risks and shifts frames, bubbles, and DrawEl points consistently", () => {
    const heavy = "이 대사는 설명이 너무 길어서 독자가 모바일 화면에서 세로 스크롤을 내리다 지치기 쉬운 분량이에요.";
    const elements: El[] = [
      makeFrame("f1", 20, 360), makeBubble("b1", 60, heavy, "f1"),
      makeFrame("f2", 392, 360), makeBubble("b2", 430, heavy, "f2", { tailAnchorPoint: { x: 180, y: 520 } }),
      makeFrame("f3", 764, 360), makeBubble("b3", 800, heavy, "f3"), makeDraw("d3", [100, 820, 220, 910], "f3"),
      makeFrame("f4", 1136, 360), makeDraw("d4", [120, 1200, 240, 1300]),
    ];
    const before = analyzeEpisodeScrollRetentionAndHook(elements, 800);
    expect([...new Set(before.dropoffRisks.map((r) => r.kind))]).toEqual(
      expect.arrayContaining(["cramped-gutter", "dialogue-wall", "monotonous-height", "flat-opening"]),
    );

    const fixed = applyScrollRetentionRhythmAutofix(elements);
    expect((elements[2] as FrameEl).y).toBe(392);
    const f2 = fixed.find((el): el is FrameEl => el.id === "f2")!, b2 = fixed.find((el): el is BubbleEl => el.id === "b2")!;
    const f3 = fixed.find((el): el is FrameEl => el.id === "f3")!, d3 = fixed.find((el): el is DrawEl => el.id === "d3")!;
    const f4 = fixed.find((el): el is FrameEl => el.id === "f4")!, d4 = fixed.find((el): el is DrawEl => el.id === "d4")!;
    expect(d3.points[1]! - 820).toBe(f3.y - 764); expect(d3.points[0]).toBe(100);
    expect(d4.points[1]! - 1200).toBe(f4.y - 1136); expect(b2.tailAnchorPoint!.y - 520).toBe(f2.y - 392);

    const after = analyzeEpisodeScrollRetentionAndHook(fixed, 800);
    expect(after.dropoffRisks.some((r) => r.kind === "cramped-gutter")).toBe(false);
    expect(after.cliffhangerScore).toBeGreaterThan(before.cliffhangerScore);
    expect(applyScrollRetentionRhythmAutofix(fixed)).toEqual(fixed);

    const dynamic = analyzeEpisodeScrollRetentionAndHook([
      makeFrame("hidden", 0, 100, 760, { hidden: true }),
      makeFrame("d1", 20, 720), makeBubble("db1", 80, "지금 시작한다."),
      makeFrame("d2", 830, 320), makeBubble("db2", 870, "정말?"),
      makeFrame("d3", 1310, 680, 760, { storyBeat: { type: "climax", summary: "반전" } }),
    ], 800);
    expect(dynamic.frameCount).toBe(3);
    expect(dynamic.firstThreeScrollHookScore).toBeGreaterThan(before.firstThreeScrollHookScore);
    expect(dynamic.dropoffRisks).toHaveLength(0);
  });
});

describe("exportSeriesBibleAndProvenanceBundle & importSeriesBibleBundle", () => {
  it("exports verified provenance counts, round-trips cleanly, and rejects tampered or oversized payloads", () => {
    const imgBase: Omit<ImageEl, "id"> = { type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 100, height: 100, rotation: 0 };
    const els: El[] = [
      makeFrame("f1", 0, 400), makeDraw("d1", [10, 10, 40, 40]),
      { id: "i-srv", ...imgBase, aiProvenance: { action: "generated", transport: "server", provider: "demo", model: "m" } },
      { id: "i-byok", ...imgBase, aiProvenance: { action: "edited", transport: "byok", provider: "custom", model: "m" } },
      { id: "i-unk", ...imgBase },
    ];
    const exp = exportSeriesBibleAndProvenanceBundle({
      seriesTitleKo: "푸른 옥상의 기록", mannequinBodyPresetId: "webtoon-seven-half", elements: els,
      stylePresets: [{ id: "st-1", labelKo: "야간 선화", paletteHexes: ["#1e1c24", "#bad", "invalid"], lineWeightPx: 2.2 }],
      assetSlots: [{ id: "as-1", category: "character", name: "서연", descriptionKo: "주인공 교복" }],
    });
    expect(exp.provenanceSummary).toMatchObject({ localProceduralCount: 2, serverAiCount: 1, byokAiCount: 1, unknownRightsCount: 1 });
    expect(importSeriesBibleBundle(exp.json)).toEqual({ ok: true, bundle: exp.bundle });
    expect(importSeriesBibleBundle(exp.json.replace('"serverAiCount":1', '"serverAiCount":0')).ok).toBe(false);
    expect(importSeriesBibleBundle("{bad-json").ok).toBe(false);
    expect(importSeriesBibleBundle("[]").ok).toBe(false);
    expect(importSeriesBibleBundle(" ".repeat(SERIES_BIBLE_MAX_BYTES + 10)).ok).toBe(false);
  });
});

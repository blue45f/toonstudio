import { beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  TENSION_MAP_CONFIG,
  TENSION_MAP_VERSION,
  type TensionCut,
  type TensionMapResult,
  type TensionSegment,
} from "./webtoon-tension-map";
import { TENSION_MAP_SAMPLE_SCRIPT, buildTensionMapView } from "./webtoon-tension-map-source";
import {
  describeSegmentReason,
  describeTensionPoint,
  rangeText,
  summarizeTensionMap,
} from "./webtoon-tension-text";

function sampleResult(): TensionMapResult {
  const view = buildTensionMapView({ kind: "script", script: TENSION_MAP_SAMPLE_SCRIPT, panels: [] });
  if (view.status !== "ready") throw new Error("sample script must produce a curve");
  return view.result;
}

function makeCut(index: number, tension: number, flags: readonly TensionCut["flags"][number][] = []): TensionCut {
  return {
    id: `cut-${index}`,
    index,
    summary: `컷 ${index + 1}`,
    emotion: "calm",
    shotScale: "medium-shot",
    cameraAngle: "eye-level",
    dwellSec: 2,
    heightPx: 500,
    gutterBeforePx: 100,
    dialogueCount: 1,
    basis: ["emotion", "shot", "dwell"],
    components: { emotion: 0.2, shot: 0.4, tempo: 0.5 },
    tension,
    flags,
  };
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

describe("webtoon-tension-text", () => {
  it("formats point descriptions with and without flags in ko and en", () => {
    const result = sampleResult();

    expect(describeTensionPoint(result.cuts[0]!)).toBe("컷 1, 긴장도 0.39, 늘어짐 후보");
    expect(describeTensionPoint(result.cuts[4]!)).toBe("컷 5, 긴장도 0.87, 절정 후보, 급함 후보");
    expect(describeTensionPoint(result.cuts[5]!)).toBe("컷 6, 긴장도 0.34");

    useI18n.getState().setLang("en");
    expect(describeTensionPoint(result.cuts[4]!)).toBe(
      "Cut 5, tension 0.87, Climax candidate, Rush candidate",
    );
    expect(describeTensionPoint(result.cuts[5]!)).toBe("Cut 6, tension 0.34");
  });

  it("formats single-cut and multi-cut segment ranges using 1-based cut numbers", () => {
    expect(rangeText({ startIndex: 4, endIndex: 4 })).toBe("5");
    expect(rangeText({ startIndex: 0, endIndex: 3 })).toBe("1–4");
  });

  it("builds segment reasons from live config thresholds in ko and en", () => {
    const cuts = [makeCut(0, 0.25), makeCut(1, 0.87)];
    const peakSegment: TensionSegment = { kind: "climax", startIndex: 1, endIndex: 1, reason: "peak" };
    const riseSegment: TensionSegment = { kind: "rush", startIndex: 1, endIndex: 1, reason: "abrupt-rise" };
    const fastSegment: TensionSegment = { kind: "rush", startIndex: 0, endIndex: 1, reason: "fast-dwell-run" };
    const dragSegment: TensionSegment = { kind: "drag", startIndex: 0, endIndex: 1, reason: "low-tension-run" };

    expect(describeSegmentReason(peakSegment, cuts)).toContain("0.87");
    expect(describeSegmentReason(peakSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.climaxMinTension),
    );
    expect(describeSegmentReason(riseSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.abruptRise),
    );
    expect(describeSegmentReason(fastSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.dwell.fastSec),
    );
    expect(describeSegmentReason(fastSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.rushMinRun),
    );
    expect(describeSegmentReason(dragSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.dragMaxTension),
    );
    expect(describeSegmentReason(dragSegment, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.dragMinRun),
    );

    useI18n.getState().setLang("en");
    expect(describeSegmentReason(peakSegment, cuts)).toContain("0.87");
    expect(describeSegmentReason({ kind: "climax", startIndex: 99, endIndex: 99, reason: "peak" }, cuts)).toContain(
      String(TENSION_MAP_CONFIG.segments.climaxMinTension),
    );
  });

  it("summarizes empty maps, segment-free maps, and real sample results in ko and en", () => {
    expect(
      summarizeTensionMap({
        version: TENSION_MAP_VERSION,
        cuts: [],
        segments: [],
        excluded: [],
        truncated: false,
        averageTension: 0,
        peakIndex: null,
      }),
    ).toBe("");

    const calmCuts = [makeCut(0, 0.52), makeCut(1, 0.48)];
    const quietMap: TensionMapResult = {
      version: TENSION_MAP_VERSION,
      cuts: calmCuts,
      segments: [],
      excluded: [],
      truncated: false,
      averageTension: 0.5,
      peakIndex: 0,
    };
    expect(summarizeTensionMap(quietMap)).toBe("2컷 · 평균 긴장도 0.50 · 최고 0.52(컷 1) · 후보 구간 없음");

    useI18n.getState().setLang("en");
    expect(summarizeTensionMap(quietMap)).toBe(
      "2 cuts · average tension 0.50 · highest 0.52 (cut 1) · No candidate segments",
    );

    useI18n.getState().setLang("ko");
    const sample = sampleResult();
    const koSummary = summarizeTensionMap(sample);
    expect(koSummary).toContain(`${sample.cuts.length}컷`);
    expect(koSummary).toContain(`평균 긴장도 ${sample.averageTension.toFixed(2)}`);
    expect(koSummary).toContain("절정 후보: 컷");
    expect(koSummary).toContain("급함 후보: 컷");
    expect(koSummary).toContain("늘어짐 후보: 컷");
    expect(koSummary).not.toContain("후보 구간 없음");

    useI18n.getState().setLang("en");
    const enSummary = summarizeTensionMap(sample);
    expect(enSummary).toContain(`${sample.cuts.length} cuts`);
    expect(enSummary).toContain("Climax candidate: cuts");
    expect(enSummary).toContain("Rush candidate: cuts");
    expect(enSummary).toContain("Drag candidate: cuts");
  });
});

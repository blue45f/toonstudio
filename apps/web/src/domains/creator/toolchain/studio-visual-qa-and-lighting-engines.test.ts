import { describe, expect, it } from "vitest";

import {
  LIGHTING_DNA_LOOKBOOK_PRESETS,
  buildLightingDnaCssAndShaderUniforms,
  getLightingDnaPreset,
  syncLightingDnaAcrossEpisode,
  type EpisodeLightingCutSample,
} from "./studio-lighting-dna-lookbook";
import {
  EPISODE_SUBWAY_STATIONS,
  buildEpisodeSubwayRadar,
  reprojectLinkedInkAnchors,
  type SubwayRadarCutInput,
} from "./studio-linked-ink-and-subway-radar";
import { analyzeMobileReaderRhythm } from "./studio-reader-rhythm-analyzer";
import {
  applyOneTapQaFix,
  buildTrialReceiptDiff,
  buildTrialReceiptDiffSync,
  computePixelAndEdgeDiffHeatmap,
  computeWcagContrastRatio,
  runCutFourAxisQaAudit,
  type CutQaInput,
} from "./studio-visual-qa-diff-engine";

function makeRgbaFrame(
  width: number,
  height: number,
  paintBox?: { x0: number; y0: number; x1: number; y1: number; rgba: [number, number, number, number] },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const inBox =
        paintBox &&
        x >= paintBox.x0 &&
        x <= paintBox.x1 &&
        y >= paintBox.y0 &&
        y <= paintBox.y1;
      const [r, g, b, a] = inBox ? paintBox.rgba : [245, 242, 236, 255];
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return buf;
}

describe("studio-visual-qa-diff-engine", () => {
  it("동일한 프레임에서는 변화율 0·핫스팟 0건을 반환하고, 색상·엣지 변경 구간에는 2중 히트맵과 핫스팟 좌표를 생성한다", () => {
    const w = 24;
    const h = 24;
    const base = makeRgbaFrame(w, h);
    const same = computePixelAndEdgeDiffHeatmap(base, base, w, h);
    expect(same.totalPixels).toBe(w * h);
    expect(same.changedPixelCount).toBe(0);
    expect(same.changeRatio).toBe(0);
    expect(same.hotspots).toEqual([]);

    const edited = makeRgbaFrame(w, h, { x0: 14, y0: 12, x1: 21, y1: 19, rgba: [28, 72, 168, 255] });
    const diff = computePixelAndEdgeDiffHeatmap(base, edited, w, h);

    expect(diff.colorDiffHeatmapRgba).toHaveLength(w * h * 4);
    expect(diff.edgeDiffHeatmapRgba).toHaveLength(w * h * 4);
    expect(diff.changedPixelCount).toBeGreaterThan(0);
    expect(diff.changeRatio).toBeGreaterThan(0.05);
    expect(diff.maxDeltaE).toBeGreaterThan(30);
    expect(diff.maxEdgeDiff).toBeGreaterThan(15);
    expect(diff.hotspots.length).toBeGreaterThan(0);
    expect(diff.hotspots[0]?.x).toBeGreaterThanOrEqual(12);
    expect(diff.hotspots[0]?.y).toBeGreaterThanOrEqual(10);
  });

  it("4축 컷 QA 감사가 투시 오차·두신비·800px 36px 여백/WCAG 4.5:1·Rights BOM을 검출하고 1탭 자동 수정으로 불변 교정한다", () => {
    const defectiveCut: CutQaInput = {
      id: "cut-07",
      cutNumber: 7,
      title: "옥상 추격 컷",
      perspectiveDriftDeg: 4.8,
      headBodyRatioDeltaPct: 12.5,
      marginLeftPx: 18,
      marginRightPx: 22,
      dialogueTextColor: "#9ca3af",
      dialogueBgColor: "#f3f4f6",
      assets: [
        { id: "a-bg", name: "도시 옥상 팩", license: "toonstudio-standard", verified: true },
        { id: "a-prop", name: "연구용 드론 소품", license: "CC-BY-NC-4.0", verified: true },
        { id: "a-brush", name: "미검증 스탬프", license: "unknown", verified: false },
      ],
    };

    expect(computeWcagContrastRatio("#11161d", "#faf8f3")).toBeGreaterThanOrEqual(15);
    expect(computeWcagContrastRatio(defectiveCut.dialogueTextColor, defectiveCut.dialogueBgColor)).toBeLessThan(4.5);

    const report = runCutFourAxisQaAudit(defectiveCut);
    expect(report.passed).toBe(false);
    expect(report.axes).toEqual({
      perspectiveOk: false,
      proportionOk: false,
      readabilityWcagOk: false,
      rightsBomOk: false,
    });
    expect(report.pins).toHaveLength(4);
    expect(report.pins.map((p) => p.pinNumber)).toEqual([1, 2, 3, 4]);

    let currentCut = defectiveCut;
    for (const pin of report.pins) {
      const nextCut = applyOneTapQaFix(currentCut, pin.id);
      // 불변성 보장: 원본 객체와 에셋 배열을 변조하지 않는다.
      expect(nextCut).not.toBe(currentCut);
      expect(defectiveCut.perspectiveDriftDeg).toBe(4.8);
      expect(defectiveCut.assets[1]?.license).toBe("CC-BY-NC-4.0");
      const reAudit = runCutFourAxisQaAudit(nextCut);
      expect(reAudit.pins.some((candidate) => candidate.id === pin.id)).toBe(false);
      currentCut = nextCut;
    }

    const finalAudit = runCutFourAxisQaAudit(currentCut);
    expect(finalAudit.passed).toBe(true);
    expect(finalAudit.score).toBe(100);
    expect(finalAudit.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(finalAudit.minMarginPx).toBeGreaterThanOrEqual(36);
  });

  it("3컷 트라이얼·리비전 SHA-256 비교 영수증을 Web Crypto 및 순수 TS 폴백으로 결정론적 생성한다", async () => {
    const beforeCut: CutQaInput = {
      id: "cut-03",
      cutNumber: 3,
      title: "3컷 트라이얼 시안",
      perspectiveDriftDeg: 3.9,
      headBodyRatioDeltaPct: 4.0,
      marginLeftPx: 42,
      marginRightPx: 44,
      dialogueTextColor: "#11161d",
      dialogueBgColor: "#ffffff",
      assets: [{ id: "a1", name: "기본 잉크", license: "toonstudio-standard", verified: true }],
    };
    const afterCut = applyOneTapQaFix(beforeCut, "cut-03-pin-perspective");

    const asyncReceipt = await buildTrialReceiptDiff(beforeCut, afterCut, {
      decision: "approved",
      reviewerName: "김피디",
      note: "투시 오차 교정 완료",
    });
    const syncReceipt = buildTrialReceiptDiffSync(beforeCut, afterCut, {
      decision: "approved",
      reviewerName: "김피디",
      note: "투시 오차 교정 완료",
    });

    expect(asyncReceipt.beforeSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(asyncReceipt.afterSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(asyncReceipt.receiptSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(asyncReceipt.beforeSha256).not.toBe(asyncReceipt.afterSha256);
    expect(asyncReceipt.receiptSha256).toBe(syncReceipt.receiptSha256);
    expect(asyncReceipt.resolvedPinCount).toBe(1);
    expect(asyncReceipt.remainingPinCount).toBe(0);
    expect(asyncReceipt.changedFields).toContain("투시 정렬 오차");
  });
});

describe("studio-reader-rhythm-analyzer", () => {
  it("390×844 독자 뷰 기준으로 balanced·crowded(>45자/좁은 여백)·too-sparse·seam-risk(720/800px 걸침)와 Y 오프셋을 산출한다", () => {
    const analysis = analyzeMobileReaderRhythm(
      [
        {
          id: "c1",
          cutNumber: 1,
          heightPx: 520,
          blankSpaceAfterPx: 280,
          dialogueText: "오늘 밤 약속 잊지 마.",
          speechBubbleCount: 1,
        },
        {
          id: "c2",
          cutNumber: 2,
          heightPx: 420,
          blankSpaceAfterPx: 40,
          dialogueText:
            "지금 당장 옥상으로 올라가지 않으면 우리가 준비한 모든 단서가 한꺼번에 사라져 버릴지도 모른다고 했잖아!",
          speechBubbleCount: 3,
        },
        {
          id: "c3",
          cutNumber: 3,
          heightPx: 160,
          blankSpaceAfterPx: 620,
          dialogueText: "",
          speechBubbleCount: 0,
        },
        {
          id: "c4",
          cutNumber: 4,
          heightPx: 520,
          blankSpaceAfterPx: 150,
          dialogueText: "문 뒤에 누군가 서 있어.",
          speechBubbleCount: 1,
        },
      ],
      390,
      844,
    );

    expect(analysis.viewportWidth).toBe(390);
    expect(analysis.viewportHeight).toBe(844);
    expect(analysis.points).toHaveLength(4);
    expect(analysis.points[0]?.status).toBe("balanced");
    expect(analysis.points[1]?.status).toBe("crowded");
    expect(analysis.points[1]?.dialogueCharCount).toBeGreaterThan(45);
    expect(analysis.points[2]?.status).toBe("too-sparse");
    expect(analysis.points[3]?.status).toBe("seam-risk");
    expect(analysis.seamRiskCount).toBeGreaterThanOrEqual(1);
    expect(analysis.points.every((p) => p.pacingAmplitude >= 0 && p.pacingAmplitude <= 100)).toBe(true);
    for (let i = 1; i < analysis.points.length; i += 1) {
      expect(analysis.points[i]!.jumpYOffset).toBeGreaterThan(analysis.points[i - 1]!.jumpYOffset);
    }
  });
});

describe("studio-lighting-dna-lookbook", () => {
  it("5종 룩북 프리셋과 CSS filter + Float32Array(12) 유니폼을 생성하고 60컷 동기화 시 원본 픽셀 불변 및 분산 감소를 증명한다", () => {
    expect(LIGHTING_DNA_LOOKBOOK_PRESETS.map((p) => p.id)).toEqual([
      "seoul-sunset-alley",
      "midnight-alley-ink",
      "warm-atelier-daylight",
      "cold-rain-thriller",
      "golden-ballroom",
    ]);

    const keyDna = getLightingDnaPreset("seoul-sunset-alley");
    const shader = buildLightingDnaCssAndShaderUniforms(keyDna);
    expect(shader.cssFilter).toContain("brightness(");
    expect(shader.cssFilter).toContain("contrast(");
    expect(shader.cssFilter).toContain("saturate(");
    expect(shader.shaderUniforms).toBeInstanceOf(Float32Array);
    expect(shader.shaderUniforms).toHaveLength(12);

    const rawPixels = new Uint8ClampedArray([120, 90, 210, 255, 64, 180, 140, 255]);
    const rawSnapshot = new Uint8ClampedArray(rawPixels);

    const sixtyCuts: EpisodeLightingCutSample[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `cut-${String(idx + 1).padStart(2, "0")}`,
      cutNumber: idx + 1,
      meanRgb: [
        70 + ((idx * 37) % 165),
        60 + ((idx * 53) % 155),
        80 + ((idx * 41) % 160),
      ],
      colorTempKelvin: 3100 + ((idx * 410) % 4800),
      exposureEv: ((idx % 5) - 2) * 0.25,
      sourcePixels: idx === 0 ? rawPixels : undefined,
    }));

    const synced = syncLightingDnaAcrossEpisode(keyDna, sixtyCuts);
    expect(synced.totalCuts).toBe(60);
    expect(synced.syncedCuts).toHaveLength(60);
    expect(synced.sourceMutated).toBe(false);
    expect(rawPixels).toEqual(rawSnapshot);
    expect(synced.afterColorVariance).toBeLessThan(synced.beforeColorVariance);
    expect(synced.varianceDropPct).toBeGreaterThan(70);
  });
});

describe("studio-linked-ink-and-subway-radar", () => {
  it("3D 카메라 yaw/pitch/fov 변화 시 선화·말풍선 앵커를 실시간 재투영하고 동일 카메라에서는 좌표를 보존한다", () => {
    const anchors = [
      { id: "ink-1", kind: "stroke" as const, screenX: 400, screenY: 300, depthZ: 4.0, labelKo: "캐릭터 실루엣" },
      { id: "bub-1", kind: "bubble" as const, screenX: 520, screenY: 180, depthZ: 3.2, labelKo: "핵심 대사풍선" },
    ];
    const cam0 = { yawDeg: 0, pitchDeg: 0, fovDeg: 45, viewportWidth: 800, viewportHeight: 600 };

    const identity = reprojectLinkedInkAnchors(anchors, cam0, cam0);
    expect(identity[0]?.driftPx).toBe(0);
    expect(identity[1]?.driftPx).toBe(0);

    const panned = reprojectLinkedInkAnchors(anchors, cam0, {
      yawDeg: 18,
      pitchDeg: -6,
      fovDeg: 35,
      viewportWidth: 800,
      viewportHeight: 600,
    });
    expect(panned[0]?.visible).toBe(true);
    expect(panned[0]?.driftPx).toBeGreaterThan(20);
    expect(panned[1]?.scaleFactor).toBeGreaterThan(1);
  });

  it("60컷을 6개 노선 역(01 기획·콘티 ~ 06 권리·출고)에 배치하고 병목 컷과 광장 워프 링크를 생성한다", () => {
    expect(EPISODE_SUBWAY_STATIONS).toHaveLength(6);
    expect(EPISODE_SUBWAY_STATIONS[0]?.labelKo).toBe("01 기획·콘티");
    expect(EPISODE_SUBWAY_STATIONS[5]?.labelKo).toBe("06 권리·출고");

    const cuts: SubwayRadarCutInput[] = Array.from({ length: 60 }, (_, idx) => {
      const station = EPISODE_SUBWAY_STATIONS[idx % 6]!;
      const isDelayed = idx === 14 || idx === 27;
      const hasQaPin = idx === 38;
      return {
        id: `cut-${String(idx + 1).padStart(2, "0")}`,
        cutNumber: idx + 1,
        stationId: station.id,
        waitHours: isDelayed ? 7.5 : 1.0,
        openQaPins: hasQaPin ? 2 : 0,
        lockedByReview: idx === 52,
        assigneeName: `어시-${(idx % 4) + 1}`,
      };
    });

    const radar = buildEpisodeSubwayRadar(cuts);
    expect(radar.totalCuts).toBe(60);
    expect(radar.stations).toHaveLength(6);
    expect(radar.bottleneckCount).toBe(4);
    expect(radar.bottleneckCuts.map((c) => c.cutNumber)).toEqual([15, 28, 39, 53]);
    for (const node of radar.bottleneckCuts) {
      expect(node.plazaWarpHref).toMatch(/^\/collaborate\?view=plaza&zone=[^&]+&cut=cut-\d{2}$/u);
    }
  });
});

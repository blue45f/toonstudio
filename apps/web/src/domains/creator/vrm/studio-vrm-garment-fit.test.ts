import { describe, expect, it, vi } from "vitest";

import {
  buildBodySilhouette,
  type BodySilhouette,
  type BodySilhouetteSample,
} from "./studio-vrm-body-silhouette";
import {
  buildStudioVrmGarmentFitInputSignature,
  createStudioVrmGarmentEvaluationReceipt,
  createStudioVrmGarmentFitReader,
  inspectStudioVrmGarmentFit,
} from "./studio-vrm-garment-fit";
import { measuredTorsoClearanceM } from "./studio-vrm-garment-clearance";
import {
  FALLBACK_WARDROBE_METRICS,
  WARDROBE_FIT_MAX,
  WARDROBE_FIT_MIN,
  buildGarmentParts,
  createWardrobeEquip,
  wardrobeItemById,
  type WardrobeEquip,
  type WardrobeMetrics,
  type WardrobeState,
} from "./studio-vrm-wardrobe";

const MEASURED_METRICS: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS,
  source: "raw-rig",
};

/**
 * 링마다 네 모서리(±halfWidth, ±halfDepth)만 찍는다. 모든 표본의 중심 거리가 같아서 분위수가
 * 어디에 떨어지든 반폭·반깊이가 정확히 주어진 값이 되므로, 기준 반경을 리터럴로 못박을 수 있다.
 */
function measuredTorso(halfWidthAt: (t: number) => number, halfDepth = 0.07): BodySilhouette {
  const samples: BodySilhouetteSample[] = [];
  for (let index = 0; index < 12; index += 1) {
    const t = (index + 0.5) / 12;
    const halfWidth = halfWidthAt(t);
    for (let repeat = 0; repeat < 2; repeat += 1) {
      samples.push(
        { t, x: halfWidth, z: halfDepth },
        { t, x: halfWidth, z: -halfDepth },
        { t, x: -halfWidth, z: halfDepth },
        { t, x: -halfWidth, z: -halfDepth },
      );
    }
  }
  const silhouette = buildBodySilhouette(samples, 12);
  if (!silhouette) throw new Error("fixture silhouette must measure");
  return silhouette;
}

/** 골격은 MEASURED_METRICS와 같고 몸만 다른 두 실측 — 가슴(t≥0.5)과 골반(t<0.5)을 따로 준다. */
const SLIM_METRICS: WardrobeMetrics = {
  ...MEASURED_METRICS,
  torso: measuredTorso((t) => (t >= 0.5 ? 0.1 : 0.13)),
};
const BROAD_METRICS: WardrobeMetrics = {
  ...MEASURED_METRICS,
  torso: measuredTorso((t) => (t >= 0.5 ? 0.21 : 0.19)),
};

function equip(itemId: string, patch: Partial<WardrobeEquip> = {}): WardrobeEquip {
  const base = createWardrobeEquip(itemId);
  if (!base) throw new Error(`missing wardrobe fixture: ${itemId}`);
  return { ...base, ...patch };
}

describe("Studio VRM garment fit runtime", () => {
  it("자동 맞춤은 authored fit을 바꾸지 않고 몸 관통 여유를 화면 셸에 적용한다", () => {
    const wardrobe: WardrobeState = {
      top: equip("shirt", { fit: 0.8, fitMode: "auto" }),
    };
    const report = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS);

    expect(report.status).toBe("ready");
    expect(report.slots.top?.authoredFit).toBe(0.8);
    expect(report.slots.top?.effectiveFit).toBeGreaterThan(0.8);
    expect(report.slots.top?.effectiveFit).toBe(report.slots.top?.suggestedFit);
    expect(report.autoAdjusted).toBe(true);
    expect(report.issues).toContainEqual(expect.objectContaining({
      code: "auto-adjusted",
      severity: "info",
      slots: ["top"],
    }));
  });

  it("직접 맞춤에서 여유가 부족하면 부위와 권장 fit을 경고한다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: 0.8, fitMode: "manual" }),
    }, MEASURED_METRICS);

    const issue = report.issues.find((entry) => entry.code === "body-clearance");
    expect(report.status).toBe("warning");
    expect(issue?.slots).toEqual(["top"]);
    expect(issue?.regions).toEqual(expect.arrayContaining(["torso", "arms"]));
    expect(issue?.estimatedPenetrationM).toBeGreaterThan(0);
    expect(issue?.suggestedFit).toBeGreaterThan(0.8);
  });

  it("겉옷 자동 맞춤은 안쪽 상의보다 바깥 레이어 여유를 확보한다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: 1.2, fitMode: "manual" }),
      outer: equip("blazer", { fit: 0.9, fitMode: "auto" }),
    }, MEASURED_METRICS);

    expect(report.slots.outer?.effectiveFit).toBeGreaterThan(0.9);
    expect(report.issues.some((issue) => issue.code === "layer-clearance" && issue.severity === "warning")).toBe(false);
  });

  it("겉옷 직접 맞춤은 상의와의 레이어 관통을 숨기지 않는다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: 1.2, fitMode: "manual" }),
      outer: equip("blazer", { fit: 0.9, fitMode: "manual" }),
    }, MEASURED_METRICS);

    expect(report.status).toBe("warning");
    expect(report.issues).toContainEqual(expect.objectContaining({
      code: "layer-clearance",
      severity: "warning",
      slots: ["top", "outer"],
    }));
  });

  it("fit을 키우면 같은 의상의 추정 몸 관통량이 단조 감소한다", () => {
    const penetrations = [0.8, 0.9, 1, 1.1].map((fit) => inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit, fitMode: "manual" }),
    }, MEASURED_METRICS).maxEstimatedPenetrationM);

    for (let index = 1; index < penetrations.length; index += 1) {
      expect(penetrations[index]).toBeLessThanOrEqual(penetrations[index - 1]!);
    }
  });

  it("폴백 측정은 결과를 ready로 과장하지 않는다", () => {
    const report = inspectStudioVrmGarmentFit({ top: equip("shirt") }, FALLBACK_WARDROBE_METRICS);
    expect(report.status).toBe("warning");
    expect(report.metricSource).toBe("fallback");
    expect(report.issues[0]?.code).toBe("metric-fallback");
  });

  it("입력 서명은 슬롯 순서와 색·직물 표현 변경에 흔들리지 않고 fit 변경은 감지한다", () => {
    const first: WardrobeState = {
      outer: equip("blazer", { color: "#112233", fabricId: "wool" }),
      top: equip("shirt"),
    };
    const reordered: WardrobeState = {
      top: equip("shirt", { color: "#abcdef", fabricId: "satin" }),
      outer: equip("blazer", { color: "#ffffff", fabricId: "leather" }),
    };
    expect(buildStudioVrmGarmentFitInputSignature(first, MEASURED_METRICS))
      .toBe(buildStudioVrmGarmentFitInputSignature(reordered, MEASURED_METRICS));

    const changed = { ...first, outer: equip("blazer", { fit: 1.1 }) };
    expect(buildStudioVrmGarmentFitInputSignature(changed, MEASURED_METRICS))
      .not.toBe(buildStudioVrmGarmentFitInputSignature(first, MEASURED_METRICS));
  });

  it("평가 영수증은 모델·포즈·세대와 진단을 복제해 고정한다", () => {
    const report = inspectStudioVrmGarmentFit({ top: equip("shirt") }, MEASURED_METRICS);
    const receipt = createStudioVrmGarmentEvaluationReceipt({
      modelId: "sample-vrm",
      poseSignature: "pose:abc",
      generation: 4.9,
      report,
    });

    expect(receipt).toEqual(expect.objectContaining({
      kind: "studio-vrm-garment-evaluation-receipt",
      version: 2,
      solver: "pose-aware-layer-fit-v2",
      modelId: "sample-vrm",
      poseSignature: "pose:abc",
      generation: 4,
      inputSignature: report.signature,
    }));
    expect(receipt.issues).not.toBe(report.issues);
  });

  it("실측이 없으면 기준 반경은 예전 골격 공식 그대로다", () => {
    expect(MEASURED_METRICS.torso).toBeNull();
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt"),
      bottom: equip("jeans"),
      shoes: equip("boots"),
    }, MEASURED_METRICS);

    expect(report.slots.top?.referenceRadiusM).toBe(0.1792);
    expect(report.slots.bottom?.referenceRadiusM).toBe(0.1615);
    expect(report.slots.shoes?.referenceRadiusM).toBe(0.08);
  });

  it("골격이 같아도 실측 몸통이 다르면 기준 반경과 서명이 갈린다", () => {
    const wardrobe: WardrobeState = { top: equip("shirt", { fit: 1, fitMode: "manual" }) };
    const slim = inspectStudioVrmGarmentFit(wardrobe, SLIM_METRICS);
    const broad = inspectStudioVrmGarmentFit(wardrobe, BROAD_METRICS);
    const skeleton = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS);

    expect(slim.slots.top?.referenceRadiusM).toBe(0.1);
    expect(broad.slots.top?.referenceRadiusM).toBe(0.21);
    // 셋의 골격은 완전히 같다. 예전 공식이면 세 값이 모두 0.1792로 붙어 있었다.
    expect(skeleton.slots.top?.referenceRadiusM).toBe(0.1792);
    expect(new Set([slim.signature, broad.signature, skeleton.signature]).size).toBe(3);
  });

  it("상의 기준 반경은 골반이 아니라 가슴 구간에서 나온다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt"),
      bottom: equip("jeans"),
    }, SLIM_METRICS);

    // 이 몸은 가슴(0.1)보다 골반(0.13)이 넓다 — 상의가 실루엣 전체 최대폭을 쓰면 0.13이 된다.
    expect(report.slots.top?.referenceRadiusM).toBe(0.1);
    expect(report.slots.bottom?.referenceRadiusM).toBe(0.13);
  });

  it("신발 기준 반경은 실측 몸통과 무관하다 — 발은 몸통 실루엣 밖이다", () => {
    const wardrobe: WardrobeState = { shoes: equip("boots") };
    const skeleton = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS);
    const measured = inspectStudioVrmGarmentFit(wardrobe, BROAD_METRICS);

    expect(measured.slots.shoes?.referenceRadiusM).toBe(0.08);
    expect(measured.slots.shoes?.referenceRadiusM).toBe(skeleton.slots.shoes?.referenceRadiusM);
    // 반경이 같아도 몸은 달라졌다. 캐시가 그 차이를 못 보면 안 된다.
    expect(measured.signature).not.toBe(skeleton.signature);
  });

  it("깊이만 다른 실측도 서명을 가른다 — 반경이 같다고 같은 몸이 아니다", () => {
    const shallow: WardrobeMetrics = { ...MEASURED_METRICS, torso: measuredTorso(() => 0.12, 0.06) };
    const deep: WardrobeMetrics = { ...MEASURED_METRICS, torso: measuredTorso(() => 0.12, 0.1) };
    const wardrobe: WardrobeState = { top: equip("shirt") };

    expect(inspectStudioVrmGarmentFit(wardrobe, shallow).slots.top?.referenceRadiusM)
      .toBe(inspectStudioVrmGarmentFit(wardrobe, deep).slots.top?.referenceRadiusM);
    expect(buildStudioVrmGarmentFitInputSignature(wardrobe, shallow))
      .not.toBe(buildStudioVrmGarmentFitInputSignature(wardrobe, deep));
  });

  it("같은 실측을 두 번 넣으면 같은 서명과 같은 반경이 나온다", () => {
    const wardrobe: WardrobeState = { top: equip("shirt"), bottom: equip("pleated") };
    const first = inspectStudioVrmGarmentFit(wardrobe, SLIM_METRICS);
    const second = inspectStudioVrmGarmentFit(wardrobe, SLIM_METRICS);

    expect(second.signature).toBe(first.signature);
    expect(second.slots).toEqual(first.slots);
  });

  it("깨진 실측은 골격 폴백과 완전히 같은 결과를 낸다", () => {
    // 링이 MIN_VALID_RINGS에 못 미쳐 sanitize가 버리는 실루엣 — 재단도 영수증도 실측을 주장하면 안 된다.
    const brokenTorso: BodySilhouette = {
      version: 1,
      source: "measured",
      rings: [
        { t: 0.2, halfWidth: 0.2, halfDepth: 0.1, centerX: 0, centerZ: 0 },
        { t: 0.8, halfWidth: 0.2, halfDepth: 0.1, centerX: 0, centerZ: 0 },
      ],
      sampleCount: 16,
      measuredRingCount: 2,
    };
    const wardrobe: WardrobeState = { top: equip("shirt") };
    const broken = inspectStudioVrmGarmentFit(wardrobe, { ...MEASURED_METRICS, torso: brokenTorso });
    const skeleton = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS);

    expect(broken.slots.top?.referenceRadiusM).toBe(0.1792);
    expect(broken.signature).toBe(skeleton.signature);
  });

  it("실측 몸통은 최소 fit에서도 관통 경고가 뜨지 않는다 — 재단이 여유를 보장하기 때문", () => {
    // 실측 재단은 셸을 "몸 + 여유분"으로 만들고 fit은 그 여유분에만 곱한다. 그래서 fit을 끝까지
    // 줄여도 셸은 몸 바깥에 남는다. 예전 보고서는 fit을 반경 배율로 모델링해 여기서 있지도 않은
    // 관통을 경고했다 — 없는 문제를 알리는 경고는 있는 문제를 놓치는 경고보다 나을 것이 없다.
    for (const metrics of [SLIM_METRICS, BROAD_METRICS]) {
      const tight = inspectStudioVrmGarmentFit({
        top: equip("shirt", { fit: WARDROBE_FIT_MIN, fitMode: "manual" }),
      }, metrics);
      expect(tight.issues.some((issue) => issue.code === "body-clearance")).toBe(false);
      expect(tight.maxEstimatedPenetrationM).toBe(0);
      expect(tight.slots.top?.estimatedBodyClearanceM ?? 0).toBeGreaterThan(0);
    }
  });

  it("골격 폴백에서는 낀 의상 경고가 그대로 살아 있다", () => {
    // 실측이 없는 몸에서는 셸이 여전히 반경 전체에 fit을 곱하므로 관통이 실제로 가능하다.
    const tight = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: WARDROBE_FIT_MIN, fitMode: "manual" }),
    }, MEASURED_METRICS);
    expect(tight.status).toBe("warning");
    expect(tight.issues.some((issue) => issue.code === "body-clearance")).toBe(true);
    expect(tight.maxEstimatedPenetrationM).toBeGreaterThan(0);
  });

  it("몸이 넓어지면 상의 기준 반경도 넓어진다", () => {
    const slim = inspectStudioVrmGarmentFit({ top: equip("shirt") }, SLIM_METRICS);
    const broad = inspectStudioVrmGarmentFit({ top: equip("shirt") }, BROAD_METRICS);
    expect(broad.slots.top?.referenceRadiusM ?? 0).toBeGreaterThan(slim.slots.top?.referenceRadiusM ?? 0);
  });
});

describe("실측 몸에서의 여유분 모델", () => {
  /** 재단이 실제로 남긴 여유 — 보고서가 이 값과 어긋나면 없는 경고를 띄우거나 있는 경고를 놓친다. */
  function cutClearance(itemId: string, metrics: WardrobeMetrics, fit: number): number {
    const value = measuredTorsoClearanceM(itemId, metrics, fit);
    if (value === null) throw new Error("측정된 몸에서는 재단 여유를 읽을 수 있어야 한다");
    return value;
  }

  // 겨드랑이의 반폭이 어깨 기준보다 6mm 넓다. 품을 늘리면 진동을 결정하는 기준이 바뀐다.
  const knitBody: WardrobeMetrics = {
    ...MEASURED_METRICS,
    torso: {
      version: 1, source: "measured", sampleCount: 600, measuredRingCount: 6,
      rings: [0.05, 0.59, 0.65, 0.66, 0.73, 0.95].map(t => ({
        t, halfWidth: 0.16, halfDepth: 0.09, centerX: 0, centerZ: 0,
        outerEllipse: [t >= 0.65 && t <= 0.66 ? 0.1852 : 0.165, 0.1] as const,
      })),
    },
  };
  const raisedArm = { leftUpperArm: { rotation: [0, 0, 46 * Math.PI / 180] as const } };

  it("팔을 든 단독 니트는 처음 품에서 비례 추정한 경고 대신 실제 진동에 맞춘다", () => {
    for (const [slot, id] of [["top", "sweater"], ["outer", "cardigan"]] as const) {
      const garment = equip(id, { fit: WARDROBE_FIT_MIN, fitMode: "auto" });
      const report = inspectStudioVrmGarmentFit({ [slot]: garment }, knitBody, { bones: raisedArm });
      const result = report.slots[slot];
      if (!result) throw new Error("실측 니트의 품이 없습니다.");
      const authored = cutClearance(id, knitBody, garment.fit);
      const effective = cutClearance(id, knitBody, result.effectiveFit);
      if (id === "sweater") {
        // 기존 추정대로면 최대 품으로도 11.74mm라 필요한 13.48mm를 확보하지 못한다.
        expect(authored * WARDROBE_FIT_MAX / garment.fit).toBeLessThan(result.requiredMotionClearanceM);
        expect(cutClearance(id, knitBody, WARDROBE_FIT_MAX)).toBeGreaterThan(result.requiredMotionClearanceM);
      }
      expect(report.status).toBe("ready");
      expect(result.effectiveFit).toBeGreaterThan(garment.fit);
      expect(result.effectiveFit).toBeLessThan(WARDROBE_FIT_MAX);
      expect(effective).toBeCloseTo(result.requiredMotionClearanceM, 5);
      expect(result.estimatedBodyClearanceM).toBeCloseTo(effective, 6);
      expect(result.autoAdjustmentM).toBeCloseTo(effective - authored, 6);
      expect(garment.fit).toBe(WARDROBE_FIT_MIN);

      const manual = inspectStudioVrmGarmentFit({
        [slot]: { ...garment, fitMode: "manual" },
      }, knitBody, { bones: raisedArm });
      expect(manual.slots[slot]).toMatchObject({
        effectiveFit: garment.fit, suggestedFit: result.effectiveFit, autoAdjustmentM: 0,
      });
      expect(manual.slots[slot]?.estimatedBodyClearanceM).toBeCloseTo(authored, 6);
      expect(manual.issues.some(issue => issue.code === "pose-clearance")).toBe(true);
    }
  });

  it("팔을 살짝 들어 진동의 기준이 바뀌기 전에도 스웨터를 필요한 만큼만 늘린다", () => {
    const top = equip("sweater", { fit: WARDROBE_FIT_MIN, fitMode: "auto" });
    const bones = { leftUpperArm: { rotation: [0, 0, 30 * Math.PI / 180] as const } };
    const result = inspectStudioVrmGarmentFit({ top }, knitBody, { bones }).slots.top;
    if (!result) throw new Error("스웨터의 품이 없습니다.");
    expect(result.effectiveFit).toBeGreaterThan(top.fit);
    expect(cutClearance(top.itemId, knitBody, result.effectiveFit)).toBeCloseTo(result.requiredMotionClearanceM, 5);
  });

  it("품별 재단은 한 번만 재고 최대 품도 부족한 자세에서는 실제 부족분을 경고한다", async () => {
    const top = equip("sweater", { fit: WARDROBE_FIT_MIN, fitMode: "auto" });
    const read = createStudioVrmGarmentFitReader();
    const maxClearance = cutClearance(top.itemId, knitBody, WARDROBE_FIT_MAX);
    const measure = vi.spyOn(await import("./studio-vrm-garment-clearance"), "measuredTorsoClearanceM");
    try {
      const raised = read({ top }, knitBody, raisedArm);
      const count = measure.mock.calls.length;
      expect(count).toBeLessThanOrEqual(5);
      expect(new Set(measure.mock.calls.map(call => call[2])).size).toBe(count);
      expect(read({ top: { ...top, color: "#335577" } }, knitBody, raisedArm)).toBe(raised);
      const step = { ...raisedArm, rightFoot: { rotation: [0.4, 0, 0] as const } };
      expect(read({ top }, knitBody, step).slots.top).toEqual(raised.slots.top);
      const high = read({ top }, knitBody, { leftUpperArm: { rotation: [0, 0, Math.PI / 2] } });
      expect(measure).toHaveBeenCalledTimes(count);
      if (!high.slots.top) throw new Error("스웨터의 품이 없습니다.");
      expect(high.slots.top.effectiveFit).toBe(WARDROBE_FIT_MAX);
      expect(high.slots.top.estimatedBodyClearanceM).toBeCloseTo(maxClearance, 6);
      const warning = high.issues.find(issue => issue.code === "pose-clearance");
      expect(warning?.estimatedPenetrationM).toBeCloseTo(high.slots.top.requiredMotionClearanceM - maxClearance, 6);
    } finally {
      measure.mockRestore();
    }
  });

  it("가디건 안에 넣은 셔츠의 실제 품으로 여유를 진단하고 겉옷을 벗으면 저장한 품으로 돌아간다", () => {
    const read = createStudioVrmGarmentFitReader();
    const top = equip("shirt", { fit: 1.4, fitMode: "manual" });
    const outer = equip("cardigan", { fit: 0.8, fitMode: "manual" });
    const alone = read({ top }, BROAD_METRICS, {});
    const layered = read({ top, outer }, BROAD_METRICS, {});
    expect(layered.slots.top).toMatchObject({ authoredFit: 1.4, effectiveFit: 0.8, autoAdjustmentM: 0 });
    expect(layered.slots.top?.estimatedBodyClearanceM).toBeCloseTo(cutClearance("shirt", BROAD_METRICS, 0.8), 6);
    expect(layered.issues.some(issue => issue.code === "layer-clearance")).toBe(false);
    expect(buildGarmentParts("shirt", BROAD_METRICS, top.fit, layered.slots.outer))
      .toEqual(buildGarmentParts("shirt", BROAD_METRICS, 0.8, layered.slots.outer));
    expect(read({ top, outer: { ...outer, fit: 1.1 } }, BROAD_METRICS, {}).slots.top?.effectiveFit).toBe(1.1);
    expect(read({ top, outer }, MEASURED_METRICS, {}).slots.top?.effectiveFit).toBe(1.4);
    expect(read({ top }, BROAD_METRICS, {})).toEqual(alone);
    expect(top.fit).toBe(1.4);
  });

  it("니트 한 벌과 두 겹을 오가면 같은 품에서도 실제 진동 여유를 다시 잰다", () => {
    const read = createStudioVrmGarmentFitReader();
    const top = equip("sweater", { fit: 1, fitMode: "manual" });
    const outer = equip("cardigan", { fit: 1, fitMode: "manual" });
    for (const [slot, item, adjacent] of [["top", top, outer.itemId], ["outer", outer, top.itemId]] as const) {
      const single: WardrobeState = { [slot]: item };
      const before = read(single, BROAD_METRICS, {});
      const pair = read({ top, outer }, BROAD_METRICS, {});
      expect(pair).toEqual(inspectStudioVrmGarmentFit({ top, outer }, BROAD_METRICS));
      const clearance = measuredTorsoClearanceM(item.itemId, BROAD_METRICS, item.fit, adjacent);
      if (clearance === null) throw new Error("두 겹의 재단 여유를 잴 수 없습니다.");
      expect(pair.slots[slot]?.estimatedBodyClearanceM).toBeCloseTo(clearance, 6);
      expect(pair.slots[slot]!.estimatedBodyClearanceM).toBeGreaterThan(before.slots[slot]!.estimatedBodyClearanceM);
      expect(read(single, BROAD_METRICS, {})).toEqual(before);
    }
  });

  it("겉옷을 자동 맞춤하면 사용자가 입력한 품 대신 보정한 품까지 상의를 펼친다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: 1.4, fitMode: "manual" }),
      outer: equip("cardigan", { fit: 0.8, fitMode: "auto" }),
    }, BROAD_METRICS);
    const outer = report.slots.outer;
    if (!outer) throw new Error("가디건의 실측 결과가 없습니다.");
    expect(outer.effectiveFit).toBeGreaterThan(0.8);
    expect(outer.effectiveFit).toBeLessThan(1.4);
    expect(report.slots.top?.effectiveFit).toBe(outer.effectiveFit);
    expect(report.slots.top?.estimatedBodyClearanceM).toBeCloseTo(cutClearance("shirt", BROAD_METRICS, outer.effectiveFit), 6);
  });

  it("탱크톱의 진동을 재단한 뒤에도 실측 몸판의 여유를 사용한다", () => {
    const top = equip("tank", { fit: 0.8, fitMode: "manual" });
    const report = inspectStudioVrmGarmentFit({ top }, BROAD_METRICS);
    expect(report.slots.top?.estimatedBodyClearanceM).toBeCloseTo(cutClearance("tank", BROAD_METRICS, 0.8), 6);
    expect(report.issues.some(issue => issue.code === "body-clearance")).toBe(false);
  });

  it("보고서의 몸 여유가 재단이 실제로 남긴 여유와 같다", () => {
    for (const fit of [WARDROBE_FIT_MIN, 1, WARDROBE_FIT_MAX]) {
      const report = inspectStudioVrmGarmentFit(
        { top: equip("shirt", { fit, fitMode: "manual" }) },
        BROAD_METRICS,
      );
      expect(report.slots.top?.estimatedBodyClearanceM).toBeCloseTo(
        cutClearance("shirt", BROAD_METRICS, fit),
        6,
      );
    }
  });

  it("fit 한 칸이 벌어 주는 폭은 반경이 아니라 여유분 크기다", () => {
    const low = cutClearance("shirt", BROAD_METRICS, 1);
    const high = cutClearance("shirt", BROAD_METRICS, 1.2);
    const perStep = (high - low) / 0.2;
    // 반경 배율 모델이라면 기준 반경(≈0.21m)만큼 움직였을 것이다. 실제 지렛대는 그 1/5 이하다.
    expect(perStep).toBeLessThan(referenceRadiusForBroadChest() / 4);
    expect(perStep).toBeGreaterThan(0);
  });

  it("옷이 몸을 파고들지 않는 한 몸 여유는 언제나 양수다", () => {
    for (const metrics of [SLIM_METRICS, BROAD_METRICS]) {
      for (const itemId of ["shirt", "tshirt", "hoodie", "blazer"]) {
        expect(cutClearance(itemId, metrics, WARDROBE_FIT_MIN)).toBeGreaterThan(0);
      }
    }
  });

  it("측정이 없으면 예전 선형 모델을 그대로 쓴다", () => {
    const report = inspectStudioVrmGarmentFit(
      { top: equip("shirt", { fit: 0.8, fitMode: "manual" }) },
      MEASURED_METRICS,
    );
    const item = wardrobeItemById("shirt");
    if (!item) throw new Error("shirt fixture");
    // 0.1792 = 골격 기준 반경(shoulderW 0.32 × 0.56).
    expect(report.slots.top?.estimatedBodyClearanceM).toBeCloseTo(
      item.fitProfile.baseBodyClearanceM + (0.8 - 1) * 0.1792,
      6,
    );
  });
});

/** BROAD_METRICS 가슴 반폭 + 여유 — 위 테스트가 "반경 배율이 아니다"를 견주는 기준. */
function referenceRadiusForBroadChest(): number {
  return 0.21;
}


describe("포즈 연동 의상 여유", () => {
  const raisedArmPose = {
    rightShoulder: { rotation: [0.2, 0.1, -0.85] as const },
    rightUpperArm: { direction: { sideX: 0.3, y: 0.94, z: 0.16 } },
    rightLowerArm: { direction: { sideX: 0.12, y: 0.92, z: 0.38 } },
  };

  it("네 벌의 재단은 첫 측정에만 필요하고 자세·색상·다른 슬롯의 변경과 분리된다", async () => {
    const wardrobe = {
      top: equip("shirt", { fit: 0.9, fitMode: "auto" }), outer: equip("blazer"),
      bottom: equip("jeans"), shoes: equip("sneakers"),
    };
    const read = createStudioVrmGarmentFitReader();
    const expected = inspectStudioVrmGarmentFit(wardrobe, BROAD_METRICS, { bones: raisedArmPose });
    const measure = vi.spyOn(await import("./studio-vrm-garment-clearance"), "measuredTorsoClearanceM");
    try {
      const initial = read(wardrobe, BROAD_METRICS, {});
      for (let index = 0; index < 100; index++) {
        const top = { ...wardrobe.top, color: index % 2 ? "#FFCCAA" : "#665533" };
        expect(read({ ...wardrobe, top }, BROAD_METRICS, {})).toBe(initial);
      }
      expect(measure).toHaveBeenCalledTimes(4);
      const raised = read(wardrobe, BROAD_METRICS, raisedArmPose);
      expect(raised).toStrictEqual(expected);
      expect(raised.poseSignature).not.toBe(initial.poseSignature);
      expect(measure).toHaveBeenCalledTimes(4);
      wardrobe.top = equip("tshirt");
      read(wardrobe, BROAD_METRICS, raisedArmPose);
      expect(measure).toHaveBeenCalledTimes(5);
      expect(measure.mock.lastCall?.[0]).toBe("tshirt");
      wardrobe.outer.fit += 0.05;
      read(wardrobe, BROAD_METRICS, raisedArmPose);
      expect(measure).toHaveBeenCalledTimes(6);
      expect(measure.mock.lastCall?.[0]).toBe("blazer");
      read(wardrobe, null, {});
      read(wardrobe, BROAD_METRICS, {});
      expect(measure).toHaveBeenCalledTimes(10);
    } finally {
      measure.mockRestore();
    }
  });

  it("같은 객체의 관절·실측·수동 품 변경과 복원도 매번 직접 계산한 결과와 같다", () => {
    const read = createStudioVrmGarmentFitReader();
    const metrics = structuredClone(BROAD_METRICS);
    const top = equip("shirt", { fit: 0.9, fitMode: "auto" });
    const wardrobe: WardrobeState = { top };
    const bones = { rightUpperArm: { direction: { sideX: 0.3, y: -0.94, z: 0.16 } } };
    const originalBones = structuredClone(bones);
    const check = () => {
      const report = read(wardrobe, metrics, bones);
      expect(report).toStrictEqual(inspectStudioVrmGarmentFit(wardrobe, metrics, { bones }));
      return report;
    };
    const initial = check();
    bones.rightUpperArm.direction.y = 0.94;
    const raised = check();
    expect(raised.posePeakLoad).toBeGreaterThan(initial.posePeakLoad);
    bones.rightUpperArm.direction.y += 1e-8;
    expect(check()).not.toBe(raised);
    const ring = metrics.torso?.rings[8];
    if (!ring) throw new Error("몸통 실측 링이 필요합니다.");
    ring.halfDepth += 0.01;
    expect(check().signature).not.toBe(raised.signature);
    metrics.lowerArm.left.len += 0.04;
    check();
    top.fitMode = "manual";
    top.fit = 1.2;
    expect(check().slots.top?.effectiveFit).toBe(1.2);
    wardrobe.outer = equip("coat");
    expect(check().slots.outer?.itemId).toBe("coat");
    delete wardrobe.top;
    expect(check().slots.top).toBeUndefined();
    expect(read({ top: equip("shirt", { fit: 0.9, fitMode: "auto" }) }, BROAD_METRICS, originalBones))
      .toStrictEqual(initial);
  });

  it("같은 의상도 팔을 들면 자동 셸이 더 큰 동작 여유를 확보한다", () => {
    const wardrobe: WardrobeState = {
      top: equip("shirt", { fit: 0.9, fitMode: "auto" }),
    };
    const neutral = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS);
    const raised = inspectStudioVrmGarmentFit(wardrobe, MEASURED_METRICS, {
      bones: raisedArmPose,
    });

    expect(raised.slots.top?.poseAllowanceM).toBeGreaterThan(0);
    expect(raised.slots.top?.requiredMotionClearanceM ?? 0)
      .toBeGreaterThan(neutral.slots.top?.requiredMotionClearanceM ?? 0);
    expect(raised.slots.top?.effectiveFit ?? 0).toBeGreaterThan(neutral.slots.top?.effectiveFit ?? 0);
    expect(raised.issues).toContainEqual(expect.objectContaining({
      code: "pose-auto-adjusted",
      severity: "info",
      slots: ["top"],
    }));
  });

  it("수동 셸은 현재 포즈에 부족한 동작 여유를 숨기지 않는다", () => {
    const report = inspectStudioVrmGarmentFit({
      top: equip("shirt", { fit: 0.9, fitMode: "manual" }),
    }, MEASURED_METRICS, { bones: raisedArmPose });

    expect(report.status).toBe("warning");
    expect(report.issues).toContainEqual(expect.objectContaining({
      code: "pose-clearance",
      severity: "warning",
      slots: ["top"],
    }));
    expect(report.maxEstimatedPenetrationM).toBeGreaterThan(0);
  });

  it("포즈가 바뀌면 fit 입력 서명과 영수증 캐시 경계도 바뀐다", () => {
    const wardrobe: WardrobeState = { top: equip("shirt") };
    const neutral = buildStudioVrmGarmentFitInputSignature(wardrobe, MEASURED_METRICS);
    const raised = buildStudioVrmGarmentFitInputSignature(
      wardrobe,
      MEASURED_METRICS,
      raisedArmPose,
    );
    expect(raised).not.toBe(neutral);
    expect(raised.startsWith("garfit4:")).toBe(true);
  });
});

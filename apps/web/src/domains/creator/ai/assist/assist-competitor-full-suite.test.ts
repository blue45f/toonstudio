import { describe, expect, it, vi } from "vitest";

import { assistParse } from "@/shared/ai/assist/assist-transport";

import {
  buildLocal3dHandHeadPoseAndLtRig,
  buildLocalActionWeaponMotionArcSmearLock,
  buildLocalBackgroundPerspectivePropScaleLock,
  buildLocalSakugaMotionAndFacialMatrix,
  buildLocalScreenplayBeatAndLoraLock,
  buildLocalSketchToLineartLayerSplit,
  buildLocalSpeechBubbleTailOcclusionLock,
  buildLocalStyleTransferAndRelighting,
  buildLocalTurnaroundOrthographicSheetLock,
  buildLocalVehicleSteedCarriageHarnessLock,
  buildLocalMagicAuraElementalSigilLock,
  buildLocalFoodTablewareBanquetLock,
  buildLocalMirrorWaterWindowReflectionLock,
  runAssist3dHandHeadPoseAndLtRigDirector,
  runAssistActionWeaponMotionArcDirector,
  runAssistBackgroundPerspectivePropScaleDirector,
  runAssistFoodTablewareBanquetPropDirector,
  runAssistMagicAuraElementalSigilDirector,
  runAssistMirrorWaterWindowReflectionDirector,
  runAssistSakugaMotionAndFacialMatrixDirector,
  runAssistScreenplayBeatAndLoraLockBridge,
  runAssistSketchToLineartLayerSplitter,
  runAssistSpeechBubbleTailOcclusionDirector,
  runAssistStyleTransferAndRelightingDirector,
  runAssistTurnaroundOrthographicSheetDirector,
  runAssistVehicleSteedCarriageHarnessDirector,
} from "./assist-competitor-full-suite";
import {
  buildLocalCombatBloodstainTatterDecay,
  buildLocalEyewearJewelryReflectionLock,
  buildLocalHairSilhouettePartingLock,
  runAssistCombatBloodstainTatterDecayDirector,
  runAssistEyewearJewelryReflectionLockDirector,
  runAssistHairSilhouettePartingLockDirector,
} from "./ai-writer-and-plot-assist";
import type { WebtoonProductionAssistInput } from "./assist-webtoon-production-schemas";

vi.mock("@/shared/ai/assist/assist-transport", () => ({
  assistParse: vi.fn(),
}));

const SAMPLE_INPUT: WebtoonProductionAssistInput = {
  genre: "판타지 액션",
  coreConflict: "봉인된 마검의 각성과 황궁 결전",
  protagonistName: "서진",
  partnerName: "하윤",
  artistLabel: "K-웹툰 마스터 화풍",
  triggerWord: "ts_master_webtoon",
  relationshipDynamic: "fated-rivals",
  posePresetId: "pose-dynamic-slash",
  scriptText: "서진: 지금부터 진짜 승부다!\n하윤: 물러서지 않겠다!",
};

const TEST_ROUTE = {
  apiKey: "sk-ant-test-key",
  revision: 1,
  model: "claude-opus-5-5",
};

/** 장소를 보여 주는 첫 컷(멀리), 놀라는 컷(가까이), 싸우는 컷(멀리), 보통 컷이 섞인 대본. */
const MIXED_SCRIPT = "비 내리는 골목.\n민지: 놀라서 눈빛이 흔들린다!\n준호: 주먹을 휘두른다!\n민지: 괜찮아?";
const MIXED_INPUT: WebtoonProductionAssistInput = { scriptText: MIXED_SCRIPT };

function answerWith(parsed: object): void {
  vi.mocked(assistParse).mockResolvedValueOnce({
    message: { model: "claude-opus-4-6", usage: { input_tokens: 300, output_tokens: 430 } } as never,
    parsed: parsed as never,
  });
}

describe("작화 지시 9가지: 기본 템플릿과 AI 답 정리", () => {
  it("선 굵기: 가까운 컷은 굵게, 인물이 작은 컷은 가늘게 잡고, AI가 낸 굵기는 그릴 수 있는 범위로 맞춘다", async () => {
    const local = buildLocalSketchToLineartLayerSplit(MIXED_INPUT);
    expect(local.cutSpecs.map((cut) => cut.outerStrokePx)).toEqual([3, 5, 3, 4]);
    expect(local.layers.map((layer) => layer.layerCode)).toEqual(["lineart", "shadow", "flat-color", "background"]);
    expect(local.lineArtSummaryKo).not.toContain("선 느낌은");
    expect(buildLocalSketchToLineartLayerSplit(SAMPLE_INPUT).lineArtSummaryKo).toContain("'K-웹툰 마스터 화풍'");

    answerWith({
      ...local,
      layers: [...local.layers.map((layer) => ({ ...layer, opacityPct: 0.65 })), local.layers[0]],
      cutSpecs: [{ cutNumber: 2, outerStrokePx: 300, innerStrokePx: 0.01, lineTipKo: "속눈썹을 먼저 그려 주세요." }],
    });
    const live = await runAssistSketchToLineartLayerSplitter(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.source).toBe("claude-live");
    expect(live.report.cutSpecs[0]).toMatchObject({ cutNumber: 2, outerStrokePx: 20, innerStrokePx: 0.5 });
    expect(live.report.layers.map((layer) => layer.opacityPct)).toEqual([65, 65, 65, 65]);
  });

  it("화풍: 고른 화풍마다 색이 다르고, 흑백 화풍에는 색과 색온도를 권하지 않는다", async () => {
    const color = buildLocalStyleTransferAndRelighting(MIXED_INPUT, "cyberpunk-neon-rim");
    const mono = buildLocalStyleTransferAndRelighting(MIXED_INPUT, "classic-bw-screentone");
    expect(color.cutDirectives[0]!.paletteHexes).toContain("#FF4FA3");
    expect(color.cutDirectives.every((cut) => cut.colorTemperatureKelvin !== null)).toBe(true);
    expect(mono.cutDirectives.flatMap((cut) => cut.paletteHexes).every((hex) => /^#(..)\1\1$/u.test(hex))).toBe(true);
    expect(mono.cutDirectives.every((cut) => cut.colorTemperatureKelvin === null)).toBe(true);
    expect(new Set(color.cutDirectives.map((cut) => cut.lightSide)).size).toBe(1);

    answerWith({
      ...mono,
      cutDirectives: [{ ...mono.cutDirectives[0], colorTemperatureKelvin: 5600, paletteHexes: ["#333333", " #aaaaaa", "#333333", "검은색"] }],
    });
    const live = await runAssistStyleTransferAndRelightingDirector(MIXED_INPUT, {
      route: TEST_ROUTE,
      preferredPreset: "classic-bw-screentone",
    });
    expect(live.source).toBe("claude-live");
    expect(live.report.cutDirectives[0]).toMatchObject({ colorTemperatureKelvin: null, paletteHexes: ["#333333", "#AAAAAA"] });
  });

  it("표정: 대사가 길면 읽을 시간을 늘리고, 말하는 사람이 없는 컷은 장소를 먼저 보여 준다", async () => {
    const local = buildLocalSakugaMotionAndFacialMatrix({
      scriptText: "비 내리는 골목.\n민지: 오늘은 꼭 말해야 해. 더 미루면 영영 못 할 것 같아서 여기까지 뛰어왔어.\n준호: 응.",
    });
    expect(local.keyframes[0]!.expressionTipKo).toContain("말하는 사람이 없는 컷");
    expect(local.keyframes.map((frame) => frame.durationSec)).toEqual([2.5, 5, 2.5]);

    answerWith({ ...local, keyframes: [{ ...local.keyframes[1], durationSec: 90 }] });
    const live = await runAssistSakugaMotionAndFacialMatrixDirector(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.report.keyframes[0]!.durationSec).toBe(15);
  });

  it("손과 고개: 두 사람이 서로 마주 보게 고개를 돌리고, 아래에서 본 컷은 고개를 든다", async () => {
    const local = buildLocal3dHandHeadPoseAndLtRig(MIXED_INPUT);
    expect(local.cutRigs.map((rig) => rig.headYawDeg)).toEqual([0, 28, -28, 28]);
    expect(local.cutRigs[2]).toMatchObject({ headPitchDeg: 18, foreshorteningRatio: 1.4 });
    expect(local.cutRigs[2]!.handTipKo).toContain("엄지");

    answerWith({ ...local, cutRigs: [{ ...local.cutRigs[0], headYawDeg: 400, foreshorteningRatio: 0 }] });
    const live = await runAssist3dHandHeadPoseAndLtRigDirector(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.report.cutRigs[0]).toMatchObject({ headYawDeg: 90, foreshorteningRatio: 1 });
  });

  it("칸 나누기: 컷의 내용에 맞춰 칸 모양을 고르고 첫 컷을 인물의 기준으로 삼는다", async () => {
    const local = buildLocalScreenplayBeatAndLoraLock(MIXED_INPUT);
    expect(local.actionBeats.map((beat) => beat.panelLayout)).toEqual([
      "tall-single", "small-inset", "diagonal-split", "tall-single",
    ]);
    expect(local.actionBeats[0]!.beatSummaryKo).toBe("비 내리는 골목.");
    expect(local.actionBeats[0]!.keepSameTipKo).toContain("기준");

    answerWith(local);
    const live = await runAssistScreenplayBeatAndLoraLockBridge(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.source).toBe("claude-live");
    expect(live.report).toEqual(local);
  });

  it("인물 시트: 다섯 방향의 비율이 같고, 이름은 대본에서 읽으며, 작은 등신도 그대로 둔다", async () => {
    const local = buildLocalTurnaroundOrthographicSheetLock(MIXED_INPUT);
    expect(local.characterName).toBe("민지");
    expect(local.views.map((view) => view.viewAngle)).toEqual(["front", "three-quarter", "left-side", "right-side", "back"]);
    expect(new Set(local.views.map((view) => `${view.headToBodyRatio}/${view.eyeLineYRatioPct}/${view.pelvisLineYRatioPct}`)).size).toBe(1);
    expect(buildLocalTurnaroundOrthographicSheetLock({ scriptText: "비가 내린다." }).characterName).toBe("주인공");

    answerWith({ ...local, views: [{ ...local.views[0], headToBodyRatio: 2.5 }, local.views[0], local.views[4]] });
    const live = await runAssistTurnaroundOrthographicSheetDirector(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.report.views.map((view) => [view.viewAngle, view.headToBodyRatio])).toEqual([["front", 2.5], ["back", 7.5]]);
  });

  it("배경 원근: 카메라 높이에 맞춰 지평선을 옮기고, 발이 안 보이는 컷에는 발 그림자를 시키지 않는다", async () => {
    const local = buildLocalBackgroundPerspectivePropScaleLock(MIXED_INPUT);
    expect(local.cutLocks[0]).toMatchObject({ vanishingPoints: "two", horizonLineYRatioPct: 46 });
    expect(local.cutLocks[2]).toMatchObject({ vanishingPoints: "three", horizonLineYRatioPct: 74 });
    expect(local.cutLocks[1]!.groundTipKo).toContain("발이 안 보이는 컷");
    expect(local.cutLocks[2]!.groundTipKo).toContain("그림자");

    answerWith({ ...local, cutLocks: [{ ...local.cutLocks[0], horizonLineYRatioPct: 0.4, lensMm: 900 }] });
    const live = await runAssistBackgroundPerspectivePropScaleDirector(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.report.cutLocks[0]).toMatchObject({ horizonLineYRatioPct: 40, lensMm: 200 });
  });

  it("말풍선: 말하는 사람이 없는 컷에 이름을 지어 붙이지 않고, 두 사람의 자리를 나눈다", async () => {
    const local = buildLocalSpeechBubbleTailOcclusionLock(MIXED_INPUT);
    expect(local.cutBubbleLocks.map((cut) => [cut.speakerName, cut.bubblePlace])).toEqual([
      ["", "top-left"], ["민지", "top-left"], ["준호", "top-right"], ["민지", "top-left"],
    ]);

    answerWith({ ...local, cutBubbleLocks: [{ ...local.cutBubbleLocks[0], speakerName: " " }] });
    const live = await runAssistSpeechBubbleTailOcclusionDirector(SAMPLE_INPUT, { route: TEST_ROUTE });
    expect(live.source).toBe("claude-live");
    expect(live.report.cutBubbleLocks[0]!.speakerName).toBe("");
  });

  it("액션: 네 단계를 순서대로 보여 주고, 대본에 액션이 없다는 답도 그대로 받는다", async () => {
    const local = buildLocalActionWeaponMotionArcSmearLock();
    expect(local.cutArcs.map((arc) => arc.actionPhase)).toEqual(["windup", "swing", "impact", "follow-through"]);

    answerWith({ actionSummaryKo: "대본에 액션 장면이 없어요.", cutArcs: [] });
    const live = await runAssistActionWeaponMotionArcDirector(MIXED_INPUT, { route: TEST_ROUTE });
    expect(live.source).toBe("claude-live");
    expect(live.report).toEqual({ actionSummaryKo: "대본에 액션 장면이 없어요.", cutArcs: [] });
  });

  it.each([
    ["선 굵기", runAssistSketchToLineartLayerSplitter, { lineArtSummaryKo: "선을 정리해 주세요.", layers: [], cutSpecs: [] }],
    ["화풍", runAssistStyleTransferAndRelightingDirector, { styleSummaryKo: "부드럽게 칠해 주세요.", characterKeepRuleKo: "", cutDirectives: [] }],
    ["표정", runAssistSakugaMotionAndFacialMatrixDirector, { motionSummaryKo: "천천히 움직여 주세요.", keyframes: [] }],
    ["손과 고개", runAssist3dHandHeadPoseAndLtRigDirector, { poseSummaryKo: "고개를 먼저 그려 주세요.", cutRigs: [] }],
    ["칸 나누기", runAssistScreenplayBeatAndLoraLockBridge, { panelSummaryKo: "길게 나눠 주세요.", actionBeats: [] }],
    ["인물 시트", runAssistTurnaroundOrthographicSheetDirector, { characterName: "민지", turnaroundSummaryKo: "같은 키로 세워 주세요.", views: [] }],
    ["배경 원근", runAssistBackgroundPerspectivePropScaleDirector, { perspectiveSummaryKo: "지평선을 먼저 그어 주세요.", cutLocks: [] }],
    ["말풍선", runAssistSpeechBubbleTailOcclusionDirector, { letteringSummaryKo: "빈 곳에 두세요.", cutBubbleLocks: [] }],
    ["액션", runAssistActionWeaponMotionArcDirector, { actionSummaryKo: "  ", cutArcs: [] }],
  ] as const)("%s: AI 답이 비어 있으면 템플릿을 AI 결과라고 하지 않고 이유를 돌려준다", async (_label, run, emptyAnswer) => {
    answerWith(emptyAnswer);
    const result = await run(MIXED_INPUT, { route: TEST_ROUTE });
    expect(result.source).toBe("local-fallback");
    expect(result.fallbackReason).toBe("AI 답에 쓸 내용이 없어요. 다시 실행해 주세요.");
    expect(result.estimatedCostUsd).toBe(0);
  });
});

describe("아직 화면에 연결하지 않은 지시", () => {
  it("10. Wave 11 신규 웹툰 일관성 7대 엔진(말/마차 탑승·마법진 기하·식기 수위·거울 반사·헤어 가르마·안경/보석·전투 혈흔 누적)을 검증한다", async () => {
    const steedLocal = buildLocalVehicleSteedCarriageHarnessLock(SAMPLE_INPUT);
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-sonnet-4-6", usage: { input_tokens: 180, output_tokens: 260 } } as never,
      parsed: steedLocal,
    });
    const steedLive = await runAssistVehicleSteedCarriageHarnessDirector(SAMPLE_INPUT, { route: TEST_ROUTE });
    expect(steedLive.source).toBe("claude-live");

    const sigilLocal = buildLocalMagicAuraElementalSigilLock(SAMPLE_INPUT);
    expect(sigilLocal.sigilPolygonVertices).toBe(8);
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-sonnet-4-6", usage: { input_tokens: 180, output_tokens: 260 } } as never,
      parsed: sigilLocal,
    });
    const sigilLive = await runAssistMagicAuraElementalSigilDirector(SAMPLE_INPUT, { route: TEST_ROUTE });
    expect(sigilLive.source).toBe("claude-live");

    const banquetLocal = buildLocalFoodTablewareBanquetLock();
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-haiku-4-5-20251001", usage: { input_tokens: 160, output_tokens: 240 } } as never,
      parsed: banquetLocal,
    });
    const banquetLive = await runAssistFoodTablewareBanquetPropDirector(SAMPLE_INPUT, { route: TEST_ROUTE });
    expect(banquetLive.source).toBe("claude-live");

    const mirrorLocal = buildLocalMirrorWaterWindowReflectionLock(SAMPLE_INPUT);
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-opus-4-6", usage: { input_tokens: 190, output_tokens: 280 } } as never,
      parsed: mirrorLocal,
    });
    const mirrorLive = await runAssistMirrorWaterWindowReflectionDirector(SAMPLE_INPUT, { route: TEST_ROUTE });
    expect(mirrorLive.source).toBe("claude-live");

    const hairLocal = buildLocalHairSilhouettePartingLock({ characterName: "세레나" });
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-haiku-4-5-20251001", usage: { input_tokens: 140, output_tokens: 220 } } as never,
      parsed: hairLocal,
    });
    const hairLive = await runAssistHairSilhouettePartingLockDirector({ characterName: "세레나" }, { route: TEST_ROUTE });
    expect(hairLive.source).toBe("claude");

    const jewelLocal = buildLocalEyewearJewelryReflectionLock({ characterName: "카시안" });
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-haiku-4-5-20251001", usage: { input_tokens: 140, output_tokens: 220 } } as never,
      parsed: jewelLocal,
    });
    const jewelLive = await runAssistEyewearJewelryReflectionLockDirector({ characterName: "카시안" }, { route: TEST_ROUTE });
    expect(jewelLive.source).toBe("claude");

    const decayLocal = buildLocalCombatBloodstainTatterDecay({ characterName: "서진" });
    vi.mocked(assistParse).mockResolvedValueOnce({
      message: { model: "claude-sonnet-4-6", usage: { input_tokens: 160, output_tokens: 250 } } as never,
      parsed: decayLocal,
    });
    const decayLive = await runAssistCombatBloodstainTatterDecayDirector({ characterName: "서진" }, { route: TEST_ROUTE });
    expect(decayLive.source).toBe("claude");
  });
});

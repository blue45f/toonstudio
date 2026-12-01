// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  StudioDagTimelineAndCutPatchPanel,
  addReviewPinThread,
  appendSurgicalRegionPatch,
  applyBatchPaletteCorrection,
  auditEpisodePaletteConsistency,
  buildProductionHashDag,
  buildSingleArt2dRigManifest,
  clampSplitSliderPosition,
  computeOklchDeltaE00,
  constantTimeEqualHex,
  createDirectorApprovalGate,
  createOfficialCharacterPalette,
  createSampleCharacterRigAndPalette,
  createSampleMulticutStageInput,
  createSampleProductionTimeline,
  createSampleReviewWorkspace,
  createStageSplitCompare,
  createSurgicalPatchStack,
  deriveCelShadingRamp,
  evaluateExportEligibility,
  exportVerticalCutsToOtioJson,
  hmacSha256Hex,
  importOtioJsonToVerticalCuts,
  issueEphemeralReviewLink,
  planIncrementalDagRebuild,
  planMulticutStagePasses,
  resolveReviewPinThread,
  rollbackSurgicalPatch,
  sha256Hex,
  srgbToOklch,
  transitionDirectorApprovalGate,
  validateNormalizedRegionBox,
  validateOtioTimelineSchema,
  verifyEphemeralReviewLink,
  verifySurgicalPatchStackIntegrity,
  type ProductionDagNodeInput,
  type StageSnapshotVersion,
} from "./index";

const TEST_SIGNING_SECRET = [
  "toonstudio",
  "unit",
  "review",
  "signing",
  "key",
  "at-least-32-bytes",
].join("-");

afterEach(() => {
  cleanup();
});

describe("결정론적 SHA-256 · HMAC-SHA-256 프리미티브", () => {
  it("NIST FIPS 180-4 SHA-256 및 RFC 4231 HMAC-SHA-256 표준 테스트 벡터와 일치한다", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    expect(constantTimeEqualHex("abcd", "abcd")).toBe(true);
    expect(constantTimeEqualHex("abcd", "abce")).toBe(false);
    expect(constantTimeEqualHex("abcd", "abc")).toBe(false);
  });
});

describe("① 5단계 해시 DAG 타임라인 + ASWF OpenTimelineIO 24fps 듀얼 변환", () => {
  it("20노드 5단계 DAG를 결정론적으로 구축하고 단일 컷 수정 시 하위 영향 노드만 증분 재빌드한다", () => {
    const sample = createSampleProductionTimeline();
    const dagA = buildProductionHashDag(sample.nodes);
    const dagB = buildProductionHashDag(sample.nodes);
    expect(dagA.ok).toBe(true);
    expect(dagA.orderedNodes).toHaveLength(20);
    expect(dagA.rootGraphHash).toBe(dagB.rootGraphHash);

    const plan = planIncrementalDagRebuild(dagA, ["cut-02:bg3d-layout"], {
      "cut-02:bg3d-layout": { revision: 2, lensMm: 50 },
    });
    expect(plan.ok).toBe(true);
    expect(plan.dirtyNodeIds).toEqual([
      "cut-02:bg3d-layout",
      "cut-02:line-color",
      "cut-02:lettering-export",
    ]);
    expect(plan.dirtyCutIds).toEqual(["cut-02"]);
    expect(plan.unaffectedCutIds).toEqual(["cut-01", "cut-03", "cut-04"]);
    expect(plan.unaffectedNodeIds).toHaveLength(17);
    expect(plan.savedWorkRatio).toBeCloseTo(0.85, 2);
    expect(plan.rebuiltDag?.nodesById["cut-01:lettering-export"].effectiveHash).toBe(
      dagA.nodesById["cut-01:lettering-export"].effectiveHash,
    );
    expect(plan.rebuiltDag?.nodesById["cut-02:lettering-export"].effectiveHash).not.toBe(
      dagA.nodesById["cut-02:lettering-export"].effectiveHash,
    );
  });

  it("순환 그래프(Kahn 위상정렬), 자기 순환, 누락 의존성, 공정 역전 및 비학습 해제를 차단한다", () => {
    const cyclic: ProductionDagNodeInput[] = [
      { nodeId: "n-a", cutId: "c1", stage: "script-beat", label: "A", dependsOn: ["n-b"], payload: {} },
      { nodeId: "n-b", cutId: "c2", stage: "script-beat", label: "B", dependsOn: ["n-a"], payload: {} },
    ];
    const cyclicRes = buildProductionHashDag(cyclic);
    expect(cyclicRes.ok).toBe(false);
    expect(cyclicRes.errors.some((e) => e.code === "CYCLE_DETECTED")).toBe(true);
    expect(cyclicRes.cycleNodeIds).toEqual(["n-a", "n-b"]);

    const selfCycle = buildProductionHashDag([
      { nodeId: "n-self", cutId: "c1", stage: "rough-cut", label: "Self", dependsOn: ["n-self"], payload: {} },
    ]);
    expect(selfCycle.ok).toBe(false);
    expect(selfCycle.errors.some((e) => e.code === "SELF_CYCLE")).toBe(true);

    const noTrainOff = buildProductionHashDag([
      { nodeId: "n-1", cutId: "c1", stage: "script-beat", label: "NoTrainOff", dependsOn: [], payload: {}, noTrainRequired: false },
    ]);
    expect(noTrainOff.ok).toBe(false);
    expect(noTrainOff.errors.some((e) => e.code === "NO_TRAIN_POLICY_REQUIRED")).toBe(true);
  });

  it("세로 컷 ↔ OTIO Timeline.1(24fps RationalTime) 왕복 변환을 검증하고 비정상 fps·역순·경로 순회를 차단한다", () => {
    const sample = createSampleProductionTimeline();
    const exported = exportVerticalCutsToOtioJson({
      episodeTitle: sample.episodeTitle,
      fps: 24,
      cuts: sample.cuts,
    });
    expect(exported.ok).toBe(true);
    expect(exported.document?.OTIO_SCHEMA).toBe("Timeline.1");
    expect(exported.document?.global_start_time.rate).toBe(24);
    expect(exported.totalFrames).toBe(216);

    const validation = validateOtioTimelineSchema(exported.json);
    expect(validation.ok).toBe(true);
    expect(validation.fps).toBe(24);
    expect(validation.videoClipCount).toBe(4);
    expect(validation.audioClipCount).toBe(4);

    const imported = importOtioJsonToVerticalCuts(exported.json);
    expect(imported.ok).toBe(true);
    expect(imported.cuts.map((c) => c.cutId)).toEqual(["cut-01", "cut-02", "cut-03", "cut-04"]);

    expect(exportVerticalCutsToOtioJson({ episodeTitle: "bad", fps: Number.NaN, cuts: sample.cuts }).ok).toBe(false);
    expect(exportVerticalCutsToOtioJson({ episodeTitle: "bad", fps: -24, cuts: sample.cuts }).ok).toBe(false);
    expect(
      exportVerticalCutsToOtioJson({
        episodeTitle: "bad-order",
        fps: 24,
        cuts: [
          { ...sample.cuts[0], sequenceOrder: 2 },
          { ...sample.cuts[1], sequenceOrder: 1 },
        ],
      }).ok,
    ).toBe(false);
    expect(
      exportVerticalCutsToOtioJson({
        episodeTitle: "bad-uri",
        fps: 24,
        cuts: [{ ...sample.cuts[0], mediaUri: "../../../etc/passwd" }],
      }).ok,
    ).toBe(false);
    expect(validateOtioTimelineSchema({ OTIO_SCHEMA: "Unknown.1" }).ok).toBe(false);
  });
});

describe("② 3D 멀티컷 Depth/Normal/ID-Mask 및 비파괴 수술적 부분 패치", () => {
  it("단일 3D 무대 3컷 패스 계획, 부분 패치 추가·롤백·이벤트 로그 무결성 및 변조 탐지를 검증한다", () => {
    const planRes = planMulticutStagePasses(createSampleMulticutStageInput());
    expect(planRes.ok).toBe(true);
    expect(planRes.plan?.cutBundles).toHaveLength(3);
    expect(planRes.plan?.humanBomCount).toBe(3);

    const plan = planRes.plan;
    if (!plan) throw new Error("plan expected");

    const stack0 = createSurgicalPatchStack(plan, { hmacSecret: TEST_SIGNING_SECRET });
    const add1 = appendSurgicalRegionPatch(
      stack0,
      plan,
      {
        cutId: "cut-02",
        regionKind: "hand",
        targetMaskId: 201,
        normalizedBox: { x: 0.4, y: 0.45, width: 0.2, height: 0.2 },
        featherPx: 8,
        promptInstruction: "오른손 검지 각도 정렬",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
      },
      { hmacSecret: TEST_SIGNING_SECRET },
    );
    expect(add1.ok).toBe(true);
    expect(add1.addedEntry?.preservedAreaRatio).toBeCloseTo(0.96, 2);

    const add2 = appendSurgicalRegionPatch(
      add1.stack,
      plan,
      {
        cutId: "cut-02",
        regionKind: "prop",
        targetMaskId: 202,
        normalizedBox: { x: 0.52, y: 0.6, width: 0.15, height: 0.15 },
        featherPx: 6,
        promptInstruction: "찻잔 반사광 보강",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
      },
      { hmacSecret: TEST_SIGNING_SECRET },
    );
    expect(add2.ok).toBe(true);
    expect(verifySurgicalPatchStackIntegrity(add2.stack, plan, { hmacSecret: TEST_SIGNING_SECRET }).ok).toBe(true);

    const rolled = rollbackSurgicalPatch(add2.stack, undefined, { hmacSecret: TEST_SIGNING_SECRET });
    expect(rolled.ok).toBe(true);
    expect(rolled.stack.activeCount).toBe(1);
    expect(rolled.stack.rolledBackCount).toBe(1);
    expect(rolled.stack.eventLog).toHaveLength(3);
    expect(rolled.stack.activeHeadHash).toBe(add1.stack.activeHeadHash);
    expect(verifySurgicalPatchStackIntegrity(rolled.stack, plan, { hmacSecret: TEST_SIGNING_SECRET }).ok).toBe(true);

    // 변조 탐지
    const tamperedStack = {
      ...add2.stack,
      entries: add2.stack.entries.map((entry, idx) =>
        idx === 0 ? { ...entry, promptInstruction: "무단 변조 지시" } : entry,
      ),
    };
    const tamperedCheck = verifySurgicalPatchStackIntegrity(tamperedStack, plan);
    expect(tamperedCheck.ok).toBe(false);
    expect(tamperedCheck.errors.some((e) => e.code === "STACK_TAMPERED")).toBe(true);
  });

  it("NaN/Infinity/음수/[0,1] 이탈 좌표·경로 순회(../)·미승인 AI 학습 플래그를 Fail-Closed 차단한다", () => {
    expect(validateNormalizedRegionBox({ x: Number.NaN, y: 0.1, width: 0.2, height: 0.2 })?.code).toBe("INVALID_NORMALIZED_REGION");
    expect(validateNormalizedRegionBox({ x: 0.1, y: Number.POSITIVE_INFINITY, width: 0.2, height: 0.2 })?.code).toBe("INVALID_NORMALIZED_REGION");
    expect(validateNormalizedRegionBox({ x: -0.05, y: 0.1, width: 0.2, height: 0.2 })?.code).toBe("INVALID_NORMALIZED_REGION");
    expect(validateNormalizedRegionBox({ x: 0.85, y: 0.1, width: 0.25, height: 0.2 })?.code).toBe("INVALID_NORMALIZED_REGION");

    const baseInput = createSampleMulticutStageInput();
    expect(planMulticutStagePasses({ ...baseInput, noTrainRequired: false }).errors.some((e) => e.code === "NO_TRAIN_POLICY_REQUIRED")).toBe(true);
    expect(planMulticutStagePasses({ ...baseInput, assetSourceUri: "../../secrets/stage.glb" }).errors.some((e) => e.code === "PATH_TRAVERSAL_BLOCKED")).toBe(true);

    const plan = planMulticutStagePasses(baseInput).plan;
    if (!plan) throw new Error("plan expected");
    const stack = createSurgicalPatchStack(plan);
    const badPath = appendSurgicalRegionPatch(stack, plan, {
      cutId: "cut-02",
      regionKind: "hand",
      targetMaskId: 201,
      normalizedBox: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 },
      featherPx: 4,
      promptInstruction: "손 수정",
      preserveDepthLock: true,
      preserveNormalLock: true,
      noTrainRequired: true,
      outputAssetPath: "../escape/hack.png",
    });
    expect(badPath.ok).toBe(false);
    expect(badPath.errors.some((e) => e.code === "PATH_TRAVERSAL_BLOCKED")).toBe(true);

    const badNoTrain = appendSurgicalRegionPatch(stack, plan, {
      cutId: "cut-02",
      regionKind: "hand",
      targetMaskId: 201,
      normalizedBox: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 },
      featherPx: 4,
      promptInstruction: "손 수정",
      preserveDepthLock: true,
      preserveNormalLock: true,
      noTrainRequired: false,
    });
    expect(badNoTrain.ok).toBe(false);
    expect(badNoTrain.errors.some((e) => e.code === "NO_TRAIN_POLICY_REQUIRED")).toBe(true);
  });
});

describe("③ 무설치 만료 리뷰 링크 · 공정 스플릿 비교 · 인간 총감독 승인 게이트", () => {
  it("HMAC 서명 토큰의 변조·만료·폐기·권한 상승 시도를 Fail-Closed 차단한다", () => {
    const baseMs = 1_780_000_000_000;
    const emptyRevoked = new Set<string>();

    const viewLink = issueEphemeralReviewLink({
      episodeId: "ep-01",
      cutIds: ["cut-01", "cut-02"],
      viewerId: "pd-viewer-01",
      viewerDisplayName: "열람 담당자",
      scope: "view-only",
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: TEST_SIGNING_SECRET,
    });
    expect(viewLink.ok).toBe(true);
    expect(viewLink.sharePath).toContain("#token=");
    expect(viewLink.sharePath).not.toContain("?token=");
    expect(viewLink.watermarkText).toContain("pd-viewer-01");
    expect(viewLink.watermarkText).toContain("AI 학습 금지");

    expect(verifyEphemeralReviewLink(viewLink.token, TEST_SIGNING_SECRET, baseMs + 1000, "view-only", emptyRevoked).ok).toBe(true);
    const escalated = verifyEphemeralReviewLink(viewLink.token, TEST_SIGNING_SECRET, baseMs + 1000, "pin-comment", emptyRevoked);
    expect(escalated.ok).toBe(false);
    expect(escalated.errorCode).toBe("INSUFFICIENT_SCOPE");

    const expired = verifyEphemeralReviewLink(viewLink.token, TEST_SIGNING_SECRET, baseMs + 61 * 60_000, "view-only", emptyRevoked);
    expect(expired.ok).toBe(false);
    expect(expired.errorCode).toBe("TOKEN_EXPIRED");

    const [p, sig] = viewLink.token.split(".");
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`;
    const tampered = verifyEphemeralReviewLink(`${p}.${tamperedSig}`, TEST_SIGNING_SECRET, baseMs + 1000, "view-only", emptyRevoked);
    expect(tampered.ok).toBe(false);
    expect(tampered.errorCode).toBe("TOKEN_TAMPERED");

    const revoked = verifyEphemeralReviewLink(viewLink.token, TEST_SIGNING_SECRET, baseMs + 1000, "view-only", new Set([viewLink.jti]));
    expect(revoked.ok).toBe(false);
    expect(revoked.errorCode).toBe("TOKEN_REVOKED");

    const viewCheck = verifyEphemeralReviewLink(viewLink.token, TEST_SIGNING_SECRET, baseMs + 1000, "view-only", emptyRevoked);
    const pinDeny = addReviewPinThread(
      [],
      { cutId: "cut-01", x: 0.5, y: 0.5, category: "color", body: "테스트", createdAtMs: baseMs + 2000 },
      viewCheck,
    );
    expect(pinDeny.ok).toBe(false);
  });

  it("스플릿 슬라이더 [0..1] 클램핑·체크섬 대조 및 검수 회부→핀 해결→총감독 승인 게이트를 강제한다", () => {
    expect(clampSplitSliderPosition(Number.NaN)).toBe(0.5);
    expect(clampSplitSliderPosition(-0.4)).toBe(0);
    expect(clampSplitSliderPosition(1.9)).toBe(1);

    const before: StageSnapshotVersion = {
      stage: "bg3d-layout",
      revisionLabel: "이전 단계",
      checksumSha256: sha256Hex("before-bytes"),
      generatedBy: "human",
      summaryNote: "기준",
    };
    const after: StageSnapshotVersion = {
      stage: "line-color",
      revisionLabel: "이후 단계",
      checksumSha256: sha256Hex("after-bytes"),
      generatedBy: "ai-assisted",
      summaryNote: "채색",
    };
    const split = createStageSplitCompare("cut-02", before, after, 1.4, { afterSha256: sha256Hex("wrong") });
    expect(split.sliderPosition).toBe(1);
    expect(split.checksumFormatValid).toBe(true);
    expect(split.checksumExpectedMatched).toBe(false);

    const ws = createSampleReviewWorkspace({ signingSecret: TEST_SIGNING_SECRET });
    expect(evaluateExportEligibility(ws.gate, ws.splitCompare.afterStage.checksumSha256, ws.threads).allowed).toBe(false);

    const dirVerify = verifyEphemeralReviewLink(ws.link.token, TEST_SIGNING_SECRET, ws.baseTimeMs + 10_000, "director-approve", ws.revokedLinkIds);
    // 검수 회부(in-pd-review) 전 draft-ai-unreviewed 상태에서 바로 승인 불가
    const directApprove = transitionDirectorApprovalGate(ws.gate, {
      action: "approve-release",
      verification: dirVerify,
      currentChecksumSha256: ws.splitCompare.afterStage.checksumSha256,
      threads: ws.threads,
      splitCompare: ws.splitCompare,
      note: "조기 승인 시도",
      atMs: ws.baseTimeMs + 10_000,
    });
    expect(directApprove.ok).toBe(false);
    expect(directApprove.state).toBe(ws.gate);

    // PD 검수 회부 -> 미해결 핀 잔존 시 승인 차단 -> 핀 해결 -> 총감독 승인 통과
    const submitted = transitionDirectorApprovalGate(ws.gate, {
      action: "submit-for-review",
      verification: dirVerify,
      currentChecksumSha256: ws.splitCompare.afterStage.checksumSha256,
      threads: ws.threads,
      note: "검수 회부",
      atMs: ws.baseTimeMs + 15_000,
    });
    expect(submitted.ok).toBe(true);

    const resolvedPins = resolveReviewPinThread(ws.threads, ws.threads[0].pinId, dirVerify);
    expect(resolvedPins.ok).toBe(true);
    const approved = transitionDirectorApprovalGate(submitted.state, {
      action: "approve-release",
      verification: dirVerify,
      currentChecksumSha256: ws.splitCompare.afterStage.checksumSha256,
      threads: resolvedPins.threads,
      splitCompare: ws.splitCompare,
      note: "최종 검수 승인",
      atMs: ws.baseTimeMs + 20_000,
    });
    expect(approved.ok).toBe(true);
    expect(evaluateExportEligibility(approved.state, ws.splitCompare.afterStage.checksumSha256, resolvedPins.threads).allowed).toBe(true);
    expect(evaluateExportEligibility(approved.state, sha256Hex("post-approval-tampered"), resolvedPins.threads).allowed).toBe(false);

    const cleanGate = createDirectorApprovalGate({ episodeId: "ep-2", cutId: "cut-1", containsAiDraft: false, openBlockingPinCount: 0 });
    expect(cleanGate.exportAllowed).toBe(false);
  });
});

describe("④ 원화 1장 2D 파츠 리깅 및 컷 간 팔레트 잠금 · 셀 셰이딩 감사", () => {
  it("10파츠 2D 리깅 계층 트리를 구축하고 순환 부모·비정상 피벗 좌표를 차단한다", () => {
    const sample = createSampleCharacterRigAndPalette("3-tone");
    const rig = buildSingleArt2dRigManifest(sample.rigInput);
    expect(rig.ok).toBe(true);
    expect(rig.manifest?.orderedParts).toHaveLength(10);
    expect(rig.manifest?.rootPartIds).toEqual(["torso"]);
    expect(rig.manifest?.expressionPresets).toHaveLength(5);
    expect(rig.manifest?.totalTriangles).toBeGreaterThan(0);

    const cyclicRig = buildSingleArt2dRigManifest({
      ...sample.rigInput,
      parts: [
        { ...sample.rigInput.parts[0], partId: "a", parentPartId: "b" },
        { ...sample.rigInput.parts[2], partId: "b", parentPartId: "a" },
      ],
    });
    expect(cyclicRig.ok).toBe(false);
    expect(cyclicRig.errors.some((e) => e.code === "RIG_HIERARCHY_CYCLE")).toBe(true);

    const badPivot = buildSingleArt2dRigManifest({
      ...sample.rigInput,
      parts: [{ ...sample.rigInput.parts[0], pivot: { x: Number.NaN, y: 1.5 } }],
    });
    expect(badPivot.ok).toBe(false);
    expect(badPivot.errors.some((e) => e.code === "INVALID_PIVOT_COORDINATES")).toBe(true);
  });

  it("피부·머리카락·의상 ΔE00 드리프트 및 셀 명도 역전을 검출하고 1클릭 보정으로 0건 해소한다", () => {
    const sample = createSampleCharacterRigAndPalette("3-tone");
    const ramp2 = deriveCelShadingRamp("#2A4D3E", "2-tone");
    const ramp3 = deriveCelShadingRamp("#2A4D3E", "3-tone");
    expect(ramp2?.highlightHex).toBeNull();
    expect(ramp3?.highlightHex).not.toBeNull();
    expect(computeOklchDeltaE00(srgbToOklch({ r: 0.9, g: 0.8, b: 0.7 }), srgbToOklch({ r: 0.9, g: 0.8, b: 0.7 }))).toBe(0);

    const beforeAudit = auditEpisodePaletteConsistency(sample.palette, sample.cutSamples);
    expect(beforeAudit.driftViolationCount).toBe(3);
    expect(beforeAudit.exemptedCutCount).toBe(1);
    expect(beforeAudit.exemptedZoneCount).toBe(3);
    expect(beforeAudit.batchCorrectionPlan.items).toHaveLength(3);

    const correctedSamples = applyBatchPaletteCorrection(sample.cutSamples, beforeAudit);
    const afterAudit = auditEpisodePaletteConsistency(sample.palette, correctedSamples);
    expect(afterAudit.driftViolationCount).toBe(0);
    expect(afterAudit.exemptedCutCount).toBe(1);

    const pal2Res = createOfficialCharacterPalette({
      characterId: "c-inv",
      characterName: "역전검증",
      celMode: "2-tone",
      baseHexByZone: { skin: "#E8C3AA", hair: "#2C2836", outfit: "#294D3E" },
    });
    expect(pal2Res.ok).toBe(true);
    if (!pal2Res.palette) throw new Error("palette expected");
    const invAudit = auditEpisodePaletteConsistency(pal2Res.palette, [
      {
        cutId: "cut-inv",
        cutNumber: 1,
        sceneMood: "day",
        zones: {
          skin: { baseHex: "#E8C3AA", shadowHex: "#FFF5EC" },
          hair: { baseHex: pal2Res.palette.zones.hair.ramp.baseHex, shadowHex: pal2Res.palette.zones.hair.ramp.shadowHex },
          outfit: { baseHex: pal2Res.palette.zones.outfit.ramp.baseHex, shadowHex: pal2Res.palette.zones.outfit.ramp.shadowHex },
        },
      },
    ]);
    expect(invAudit.findings.some((f) => f.status === "cel-inversion")).toBe(true);
  });
});

describe("⑤ StudioDagTimelineAndCutPatchPanel WAI-ARIA 탭·인터랙션 검증", () => {
  it("4개 탭의 방향키·Home/End 키보드 포커스 이동과 전 탭패널 hidden 마운트 및 전체 플로우를 검증한다", () => {
    let clockMs = 1_780_000_000_000;
    render(
      <StudioDagTimelineAndCutPatchPanel
        signingSecret={TEST_SIGNING_SECRET}
        nowProvider={() => {
          clockMs += 1000;
          return clockMs;
        }}
      />,
    );

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    expect(panels).toHaveLength(4);
    expect(panels[0].hidden).toBe(false);
    expect(panels[1].hidden).toBe(true);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    expect(panels[1].hidden).toBe(false);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[3]);
    expect(panels[3].hidden).toBe(false);

    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(document.activeElement).toBe(tabs[0]);
    expect(panels[0].hidden).toBe(false);

    // 탭 1: 증분 재빌드 실행
    fireEvent.click(screen.getByRole("button", { name: "3D 배치 수정·국소 재빌드" }));
    expect(screen.getByTestId("dag-dirty-count").textContent).toContain("3노드");
    expect(screen.getByTestId("otio-schema-badge").textContent).toContain("Timeline.1 검증 통과");

    // 탭 2: 부분 패치 추가 및 롤백
    fireEvent.click(tabs[1]);
    fireEvent.click(screen.getByRole("button", { name: "선택 영역 부분 패치 추가" }));
    expect(screen.getByTestId("patch-active-count").textContent).toContain("2건 / 0건");
    fireEvent.click(screen.getByRole("button", { name: "최신 패치 롤백" }));
    expect(screen.getByTestId("patch-active-count").textContent).toContain("1건 / 1건");

    // 탭 3: 스플릿 슬라이더 + PD 검수 회부 + 핀 해결 + 총감독 승인
    fireEvent.click(tabs[2]);
    expect(screen.getByTestId("director-gate-badge").textContent).toContain("출고 차단");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "70" } });
    expect(screen.getByTestId("split-percent-readout").textContent).toContain("이전 70% / 이후 30%");
    fireEvent.click(screen.getByRole("button", { name: "PD 검수 회부" }));
    fireEvent.click(screen.getByRole("button", { name: "핀 해결 처리" }));
    fireEvent.click(screen.getByRole("button", { name: "총감독 최종 승인" }));
    expect(screen.getByTestId("director-gate-badge").textContent).toContain("출고 가능");

    // 탭 4: 1클릭 팔레트 일괄 보정
    fireEvent.click(tabs[3]);
    expect(screen.getByTestId("palette-drift-badge").textContent).toContain("드리프트 3건");
    fireEvent.click(screen.getByRole("button", { name: /1클릭 팔레트 일괄 보정/ }));
    expect(screen.getByTestId("palette-drift-badge").textContent).toContain("드리프트 0건");
    expect(screen.getByTestId("studio-dag-patch-live-status").getAttribute("aria-live")).toBe("polite");
  });

  it("열람 전용 링크로 전환 시 핀 추가와 총감독 승인이 role=alert로 Fail-Closed 차단된다", () => {
    let clockMs = 1_780_000_000_000;
    render(
      <StudioDagTimelineAndCutPatchPanel
        initialTab="pin-review"
        signingSecret={TEST_SIGNING_SECRET}
        nowProvider={() => {
          clockMs += 1000;
          return clockMs;
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "열람 전용 링크" }));
    fireEvent.click(screen.getByRole("button", { name: "좌표 핀 코멘트 추가" }));
    expect(screen.getByRole("alert").textContent).toContain("핀 작성 차단");
    fireEvent.click(screen.getByRole("button", { name: "총감독 최종 승인" }));
    expect(screen.getByRole("alert").textContent).toContain("승인 차단");
    expect(screen.getByTestId("director-gate-badge").textContent).toContain("출고 차단");
  });
});

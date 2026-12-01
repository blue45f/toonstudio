// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CINEMATOGRAPHY_PRESETS, FOUR_ACT_DESIRE_QUESTION_CARDS, MAX_FINGERPRINT_PIXELS,
  ONE_HAND_KOREAN_MACRO_PROFILES, StudioProductionSafetyAndMerchPanel,
  acquireAssetCheckoutLock, calculateOutsourceQuoteKrw, compareAndCollectLeakEvidence,
  compileMerchDiecutPackage, composeCinematographyRecipe, computeHexHammingDistance,
  computePerceptualGridFingerprint, constantTimeEqualToken, createCutRedlineWorkspace,
  createProtectedBinaryAsset, createRedlinePatchProposal, customizeOneHandMacroKey,
  diagnoseStoryManuscript, extractScriptAssetBreakdown, getDesireQuestionCardsByAct,
  releaseAssetCheckoutLock, resolveExpressiveMotionPreset, resolveOneHandMacroKeystroke,
  reviewRedlinePatchProposal, rollbackAssetToSnapshot, runPlatformCompliancePreflight,
  saveProtectedBinaryAsset, type StoryManuscriptInput,
} from "./index";

afterEach(cleanup);

const BASE_MS = 1_764_576_000_000;

function makeDistinctPatternRgba(width: number, height: number, salt: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const qx = x < width / 2 ? 0 : 1;
      const qy = y < height / 2 ? 0 : 1;
      const lum = qx === 1 && qy === 0
        ? ((((x - Math.floor(width / 2)) * 9 + y * 5 + salt) % 240) > 110 ? 225 : 30)
        : qx === 0 && qy === 0
          ? 20 + Math.floor(((x * 2) / width) * 210)
          : qx === 0 && qy === 1
            ? 230 - Math.floor(((y - height / 2) / (height / 2)) * 190)
            : ((Math.floor(x / 4) + Math.floor(y / 4) + salt) % 2 === 0 ? 210 : 45);
      buf[idx] = lum; buf[idx + 1] = Math.max(0, lum - 10); buf[idx + 2] = Math.min(255, lum + 10); buf[idx + 3] = 255;
    }
  }
  return buf;
}

function makeUnrelatedInvertedRgba(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const lum = ((Math.floor((y * 6) / height) % 2 === 0 ? 250 : 15) + (Math.floor((x * 7) / width) % 2 === 0 ? 15 : 240)) >> 1;
      buf[idx] = lum; buf[idx + 1] = lum; buf[idx + 2] = lum; buf[idx + 3] = 255;
    }
  }
  return buf;
}

function sliceRegionRgba(src: Uint8ClampedArray, srcW: number, x0: number, y0: number, cw: number, ch: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const s = ((y0 + y) * srcW + (x0 + x)) * 4;
      const d = (y * cw + x) * 4;
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3];
    }
  }
  return out;
}

function makeCharacterAlphaSprite(width: number, height: number, marginRatio = 0.2): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  const cx = width / 2; const cy = height / 2;
  const rx = width * (0.5 - marginRatio); const ry = height * (0.5 - marginRatio);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) {
        const idx = (y * width + x) * 4;
        buf[idx] = 35; buf[idx + 1] = 85; buf[idx + 2] = 65; buf[idx + 3] = 255;
      }
    }
  }
  return buf;
}

describe("1. 바이너리 에셋 체크아웃 잠금 · 충돌 분기 · 1클릭 롤백 · 레드라인 패치 루프", () => {
  it("타 사용자 동시 저장 시 덮어쓰기를 Fail-Closed 차단하고 안전 스냅샷 분기 후 1클릭 롤백을 지원한다", () => {
    const initial = createProtectedBinaryAsset({
      assetId: "cut-08-scene3d", assetKind: "scene-3d", assetLabelKo: "8컷 3D 복도 원본",
      initialAuthorId: "artist-a", createdAtMs: BASE_MS, initialSummaryKo: "초기 3D 블로킹",
      initialPayload: { cameraFov: 35, props: ["lamp"] },
    });
    const lockA = acquireAssetCheckoutLock(initial, {
      lockOwnerId: "artist-a", lockOwnerNameKo: "작가 A", expectedRevision: 1,
      nowMs: BASE_MS + 1_000, ttlMs: 600_000, nonce: "n-1",
    });
    expect(lockA.ok).toBe(true);
    expect(lockA.lock?.lockToken).toMatch(/^chk_[0-9a-f]{32}$/u);

    const lockB = acquireAssetCheckoutLock(lockA.nextState, {
      lockOwnerId: "artist-b", lockOwnerNameKo: "작가 B", expectedRevision: 1,
      nowMs: BASE_MS + 2_000, ttlMs: 600_000, nonce: "n-2",
    });
    expect(lockB.reasonCode).toBe("LOCKED_BY_OTHER_USER");

    expect(acquireAssetCheckoutLock(initial, {
      lockOwnerId: "   ", lockOwnerNameKo: "빈 ID", expectedRevision: Number.NaN,
      nowMs: BASE_MS, ttlMs: 600_000, nonce: "n-bad",
    }).reasonCode).toBe("INVALID_INPUT");

    const conflictSave = saveProtectedBinaryAsset(lockA.nextState, {
      actorId: "artist-b", lockToken: lockA.lock?.lockToken ?? "", expectedRevision: 1,
      nowMs: BASE_MS + 5_000, summaryKo: "작가 B 동시 수정본", nextPayload: { cameraFov: 50, props: ["chair"] },
    });
    expect(conflictSave.ok).toBe(false);
    expect(conflictSave.blocked).toBe(true);
    expect(conflictSave.reasonCode).toBe("LOCK_OWNER_MISMATCH");
    expect(conflictSave.nextState.currentRevision).toBe(1);
    expect(conflictSave.nextState.currentPayloadDigest).toBe(initial.currentPayloadDigest);
    expect(conflictSave.preservedConflictSnapshot?.origin).toBe("conflict-auto-branch");
    expect(conflictSave.nextState.conflictBranches).toHaveLength(1);

    expect(constantTimeEqualToken("chk_abc", "chk_abc")).toBe(true);
    expect(constantTimeEqualToken("chk_abc", "chk_abd")).toBe(false);
    const badTokenSave = saveProtectedBinaryAsset(conflictSave.nextState, {
      actorId: "artist-a", lockToken: "chk_00000000000000000000000000000000", expectedRevision: 1,
      nowMs: BASE_MS + 6_000, summaryKo: "위조 토큰 저장", nextPayload: { cameraFov: 28 },
    });
    expect(badTokenSave.reasonCode).toBe("INVALID_LOCK_TOKEN");

    const validSave = saveProtectedBinaryAsset(badTokenSave.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "", expectedRevision: 1,
      nowMs: BASE_MS + 10_000, summaryKo: "카메라 광각 조정", nextPayload: { cameraFov: 24, props: ["lamp", "rain"] },
    });
    expect(validSave.ok).toBe(true);
    expect(validSave.nextState.currentRevision).toBe(2);

    const rollback = rollbackAssetToSnapshot(validSave.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "",
      snapshotId: initial.snapshots[0].snapshotId, nowMs: BASE_MS + 15_000,
    });
    expect(rollback.ok).toBe(true);
    expect(rollback.nextState.currentRevision).toBe(3);
    expect(rollback.nextState.currentPayloadDigest).toBe(initial.currentPayloadDigest);
    expect(rollback.restoredSnapshot?.origin).toBe("rollback-restore");

    const expiredSave = saveProtectedBinaryAsset(rollback.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "", expectedRevision: 3,
      nowMs: BASE_MS + 700_000, summaryKo: "만료 후 저장", nextPayload: { cameraFov: 85 },
    });
    expect(expiredSave.reasonCode).toBe("LOCK_EXPIRED");

    const released = releaseAssetCheckoutLock(expiredSave.nextState, { actorId: "artist-b", lockToken: "", nowMs: BASE_MS + 700_001 });
    expect(released.ok).toBe(true);
    expect(released.nextState.activeLock).toBeNull();
  });

  it("캔버스 정규화 폴리곤 레드라인 제안은 감독 승인 전 원본 컷을 불변으로 유지하고 비인가 승인을 차단한다", () => {
    const ws = createCutRedlineWorkspace({ cutId: "ep14-cut-09", cutRevision: 4, cutPayload: { pose: "standing", light: "neutral" } });

    expect(createRedlinePatchProposal(ws, {
      annotationId: "bad-poly", cutId: "ep14-cut-09", reviewerId: "pd-1", reviewerNameKo: "담당 PD",
      createdAtMs: BASE_MS, polygon: [{ x: 0.1, y: 0.1 }, { x: 1.2, y: 0.2 }, { x: 0.3, y: 0.5 }], commentKo: "표정 수정",
    }).errorCode).toBe("INVALID_POLYGON");

    const created = createRedlinePatchProposal(ws, {
      annotationId: "ann-face-1", cutId: "ep14-cut-09", reviewerId: "pd-1", reviewerNameKo: "담당 PD", createdAtMs: BASE_MS + 1_000,
      polygon: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.6, y: 0.6 }, { x: 0.2, y: 0.6 }],
      commentKo: "눈빛 표정이 더 단호하게 보이도록 조정해 주세요.",
    });
    expect(created.ok).toBe(true);
    expect(created.proposal?.intentCategory).toBe("expression-fix");
    expect(created.proposal?.preserveOutsideMask).toBe(true);
    expect(created.nextWorkspace.cutRevision).toBe(4);
    expect(created.nextWorkspace.cutPayloadDigest).toBe(ws.cutPayloadDigest);

    const unauthorized = reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: created.proposal?.proposalId ?? "", actorId: "assist-1", actorRole: "assistant",
      decision: "approve", expectedCutRevision: 4, decidedAtMs: BASE_MS + 2_000, noteKo: "임의 승인 시도",
    });
    expect(unauthorized.errorCode).toBe("UNAUTHORIZED_APPROVER");
    expect(unauthorized.nextWorkspace.cutRevision).toBe(4);

    const approved = reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: created.proposal?.proposalId ?? "", actorId: "director-1", actorRole: "director",
      decision: "approve", expectedCutRevision: 4, decidedAtMs: BASE_MS + 3_000, noteKo: "표정 수정 최종 승인",
    });
    expect(approved.ok).toBe(true);
    expect(approved.nextWorkspace.cutRevision).toBe(5);
    expect(approved.nextWorkspace.appliedProposalIds).toContain(created.proposal?.proposalId);
    expect(approved.nextWorkspace.cutPayloadDigest).not.toBe(ws.cutPayloadDigest);
  });
});

describe("2. 6축 24항목 스토리 닥터 · 4막 24블록 질문 카드 · 대본 브레이크다운", () => {
  it("6축 24항목 전수 진단과 컷 번호 귀속 처방을 생성하고 4막 24블록 인간 발상 카드를 제공한다", () => {
    const weakManuscript: StoryManuscriptInput = {
      episodeTitle: "1화 초고", episodeNumber: 1, protagonistName: "민수", coreDesireKo: "",
      cuts: [
        { cutNumber: 1, sceneHeading: "S#1. 방 (낮)", shotType: "medium", visualActionKo: "앉아 있음", dialogues: [{ speaker: "민수", textKo: "오늘은 날씨가 꽤 맑은데 아무 일도 일어나지 않고 어제와 똑같이 평범한 하루가 흘러가고 있어서 딱히 무엇을 해야 할지 모르겠다." }], narrationKo: "민수는 오늘도 별다른 목표 없이 오전 내내 창밖만 바라보며 시간을 보내고 있었다.", tensionLevel: 3 },
        { cutNumber: 2, sceneHeading: "S#1. 방 (낮)", shotType: "medium", visualActionKo: "차 마심", dialogues: [{ speaker: "민수", textKo: "커피가 식었네." }], tensionLevel: 3 },
        { cutNumber: 3, sceneHeading: "S#1. 방 (낮)", shotType: "medium", visualActionKo: "창밖을 본다", dialogues: [{ speaker: "민수", textKo: "내일도 비슷하겠지." }], tensionLevel: 3 },
      ],
    };
    const report = diagnoseStoryManuscript(weakManuscript);
    expect(report.axisSummaries).toHaveLength(6);
    expect(report.items).toHaveLength(24);
    expect(report.prescriptions.length).toBeGreaterThanOrEqual(8);
    expect(report.prescriptions.some((rx) => rx.targetCutNumber === 1 && rx.itemId === "de-balloon-brevity")).toBe(true);
    expect(report.prescriptions.some((rx) => rx.targetCutNumber === 3 && rx.itemId === "tc-final-cut-hook")).toBe(true);
    expect(report.prescriptions.some((rx) => rx.itemId === "rp-shot-variety")).toBe(true);

    expect(FOUR_ACT_DESIRE_QUESTION_CARDS).toHaveLength(24);
    expect(getDesireQuestionCardsByAct(1)).toHaveLength(6);
    expect(getDesireQuestionCardsByAct(4)).toHaveLength(6);
    expect(FOUR_ACT_DESIRE_QUESTION_CARDS.every((card) => card.authoringMode === "human-ideation-only")).toBe(true);
  });

  it("대본 텍스트에서 등장인물·배경·소품·체크리스트 및 작업 일정을 결정론적으로 추출한다", () => {
    const script = [
      "S#1. 낡은 서점 골목 (비)",
      "[소품: 고서, 우산] 지안이 젖은 편지를 손에 쥔 채 뛰어들어온다.",
      "지안: 이 열쇠가 마지막 단서예요.",
      "도윤: 그 서류는 절대 넘길 수 없습니다.",
      "S#2. 서점 지하 보관실 (밤)",
      "[소품: 손전등] 지안이 손전등으로 회중시계를 비춘다.",
      "지안: 여기 날짜가 지워져 있어요.",
      "지안: 누가 먼저 다녀갔어요.",
    ].join("\n");
    const breakdown = extractScriptAssetBreakdown(script, { cutsPerScene: 12, hoursPerWorkday: 8 });
    expect(breakdown.sceneCount).toBe(2);
    expect(breakdown.characters.map((c) => c.name)).toEqual(["지안", "도윤"]);
    expect(breakdown.backgrounds).toHaveLength(2);
    expect(breakdown.backgrounds[0].timeOfDay).toBe("비");
    expect(breakdown.props.map((p) => p.propName)).toEqual(expect.arrayContaining(["고서", "우산", "편지", "열쇠", "서류", "손전등", "회중시계"]));
    expect(breakdown.estimatedCutCount).toBe(24);
    expect(breakdown.recommendedScheduleDays).toBeGreaterThanOrEqual(2);
    expect(() => extractScriptAssetBreakdown("   ")).toThrow();
    expect(() => extractScriptAssetBreakdown(script, { hoursPerWorkday: Number.NaN })).toThrow();
  });
});

describe("3. 플랫폼 연령등급 문맥 심의 & 지각 그리드 지문 크롭 유출 채증", () => {
  it("연령등급·문맥·라이선스 혼입을 사전 스캔해 차단·주의 근거를 발행한다", () => {
    const reportAll = runPlatformCompliancePreflight({
      episodeId: "ep-14", targetRating: "all", targetPlatform: "kr-portal-webtoon",
      cuts: [
        { cutNumber: 1, dialogueKo: "선혈이 낭자한 복도에서 절단된 흔적을 발견한다.", visualDescriptionKo: "직접적인 유혈 연출" },
        { cutNumber: 2, dialogueKo: "주방에서 요리하다가 손가락에 붕대 치료를 감았다.", visualDescriptionKo: "평온한 주방 요리 장면" },
      ],
      externalAssets: [
        { assetId: "asset-nc", assetNameKo: "비상업용 배경 텍스처", licenseKind: "non-commercial", usedInCutNumbers: [2] },
        { assetId: "asset-cc", assetNameKo: "상업 허가 브러시", licenseKind: "commercial-cleared", usedInCutNumbers: [1], attributionRequired: true, attributionPresent: false },
      ],
    });
    expect(reportAll.verdict).toBe("block");
    expect(reportAll.recommendedMinimumRating).toBe("adult");
    expect(reportAll.licenseAuditSummary.blockedAssetIds).toEqual(["asset-nc"]);
    expect(reportAll.licenseAuditSummary.missingAttributionIds).toEqual(["asset-cc"]);
    expect(reportAll.reportDigest).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it("전체 복제와 4분면 크롭 유출을 해밍 거리로 탐지하고 64MP 초과·NaN을 차단한다", () => {
    const original = makeDistinctPatternRgba(32, 32, 7);
    const registered = computePerceptualGridFingerprint({
      workId: "w-101", episodeId: "ep-14", cutId: "cut-05", ownerNameKo: "스튜디오 서화",
      width: 32, height: 32, rgba: original, registeredAtMs: BASE_MS,
    });
    expect(computeHexHammingDistance(registered.full.aHashHex, registered.full.aHashHex)).toBe(0);

    const fullCheck = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 32, suspectHeight: 32, suspectRgba: original,
      suspectUrl: "https://leak.example/full", suspectPlatformKo: "외부 불법 미러", collectorId: "bot-1", capturedAtMs: BASE_MS + 60_000,
    });
    expect(fullCheck.matched).toBe(true);
    expect(fullCheck.matchMode).toBe("exact-or-recompressed-full");
    expect(fullCheck.bestHammingDistance).toBe(0);
    expect(fullCheck.evidenceReceipt?.timestampBindingSha256).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(fullCheck.licenseConversionNotice?.licensingOptions).toHaveLength(3);

    const cropCheck = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 16, suspectHeight: 16,
      suspectRgba: sliceRegionRgba(original, 32, 16, 0, 16, 16),
      suspectUrl: "https://leak.example/crop-tr", suspectPlatformKo: "숏폼 무단 크롭 채널", collectorId: "bot-1", capturedAtMs: BASE_MS + 90_000,
    });
    expect(cropCheck.matched).toBe(true);
    expect(cropCheck.matchMode).toBe("cropped-quadrant-match");
    expect(cropCheck.matchedRegion).toBe("topRight");
    expect(cropCheck.bestHammingDistance).toBeLessThanOrEqual(4);

    expect(compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 32, suspectHeight: 32,
      suspectRgba: makeUnrelatedInvertedRgba(32, 32), suspectUrl: "https://safe.example/other",
      suspectPlatformKo: "타 작품 채널", collectorId: "bot-1", capturedAtMs: BASE_MS + 95_000,
    }).matched).toBe(false);

    expect(() => computePerceptualGridFingerprint({
      workId: "w-101", episodeId: "ep-14", cutId: "cut-oversize", ownerNameKo: "스튜디오 서화",
      width: 9_000, height: 9_000, rgba: new Uint8ClampedArray(64), registeredAtMs: BASE_MS,
    })).toThrow(new RegExp(String(MAX_FINGERPRINT_PIXELS)));
    expect(() => computePerceptualGridFingerprint({
      workId: "w-101", episodeId: "ep-14", cutId: "cut-nan", ownerNameKo: "스튜디오 서화",
      width: Number.NaN, height: 32, rgba: original, registeredAtMs: BASE_MS,
    })).toThrow();
  });
});

describe("4. 굿즈 칼선/도련 · 제로-프롬프트 연출 · 표현어 모션 · 정수 KRW 견적 · 한손 매크로", () => {
  it("300 DPI 캐릭터 레이어에서 CutContour/BleedBox SVG를 생성하고 저해상도·NaN·빈 레이어를 차단한다", () => {
    const validSprite = makeCharacterAlphaSprite(900, 900, 0.22);
    const sticker = compileMerchDiecutPackage({
      productKind: "diecut-sticker", widthPx: 900, heightPx: 900, rgba: validSprite, sourceDpi: 300, cutOffsetMm: 2.5, bleedMm: 3,
    });
    expect(sticker.ok).toBe(true);
    expect(sticker.printReady).toBe(true);
    expect(sticker.cutContourSvg).toContain('id="CutContour"');
    expect(sticker.cutContourSvg).toContain('id="BleedBox"');
    expect(sticker.cutContourPolygonMm).toHaveLength(32);

    const keyring = compileMerchDiecutPackage({
      productKind: "acrylic-keyring", widthPx: 960, heightPx: 960, rgba: makeCharacterAlphaSprite(960, 960, 0.24), sourceDpi: 300,
    });
    expect(keyring.cutContourSvg).toContain('id="KeyringPunchHole"');

    const lowDpi = compileMerchDiecutPackage({ productKind: "diecut-sticker", widthPx: 900, heightPx: 900, rgba: validSprite, sourceDpi: 150 });
    expect(lowDpi.printReady).toBe(false);
    expect(lowDpi.preflightChecks.find((c) => c.checkId === "dpi-300")?.passed).toBe(false);

    expect(compileMerchDiecutPackage({ productKind: "art-postcard", widthPx: 64, heightPx: 64, rgba: new Uint8ClampedArray(64 * 64 * 4), sourceDpi: 300 }).errorCode).toBe("EMPTY_ALPHA_LAYER");
    expect(compileMerchDiecutPackage({ productKind: "diecut-sticker", widthPx: 64, heightPx: 64, rgba: makeCharacterAlphaSprite(64, 64), sourceDpi: Number.NaN }).errorCode).toBe("INVALID_INPUT");
  });

  it("연출 프리셋·표현어 모션·정수 KRW 외주 견적(NaN 차단)·한손 한글 매크로를 검증한다", () => {
    const recipe = composeCinematographyRecipe(CINEMATOGRAPHY_PRESETS[0].params);
    expect(recipe.fieldOfViewDeg).toBeGreaterThan(70);
    expect(recipe.summaryKo).toContain("로우앵글");
    expect(resolveExpressiveMotionPreset("망설이며 다가가는")?.motionId).toBe("hesitant-approach");
    expect(resolveExpressiveMotionPreset("긴장하며 돌아보는")?.motionId).toBe("tense-turnback");

    const quote = calculateOutsourceQuoteKrw({ cutCount: 60, stageKind: "lineart", turnaroundDays: 3, revisionRounds: 4, commercialRightsScope: "global-multi-platform" });
    expect(quote.ok).toBe(true);
    expect(Number.isSafeInteger(quote.totalIncVatKrw)).toBe(true);
    expect(quote.platformFeeKrw).toBe(0);
    expect(quote.rushSurchargeRatePct).toBe(20);
    expect(quote.milestones.reduce((sum, m) => sum + m.amountKrw, 0)).toBe(quote.totalIncVatKrw);
    expect(calculateOutsourceQuoteKrw({ cutCount: Number.NaN, stageKind: "lineart", turnaroundDays: 5, revisionRounds: 2 }).ok).toBe(false);
    expect(calculateOutsourceQuoteKrw({ cutCount: 10.5, stageKind: "lineart", turnaroundDays: 5, revisionRounds: 2 }).ok).toBe(false);

    expect(resolveOneHandMacroKeystroke("dialogue-balloon", "KeyE")?.insertText).toBe("?!");
    expect(resolveOneHandMacroKeystroke("sfx-onomatopoeia", "KeyE")?.insertText).toBe("쿵!!");
    expect(resolveOneHandMacroKeystroke("dialogue-balloon", "KeyE", { ctrlKey: true })).toBeNull();
    const updated = customizeOneHandMacroKey(ONE_HAND_KOREAN_MACRO_PROFILES["sfx-onomatopoeia"], "KeyQ", "천둥 울림", "우르릉!!");
    expect(resolveOneHandMacroKeystroke("sfx-onomatopoeia", "KeyQ", undefined, updated)?.insertText).toBe("우르릉!!");
  });
});

describe("5. StudioProductionSafetyAndMerchPanel WAI-ARIA 키보드·접근성·인터랙션 검증", () => {
  it("4개 탭패널을 hidden 마운트하고 방향키·Home/End 포커스 이동 및 수정키 무시를 준수한다", () => {
    render(<StudioProductionSafetyAndMerchPanel clockBaseMs={BASE_MS} />);
    const tabs = screen.getAllByRole("tab");
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    expect(tabs).toHaveLength(4);
    expect(panels).toHaveLength(4);
    expect(panels[0].hidden).toBe(false);
    expect(panels[1].hidden).toBe(true);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", altKey: true });
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", metaKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    expect(panels[1].hidden).toBe(false);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);

    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);
  });

  it("충돌 덮어쓰기 차단, 레드라인 감독 승인, 심의 등급 전환, 한손 매크로 입력이 실시간 상태를 갱신한다", () => {
    render(<StudioProductionSafetyAndMerchPanel clockBaseMs={BASE_MS} />);

    fireEvent.click(screen.getByRole("button", { name: /타 작업자 덮어쓰기 차단 시뮬레이션/u }));
    expect(screen.getByRole("status").textContent).toContain("안전 스냅샷으로 분기");

    fireEvent.click(screen.getByRole("button", { name: "레드라인 수정 시안 제안" }));
    expect(screen.getByText(/원본 컷 r2 · 제안 1건/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "감독 명시 승인" }));
    expect(screen.getByText(/원본 컷 r3 · 제안 1건/u)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("원본 컷 r3");

    fireEvent.click(screen.getByRole("tab", { name: "심의·유출 채증" }));
    fireEvent.click(screen.getByRole("button", { name: "전체 이용가" }));
    expect(screen.getByText(/채증 영수증/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "굿즈 칼선·연출/견적/한손 매크로" }));
    fireEvent.click(screen.getByRole("button", { name: /강조 반문/u }));
    expect(screen.getByRole("status").textContent).toContain("강조 반문");
  });
});

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CINEMATOGRAPHY_PRESETS, FOUR_ACT_DESIRE_QUESTION_CARDS, MAX_FINGERPRINT_PIXELS,
  MAX_SCRIPT_LINE_COUNT, MAX_SCRIPT_TEXT_LENGTH, ONE_HAND_KOREAN_MACRO_PROFILES,
  StudioProductionSafetyAndMerchPanel, acquireAssetCheckoutLock, calculateOutsourceQuoteKrw,
  canonicalSerialize, compareAndCollectLeakEvidence, compileMerchDiecutPackage,
  composeCinematographyRecipe, computeAssetPayloadDigest, computeHexHammingDistance,
  computePerceptualGridFingerprint, constantTimeEqualToken, createCutRedlineWorkspace,
  createProtectedBinaryAsset, createRedlinePatchProposal, customizeOneHandMacroKey,
  diagnoseStoryManuscript, escapeXmlAttr, escapeXmlText, extractScriptAssetBreakdown,
  getDesireQuestionCardsByAct, releaseAssetCheckoutLock, resolveExpressiveMotionPreset,
  resolveOneHandMacroKeystroke, reviewRedlinePatchProposal, rollbackAssetToSnapshot,
  runPlatformCompliancePreflight, saveProtectedBinaryAsset, validateImageDimensions,
  type StoryManuscriptInput,
} from "./index";

afterEach(cleanup);

const TEST_CLOCK_MS = 1_764_576_000_000;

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

/** 원본 이미지를 중앙 50%에 삽입하고 바깥 테두리를 패딩한 우회 유출 이미지를 생성한다. */
function embedInsideBorderPaddingRgba(inner: Uint8ClampedArray, innerW: number, innerH: number): { width: number; height: number; rgba: Uint8ClampedArray } {
  const outerW = innerW * 2;
  const outerH = innerH * 2;
  const out = new Uint8ClampedArray(outerW * outerH * 4);
  out.fill(245);
  const offX = Math.floor(innerW / 2);
  const offY = Math.floor(innerH / 2);
  for (let y = 0; y < innerH; y += 1) {
    for (let x = 0; x < innerW; x += 1) {
      const s = (y * innerW + x) * 4;
      const d = ((offY + y) * outerW + (offX + x)) * 4;
      out[d] = inner[s]; out[d + 1] = inner[s + 1]; out[d + 2] = inner[s + 2]; out[d + 3] = inner[s + 3];
    }
  }
  return { width: outerW, height: outerH, rgba: out };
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

describe("1. 바이너리 에셋 체크아웃 잠금 · 프로토타입/토큰/구분자/레드라인 보안 하드닝", () => {
  it("동시 덮어쓰기 차단·스냅샷 분기·1클릭 롤백·조기 토큰 단락(P0-6)·프로토타입 오염 차단(P0-2)·구분자 주입 차단(P0-8)을 검증한다", () => {
    const initial = createProtectedBinaryAsset({
      assetId: "cut-08-scene3d", assetKind: "scene-3d", assetLabelKo: "8컷 3D 복도 원본",
      initialAuthorId: "artist-a", createdAtMs: TEST_CLOCK_MS, initialSummaryKo: "초기 3D 블로킹",
      initialPayload: { cameraFov: 35, props: ["lamp"] },
    });
    const lockA = acquireAssetCheckoutLock(initial, {
      lockOwnerId: "artist-a", lockOwnerNameKo: "작가 A", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 1_000, ttlMs: 600_000, nonce: "n-1",
    });
    expect(lockA.ok).toBe(true);
    expect(acquireAssetCheckoutLock(lockA.nextState, {
      lockOwnerId: "artist-b", lockOwnerNameKo: "작가 B", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 2_000, ttlMs: 600_000, nonce: "n-2",
    }).reasonCode).toBe("LOCKED_BY_OTHER_USER");

    // P0-6: 빈 토큰 및 위조 토큰은 페이로드 직렬화(NaN 포함)보다 먼저 INVALID_LOCK_TOKEN으로 단락 거부
    expect(saveProtectedBinaryAsset(lockA.nextState, {
      actorId: "artist-a", lockToken: "   ", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 3_000, summaryKo: "빈 토큰", nextPayload: { broken: Number.NaN },
    }).reasonCode).toBe("INVALID_LOCK_TOKEN");
    expect(saveProtectedBinaryAsset(lockA.nextState, {
      actorId: "artist-a", lockToken: "chk_00000000000000000000000000000000", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 4_000, summaryKo: "위조 토큰", nextPayload: { broken: Number.NaN },
    }).reasonCode).toBe("INVALID_LOCK_TOKEN");

    // P0-2: 프로토타입 오염 키(__proto__, constructor, prototype) 재귀 차단
    const protoPayload = JSON.parse('{"nested":{"__proto__":{"isAdmin":true}}}') as Record<string, unknown>;
    expect(() => canonicalSerialize(protoPayload)).toThrow(/프로토타입 오염/u);
    expect(() => canonicalSerialize({ constructor: { x: 1 } })).toThrow(/프로토타입 오염/u);
    expect(saveProtectedBinaryAsset(lockA.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 4_500, summaryKo: "오염 페이로드", nextPayload: protoPayload,
    }).reasonCode).toBe("INVALID_INPUT");
    expect((Object.prototype as Record<string, unknown>).isAdmin).toBeUndefined();

    // P0-8: 파이프('|') 구분자 다이제스트 주입 및 제어문자 차단
    expect(computeAssetPayloadDigest("a|b", { c: 1 })).not.toBe(computeAssetPayloadDigest("a", { "b|{\"c\":1}": 1 }));
    expect(() => computeAssetPayloadDigest("bad\nid", { c: 1 })).toThrow();

    // 타 작업자 동시 저장 → 덮어쓰기 차단 + 충돌 분기 보존
    const conflictSave = saveProtectedBinaryAsset(lockA.nextState, {
      actorId: "artist-b", lockToken: "chk_other_worker_token", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 5_000, summaryKo: "작가 B 동시 수정본", nextPayload: { cameraFov: 50, props: ["chair"] },
    });
    expect(conflictSave.blocked).toBe(true);
    expect(conflictSave.reasonCode).toBe("LOCK_OWNER_MISMATCH");
    expect(conflictSave.nextState.currentRevision).toBe(1);
    expect(conflictSave.preservedConflictSnapshot?.origin).toBe("conflict-auto-branch");

    // 정당 소유자 저장 → 기준 스냅샷 1클릭 롤백 → 만료 잠금 정리
    expect(constantTimeEqualToken("chk_abc", "chk_abc")).toBe(true);
    expect(constantTimeEqualToken("chk_abc", "chk_abd")).toBe(false);
    const validSave = saveProtectedBinaryAsset(conflictSave.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "", expectedRevision: 1,
      nowMs: TEST_CLOCK_MS + 10_000, summaryKo: "카메라 광각 조정", nextPayload: { cameraFov: 24 },
    });
    expect(validSave.ok).toBe(true);
    const rollback = rollbackAssetToSnapshot(validSave.nextState, {
      actorId: "artist-a", lockToken: lockA.lock?.lockToken ?? "",
      snapshotId: initial.snapshots[0].snapshotId, nowMs: TEST_CLOCK_MS + 15_000,
    });
    expect(rollback.ok).toBe(true);
    expect(rollback.nextState.currentPayloadDigest).toBe(initial.currentPayloadDigest);

    const released = releaseAssetCheckoutLock(rollback.nextState, { actorId: "artist-b", lockToken: "", nowMs: TEST_CLOCK_MS + 700_001 });
    expect(released.ok).toBe(true);
    expect(released.nextState.activeLock).toBeNull();
  });

  it("레드라인 자기교차 폴리곤(P0-7)·자가 승인(P0-1)·제안 다이제스트 불일치 및 리플레이(P0-3)를 Fail-Closed 차단한다", () => {
    const ws = createCutRedlineWorkspace({ cutId: "ep14-cut-09", cutRevision: 4, cutPayload: { pose: "standing" } });

    // P0-7: 나비넥타이 자기교차 폴리곤 & 연속 중복 꼭짓점 차단
    expect(createRedlinePatchProposal(ws, {
      annotationId: "bowtie", cutId: "ep14-cut-09", reviewerId: "pd-1", reviewerNameKo: "담당 PD", createdAtMs: TEST_CLOCK_MS,
      polygon: [{ x: 0.1, y: 0.1 }, { x: 0.8, y: 0.8 }, { x: 0.8, y: 0.1 }, { x: 0.1, y: 0.8 }], commentKo: "표정 수정",
    }).errorCode).toBe("INVALID_POLYGON");
    expect(createRedlinePatchProposal(ws, {
      annotationId: "dup-vert", cutId: "ep14-cut-09", reviewerId: "pd-1", reviewerNameKo: "담당 PD", createdAtMs: TEST_CLOCK_MS,
      polygon: [{ x: 0.2, y: 0.2 }, { x: 0.2, y: 0.2 }, { x: 0.7, y: 0.2 }, { x: 0.7, y: 0.7 }], commentKo: "표정 수정",
    }).errorCode).toBe("INVALID_POLYGON");

    const created = createRedlinePatchProposal(ws, {
      annotationId: "ann-face-1", cutId: "ep14-cut-09", reviewerId: "director-self", reviewerNameKo: "작성 감독", createdAtMs: TEST_CLOCK_MS + 1_000,
      polygon: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.6, y: 0.6 }, { x: 0.2, y: 0.6 }],
      commentKo: "눈빛 표정이 더 단호하게 보이도록 조정해 주세요.",
    });
    expect(created.ok).toBe(true);
    const proposal = created.proposal!;
    expect(created.nextWorkspace.cutRevision).toBe(4);

    // P0-1: 작성자 본인의 자가 승인 차단
    expect(reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: proposal.proposalId, expectedProposalDigest: proposal.proposalDigest,
      actorId: "director-self", actorRole: "director", decision: "approve",
      expectedCutRevision: 4, decidedAtMs: TEST_CLOCK_MS + 2_000, noteKo: "자가 승인 시도",
    }).errorCode).toBe("SELF_APPROVAL_FORBIDDEN");

    // P0-3: 제안 다이제스트 불일치 차단
    expect(reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: proposal.proposalId, expectedProposalDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      actorId: "director-other", actorRole: "director", decision: "approve",
      expectedCutRevision: 4, decidedAtMs: TEST_CLOCK_MS + 2_500, noteKo: "위조 다이제스트",
    }).errorCode).toBe("PROPOSAL_DIGEST_MISMATCH");

    // 비인가 역할 차단
    expect(reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: proposal.proposalId, expectedProposalDigest: proposal.proposalDigest,
      actorId: "assist-1", actorRole: "assistant", decision: "approve",
      expectedCutRevision: 4, decidedAtMs: TEST_CLOCK_MS + 2_600, noteKo: "비인가 시도",
    }).errorCode).toBe("UNAUTHORIZED_APPROVER");

    // 제2의 감독 명시 승인 성공 → 재승인 리플레이(ALREADY_DECIDED) 차단
    const approved = reviewRedlinePatchProposal(created.nextWorkspace, {
      proposalId: proposal.proposalId, expectedProposalDigest: proposal.proposalDigest,
      actorId: "director-other", actorRole: "director", decision: "approve",
      expectedCutRevision: 4, decidedAtMs: TEST_CLOCK_MS + 3_000, noteKo: "최종 승인",
    });
    expect(approved.ok).toBe(true);
    expect(approved.nextWorkspace.cutRevision).toBe(5);
    expect(reviewRedlinePatchProposal(approved.nextWorkspace, {
      proposalId: proposal.proposalId, expectedProposalDigest: proposal.proposalDigest,
      actorId: "director-other", actorRole: "director", decision: "approve",
      expectedCutRevision: 5, decidedAtMs: TEST_CLOCK_MS + 4_000, noteKo: "리플레이 시도",
    }).errorCode).toBe("ALREADY_DECIDED");
  });
});

describe("2. 6축 24항목 스토리 닥터 · 4막 24블록 · 대본 브레이크다운 상한 방어(P1-1·P1-2)", () => {
  it("6축 24항목 진단과 4막 24블록 카드를 검증하고 대본 길이·줄 수 상한 초과를 차단한다", () => {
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
    expect(report.axisSummaries.every((a) => Number.isFinite(a.averageScore))).toBe(true);
    expect(report.items).toHaveLength(24);
    expect(report.prescriptions.some((rx) => rx.targetCutNumber === 1 && rx.itemId === "de-balloon-brevity")).toBe(true);
    expect(FOUR_ACT_DESIRE_QUESTION_CARDS).toHaveLength(24);
    expect(getDesireQuestionCardsByAct(1)).toHaveLength(6);

    const script = "S#1. 낡은 서점 (비)\n[소품: 고서, 우산] 지안: 이 열쇠가 단서예요.\n도윤: 서류는 못 넘깁니다.";
    const breakdown = extractScriptAssetBreakdown(script, { cutsPerScene: 12, hoursPerWorkday: 8 });
    expect(breakdown.characters.map((c) => c.name)).toEqual(["도윤", "지안"]);
    expect(breakdown.props.map((p) => p.propName)).toEqual(expect.arrayContaining(["고서", "우산", "열쇠", "서류"]));

    // P1-2: 길이 500,000자 / 줄 수 10,000줄 초과 입력 DoS 차단
    expect(() => extractScriptAssetBreakdown("가".repeat(MAX_SCRIPT_TEXT_LENGTH + 1))).toThrow(RangeError);
    expect(() => extractScriptAssetBreakdown("a\n".repeat(MAX_SCRIPT_LINE_COUNT + 1))).toThrow(RangeError);
  });
});

describe("3. 플랫폼 심의 · 지각 그리드 지문 64MP 선행 검증(P0-4) · 결정론적 영수증(P0-5) · 패딩 크롭 교차 탐지(P1-3·P1-8)", () => {
  it("연령등급·라이선스 사전 검수와 전체/4분면/테두리 패딩 유출 교차 탐지 및 64MP 사전 차단을 검증한다", () => {
    const reportAll = runPlatformCompliancePreflight({
      episodeId: "ep-14", targetRating: "all", targetPlatform: "kr-portal-webtoon",
      cuts: [{ cutNumber: 1, dialogueKo: "선혈이 낭자한 복도에서 절단 흔적을 발견한다.", visualDescriptionKo: "직접 유혈" }],
      externalAssets: [{ assetId: "asset-nc", assetNameKo: "비상업 텍스처", licenseKind: "non-commercial", usedInCutNumbers: [1] }],
    });
    expect(reportAll.verdict).toBe("block");
    expect(reportAll.recommendedMinimumRating).toBe("adult");

    // P0-4: 버퍼 전달 전 사전 차원 검증 및 64MP 초과 선행 차단
    expect(validateImageDimensions(100, 100).pixelCount).toBe(10_000);
    expect(() => validateImageDimensions(9_000, 9_000)).toThrow(new RegExp(String(MAX_FINGERPRINT_PIXELS)));
    expect(() => validateImageDimensions(Number.NaN, 32)).toThrow(RangeError);

    const original = makeDistinctPatternRgba(32, 32, 7);
    const registered = computePerceptualGridFingerprint({
      workId: "w-101", episodeId: "ep-14", cutId: "cut-05", ownerNameKo: "스튜디오 서화",
      width: 32, height: 32, rgba: original, registeredAtMs: TEST_CLOCK_MS,
    });
    expect(computeHexHammingDistance(registered.full.aHashHex, registered.full.aHashHex)).toBe(0);

    // P0-5: 동일 증거 반복 호출 시 타임스탬프 바인딩 SHA-256 결정론적 일치
    const fullA = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 32, suspectHeight: 32, suspectRgba: original,
      suspectUrl: "https://leak.example/full", suspectPlatformKo: "불법 미러", collectorId: "bot-1", capturedAtMs: TEST_CLOCK_MS + 60_000,
    });
    const fullB = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 32, suspectHeight: 32, suspectRgba: original,
      suspectUrl: "https://leak.example/full", suspectPlatformKo: "불법 미러", collectorId: "bot-1", capturedAtMs: TEST_CLOCK_MS + 60_000,
    });
    expect(fullA.matched).toBe(true);
    expect(fullA.matchMode).toBe("exact-or-recompressed-full");
    expect(fullA.evidenceReceipt?.timestampBindingSha256).toBe(fullB.evidenceReceipt?.timestampBindingSha256);

    // 우상단 4분면 크롭 유출 탐지
    const cropCheck = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 16, suspectHeight: 16,
      suspectRgba: sliceRegionRgba(original, 32, 16, 0, 16, 16),
      suspectUrl: "https://leak.example/crop-tr", suspectPlatformKo: "크롭 채널", collectorId: "bot-1", capturedAtMs: TEST_CLOCK_MS + 90_000,
    });
    expect(cropCheck.matched).toBe(true);
    expect(cropCheck.matchedRegion).toBe("topRight");

    // P1-8: 원본을 테두리 패딩 프레임 중앙에 넣은 우회 유출 교차 탐지
    const padded = embedInsideBorderPaddingRgba(original, 32, 32);
    const paddedCheck = compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: padded.width, suspectHeight: padded.height, suspectRgba: padded.rgba,
      suspectUrl: "https://leak.example/padded", suspectPlatformKo: "테두리 패딩 채널", collectorId: "bot-1", capturedAtMs: TEST_CLOCK_MS + 95_000,
    });
    expect(paddedCheck.matched).toBe(true);
    expect(paddedCheck.matchedSuspectRegion).toBe("center");
    expect(paddedCheck.matchedRegion).toBe("full");

    // 무관 이미지 비매칭
    expect(compareAndCollectLeakEvidence({
      registeredRecords: [registered], suspectWidth: 32, suspectHeight: 32, suspectRgba: makeUnrelatedInvertedRgba(32, 32),
      suspectUrl: "https://safe.example/other", suspectPlatformKo: "타 작품", collectorId: "bot-1", capturedAtMs: TEST_CLOCK_MS + 99_000,
    }).matched).toBe(false);
  });
});

describe("4. 굿즈 칼선 XML 이스케이프(P1-4)·BigInt 견적(P1-5·P1-6)·한손 매크로 뱅크 격리(P1-7)", () => {
  it("300 DPI CutContour SVG·XML 이스케이프·BigInt KRW 견적·한손 매크로 뱅크별 격리 수정을 검증한다", () => {
    expect(escapeXmlAttr('a"b\'c<d>&')).toBe("a&quot;b&#39;c&lt;d&gt;&amp;");
    expect(escapeXmlText("<script>&</script>")).toBe("&lt;script&gt;&amp;&lt;/script&gt;");

    const validSprite = makeCharacterAlphaSprite(900, 900, 0.22);
    const sticker = compileMerchDiecutPackage({ productKind: "diecut-sticker", widthPx: 900, heightPx: 900, rgba: validSprite, sourceDpi: 300, cutOffsetMm: 2.5, bleedMm: 3 });
    expect(sticker.ok).toBe(true);
    expect(sticker.printReady).toBe(true);
    expect(sticker.cutContourSvg).toContain("<title>");
    expect(sticker.cutContourSvg).toContain('id="CutContour"');
    expect(compileMerchDiecutPackage({ productKind: "diecut-sticker", widthPx: 9_000, heightPx: 9_000, rgba: new Uint8ClampedArray(64), sourceDpi: 300 }).errorCode).toBe("INVALID_INPUT");

    expect(composeCinematographyRecipe(CINEMATOGRAPHY_PRESETS[0].params).summaryKo).toContain("로우앵글");
    expect(resolveExpressiveMotionPreset("망설이며 다가가는")?.motionId).toBe("hesitant-approach");

    // P1-5 & P1-6: BigInt 검증 정수 KRW 및 3단계 마일스톤 합계 불변식(경계 컷 수 포함)
    for (const cutCount of [1, 7, 60, 500]) {
      const q = calculateOutsourceQuoteKrw({ cutCount, stageKind: "full-finishing", turnaroundDays: 2, revisionRounds: 5, commercialRightsScope: "full-ip-buyout" });
      expect(q.ok).toBe(true);
      expect(Number.isSafeInteger(q.totalIncVatKrw)).toBe(true);
      expect(q.milestones.reduce((s, m) => s + m.amountKrw, 0)).toBe(q.totalIncVatKrw);
    }
    expect(calculateOutsourceQuoteKrw({ cutCount: Number.NaN, stageKind: "lineart", turnaroundDays: 5, revisionRounds: 2 }).ok).toBe(false);

    // P1-7: 두 뱅크를 합친 배열에서 sfx-onomatopoeia의 KeyQ만 수정해도 dialogue-balloon의 KeyQ는 불변 유지
    const combinedBindings = [...ONE_HAND_KOREAN_MACRO_PROFILES["dialogue-balloon"], ...ONE_HAND_KOREAN_MACRO_PROFILES["sfx-onomatopoeia"]];
    const updated = customizeOneHandMacroKey(combinedBindings, "sfx-onomatopoeia", "KeyQ", "천둥 울림", "우르릉!!");
    expect(resolveOneHandMacroKeystroke("sfx-onomatopoeia", "KeyQ", undefined, updated)?.insertText).toBe("우르릉!!");
    expect(resolveOneHandMacroKeystroke("dialogue-balloon", "KeyQ", undefined, updated)?.insertText).toBe(ONE_HAND_KOREAN_MACRO_PROFILES["dialogue-balloon"][0].insertText);
    expect(resolveOneHandMacroKeystroke("dialogue-balloon", "KeyE", { ctrlKey: true })).toBeNull();
  });
});

describe("5. StudioProductionSafetyAndMerchPanel WAI-ARIA · forced-colors · alert/status · aria-describedby(P2)", () => {
  it("4탭 키보드 이동/수정키 무시·forced-colors·motion-reduce·alert 분기·aria-describedby·nowProvider를 검증한다", () => {
    render(<StudioProductionSafetyAndMerchPanel nowProvider={() => TEST_CLOCK_MS} />);
    const tabs = screen.getAllByRole("tab");
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    expect(tabs).toHaveLength(4);
    expect(panels).toHaveLength(4);

    // P2-1 & P2-2: 선택 탭 forced-colors + motion-reduce:duration-0 클래스 확인
    expect(tabs[0].className).toContain("forced-colors:bg-[Highlight]");
    expect(tabs[0].className).toContain("motion-reduce:duration-0");
    expect(tabs[0].className).toContain("motion-safe:enabled:active:scale-[0.98]");

    // 수정키 무시 + 방향키/Home/End 포커스 이동
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", altKey: true });
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", metaKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[3]);
    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(document.activeElement).toBe(tabs[0]);

    // P2-3: 충돌 차단 시 role="alert" 전환, 일반 승인 시 role="status" 복귀
    fireEvent.click(screen.getByRole("button", { name: /타 작업자 덮어쓰기 차단 시뮬레이션/u }));
    expect(screen.getByRole("alert").textContent).toContain("안전 스냅샷으로 분기");

    fireEvent.click(screen.getByRole("button", { name: "레드라인 수정 시안 제안" }));
    expect(screen.getByRole("status").textContent).toContain("원본 컷은 변경되지 않습니다");
    fireEvent.click(screen.getByRole("button", { name: "감독 명시 승인" }));
    expect(screen.getByText(/원본 컷 r3 · 제안 1건/u)).toBeTruthy();

    // P2-4: 견적 입력 필드 aria-describedby 힌트 연결 확인
    fireEvent.click(tabs[3]);
    const cutInput = screen.getByLabelText(/컷 수/u);
    const hintId = cutInput.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId ?? "")?.textContent).toContain("1~500컷");
  });
});

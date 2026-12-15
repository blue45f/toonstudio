// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  MAX_EXEMPT_MOOD_DELTA_E,
  StudioDagTimelineAndCutPatchPanel,
  addReviewPinThread,
  appendSurgicalRegionPatch,
  auditEpisodePaletteConsistency,
  buildProductionHashDag,
  buildSingleArt2dRigManifest,
  canonicalSerialize,
  computeCiede2000Lab,
  computeOklchDeltaE00,
  constantTimeEqualHex,
  createDirectorApprovalGate,
  createOfficialCharacterPalette,
  createSampleCharacterRigAndPalette,
  createSampleMulticutStageInput,
  createSampleProductionTimeline,
  createStageSplitCompare,
  createSurgicalPatchStack,
  evaluateExportEligibility,
  exportVerticalCutsToOtioJson,
  hasUnsafePathOrTraversal,
  issueEphemeralReviewLink,
  oklchToCieLab,
  planIncrementalDagRebuild,
  planMulticutStagePasses,
  resolveReviewPinThread,
  rollbackSurgicalPatch,
  sha256Hex,
  srgbToOklch,
  transitionDirectorApprovalGate,
  verifyEphemeralReviewLink,
  verifySurgicalPatchStackIntegrity,
  type ReviewLinkScope,
  type ReviewLinkVerificationResult,
  type StageSnapshotVersion,
} from "./index";

const HARDENING_SECRET = [
  "toonstudio",
  "hardening",
  "audit",
  "hmac",
  "secret",
  "thirty-two-bytes-ok",
].join("-");

afterEach(() => {
  cleanup();
});

describe("P0-1 · 클라이언트 서명 비밀키 미주입 Fail-Closed & 키 회전 · 실시계 만료", () => {
  it("signingSecret 미주입 기본 렌더에서는 링크 발급·핀 작성·총감독 승인을 모두 role=alert로 차단한다", () => {
    render(<StudioDagTimelineAndCutPatchPanel initialTab="pin-review" />);
    fireEvent.click(screen.getByRole("button", { name: "총감독 승인 링크" }));
    expect(screen.getByRole("alert").textContent).toContain("Fail-Closed 차단");
    fireEvent.click(screen.getByRole("button", { name: "총감독 최종 승인" }));
    expect(screen.getByRole("alert").textContent).toContain("Fail-Closed 차단");
    expect(screen.getByTestId("director-gate-badge").textContent).toContain("출고 차단");
  });

  it("P1-6: 동일 입력 재발급 시 매번 고유한 128비트 CSPRNG jti를 생성하고 워터마크 Bidi/제어문자를 제거한다", () => {
    const baseMs = 1_780_000_000_000;
    const req = {
      episodeId: "ep-01",
      cutIds: ["cut-01", "cut-02"],
      viewerId: "pd-01",
      viewerDisplayName: "담당\u202E위조\u0007PD",
      scope: "pin-comment" as const,
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: HARDENING_SECRET,
    };
    const first = issueEphemeralReviewLink(req);
    const second = issueEphemeralReviewLink(req);
    expect(first.ok && second.ok).toBe(true);
    expect(first.jti).toMatch(/^[0-9a-f]{32}$/);
    expect(first.jti).not.toBe(second.jti);
    expect(first.token).not.toBe(second.token);
    expect(first.watermarkText).not.toContain("\u202E");
    expect(first.watermarkText).not.toContain("\u0007");
    // 32바이트 미만 약한 비밀키 및 2100년 초과 타임스탬프 차단
    expect(issueEphemeralReviewLink({ ...req, signingSecret: "short-16-byte-key" }).ok).toBe(false);
    expect(issueEphemeralReviewLink({ ...req, issuedAtMs: 9e15 }).ok).toBe(false);
    expect(issueEphemeralReviewLink({ ...req, noTrainWatermark: null as unknown as boolean }).ok).toBe(false);
  });
});

describe("P1-1 ~ P1-5 · 게이트 바인딩 · WeakSet 위조 차단 · 핀 권한 · 필수 폐기 목록", () => {
  it("P1-1/P1-2/P1-3/P1-4/P1-5 적대적 공격 시나리오를 전부 Fail-Closed 차단한다", () => {
    const baseMs = 1_780_000_000_000;
    const revoked = new Set<string>();

    // P1-5: revokedLinkIds 누락(non-Set) 및 런타임 잘못된 requiredScope 차단
    const dirLink = issueEphemeralReviewLink({
      episodeId: "ep-01",
      cutIds: ["cut-02"],
      viewerId: "dir-01",
      viewerDisplayName: "총감독",
      scope: "director-approve",
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: HARDENING_SECRET,
    });
    expect(
      verifyEphemeralReviewLink(
        dirLink.token,
        HARDENING_SECRET,
        baseMs + 1000,
        "view-only",
        undefined as unknown as ReadonlySet<string>,
      ).errorCode,
    ).toBe("REVOCATION_STORE_REQUIRED");
    expect(
      verifyEphemeralReviewLink(
        dirLink.token,
        HARDENING_SECRET,
        baseMs + 1000,
        "super-admin" as ReviewLinkScope,
        revoked,
      ).errorCode,
    ).toBe("INVALID_SCOPE");

    // P1-3: 위조된 평범한 verification 객체 리터럴 차단
    const forgedCapability: ReviewLinkVerificationResult = {
      ok: true,
      errorCode: null,
      message: "forged",
      payload: dirLink.payload,
    };
    expect(
      addReviewPinThread(
        [],
        { cutId: "cut-02", x: 0.5, y: 0.5, category: "color", body: "위조 핀", createdAtMs: baseMs + 5000 },
        forgedCapability,
      ).ok,
    ).toBe(false);

    // P1-4: 다른 컷 토큰 또는 타 작성자 pin-comment 토큰으로 blocking pin 해결 시도 차단
    const dirVerify = verifyEphemeralReviewLink(dirLink.token, HARDENING_SECRET, baseMs + 2000, "director-approve", revoked);
    const addedBlocking = addReviewPinThread(
      [],
      { cutId: "cut-02", x: 0.5, y: 0.5, category: "anatomy", body: "손가락 필수 수정", isBlocking: true, createdAtMs: baseMs + 2000 },
      dirVerify,
    );
    expect(addedBlocking.ok).toBe(true);

    const otherUserLink = issueEphemeralReviewLink({
      episodeId: "ep-01",
      cutIds: ["cut-02"],
      viewerId: "assist-99",
      viewerDisplayName: "어시스턴트",
      scope: "pin-comment",
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: HARDENING_SECRET,
    });
    const otherUserVerify = verifyEphemeralReviewLink(otherUserLink.token, HARDENING_SECRET, baseMs + 3000, "pin-comment", revoked);
    expect(resolveReviewPinThread(addedBlocking.threads, addedBlocking.threads[0].pinId, otherUserVerify).ok).toBe(false);

    const otherCutLink = issueEphemeralReviewLink({
      episodeId: "ep-01",
      cutIds: ["cut-99"],
      viewerId: "dir-01",
      viewerDisplayName: "총감독",
      scope: "director-approve",
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: HARDENING_SECRET,
    });
    const otherCutVerify = verifyEphemeralReviewLink(otherCutLink.token, HARDENING_SECRET, baseMs + 3000, "director-approve", revoked);
    expect(resolveReviewPinThread(addedBlocking.threads, addedBlocking.threads[0].pinId, otherCutVerify).ok).toBe(false);

    // P1-1: NaN / 음수 / 비정수 blocking pin 차단
    const badGate = createDirectorApprovalGate({ episodeId: "ep-01", cutId: "cut-02", containsAiDraft: false, openBlockingPinCount: Number.NaN });
    expect(badGate.status).toBe("export-blocked");
    const gate = createDirectorApprovalGate({ episodeId: "ep-01", cutId: "cut-02", containsAiDraft: false, openBlockingPinCount: 0 });
    const checksum = sha256Hex("asset");
    expect(
      transitionDirectorApprovalGate(gate, {
        action: "approve-release",
        verification: dirVerify,
        currentChecksumSha256: checksum,
        openBlockingPinCount: Number.NaN,
        note: "NaN 우회 시도",
        atMs: baseMs + 4000,
      }).ok,
    ).toBe(false);
    expect(evaluateExportEligibility(gate, checksum, Number.NaN).allowed).toBe(false);

    // P1-2: 다른 에피소드 토큰·만료 후 atMs·빈 기대 체크섬 splitCompare 차단
    const otherEpLink = issueEphemeralReviewLink({
      episodeId: "ep-99",
      cutIds: ["cut-02"],
      viewerId: "dir-01",
      viewerDisplayName: "총감독",
      scope: "director-approve",
      issuedAtMs: baseMs,
      ttlMinutes: 60,
      signingSecret: HARDENING_SECRET,
    });
    const otherEpVerify = verifyEphemeralReviewLink(otherEpLink.token, HARDENING_SECRET, baseMs + 4000, "director-approve", revoked);
    expect(
      transitionDirectorApprovalGate(gate, {
        action: "approve-release",
        verification: otherEpVerify,
        currentChecksumSha256: checksum,
        openBlockingPinCount: 0,
        note: "타 에피소드 우회",
        atMs: baseMs + 4000,
      }).ok,
    ).toBe(false);

    expect(
      transitionDirectorApprovalGate(gate, {
        action: "approve-release",
        verification: dirVerify,
        currentChecksumSha256: checksum,
        openBlockingPinCount: 0,
        note: "만료 후 시각",
        atMs: baseMs + 90 * 60_000,
      }).ok,
    ).toBe(false);

    const beforeV: StageSnapshotVersion = { stage: "bg3d-layout", revisionLabel: "이전", checksumSha256: sha256Hex("b"), generatedBy: "human", summaryNote: "b" };
    const afterV: StageSnapshotVersion = { stage: "line-color", revisionLabel: "이후", checksumSha256: checksum, generatedBy: "ai-assisted", summaryNote: "a" };
    const emptyExpectedSplit = createStageSplitCompare("cut-02", beforeV, afterV, 0.5, { beforeSha256: "" });
    expect(emptyExpectedSplit.checksumExpectedMatched).toBe(false);
    expect(
      transitionDirectorApprovalGate(gate, {
        action: "approve-release",
        verification: dirVerify,
        currentChecksumSha256: checksum,
        openBlockingPinCount: 0,
        splitCompare: emptyExpectedSplit,
        note: "미일치 스플릿 승인 시도",
        atMs: baseMs + 5000,
      }).ok,
    ).toBe(false);
  });
});

describe("P1-7 · 3D 패치 append-only 이벤트 로그 부활/삭제 변조 차단 + P2 전수", () => {
  it("롤백된 패치를 active로 되돌리거나 삭제하면 이벤트 로그 재생 검증에서 즉시 적발된다", () => {
    const plan = planMulticutStagePasses(createSampleMulticutStageInput()).plan;
    if (!plan) throw new Error("plan expected");

    const add1 = appendSurgicalRegionPatch(createSurgicalPatchStack(plan), plan, {
      patchId: "p-hand-1",
      cutId: "cut-02",
      regionKind: "hand",
      targetMaskId: 201,
      normalizedBox: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 },
      featherPx: 8,
      promptInstruction: "손 수정",
      preserveDepthLock: true,
      preserveNormalLock: true,
      noTrainRequired: true,
    });
    const rolled = rollbackSurgicalPatch(add1.stack);
    expect(verifySurgicalPatchStackIntegrity(rolled.stack, plan).ok).toBe(true);

    // P1-7 공격: 롤백된 패치를 몰래 active로 되돌리고 activeHeadHash까지 재조작
    const resurrected = {
      ...rolled.stack,
      entries: rolled.stack.entries.map((e) => ({ ...e, status: "active" as const })),
      activeHeadHash: add1.stack.activeHeadHash,
      activeCount: 1,
      rolledBackCount: 0,
    };
    expect(verifySurgicalPatchStackIntegrity(resurrected, plan).ok).toBe(false);

    // P2 공격들: __proto__ cutId, 비정수 maskId, 영역-마스크 불일치, 중복 patchId, 경로 이탈, 위조 BOM
    expect(
      appendSurgicalRegionPatch(add1.stack, plan, {
        cutId: "__proto__",
        regionKind: "hand",
        targetMaskId: 201,
        normalizedBox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        featherPx: 4,
        promptInstruction: "x",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
      }).ok,
    ).toBe(false);
    expect(
      appendSurgicalRegionPatch(add1.stack, plan, {
        cutId: "cut-02",
        regionKind: "lighting",
        targetMaskId: 201, // 201은 hand 마스크!
        normalizedBox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        featherPx: 4,
        promptInstruction: "불일치",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
      }).ok,
    ).toBe(false);
    expect(
      appendSurgicalRegionPatch(add1.stack, plan, {
        patchId: "p-hand-1",
        cutId: "cut-02",
        regionKind: "hand",
        targetMaskId: 201,
        normalizedBox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        featherPx: 4,
        promptInstruction: "중복 ID",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
      }).errors.some((e) => e.code === "DUPLICATE_PATCH_ID"),
    ).toBe(true);
    expect(
      appendSurgicalRegionPatch(add1.stack, plan, {
        cutId: "cut-02",
        regionKind: "hand",
        targetMaskId: 201,
        normalizedBox: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        featherPx: 4,
        promptInstruction: "다른 컷 경로",
        preserveDepthLock: true,
        preserveNormalLock: true,
        noTrainRequired: true,
        outputAssetPath: "patches/cut-01/steal.png",
      }).errors.some((e) => e.code === "PATH_TRAVERSAL_BLOCKED"),
    ).toBe(true);

    const badBom = planMulticutStagePasses({
      ...createSampleMulticutStageInput(),
      modularPartsBom: [{ partId: "p1", label: "불법", authorOrigin: "scraped-ai" as "human-authored-clean", licenseTag: "cc0" }],
    });
    expect(badBom.errors.some((e) => e.code === "INVALID_BOM_PROVENANCE")).toBe(true);
  });
});

describe("P1-8 · DAG/OTIO P2 · 색과학 CIEDE2000 · Rig/Palette P2 · 직렬화/경로 · P1-9 UI", () => {
  it("P1-8 미선언 updatedPayloads, 프로토타입 키, 전역 공정 역전, OTIO 분수 fps/큐 겹침/외부 스킴을 차단한다", () => {
    const sample = createSampleProductionTimeline();
    const dag = buildProductionHashDag(sample.nodes);
    expect(planIncrementalDagRebuild(dag, ["constructor"]).ok).toBe(false);
    expect(
      planIncrementalDagRebuild(dag, ["cut-01:bg3d-layout"], {
        "cut-01:bg3d-layout": { revision: 2 },
        "cut-02:bg3d-layout": { revision: 99 },
      }).ok,
    ).toBe(false);

    // 전역 공정 역전(타 컷의 lettering-export가 script-beat에 선행) + null noTrain 차단
    const crossStageReg = buildProductionHashDag([
      { nodeId: "a-end", cutId: "cut-01", stage: "lettering-export", label: "end", dependsOn: [], payload: {} },
      { nodeId: "b-start", cutId: "cut-02", stage: "script-beat", label: "start", dependsOn: ["a-end"], payload: {} },
    ]);
    expect(crossStageReg.errors.some((e) => e.code === "STAGE_ORDER_REGRESSION")).toBe(true);
    expect(
      buildProductionHashDag([
        { nodeId: "n1", cutId: "cut-01", stage: "script-beat", label: "x", dependsOn: [], payload: {}, noTrainRequired: null as unknown as boolean },
      ]).errors.some((e) => e.code === "NO_TRAIN_POLICY_REQUIRED"),
    ).toBe(true);

    // OTIO 분수 fps, 극대 duration, 큐 겹침, 외부 https 스킴 차단
    expect(exportVerticalCutsToOtioJson({ episodeTitle: "ep", fps: 23.976, cuts: sample.cuts }).ok).toBe(false);
    expect(exportVerticalCutsToOtioJson({ episodeTitle: "ep", fps: 24, cuts: [{ ...sample.cuts[0], durationSeconds: 1e12 }] }).ok).toBe(false);
    expect(exportVerticalCutsToOtioJson({ episodeTitle: "ep", fps: 24, cuts: [{ ...sample.cuts[0], mediaUri: "https://evil.example/a.png" }] }).ok).toBe(false);
    expect(
      exportVerticalCutsToOtioJson({
        episodeTitle: "ep",
        fps: 24,
        cuts: [{
          ...sample.cuts[0],
          durationSeconds: 2,
          dialogueCues: [
            { lineId: "l1", speaker: "A", text: "1", offsetSeconds: 0.5, durationSeconds: 1.0 },
            { lineId: "l2", speaker: "B", text: "2", offsetSeconds: 1.0, durationSeconds: 0.8 },
          ],
        }],
      }).ok,
    ).toBe(false);
  });

  it("색과학(Sharma 2005 CIEDE2000 · |Δh'|>180° · C=0 회색) · 근접 흑/백 셀 · 예외 ΔE 상한 · Rig 바운딩 피벗을 검증한다", () => {
    // Sharma et al. (2005) 표준 벤치마크 (|Δh'| > 180° 래핑 쌍 포함)
    expect(computeCiede2000Lab({ l: 50, a: 2.6772, b: -79.7751 }, { l: 50, a: 0, b: -82.7485 })).toBeCloseTo(2.0425, 3);
    expect(computeCiede2000Lab({ l: 50, a: 2.5, b: 0 }, { l: 73, a: 25, b: -18 })).toBeCloseTo(27.1492, 3);
    // |Δh'| > 180° 교차 (350° vs 10°) 및 C=0 회색 NaN 방지
    const grayLab = oklchToCieLab(srgbToOklch({ r: 0.5, g: 0.5, b: 0.5 }));
    expect(grayLab.l).toBeGreaterThan(50);
    expect(grayLab.l).toBeLessThan(60);
    expect(Number.isNaN(computeOklchDeltaE00({ l: 0.5, c: 0, h: Number.NaN }, { l: 0.6, c: 0, h: 0 }))).toBe(false);
    expect(computeOklchDeltaE00({ l: 0.6, c: 0.14, h: 350 }, { l: 0.6, c: 0.14, h: 10 })).toBeLessThan(15);

    // 근접 흑/백 팔레트(예외 없이 결과 객체 반환)에서 셀 반전 오탐 없음 확인
    expect(createOfficialCharacterPalette({ characterId: "c1", characterName: "bad", celMode: "2-tone", baseHexByZone: { skin: "not-hex", hair: "#000000", outfit: "#FFFFFF" } }).ok).toBe(false);
    const extremePal = createOfficialCharacterPalette({ characterId: "c2", characterName: "극단명도", celMode: "3-tone", baseHexByZone: { skin: "#FCFCFC", hair: "#050505", outfit: "#2A4D3E" } });
    expect(extremePal.ok).toBe(true);
    if (!extremePal.palette) throw new Error("palette expected");
    const extremeAudit = auditEpisodePaletteConsistency(extremePal.palette, [{
      cutId: "cut-ext",
      cutNumber: 1,
      sceneMood: "day",
      zones: {
        skin: { baseHex: extremePal.palette.zones.skin.ramp.baseHex, shadowHex: extremePal.palette.zones.skin.ramp.shadowHex, highlightHex: extremePal.palette.zones.skin.ramp.highlightHex },
        hair: { baseHex: extremePal.palette.zones.hair.ramp.baseHex, shadowHex: extremePal.palette.zones.hair.ramp.shadowHex, highlightHex: extremePal.palette.zones.hair.ramp.highlightHex },
        outfit: { baseHex: extremePal.palette.zones.outfit.ramp.baseHex, shadowHex: extremePal.palette.zones.outfit.ramp.shadowHex, highlightHex: extremePal.palette.zones.outfit.ramp.highlightHex },
      },
    }]);
    expect(extremeAudit.driftViolationCount).toBe(0);

    // night-exempt라도 MAX_EXEMPT_MOOD_DELTA_E 초과하는 전혀 다른 네온 색상은 차단
    const sample = createSampleCharacterRigAndPalette("2-tone");
    const neonAbuse = auditEpisodePaletteConsistency(sample.palette, [{
      cutId: "cut-abuse",
      cutNumber: 5,
      sceneMood: "night-exempt",
      zones: {
        skin: { baseHex: "#00FF00", shadowHex: "#008800" },
        hair: { baseHex: sample.palette.zones.hair.ramp.baseHex, shadowHex: sample.palette.zones.hair.ramp.shadowHex },
        outfit: { baseHex: sample.palette.zones.outfit.ramp.baseHex, shadowHex: sample.palette.zones.outfit.ramp.shadowHex },
      },
    }]);
    expect(MAX_EXEMPT_MOOD_DELTA_E).toBeGreaterThan(0);
    expect(neonAbuse.findings.some((f) => f.status === "exempt-cap-exceeded")).toBe(true);

    // Rig: sourceArtUri 경로 순회, NaN 캔버스, bounds 밖 피벗 차단
    expect(buildSingleArt2dRigManifest({ ...sample.rigInput, sourceArtUri: "../escape.png" }).errors.some((e) => e.code === "INVALID_SOURCE_URI")).toBe(true);
    expect(buildSingleArt2dRigManifest({ ...sample.rigInput, canvasWidthPx: Number.NaN }).errors.some((e) => e.code === "INVALID_CANVAS_DIMENSIONS")).toBe(true);
    expect(
      buildSingleArt2dRigManifest({
        ...sample.rigInput,
        parts: [{ ...sample.rigInput.parts[0], pivot: { x: 0.05, y: 0.05 } }],
      }).errors.some((e) => e.code === "INVALID_PIVOT_COORDINATES"),
    ).toBe(true);
  });

  it("canonicalSerialize 충돌 방지 · hasUnsafePathOrTraversal(%2e%2e/file:) · P1-9/P2 패널 키보드/누적 DAG를 검증한다", () => {
    const distinctTags = new Set([
      canonicalSerialize(null),
      canonicalSerialize(undefined),
      canonicalSerialize(Number.NaN),
      canonicalSerialize(Number.POSITIVE_INFINITY),
      canonicalSerialize(Number.NEGATIVE_INFINITY),
      canonicalSerialize(-0),
      canonicalSerialize(0),
    ]);
    expect(distinctTags.size).toBe(7);

    expect(hasUnsafePathOrTraversal("%2e%2e/secret")).toBe(true);
    expect(hasUnsafePathOrTraversal("%252e%252e/secret")).toBe(true);
    expect(hasUnsafePathOrTraversal("file:///etc/passwd")).toBe(true);
    expect(hasUnsafePathOrTraversal("javascript:alert(1)")).toBe(true);
    expect(constantTimeEqualHex("aa", "aaaa")).toBe(false);

    // 잘못된 initialTab 폴백 + Alt+ArrowRight 무시 + ArrowDown 이동 + 누적 DAG 재빌드 보존
    render(<StudioDagTimelineAndCutPatchPanel initialTab={"invalid-tab" as never} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].className).toContain("forced-colors:focus-visible:outline-solid");
    expect(tabs[0].className).toContain("forced-colors:bg-[Highlight]");
    expect(tabs[0].className).toContain("motion-reduce:active:scale-100");

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", altKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tabs[0], { key: "ArrowDown" });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");

    // 탭 1 누적 DAG 재빌드: cut-02 수정 후 cut-03 수정 시 해시가 누적 변경됨
    fireEvent.click(tabs[0]);
    fireEvent.click(screen.getByRole("button", { name: "3D 배치 수정·국소 재빌드" }));
    const hashAfterCut2 = screen.getByTestId("dag-root-hash").textContent;
    fireEvent.change(screen.getByLabelText("수정 대상 컷"), { target: { value: "cut-03" } });
    fireEvent.click(screen.getByRole("button", { name: "3D 배치 수정·국소 재빌드" }));
    const hashAfterCut3 = screen.getByTestId("dag-root-hash").textContent;
    expect(hashAfterCut3).not.toBe(hashAfterCut2);
  });
});

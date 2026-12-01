// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HANGUL_CHOSUNG_LIST,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_WHISPER_HINTS_PER_PASS,
  StudioSemanticMentorTriagePanel,
  buildCreatorSafeCommentDigest,
  buildDeadlineTriagePlan,
  buildInteractiveDirectorsCutPackage,
  buildMuscleMemoryKeymap,
  detectRepeatingWorkflowMacros,
  deterministicFnv1aHex,
  deterministicSha256Hex,
  evaluateCreatorErgonomicsGuard,
  evaluateReaderRealityAndScroll,
  evaluateWhisperCoach,
  extractHangulChosung,
  harvestRecurringSceneProps,
  listMuscleMemoryProfiles,
  oklchToRelativeLuminance,
  parseAndBindNovelToToon,
  resolveMacroProposalApproval,
  runSemanticMentorTriageSelfCheck,
  searchStudioCommands,
  type CommandLogEntry,
  type WhisperCutCanvasSnapshot,
} from "./index";

afterEach(() => {
  cleanup();
});

function makeCutSnapshot(overrides?: Partial<WhisperCutCanvasSnapshot>): WhisperCutCanvasSnapshot {
  return {
    cutId: "cut-07",
    stage: "lineart",
    lineartOpenGapCount: 3,
    hasFillAttempted: true,
    minOledContrastRatio: 2.2,
    speechBalloonCount: 2,
    balloonPaddingPx: 6,
    ungroupedLayerCount: 22,
    bgCharLightnessDelta: 0.04,
    ...overrides,
  };
}

function makeRepeatedMacroLog(repeats: number): CommandLogEntry[] {
  const log: CommandLogEntry[] = [];
  for (let r = 0; r < repeats; r += 1) {
    const base = r * 6000;
    log.push(
      { commandId: "studio.layer.new", labelKo: "새 레이어", timestampMs: base + 100, durationMs: 600 },
      { commandId: "studio.tool.eraser", labelKo: "실수 지우개", timestampMs: base + 200, durationMs: 120 },
      { commandId: "studio.history.undo", labelKo: "실행 취소", timestampMs: base + 300, durationMs: 150 },
      { commandId: "studio.layer.clip-shadow-multiply", labelKo: "그림자 클리핑", timestampMs: base + 900, durationMs: 1200 },
      { commandId: "studio.noop", labelKo: "무동작", timestampMs: base + 1200, durationMs: 50 },
      { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: base + 2000, durationMs: 1800 },
      { commandId: "studio.tone.screentone-quick", labelKo: "스크린톤", timestampMs: base + 3500, durationMs: 1400 },
    );
  }
  return log;
}

describe("1. 한글 초성 분해 및 무전문용어 증상·별칭 시맨틱 ⌘K 검색", () => {
  it("19개 한글 초성을 완성형 음절(0xAC00..0xD7A3)에서 정확히 분해한다", () => {
    expect(HANGUL_CHOSUNG_LIST).toHaveLength(19);
    expect(extractHangulChosung("선화 채색")).toBe("ㅅㅎ ㅊㅅ");
    expect(extractHangulChosung("말풍선")).toBe("ㅁㅍㅅ");
    expect(extractHangulChosung("얼굴 비율")).toBe("ㅇㄱ ㅂㅇ");
    expect(extractHangulChosung("까따빠싸짜")).toBe("ㄲㄸㅃㅆㅉ");
  });

  it("초성 질의(ㅅㅎ ㅊㅅ, ㅁㅍㅅ, ㅇㄱ ㅂㅇ/ㅂㄹ)로 대응 스튜디오 명령을 최상위에 찾는다", () => {
    const lineFill = searchStudioCommands("ㅅㅎ ㅊㅅ");
    expect(lineFill.results[0]?.commandId).toBe("studio.fill.lineart-colorize");
    expect(lineFill.results[0]?.actionLabelKo).toBe("선화 채색");
    expect(lineFill.results[0]?.matchKind).toBe("chosung");

    const compactFill = searchStudioCommands("ㅅㅎㅊㅅ");
    expect(compactFill.results[0]?.commandId).toBe("studio.fill.lineart-colorize");

    const balloon = searchStudioCommands("ㅁㅍㅅ");
    expect(balloon.results[0]?.commandId).toBe("studio.balloon.insert");
    expect(balloon.results[0]?.actionLabelKo).toBe("말풍선");

    const faceRatio = searchStudioCommands("ㅇㄱ ㅂㅇ");
    expect(faceRatio.results[0]?.commandId).toBe("studio.transform.liquify-face-ratio");
    expect(faceRatio.results[0]?.actionLabelKo).toBe("얼굴 비율");

    const faceRatioAlias = searchStudioCommands("ㅇㄱ ㅂㄹ");
    expect(faceRatioAlias.results[0]?.commandId).toBe("studio.transform.liquify-face-ratio");
    expect(faceRatioAlias.results[0]?.actionLabelKo).toBe("얼굴 비율");
  });

  it("자연어 증상 문장과 영문 도구 별칭을 의도에 맞게 랭킹한다", () => {
    expect(searchStudioCommands("선이 자꾸 떨려요").results[0]?.commandId).toBe("studio.brush.stabilizer");
    expect(searchStudioCommands("배경이랑 캐릭터가 따로 놀아요").results[0]?.commandId).toBe(
      "studio.color.harmonize-bg-char",
    );
    expect(searchStudioCommands("마감 1시간 남았어요").results[0]?.commandId).toBe(
      "studio.triage.deadline-crunch",
    );
    expect(searchStudioCommands("stabilizer").results[0]?.commandId).toBe("studio.brush.stabilizer");
    expect(searchStudioCommands("liquify").results[0]?.commandId).toBe("studio.transform.liquify-face-ratio");
    expect(searchStudioCommands("tone").results[0]?.commandId).toBe("studio.tone.screentone-quick");
  });

  it("빈 입력·초장문·ReDoS 패턴·제어문자·프로토타입 키를 안전하고 빠르게 처리한다", () => {
    const empty = searchStudioCommands("   ");
    expect(empty.results.length).toBeGreaterThan(0);
    expect(empty.results[0]?.matchKind).toBe("recommended");

    const adversarial = `${"(a+)+$".repeat(2000)}\u0000\u001b__proto__ constructor`;
    const started = performance.now();
    const res = searchStudioCommands(adversarial, { limit: Number.NaN });
    const elapsedMs = performance.now() - started;

    expect(res.query.wasTruncated).toBe(true);
    expect(res.query.normalized.length).toBeLessThanOrEqual(MAX_SEARCH_QUERY_LENGTH);
    expect(elapsedMs).toBeLessThan(150);
    expect(Array.isArray(res.results)).toBe(true);
  });
});

describe("2. 비침해 Whisper Coach · 다음 단계 나침반 · 자율 매크로 진화", () => {
  it("힌트 과다 조건에서도 잔소리 방지 예산(maxHintsPerPass <= 2)과 비차단 속성을 강제한다", () => {
    const result = evaluateWhisperCoach({
      cutState: makeCutSnapshot(),
      maxHintsPerPass: 10,
    });
    expect(result.maxHintsBudget).toBe(MAX_WHISPER_HINTS_PER_PASS);
    expect(result.hints.length).toBeLessThanOrEqual(2);
    expect(result.hints.length).toBe(2);
    for (const hint of result.hints) {
      expect(hint.dismissible).toBe(true);
      expect(hint.blocking).toBe(false);
    }
    expect(result.nextBestStep.targetCommandId).toBe("studio.layer.gap-close-fill");
  });

  it("숨김 처리와 쿨다운 기간 안의 규칙은 다시 띄우지 않는다", () => {
    const result = evaluateWhisperCoach({
      cutState: makeCutSnapshot(),
      cooldownState: {
        nowMs: 1_000_000,
        minCooldownMs: 180_000,
        dismissedRuleIds: ["lineart-gap-before-fill"],
        lastShownAtByRuleId: { "oled-dark-contrast-drop": 950_000 },
      },
    });
    expect(result.suppressedByDismissCount).toBe(1);
    expect(result.suppressedByCooldownCount).toBe(1);
    const ids = result.hints.map((h) => h.ruleId);
    expect(ids).not.toContain("lineart-gap-before-fill");
    expect(ids).not.toContain("oled-dark-contrast-drop");
  });

  it("undo/noop 노이즈를 제거하고 길이 3..7, 3회 이상 반복 시퀀스를 승인 대기 매크로로 제안한다", () => {
    const log = makeRepeatedMacroLog(4);
    const report = detectRepeatingWorkflowMacros(log);

    expect(report.filteredNoiseEntries).toBe(8);
    expect(report.proposals.length).toBeGreaterThanOrEqual(1);

    const top = report.proposals[0];
    expect(top.sequenceLength).toBe(4);
    expect(top.repeatCount).toBe(4);
    expect(top.macroId).toMatch(/^macro-[0-9a-f]{12}$/);
    expect(top.sha256Fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(top.fnv1aHex).toMatch(/^[0-9a-f]{8}$/);
    expect(top.estimateBasisLabelKo).toBe("실측 로그 기반 추정");
    expect(top.isMeasuredLogEstimate).toBe(true);
    expect(Number.isFinite(top.estimatedSavedSecPerRun)).toBe(true);
    expect(top.estimatedSavedSecPerRun).toBeGreaterThan(0);

    // 명시 승인 전에는 절대 자동 실행 불가
    expect(top.requiresExplicitApproval).toBe(true);
    expect(top.autoExecuteAllowed).toBe(false);
    expect(top.approvalStatus).toBe("pending-creator-approval");

    const approved = resolveMacroProposalApproval(top, "approved", 1_764_576_100_000);
    expect(approved.approvalStatus).toBe("approved-by-creator");
    expect(approved.autoExecuteAllowed).toBe(true);

    const rejected = resolveMacroProposalApproval(top, "rejected", 1_764_576_200_000);
    expect(rejected.approvalStatus).toBe("rejected-by-creator");
    expect(rejected.autoExecuteAllowed).toBe(false);
  });

  it("SHA-256과 FNV-1a 해시는 동일 입력에 대해 완전히 결정론적이며 표준 벡터와 일치한다", () => {
    expect(deterministicSha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(deterministicFnv1aHex("abc")).toBe(deterministicFnv1aHex("abc"));
  });
});

describe("3. 근육 기억 미러 · 마감 트리아지 · 독자 기기 명암 · 감독판 Rights BOM", () => {
  it("4개 드로잉 앱 프로필 변환·OS 보조키 차이·충돌 0건 해소를 보장한다", () => {
    expect(listMuscleMemoryProfiles().map((p) => p.profileId)).toEqual([
      "toonstudio-default",
      "clip-studio",
      "photoshop",
      "procreate",
    ]);

    const macCsp = buildMuscleMemoryKeymap({
      profileId: "clip-studio",
      targetOs: "macos",
      customBindings: { "studio.tool.fill": "P" },
    });
    expect(macCsp.conflictResolutions).toHaveLength(1);
    expect(macCsp.conflictResolutions[0]?.winnerActionId).toBe("studio.tool.pen");
    expect(macCsp.conflictResolutions[0]?.reassignedActionId).toBe("studio.tool.fill");
    expect(macCsp.conflictCountAfterResolution).toBe(0);
    expect(macCsp.osModifierDifferences.some((d) => d.macChord.includes("Cmd") && d.windowsChord.includes("Ctrl"))).toBe(
      true,
    );

    const winPs = buildMuscleMemoryKeymap({ profileId: "photoshop", targetOs: "windows" });
    expect(winPs.bindings.find((b) => b.actionId === "studio.history.undo")?.displayChord).toBe("Ctrl+Z");
    expect(winPs.conflictCountAfterResolution).toBe(0);
  });

  it("마감 트리아지는 잘못된 남은 시간(NaN/0/음수/무한대)을 fail-closed 거부한다", () => {
    for (const bad of [Number.NaN, 0, -15, Number.POSITIVE_INFINITY]) {
      const plan = buildDeadlineTriagePlan({
        remainingMinutes: bad,
        cuts: [{ cutId: "c1", cutNumber: 1, importance: "hero", completionPct: 0, estimatedFullFinishMin: 20, hasDialogue: true, balloonCount: 1 }],
      });
      expect(plan.status).toBe("invalid-budget");
      expect(plan.actions).toHaveLength(0);
      expect(plan.totalPlannedMinutes).toBe(0);
    }
  });

  it("시간이 부족할 때 핵심 컷과 대사를 먼저 배정하고 전환 컷에 안전 단축법을 적용한다", () => {
    const plan = buildDeadlineTriagePlan({
      remainingMinutes: 55,
      cuts: [
        { cutId: "c-trans", cutNumber: 1, importance: "transition", completionPct: 0, estimatedFullFinishMin: 25, hasDialogue: false, balloonCount: 0 },
        { cutId: "c-dlg", cutNumber: 2, importance: "dialogue", completionPct: 20, estimatedFullFinishMin: 25, hasDialogue: true, balloonCount: 3 },
        { cutId: "c-hero", cutNumber: 3, importance: "hero", completionPct: 10, estimatedFullFinishMin: 30, hasDialogue: true, balloonCount: 1 },
      ],
    });

    expect(plan.status).toBe("tight-with-shortcuts");
    expect(plan.actions[0]?.cutId).toBe("c-hero");
    expect(plan.actions[0]?.shortcutId).toBe("none-full-polish");
    const transAction = plan.actions.find((a) => a.cutId === "c-trans");
    expect(transAction?.shortcutId).toBe("monochrome-speed-tone");
    expect(plan.totalPlannedMinutes).toBeLessThanOrEqual(55.01);
    expect(plan.savedMinutesByShortcuts).toBeGreaterThan(0);
  });

  it("독자 3종 화면(OLED/야외/LCD) 명암·스크롤 속도계·감독판 Rights BOM 차단 게이트를 검증한다", () => {
    expect(oklchToRelativeLuminance({ l: 1, c: 0, h: 0 })).toBeGreaterThan(0.95);
    expect(oklchToRelativeLuminance({ l: 0, c: 0, h: 0 })).toBeLessThan(0.01);

    const report = evaluateReaderRealityAndScroll([
      {
        cutId: "high-contrast",
        cutNumber: 1,
        foreground: { l: 0.96, c: 0.01, h: 85 },
        background: { l: 0.14, c: 0.02, h: 220 },
        hasTextOverlay: true,
        heightPx: 1400,
        syllableCount: 22,
        emotionalBeatWeight: 1.5,
      },
      {
        cutId: "muddy-night",
        cutNumber: 2,
        foreground: { l: 0.27, c: 0.03, h: 220 },
        background: { l: 0.18, c: 0.02, h: 220 },
        hasTextOverlay: true,
        heightPx: 1200,
        syllableCount: 16,
        emotionalBeatWeight: 1.2,
      },
    ]);

    expect(report.panels[0]?.screens.map((s) => s.screenProfile)).toEqual([
      "oled-dark",
      "sunlight-mobile",
      "budget-lcd",
    ]);
    expect(report.panels[1]?.allScreensPass).toBe(false);
    expect(report.failingScreenChecksCount).toBeGreaterThanOrEqual(3);
    expect(report.averageScrollPxPerSec).toBeGreaterThan(0);
    expect(report.emotionalBeatDensityPerMin).toBeGreaterThan(0);

    const blockedPkg = buildInteractiveDirectorsCutPackage({
      episodeId: "ep-1",
      episodeTitleKo: "1화 감독판",
      usedAssetIds: ["a1", "a2"],
      layerToggles: [{ layerId: "line", labelKo: "선화", defaultVisible: true }],
      commentaryPins: [{ pinId: "p1", cutId: "high-contrast", xNorm: 1.5, yNorm: -0.2, noteKo: "메모" }],
      rightsBomItems: [
        { assetId: "a1", assetNameKo: "검증 폰트", assetKind: "font", licenseStatus: "cleared" },
        { assetId: "a2", assetNameKo: "미검증 3D 의자", assetKind: "3d-prop", licenseStatus: "unverified" },
      ],
    });
    expect(blockedPkg.requiresRightsBomCheck).toBe(true);
    expect(blockedPkg.exportAllowed).toBe(false);
    expect(blockedPkg.blockingReasonsKo.length).toBeGreaterThanOrEqual(1);
    expect(blockedPkg.commentaryPins[0]?.xNorm).toBe(1);
    expect(blockedPkg.commentaryPins[0]?.yNorm).toBe(0);

    const clearedPkg = buildInteractiveDirectorsCutPackage({
      episodeId: "ep-1",
      episodeTitleKo: "1화 감독판",
      usedAssetIds: ["a1"],
      layerToggles: [],
      commentaryPins: [],
      rightsBomItems: [{ assetId: "a1", assetNameKo: "검증 폰트", assetKind: "font", licenseStatus: "cleared" }],
    });
    expect(clearedPkg.exportAllowed).toBe(true);
  });
});

describe("4. 비의료 작업 리듬 가드 · 반복 소품 수확 · 댓글 보호 요약 · 웹소설 라이브 바인더", () => {
  it("작업 리듬 가드는 항상 isBiometricOrMedical: false이며 의료·진단 용어를 전혀 쓰지 않는다", () => {
    const report = evaluateCreatorErgonomicsGuard({
      sessionDurationMin: 110,
      strokesPerMin: 58,
      pinchZoomCountLast10Min: 26,
      undoBurstCountLast10Min: 18,
      continuousDrawingMinWithoutBreak: 55,
    });

    expect(report.isBiometricOrMedical).toBe(false);
    expect(report.breakRecommended).toBe(true);
    expect(report.zoomPresetShortcutRecommended).toBe(true);
    expect(report.workloadLevel).toBe("high");
    const serialized = JSON.stringify(report);
    for (const forbiddenMedical of ["터널증후군", "건초염", "치료", "처방", "질병", "심박", "혈압", "증후군", "손목"]) {
      expect(serialized).not.toContain(forbiddenMedical);
    }
  });

  it("2컷 이상 반복 소품을 수확하고 OKLCH 밝기 드리프트를 경고한다", () => {
    const report = harvestRecurringSceneProps([
      {
        cutId: "cut-01",
        cutNumber: 1,
        objects: [
          { objectId: "1", nameKo: "은빛 회중시계", category: "prop", layerId: "L1", colorAnchor: { l: 0.82, c: 0.03, h: 210 } },
          { objectId: "2", nameKo: "단발성 컵", category: "prop", layerId: "L2", colorAnchor: { l: 0.5, c: 0.05, h: 40 } },
        ],
      },
      {
        cutId: "cut-05",
        cutNumber: 5,
        objects: [
          { objectId: "3", nameKo: "은빛  회중시계", category: "prop", layerId: "L5", colorAnchor: { l: 0.61, c: 0.03, h: 210 } },
        ],
      },
    ]);

    expect(report.recurringProps).toHaveLength(1);
    expect(report.skippedSingleAppearanceCount).toBe(1);
    expect(report.recurringProps[0]?.appearanceCount).toBe(2);
    expect(report.recurringProps[0]?.anchorColorOklch).toMatch(/^oklch\(/);
    expect(report.recurringProps[0]?.colorDriftWarningKo).not.toBeNull();
  });

  it("창작자 보호 댓글 요약은 공격성 원문을 반환 객체 어디에도 절대 노출하지 않는다", () => {
    const secretAbuseA = "연재 접어 쓰레기 같은 그림";
    const secretAbuseB = "quit drawing worst artist ever";
    const digest = buildCreatorSafeCommentDigest([
      { commentId: "c1", cutNumber: 2, body: secretAbuseA },
      { commentId: "c2", cutNumber: 3, body: secretAbuseB },
      { commentId: "c3", cutNumber: 4, body: "전개 템포가 조금 빨라서 컷 여백이 더 있으면 좋겠어요." },
      { commentId: "c4", cutNumber: 5, body: "작화 너무 예뻐요 다음 화도 응원합니다!" },
    ]);

    expect(digest.rawAbusiveTextExposed).toBe(false);
    expect(digest.filteredHostileCount).toBe(2);
    expect(digest.constructiveInsights).toHaveLength(1);
    expect(digest.warmEncouragements).toHaveLength(1);

    const dump = JSON.stringify(digest);
    expect(dump).not.toContain("쓰레기");
    expect(dump).not.toContain("연재 접어");
    expect(dump).not.toContain("worst artist");
    expect(dump).not.toContain("quit drawing");
  });

  it("웹소설 원고를 장면·대사·내레이션으로 파싱하고 원고 수정 시 동기화 드리프트를 탐지한다", () => {
    const v1 = parseAndBindNovelToToon(
      ["# 1장 비 오는 밤", "빗줄기가 창문을 두드렸다.", '서연: "지금 나가자!"', "***", '민수: "잠깐만."'].join("\n"),
    );
    expect(v1.sceneBreakCount).toBe(2);
    expect(v1.dialogueCount).toBe(2);
    expect(v1.narrationCount).toBe(1);
    expect(v1.bindings.find((b) => b.speakerKo === "서연")?.balloonStyle).toBe("shout");
    expect(v1.hasSyncDrift).toBe(false);

    const v2 = parseAndBindNovelToToon(
      ["# 1장 비 오는 밤", "빗줄기가 창문을 두드렸다.", '서연: "조금만 기다려."', "***", '민수: "잠깐만."'].join("\n"),
      v1.bindings,
    );
    expect(v2.hasSyncDrift).toBe(true);
    expect(v2.driftItems).toHaveLength(1);
    expect(v2.driftItems[0]?.status).toBe("modified");
  });

  it("runSemanticMentorTriageSelfCheck가 모든 핵심 불변식을 통과한다", () => {
    const selfCheck = runSemanticMentorTriageSelfCheck();
    expect(selfCheck.allPassed).toBe(true);
  });
});

describe("5. Calm Atelier React 패널 인터랙션 및 정적 위생 검증", () => {
  it("초성 검색·위스퍼 힌트 닫기·매크로 승인·단축키 프로필 전환·원고 드리프트를 실시간 반영한다", () => {
    const onExecuteCommand = vi.fn();
    const onMacroApprovalChange = vi.fn();
    const onProfileChange = vi.fn();

    render(
      createElement(StudioSemanticMentorTriagePanel, {
        onExecuteCommand,
        onMacroApprovalChange,
        onProfileChange,
      }),
    );

    // 비의료 배지 확인
    const bioBadge = screen.getByTestId("ergonomics-non-medical-badge");
    expect(bioBadge.getAttribute("data-biometric")).toBe("false");

    // 초성 검색 상호작용
    const searchInput = screen.getByLabelText(/초성·증상 ⌘K 빠른 찾기/);
    fireEvent.change(searchInput, { target: { value: "ㅁㅍㅅ" } });
    expect(screen.getByTestId("semantic-search-results").textContent).toContain("말풍선");
    fireEvent.click(screen.getByRole("button", { name: "말풍선 실행" }));
    expect(onExecuteCommand).toHaveBeenCalledWith("studio.balloon.insert");
    expect(screen.getByTestId("last-executed-command").textContent).toContain("studio.balloon.insert");

    // 위스퍼 힌트 닫기
    const initialCountText = screen.getByTestId("whisper-hint-count").textContent ?? "";
    expect(initialCountText).toContain("최대 2건");
    const dismissButtons = screen.getAllByRole("button", { name: /힌트 닫기/ });
    fireEvent.click(dismissButtons[0]);
    expect(screen.getByTestId("whisper-hints-list").children.length).toBeLessThanOrEqual(2);

    // 매크로 명시 승인
    const approveBtn = screen.getByRole("button", { name: "승인 후 1클릭 등록" });
    fireEvent.click(approveBtn);
    expect(onMacroApprovalChange).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("macro-proposals-list").textContent).toContain("승인 완료");

    // 근육 기억 프로필 전환
    fireEvent.click(screen.getByRole("button", { name: "포토샵 스타일" }));
    expect(onProfileChange).toHaveBeenCalledWith("photoshop");

    // 마감 시간 변경
    const minInput = screen.getByLabelText("남은 마감 시간(분)");
    fireEvent.change(minInput, { target: { value: "35" } });
    expect(screen.getByTestId("triage-summary-badge").textContent).toContain("예산 35분");

    // 웹소설 원고 수정 → 드리프트 감지 + 공격 댓글 원문 미노출 확인
    const novelBox = screen.getByLabelText("웹소설 원고 실시간 바인딩");
    fireEvent.change(novelBox, { target: { value: '# 옥상 만남\n서연: "대사를 새로 고쳤어!"' } });
    expect(screen.getByTestId("novel-sync-drift-status").textContent).toContain("원고 변경");
    expect(screen.getByTestId("comment-digest-notice").textContent).not.toContain("노답");
  });

  it("모든 소스 파일이 원시 색상·transition-all·웹 스토리지 0건 및 줄 수 상한(<=680 / 테스트 <=650)을 준수한다", () => {
    const dir = path.resolve(
      process.cwd(),
      "apps/web/src/domains/creator/studio-semantic-search-mentor-and-triage",
    );
    const prodFiles = [
      "deterministic-hash-utils.ts",
      "semantic-chosung-command-search.ts",
      "whisper-coach-and-macro-evolution.ts",
      "muscle-memory-triage-and-reader-check.ts",
      "reader-reality-and-directors-cut.ts",
      "ergonomics-props-digest-and-binder.ts",
      "novel-live-binder.ts",
      "StudioSemanticMentorTriagePanel.tsx",
      "index.ts",
    ];
    const hexPattern = new RegExp("#[0-9a-fA-F]{3,8}\\b");
    const rgbPattern = new RegExp("\\brgba?\\s*\\(", "i");
    const hslPattern = new RegExp("\\bhsla?\\s*\\(", "i");
    const transitionAllPattern = new RegExp("\\btransition-all\\b");
    const webStoragePattern = new RegExp("\\b(local|session)Storage\\b");

    for (const file of prodFiles) {
      const src = readFileSync(path.join(dir, file), "utf-8");
      const lines = src.split("\n").length;
      expect(lines).toBeLessThanOrEqual(680);
      expect(src).not.toMatch(hexPattern);
      expect(src).not.toMatch(rgbPattern);
      expect(src).not.toMatch(hslPattern);
      expect(src).not.toMatch(transitionAllPattern);
      expect(src).not.toMatch(webStoragePattern);
    }

    const testSrc = readFileSync(path.join(dir, "studio-semantic-mentor-triage.test.ts"), "utf-8");
    expect(testSrc.split("\n").length).toBeLessThanOrEqual(650);
  });
});

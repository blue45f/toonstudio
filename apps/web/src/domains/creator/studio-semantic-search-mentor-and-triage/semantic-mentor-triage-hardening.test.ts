// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  MAX_MACRO_LOG_ENTRIES,
  MAX_NOVEL_BLOCKS,
  MAX_SEARCH_QUERY_LENGTH,
  buildCreatorSafeCommentDigest,
  buildDeadlineTriagePlan,
  buildInteractiveDirectorsCutPackage,
  buildMuscleMemoryKeymap,
  detectRepeatingWorkflowMacros,
  evaluateCreatorErgonomicsGuard,
  evaluateReaderRealityAndScroll,
  evaluateWhisperCoach,
  harvestRecurringSceneProps,
  isChosungOnlyQuery,
  normalizeChord,
  parseAndBindNovelToToon,
  resolveMacroProposalApproval,
  safeTruncateCodeUnits,
  sanitizeBoundedText,
  searchStudioCommands,
  type CommandLogEntry,
  type CutWorkflowStage,
  type NovelCutBinding,
} from "./index";

describe("P0 회귀: 창작자 보호 댓글 요약 적대 원문 0% 노출 불변식", () => {
  it("P0-1: 욕설·살해위협·초성욕설·공백/제로폭/전각 우회 댓글을 전부 차단하고 원문을 절대 노출하지 않는다", () => {
    const attacks = [
      { commentId: "a1", body: "작화 씨발 좆같네 죽어라" },
      { commentId: "a2", body: "병 신 같은 작화" },
      { commentId: "a3", body: "병\u200B신… 최고" },
      { commentId: "a4", body: "ＴＲＡＳＨ … great" },
      { commentId: "a5", body: "ㅅ.ㅂ ㅂㅅ 같은 연출 최고" },
      { commentId: "ok1", body: "이번 화 연출 정말 감동이에요! 고유문구_RAW_TOKEN_12345" },
      { commentId: "spam1", body: "xyzzy 99999 랜덤 스팸 문구_SPAM_999" },
    ];

    const digest = buildCreatorSafeCommentDigest(attacks);
    expect(digest.rawAbusiveTextExposed).toBe(false);
    expect(digest.filteredHostileCount).toBe(5);
    expect(digest.warmEncouragements).toHaveLength(1);
    expect(digest.constructiveInsights).toHaveLength(0);
    expect(digest.unclassifiedCount).toBe(1);

    const dump = JSON.stringify(digest);
    for (const forbidden of [
      "씨발", "좆", "죽어", "병신", "병 신", "ＴＲＡＳＨ", "ㅅ.ㅂ",
      "고유문구_RAW_TOKEN_12345", "SPAM_999", "xyzzy",
    ]) {
      expect(dump).not.toContain(forbidden);
    }
  });
});

describe("P1 회귀: 매크로 undo/redo · 마감 트리아지 · 웹소설 바인더 · 초성 · Rights BOM", () => {
  it("P1-1: undo로 취소된 명령은 매크로에 포함되지 않으며 redo는 취소 명령을 복원한다", () => {
    const logWithUndo: CommandLogEntry[] = [];
    for (let r = 0; r < 3; r += 1) {
      logWithUndo.push(
        { commandId: "studio.fill.mistake", labelKo: "실수 채색", timestampMs: r * 5000 + 100, durationMs: 500 },
        { commandId: "studio.history.undo", labelKo: "실행 취소", timestampMs: r * 5000 + 200, durationMs: 100 },
        { commandId: "studio.layer.gap-close-fill", labelKo: "틈새 닫기", timestampMs: r * 5000 + 400, durationMs: 900 },
        { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: r * 5000 + 1000, durationMs: 1200 },
        { commandId: "studio.tone.screentone-quick", labelKo: "스크린톤", timestampMs: r * 5000 + 2000, durationMs: 1100 },
      );
    }
    const report = detectRepeatingWorkflowMacros(logWithUndo);
    expect(report.undoneEntriesRemoved).toBe(3);
    expect(report.proposals).toHaveLength(1);
    expect(report.proposals[0]?.steps.map((s) => s.commandId)).toEqual([
      "studio.layer.gap-close-fill",
      "studio.fill.lineart-colorize",
      "studio.tone.screentone-quick",
    ]);

    const logWithRedo: CommandLogEntry[] = [];
    for (let r = 0; r < 3; r += 1) {
      logWithRedo.push(
        { commandId: "cmd.a", labelKo: "A", timestampMs: r * 5000 + 100, durationMs: 500 },
        { commandId: "studio.history.undo", labelKo: "취소", timestampMs: r * 5000 + 200, durationMs: 100 },
        { commandId: "studio.history.redo", labelKo: "다시 실행", timestampMs: r * 5000 + 300, durationMs: 100 },
        { commandId: "cmd.b", labelKo: "B", timestampMs: r * 5000 + 400, durationMs: 500 },
        { commandId: "cmd.c", labelKo: "C", timestampMs: r * 5000 + 500, durationMs: 500 },
      );
    }
    const redoReport = detectRepeatingWorkflowMacros(logWithRedo);
    expect(redoReport.proposals[0]?.steps.map((s) => s.commandId)).toEqual(["cmd.a", "cmd.b", "cmd.c"]);
  });

  it("P1-2 & P1-3: 마감 부족 시 critical-shortfall을 정직하게 보고하고 balloonCount 기반 대사 예치를 보장한다", () => {
    const shortfall = buildDeadlineTriagePlan({
      remainingMinutes: 30,
      cuts: [
        { cutId: "hero-1", cutNumber: 1, importance: "hero", completionPct: 0, estimatedFullFinishMin: 25, hasDialogue: false, balloonCount: 0 },
        { cutId: "dlg-1", cutNumber: 2, importance: "dialogue", completionPct: 0, estimatedFullFinishMin: 40, hasDialogue: true, balloonCount: 3 },
      ],
    });
    expect(shortfall.status).toBe("critical-shortfall");
    expect(shortfall.unfundedMinutes).toBeGreaterThan(0.1);
    expect(shortfall.summaryKo).not.toContain("완주");
    expect(shortfall.savedMinutesByShortcuts).toBeCloseTo(14, 1);
    const dlgAction = shortfall.actions.find((a) => a.cutId === "dlg-1");
    expect(dlgAction?.dialogueLegibilityProtected).toBe(false);

    const reservedPlan = buildDeadlineTriagePlan({
      remainingMinutes: 45,
      cuts: [
        { cutId: "h1", cutNumber: 1, importance: "hero", completionPct: 0, estimatedFullFinishMin: 30, hasDialogue: false, balloonCount: 0 },
        { cutId: "h2", cutNumber: 2, importance: "hero", completionPct: 0, estimatedFullFinishMin: 30, hasDialogue: false, balloonCount: 0 },
        { cutId: "d1", cutNumber: 3, importance: "dialogue", completionPct: 0, estimatedFullFinishMin: 20, hasDialogue: true, balloonCount: 4 },
      ],
    });
    const d1 = reservedPlan.actions.find((a) => a.cutId === "d1");
    expect(reservedPlan.dialogueReserveMinutes).toBeGreaterThanOrEqual(8);
    expect(d1?.dialogueReservedMinutes).toBe(8);
    expect(d1?.allocatedMinutes).toBeGreaterThanOrEqual(8);
  });

  it("P1-4: 인용 포함 서술문·복합 대사 줄의 원문을 손실하지 않고 명시적 화자+단일 따옴표만 대사로 인식한다", () => {
    const text = [
      '그녀가 "가자"라고 말하며 문을 열었다.',
      "그는 '운명'이라는 단어를 떠올렸다.",
      '"안녕." 그가 말했다. "잘 지냈어?"',
      '서연: "지금 출발하자!"',
      '"단독 대사입니다."',
    ].join("\n");
    const res = parseAndBindNovelToToon(text);
    expect(res.bindings[0]?.blockKind).toBe("narration");
    expect(res.bindings[0]?.text).toBe('그녀가 "가자"라고 말하며 문을 열었다.');
    expect(res.bindings[1]?.blockKind).toBe("narration");
    expect(res.bindings[1]?.text).toBe("그는 '운명'이라는 단어를 떠올렸다.");
    expect(res.bindings[2]?.blockKind).toBe("narration");
    expect(res.bindings[2]?.text).toBe('"안녕." 그가 말했다. "잘 지냈어?"');
    expect(res.bindings[3]?.blockKind).toBe("dialogue");
    expect(res.bindings[3]?.speakerKo).toBe("서연");
    expect(res.bindings[3]?.balloonStyle).toBe("shout");
    expect(res.bindings[4]?.blockKind).toBe("dialogue");
    expect(res.bindings[4]?.speakerKo).toBeNull();
  });

  it("P1-5 & P1-6: 500줄 상단 1줄 삽입 시 added 1건만 보고하고 대용량 원고·비문자 prev.text에도 크래시하지 않는다", () => {
    const lines = Array.from({ length: 500 }, (_, i) => `문단 번호 ${i + 1}의 서술입니다.`);
    const v1 = parseAndBindNovelToToon(lines.join("\n"));
    const v2 = parseAndBindNovelToToon(["새 프롤로그 문장입니다.", ...lines].join("\n"), v1.bindings);

    expect(v2.driftItems).toHaveLength(1);
    expect(v2.driftItems[0]?.status).toBe("added");
    expect(v2.cutShiftItems.length).toBeGreaterThan(0);

    const huge = Array.from({ length: 12_000 }, (_, i) => `라인 ${i}`).join("\n");
    const hugeRes = parseAndBindNovelToToon(huge);
    expect(hugeRes.wasTruncated).toBe(true);
    expect(hugeRes.totalBlocks).toBeLessThanOrEqual(MAX_NOVEL_BLOCKS);
    expect(hugeRes.cutCount).toBeGreaterThan(0);

    const corruptPrev = [{ blockIndex: 0, cutId: "cut-001", cutNumber: 1, blockKind: "narration", speakerKo: null, text: 12345, balloonStyle: null, lineHash: "bad" }] as unknown as NovelCutBinding[];
    expect(() => parseAndBindNovelToToon("정상 문장", corruptPrev)).not.toThrow();
  });

  it("P1-7: 완성형 단어(사과·마포·산행 축사)가 초성으로 오매칭되지 않으며 혼합 초성(선화 ㅊㅅ)은 정확 매칭한다", () => {
    expect(searchStudioCommands("사과").results.map((r) => r.commandId)).not.toContain("studio.line.vector-thickness-taper");
    expect(searchStudioCommands("마포").results.map((r) => r.commandId)).not.toContain("studio.balloon.insert");
    expect(searchStudioCommands("산행 축사").results.map((r) => r.commandId)).not.toContain("studio.fill.lineart-colorize");
    expect(searchStudioCommands("선화 ㅊㅅ").results[0]?.commandId).toBe("studio.fill.lineart-colorize");
  });

  it("P1-8: Rights BOM은 usedAssetIds 누락·빈 assetId·중복 레코드 미승인을 모두 fail-closed 차단한다", () => {
    const missingUsed = buildInteractiveDirectorsCutPackage({
      episodeId: "ep-1",
      episodeTitleKo: "1화",
      usedAssetIds: ["font-ok", "brush-missing"],
      layerToggles: [],
      commentaryPins: [],
      rightsBomItems: [{ assetId: "font-ok", assetNameKo: "폰트", assetKind: "font", licenseStatus: "cleared" }],
    });
    expect(missingUsed.exportAllowed).toBe(false);
    expect(missingUsed.coveredUsedAssetCount).toBe(1);

    const emptyAssetId = buildInteractiveDirectorsCutPackage({
      episodeId: "ep-1",
      episodeTitleKo: "1화",
      usedAssetIds: [""],
      layerToggles: [],
      commentaryPins: [],
      rightsBomItems: [{ assetId: "", assetNameKo: "빈ID", assetKind: "font", licenseStatus: "cleared" }],
    });
    expect(emptyAssetId.exportAllowed).toBe(false);

    const duplicateConflict = buildInteractiveDirectorsCutPackage({
      episodeId: "ep-1",
      episodeTitleKo: "1화",
      usedAssetIds: ["font-1"],
      layerToggles: [],
      commentaryPins: [],
      rightsBomItems: [
        { assetId: "font-1", assetNameKo: "폰트", assetKind: "font", licenseStatus: "cleared" },
        { assetId: "font-1", assetNameKo: "폰트(사본)", assetKind: "font", licenseStatus: "unverified" },
      ],
    });
    expect(duplicateConflict.exportAllowed).toBe(false);
  });
});

describe("P2 회귀 1: 시맨틱 검색 · 위스퍼 코치 · 매크로 진화 (P2-1 ~ P2-13)", () => {
  it("P2-1~P2-5: 어미 단독 질의 차단, NFC/유니코드 공백/제로폭 정규화, truncation·UTF-16·구분자 일관성", () => {
    // P2-1
    expect(searchStudioCommands("어요").results).toHaveLength(0);
    expect(searchStudioCommands("싶어요").results).toHaveLength(0);
    expect(searchStudioCommands("니다").results).toHaveLength(0);

    // P2-2: NFD 한글 + U+3000 + 제로폭 문자
    const nfdQuery = `${"선화".normalize("NFD")}\u3000\u200B${"채색".normalize("NFD")}`;
    expect(searchStudioCommands(nfdQuery).results[0]?.commandId).toBe("studio.fill.lineart-colorize");

    // P2-3: 선행 공백 700자 / 끝 공백 절단 모두 wasTruncated === true
    expect(sanitizeBoundedText(`${" ".repeat(700)}ㅅㅎ ㅊㅅ`).wasTruncated).toBe(true);
    expect(sanitizeBoundedText(`${"a".repeat(159)} b`).wasTruncated).toBe(true);

    // P2-4: 서로게이트 페어 UTF-16 코드 유닛 상한
    const emojiRes = sanitizeBoundedText("😀".repeat(100));
    expect(emojiRes.text.length).toBeLessThanOrEqual(MAX_SEARCH_QUERY_LENGTH);
    expect(emojiRes.wasTruncated).toBe(true);

    // P2-5: · / - 구분자 초성 질의 일관성
    expect(isChosungOnlyQuery("ㅅㅎ·ㅊㅅ")).toBe(true);
    expect(isChosungOnlyQuery("ㅅㅎ-ㅊㅅ")).toBe(true);
    expect(searchStudioCommands("ㅅㅎ·ㅊㅅ").results[0]?.commandId).toBe("studio.fill.lineart-colorize");
  });

  it("P2-6~P2-8: 쿨다운 fail-closed(NaN/역행), 0.4 틈새 비노출, 알 수 없는 컷 단계 중립 폴백", () => {
    const cut = {
      cutId: "c1",
      stage: "corrupted-stage" as unknown as CutWorkflowStage,
      lineartOpenGapCount: 0.4,
      hasFillAttempted: true,
      minOledContrastRatio: 2.0,
      speechBalloonCount: 0,
      balloonPaddingPx: 14,
      ungroupedLayerCount: 4,
      bgCharLightnessDelta: 0.3,
    };

    const resRollback = evaluateWhisperCoach({
      cutState: cut,
      cooldownState: { nowMs: 500, lastShownAtByRuleId: { "oled-dark-contrast-drop": 1000 } },
    });
    expect(resRollback.hints.find((h) => h.ruleId === "lineart-gap-before-fill")).toBeUndefined();
    expect(resRollback.hints.find((h) => h.ruleId === "oled-dark-contrast-drop")).toBeUndefined();
    expect(resRollback.suppressedByCooldownCount).toBe(1);
    expect(resRollback.nextBestStep.currentStage).toBe("rough");

    const resNaN = evaluateWhisperCoach({
      cutState: cut,
      cooldownState: { nowMs: Number.NaN, lastShownAtByRuleId: { "oled-dark-contrast-drop": 1000 } },
    });
    expect(resNaN.suppressedByCooldownCount).toBe(1);
  });

  it("P2-9~P2-13: JSON 키 충돌 방지, 배열 부분 포함, 순환 회전 제거, 5000건 상한, 승인 무결성 검증", () => {
    // P2-9: ">>" 포함 commandId 충돌 방지
    const mk = (ids: readonly string[]): CommandLogEntry[] =>
      Array.from({ length: 3 }, (_, r) =>
        ids.map((id, j) => ({ commandId: id, labelKo: id, timestampMs: r * 1000 + j * 100, durationMs: 600 })),
      ).flat();
    const pA = detectRepeatingWorkflowMacros(mk(["a>>b", "c", "d"])).proposals[0];
    const pB = detectRepeatingWorkflowMacros(mk(["a", "b>>c", "d"])).proposals[0];
    expect(pA?.macroId).not.toBe(pB?.macroId);
    expect(pA?.sha256Fingerprint).not.toBe(pB?.sha256Fingerprint);

    // P2-10: 접두어 유사 ID("studio.layer.new" vs "studio.layer.new-folder") 오포함 방지
    const mixedLog: CommandLogEntry[] = [
      ...mk(["cmd.x", "cmd.y", "studio.layer.new-folder", "cmd.z"]),
      ...mk(["cmd.x", "cmd.y", "studio.layer.new"]),
    ];
    const subReport = detectRepeatingWorkflowMacros(mixedLog);
    expect(subReport.proposals.some((p) => p.steps.map((s) => s.commandId).join(",") === "cmd.x,cmd.y,studio.layer.new")).toBe(true);

    // P2-11: 4단계 루프 10회 반복 시 순환 회전(BCDA/CDAB/DABC) 중복 제안 0건
    const loop10 = Array.from({ length: 10 }, (_, r) =>
      ["s.a", "s.b", "s.c", "s.d"].map((id, j) => ({ commandId: id, labelKo: id, timestampMs: r * 1000 + j * 100, durationMs: 500 })),
    ).flat();
    const loopReport = detectRepeatingWorkflowMacros(loop10);
    expect(loopReport.proposals).toHaveLength(1);

    // P2-12: 7000건 로그 상한 5000건 제한
    const bigLog = Array.from({ length: 7000 }, (_, i) => ({
      commandId: `cmd.${i % 3}.${"x".repeat(200)}`,
      labelKo: "작업",
      timestampMs: i * 100,
      durationMs: 400,
    }));
    const bigReport = detectRepeatingWorkflowMacros(bigLog);
    expect(bigReport.analyzedLogEntries).toBe(MAX_MACRO_LOG_ENTRIES);
    expect((bigReport.proposals[0]?.steps[0]?.commandId.length ?? 0)).toBeLessThanOrEqual(128);

    // P2-13: steps 변조 및 NaN timestamp 승인 거부
    expect(pA).toBeDefined();
    if (pA) {
      const tampered = { ...pA, steps: [{ commandId: "evil.delete-all", labelKo: "삭제" }, ...pA.steps.slice(1)] };
      const resTampered = resolveMacroProposalApproval(tampered, "approved", 1_764_576_000_000);
      expect(resTampered.approvalStatus).toBe("rejected-by-creator");
      expect(resTampered.autoExecuteAllowed).toBe(false);
      expect(resTampered.integrityVerified).toBe(false);

      const resBadTime = resolveMacroProposalApproval(pA, "approved", Number.NaN);
      expect(resBadTime.approvalStatus).toBe("rejected-by-creator");
      expect(resBadTime.autoExecuteAllowed).toBe(false);
    }
  });
});

describe("P2 회귀 2: 키맵 · 독자 점검 · 비의료 작업 리듬 · 소품 OKLab ΔE (P2-14 ~ P2-19)", () => {
  it("P2-14~P2-16: normalizeChord 엄격화, 미지 profileId 안전 폴백, 크로스-모듈 단축키 일관성", () => {
    expect(normalizeChord("Control+Z")).toBe("");
    expect(normalizeChord("Mod+f1")).toBe("Mod+F1");
    expect(normalizeChord("Ctrl++")).toBe("Mod++");
    expect(normalizeChord("+")).toBe("+");

    // 알 수 없는 커스텀 보조키는 프로필 기본키로 폴백하고 대소문자 다른 F1 충돌은 0건으로 해소
    const km = buildMuscleMemoryKeymap({
      profileId: "krita",
      targetOs: "windows",
      customBindings: {
        "studio.tool.pen": "Control+Z",
        "studio.tool.fill": "Mod+f1",
        "studio.tool.eyedropper": "Mod+F1",
      },
    });
    expect(km.profileId).toBe("toonstudio-default");
    expect(km.bindings.find((b) => b.actionId === "studio.tool.pen")?.displayChord).toBe("B");
    expect(km.conflictCountAfterResolution).toBe(0);
    expect(km.conflictResolutions.length).toBeGreaterThanOrEqual(1);

    const protoKm = buildMuscleMemoryKeymap({ profileId: "__proto__" });
    expect(protoKm.profileId).toBe("toonstudio-default");

    // 4개 프로필 모두 충돌 0건 및 에르고노믹스 팁이 활성 키맵을 반영
    for (const pid of ["toonstudio-default", "clip-studio", "photoshop", "procreate"] as const) {
      const m = buildMuscleMemoryKeymap({ profileId: pid, targetOs: "windows" });
      expect(m.conflictCountAfterResolution).toBe(0);
    }
    const winCsp = buildMuscleMemoryKeymap({ profileId: "clip-studio", targetOs: "windows" });
    const ergo = evaluateCreatorErgonomicsGuard(
      { sessionDurationMin: 60, strokesPerMin: 50, pinchZoomCountLast10Min: 24, undoBurstCountLast10Min: 18, continuousDrawingMinWithoutBreak: 50 },
      winCsp,
    );
    expect(ergo.suggestions.find((s) => s.suggestionId === "zoom-preset-shortcuts")?.shortcutTipKo).toContain("Ctrl+1");
    expect(ergo.suggestions.find((s) => s.suggestionId === "undo-burst-reset")?.shortcutTipKo).toContain("Shift+H");
  });

  it("P2-17: NaN 명도 클램핑, 0패널 no-data, NaN cutNumber 안전 정렬", () => {
    const emptyReader = evaluateReaderRealityAndScroll([]);
    expect(emptyReader.pacingVerdict).toBe("no-data");

    const nanReader = evaluateReaderRealityAndScroll([
      { cutId: "c1", cutNumber: Number.NaN, foreground: { l: Number.NaN, c: 0.02, h: 90 }, background: { l: 0.2, c: 0.02, h: 200 }, hasTextOverlay: true, heightPx: 1200, syllableCount: 10, emotionalBeatWeight: 1 },
    ]);
    expect(Number.isFinite(nanReader.panels[0]?.screens[0]?.oklchLightnessDelta)).toBe(true);
    expect(nanReader.panels[0]?.cutNumber).toBe(1);

    const nanTriage = buildDeadlineTriagePlan({
      remainingMinutes: 60,
      cuts: [
        { cutId: "a", cutNumber: Number.NaN, importance: "hero", completionPct: 0, estimatedFullFinishMin: 10, hasDialogue: false, balloonCount: 0 },
        { cutId: "b", cutNumber: 2, importance: "hero", completionPct: 0, estimatedFullFinishMin: 10, hasDialogue: false, balloonCount: 0 },
      ],
    });
    expect(nanTriage.actions.every((a) => Number.isFinite(a.cutNumber))).toBe(true);
  });

  it("P2-18 & P2-19: 비유한 작업 지표 데이터 부족 처리, 소품 OKLab ΔE·최저컷 앵커·음수 각도 래핑·NFC·서로게이트 안전 절단", () => {
    const invalidErgo = evaluateCreatorErgonomicsGuard({
      sessionDurationMin: Number.NaN,
      strokesPerMin: -5,
      pinchZoomCountLast10Min: 0,
      undoBurstCountLast10Min: 0,
      continuousDrawingMinWithoutBreak: 0,
    });
    expect(invalidErgo.isBiometricOrMedical).toBe(false);
    expect(invalidErgo.dataComplete).toBe(false);
    expect(invalidErgo.workloadLevel).toBe("insufficient-data");
    expect(invalidErgo.suggestions[0]?.titleKo).toContain("데이터 부족");

    // 같은 L(0.55)에서 빨강(h:-30 → 330)↔파랑(h:240) 색상 변화 탐지 + 최저 cutNumber(2) 기준 앵커 + NFD/NFC 병합
    const propReport = harvestRecurringSceneProps([
      {
        cutId: "cut-09",
        cutNumber: 9,
        objects: [{ objectId: "o2", nameKo: "우산".normalize("NFD"), category: "prop", layerId: "L9", colorAnchor: { l: 0.55, c: 0.16, h: 240 } }],
      },
      {
        cutId: "cut-02",
        cutNumber: 2,
        objects: [{ objectId: "o1", nameKo: "우산".normalize("NFC"), category: "prop", layerId: "L2", colorAnchor: { l: 0.55, c: 0.16, h: -30 } }],
      },
    ]);
    expect(propReport.recurringProps).toHaveLength(1);
    const umbrella = propReport.recurringProps[0];
    expect(umbrella?.anchorColorOklch).toBe("oklch(0.550 0.160 330)");
    expect(umbrella?.maxLightnessDrift).toBe(0);
    expect(umbrella?.maxColorDeltaE).toBeGreaterThan(0.12);
    expect(umbrella?.colorDriftWarningKo).not.toBeNull();

    // 서로게이트 페어 안전 절단(끝 문자가 단독 high surrogate 0xD800..0xDBFF가 되지 않음)
    const truncated = safeTruncateCodeUnits("😀".repeat(25), 5);
    const charBeforeEllipsis = truncated.charCodeAt(truncated.length - 2);
    expect(charBeforeEllipsis >= 0xd800 && charBeforeEllipsis <= 0xdbff).toBe(false);
    expect(truncated).toBe("😀😀…");

    // 신규 회귀 테스트 파일 자체 줄 수 <= 650 확인
    const selfSrc = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/domains/creator/studio-semantic-search-mentor-and-triage/semantic-mentor-triage-hardening.test.ts"),
      "utf-8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(650);
  });
});

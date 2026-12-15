// @vitest-environment jsdom
/// <reference types="node" />

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  GHOST_GUIDE_COPY_BY_TOOL,
  QUICK_START_INTENTS,
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STUDIO_SCALE_CATALOG,
  STUDIO_SCALE_PRESETS,
  VIRTUAL_CREW_PROFILES,
  appendTimeMachineCheckpoint,
  auditPlainKoreanForJargonLeaks,
  composeEffortlessWorkspacePreset,
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  evaluateProgressiveProUnlocks,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  runEffortlessUxAndVirtualCrewSelfCheck,
  scrubTimeMachineSnapshot,
  translateTechnicalActionToPlainKorean,
  type TimeMachineTimeline,
  type VirtualCrewLayerState,
  type VirtualCrewReviewDecision,
} from "./index";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const HARDENING_TEST_SRC = readFileSync(
  resolve(MODULE_DIR, "effortless-ux-security-hardening.test.ts"),
  "utf8",
);

function makeLayer(
  revision: number,
  layerHash: string,
  lightingContrastScore = 54,
): VirtualCrewLayerState {
  return {
    cutId: "ep11-cut-01",
    revision,
    layerHash,
    summaryKo: `스냅샷 r${revision}`,
    metrics: {
      flatFillCoveragePct: 35,
      gapSealedCount: 1,
      lightingContrastScore,
      qcIssueCount: 2,
    },
  };
}

describe("Track-11 Fable 5.2 보안·불변식 24건 회귀 하드닝 테스트", () => {
  // P0-1 & P0-2 & P1-1 & P2-6 & P2-7 & P2-8: Virtual Crew 계약 하드닝
  describe("P0/P1/P2 가상 팀원 상태·해시·결정 가드 하드닝", () => {
    it("P0-1: 제안 생성 이후 캔버스가 바뀌면 stale accept를 차단하고 최신 작업을 보존한다", () => {
      const base = makeLayer(2, "snap-r2");
      const laterWork = makeLayer(3, "snap-r3-drawn-by-creator");
      const task = dispatchVirtualCrewTask({ role: "flat-color-assistant", currentLayerState: base });

      const outcome = resolveVirtualCrewReview(task, "accept", laterWork);
      expect(outcome.appliedToCanvas).toBe(false);
      expect(outcome.rolledBackAppliedChange).toBe(false);
      expect(outcome.resultingLayerState.layerHash).toBe(laterWork.layerHash);
      expect(outcome.updatedTask.status).toBe("ready-for-review");
    });

    it("P0-1: accept 후 후속 작업이 쌓인 상태에서 늦은 revert가 후속 작업을 덮어쓰지 않고 타임머신을 안내한다", () => {
      const base = makeLayer(2, "snap-r2");
      const taskA = dispatchVirtualCrewTask({ role: "flat-color-assistant", currentLayerState: base });
      const acceptedA = resolveVirtualCrewReview(taskA, "accept", base);
      expect(acceptedA.appliedToCanvas).toBe(true);

      const laterCanvas = makeLayer(5, "snap-r5-after-task-b");
      const lateRevert = resolveVirtualCrewReview(acceptedA.updatedTask, "revert", laterCanvas);
      expect(lateRevert.appliedToCanvas).toBe(false);
      expect(lateRevert.rolledBackAppliedChange).toBe(false);
      expect(lateRevert.resultingLayerState.layerHash).toBe(laterCanvas.layerHash);
      expect(lateRevert.updatedTask.status).toBe("accepted");
      expect(lateRevert.feedbackKo).toContain("타임머신");
    });

    it("P0-1: 미적용 제안(pending/ready) 폐기 시 대기 중 작가가 그린 최신 캔버스 작업을 훼손하지 않는다", () => {
      const base = makeLayer(2, "snap-r2");
      const drawnWhilePending = makeLayer(3, "snap-r3-live-strokes");
      const pending = dispatchVirtualCrewTask({
        role: "lighting-director",
        currentLayerState: base,
        initialStatus: "pending-review",
      });

      const discarded = resolveVirtualCrewReview(pending, "revert", drawnWhilePending);
      expect(discarded.appliedToCanvas).toBe(false);
      expect(discarded.rolledBackAppliedChange).toBe(false);
      expect(discarded.updatedTask.status).toBe("reverted");
      expect(discarded.resultingLayerState.layerHash).toBe(drawnWhilePending.layerHash);
    });

    it("P0-1: 직후 해시가 일치하는 accepted 제안 롤백만 rolledBackAppliedChange: true로 원본을 복구한다", () => {
      const base = makeLayer(2, "snap-r2");
      const task = dispatchVirtualCrewTask({ role: "deadline-qc-pd", currentLayerState: base });
      const accepted = resolveVirtualCrewReview(task, "accept", base);
      const rolledBack = resolveVirtualCrewReview(
        accepted.updatedTask,
        "revert",
        accepted.resultingLayerState,
      );

      expect(rolledBack.rolledBackAppliedChange).toBe(true);
      expect(rolledBack.appliedToCanvas).toBe(false);
      expect(rolledBack.updatedTask.status).toBe("reverted");
      expect(rolledBack.resultingLayerState.layerHash).toBe(base.layerHash);
    });

    it("P0-2: accept/revert 외의 알 수 없는 결정 값은 fail-closed 노옵으로 차단한다", () => {
      const base = makeLayer(2, "snap-r2");
      const task = dispatchVirtualCrewTask({ role: "flat-color-assistant", currentLayerState: base });

      const badInputs: readonly unknown[] = ["Revert", "ACCEPT", "reject", "", undefined, null];
      for (const bad of badInputs) {
        const res = resolveVirtualCrewReview(
          task,
          bad as VirtualCrewReviewDecision,
          base,
        );
        expect(res.appliedToCanvas).toBe(false);
        expect(res.rolledBackAppliedChange).toBe(false);
        expect(res.resultingLayerState.layerHash).toBe(base.layerHash);
        expect(res.updatedTask).toBe(task);
      }
    });

    it("P1-1: pending-review·이미 accepted·reverted 제안에 대한 accept를 모두 차단한다", () => {
      const base = makeLayer(2, "snap-r2");
      const pending = dispatchVirtualCrewTask({
        role: "flat-color-assistant",
        currentLayerState: base,
        initialStatus: "pending-review",
      });
      const pendingAccept = resolveVirtualCrewReview(pending, "accept", base);
      expect(pendingAccept.appliedToCanvas).toBe(false);
      expect(pendingAccept.updatedTask.status).toBe("pending-review");

      const ready = dispatchVirtualCrewTask({ role: "flat-color-assistant", currentLayerState: base });
      const firstAccept = resolveVirtualCrewReview(ready, "accept", base, "2026-12-01T10:00:00Z");
      const secondAccept = resolveVirtualCrewReview(
        firstAccept.updatedTask,
        "accept",
        firstAccept.resultingLayerState,
        "2026-12-01T11:00:00Z",
      );
      expect(secondAccept.appliedToCanvas).toBe(false);
      expect(secondAccept.updatedTask.decidedAtIso).toBe("2026-12-01T10:00:00Z");
    });

    it("P2-6/P2-7/P2-8: 조명 99~100점 유지·동일 리비전 고유 taskId/hash·결손 metrics 방어를 보장한다", () => {
      const bright99 = makeLayer(2, "snap-bright99", 99);
      const moodA = dispatchVirtualCrewTask({
        role: "lighting-director",
        currentLayerState: bright99,
        targetMoodKo: "저녁 노을",
      });
      const moodB = dispatchVirtualCrewTask({
        role: "lighting-director",
        currentLayerState: bright99,
        targetMoodKo: "새벽 안개",
      });
      expect(moodA.stagedPreviewSnapshot.metrics.lightingContrastScore).toBe(99);
      expect(moodA.taskId).not.toBe(moodB.taskId);
      expect(moodA.stagedPreviewSnapshot.layerHash).not.toBe(
        moodB.stagedPreviewSnapshot.layerHash,
      );

      // 런타임 결손 metrics / currentLayerState 방어
      const missingMetricsLayer = {
        cutId: "cut-safe",
        revision: 1,
        layerHash: "",
        summaryKo: "",
      } as unknown as VirtualCrewLayerState;
      const safeTask = dispatchVirtualCrewTask({
        role: "flat-color-assistant",
        currentLayerState: missingMetricsLayer,
      });
      expect(Number.isFinite(safeTask.stagedPreviewSnapshot.metrics.flatFillCoveragePct)).toBe(true);
      const safeReview = resolveVirtualCrewReview(
        safeTask,
        "revert",
        undefined as unknown as VirtualCrewLayerState,
      );
      expect(safeReview.appliedToCanvas).toBe(false);
    });
  });

  // P1-2, P1-3, P1-4, P1-9, P2-4, P2-5, P2-11: 타임머신 & 고스트 가이드 하드닝
  describe("P1/P2 타임머신 분기·점프·비유한 방어 & 고스트 가이드 하드닝", () => {
    it("P1-2: 10분 전 점프가 동점([0, 1_200_000])이나 긴 간격에서도 최신 헤드로 튀지 않는다", () => {
      const tieTimeline = createTimeMachineTimeline([
        { id: "c0", timestampMs: 0, labelKo: "시작", actionKind: "sketch", layerRevision: 1, snapshotHash: "h0", canvasPreviewNoteKo: "시작" },
        { id: "c1", timestampMs: 1_200_000, labelKo: "최신", actionKind: "color", layerRevision: 2, snapshotHash: "h1", canvasPreviewNoteKo: "최신" },
      ]);
      const tieRes = scrubTimeMachineSnapshot(tieTimeline, { mode: "jump-10-min-ago" });
      expect(tieRes.selectedIndex).toBe(0);
      expect(tieRes.selectedCheckpoint.id).toBe("c0");

      const head = 3_000_000;
      const gapTimeline = createTimeMachineTimeline([
        { id: "g0", timestampMs: head - 25 * 60_000, labelKo: "25분 전", actionKind: "sketch", layerRevision: 1, snapshotHash: "gh0", canvasPreviewNoteKo: "초안" },
        { id: "g1", timestampMs: head, labelKo: "최신", actionKind: "color", layerRevision: 2, snapshotHash: "gh1", canvasPreviewNoteKo: "최신" },
      ]);
      const gapRes = scrubTimeMachineSnapshot(gapTimeline, { mode: "jump-10-min-ago" });
      expect(gapRes.selectedIndex).toBe(0);
    });

    it("P1-3: appendTimeMachineCheckpoint가 NaN·역행 타임스탬프에도 재정렬하지 않고 끝에 추가한다", () => {
      const base = 1_764_576_000_000;
      const timeline = createTimeMachineTimeline([
        { id: "t0", timestampMs: base - 60_000, labelKo: "초기", actionKind: "sketch", layerRevision: 1, snapshotHash: "s0", canvasPreviewNoteKo: "초기" },
        { id: "t1", timestampMs: base, labelKo: "현재", actionKind: "color", layerRevision: 2, snapshotHash: "s1", canvasPreviewNoteKo: "현재" },
      ]);

      const withNaN = appendTimeMachineCheckpoint(timeline, {
        id: "t2-nan",
        timestampMs: Number.NaN,
        labelKo: "비유한 시계 작업",
        actionKind: "lighting",
        layerRevision: 3,
        snapshotHash: "s2",
        canvasPreviewNoteKo: "시계 오류 복구",
      });
      expect(withNaN.checkpoints[withNaN.checkpoints.length - 1].id).toBe("t2-nan");
      expect(withNaN.activeIndex).toBe(2);
      expect(withNaN.checkpoints[2].timestampMs).toBe(base);

      const withSkew = appendTimeMachineCheckpoint(withNaN, {
        id: "t3-skew",
        timestampMs: base - 500_000,
        labelKo: "역행 시계 작업",
        actionKind: "lettering",
        layerRevision: 4,
        snapshotHash: "s3",
        canvasPreviewNoteKo: "시계 역행 클램프",
      });
      expect(withSkew.checkpoints[3].id).toBe("t3-skew");
      expect(withSkew.activeIndex).toBe(3);
      expect(withSkew.checkpoints[3].timestampMs).toBeGreaterThanOrEqual(base);
    });

    it("P1-4: 과거 시점으로 이동 후 새 작업을 append하고 step-back하면 버려진 미래가 아닌 실제 부모로 돌아간다", () => {
      const timeline = createTimeMachineTimeline([
        { id: "p0", timestampMs: 100_000, labelKo: "초기 구도", actionKind: "sketch", layerRevision: 1, snapshotHash: "p0", canvasPreviewNoteKo: "초기" },
        { id: "p1", timestampMs: 200_000, labelKo: "버린 선화1", actionKind: "sketch", layerRevision: 2, snapshotHash: "p1", canvasPreviewNoteKo: "선화1" },
        { id: "p2", timestampMs: 300_000, labelKo: "버린 선화2", actionKind: "color", layerRevision: 3, snapshotHash: "p2", canvasPreviewNoteKo: "선화2" },
      ]);

      const atRoot = scrubTimeMachineSnapshot(timeline, { mode: "index", index: 0 });
      const branched = appendTimeMachineCheckpoint(atRoot.timeline, {
        id: "p3-branch",
        timestampMs: 400_000,
        labelKo: "새 방향 선화",
        actionKind: "sketch",
        layerRevision: 4,
        snapshotHash: "p3",
        canvasPreviewNoteKo: "분기",
      });
      expect(branched.checkpoints[3].parentId).toBe("p0");

      const stepped = scrubTimeMachineSnapshot(branched, { mode: "step-back" });
      expect(stepped.selectedCheckpoint.id).toBe("p0");
      expect(stepped.timeline.checkpoints).toHaveLength(4);
    });

    it("P2-5: 역직렬화된 손상 activeIndex(NaN/소수)와 빈 checkpoints에서도 안전하게 복구한다", () => {
      const base = createTimeMachineTimeline([
        { id: "a0", timestampMs: 1000, labelKo: "1", actionKind: "sketch", layerRevision: 1, snapshotHash: "h0", canvasPreviewNoteKo: "1" },
        { id: "a1", timestampMs: 2000, labelKo: "2", actionKind: "color", layerRevision: 2, snapshotHash: "h1", canvasPreviewNoteKo: "2" },
      ]);
      const corruptedIndex = { ...base, activeIndex: Number.NaN } as TimeMachineTimeline;
      const stepRes = scrubTimeMachineSnapshot(corruptedIndex, { mode: "step-back" });
      expect(stepRes.selectedIndex).toBe(0);

      const emptyCorrupted = {
        checkpoints: [],
        activeIndex: 0,
        headIndex: 0,
        nonDestructiveBranching: true,
      } as TimeMachineTimeline;
      const emptyRes = scrubTimeMachineSnapshot(emptyCorrupted, { mode: "step-back" });
      expect(emptyRes.selectedCheckpoint.id).toBe("cp-initial");
    });

    it("P1-9/P2-4/P2-11: 고스트 가이드가 프로토타입 키·비유한 elapsedMs·실제 카탈로그 ID를 정확히 처리한다", () => {
      for (const protoKey of ["constructor", "toString", "__proto__"]) {
        const res = resolveFirstUseGhostGuide({
          toolId: protoKey,
          hasUsedToolBefore: false,
          elapsedMs: 500,
        });
        expect(typeof res.headlineKo).toBe("string");
        expect(res.headlineKo.length).toBeGreaterThan(0);
        expect(typeof res.gestureCueKo).toBe("string");
      }

      for (const badElapsed of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const res = resolveFirstUseGhostGuide({
          toolId: "tool-pen",
          hasUsedToolBefore: false,
          elapsedMs: badElapsed,
        });
        expect(res.visible).toBe(false);
        expect(res.phase).toBe("completed");
        expect(res.remainingMs).toBe(0);
      }

      const catalogToolPen = resolveFirstUseGhostGuide({
        toolId: "tool-pen",
        hasUsedToolBefore: false,
        elapsedMs: 400,
      });
      const catalogGapFill = resolveFirstUseGhostGuide({
        toolId: "tool-gap-fill",
        hasUsedToolBefore: false,
        elapsedMs: 400,
      });
      const catalogTimeMachine = resolveFirstUseGhostGuide({
        toolId: "solo-timemachine",
        hasUsedToolBefore: false,
        elapsedMs: 400,
      });
      expect(catalogToolPen.headlineKo).toContain("선");
      expect(catalogGapFill.headlineKo).toContain("안쪽");
      expect(catalogTimeMachine.headlineKo).toContain("슬라이더");
    });
  });

  // P1-5, P1-6, P1-7, P1-8, P1-10, P2-1, P2-2, P2-3, P2-9, P2-10, P2-12
  describe("P1/P2 한글 조회·전문 용어 감사·예산·단축키·불변성 하드닝", () => {
    it("P1-5/P1-6: NFC 한글 조회가 정확히 동작하고 단문자·일반어 오탐을 차단한다", () => {
      const koHit = translateTechnicalActionToPlainKorean("어두운 컷 노이즈 걷어내기");
      expect(koHit.matched).toBe(true);
      expect(koHit.entry?.id).toBe("denoise-dark-cut");

      const twoTone = translateTechnicalActionToPlainKorean("2단 명암");
      expect(twoTone.matched).toBe(false);

      for (const shortOrGeneric of ["a", "e", "d", "color"]) {
        expect(translateTechnicalActionToPlainKorean(shortOrGeneric).matched).toBe(false);
      }

      expect(translateTechnicalActionToPlainKorean("color gamut clip").matched).toBe(true);
    });

    it("P1-7/P1-8: 전문 용어 감사기가 복수형·단독 약어·구분자 변형·전각을 탐지하고 원본 오프셋을 반환한다", () => {
      const variants = [
        "Shaders 적용",
        "UUIDs 확인",
        "CMYK 변환",
        "SDF 필터",
        "CRDT 병합",
        "DPI 설정",
        "Bezier 곡선",
        "OKLCH 값",
        "AO 그림자",
        "LUT 적용",
        "OPFS 동기화",
        "TAC 제한",
        "Alpha-Lock 사용",
        "AlphaLock 사용",
        "Gaussian  Blur 효과",
        "anti aliasing 적용",
        "ＣＵＤＡ 가속",
      ];
      for (const sample of variants) {
        const report = auditPlainKoreanForJargonLeaks(sample);
        expect(report.clean).toBe(false);
        expect(report.leakedCount).toBeGreaterThanOrEqual(1);
      }

      const koreanPrefix = "어두운 Shader";
      const offsetReport = auditPlainKoreanForJargonLeaks(koreanPrefix);
      expect(offsetReport.clean).toBe(false);
      expect(offsetReport.findings[0].index).toBe(4);
      expect(koreanPrefix.slice(offsetReport.findings[0].index)).toBe("Shader");

      const emojiPrefix = "🎨 Shader";
      const emojiReport = auditPlainKoreanForJargonLeaks(emojiPrefix);
      expect(emojiReport.findings[0].index).toBe(3);
      expect(emojiPrefix.slice(emojiReport.findings[0].index)).toBe("Shader");
    });

    it("P1-10/P2-1/P2-2/P2-3: 단축키 고유성·집중 모드 규모 도구 보존·우선순위 유지·비동어반복 캔버스 계산을 검증한다", () => {
      const smallColor = composeEffortlessWorkspacePreset({
        scalePreset: "small-studio",
        intent: "color-lineart-fast",
      });
      const shortcuts = smallColor.visibleControls.map((c) => c.shortcut);
      expect(new Set(shortcuts).size).toBe(shortcuts.length);
      expect(
        smallColor.visibleControls.find((c) => c.id === "studio-style-sheet")?.shortcut,
      ).toBe("Y");

      // P2-1: 팀 프리셋에서 focusMode: true 시 scaleControl이 사라지지 않고 collapsedProTools에 보존
      const cpFocus = composeEffortlessWorkspacePreset({
        scalePreset: "enterprise-cp",
        intent: "deadline-export-check",
        focusMode: true,
      });
      expect(cpFocus.collapsedProTools.some((t) => t.id === "cp-rights-gate")).toBe(true);

      // P2-2: 좁은 화면(<768px)에서 priority-5(tool-export-pack)가 priority-6 scaleControl에 밀리지 않음
      const duoMobile = composeEffortlessWorkspacePreset({
        scalePreset: "writer-artist-duo",
        intent: "deadline-export-check",
        viewportWidthPx: 375,
      });
      expect(duoMobile.visibleControls.some((t) => t.id === "tool-export-pack")).toBe(true);
      expect(duoMobile.collapsedProTools.some((t) => t.id === "duo-script-pin")).toBe(true);

      // P2-3: 실제 계산값 반영 (태블릿 900px = 82.3%, 데스크톱 1440px = 83.5%)
      const cpTablet = composeEffortlessWorkspacePreset({
        scalePreset: "enterprise-cp",
        intent: "deadline-export-check",
        viewportWidthPx: 900,
      });
      expect(cpTablet.canvasVisibleAreaPct).toBe(82.3);
      expect(cpTablet.meetsCanvasBudget).toBe(true);
    });

    it("P2-9/P2-10/P2-12: 재귀 deepFreeze·미해금 99% 상한·확장 자가 점검 및 테스트 줄 수(<=650)를 검증한다", () => {
      // P2-9: 중첩 카탈로그 불변성 검증
      expect(Object.isFrozen(STUDIO_SCALE_CATALOG["small-studio"].scaleControl)).toBe(true);
      expect(Object.isFrozen(QUICK_START_INTENT_CATALOG["draw-first-cut"].coreTools[0])).toBe(true);
      expect(Object.isFrozen(RADIAL_QUICK_RING_CATALOG.lineart.actions[0])).toBe(true);
      expect(Object.isFrozen(VIRTUAL_CREW_PROFILES["flat-color-assistant"])).toBe(true);
      expect(Object.isFrozen(GHOST_GUIDE_COPY_BY_TOOL["tool-pen"])).toBe(true);
      expect(() => {
        (RADIAL_QUICK_RING_CATALOG.lineart.actions[0] as { plainLabelKo: string }).plainLabelKo =
          "mutated";
      }).toThrow(TypeError);

      // P2-10: 미해금 상태에서 progressPct는 최대 99%로 제한
      const lockedHighShortcut = evaluateProgressiveProUnlocks({
        sessionWeek: 1,
        shortcutUseCount: 100,
        layerCountPeak: 2,
        completedCutCount: 2,
        printExportAttemptCount: 0,
      });
      const macroProposal = lockedHighShortcut.proposals.find((p) => p.id === "shortcut-macros");
      expect(macroProposal?.unlocked).toBe(false);
      expect(macroProposal?.progressPct).toBe(99);

      const lockedPrint = evaluateProgressiveProUnlocks({
        sessionWeek: 1,
        shortcutUseCount: 2,
        layerCountPeak: 2,
        completedCutCount: 2,
        printExportAttemptCount: 1,
      });
      const printProposal = lockedPrint.proposals.find((p) => p.id === "print-cmyk-preflight");
      expect(printProposal?.unlocked).toBe(false);
      expect(printProposal?.progressPct).toBe(99);

      // P2-12: 확장 자가 점검 및 파일 크기 확인
      const selfCheck = runEffortlessUxAndVirtualCrewSelfCheck();
      expect(selfCheck.ok).toBe(true);
      expect(selfCheck.checks.every((c) => c.passed)).toBe(true);

      for (const scalePreset of STUDIO_SCALE_PRESETS) {
        for (const intent of QUICK_START_INTENTS) {
          const p = composeEffortlessWorkspacePreset({ scalePreset, intent });
          const sc = p.visibleControls.map((c) => c.shortcut);
          expect(new Set(sc).size).toBe(sc.length);
        }
      }

      expect(HARDENING_TEST_SRC.split("\n").length).toBeLessThanOrEqual(650);
    });
  });
});

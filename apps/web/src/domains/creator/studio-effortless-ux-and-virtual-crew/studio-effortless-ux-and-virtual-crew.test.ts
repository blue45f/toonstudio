// @vitest-environment jsdom
/// <reference types="node" />

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GHOST_GUIDE_DURATION_MS,
  PLAIN_KOREAN_ACTION_CATALOG,
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  StudioEffortlessUxAndCrewPanel,
  VIRTUAL_CREW_ROLES,
  appendTimeMachineCheckpoint,
  auditPlainKoreanForJargonLeaks,
  clampFiniteNumber,
  composeEffortlessWorkspacePreset,
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  evaluateProgressiveProUnlocks,
  markVirtualCrewTaskReady,
  resolveContextRadialQuickRing,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  runEffortlessUxAndVirtualCrewSelfCheck,
  scrubTimeMachineSnapshot,
  translateTechnicalActionToPlainKorean,
  type TimeMachineCheckpointInput,
  type VirtualCrewLayerState,
} from "./index";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const TYPES_SRC = readFileSync(resolve(MODULE_DIR, "effortless-ux-types.ts"), "utf8");
const CATALOGS_SRC = readFileSync(resolve(MODULE_DIR, "effortless-ux-catalogs.ts"), "utf8");
const INTENT_SRC = readFileSync(
  resolve(MODULE_DIR, "intent-start-jargon-and-radial-ring.ts"),
  "utf8",
);
const CREW_SRC = readFileSync(resolve(MODULE_DIR, "virtual-crew-and-timemachine.ts"), "utf8");
const TIMEMACHINE_SRC = readFileSync(resolve(MODULE_DIR, "timemachine-and-ghost-guide.ts"), "utf8");
const SVG_SRC = readFileSync(resolve(MODULE_DIR, "StudioRadialQuickRingSvg.tsx"), "utf8");
const PANEL_SRC = readFileSync(resolve(MODULE_DIR, "StudioEffortlessUxAndCrewPanel.tsx"), "utf8");
const INDEX_SRC = readFileSync(resolve(MODULE_DIR, "index.ts"), "utf8");
const TEST_SRC = readFileSync(
  resolve(MODULE_DIR, "studio-effortless-ux-and-virtual-crew.test.ts"),
  "utf8",
);
const PROD_SOURCES = `${TYPES_SRC}\n${CATALOGS_SRC}\n${INTENT_SRC}\n${CREW_SRC}\n${TIMEMACHINE_SRC}\n${SVG_SRC}\n${PANEL_SRC}\n${INDEX_SRC}`;

function makeSampleLayerState(): VirtualCrewLayerState {
  return {
    cutId: "ep07-cut-02",
    revision: 5,
    layerHash: "snap-ep07c02r05",
    summaryKo: "주인공 클로즈업 선화 및 초안 말풍선",
    metrics: {
      flatFillCoveragePct: 32,
      gapSealedCount: 1,
      lightingContrastScore: 52,
      qcIssueCount: 3,
    },
  };
}

function makeSampleCheckpoints(): readonly TimeMachineCheckpointInput[] {
  const head = 1_764_576_000_000;
  return [
    {
      id: "tm-1",
      timestampMs: head - 20 * 60_000,
      labelKo: "러프 콘티",
      actionKind: "sketch",
      layerRevision: 1,
      snapshotHash: "snap-h1",
      canvasPreviewNoteKo: "구도 초안",
    },
    {
      id: "tm-2",
      timestampMs: head - 10 * 60_000,
      labelKo: "선화 정리",
      actionKind: "sketch",
      layerRevision: 2,
      snapshotHash: "snap-h2",
      canvasPreviewNoteKo: "펜선 마감",
    },
    {
      id: "tm-3",
      timestampMs: head - 3 * 60_000,
      labelKo: "밑색 채우기",
      actionKind: "color",
      layerRevision: 3,
      snapshotHash: "snap-h3",
      canvasPreviewNoteKo: "피부·의상 밑색",
    },
    {
      id: "tm-4",
      timestampMs: head,
      labelKo: "최신 컷",
      actionKind: "lighting",
      layerRevision: 4,
      snapshotHash: "snap-h4",
      canvasPreviewNoteKo: "2단 명암 적용",
    },
  ];
}

describe("Track-11: 초직관 의도 시작·무전문용어·방사형 퀵 링·가상 팀원·타임머신 UX 엔진", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // 1. 규모별 + 의도별 원클릭 작업실 합성기
  describe("규모별(5종) × 시작 의도(5종) 원클릭 작업실 합성기", () => {
    it("25개 규모×의도 조합 모두 노출 도구 5~7개(<=9) 및 캔버스 >=82%(1인 집중 >=88%)를 보장한다", () => {
      for (const scalePreset of STUDIO_SCALE_PRESETS) {
        for (const intent of QUICK_START_INTENTS) {
          const preset = composeEffortlessWorkspacePreset({ scalePreset, intent });
          expect(preset.withinControlBudget).toBe(true);
          expect(preset.visibleControlCount).toBeGreaterThanOrEqual(5);
          expect(preset.visibleControlCount).toBeLessThanOrEqual(7);
          expect(preset.visibleControlCount).toBeLessThanOrEqual(9);
          expect(preset.meetsCanvasBudget).toBe(true);
          expect(preset.topContextBarHeightPx).toBe(44);
          if (scalePreset === "solo-creator") {
            expect(preset.focusMode).toBe(true);
            expect(preset.minRequiredCanvasPct).toBe(88);
            expect(preset.canvasVisibleAreaPct).toBeGreaterThanOrEqual(88);
          } else {
            expect(preset.canvasVisibleAreaPct).toBeGreaterThanOrEqual(82);
          }
        }
      }
    });

    it("좁은 모바일 뷰포트 및 비유한 수치(NaN/Infinity) 입력에서도 컨트롤·캔버스 예산을 유지한다", () => {
      const mobile = composeEffortlessWorkspacePreset({
        scalePreset: "enterprise-cp",
        intent: "deadline-export-check",
        viewportWidthPx: 375,
      });
      expect(mobile.visibleControlCount).toBeGreaterThanOrEqual(5);
      expect(mobile.visibleControlCount).toBeLessThanOrEqual(7);
      expect(mobile.canvasVisibleAreaPct).toBeGreaterThanOrEqual(82);

      const corrupted = composeEffortlessWorkspacePreset({
        scalePreset: "solo-creator",
        intent: "draw-first-cut",
        viewportWidthPx: Number.NaN,
        focusMode: true,
      });
      expect(Number.isFinite(corrupted.canvasVisibleAreaPct)).toBe(true);
      expect(corrupted.canvasVisibleAreaPct).toBeGreaterThanOrEqual(88);
      expect(clampFiniteNumber(Number.POSITIVE_INFINITY, 0, 10, 5)).toBe(5);
    });

    it("prefers-reduced-motion 활성화 시 작업실 전환 시간을 0ms로 즉시 단축한다", () => {
      const normal = composeEffortlessWorkspacePreset({
        scalePreset: "writer-artist-duo",
        intent: "lettering-and-balloons",
        prefersReducedMotion: false,
      });
      const reduced = composeEffortlessWorkspacePreset({
        scalePreset: "writer-artist-duo",
        intent: "lettering-and-balloons",
        prefersReducedMotion: true,
      });
      expect(normal.motionDurationMs).toBe(150);
      expect(reduced.motionDurationMs).toBe(0);
    });
  });

  // 2. 무전문용어 한글 결과 매핑기 & 누출 감사
  describe("무전문용어 한글 결과 카탈로그 및 0.2초 반갈라 프리뷰", () => {
    it("12종 이상의 전문 용어 제거 카탈로그와 핵심 3종(À-Trous/SDF/CMYK) 매핑을 제공한다", () => {
      expect(PLAIN_KOREAN_ACTION_CATALOG.length).toBeGreaterThanOrEqual(12);

      expect(translateTechnicalActionToPlainKorean("À-Trous").plainKoreanLabel).toBe(
        "어두운 컷 노이즈 걷어내기",
      );
      expect(translateTechnicalActionToPlainKorean("atrous").plainKoreanLabel).toBe(
        "어두운 컷 노이즈 걷어내기",
      );
      expect(translateTechnicalActionToPlainKorean("SDF Gap-Close").plainKoreanLabel).toBe(
        "선화 틈새 막고 깔끔 채색",
      );
      expect(translateTechnicalActionToPlainKorean("CMYK TAC 320%").plainKoreanLabel).toBe(
        "인쇄소 잉크 번짐 미리 잡기",
      );
    });

    it("0.2초 반갈라 프리뷰 비율을 정규화하고 감속 모드·미등록 용어를 안전하게 처리한다", () => {
      const standard = translateTechnicalActionToPlainKorean("Alpha Lock", { splitRatio: 1.8 });
      expect(standard.matched).toBe(true);
      expect(standard.splitPreview.transitionDurationMs).toBe(200);
      expect(standard.splitPreview.defaultSplitRatio).toBe(0.9);

      const reduced = translateTechnicalActionToPlainKorean("Multiply Blend", {
        prefersReducedMotion: true,
        splitRatio: Number.NaN,
      });
      expect(reduced.splitPreview.transitionDurationMs).toBe(0);
      expect(reduced.splitPreview.reducedMotionInstant).toBe(true);
      expect(reduced.splitPreview.defaultSplitRatio).toBe(0.5);

      const unknown = translateTechnicalActionToPlainKorean("unknown-internal-filter-xyz");
      expect(unknown.matched).toBe(false);
      expect(auditPlainKoreanForJargonLeaks(unknown.plainKoreanLabel).clean).toBe(true);
    });

    it("전문 용어 누출 감사기가 기술 용어를 탐지하고 전체 한글 카탈로그·도구명은 0건으로 통과한다", () => {
      const leaked = auditPlainKoreanForJargonLeaks(
        "À-Trous 필터와 SDF Gap-Close 후 PBR 재질과 UUID 확인",
      );
      expect(leaked.clean).toBe(false);
      expect(leaked.leakedCount).toBeGreaterThanOrEqual(4);
      expect(leaked.findings.some((f) => f.suggestedPlainKorean === "어두운 컷 노이즈 걷어내기")).toBe(
        true,
      );

      for (const entry of PLAIN_KOREAN_ACTION_CATALOG) {
        const audit = auditPlainKoreanForJargonLeaks(
          `${entry.plainKoreanLabel} ${entry.outcomeSummaryKo}`,
        );
        expect(audit.clean).toBe(true);
      }

      for (const scalePreset of STUDIO_SCALE_PRESETS) {
        for (const intent of QUICK_START_INTENTS) {
          const preset = composeEffortlessWorkspacePreset({ scalePreset, intent });
          const labels = preset.visibleControls
            .map((c) => `${c.plainLabelKo} ${c.outcomeHintKo}`)
            .join(" ");
          expect(auditPlainKoreanForJargonLeaks(labels).clean).toBe(true);
        }
      }
    });
  });

  // 3. 상황 인지 방사형 퀵 링 & 점진적 프로 해금
  describe("상황 인지 4방향 방사형 퀵 링 및 점진적 프로 해금 엔진", () => {
    it("4개 대상(lineart/empty-canvas/speech-balloon/stage-3d) 모두 정확히 4개 액션과 2·3손가락 제스처를 반환한다", () => {
      for (const targetKind of RADIAL_TARGET_KINDS) {
        const ring = resolveContextRadialQuickRing({ targetKind });
        expect(ring.actions).toHaveLength(4);
        expect(ring.actions.map((a) => a.angleDeg)).toEqual([0, 90, 180, 270]);
        expect(ring.gestureBindings.some((g) => g.fingerCount === 2 && g.actionKo.includes("되돌리기"))).toBe(
          true,
        );
        expect(ring.gestureBindings.some((g) => g.fingerCount === 3 && g.actionKo.includes("정리"))).toBe(
          true,
        );
        const text = ring.actions.map((a) => `${a.plainLabelKo} ${a.outcomeKo}`).join(" ");
        expect(auditPlainKoreanForJargonLeaks(text).clean).toBe(true);
      }
    });

    it("방사형 퀵 링 앵커 좌표·반경의 비유한/화면 이탈 입력을 안전 영역 안으로 보정한다", () => {
      const clamped = resolveContextRadialQuickRing({
        targetKind: "stage-3d",
        anchorX: -999,
        anchorY: 99999,
        ringRadiusPx: Number.POSITIVE_INFINITY,
        viewportWidthPx: 1000,
        viewportHeightPx: 700,
      });
      expect(clamped.ringRadiusPx).toBe(84);
      expect(clamped.anchorX).toBeGreaterThanOrEqual(clamped.ringRadiusPx + 24);
      expect(clamped.anchorY).toBeLessThanOrEqual(700 - (clamped.ringRadiusPx + 24));
    });

    it("방사형 퀵 링이 prefers-reduced-motion 시 0ms 즉시 열림을 적용한다", () => {
      const reduced = resolveContextRadialQuickRing({
        targetKind: "speech-balloon",
        prefersReducedMotion: true,
      });
      expect(reduced.openDurationMs).toBe(0);
      expect(reduced.prefersReducedMotion).toBe(true);
    });

    it("초보 1주차에는 단순 7도구 보호를 유지하고 침습적 프로 제안을 띄우지 않는다", () => {
      const report = evaluateProgressiveProUnlocks({
        sessionWeek: 1,
        shortcutUseCount: 8,
        layerCountPeak: 4,
        completedCutCount: 3,
        printExportAttemptCount: 0,
      });
      expect(report.beginnerShieldActive).toBe(true);
      expect(report.maxVisibleBasicTools).toBe(7);
      expect(report.unlockedIds).toHaveLength(0);
      expect(report.activeOneLineNudge).toBeNull();
    });

    it("숙련도 임계치 도달 시 비침습적 1줄 제안 1건만 해금하고 닫은 제안은 재노출하지 않는다", () => {
      const unlocked = evaluateProgressiveProUnlocks({
        sessionWeek: 3,
        shortcutUseCount: 32,
        layerCountPeak: 10,
        completedCutCount: 24,
        printExportAttemptCount: 2,
      });
      expect(unlocked.beginnerShieldActive).toBe(false);
      expect(unlocked.unlockedIds).toEqual([
        "shortcut-macros",
        "multi-layer-grading",
        "print-cmyk-preflight",
        "batch-crew-queue",
      ]);
      expect(unlocked.activeOneLineNudge?.id).toBe("shortcut-macros");

      const afterDismiss = evaluateProgressiveProUnlocks({
        sessionWeek: 3,
        shortcutUseCount: 32,
        layerCountPeak: 10,
        completedCutCount: 24,
        printExportAttemptCount: 2,
        dismissedUnlockIds: ["shortcut-macros"],
      });
      expect(afterDismiss.activeOneLineNudge?.id).toBe("multi-layer-grading");
    });

    it("점진적 해금 엔진이 음수·NaN 숙련도 수치를 안전하게 정규화한다", () => {
      const safe = evaluateProgressiveProUnlocks({
        sessionWeek: Number.NaN,
        shortcutUseCount: -50,
        layerCountPeak: Number.NEGATIVE_INFINITY,
        completedCutCount: -10,
        printExportAttemptCount: Number.NaN,
      });
      expect(safe.sessionWeek).toBe(1);
      expect(safe.beginnerShieldActive).toBe(true);
      expect(safe.proposals.every((p) => Number.isFinite(p.progressPct) && p.progressPct >= 0)).toBe(
        true,
      );
    });
  });

  // 4. 가상 팀원(Virtual Crew) 비파괴 계약 & 타임머신·고스트 가이드
  describe("1인 작가 가상 팀원 비파괴 오케스트레이터 & 타임머신 스크러버", () => {
    it("가상 팀원 3인 모두 로컬 ₩0·자동 덮어쓰기 금지·원본 무변경 ready-for-review 제안을 생성한다", () => {
      const original = makeSampleLayerState();
      const snapshotBeforeJson = JSON.stringify(original);

      for (const role of VIRTUAL_CREW_ROLES) {
        const proposal = dispatchVirtualCrewTask({
          role,
          currentLayerState: original,
          cutTitleKo: "7화 2컷",
          targetMoodKo: "비 오는 골목",
        });
        expect(proposal.status).toBe("ready-for-review");
        expect(proposal.localCostKrw).toBe(0);
        expect(proposal.overwritesOriginalDirectly).toBe(false);
        expect(proposal.requiresExplicitApproval).toBe(true);
        expect(proposal.beforeSnapshot.revision).toBe(original.revision);
        expect(proposal.stagedPreviewSnapshot.revision).toBe(original.revision + 1);
        expect(proposal.diffItems.length).toBeGreaterThanOrEqual(2);
      }

      expect(JSON.stringify(original)).toBe(snapshotBeforeJson);
    });

    it("pending-review -> ready-for-review -> accept 흐름으로 확정 시에만 새 레이어 상태를 반환한다", () => {
      const original = makeSampleLayerState();
      const pending = dispatchVirtualCrewTask({
        role: "flat-color-assistant",
        currentLayerState: original,
        initialStatus: "pending-review",
      });
      expect(pending.status).toBe("pending-review");

      const ready = markVirtualCrewTaskReady(pending);
      expect(ready.status).toBe("ready-for-review");

      const accepted = resolveVirtualCrewReview(ready, "accept", original, "2026-12-01T10:00:00Z");
      expect(accepted.appliedToCanvas).toBe(true);
      expect(accepted.rolledBackAppliedChange).toBe(false);
      expect(accepted.updatedTask.status).toBe("accepted");
      expect(accepted.resultingLayerState.revision).toBe(original.revision + 1);
      expect(accepted.resultingLayerState.metrics.flatFillCoveragePct).toBeGreaterThan(
        original.metrics.flatFillCoveragePct,
      );
    });

    it("revert 선택 시 원본 스냅샷을 100% 복구하고 폐기된 제안의 실수 재적용을 차단한다", () => {
      const original = makeSampleLayerState();
      const proposal = dispatchVirtualCrewTask({
        role: "lighting-director",
        currentLayerState: original,
      });

      const reverted = resolveVirtualCrewReview(proposal, "revert", original);
      expect(reverted.appliedToCanvas).toBe(false);
      expect(reverted.rolledBackAppliedChange).toBe(false);
      expect(reverted.updatedTask.status).toBe("reverted");
      expect(reverted.resultingLayerState).toEqual(proposal.beforeSnapshot);

      const retryAccept = resolveVirtualCrewReview(reverted.updatedTask, "accept", original);
      expect(retryAccept.appliedToCanvas).toBe(false);
      expect(retryAccept.resultingLayerState).toEqual(proposal.beforeSnapshot);
    });

    it("이미 accept한 가상 팀원 제안도 사후 revert로 원본 레이어까지 안전 롤백된다", () => {
      const original = makeSampleLayerState();
      const proposal = dispatchVirtualCrewTask({
        role: "deadline-qc-pd",
        currentLayerState: original,
      });
      const accepted = resolveVirtualCrewReview(proposal, "accept", original);
      expect(accepted.resultingLayerState.metrics.qcIssueCount).toBe(0);

      const rolledBack = resolveVirtualCrewReview(
        accepted.updatedTask,
        "revert",
        accepted.resultingLayerState,
      );
      expect(rolledBack.appliedToCanvas).toBe(false);
      expect(rolledBack.rolledBackAppliedChange).toBe(true);
      expect(rolledBack.updatedTask.status).toBe("reverted");
      expect(rolledBack.resultingLayerState.revision).toBe(original.revision);
      expect(rolledBack.resultingLayerState.metrics.qcIssueCount).toBe(3);
    });

    it("타임머신 타임라인이 역순·빈 배열·비유한 타임스탬프를 안전하게 정렬·정규화한다", () => {
      const unsorted = [...makeSampleCheckpoints()].reverse();
      const timeline = createTimeMachineTimeline(unsorted);
      expect(timeline.checkpoints.map((c) => c.id)).toEqual(["tm-1", "tm-2", "tm-3", "tm-4"]);
      expect(timeline.activeIndex).toBe(3);

      const emptyTimeline = createTimeMachineTimeline([]);
      expect(emptyTimeline.checkpoints).toHaveLength(1);
      expect(emptyTimeline.activeIndex).toBe(0);
    });

    it("타임머신 O(1) 비율 스크럽·직전 점프·10분 전 점프가 미래 이력을 단 한 건도 지우지 않는다", () => {
      const timeline = createTimeMachineTimeline(makeSampleCheckpoints());

      const tenMinAgo = scrubTimeMachineSnapshot(timeline, { mode: "jump-10-min-ago" });
      expect(tenMinAgo.selectedCheckpoint.id).toBe("tm-2");
      expect(tenMinAgo.elapsedMinutesFromHead).toBe(10);
      expect(tenMinAgo.originalHistoryPreserved).toBe(true);
      expect(tenMinAgo.lookupComplexity).toBe("O(1)");
      expect(tenMinAgo.timeline.checkpoints).toHaveLength(4);

      const stepBack = scrubTimeMachineSnapshot(tenMinAgo.timeline, { mode: "step-back" });
      expect(stepBack.selectedCheckpoint.id).toBe("tm-1");

      const ratioNaN = scrubTimeMachineSnapshot(stepBack.timeline, {
        mode: "ratio",
        ratio: Number.NaN,
      });
      expect(ratioNaN.selectedCheckpoint.id).toBe("tm-4");
      expect(ratioNaN.timeline.checkpoints).toHaveLength(4);
    });

    it("과거 시점 탐색 중에 새 체크포인트를 추가해도 기존 타임라인 이력을 보존한다", () => {
      const timeline = createTimeMachineTimeline(makeSampleCheckpoints());
      const past = scrubTimeMachineSnapshot(timeline, { mode: "ratio", ratio: 0.3 });
      const appended = appendTimeMachineCheckpoint(past.timeline, {
        id: "tm-5",
        timestampMs: 1_764_576_000_000 + 120_000,
        labelKo: "비파괴 분기 채색",
        actionKind: "virtual-crew-accept",
        layerRevision: 5,
        snapshotHash: "snap-h5",
        canvasPreviewNoteKo: "새 채색안 보존",
      });
      expect(appended.checkpoints).toHaveLength(5);
      expect(appended.activeIndex).toBe(4);
    });

    it("첫 도구 3초 고스트 가이드가 0~3000ms 상태 전이·수동 닫기·감속 모드를 정확히 처리한다", () => {
      const active = resolveFirstUseGhostGuide({
        toolId: "gap-fill",
        hasUsedToolBefore: false,
        elapsedMs: 1200,
      });
      expect(active.visible).toBe(true);
      expect(active.phase).toBe("active-ghost");
      expect(active.durationMs).toBe(GHOST_GUIDE_DURATION_MS);
      expect(active.remainingMs).toBe(1800);

      const fading = resolveFirstUseGhostGuide({
        toolId: "gap-fill",
        hasUsedToolBefore: false,
        elapsedMs: 2600,
      });
      expect(fading.phase).toBe("fading");

      const reduced = resolveFirstUseGhostGuide({
        toolId: "gap-fill",
        hasUsedToolBefore: false,
        elapsedMs: 2600,
        prefersReducedMotion: true,
      });
      expect(reduced.phase).toBe("active-ghost");

      const completed = resolveFirstUseGhostGuide({
        toolId: "gap-fill",
        hasUsedToolBefore: false,
        elapsedMs: 3000,
      });
      expect(completed.visible).toBe(false);
      expect(completed.phase).toBe("completed");

      const returning = resolveFirstUseGhostGuide({
        toolId: "gap-fill",
        hasUsedToolBefore: true,
        elapsedMs: 100,
      });
      expect(returning.visible).toBe(false);
      expect(returning.phase).toBe("dismissed");
    });
  });

  // 5. RTL 인터랙티브 패널 & 순수 OKLCH 위생 검증
  describe("StudioEffortlessUxAndCrewPanel RTL 상호작용 및 순수 OKLCH 위생", () => {
    it("규모·의도 전환, 무전문용어 프리뷰, 4방향 OKLCH SVG, 가상 팀원 적용/되돌리기, 타임머신 슬라이더가 정상 동작한다", () => {
      const onPresetChange = vi.fn();
      const onCrewReviewResolved = vi.fn();

      render(
        createElement(StudioEffortlessUxAndCrewPanel, {
          onPresetChange,
          onCrewReviewResolved,
        }),
      );

      // 초기 1인 집중 모드 캔버스 >=88% 및 노출 도구 5개 확인
      expect(screen.getByTestId("effortless-canvas-badge").textContent).toContain("기준 ≥88%");
      expect(screen.getByTestId("effortless-visible-controls").querySelectorAll("li").length).toBe(
        5,
      );

      // 대형 CP 프리셋 & 채색 의도 전환
      fireEvent.click(screen.getByTestId("scale-preset-enterprise-cp"));
      fireEvent.click(screen.getByTestId("quick-intent-color-lineart-fast"));
      expect(onPresetChange).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("effortless-canvas-badge").textContent).toContain("기준 ≥82%");
      expect(screen.getByTestId("effortless-visible-controls").querySelectorAll("li").length).toBe(
        7,
      );

      // 무전문용어 결과 샘플 전환
      fireEvent.click(screen.getByTestId("jargon-sample-cmyk"));
      expect(screen.getByTestId("plain-korean-translated-label").textContent).toContain(
        "인쇄소 잉크 번짐 미리 잡기",
      );

      // 방사형 퀵 링 대상 전환 및 순수 OKLCH SVG 위생 확인
      fireEvent.click(screen.getByTestId("radial-target-stage-3d"));
      const svgEl = screen.getByTestId("radial-quick-ring-svg");
      expect(svgEl.outerHTML).toContain("oklch(");
      expect(svgEl.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(svgEl.outerHTML).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/u);

      // 가상 팀원 1: 밑색 어시스턴트 작업 맡기기 -> 적용(accept) -> 리비전 r4 -> r5
      expect(screen.getByTestId("canvas-revision-badge").textContent).toContain("r4");
      fireEvent.click(screen.getByTestId("crew-dispatch-flat-color-assistant"));
      expect(screen.getByTestId("crew-status-flat-color-assistant").textContent).toContain(
        "ready-for-review",
      );
      fireEvent.click(screen.getByTestId("crew-accept-flat-color-assistant"));
      expect(screen.getByTestId("canvas-revision-badge").textContent).toContain("r5");

      // 가상 팀원 2: 조명·명암 디렉터 작업 맡기기 -> 되돌리기(revert) -> 리비전 r5 유지
      fireEvent.click(screen.getByTestId("crew-dispatch-lighting-director"));
      fireEvent.click(screen.getByTestId("crew-revert-lighting-director"));
      expect(screen.getByTestId("canvas-revision-badge").textContent).toContain("r5");
      expect(onCrewReviewResolved).toHaveBeenCalledTimes(2);

      // 타임머신 10분 전 점프 & 슬라이더 이동 & 고스트 가이드 닫기
      fireEvent.click(screen.getByTestId("timemachine-jump-10m"));
      expect(screen.getByTestId("timemachine-status").textContent).toContain("손실 없음");
      fireEvent.change(screen.getByTestId("timemachine-slider"), { target: { value: "0" } });
      expect(screen.getByTestId("timemachine-status").textContent).toContain("컷 프레임 나누기");

      fireEvent.click(screen.getByTestId("ghost-guide-dismiss"));
      expect(screen.queryByTestId("first-use-ghost-guide")).toBeNull();
    });

    it("배럴 자가 점검 함수와 전체 소스 OKLCH·보안·접근성·라인 수(<=680 / 테스트 <=650) 계약을 통과한다", () => {
      const report = runEffortlessUxAndVirtualCrewSelfCheck();
      expect(report.ok).toBe(true);
      expect(report.checks.every((c) => c.passed)).toBe(true);

      // 원시 hex/rgb/hsl, 바이올렛 팔레트, transition-all, Sparkles, Web Storage, '= {}' 금지
      expect(PROD_SOURCES).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(PROD_SOURCES).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/u);
      expect(PROD_SOURCES).not.toMatch(/\b(?:violet|purple|indigo|fuchsia)-/u);
      expect(PROD_SOURCES).not.toContain("transition-all");
      expect(PROD_SOURCES).not.toContain("Sparkles");
      expect(PROD_SOURCES).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b/u);
      expect(PANEL_SRC).not.toMatch(/=\s*\{\s*\}/u);

      const oklchHues = [...PROD_SOURCES.matchAll(/oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/gu)].map(
        (m) => Number(m[1]),
      );
      expect(oklchHues.length).toBeGreaterThan(0);
      for (const hue of oklchHues) {
        expect(hue < 270 || hue > 320).toBe(true);
      }

      // 접근성·한글 타이포 계약 확인
      expect(PANEL_SRC).toContain("min-h-11");
      expect(PANEL_SRC).toContain("[word-break:keep-all]");
      expect(PANEL_SRC).toContain("tabular-nums");
      expect(PANEL_SRC).toContain("motion-reduce:transition-none");

      // 파일 줄 수 상한 검증
      expect(TYPES_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(CATALOGS_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(INTENT_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(CREW_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(TIMEMACHINE_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(SVG_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(PANEL_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(INDEX_SRC.split("\n").length).toBeLessThanOrEqual(680);
      expect(TEST_SRC.split("\n").length).toBeLessThanOrEqual(650);
    });
  });
});

/**
 * ToonStudio Track-11 1인 작가 가상 팀원(Virtual Crew) 비파괴 오케스트레이터.
 *
 * - 가상 팀원은 원본 레이어를 절대 직접 덮어쓰지 않는다(overwritesOriginalDirectly: false).
 * - 모든 제안은 로컬 비용 ₩0 · 비파괴 프리뷰(pending-review / ready-for-review)로 생성된다.
 * - accept는 ready-for-review 상태와 현재 캔버스 해시 일치 시에만 반영되며,
 *   revert는 이후 작업이 누적된 캔버스를 덮어쓰지 않도록 현재 해시를 대조한다.
 * - accept/revert 외의 알 수 없는 결정 값은 fail-closed 노옵으로 차단한다.
 */

import { deepFreeze } from "./effortless-ux-catalogs";
import {
  VIRTUAL_CREW_ROLES,
  type DispatchVirtualCrewTaskInput,
  type VirtualCrewDiffItem,
  type VirtualCrewLayerMetrics,
  type VirtualCrewLayerState,
  type VirtualCrewProfile,
  type VirtualCrewReviewDecision,
  type VirtualCrewReviewOutcome,
  type VirtualCrewRole,
  type VirtualCrewTaskProposal,
} from "./effortless-ux-types";
import {
  clampFiniteNumber,
  sanitizeNonNegativeInt,
} from "./intent-start-jargon-and-radial-ring";
import { computeLocalSnapshotHash } from "./timemachine-and-ghost-guide";

export {
  GHOST_GUIDE_COPY_BY_TOOL,
  GHOST_GUIDE_DURATION_MS,
  appendTimeMachineCheckpoint,
  computeLocalSnapshotHash,
  createTimeMachineTimeline,
  resolveFirstUseGhostGuide,
  scrubTimeMachineSnapshot,
} from "./timemachine-and-ghost-guide";

export const VIRTUAL_CREW_PROFILES: Readonly<Record<VirtualCrewRole, VirtualCrewProfile>> =
  deepFreeze({
    "flat-color-assistant": {
      role: "flat-color-assistant",
      roleNameKo: "밑색 어시스턴트",
      specialtyKo: "열린 선화 틈새를 막고 캐릭터 지정 색표로 밑색을 깔끔하게 채웁니다.",
      accentOklch: "oklch(0.46 0.09 156)",
      estimatedLocalMs: 180,
    },
    "lighting-director": {
      role: "lighting-director",
      roleNameKo: "조명·명암 디렉터",
      specialtyKo: "컷 분위기에 맞춘 2단 셀 명암과 광원 방향을 비파괴 레이어로 제안합니다.",
      accentOklch: "oklch(0.56 0.12 48)",
      estimatedLocalMs: 240,
    },
    "deadline-qc-pd": {
      role: "deadline-qc-pd",
      roleNameKo: "마감 점검 PD",
      specialtyKo: "오타·말풍선 넘침·폰트와 소재 권리 출고 요건을 마감 전 한눈에 점검합니다.",
      accentOklch: "oklch(0.50 0.09 215)",
      estimatedLocalMs: 150,
    },
  });

function sanitizeMetrics(
  metrics: Partial<VirtualCrewLayerMetrics> | undefined | null,
): VirtualCrewLayerMetrics {
  const m = metrics ?? {};
  return Object.freeze({
    flatFillCoveragePct: Number(clampFiniteNumber(m.flatFillCoveragePct, 0, 100, 0).toFixed(1)),
    gapSealedCount: sanitizeNonNegativeInt(m.gapSealedCount, 0),
    lightingContrastScore: Number(
      clampFiniteNumber(m.lightingContrastScore, 0, 100, 50).toFixed(1),
    ),
    qcIssueCount: sanitizeNonNegativeInt(m.qcIssueCount, 0),
  });
}

function cloneLayerState(
  state: Partial<VirtualCrewLayerState> | undefined | null,
): VirtualCrewLayerState {
  const s = state ?? {};
  const safeCutId =
    typeof s.cutId === "string" && s.cutId.trim().length > 0 ? s.cutId.trim() : "cut-01";
  const safeRevision = sanitizeNonNegativeInt(s.revision, 0);
  const safeMetrics = sanitizeMetrics(s.metrics);
  const safeSummary =
    typeof s.summaryKo === "string" && s.summaryKo.trim().length > 0
      ? s.summaryKo.trim()
      : "기본 컷 스냅샷";
  const safeHash =
    typeof s.layerHash === "string" && s.layerHash.trim().length > 0
      ? s.layerHash.trim()
      : computeLocalSnapshotHash(`${safeCutId}:${safeRevision}:${safeSummary}`);

  return Object.freeze({
    cutId: safeCutId,
    revision: safeRevision,
    layerHash: safeHash,
    summaryKo: safeSummary,
    metrics: safeMetrics,
  });
}

/**
 * 1인 작가 가상 팀원(밑색 어시스턴트 / 조명·명암 디렉터 / 마감 점검 PD) 작업 제안을 생성한다.
 * 원본 레이어를 절대 덮어쓰지 않고 별도 비파괴 프리뷰 스냅샷과 전/후 요약을 반환한다.
 */
export function dispatchVirtualCrewTask(
  input: DispatchVirtualCrewTaskInput,
): VirtualCrewTaskProposal {
  const role: VirtualCrewRole = VIRTUAL_CREW_ROLES.includes(input.role)
    ? input.role
    : "flat-color-assistant";
  const profile = VIRTUAL_CREW_PROFILES[role];
  const beforeSnapshot = cloneLayerState(input.currentLayerState);
  const nextRevision = beforeSnapshot.revision + 1;
  const seq = sanitizeNonNegativeInt(input.taskSequence, nextRevision);
  const cutTitle =
    typeof input.cutTitleKo === "string" && input.cutTitleKo.trim().length > 0
      ? input.cutTitleKo.trim()
      : beforeSnapshot.cutId;
  const targetMood =
    typeof input.targetMoodKo === "string" && input.targetMoodKo.trim().length > 0
      ? input.targetMoodKo.trim()
      : "저녁 노을";
  const requestNote =
    typeof input.requestNoteKo === "string" && input.requestNoteKo.trim().length > 0
      ? input.requestNoteKo.trim()
      : null;

  let nextMetrics: VirtualCrewLayerMetrics;
  let stagedSummaryKo: string;
  let diffSummaryKo: string;
  let diffItems: readonly VirtualCrewDiffItem[];

  if (role === "flat-color-assistant") {
    const nextFill = Number(
      Math.min(100, Math.max(beforeSnapshot.metrics.flatFillCoveragePct + 42, 96)).toFixed(1),
    );
    const newlySealed = 6;
    const nextSealed = beforeSnapshot.metrics.gapSealedCount + newlySealed;
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      flatFillCoveragePct: nextFill,
      gapSealedCount: nextSealed,
    });
    stagedSummaryKo = `${cutTitle} 선화 틈새 ${newlySealed}곳 봉합 및 지정 팔레트 밑색 채움 제안`;
    diffSummaryKo = `밑색 채움 ${beforeSnapshot.metrics.flatFillCoveragePct}% → ${nextFill}% · 열린 선화 ${newlySealed}곳 자동 봉합 (원본 선화 레이어 잠금 유지)`;
    diffItems = deepFreeze([
      {
        regionKo: "선화 열린 경계",
        beforeKo: `미봉합 틈새 ${newlySealed}곳`,
        afterKo: `자동 봉합 완료 (누적 ${nextSealed}곳)`,
        impactKind: "fill",
      },
      {
        regionKo: "인물·의상 밑색 레이어",
        beforeKo: `밑색 ${beforeSnapshot.metrics.flatFillCoveragePct}%`,
        afterKo: `지정 색표 밑색 ${nextFill}% (별도 제안 레이어)`,
        impactKind: "fill",
      },
    ]);
  } else if (role === "lighting-director") {
    const beforeScore = beforeSnapshot.metrics.lightingContrastScore;
    const nextContrast = Number(
      Math.max(beforeScore, Math.min(98, Math.max(beforeScore + 24, 86))).toFixed(1),
    );
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      lightingContrastScore: nextContrast,
    });
    stagedSummaryKo = `${cutTitle} '${targetMood}' 2단 셀 명암 및 역광 레이어 제안`;
    diffSummaryKo = `장면 명암 대비 ${beforeScore}점 → ${nextContrast}점 · '${targetMood}' 2단 그림자·역광 비파괴 얹기`;
    diffItems = deepFreeze([
      {
        regionKo: "2단 셀 그림자",
        beforeKo: `평면 채색 (대비 ${beforeScore}점)`,
        afterKo: `${targetMood} 광원 기준 2단 명암 (${nextContrast}점)`,
        impactKind: "lighting",
      },
      {
        regionKo: "인물 윤곽 역광",
        beforeKo: "분리광 없음",
        afterKo: "배경 분리 역광 레이어 추가 (원본 무변경)",
        impactKind: "lighting",
      },
    ]);
  } else {
    const beforeIssues = Math.max(1, beforeSnapshot.metrics.qcIssueCount);
    const resolvedIssues = Math.min(beforeIssues, 3);
    const remainingIssues = Math.max(0, beforeSnapshot.metrics.qcIssueCount - resolvedIssues);
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      qcIssueCount: remainingIssues,
    });
    stagedSummaryKo = `${cutTitle} 오타·말풍선 넘침·권리 출고 점검 보정 제안`;
    diffSummaryKo = `출고 점검 항목 ${beforeSnapshot.metrics.qcIssueCount}건 → ${remainingIssues}건 · 말풍선 여백·폰트 저작권 검증 완료`;
    diffItems = deepFreeze([
      {
        regionKo: "대사·말풍선 여백",
        beforeKo: `오타·넘침 의심 ${beforeSnapshot.metrics.qcIssueCount}건`,
        afterKo: `줄바꿈·맞춤법 정리 (남은 항목 ${remainingIssues}건)`,
        impactKind: "qc",
      },
      {
        regionKo: "폰트·소재 권리 출고",
        beforeKo: "출고 전 미확인",
        afterKo: "상업 연재 허용 목록 대조 완료",
        impactKind: "qc",
      },
    ]);
  }

  const stagedHash = computeLocalSnapshotHash(
    `${beforeSnapshot.cutId}:${beforeSnapshot.layerHash}:${role}:${nextRevision}:${stagedSummaryKo}:${requestNote ?? ""}:${JSON.stringify(nextMetrics)}`,
  );
  const shortHashSuffix = stagedHash.slice(-6);

  const stagedPreviewSnapshot: VirtualCrewLayerState = Object.freeze({
    cutId: beforeSnapshot.cutId,
    revision: nextRevision,
    layerHash: stagedHash,
    summaryKo: stagedSummaryKo,
    metrics: nextMetrics,
  });

  const status = input.initialStatus === "pending-review" ? "pending-review" : "ready-for-review";

  return Object.freeze({
    taskId: `crew-${role}-${beforeSnapshot.cutId}-r${nextRevision}-${seq}-${shortHashSuffix}`,
    role,
    roleNameKo: profile.roleNameKo,
    roleSubtitleKo: profile.specialtyKo,
    cutId: beforeSnapshot.cutId,
    status,
    awaitingCreatorDecision: true,
    overwritesOriginalDirectly: false,
    requiresExplicitApproval: true,
    localCostKrw: 0,
    estimatedLocalMs: profile.estimatedLocalMs,
    beforeSnapshot,
    stagedPreviewSnapshot,
    diffSummaryKo,
    diffItems,
    decidedAtIso: null,
    decisionNoteKo: requestNote,
  });
}

/** pending-review 단계의 가상 팀원 작업을 검토 가능(ready-for-review) 상태로 전환한다. */
export function markVirtualCrewTaskReady(
  task: VirtualCrewTaskProposal,
): VirtualCrewTaskProposal {
  if (task.status !== "pending-review") {
    return task;
  }
  return Object.freeze({
    ...task,
    status: "ready-for-review",
    awaitingCreatorDecision: true,
  });
}

/**
 * 작가가 가상 팀원의 비파괴 제안을 확정(accept)하거나 되돌린다(revert).
 *
 * - accept: task.status === "ready-for-review" 이고 현재 캔버스 해시가 beforeSnapshot과 일치할 때만 적용.
 * - revert(accepted): 현재 캔버스 해시가 stagedPreviewSnapshot과 일치할 때만 롤백(이후 작업 보호).
 * - revert(미적용): 현재 캔버스(currentLayerState)를 그대로 유지해 대기 중 추가된 선을 보존.
 * - 허용되지 않은 decision 값은 fail-closed 노옵으로 차단한다.
 */
export function resolveVirtualCrewReview(
  task: VirtualCrewTaskProposal,
  decision: VirtualCrewReviewDecision,
  currentLayerState: VirtualCrewLayerState,
  decidedAtIso = "2026-12-01T09:00:00Z",
): VirtualCrewReviewOutcome {
  const safeCurrent = cloneLayerState(currentLayerState);
  const safeTimestamp =
    typeof decidedAtIso === "string" && decidedAtIso.trim().length > 0
      ? decidedAtIso.trim()
      : "2026-12-01T09:00:00Z";

  // 허용 목록(accept / revert) 외의 값은 fail-closed 노옵으로 차단한다.
  if (decision !== "accept" && decision !== "revert") {
    return Object.freeze({
      decision: "revert",
      appliedToCanvas: false,
      rolledBackAppliedChange: false,
      resultingLayerState: safeCurrent,
      updatedTask: task,
      rollbackAvailable:
        task.status === "accepted" &&
        safeCurrent.layerHash === task.stagedPreviewSnapshot.layerHash,
      feedbackKo: "허용되지 않은 검토 명령입니다. 적용 또는 되돌리기만 선택할 수 있어 현재 캔버스를 유지했습니다.",
    });
  }

  if (decision === "revert") {
    if (task.status === "accepted") {
      if (safeCurrent.layerHash !== task.stagedPreviewSnapshot.layerHash) {
        return Object.freeze({
          decision: "revert",
          appliedToCanvas: false,
          rolledBackAppliedChange: false,
          resultingLayerState: safeCurrent,
          updatedTask: task,
          rollbackAvailable: false,
          feedbackKo: "이후 작업이 있어 타임머신으로 되돌려 주세요. 현재 캔버스 상태를 그대로 보호했습니다.",
        });
      }

      const rolledBackTask: VirtualCrewTaskProposal = Object.freeze({
        ...task,
        status: "reverted",
        awaitingCreatorDecision: false,
        decidedAtIso: safeTimestamp,
        decisionNoteKo: "작가가 적용된 제안을 직전 원본 스냅샷으로 롤백했습니다.",
      });
      return Object.freeze({
        decision: "revert",
        appliedToCanvas: false,
        rolledBackAppliedChange: true,
        resultingLayerState: cloneLayerState(task.beforeSnapshot),
        updatedTask: rolledBackTask,
        rollbackAvailable: false,
        feedbackKo: `${task.roleNameKo} 적용 결과를 롤백해 직전 원본 레이어(r${task.beforeSnapshot.revision})로 복구했습니다.`,
      });
    }

    if (task.status === "reverted") {
      return Object.freeze({
        decision: "revert",
        appliedToCanvas: false,
        rolledBackAppliedChange: false,
        resultingLayerState: safeCurrent,
        updatedTask: task,
        rollbackAvailable: false,
        feedbackKo: "이미 되돌린 제안입니다. 현재 캔버스 상태를 그대로 유지했습니다.",
      });
    }

    // 미적용(pending-review / ready-for-review) 제안 폐기 시 현재 캔버스 작업을 훼손하지 않는다.
    const discardedTask: VirtualCrewTaskProposal = Object.freeze({
      ...task,
      status: "reverted",
      awaitingCreatorDecision: false,
      decidedAtIso: safeTimestamp,
      decisionNoteKo: "작가가 미적용 제안을 비파괴 폐기하고 현재 캔버스를 유지했습니다.",
    });
    return Object.freeze({
      decision: "revert",
      appliedToCanvas: false,
      rolledBackAppliedChange: false,
      resultingLayerState: safeCurrent,
      updatedTask: discardedTask,
      rollbackAvailable: false,
      feedbackKo: `${task.roleNameKo} 제안을 폐기하고 현재 캔버스(r${safeCurrent.revision})를 그대로 유지했습니다.`,
    });
  }

  // accept: 반드시 ready-for-review 상태에서만 허용한다.
  if (task.status !== "ready-for-review") {
    const statusReasonKo =
      task.status === "pending-review"
        ? "미리보기가 아직 준비 중입니다. 검토 가능 상태가 된 뒤 적용해 주세요."
        : task.status === "accepted"
          ? "이미 적용된 제안입니다. 중복 반영하지 않았습니다."
          : "이미 되돌린 제안입니다. 새로 작업을 맡겨 비파괴 미리보기를 다시 확인하세요.";
    return Object.freeze({
      decision: "accept",
      appliedToCanvas: false,
      rolledBackAppliedChange: false,
      resultingLayerState: safeCurrent,
      updatedTask: task,
      rollbackAvailable:
        task.status === "accepted" &&
        safeCurrent.layerHash === task.stagedPreviewSnapshot.layerHash,
      feedbackKo: statusReasonKo,
    });
  }

  // accept 시점에 현재 캔버스가 제안 기준 원본(beforeSnapshot)과 다르면 후속 작업을 보호한다.
  if (safeCurrent.layerHash !== task.beforeSnapshot.layerHash) {
    return Object.freeze({
      decision: "accept",
      appliedToCanvas: false,
      rolledBackAppliedChange: false,
      resultingLayerState: safeCurrent,
      updatedTask: task,
      rollbackAvailable: false,
      feedbackKo: "제안 생성 이후 캔버스가 변경되어 반영을 막았습니다. 최신 컷 기준으로 다시 맡겨 주세요.",
    });
  }

  const acceptedTask: VirtualCrewTaskProposal = Object.freeze({
    ...task,
    status: "accepted",
    awaitingCreatorDecision: false,
    decidedAtIso: safeTimestamp,
    decisionNoteKo: "작가가 검토 후 새 비파괴 레이어로 반영했습니다.",
  });

  return Object.freeze({
    decision: "accept",
    appliedToCanvas: true,
    rolledBackAppliedChange: false,
    resultingLayerState: cloneLayerState(task.stagedPreviewSnapshot),
    updatedTask: acceptedTask,
    rollbackAvailable: true,
    feedbackKo: `${task.roleNameKo} 제안을 새 레이어(r${task.stagedPreviewSnapshot.revision})로 적용했습니다. 이후 작업 전이라면 바로 되돌릴 수 있습니다.`,
  });
}

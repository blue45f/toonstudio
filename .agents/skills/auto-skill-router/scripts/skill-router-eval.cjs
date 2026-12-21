'use strict';
/**
 * skill-router-eval.cjs: 636-Case Deterministic Adversarial & Chaos Evaluation Runner for SKR4+ v6.2.0.
 * Evaluates 92 adversarial categories spanning 27-Format Envelopes (adding Docker BuildKit/Compose & Sentry/Crashlytics JSON),
 * Strangler-Fig/Tombstone/Dead-Path/Synthetic-Canary Gates, 76-Domain ASTs, 51-Domain Diagnostics, 56-Domain CLIs,
 * and Ceiling-Gap (`ceilingGapSec`) + Critical-Path Bottleneck Dominance (`bottleneckSharePct`) LPT WorkPackets.
 */
const path = require('node:path');
const { CASES_1_TO_150 } = require(path.join(__dirname, 'skill-router-eval-cases.cjs'));
const { CASES_151_TO_248 } = require(path.join(__dirname, 'skill-router-eval-modern.cjs'));
const { CASES_249_TO_300 } = require(path.join(__dirname, 'skill-router-eval-workflows.cjs'));
const { CASES_301_TO_356 } = require(path.join(__dirname, 'skill-router-eval-envelopes.cjs'));
const { CASES_357_TO_412 } = require(path.join(__dirname, 'skill-router-eval-telemetry.cjs'));
const { CASES_413_TO_440 } = require(path.join(__dirname, 'skill-router-eval-incidents.cjs'));
const { CASES_441_TO_468 } = require(path.join(__dirname, 'skill-router-eval-compiler.cjs'));
const { CASES_469_TO_496 } = require(path.join(__dirname, 'skill-router-eval-linters.cjs'));
const { CASES_497_TO_524 } = require(path.join(__dirname, 'skill-router-eval-python.cjs'));
const { CASES_525_TO_552 } = require(path.join(__dirname, 'skill-router-eval-systems.cjs'));
const { CASES_553_TO_580, CASES_581_TO_608 } = require(path.join(__dirname, 'skill-router-eval-native.cjs'));
const { CASES_609_TO_636, printEvalBreakdownConsole } = require(path.join(__dirname, 'skill-router-eval-cloud.cjs'));

const ADVERSARIAL_636 = [
  ...CASES_1_TO_150, ...CASES_151_TO_248, ...CASES_249_TO_300, ...CASES_301_TO_356,
  ...CASES_357_TO_412, ...CASES_413_TO_440, ...CASES_441_TO_468, ...CASES_469_TO_496,
  ...CASES_497_TO_524, ...CASES_525_TO_552, ...CASES_553_TO_580, ...CASES_581_TO_608,
  ...CASES_609_TO_636,
];

function evaluateCase(tc, routeInternalFn, routeFn, routeBatchFn) {
  if (tc.batchQueries) {
    if (typeof routeBatchFn !== 'function') return { pass: false, names: [], reason: 'missing_routeBatch' };
    const batchOut = routeBatchFn(tc.batchQueries, { ...(tc.opts || {}), noCache: true });
    if (batchOut.length !== tc.batchQueries.length) return { pass: false, names: [], reason: 'batch_len_mismatch' };
    const seen = new Set();
    const flatNames = [];
    for (let i = 0; i < batchOut.length; i += 1) {
      const stepNames = batchOut[i].results.map((r) => r.folder || r.name);
      if (stepNames.length === 0) return { pass: false, names: flatNames, reason: `empty_batch_step:${i + 1}` };
      for (const n of stepNames) {
        flatNames.push(n);
        if (tc.expectBatchDisjoint && seen.has(n)) return { pass: false, names: flatNames, reason: `duplicate_across_chained_batch:${n}` };
        seen.add(n);
      }
      if (i > 0 && !batchOut[i].sessionCarryoverUsed) return { pass: false, names: flatNames, reason: `missing_batch_carryover:${i + 1}` };
    }
    return { pass: true, names: flatNames, reason: 'batch_chained_verified' };
  }
  const opts = { topK: 3, ...(tc.opts || {}), noCache: true };
  const full = routeInternalFn
    ? routeInternalFn(tc.q, opts)
    : {
      results: routeFn(tc.q, opts),
      collectiveCoveragePct: 100,
      uncoveredFacets: [],
      diagnosticsDetected: [],
      codeSignaturesDetected: [],
      cliUrlSignalsDetected: [],
      fencedLangsDetected: [],
      completedTasksDetected: [],
      transcriptTurnsDetected: 0,
      negatedTargets: [],
      dedupedLoadedSkills: [],
      prunedByBudgetSkills: [],
      sessionCarryoverUsed: false,
      phaseLock: null,
      inlineFilesDetected: [],
      diffFilesDetected: [],
      executionPlan: [],
      activationBundle: null,
    };
  const res = full.results;
  const names = res.map((r) => r.folder || r.name);
  if (tc.expectZeroInlineFiles && (full.inlineFilesDetected || []).length > 0) {
    return { pass: false, names, reason: `unexpected_inline_files:${full.inlineFilesDetected.join(',')}` };
  }
  if (tc.expectEnvelopeFormat && full.envelopeFormatDetected !== tc.expectEnvelopeFormat) {
    return { pass: false, names, reason: `envelope_format_mismatch:${full.envelopeFormatDetected}:expected:${tc.expectEnvelopeFormat}` };
  }
  if (tc.expectCompletedTasksMin && (full.completedTasksDetected || []).length < tc.expectCompletedTasksMin) {
    return { pass: false, names, reason: `completed_tasks_short:${(full.completedTasksDetected || []).length}` };
  }
  if (tc.expectTranscriptTurns && (full.transcriptTurnsDetected || 0) !== tc.expectTranscriptTurns) {
    return { pass: false, names, reason: `transcript_turns_mismatch:${full.transcriptTurnsDetected}` };
  }
  if (tc.expectConcurrencyCap !== undefined && full.activationBundle?.concurrencyCapApplied !== tc.expectConcurrencyCap) {
    return { pass: false, names, reason: `concurrency_cap_mismatch:${full.activationBundle?.concurrencyCapApplied}:expected:${tc.expectConcurrencyCap}` };
  }
  if (tc.expectEmpty) {
    const emptyOk = res.length === 0 && !full.sessionCarryoverUsed && (!opts.plan || (full.executionPlan || []).length === 0);
    if (!emptyOk) return { pass: false, names, reason: `unexpected_hit:${names.join(',')}` };
    if (tc.expectZeroTimelineOnEmpty) {
      const ab = full.activationBundle;
      if (!ab || ab.estimatedWallClockSec !== 0 || ab.estimatedSequentialSec !== 0 || (ab.criticalPathLanes || []).length !== 0 || ab.workerUtilizationPct !== 0 || ab.workerLoadSkewPct !== 0 || ab.handoffBarrierCount !== 0 || ab.serialFractionPct !== 0 || ab.criticalPathWorkSharePct !== 0 || ab.realizedSpeedup !== 1 || ab.dagMaxSpeedup !== 1 || ab.bottleneckLaneId !== null || ab.bottleneckReliefSec !== 0 || ab.bottleneckSharePct !== 0 || ab.recommendedParallelAgents !== 0 || ab.marginalAgentGainSec !== 0 || ab.dagSaturationPct !== 0 || ab.ceilingGapSec !== 0 || ab.totalSlackSec !== 0 || ab.maxSlotTokens !== 0) {
        return { pass: false, names, reason: 'expected_zero_timeline_on_empty' };
      }
    }
    return { pass: true, names, reason: 'clean_abstain' };
  }
  if (res.length === 0) return { pass: false, names, reason: 'empty_results' };
  if (tc.expectMaxCount && res.length > tc.expectMaxCount) return { pass: false, names, reason: `exceeded_max_count:${res.length}>${tc.expectMaxCount}:${names.join(',')}` };
  if (tc.expectPrunedMin && (full.prunedByBudgetSkills || []).length < tc.expectPrunedMin) {
    return { pass: false, names, reason: `pruned_short:${(full.prunedByBudgetSkills || []).length}<${tc.expectPrunedMin}` };
  }
  if (tc.expectBudgetUtilMax !== undefined) {
    const util = full.activationBundle?.budgetUtilizationPct;
    if (typeof util !== 'number' || util <= 0 || util > tc.expectBudgetUtilMax) {
      return { pass: false, names, reason: `invalid_budget_util:${util}>${tc.expectBudgetUtilMax}` };
    }
  }
  if (tc.expectTop1 && names[0] !== tc.expectTop1) return { pass: false, names, reason: `expected_top1:${tc.expectTop1}:got:${names[0]}` };
  if (tc.forbidTop1 && tc.forbidTop1.includes(names[0])) return { pass: false, names, reason: `forbidden_top1:${names[0]}` };
  if (tc.forbidAnyInTop3 && names.some((n) => tc.forbidAnyInTop3.includes(n))) return { pass: false, names, reason: `forbidden_in_top3:${names.join(',')}` };
  if (tc.expectDiag && !(full.diagnosticsDetected || []).includes(tc.expectDiag)) {
    return { pass: false, names, reason: `missing_diag:${tc.expectDiag}` };
  }
  if (tc.expectCodeAst && !(full.codeSignaturesDetected || []).includes(tc.expectCodeAst)) {
    return { pass: false, names, reason: `missing_code_ast:${tc.expectCodeAst}` };
  }
  if (tc.expectCliUrl && !(full.cliUrlSignalsDetected || []).includes(tc.expectCliUrl)) {
    return { pass: false, names, reason: `missing_cli_url:${tc.expectCliUrl}` };
  }
  if (tc.expectFencedLang && !(full.fencedLangsDetected || []).includes(tc.expectFencedLang)) {
    return { pass: false, names, reason: `missing_fenced_lang:${tc.expectFencedLang}` };
  }
  if (tc.expectDeduped && !(full.dedupedLoadedSkills || []).includes(tc.expectDeduped)) {
    return { pass: false, names, reason: `missing_deduped:${tc.expectDeduped}` };
  }
  if (tc.expectSessionCarryover && !full.sessionCarryoverUsed) {
    return { pass: false, names, reason: 'missing_session_carryover' };
  }
  if (tc.expectPhaseLock && full.phaseLock !== tc.expectPhaseLock) {
    return { pass: false, names, reason: `expected_phase_lock:${tc.expectPhaseLock}:got:${full.phaseLock}` };
  }
  if (tc.expectNegated && !(full.negatedTargets || []).includes(tc.expectNegated)) {
    return { pass: false, names, reason: `missing_negated:${tc.expectNegated}:got:${(full.negatedTargets || []).join(',')}` };
  }
  if (tc.expectZeroNegated && (full.negatedTargets || []).length > 0) {
    return { pass: false, names, reason: `unexpected_negation:${full.negatedTargets.join(',')}` };
  }
  if (tc.expectDiffFile && !(full.diffFilesDetected || []).includes(tc.expectDiffFile)) {
    return { pass: false, names, reason: `missing_diff_file:${tc.expectDiffFile}` };
  }
  if (tc.expectZeroUncovered && (full.uncoveredFacets || []).length > 0) {
    return { pass: false, names, reason: `unexpected_uncovered:${full.uncoveredFacets.join(',')}` };
  }
  if (tc.expectPlanMinSteps && (!full.executionPlan || full.executionPlan.length < tc.expectPlanMinSteps)) {
    return { pass: false, names, reason: `plan_steps_short:${(full.executionPlan || []).length}` };
  }
  if (tc.expectWorkPacketsMin && (!full.activationBundle?.workPackets || full.activationBundle.workPackets.length < tc.expectWorkPacketsMin)) {
    return { pass: false, names, reason: `workpackets_short:${(full.activationBundle?.workPackets || []).length}` };
  }
  if (tc.expectAllPacketsReadOnly && (!(full.activationBundle?.workPackets?.length > 0) || !full.activationBundle.workPackets.every((p) => p.readOnlyAudit === true))) {
    return { pass: false, names, reason: 'expected_all_packets_readonly' };
  }
  if (tc.expectPacketIsolation) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.isolationMode === tc.expectPacketIsolation)) {
      return { pass: false, names, reason: `missing_packet_isolation:${tc.expectPacketIsolation}:got:${pkts.map((p) => p.isolationMode).join(',')}` };
    }
  }
  if (tc.expectPacketMergeGate) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.mergeGate === tc.expectPacketMergeGate)) {
      return { pass: false, names, reason: `missing_packet_merge_gate:${tc.expectPacketMergeGate}:got:${pkts.map((p) => p.mergeGate).join(',')}` };
    }
  }
  if (tc.expectPacketRole) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.recommendedRole === tc.expectPacketRole)) {
      return { pass: false, names, reason: `missing_packet_role:${tc.expectPacketRole}:got:${pkts.map((p) => p.recommendedRole).join(',')}` };
    }
  }
  if (tc.expectPacketConflictRisk) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.conflictRisk === tc.expectPacketConflictRisk)) {
      return { pass: false, names, reason: `missing_packet_conflict_risk:${tc.expectPacketConflictRisk}:got:${pkts.map((p) => p.conflictRisk).join(',')}` };
    }
  }
  if (tc.expectPacketVerifyCmd) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.verifyCommand === tc.expectPacketVerifyCmd)) {
      return { pass: false, names, reason: `missing_packet_verify_cmd:${tc.expectPacketVerifyCmd}:got:${pkts.map((p) => p.verifyCommand).join(',')}` };
    }
  }
  if (tc.expectPacketRollback) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.rollbackStrategy === tc.expectPacketRollback)) {
      return { pass: false, names, reason: `missing_packet_rollback:${tc.expectPacketRollback}:got:${pkts.map((p) => p.rollbackStrategy).join(',')}` };
    }
  }
  if (tc.expectPacketEscalation) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => p.escalationPolicy === tc.expectPacketEscalation)) {
      return { pass: false, names, reason: `missing_packet_escalation:${tc.expectPacketEscalation}:got:${pkts.map((p) => p.escalationPolicy).join(',')}` };
    }
  }
  if (tc.expectWallClockLtSeq) {
    const wall = full.activationBundle?.estimatedWallClockSec || 0;
    const seq = full.activationBundle?.estimatedSequentialSec || 0;
    if (wall <= 0 || wall >= seq) {
      return { pass: false, names, reason: `expected_wallclock_lt_seq:${wall}>=${seq}` };
    }
  }
  if (tc.expectWallClockEqSeq) {
    const wall = full.activationBundle?.estimatedWallClockSec || 0;
    const seq = full.activationBundle?.estimatedSequentialSec || 0;
    if (wall <= 0 || wall !== seq) {
      return { pass: false, names, reason: `expected_wallclock_eq_seq:${wall}!=${seq}` };
    }
  }
  if (tc.expectMaxConcurrency !== undefined && full.activationBundle?.maxConcurrency !== tc.expectMaxConcurrency) {
    return { pass: false, names, reason: `max_concurrency_mismatch:${full.activationBundle?.maxConcurrency}:expected:${tc.expectMaxConcurrency}` };
  }
  if (tc.expectReadyLanesExact !== undefined) {
    const readyLen = (full.activationBundle?.readyLanes || []).length;
    if (readyLen !== tc.expectReadyLanesExact) {
      return { pass: false, names, reason: `ready_lanes_exact_mismatch:${readyLen}!=${tc.expectReadyLanesExact}` };
    }
  }
  if (tc.expectWorkerUtilExact !== undefined && full.activationBundle?.workerUtilizationPct !== tc.expectWorkerUtilExact) {
    return { pass: false, names, reason: `worker_util_exact_mismatch:${full.activationBundle?.workerUtilizationPct}!=${tc.expectWorkerUtilExact}` };
  }
  if (tc.expectWorkerUtilRange) {
    const [lo, hi] = tc.expectWorkerUtilRange;
    const u = full.activationBundle?.workerUtilizationPct;
    if (typeof u !== 'number' || u < lo || u > hi) {
      return { pass: false, names, reason: `worker_util_out_of_range:${u}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectSerialFractionExact !== undefined && full.activationBundle?.serialFractionPct !== tc.expectSerialFractionExact) {
    return { pass: false, names, reason: `serial_fraction_exact_mismatch:${full.activationBundle?.serialFractionPct}!=${tc.expectSerialFractionExact}` };
  }
  if (tc.expectSerialFractionRange) {
    const [lo, hi] = tc.expectSerialFractionRange;
    const sf = full.activationBundle?.serialFractionPct;
    if (typeof sf !== 'number' || sf < lo || sf > hi) {
      return { pass: false, names, reason: `serial_fraction_out_of_range:${sf}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectBottleneckNonNull && !full.activationBundle?.bottleneckLaneId) {
    return { pass: false, names, reason: 'missing_bottleneck_lane_id' };
  }
  if (tc.expectBottleneckOnCriticalPath) {
    const bId = full.activationBundle?.bottleneckLaneId;
    const cpLanes = full.activationBundle?.criticalPathLanes || [];
    if (!bId || !cpLanes.includes(bId)) {
      return { pass: false, names, reason: `bottleneck_not_on_critical_path:${bId}:cp:${cpLanes.join(',')}` };
    }
  }
  if (tc.expectBottleneckIsMaxCritDuration) {
    const bId = full.activationBundle?.bottleneckLaneId;
    const critPkts = (full.activationBundle?.workPackets || []).filter((p) => p.onCriticalPath);
    const chosen = critPkts.find((p) => p.laneId === bId);
    const maxCritDur = critPkts.reduce((m, p) => Math.max(m, p.estimatedDurationSec), 0);
    if (!chosen || chosen.estimatedDurationSec !== maxCritDur) {
      return { pass: false, names, reason: `bottleneck_not_max_crit_duration:${bId}` };
    }
  }
  if (tc.expectMaxSlotTokensLtTotal) {
    const slotMax = full.activationBundle?.maxSlotTokens || 0;
    const tot = full.activationBundle?.totalEstimatedContextTokens || 0;
    if (slotMax <= 0 || slotMax >= tot) {
      return { pass: false, names, reason: `expected_max_slot_tokens_lt_total:${slotMax}>=${tot}` };
    }
  }
  if (tc.expectMaxSlotTokensEqTotal) {
    const slotMax = full.activationBundle?.maxSlotTokens || 0;
    const tot = full.activationBundle?.totalEstimatedContextTokens || 0;
    if (slotMax <= 0 || slotMax !== tot) {
      return { pass: false, names, reason: `expected_max_slot_tokens_eq_total:${slotMax}!=${tot}` };
    }
  }
  if (tc.expectHandoffBarriersExact !== undefined && full.activationBundle?.handoffBarrierCount !== tc.expectHandoffBarriersExact) {
    return { pass: false, names, reason: `handoff_barriers_exact_mismatch:${full.activationBundle?.handoffBarrierCount}!=${tc.expectHandoffBarriersExact}` };
  }
  if (tc.expectHandoffBarriersMin !== undefined && (full.activationBundle?.handoffBarrierCount ?? -1) < tc.expectHandoffBarriersMin) {
    return { pass: false, names, reason: `handoff_barriers_min_short:${full.activationBundle?.handoffBarrierCount}<${tc.expectHandoffBarriersMin}` };
  }
  if (tc.expectWorkerSkewExact !== undefined && full.activationBundle?.workerLoadSkewPct !== tc.expectWorkerSkewExact) {
    return { pass: false, names, reason: `worker_skew_exact_mismatch:${full.activationBundle?.workerLoadSkewPct}!=${tc.expectWorkerSkewExact}` };
  }
  if (tc.expectWorkerSkewRange) {
    const [lo, hi] = tc.expectWorkerSkewRange;
    const sk = full.activationBundle?.workerLoadSkewPct;
    if (typeof sk !== 'number' || sk < lo || sk > hi) {
      return { pass: false, names, reason: `worker_skew_out_of_range:${sk}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectSkewConsistentWithUtil) {
    const ab = full.activationBundle;
    if (!ab || typeof ab.workerLoadSkewPct !== 'number' || ab.workerLoadSkewPct < 0 || ab.workerLoadSkewPct > 100) {
      return { pass: false, names, reason: `invalid_worker_skew:${ab?.workerLoadSkewPct}` };
    }
    if (ab.parallelWaves === 1 && ab.maxConcurrency >= 2 && ab.workerUtilizationPct === 100 && ab.workerLoadSkewPct !== 0) {
      return { pass: false, names, reason: `skew_nonzero_at_100pct_util:${ab.workerLoadSkewPct}` };
    }
    if (ab.workerLoadSkewPct > 0 && ab.workerUtilizationPct >= 100) {
      return { pass: false, names, reason: `skew_positive_with_100pct_util:${ab.workerLoadSkewPct}` };
    }
  }
  if (tc.expectRealizedSpeedupExact !== undefined && full.activationBundle?.realizedSpeedup !== tc.expectRealizedSpeedupExact) {
    return { pass: false, names, reason: `realized_speedup_exact_mismatch:${full.activationBundle?.realizedSpeedup}!=${tc.expectRealizedSpeedupExact}` };
  }
  if (tc.expectRealizedSpeedupRange) {
    const [lo, hi] = tc.expectRealizedSpeedupRange;
    const rs = full.activationBundle?.realizedSpeedup;
    if (typeof rs !== 'number' || rs < lo || rs > hi) {
      return { pass: false, names, reason: `realized_speedup_out_of_range:${rs}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectCritWorkShareExact !== undefined && full.activationBundle?.criticalPathWorkSharePct !== tc.expectCritWorkShareExact) {
    return { pass: false, names, reason: `crit_work_share_exact_mismatch:${full.activationBundle?.criticalPathWorkSharePct}!=${tc.expectCritWorkShareExact}` };
  }
  if (tc.expectCritWorkShareRange) {
    const [lo, hi] = tc.expectCritWorkShareRange;
    const cs = full.activationBundle?.criticalPathWorkSharePct;
    if (typeof cs !== 'number' || cs < lo || cs > hi) {
      return { pass: false, names, reason: `crit_work_share_out_of_range:${cs}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectRealizedSpeedupInvariants) {
    const ab = full.activationBundle;
    if (!ab || typeof ab.realizedSpeedup !== 'number' || ab.realizedSpeedup < 1 || ab.realizedSpeedup > ab.maxConcurrency) {
      return { pass: false, names, reason: `invalid_realized_speedup_bounds:${ab?.realizedSpeedup}:maxConc:${ab?.maxConcurrency}` };
    }
    if (typeof ab.criticalPathWorkSharePct !== 'number' || ab.criticalPathWorkSharePct <= 0 || ab.criticalPathWorkSharePct > 100) {
      return { pass: false, names, reason: `invalid_crit_work_share:${ab?.criticalPathWorkSharePct}` };
    }
    const expectedUtil = Math.min(100, Math.round((ab.realizedSpeedup / ab.maxConcurrency) * 100));
    if (Math.abs(ab.workerUtilizationPct - expectedUtil) > 2) {
      return { pass: false, names, reason: `realized_speedup_util_drift:${ab.workerUtilizationPct}!=${expectedUtil}` };
    }
  }
  if (tc.expectDagMaxSpeedupExact !== undefined && full.activationBundle?.dagMaxSpeedup !== tc.expectDagMaxSpeedupExact) {
    return { pass: false, names, reason: `dag_max_speedup_exact_mismatch:${full.activationBundle?.dagMaxSpeedup}!=${tc.expectDagMaxSpeedupExact}` };
  }
  if (tc.expectDagMaxSpeedupRange) {
    const [lo, hi] = tc.expectDagMaxSpeedupRange;
    const dm = full.activationBundle?.dagMaxSpeedup;
    if (typeof dm !== 'number' || dm < lo || dm > hi) {
      return { pass: false, names, reason: `dag_max_speedup_out_of_range:${dm}:expected:${lo}..${hi}` };
    }
  }
  if (tc.expectDagMaxGtRealized) {
    const ab = full.activationBundle;
    if (!ab || !(ab.dagMaxSpeedup > ab.realizedSpeedup)) {
      return { pass: false, names, reason: `expected_dag_max_gt_realized:${ab?.dagMaxSpeedup}<=${ab?.realizedSpeedup}` };
    }
  }
  if (tc.expectDagMaxEqRealized) {
    const ab = full.activationBundle;
    if (!ab || ab.dagMaxSpeedup !== ab.realizedSpeedup) {
      return { pass: false, names, reason: `expected_dag_max_eq_realized:${ab?.dagMaxSpeedup}!=${ab?.realizedSpeedup}` };
    }
  }
  if (tc.expectBottleneckReliefExact !== undefined && full.activationBundle?.bottleneckReliefSec !== tc.expectBottleneckReliefExact) {
    return { pass: false, names, reason: `bottleneck_relief_exact_mismatch:${full.activationBundle?.bottleneckReliefSec}!=${tc.expectBottleneckReliefExact}` };
  }
  if (tc.expectBottleneckReliefPositive) {
    const br = full.activationBundle?.bottleneckReliefSec;
    if (typeof br !== 'number' || br <= 0) {
      return { pass: false, names, reason: `expected_positive_bottleneck_relief:${br}` };
    }
  }
  if (tc.expectDagCeilingAndReliefInvariants) {
    const ab = full.activationBundle;
    const pkts = ab?.workPackets || [];
    if (!ab || typeof ab.dagMaxSpeedup !== 'number' || ab.dagMaxSpeedup < 1 || ab.realizedSpeedup > ab.dagMaxSpeedup || ab.dagMaxSpeedup > Math.max(1, pkts.length)) {
      return { pass: false, names, reason: `invalid_dag_max_speedup_bounds:${ab?.realizedSpeedup}..${ab?.dagMaxSpeedup}` };
    }
    const bPkt = pkts.find((p) => p.laneId === ab.bottleneckLaneId);
    const maxRelief = bPkt ? Math.floor(bPkt.estimatedDurationSec / 2) : 0;
    if (typeof ab.bottleneckReliefSec !== 'number' || ab.bottleneckReliefSec < 0 || ab.bottleneckReliefSec > maxRelief || ab.bottleneckReliefSec >= ab.estimatedWallClockSec) {
      return { pass: false, names, reason: `invalid_bottleneck_relief_bounds:${ab?.bottleneckReliefSec}:max:${maxRelief}` };
    }
  }
  if (tc.expectRecommendedAgentsExact !== undefined && full.activationBundle?.recommendedParallelAgents !== tc.expectRecommendedAgentsExact) {
    return { pass: false, names, reason: `recommended_agents_mismatch:${full.activationBundle?.recommendedParallelAgents}!=${tc.expectRecommendedAgentsExact}` };
  }
  if (tc.expectRecommendedGtMaxConc && !((full.activationBundle?.recommendedParallelAgents || 0) > (full.activationBundle?.maxConcurrency || 0))) {
    return { pass: false, names, reason: `expected_recommended_gt_max_conc:${full.activationBundle?.recommendedParallelAgents}<=${full.activationBundle?.maxConcurrency}` };
  }
  if (tc.expectTotalSlackExact !== undefined && full.activationBundle?.totalSlackSec !== tc.expectTotalSlackExact) {
    return { pass: false, names, reason: `total_slack_exact_mismatch:${full.activationBundle?.totalSlackSec}!=${tc.expectTotalSlackExact}` };
  }
  if (tc.expectTotalSlackPositive && !((full.activationBundle?.totalSlackSec || 0) > 0)) {
    return { pass: false, names, reason: `expected_positive_total_slack:${full.activationBundle?.totalSlackSec}` };
  }
  if (tc.expectOptimalAgentsAndSlackInvariants) {
    const ab = full.activationBundle;
    const pkts = ab?.workPackets || [];
    const sumSlack = pkts.reduce((acc, p) => acc + (p.slackSec || 0), 0);
    if (!ab || !Number.isInteger(ab.recommendedParallelAgents) || ab.recommendedParallelAgents < 1 || ab.recommendedParallelAgents > Math.max(1, pkts.length)) {
      return { pass: false, names, reason: `invalid_recommended_agents_bounds:${ab?.recommendedParallelAgents}` };
    }
    if (ab.totalSlackSec !== sumSlack || (ab.criticalPathWorkSharePct === 100 && ab.totalSlackSec !== 0) || (ab.criticalPathWorkSharePct < 100 && ab.totalSlackSec <= 0)) {
      return { pass: false, names, reason: `invalid_total_slack_invariant:${ab.totalSlackSec}:sum:${sumSlack}:critShare:${ab.criticalPathWorkSharePct}` };
    }
    const cap = ab.concurrencyCapApplied;
    if ((cap === null || cap >= ab.recommendedParallelAgents) && ab.realizedSpeedup !== ab.dagMaxSpeedup) {
      return { pass: false, names, reason: `expected_ceiling_reached_when_cap_ge_recommended:${ab.realizedSpeedup}!=${ab.dagMaxSpeedup}` };
    }
    if (cap !== null && cap < ab.recommendedParallelAgents && !(ab.realizedSpeedup < ab.dagMaxSpeedup)) {
      return { pass: false, names, reason: `expected_strict_speedup_gap_when_cap_lt_recommended:${ab.realizedSpeedup}>=${ab.dagMaxSpeedup}` };
    }
  }
  if (tc.expectMarginalGainExact !== undefined && full.activationBundle?.marginalAgentGainSec !== tc.expectMarginalGainExact) {
    return { pass: false, names, reason: `marginal_gain_mismatch:${full.activationBundle?.marginalAgentGainSec}!=${tc.expectMarginalGainExact}` };
  }
  if (tc.expectMarginalGainPositive && !((full.activationBundle?.marginalAgentGainSec || 0) > 0)) {
    return { pass: false, names, reason: `expected_positive_marginal_gain:${full.activationBundle?.marginalAgentGainSec}` };
  }
  if (tc.expectDagSaturationExact !== undefined && full.activationBundle?.dagSaturationPct !== tc.expectDagSaturationExact) {
    return { pass: false, names, reason: `dag_saturation_mismatch:${full.activationBundle?.dagSaturationPct}!=${tc.expectDagSaturationExact}` };
  }
  if (tc.expectDagSaturationLt100 && !((full.activationBundle?.dagSaturationPct || 0) > 0 && (full.activationBundle?.dagSaturationPct || 100) < 100)) {
    return { pass: false, names, reason: `expected_dag_saturation_lt_100:${full.activationBundle?.dagSaturationPct}` };
  }
  if (tc.expectMarginalGainAndSaturationInvariants) {
    const ab = full.activationBundle;
    const cap = ab?.concurrencyCapApplied;
    const saturated = cap === null || cap >= ab.recommendedParallelAgents;
    if (!ab || typeof ab.marginalAgentGainSec !== 'number' || ab.marginalAgentGainSec < 0 || ab.marginalAgentGainSec >= ab.estimatedWallClockSec) {
      return { pass: false, names, reason: `invalid_marginal_gain_bounds:${ab?.marginalAgentGainSec}` };
    }
    if ((saturated && (ab.marginalAgentGainSec !== 0 || ab.dagSaturationPct !== 100)) || (!saturated && (ab.dagSaturationPct <= 0 || ab.dagSaturationPct >= 100))) {
      return { pass: false, names, reason: `saturation_biconditional_violated:sat=${saturated}:gain=${ab.marginalAgentGainSec}:pct=${ab.dagSaturationPct}` };
    }
    if (!saturated && cap !== null && routeInternalFn) {
      const plusOne = routeInternalFn(tc.q, { ...opts, maxParallelAgents: cap + 1, noCache: true });
      const actualDrop = ab.estimatedWallClockSec - (plusOne.activationBundle?.estimatedWallClockSec || 0);
      if (actualDrop !== ab.marginalAgentGainSec) {
        return { pass: false, names, reason: `counterfactual_plus_one_drift:${actualDrop}!=${ab.marginalAgentGainSec}` };
      }
    }
  }
  if (tc.expectCeilingGapExact !== undefined && full.activationBundle?.ceilingGapSec !== tc.expectCeilingGapExact) {
    return { pass: false, names, reason: `ceiling_gap_mismatch:${full.activationBundle?.ceilingGapSec}!=${tc.expectCeilingGapExact}` };
  }
  if (tc.expectCeilingGapPositive && !((full.activationBundle?.ceilingGapSec || 0) > 0)) {
    return { pass: false, names, reason: `expected_positive_ceiling_gap:${full.activationBundle?.ceilingGapSec}` };
  }
  if (tc.expectCeilingGapGtMarginalGain && !((full.activationBundle?.ceilingGapSec || 0) > (full.activationBundle?.marginalAgentGainSec || 0))) {
    return { pass: false, names, reason: `expected_ceiling_gap_gt_marginal_gain:${full.activationBundle?.ceilingGapSec}<=${full.activationBundle?.marginalAgentGainSec}` };
  }
  if (tc.expectCeilingGapEqMarginalGain && full.activationBundle?.ceilingGapSec !== full.activationBundle?.marginalAgentGainSec) {
    return { pass: false, names, reason: `expected_ceiling_gap_eq_marginal_gain:${full.activationBundle?.ceilingGapSec}!=${full.activationBundle?.marginalAgentGainSec}` };
  }
  if (tc.expectBottleneckShareExact !== undefined && full.activationBundle?.bottleneckSharePct !== tc.expectBottleneckShareExact) {
    return { pass: false, names, reason: `bottleneck_share_mismatch:${full.activationBundle?.bottleneckSharePct}!=${tc.expectBottleneckShareExact}` };
  }
  if (tc.expectBottleneckShareLt100 && !((full.activationBundle?.bottleneckSharePct || 0) > 0 && (full.activationBundle?.bottleneckSharePct || 100) < 100)) {
    return { pass: false, names, reason: `expected_bottleneck_share_lt_100:${full.activationBundle?.bottleneckSharePct}` };
  }
  if (tc.expectCeilingGapAndBottleneckShareInvariants) {
    const ab = full.activationBundle;
    const cap = ab?.concurrencyCapApplied;
    const saturated = cap === null || cap >= ab.recommendedParallelAgents;
    if (!ab || typeof ab.ceilingGapSec !== 'number' || ab.ceilingGapSec < 0 || ab.ceilingGapSec >= ab.estimatedWallClockSec || ab.marginalAgentGainSec > ab.ceilingGapSec) {
      return { pass: false, names, reason: `invalid_ceiling_gap_bounds:${ab?.ceilingGapSec}:gain:${ab?.marginalAgentGainSec}` };
    }
    if ((saturated && ab.ceilingGapSec !== 0) || (!saturated && ab.ceilingGapSec <= 0)) {
      return { pass: false, names, reason: `ceiling_gap_biconditional_violated:sat=${saturated}:gap=${ab.ceilingGapSec}` };
    }
    if (typeof ab.bottleneckSharePct !== 'number' || ab.bottleneckSharePct < 1 || ab.bottleneckSharePct > 100) {
      return { pass: false, names, reason: `invalid_bottleneck_share_bounds:${ab.bottleneckSharePct}` };
    }
    if (!saturated && cap !== null && routeInternalFn) {
      const atOpt = routeInternalFn(tc.q, { ...opts, maxParallelAgents: ab.recommendedParallelAgents, noCache: true });
      const totalRecoverable = ab.estimatedWallClockSec - (atOpt.activationBundle?.estimatedWallClockSec || 0);
      if (totalRecoverable !== ab.ceilingGapSec) {
        return { pass: false, names, reason: `counterfactual_ceiling_gap_drift:${totalRecoverable}!=${ab.ceilingGapSec}` };
      }
    }
  }
  if (tc.expectAllPacketsSlot !== undefined) {
    const pkts = full.activationBundle?.workPackets || [];
    if (pkts.length === 0 || !pkts.every((p) => p.assignedWorkerSlot === tc.expectAllPacketsSlot)) {
      return { pass: false, names, reason: `all_packets_slot_mismatch:${pkts.map((p) => p.assignedWorkerSlot).join(',')}` };
    }
  }
  if (tc.expectDisjointWorkerSlots) {
    const ab = full.activationBundle;
    const pkts = ab?.workPackets || [];
    if (pkts.length === 0) return { pass: false, names, reason: 'empty_packets_for_worker_slots' };
    const bySlot = new Map();
    for (let i = 0; i < pkts.length; i += 1) {
      const p = pkts[i];
      if (!Number.isInteger(p.assignedWorkerSlot) || p.assignedWorkerSlot < 1 || p.assignedWorkerSlot > ab.maxConcurrency) {
        return { pass: false, names, reason: `invalid_worker_slot:${p.laneId}:${p.assignedWorkerSlot}:max:${ab.maxConcurrency}` };
      }
      let arr = bySlot.get(p.assignedWorkerSlot);
      if (!arr) { arr = []; bySlot.set(p.assignedWorkerSlot, arr); }
      arr.push(p);
    }
    for (const [slotId, slotPkts] of bySlot.entries()) {
      slotPkts.sort((a, b) => a.startOffsetSec - b.startOffsetSec || a.endOffsetSec - b.endOffsetSec);
      for (let k = 1; k < slotPkts.length; k += 1) {
        if (slotPkts[k].startOffsetSec < slotPkts[k - 1].endOffsetSec) {
          return { pass: false, names, reason: `worker_slot_overlap:slot${slotId}:${slotPkts[k - 1].laneId}->${slotPkts[k].laneId}` };
        }
      }
    }
  }
  if (tc.expectLongestPacketStartsAtZero) {
    const pkts = (full.activationBundle?.workPackets || []).filter((p) => p.wave === 1);
    if (pkts.length === 0) return { pass: false, names, reason: 'empty_wave1_packets' };
    let maxDur = 0;
    for (const p of pkts) if (p.estimatedDurationSec > maxDur) maxDur = p.estimatedDurationSec;
    const longest = pkts.find((p) => p.estimatedDurationSec === maxDur);
    if (!longest || longest.startOffsetSec !== 0) {
      return { pass: false, names, reason: `longest_packet_not_at_zero:${longest?.laneId}:${longest?.startOffsetSec}` };
    }
  }
  if (tc.expectZeroSlackOnCritical) {
    const pkts = full.activationBundle?.workPackets || [];
    if (pkts.length === 0) return { pass: false, names, reason: 'empty_packets_for_slack' };
    for (let i = 0; i < pkts.length; i += 1) {
      const p = pkts[i];
      if (typeof p.slackSec !== 'number' || p.slackSec < 0) {
        return { pass: false, names, reason: `invalid_slack_sec:${p.laneId}:${p.slackSec}` };
      }
      if (p.onCriticalPath && p.slackSec !== 0) {
        return { pass: false, names, reason: `critical_packet_nonzero_slack:${p.laneId}:${p.slackSec}` };
      }
      if (!p.onCriticalPath && p.slackSec <= 0) {
        return { pass: false, names, reason: `non_critical_packet_zero_slack:${p.laneId}:${p.slackSec}` };
      }
    }
  }
  if (tc.expectPositiveSlackLane) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => typeof p.slackSec === 'number' && p.slackSec > 0 && p.onCriticalPath === false)) {
      return { pass: false, names, reason: `missing_positive_slack_lane:${pkts.map((p) => `${p.laneId}=${p.slackSec}`).join(',')}` };
    }
  }
  if (tc.expectAllZeroSlack) {
    const pkts = full.activationBundle?.workPackets || [];
    if (pkts.length === 0 || !pkts.every((p) => p.slackSec === 0 && p.onCriticalPath === true)) {
      return { pass: false, names, reason: 'expected_all_zero_slack' };
    }
  }
  if (tc.expectCriticalPathLanesMin) {
    const cpLanes = full.activationBundle?.criticalPathLanes || [];
    if (cpLanes.length < tc.expectCriticalPathLanesMin) {
      return { pass: false, names, reason: `critical_path_lanes_short:${cpLanes.length}<${tc.expectCriticalPathLanesMin}` };
    }
  }
  if (tc.expectMonotonicTimeline) {
    const ab = full.activationBundle;
    const pkts = ab?.workPackets || [];
    if (pkts.length === 0 || (ab.estimatedWallClockSec || 0) <= 0) {
      return { pass: false, names, reason: 'empty_timeline_packets' };
    }
    const byLane = new Map(pkts.map((p) => [p.laneId, p]));
    let maxEnd = 0;
    for (let i = 0; i < pkts.length; i += 1) {
      const p = pkts[i];
      if (typeof p.startOffsetSec !== 'number' || typeof p.endOffsetSec !== 'number' || p.endOffsetSec <= p.startOffsetSec) {
        return { pass: false, names, reason: `invalid_packet_offsets:${p.laneId}` };
      }
      if (p.endOffsetSec - p.startOffsetSec !== p.estimatedDurationSec) {
        return { pass: false, names, reason: `duration_offset_mismatch:${p.laneId}` };
      }
      for (const depLane of p.dependsOnLanes || []) {
        const up = byLane.get(depLane);
        if (up && p.startOffsetSec < up.endOffsetSec) {
          return { pass: false, names, reason: `timeline_precedence_violation:${depLane}->${p.laneId}` };
        }
      }
      if (p.endOffsetSec > maxEnd) maxEnd = p.endOffsetSec;
    }
    if (maxEnd !== ab.estimatedWallClockSec) {
      return { pass: false, names, reason: `wallclock_max_end_mismatch:${maxEnd}!=${ab.estimatedWallClockSec}` };
    }
  }
  if (tc.expectPacketArtifact) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => Array.isArray(p.producesArtifacts) && p.producesArtifacts.includes(tc.expectPacketArtifact))) {
      return { pass: false, names, reason: `missing_packet_artifact:${tc.expectPacketArtifact}` };
    }
  }
  if (tc.expectHandoffLineage) {
    const pkts = full.activationBundle?.workPackets || [];
    if (pkts.length === 0) return { pass: false, names, reason: 'empty_packets_for_lineage' };
    for (let i = 0; i < pkts.length; i += 1) {
      const p = pkts[i];
      if (!Array.isArray(p.producesArtifacts) || p.producesArtifacts.length === 0) {
        return { pass: false, names, reason: `empty_produces_artifacts:${p.laneId}` };
      }
      if (p.dependsOnLanes.length === 0 && p.consumesArtifacts.length !== 0) {
        return { pass: false, names, reason: `ready_lane_must_consume_zero:${p.laneId}` };
      }
      if (p.dependsOnLanes.length > 0 && p.consumesArtifacts.length === 0) {
        return { pass: false, names, reason: `downstream_lane_missing_consumed_artifacts:${p.laneId}` };
      }
    }
  }
  if (tc.expectReadyLanesMin) {
    const ready = full.activationBundle?.readyLanes || [];
    if (ready.length < tc.expectReadyLanesMin) {
      return { pass: false, names, reason: `ready_lanes_short:${ready.length}<${tc.expectReadyLanesMin}` };
    }
  }
  if (tc.expectCriticalTokensSubTotal) {
    const totalTok = full.activationBundle?.totalEstimatedContextTokens || 0;
    const critTok = full.activationBundle?.criticalPathTokens || 0;
    if (critTok <= 0 || critTok >= totalTok) {
      return { pass: false, names, reason: `expected_critical_tokens_lt_total:${critTok}>=${totalTok}` };
    }
  }
  if (tc.expectPositiveTokenBudget) {
    const totalToks = full.activationBundle?.totalEstimatedContextTokens || 0;
    const pkts = full.activationBundle?.workPackets || [];
    if (totalToks <= 0 || !pkts.every((p) => typeof p.estimatedContextTokens === 'number' && p.estimatedContextTokens >= 180)) {
      return { pass: false, names, reason: `invalid_token_budget:${totalToks}` };
    }
  }
  if (tc.expectPacketFile) {
    const pkts = full.activationBundle?.workPackets || [];
    if (!pkts.some((p) => Array.isArray(p.scopedFiles) && p.scopedFiles.includes(tc.expectPacketFile))) {
      return { pass: false, names, reason: `missing_packet_file:${tc.expectPacketFile}` };
    }
  }
  if (tc.expectMonotonicPhases && full.executionPlan) {
    for (let i = 1; i < full.executionPlan.length; i += 1) {
      if (full.executionPlan[i].phaseOrder < full.executionPlan[i - 1].phaseOrder) return { pass: false, names, reason: 'non_monotonic_dag_phases' };
      if (full.executionPlan[i].wave < full.executionPlan[i - 1].wave) return { pass: false, names, reason: 'non_monotonic_dag_waves' };
      for (const dep of full.executionPlan[i].dependsOnSteps || []) {
        if (dep >= full.executionPlan[i].step) return { pass: false, names, reason: 'invalid_dag_dep_edge' };
      }
    }
  }
  if (tc.expectParallelWave && (!full.activationBundle || full.activationBundle.maxConcurrency < 2)) {
    return { pass: false, names, reason: `expected_parallel_wave:${full.activationBundle?.maxConcurrency}` };
  }
  if (tc.expectValidBundle && (!full.activationBundle || !full.activationBundle.batchDirective)) {
    return { pass: false, names, reason: 'missing_activation_bundle' };
  }
  if (tc.expectMinCollectiveCov && (full.collectiveCoveragePct || 0) < tc.expectMinCollectiveCov) {
    return { pass: false, names, reason: `low_collective_cov:${full.collectiveCoveragePct}` };
  }
  if (tc.expectAllInTop3) {
    for (let g = 0; g < tc.expectAllInTop3.length; g += 1) {
      const group = tc.expectAllInTop3[g];
      if (!names.some((n) => group.includes(n))) return { pass: false, names, reason: `missing_facet_group:${group.join('|')}` };
    }
    return { pass: true, names, reason: 'all_facets_covered' };
  }
  if (tc.expectAny) {
    const hit = names.some((n) => tc.expectAny.includes(n));
    return { pass: hit, names, reason: hit ? `hit:${names[0]}` : `expected:${tc.expectAny.join('|')}` };
  }
  return { pass: true, names, reason: 'dag_verified' };
}

function runEvalSuite({ route, routeInternal, routeBatch }, asJson = false) {
  const t0 = process.hrtime.bigint();
  let passed = 0;
  const failures = [];
  const byCat = {};
  for (let i = 0; i < ADVERSARIAL_636.length; i += 1) {
    const tc = ADVERSARIAL_636[i];
    const outcome = evaluateCase(tc, routeInternal, route, routeBatch);
    const p = tc.id.replace(/\d+$/, '');
    byCat[p] = byCat[p] || { total: 0, passed: 0 };
    byCat[p].total += 1;
    if (outcome.pass) { passed += 1; byCat[p].passed += 1; }
    else failures.push({ id: tc.id, cat: tc.cat, q: tc.q || '[batch]', got: outcome.names, reason: outcome.reason });
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4+ Adversarial-636',
    passed,
    total: ADVERSARIAL_636.length,
    accuracyPct: Number(((passed / ADVERSARIAL_636.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_636.length).toFixed(3)),
    breakdown: {
      golden24: `${byCat.G.passed}/${byCat.G.total}`,
      severeTypos: `${byCat.T.passed}/${byCat.T.total}`,
      imeMistypes: `${byCat.I.passed}/${byCat.I.total}`,
      koreanLoanwords: `${byCat.L.passed}/${byCat.L.total}`,
      unspacedCompounds: `${byCat.C.passed}/${byCat.C.total}`,
      queryNegations: `${byCat.N.passed}/${byCat.N.total}`,
      virtualAndFileGuards: `${(byCat.V?.passed || 0) + (byCat.F?.passed || 0)}/${(byCat.V?.total || 0) + (byCat.F?.total || 0)}`,
      acronymAndChaosGuards: `${byCat.A.passed}/${byCat.A.total}`,
      koreanJamoTypos: `${byCat.K.passed}/${byCat.K.total}`,
      phaseDagAndTripleChaos: `${byCat.P.passed}/${byCat.P.total}`,
      choseongAndShorthand: `${byCat.H.passed}/${byCat.H.total}`,
      compoundJamoAndMixedGlue: `${byCat.M.passed}/${byCat.M.total}`,
      fileSymbolAndChatterGuards: `${byCat.S.passed}/${byCat.S.total}`,
      contrastivePivotAndMigration: `${byCat.R.passed}/${byCat.R.total}`,
      chainedTwoStageTransduction: `${byCat.X.passed}/${byCat.X.total}`,
      parallelWaveDagAndLeafCwd: `${byCat.W.passed}/${byCat.W.total}`,
      stacktraceDiagnostics: `${byCat.D.passed}/${byCat.D.total}`,
      mixedParticleAndMultiNeg: `${byCat.Q.passed}/${byCat.Q.total}`,
      phoneticAcronymAndTelemetry: `${byCat.Z.passed}/${byCat.Z.total}`,
      inlinePathAndSlashPins: `${byCat.E.passed}/${byCat.E.total}`,
      scopedNounPhraseNegation: `${byCat.B.passed}/${byCat.B.total}`,
      extendedDiagAndAbbrev: `${byCat.Y.passed}/${byCat.Y.total}`,
      codeAstFingerprints: `${byCat.U.passed}/${byCat.U.total}`,
      temporalDeferralGate: `${byCat.J.passed}/${byCat.J.total}`,
      slashFocusAndHomonymGuard: `${byCat.O.passed}/${byCat.O.total}`,
      unifiedDiffPolarity: `${byCat.UD.passed}/${byCat.UD.total}`,
      defectPreventionPolarity: `${byCat.DP.passed}/${byCat.DP.total}`,
      manifestAstAndPhaseLock: `${byCat.MP.passed}/${byCat.MP.total}`,
      multiTurnSessionContinuity: `${byCat.SC.passed}/${byCat.SC.total}`,
      loadedSkillDeduplication: `${byCat.LD.passed}/${byCat.LD.total}`,
      extended19AstAndCodeFence: `${byCat.FC.passed}/${byCat.FC.total}`,
      subagentWorkPacketsAndBatch: `${byCat.WP.passed}/${byCat.WP.total}`,
      contrastiveRetentionGates: `${byCat.CR.passed}/${byCat.CR.total}`,
      cliAndOfficialDocsUrls: `${byCat.CU.passed}/${byCat.CU.total}`,
      fileAffinityWorktreeIsolation: `${byCat.FP.passed}/${byCat.FP.total}`,
      gluedColloquialAndUrlChaos: `${byCat.GC.passed}/${byCat.GC.total}`,
      checklistStatePolarity: `${byCat.CL.passed}/${byCat.CL.total}`,
      transcriptAutoTurnSplitter: `${byCat.TR.passed}/${byCat.TR.total}`,
      extended24AstAnd12Diag: `${byCat.EX.passed}/${byCat.EX.total}`,
      mergeGatesRolesAndTokenBudgets: `${byCat.MG.passed}/${byCat.MG.total}`,
      structuredJsonEnvelopes: `${byCat.JS.passed}/${byCat.JS.total}`,
      parentheticalAndIgnoreGates: `${byCat.PR.passed}/${byCat.PR.total}`,
      containerCssGraphqlPerfAstDiag: `${byCat.AS.passed}/${byCat.AS.total}`,
      conflictRiskAndVerifyCommands: `${byCat.OR.passed}/${byCat.OR.total}`,
      yamlTicketEnvelopes: `${byCat.YM.passed}/${byCat.YM.total}`,
      xmlStructuredTagEnvelopes: `${byCat.XM.passed}/${byCat.XM.total}`,
      clauseCommaAnd32Ast18Diag: `${byCat.CM.passed}/${byCat.CM.total}`,
      readyLanesCriticalTokensRollback: `${byCat.RB.passed}/${byCat.RB.total}`,
      sarifAndHttpWireEnvelopes: `${byCat.SR.passed}/${byCat.SR.total}`,
      doubleNegationAndAsideGates: `${byCat.DN.passed}/${byCat.DN.total}`,
      extended36Ast21Diag16Cli: `${byCat.OT.passed}/${byCat.OT.total}`,
      handoffArtifactsAndTokenBudget: `${byCat.BG.passed}/${byCat.BG.total}`,
      ciTestReportAndNdjsonLogs: `${byCat.CT.passed}/${byCat.CT.total}`,
      comparativePreferenceAndDeprecation: `${byCat.PV.passed}/${byCat.PV.total}`,
      mcpBigqueryD3TokensFfmpegAstDiagCli: `${byCat.MC.passed}/${byCat.MC.total}`,
      criticalPathTimelineAndEscalation: `${byCat.CP.passed}/${byCat.CP.total}`,
      githubActionsAndOtelTraceEnvelopes: `${byCat.GA.passed}/${byCat.GA.total}`,
      offMigrationAndFrozenZoneGates: `${byCat.FZ.passed}/${byCat.FZ.total}`,
      extended44Ast27Diag24Cli: `${byCat.VG.passed}/${byCat.VG.total}`,
      cpmSlackFloatAndConcurrencyCap: `${byCat.SL.passed}/${byCat.SL.total}`,
      playwrightJsonAndGitlabCiEnvelopes: `${byCat.PW.passed}/${byCat.PW.total}`,
      readOnlyRefOutOfScopeAndRetireGates: `${byCat.RO.passed}/${byCat.RO.total}`,
      extended48Ast30Diag28Cli: `${byCat.SW.passed}/${byCat.SW.total}`,
      lptWorkerSlotsAndUtilization: `${byCat.LP.passed}/${byCat.LP.total}`,
      vitestJestAndCargoRustcEnvelopes: `${byCat.VJ.passed}/${byCat.VJ.total}`,
      vendorLockInKillSwitchAndOffLimits: `${byCat.LK.passed}/${byCat.LK.total}`,
      extended52Ast33Diag32Cli: `${byCat.CF.passed}/${byCat.CF.total}`,
      amdahlSerialBottleneckAndSlotTokens: `${byCat.AM.passed}/${byCat.AM.total}`,
      eslintBiomeAndTscCompilerEnvelopes: `${byCat.EB.passed}/${byCat.EB.total}`,
      shadowStubQuarantineAndTeamGates: `${byCat.QR.passed}/${byCat.QR.total}`,
      extended56Ast36Diag36Cli: `${byCat.RD.passed}/${byCat.RD.total}`,
      handoffBarriersAndWorkerLoadSkew: `${byCat.SK.passed}/${byCat.SK.total}`,
      pytestAndRuffMypyPyrightEnvelopes: `${byCat.PY.passed}/${byCat.PY.total}`,
      blackBoxVersionPinThirdPartyAndNoOpGates: `${byCat.BB.passed}/${byCat.BB.total}`,
      extended60Ast39Diag40Cli: `${byCat.CA.passed}/${byCat.CA.total}`,
      realizedSpeedupAndCritWorkShare: `${byCat.RS.passed}/${byCat.RS.total}`,
      goTestGolangciAndAppleIpsEnvelopes: `${byCat.GI.passed}/${byCat.GI.total}`,
      airGapLegacyShimAndCodeFreezeGates: `${byCat.AG.passed}/${byCat.AG.total}`,
      extended64Ast42Diag44Cli: `${byCat.DW.passed}/${byCat.DW.total}`,
      dagMaxSpeedupAndBottleneckRelief: `${byCat.DR.passed}/${byCat.DR.total}`,
      gradleMavenAndDepVulnEnvelopes: `${byCat.GM.passed}/${byCat.GM.total}`,
      splitPrNextSprintComplianceAndCanaryGates: `${byCat.SP.passed}/${byCat.SP.total}`,
      extended68Ast45Diag48Cli: `${byCat.AI.passed}/${byCat.AI.total}`,
      optimalAgentsAndTotalSlack: `${byCat.OA.passed}/${byCat.OA.total}`,
      xcodebuildSwiftAndLighthouseEnvelopes: `${byCat.XL.passed}/${byCat.XL.total}`,
      iceboxSunsetDarkLaunchAndMockBoundaryGates: `${byCat.IB.passed}/${byCat.IB.total}`,
      extended72Ast48Diag52Cli: `${byCat.TB.passed}/${byCat.TB.total}`,
      marginalAgentGainAndDagSaturation: `${byCat.SG.passed}/${byCat.SG.total}`,
      dockerBuildkitComposeAndSentryCrashlyticsEnvelopes: `${byCat.DC.passed}/${byCat.DC.total}`,
      stranglerFigTombstoneDeadPathAndSyntheticCanaryGates: `${byCat.SF.passed}/${byCat.SF.total}`,
      extended76Ast51Diag56Cli: `${byCat.TP.passed}/${byCat.TP.total}`,
      ceilingGapAndBottleneckShare: `${byCat.CG.passed}/${byCat.CG.total}`,
    },
    failures,
  };
  if (asJson) console.log(JSON.stringify(summary, null, 2));
  else printEvalBreakdownConsole(summary);
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}

const LEGACY_EXPORTS = {};
for (const n of [56, 72, 90, 108, 126, 144, 162, 180, 200, 224, 248, 272, 300, 328, 356, 384, 412, 440, 468, 496, 524, 552, 580, 608]) {
  LEGACY_EXPORTS[`ADVERSARIAL_${n}`] = ADVERSARIAL_636;
}
module.exports = { ...LEGACY_EXPORTS, ADVERSARIAL_636, runEvalSuite };

'use strict';
/**
 * skill-router-eval.cjs: 524-Case Deterministic Adversarial & Chaos Evaluation Runner for SKR4+ v5.8.0.
 * Evaluates 76 adversarial categories spanning Golden-24, Typos, 2-Beolsik IME, Phonetic Loanwords,
 * Unspaced Compounds, Negations, Atomic Jamo, Choseong, 60-Domain Code/Manifest/Rules/SAST/OTel/MCP/BQ/D3/Tokens/TanStack/GSAP/Pixi/R3F/SwiftUI/Rive/Upstash/DO/MV3/Fuzz/Deepgram/Compose/Algorand/RDKit/VisualDiff/CVSS/Solana/Cairo/Scanpy/Proptest ASTs,
 * 39-Domain Runtime/Security/Bundler/GPU/Pool/Auth/Stripe/OTel/BQ/MCP/FFmpeg/Vercel/Python/Expo/iOS/Upstash/Spark/ASan/Android/CDN/VisualDiff/GCSFuse/Composer/Zeroize/Dataflow/Dudect Diagnostics, 40-Domain CLI & Docs URLs,
 * 19-Format Envelopes (JSON/YAML/XML/Checklist/Transcript/SARIF/HTTP/JUnit-TAP/NDJSON/GitHub-Actions/OTel-Trace/Playwright-JSON/GitLab-CI/Vitest-Jest-JSON/Cargo-Rustc-JSON/ESLint-Biome-JSON/TSC-Compiler-Log/Pytest-Log/Ruff-Mypy-Pyright),
 * Comparative Preference, Deprecation, Off-Migration, Frozen-Zone, Read-Only, Out-of-Scope, Retire, Vendor-Lock-In, Kill-Switch, Shadow-Mode, Stub-Out, Quarantine, Cross-Team, Black-Box, Version-Pin, Third-Party & No-Op Gates,
 * Critical-Path Method (CPM) Slack Float, Token-Weighted LPT Worker-Slot Load Skew, Inter-Wave Handoff Barriers, Duration-Weighted Realized Speedup, Critical-Path Work Share, and Amdahl Bottleneck Subagent WorkPackets.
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

const ADVERSARIAL_524 = [
  ...CASES_1_TO_150,
  ...CASES_151_TO_248,
  ...CASES_249_TO_300,
  ...CASES_301_TO_356,
  ...CASES_357_TO_412,
  ...CASES_413_TO_440,
  ...CASES_441_TO_468,
  ...CASES_469_TO_496,
  ...CASES_497_TO_524,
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
      if (!ab || ab.estimatedWallClockSec !== 0 || ab.estimatedSequentialSec !== 0 || (ab.criticalPathLanes || []).length !== 0 || ab.workerUtilizationPct !== 0 || ab.workerLoadSkewPct !== 0 || ab.handoffBarrierCount !== 0 || ab.serialFractionPct !== 0 || ab.criticalPathWorkSharePct !== 0 || ab.realizedSpeedup !== 1 || ab.bottleneckLaneId !== null || ab.maxSlotTokens !== 0) {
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
  for (let i = 0; i < ADVERSARIAL_524.length; i += 1) {
    const tc = ADVERSARIAL_524[i];
    const outcome = evaluateCase(tc, routeInternal, route, routeBatch);
    const p = tc.id.replace(/\d+$/, '');
    byCat[p] = byCat[p] || { total: 0, passed: 0 };
    byCat[p].total += 1;
    if (outcome.pass) { passed += 1; byCat[p].passed += 1; }
    else failures.push({ id: tc.id, cat: tc.cat, q: tc.q || '[batch]', got: outcome.names, reason: outcome.reason });
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4+ Adversarial-524',
    passed,
    total: ADVERSARIAL_524.length,
    accuracyPct: Number(((passed / ADVERSARIAL_524.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_524.length).toFixed(3)),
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
    },
    failures,
  };
  if (asJson) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`[SKR4+ Adversarial-524] ${summary.passed}/${summary.total} (${summary.accuracyPct}%) in ${summary.totalEvalTimeMs} ms (${summary.avgQueryMs} ms/query)`);
    console.log(`  Golden-24: ${summary.breakdown.golden24} | Typos: ${summary.breakdown.severeTypos} | IME: ${summary.breakdown.imeMistypes} | Loanwords: ${summary.breakdown.koreanLoanwords} | Compounds: ${summary.breakdown.unspacedCompounds} | Negations: ${summary.breakdown.queryNegations} | Virtual+File: ${summary.breakdown.virtualAndFileGuards} | Acronym: ${summary.breakdown.acronymAndChaosGuards}`);
    console.log(`  Jamo-Fuzzy: ${summary.breakdown.koreanJamoTypos} | PhaseDAG: ${summary.breakdown.phaseDagAndTripleChaos} | Choseong: ${summary.breakdown.choseongAndShorthand} | Mixed+CompJamo: ${summary.breakdown.compoundJamoAndMixedGlue} | FileSym: ${summary.breakdown.fileSymbolAndChatterGuards} | ContrastivePivot: ${summary.breakdown.contrastivePivotAndMigration} | Chained2Stage: ${summary.breakdown.chainedTwoStageTransduction} | WaveDAG+LeafCwd: ${summary.breakdown.parallelWaveDagAndLeafCwd}`);
    console.log(`  StacktraceDiag: ${summary.breakdown.stacktraceDiagnostics} | MixedParticle+MultiNeg: ${summary.breakdown.mixedParticleAndMultiNeg} | PhoneticAcronym: ${summary.breakdown.phoneticAcronymAndTelemetry} | InlinePath+Slash: ${summary.breakdown.inlinePathAndSlashPins} | ScopedPhraseNeg: ${summary.breakdown.scopedNounPhraseNegation} | ExtDiag+Abbr: ${summary.breakdown.extendedDiagAndAbbrev} | CodeAST: ${summary.breakdown.codeAstFingerprints} | DeferGate: ${summary.breakdown.temporalDeferralGate} | Slash+Homonym: ${summary.breakdown.slashFocusAndHomonymGuard}`);
    console.log(`  UnifiedDiffPolarity: ${summary.breakdown.unifiedDiffPolarity} | DefectPreventionGuard: ${summary.breakdown.defectPreventionPolarity} | ManifestAST+PhaseLock: ${summary.breakdown.manifestAstAndPhaseLock} | SessionContinuity: ${summary.breakdown.multiTurnSessionContinuity} | LoadedDedup: ${summary.breakdown.loadedSkillDeduplication} | 19-AST+CodeFence: ${summary.breakdown.extended19AstAndCodeFence} | WorkPackets+Batch: ${summary.breakdown.subagentWorkPacketsAndBatch}`);
    console.log(`  ContrastiveRetention: ${summary.breakdown.contrastiveRetentionGates} | CLI+DocsURL: ${summary.breakdown.cliAndOfficialDocsUrls} | FileAffinityIsolation: ${summary.breakdown.fileAffinityWorktreeIsolation} | GluedColloquial+URL: ${summary.breakdown.gluedColloquialAndUrlChaos}`);
    console.log(`  ChecklistPolarity: ${summary.breakdown.checklistStatePolarity} | TranscriptSplitter: ${summary.breakdown.transcriptAutoTurnSplitter} | 24-AST+12-Diag: ${summary.breakdown.extended24AstAnd12Diag} | MergeGate+Role+Tokens: ${summary.breakdown.mergeGatesRolesAndTokenBudgets}`);
    console.log(`  JSONEnvelopes: ${summary.breakdown.structuredJsonEnvelopes} | Paren+IgnoreGates: ${summary.breakdown.parentheticalAndIgnoreGates} | 28-AST+15-Diag: ${summary.breakdown.containerCssGraphqlPerfAstDiag} | ConflictRisk+VerifyCmd: ${summary.breakdown.conflictRiskAndVerifyCommands}`);
    console.log(`  YAMLEnvelopes: ${summary.breakdown.yamlTicketEnvelopes} | XMLEnvelopes: ${summary.breakdown.xmlStructuredTagEnvelopes} | ClauseComma+32AST: ${summary.breakdown.clauseCommaAnd32Ast18Diag} | ReadyLanes+Rollback: ${summary.breakdown.readyLanesCriticalTokensRollback}`);
    console.log(`  SARIF+HTTPWire: ${summary.breakdown.sarifAndHttpWireEnvelopes} | DoubleNeg+Aside: ${summary.breakdown.doubleNegationAndAsideGates} | 36-AST+21-Diag+16-CLI: ${summary.breakdown.extended36Ast21Diag16Cli} | HandoffArtifacts+Budget: ${summary.breakdown.handoffArtifactsAndTokenBudget}`);
    console.log(`  JUnitTAP+NDJSON: ${summary.breakdown.ciTestReportAndNdjsonLogs} | PreferOver+Deprecate: ${summary.breakdown.comparativePreferenceAndDeprecation} | 40-AST+24-Diag+20-CLI: ${summary.breakdown.mcpBigqueryD3TokensFfmpegAstDiagCli} | CPMTimeline+Escalation: ${summary.breakdown.criticalPathTimelineAndEscalation}`);
    console.log(`  GHA+OTelTrace: ${summary.breakdown.githubActionsAndOtelTraceEnvelopes} | OffMigrate+Freeze: ${summary.breakdown.offMigrationAndFrozenZoneGates} | 44-AST+27-Diag+24-CLI: ${summary.breakdown.extended44Ast27Diag24Cli} | CPMSlack+ConcurrencyCap: ${summary.breakdown.cpmSlackFloatAndConcurrencyCap}`);
    console.log(`  PlaywrightJSON+GitLabCI: ${summary.breakdown.playwrightJsonAndGitlabCiEnvelopes} | ReadOnly+OutOfScope+Retire: ${summary.breakdown.readOnlyRefOutOfScopeAndRetireGates} | 48-AST+30-Diag+28-CLI: ${summary.breakdown.extended48Ast30Diag28Cli} | LPTWorkerSlots+Util: ${summary.breakdown.lptWorkerSlotsAndUtilization}`);
    console.log(`  VitestJest+CargoRustc: ${summary.breakdown.vitestJestAndCargoRustcEnvelopes} | LockIn+KillSwitch+OffLimits: ${summary.breakdown.vendorLockInKillSwitchAndOffLimits} | 52-AST+33-Diag+32-CLI: ${summary.breakdown.extended52Ast33Diag32Cli} | AmdahlSerial+Bottleneck+SlotTok: ${summary.breakdown.amdahlSerialBottleneckAndSlotTokens}`);
    console.log(`  ESLintBiome+TSCLog: ${summary.breakdown.eslintBiomeAndTscCompilerEnvelopes} | ShadowStub+Quarantine+Team: ${summary.breakdown.shadowStubQuarantineAndTeamGates} | 56-AST+36-Diag+36-CLI: ${summary.breakdown.extended56Ast36Diag36Cli} | HandoffBarriers+WorkerSkew: ${summary.breakdown.handoffBarriersAndWorkerLoadSkew}`);
    console.log(`  Pytest+RuffMypyPyright: ${summary.breakdown.pytestAndRuffMypyPyrightEnvelopes} | BlackBox+Pin+3rdParty+NoOp: ${summary.breakdown.blackBoxVersionPinThirdPartyAndNoOpGates} | 60-AST+39-Diag+40-CLI: ${summary.breakdown.extended60Ast39Diag40Cli} | RealizedSpeedup+CritShare: ${summary.breakdown.realizedSpeedupAndCritWorkShare}`);
    for (const f of failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
  }
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}

module.exports = {
  ADVERSARIAL_56: ADVERSARIAL_524,
  ADVERSARIAL_72: ADVERSARIAL_524,
  ADVERSARIAL_90: ADVERSARIAL_524,
  ADVERSARIAL_108: ADVERSARIAL_524,
  ADVERSARIAL_126: ADVERSARIAL_524,
  ADVERSARIAL_144: ADVERSARIAL_524,
  ADVERSARIAL_162: ADVERSARIAL_524,
  ADVERSARIAL_180: ADVERSARIAL_524,
  ADVERSARIAL_200: ADVERSARIAL_524,
  ADVERSARIAL_224: ADVERSARIAL_524,
  ADVERSARIAL_248: ADVERSARIAL_524,
  ADVERSARIAL_272: ADVERSARIAL_524,
  ADVERSARIAL_300: ADVERSARIAL_524,
  ADVERSARIAL_328: ADVERSARIAL_524,
  ADVERSARIAL_356: ADVERSARIAL_524,
  ADVERSARIAL_384: ADVERSARIAL_524,
  ADVERSARIAL_412: ADVERSARIAL_524,
  ADVERSARIAL_440: ADVERSARIAL_524,
  ADVERSARIAL_468: ADVERSARIAL_524,
  ADVERSARIAL_496: ADVERSARIAL_524,
  ADVERSARIAL_524,
  runEvalSuite,
};

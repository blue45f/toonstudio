'use strict';
/**
 * skill-router-eval-assertions.cjs: Execution DAG, LPT Worker-Slot, CPM Timeline,
 * Ceiling-Gap / Bottleneck-Share, and Realized-Save / Idle-Worker-Slot Conservation Law Assertions.
 * Extracted from `skill-router-eval.cjs` to keep every router module compact (<= 800 lines).
 */

function verifyEmptyBundleZeroInvariants(ab) {
  if (!ab) return false;
  return (
    ab.estimatedWallClockSec === 0
    && ab.estimatedSequentialSec === 0
    && ab.realizedSaveSec === 0
    && ab.idleWorkerSlotSec === 0
    && (ab.criticalPathLanes || []).length === 0
    && ab.workerUtilizationPct === 0
    && ab.workerLoadSkewPct === 0
    && ab.handoffBarrierCount === 0
    && ab.serialFractionPct === 0
    && ab.criticalPathWorkSharePct === 0
    && ab.realizedSpeedup === 1
    && ab.dagMaxSpeedup === 1
    && ab.bottleneckLaneId === null
    && ab.bottleneckReliefSec === 0
    && ab.bottleneckSharePct === 0
    && ab.recommendedParallelAgents === 0
    && ab.marginalAgentGainSec === 0
    && ab.dagSaturationPct === 0
    && ab.ceilingGapSec === 0
    && ab.totalSlackSec === 0
    && ab.maxSlotTokens === 0
  );
}

function verifyPlanAndPacketAssertions(tc, full, names, opts, routeInternalFn) {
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
    if (wall <= 0 || wall >= seq) return { pass: false, names, reason: `expected_wallclock_lt_seq:${wall}>=${seq}` };
  }
  if (tc.expectWallClockEqSeq) {
    const wall = full.activationBundle?.estimatedWallClockSec || 0;
    const seq = full.activationBundle?.estimatedSequentialSec || 0;
    if (wall <= 0 || wall !== seq) return { pass: false, names, reason: `expected_wallclock_eq_seq:${wall}!=${seq}` };
  }
  if (tc.expectMaxConcurrency !== undefined && full.activationBundle?.maxConcurrency !== tc.expectMaxConcurrency) {
    return { pass: false, names, reason: `max_concurrency_mismatch:${full.activationBundle?.maxConcurrency}:expected:${tc.expectMaxConcurrency}` };
  }
  if (tc.expectReadyLanesExact !== undefined) {
    const readyLen = (full.activationBundle?.readyLanes || []).length;
    if (readyLen !== tc.expectReadyLanesExact) return { pass: false, names, reason: `ready_lanes_exact_mismatch:${readyLen}!=${tc.expectReadyLanesExact}` };
  }
  if (tc.expectWorkerUtilExact !== undefined && full.activationBundle?.workerUtilizationPct !== tc.expectWorkerUtilExact) {
    return { pass: false, names, reason: `worker_util_exact_mismatch:${full.activationBundle?.workerUtilizationPct}!=${tc.expectWorkerUtilExact}` };
  }
  if (tc.expectWorkerUtilRange) {
    const [lo, hi] = tc.expectWorkerUtilRange;
    const u = full.activationBundle?.workerUtilizationPct;
    if (typeof u !== 'number' || u < lo || u > hi) return { pass: false, names, reason: `worker_util_out_of_range:${u}:expected:${lo}..${hi}` };
  }
  if (tc.expectSerialFractionExact !== undefined && full.activationBundle?.serialFractionPct !== tc.expectSerialFractionExact) {
    return { pass: false, names, reason: `serial_fraction_exact_mismatch:${full.activationBundle?.serialFractionPct}!=${tc.expectSerialFractionExact}` };
  }
  if (tc.expectSerialFractionRange) {
    const [lo, hi] = tc.expectSerialFractionRange;
    const sf = full.activationBundle?.serialFractionPct;
    if (typeof sf !== 'number' || sf < lo || sf > hi) return { pass: false, names, reason: `serial_fraction_out_of_range:${sf}:expected:${lo}..${hi}` };
  }
  if (tc.expectBottleneckNonNull && !full.activationBundle?.bottleneckLaneId) {
    return { pass: false, names, reason: 'missing_bottleneck_lane_id' };
  }
  if (tc.expectBottleneckOnCriticalPath) {
    const bId = full.activationBundle?.bottleneckLaneId;
    const cpLanes = full.activationBundle?.criticalPathLanes || [];
    if (!bId || !cpLanes.includes(bId)) return { pass: false, names, reason: `bottleneck_not_on_critical_path:${bId}:cp:${cpLanes.join(',')}` };
  }
  if (tc.expectBottleneckIsMaxCritDuration) {
    const bId = full.activationBundle?.bottleneckLaneId;
    const critPkts = (full.activationBundle?.workPackets || []).filter((p) => p.onCriticalPath);
    const chosen = critPkts.find((p) => p.laneId === bId);
    const maxCritDur = critPkts.reduce((m, p) => Math.max(m, p.estimatedDurationSec), 0);
    if (!chosen || chosen.estimatedDurationSec !== maxCritDur) return { pass: false, names, reason: `bottleneck_not_max_crit_duration:${bId}` };
  }
  if (tc.expectMaxSlotTokensLtTotal) {
    const slotMax = full.activationBundle?.maxSlotTokens || 0;
    const tot = full.activationBundle?.totalEstimatedContextTokens || 0;
    if (slotMax <= 0 || slotMax >= tot) return { pass: false, names, reason: `expected_max_slot_tokens_lt_total:${slotMax}>=${tot}` };
  }
  if (tc.expectMaxSlotTokensEqTotal) {
    const slotMax = full.activationBundle?.maxSlotTokens || 0;
    const tot = full.activationBundle?.totalEstimatedContextTokens || 0;
    if (slotMax <= 0 || slotMax !== tot) return { pass: false, names, reason: `expected_max_slot_tokens_eq_total:${slotMax}!=${tot}` };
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
    if (typeof sk !== 'number' || sk < lo || sk > hi) return { pass: false, names, reason: `worker_skew_out_of_range:${sk}:expected:${lo}..${hi}` };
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
    if (typeof rs !== 'number' || rs < lo || rs > hi) return { pass: false, names, reason: `realized_speedup_out_of_range:${rs}:expected:${lo}..${hi}` };
  }
  if (tc.expectCritWorkShareExact !== undefined && full.activationBundle?.criticalPathWorkSharePct !== tc.expectCritWorkShareExact) {
    return { pass: false, names, reason: `crit_work_share_exact_mismatch:${full.activationBundle?.criticalPathWorkSharePct}!=${tc.expectCritWorkShareExact}` };
  }
  if (tc.expectCritWorkShareRange) {
    const [lo, hi] = tc.expectCritWorkShareRange;
    const cs = full.activationBundle?.criticalPathWorkSharePct;
    if (typeof cs !== 'number' || cs < lo || cs > hi) return { pass: false, names, reason: `crit_work_share_out_of_range:${cs}:expected:${lo}..${hi}` };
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
    if (typeof dm !== 'number' || dm < lo || dm > hi) return { pass: false, names, reason: `dag_max_speedup_out_of_range:${dm}:expected:${lo}..${hi}` };
  }
  if (tc.expectDagMaxGtRealized) {
    const ab = full.activationBundle;
    if (!ab || !(ab.dagMaxSpeedup > ab.realizedSpeedup)) return { pass: false, names, reason: `expected_dag_max_gt_realized:${ab?.dagMaxSpeedup}<=${ab?.realizedSpeedup}` };
  }
  if (tc.expectDagMaxEqRealized) {
    const ab = full.activationBundle;
    if (!ab || ab.dagMaxSpeedup !== ab.realizedSpeedup) return { pass: false, names, reason: `expected_dag_max_eq_realized:${ab?.dagMaxSpeedup}!=${ab?.realizedSpeedup}` };
  }
  if (tc.expectBottleneckReliefExact !== undefined && full.activationBundle?.bottleneckReliefSec !== tc.expectBottleneckReliefExact) {
    return { pass: false, names, reason: `bottleneck_relief_exact_mismatch:${full.activationBundle?.bottleneckReliefSec}!=${tc.expectBottleneckReliefExact}` };
  }
  if (tc.expectBottleneckReliefPositive) {
    const br = full.activationBundle?.bottleneckReliefSec;
    if (typeof br !== 'number' || br <= 0) return { pass: false, names, reason: `expected_positive_bottleneck_relief:${br}` };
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
  if (tc.expectRealizedSaveExact !== undefined && full.activationBundle?.realizedSaveSec !== tc.expectRealizedSaveExact) {
    return { pass: false, names, reason: `realized_save_mismatch:${full.activationBundle?.realizedSaveSec}!=${tc.expectRealizedSaveExact}` };
  }
  if (tc.expectRealizedSavePositive && !((full.activationBundle?.realizedSaveSec || 0) > 0)) {
    return { pass: false, names, reason: `expected_positive_realized_save:${full.activationBundle?.realizedSaveSec}` };
  }
  if (tc.expectIdleSlotExact !== undefined && full.activationBundle?.idleWorkerSlotSec !== tc.expectIdleSlotExact) {
    return { pass: false, names, reason: `idle_slot_mismatch:${full.activationBundle?.idleWorkerSlotSec}!=${tc.expectIdleSlotExact}` };
  }
  if (tc.expectIdleSlotPositive && !((full.activationBundle?.idleWorkerSlotSec || 0) > 0)) {
    return { pass: false, names, reason: `expected_positive_idle_slot:${full.activationBundle?.idleWorkerSlotSec}` };
  }
  if (tc.expectIdleSlotGtTotalSlack && !((full.activationBundle?.idleWorkerSlotSec || 0) > (full.activationBundle?.totalSlackSec || 0))) {
    return { pass: false, names, reason: `expected_idle_slot_gt_total_slack:${full.activationBundle?.idleWorkerSlotSec}<=${full.activationBundle?.totalSlackSec}` };
  }
  if (tc.expectSaveAndIdleConservationInvariants) {
    const ab = full.activationBundle;
    if (!ab || typeof ab.realizedSaveSec !== 'number' || ab.realizedSaveSec < 0 || ab.estimatedWallClockSec + ab.realizedSaveSec !== ab.estimatedSequentialSec) {
      return { pass: false, names, reason: `wallclock_save_conservation_violated:${ab?.estimatedWallClockSec}+${ab?.realizedSaveSec}!=${ab?.estimatedSequentialSec}` };
    }
    if (typeof ab.idleWorkerSlotSec !== 'number' || ab.idleWorkerSlotSec < 0 || ab.estimatedSequentialSec + ab.idleWorkerSlotSec !== ab.maxConcurrency * ab.estimatedWallClockSec) {
      return { pass: false, names, reason: `worker_slot_capacity_conservation_violated:${ab.estimatedSequentialSec}+${ab.idleWorkerSlotSec}!=${ab.maxConcurrency}*${ab.estimatedWallClockSec}` };
    }
    if ((ab.realizedSpeedup === 1 && ab.realizedSaveSec !== 0) || (ab.realizedSpeedup > 1 && ab.realizedSaveSec <= 0)) {
      return { pass: false, names, reason: `realized_save_speedup_biconditional_violated:spd=${ab.realizedSpeedup}:save=${ab.realizedSaveSec}` };
    }
    if ((ab.maxConcurrency <= 1 && ab.idleWorkerSlotSec !== 0) || ab.idleWorkerSlotSec < ab.totalSlackSec) {
      return { pass: false, names, reason: `idle_slot_bounds_violated:conc=${ab.maxConcurrency}:idle=${ab.idleWorkerSlotSec}:slack=${ab.totalSlackSec}` };
    }
    if (routeInternalFn && ab.recommendedParallelAgents >= 2) {
      const atOpt = routeInternalFn(tc.q, { ...opts, maxParallelAgents: ab.recommendedParallelAgents, noCache: true });
      if (ab.realizedSaveSec + ab.ceilingGapSec !== (atOpt.activationBundle?.realizedSaveSec || 0)) {
        return { pass: false, names, reason: `total_parallel_savings_conservation_violated:${ab.realizedSaveSec}+${ab.ceilingGapSec}!=${atOpt.activationBundle?.realizedSaveSec}` };
      }
      const cap = ab.concurrencyCapApplied;
      if (cap !== null && cap < ab.recommendedParallelAgents) {
        const plusOne = routeInternalFn(tc.q, { ...opts, maxParallelAgents: cap + 1, noCache: true });
        if ((plusOne.activationBundle?.realizedSaveSec || 0) - ab.realizedSaveSec !== ab.marginalAgentGainSec) {
          return { pass: false, names, reason: `marginal_save_step_drift:${plusOne.activationBundle?.realizedSaveSec}-${ab.realizedSaveSec}!=${ab.marginalAgentGainSec}` };
        }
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
      if (typeof p.slackSec !== 'number' || p.slackSec < 0) return { pass: false, names, reason: `invalid_slack_sec:${p.laneId}:${p.slackSec}` };
      if (p.onCriticalPath && p.slackSec !== 0) return { pass: false, names, reason: `critical_packet_nonzero_slack:${p.laneId}:${p.slackSec}` };
      if (!p.onCriticalPath && p.slackSec <= 0) return { pass: false, names, reason: `non_critical_packet_zero_slack:${p.laneId}:${p.slackSec}` };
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
    if (pkts.length === 0 || (ab.estimatedWallClockSec || 0) <= 0) return { pass: false, names, reason: 'empty_timeline_packets' };
    const byLane = new Map(pkts.map((p) => [p.laneId, p]));
    let maxEnd = 0;
    for (let i = 0; i < pkts.length; i += 1) {
      const p = pkts[i];
      if (typeof p.startOffsetSec !== 'number' || typeof p.endOffsetSec !== 'number' || p.endOffsetSec <= p.startOffsetSec) {
        return { pass: false, names, reason: `invalid_packet_offsets:${p.laneId}` };
      }
      if (p.endOffsetSec - p.startOffsetSec !== p.estimatedDurationSec) return { pass: false, names, reason: `duration_offset_mismatch:${p.laneId}` };
      for (const depLane of p.dependsOnLanes || []) {
        const up = byLane.get(depLane);
        if (up && p.startOffsetSec < up.endOffsetSec) return { pass: false, names, reason: `timeline_precedence_violation:${depLane}->${p.laneId}` };
      }
      if (p.endOffsetSec > maxEnd) maxEnd = p.endOffsetSec;
    }
    if (maxEnd !== ab.estimatedWallClockSec) return { pass: false, names, reason: `wallclock_max_end_mismatch:${maxEnd}!=${ab.estimatedWallClockSec}` };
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
      if (!Array.isArray(p.producesArtifacts) || p.producesArtifacts.length === 0) return { pass: false, names, reason: `empty_produces_artifacts:${p.laneId}` };
      if (p.dependsOnLanes.length === 0 && p.consumesArtifacts.length !== 0) return { pass: false, names, reason: `ready_lane_must_consume_zero:${p.laneId}` };
      if (p.dependsOnLanes.length > 0 && p.consumesArtifacts.length === 0) return { pass: false, names, reason: `downstream_lane_missing_consumed_artifacts:${p.laneId}` };
    }
  }
  if (tc.expectReadyLanesMin) {
    const ready = full.activationBundle?.readyLanes || [];
    if (ready.length < tc.expectReadyLanesMin) return { pass: false, names, reason: `ready_lanes_short:${ready.length}<${tc.expectReadyLanesMin}` };
  }
  if (tc.expectCriticalTokensSubTotal) {
    const totalTok = full.activationBundle?.totalEstimatedContextTokens || 0;
    const critTok = full.activationBundle?.criticalPathTokens || 0;
    if (critTok <= 0 || critTok >= totalTok) return { pass: false, names, reason: `expected_critical_tokens_lt_total:${critTok}>=${totalTok}` };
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
  return null;
}

module.exports = {
  verifyEmptyBundleZeroInvariants,
  verifyPlanAndPacketAssertions,
};

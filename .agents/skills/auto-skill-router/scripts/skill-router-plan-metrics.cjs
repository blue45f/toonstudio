'use strict';
/**
 * skill-router-plan-metrics.cjs: Token-Weighted Graham LPT Multi-Wave CPM Scheduler & DAG Theoretical Metrics Synthesizer.
 * Computes:
 *   - Forward/Backward CPM timeline offsets (`startOffsetSec`, `endOffsetSec`, `slackSec`, `onCriticalPath`)
 *   - Graham LPT worker-slot assignment (`assignedWorkerSlot`, `workerUtilizationPct`, `workerLoadSkewPct`)
 *   - Amdahl single-active serial fraction (`serialFractionPct`), critical-path work share (`criticalPathWorkSharePct`)
 *   - Brent's Theorem unbounded concurrency speedup ceiling (`dagMaxSpeedup` = T_1 / T_inf)
 *   - Minimum saturating worker pool size (`recommendedParallelAgents` = min m >= 1 achieving T_inf for all k >= m)
 *   - Marginal +1 worker wall-clock gain (`marginalAgentGainSec` = max(0, T(m_eff) - T(m_eff + 1)))
 *   - DAG theoretical speedup ceiling saturation (`dagSaturationPct` = round(100 * T_inf / T_M), 100 iff T_M === T_inf)
 *   - DAG speedup ceiling wall-clock headroom (`ceilingGapSec` = max(0, T_M - T_inf), 0 iff dagSaturationPct === 100)
 *   - Realized parallel wall-clock savings (`realizedSaveSec` = max(0, T_1 - T_M), conservation: T_M + realizedSaveSec === T_1)
 *   - Provisioned idle worker-slot capacity (`idleWorkerSlotSec` = max(0, M * T_M - T_1), conservation: T_1 + idleWorkerSlotSec === M * T_M)
 *   - Critical-path bottleneck duration dominance (`bottleneckSharePct` = round(100 * bottleneckDur / T_M))
 *   - Total non-critical float slack buffer (`totalSlackSec` = sum of packet slackSec)
 *   - Counterfactual 2-way sharding relief (`bottleneckLaneId`, `bottleneckReliefSec`)
 */

function computeWaveLptSpan(wPkts, slotCount, overrideLaneId = null, overrideDur = 0) {
  if (!wPkts || wPkts.length === 0 || slotCount <= 0) return 0;
  const effSlots = Math.min(slotCount, wPkts.length);
  const slotLoads = new Array(effSlots).fill(0);
  const durs = wPkts.map((p) => (p.laneId === overrideLaneId ? overrideDur : p.estimatedDurationSec));
  const order = wPkts.map((_, idx) => idx);
  if (wPkts.length > effSlots && effSlots > 1) {
    order.sort((a, b) => (durs[b] - durs[a]) || (wPkts[b].estimatedContextTokens - wPkts[a].estimatedContextTokens) || (a - b));
  }
  for (let k = 0; k < order.length; k += 1) {
    const idx = order[k];
    let bestSlot = 0;
    for (let s = 1; s < effSlots; s += 1) if (slotLoads[s] < slotLoads[bestSlot]) bestSlot = s;
    slotLoads[bestSlot] += durs[idx];
  }
  let span = 0;
  for (let s = 0; s < effSlots; s += 1) if (slotLoads[s] > span) span = slotLoads[s];
  return span;
}

function computeParallelScalingProfile(
  wavePacketsMap,
  maxWave,
  maxUnboundedWaveWidth,
  unboundedCriticalSec,
  concurrencyCapApplied = null,
  runningWallClockSec = 0,
) {
  if (maxWave <= 0 || maxUnboundedWaveWidth <= 0) {
    return { recommendedParallelAgents: 0, marginalAgentGainSec: 0, dagSaturationPct: 0, ceilingGapSec: 0 };
  }
  if (maxUnboundedWaveWidth === 1) {
    return { recommendedParallelAgents: 1, marginalAgentGainSec: 0, dagSaturationPct: 100, ceilingGapSec: 0 };
  }
  const spansByCap = new Array(maxUnboundedWaveWidth + 1).fill(0);
  for (let m = 1; m <= maxUnboundedWaveWidth; m += 1) {
    let totalMakespan = 0;
    for (let w = 1; w <= maxWave; w += 1) {
      const wPkts = wavePacketsMap.get(w);
      if (wPkts && wPkts.length > 0) {
        totalMakespan += computeWaveLptSpan(wPkts, m);
      }
    }
    spansByCap[m] = totalMakespan;
  }
  let recommendedParallelAgents = maxUnboundedWaveWidth;
  for (let m = 1; m <= maxUnboundedWaveWidth; m += 1) {
    let allAtCeiling = true;
    for (let k = m; k <= maxUnboundedWaveWidth; k += 1) {
      if (spansByCap[k] > unboundedCriticalSec) {
        allAtCeiling = false;
        break;
      }
    }
    if (allAtCeiling) {
      recommendedParallelAgents = m;
      break;
    }
  }
  const curEff = concurrencyCapApplied !== null
    ? Math.max(1, Math.min(concurrencyCapApplied, maxUnboundedWaveWidth))
    : maxUnboundedWaveWidth;
  const curSpan = runningWallClockSec > 0 ? runningWallClockSec : spansByCap[curEff];
  const marginalAgentGainSec = curEff < maxUnboundedWaveWidth
    ? Math.max(0, curSpan - spansByCap[curEff + 1])
    : 0;
  const ceilingGapSec = (curSpan > 0 && unboundedCriticalSec > 0)
    ? Math.max(0, curSpan - unboundedCriticalSec)
    : 0;
  const dagSaturationPct = (curSpan <= 0 || unboundedCriticalSec <= 0)
    ? 0
    : (ceilingGapSec === 0
      ? 100
      : Math.min(99, Math.max(1, Math.round((unboundedCriticalSec / curSpan) * 100))));
  return { recommendedParallelAgents, marginalAgentGainSec, dagSaturationPct, ceilingGapSec };
}

function computeRecommendedParallelAgents(wavePacketsMap, maxWave, maxUnboundedWaveWidth, unboundedCriticalSec) {
  return computeParallelScalingProfile(wavePacketsMap, maxWave, maxUnboundedWaveWidth, unboundedCriticalSec).recommendedParallelAgents;
}

function scheduleWavesAndComputeDagMetrics({
  results,
  steps,
  rawPackets,
  wavePacketsMap,
  waveMaxTokens,
  maxWave,
  maxConcurrency,
  concurrencyCapApplied,
  totalEstimatedContextTokens,
  estimatedSequentialSec,
  contextBudgetTokens,
  estimateSkillContextTokens,
}) {
  let runningWallClockSec = 0;
  let unboundedCriticalSec = 0;
  let maxUnboundedWaveWidth = 0;
  const waveActualSpanMap = new Map();
  const scheduledMeta = new Map();

  for (let w = 1; w <= maxWave; w += 1) {
    const wPkts = wavePacketsMap.get(w) || [];
    if (wPkts.length === 0) continue;
    if (wPkts.length > maxUnboundedWaveWidth) maxUnboundedWaveWidth = wPkts.length;
    let waveUnboundedMax = 0;
    for (let i = 0; i < wPkts.length; i += 1) {
      if (wPkts[i].estimatedDurationSec > waveUnboundedMax) waveUnboundedMax = wPkts[i].estimatedDurationSec;
    }
    unboundedCriticalSec += waveUnboundedMax;
    const slotCount = concurrencyCapApplied !== null
      ? Math.min(concurrencyCapApplied, wPkts.length)
      : wPkts.length;
    const slotAvail = new Array(slotCount).fill(runningWallClockSec);
    const assignedSlots = new Array(wPkts.length);
    const starts = new Array(wPkts.length);
    const ends = new Array(wPkts.length);
    const order = wPkts.map((_, idx) => idx);
    if (wPkts.length > slotCount && slotCount > 1) {
      order.sort((a, b) =>
        (wPkts[b].estimatedDurationSec - wPkts[a].estimatedDurationSec)
        || (wPkts[b].estimatedContextTokens - wPkts[a].estimatedContextTokens)
        || (a - b),
      );
    }
    for (let k = 0; k < order.length; k += 1) {
      const idx = order[k];
      let bestSlot = 0;
      for (let s = 1; s < slotCount; s += 1) {
        if (slotAvail[s] < slotAvail[bestSlot]) bestSlot = s;
      }
      const stSec = slotAvail[bestSlot];
      const endSec = stSec + wPkts[idx].estimatedDurationSec;
      slotAvail[bestSlot] = endSec;
      assignedSlots[idx] = bestSlot;
      starts[idx] = stSec;
      ends[idx] = endSec;
    }
    let waveFinish = runningWallClockSec;
    for (let s = 0; s < slotCount; s += 1) {
      if (slotAvail[s] > waveFinish) waveFinish = slotAvail[s];
    }
    waveActualSpanMap.set(w, waveFinish - runningWallClockSec);
    for (let i = 0; i < wPkts.length; i += 1) {
      const slotEnd = slotAvail[assignedSlots[i]];
      const slackSec = Math.max(0, waveFinish - slotEnd);
      scheduledMeta.set(wPkts[i].laneId, {
        assignedWorkerSlot: assignedSlots[i] + 1,
        startOffsetSec: starts[i],
        endOffsetSec: ends[i],
        slackSec,
        onCriticalPath: slackSec === 0,
      });
    }
    runningWallClockSec = waveFinish;
  }

  const criticalPathLanes = [];
  const readyLanes = [];
  let totalSlackSec = 0;
  const workPackets = rawPackets.map((pkt) => {
    const sched = scheduledMeta.get(pkt.laneId) || {
      assignedWorkerSlot: 1,
      startOffsetSec: 0,
      endOffsetSec: pkt.estimatedDurationSec,
      slackSec: 0,
      onCriticalPath: true,
    };
    totalSlackSec += sched.slackSec || 0;
    if (sched.onCriticalPath) criticalPathLanes.push(pkt.laneId);
    if (pkt.dependsOnLanes.length === 0 && sched.startOffsetSec === 0) {
      readyLanes.push(pkt.laneId);
    }
    return {
      ...pkt,
      assignedWorkerSlot: sched.assignedWorkerSlot,
      startOffsetSec: sched.startOffsetSec,
      endOffsetSec: sched.endOffsetSec,
      slackSec: sched.slackSec,
      onCriticalPath: sched.onCriticalPath,
    };
  });

  let totalTokens = totalEstimatedContextTokens;
  let seqSec = estimatedSequentialSec;
  let criticalPathTokens = 0;
  let maxSlotTokens = 0;
  let bottleneckLaneId = null;
  let bottleneckReliefSec = 0;
  let bottleneckSharePct = 0;
  let serialFractionPct = 0;
  let recommendedParallelAgents = 0;
  let marginalAgentGainSec = 0;
  let dagSaturationPct = 0;
  let ceilingGapSec = 0;

  if (steps.length === 0) {
    for (let i = 0; i < results.length; i += 1) {
      const estTok = estimateSkillContextTokens(results[i]);
      totalTokens += estTok;
      seqSec += 60;
    }
    criticalPathTokens = totalTokens;
    maxSlotTokens = totalTokens;
    runningWallClockSec = seqSec;
    unboundedCriticalSec = seqSec;
    serialFractionPct = results.length > 0 ? 100 : 0;
    recommendedParallelAgents = results.length > 0 ? 1 : 0;
    marginalAgentGainSec = 0;
    dagSaturationPct = results.length > 0 ? 100 : 0;
    ceilingGapSec = 0;
    bottleneckSharePct = results.length > 0 ? Math.min(100, Math.max(1, Math.round(100 / results.length))) : 0;
  } else {
    const scaling = computeParallelScalingProfile(
      wavePacketsMap,
      maxWave,
      maxUnboundedWaveWidth,
      unboundedCriticalSec,
      concurrencyCapApplied,
      runningWallClockSec,
    );
    recommendedParallelAgents = scaling.recommendedParallelAgents;
    marginalAgentGainSec = scaling.marginalAgentGainSec;
    dagSaturationPct = scaling.dagSaturationPct;
    ceilingGapSec = scaling.ceilingGapSec;
    for (const wt of waveMaxTokens.values()) criticalPathTokens += wt;
    const slotTokens = new Map();
    let bestBottleneck = null;
    const sweepEvents = [];
    for (let i = 0; i < workPackets.length; i += 1) {
      const p = workPackets[i];
      const sTok = (slotTokens.get(p.assignedWorkerSlot) || 0) + (p.estimatedContextTokens || 0);
      slotTokens.set(p.assignedWorkerSlot, sTok);
      if (sTok > maxSlotTokens) maxSlotTokens = sTok;
      if (p.onCriticalPath || !bestBottleneck) {
        if (
          !bestBottleneck
          || (!bestBottleneck.onCriticalPath && p.onCriticalPath)
          || (bestBottleneck.onCriticalPath === p.onCriticalPath && (
            p.estimatedDurationSec > bestBottleneck.estimatedDurationSec
            || (p.estimatedDurationSec === bestBottleneck.estimatedDurationSec && p.estimatedContextTokens > bestBottleneck.estimatedContextTokens)
          ))
        ) {
          bestBottleneck = p;
        }
      }
      sweepEvents.push([p.startOffsetSec, 1], [p.endOffsetSec, -1]);
    }
    bottleneckLaneId = bestBottleneck ? bestBottleneck.laneId : null;
    if (bestBottleneck) {
      if (runningWallClockSec > 0) {
        bottleneckSharePct = Math.min(
          100,
          Math.max(1, Math.round((bestBottleneck.estimatedDurationSec / runningWallClockSec) * 100)),
        );
      }
      const bWave = bestBottleneck.wave;
      const bWavePkts = wavePacketsMap.get(bWave) || [];
      const origSpan = waveActualSpanMap.get(bWave) || 0;
      if (bWavePkts.length > 0 && origSpan > 0) {
        const bSlots = concurrencyCapApplied !== null ? Math.min(concurrencyCapApplied, bWavePkts.length) : bWavePkts.length;
        const shardedDur = Math.max(1, Math.ceil(bestBottleneck.estimatedDurationSec / 2));
        const relievedSpan = computeWaveLptSpan(bWavePkts, bSlots, bestBottleneck.laneId, shardedDur);
        bottleneckReliefSec = Math.max(0, origSpan - relievedSpan);
      }
    }
    if (runningWallClockSec > 0 && sweepEvents.length > 0) {
      sweepEvents.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
      let active = 0;
      let singleActiveSec = 0;
      for (let i = 0; i < sweepEvents.length; i += 1) {
        active += sweepEvents[i][1];
        if (i + 1 < sweepEvents.length && sweepEvents[i + 1][0] > sweepEvents[i][0] && active === 1) {
          singleActiveSec += sweepEvents[i + 1][0] - sweepEvents[i][0];
        }
      }
      serialFractionPct = Math.min(100, Math.max(0, Math.round((singleActiveSec / runningWallClockSec) * 100)));
    }
  }

  const budgetUtilizationPct = contextBudgetTokens && contextBudgetTokens > 0
    ? Math.round((totalTokens / contextBudgetTokens) * 100)
    : null;
  const effectiveWaves = maxWave || results.length;
  const handoffBarrierCount = Math.max(0, effectiveWaves - 1);
  const totalSteps = steps.length > 0 ? steps.length : results.length;
  const parallelSpeedup = effectiveWaves > 0 ? Number((totalSteps / effectiveWaves).toFixed(2)) : 1;
  const realizedSpeedup = runningWallClockSec > 0 ? Number((seqSec / runningWallClockSec).toFixed(2)) : 1;
  const dagMaxSpeedup = unboundedCriticalSec > 0 ? Number((seqSec / unboundedCriticalSec).toFixed(2)) : 1;
  let critWorkSec = 0;
  for (let i = 0; i < workPackets.length; i += 1) {
    if (workPackets[i].onCriticalPath) critWorkSec += workPackets[i].estimatedDurationSec || 0;
  }
  const criticalPathWorkSharePct = seqSec > 0
    ? (workPackets.length > 0 ? Math.min(100, Math.max(0, Math.round((critWorkSec / seqSec) * 100))) : 100)
    : 0;
  const effectiveMaxConcurrency = steps.length > 0
    ? (concurrencyCapApplied !== null ? Math.min(maxConcurrency, concurrencyCapApplied) : maxConcurrency)
    : 1;
  const realizedSaveSec = Math.max(0, seqSec - runningWallClockSec);
  const idleWorkerSlotSec = (runningWallClockSec > 0 && effectiveMaxConcurrency > 0)
    ? Math.max(0, effectiveMaxConcurrency * runningWallClockSec - seqSec)
    : 0;
  const workerUtilizationPct = (runningWallClockSec > 0 && effectiveMaxConcurrency > 0)
    ? Math.min(100, Math.round((seqSec / (effectiveMaxConcurrency * runningWallClockSec)) * 100))
    : 0;
  let workerLoadSkewPct = 0;
  if (effectiveMaxConcurrency >= 2 && workPackets.length > 0) {
    const slotDurations = new Array(effectiveMaxConcurrency).fill(0);
    for (let i = 0; i < workPackets.length; i += 1) {
      const slotIdx = Math.max(0, Math.min(effectiveMaxConcurrency - 1, (workPackets[i].assignedWorkerSlot || 1) - 1));
      slotDurations[slotIdx] += workPackets[i].estimatedDurationSec || 0;
    }
    let maxSlotSec = 0;
    let minSlotSec = Infinity;
    for (let s = 0; s < effectiveMaxConcurrency; s += 1) {
      if (slotDurations[s] > maxSlotSec) maxSlotSec = slotDurations[s];
      if (slotDurations[s] < minSlotSec) minSlotSec = slotDurations[s];
    }
    if (maxSlotSec > 0 && minSlotSec < maxSlotSec) {
      workerLoadSkewPct = Math.min(100, Math.max(0, Math.round(((maxSlotSec - minSlotSec) / maxSlotSec) * 100)));
    }
  }

  return {
    parallelWaves: effectiveWaves,
    handoffBarrierCount,
    maxConcurrency: effectiveMaxConcurrency,
    concurrencyCapApplied,
    recommendedParallelAgents,
    marginalAgentGainSec,
    dagSaturationPct,
    ceilingGapSec,
    workerUtilizationPct,
    workerLoadSkewPct,
    serialFractionPct,
    criticalPathWorkSharePct,
    bottleneckLaneId,
    bottleneckReliefSec,
    bottleneckSharePct,
    criticalPathSteps: effectiveWaves,
    parallelSpeedup,
    realizedSpeedup,
    dagMaxSpeedup,
    totalEstimatedContextTokens: totalTokens,
    criticalPathTokens,
    maxSlotTokens,
    contextBudgetTokens: contextBudgetTokens ?? null,
    budgetUtilizationPct,
    estimatedSequentialSec: seqSec,
    estimatedWallClockSec: runningWallClockSec,
    realizedSaveSec,
    idleWorkerSlotSec,
    totalSlackSec,
    criticalPathLanes,
    readyLanes,
    workPackets,
  };
}

module.exports = {
  computeWaveLptSpan,
  computeParallelScalingProfile,
  computeRecommendedParallelAgents,
  scheduleWavesAndComputeDagMetrics,
};

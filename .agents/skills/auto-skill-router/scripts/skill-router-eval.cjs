'use strict';
/**
 * skill-router-eval.cjs: 248-Case Deterministic Adversarial & Chaos Evaluation Runner for SKR4+ v4.8.0.
 * Evaluates 36 adversarial categories spanning Golden-24, Typos, 2-Beolsik IME, Phonetic Loanwords,
 * Unspaced Compounds, Negations, Atomic Jamo, Choseong, 19-Domain Code ASTs, Markdown Code-Fences,
 * Unified Git Diff (+/-) Polarity, Defect-Prevention Polarity Guards, Multi-Turn Session Continuity,
 * Submodular Loaded-Skill Deduplication, Bilingual Contrastive Retention Gates, 12-Domain CLI & Docs URLs,
 * File-Affinity Subagent WorkPackets (`isolationMode` + `scopedFiles`), and Chained Batch Routing.
 */
const path = require('node:path');
const { CASES_1_TO_150 } = require(path.join(__dirname, 'skill-router-eval-cases.cjs'));
const { CASES_151_TO_248 } = require(path.join(__dirname, 'skill-router-eval-modern.cjs'));

const ADVERSARIAL_248 = [...CASES_1_TO_150, ...CASES_151_TO_248];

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
      negatedTargets: [],
      dedupedLoadedSkills: [],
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
  if (tc.expectEmpty) {
    const emptyOk = res.length === 0 && !full.sessionCarryoverUsed && (!opts.plan || (full.executionPlan || []).length === 0);
    return { pass: emptyOk, names, reason: emptyOk ? 'clean_abstain' : `unexpected_hit:${names.join(',')}` };
  }
  if (res.length === 0) return { pass: false, names, reason: 'empty_results' };
  if (tc.expectMaxCount && res.length > tc.expectMaxCount) return { pass: false, names, reason: `exceeded_max_count:${res.length}>${tc.expectMaxCount}:${names.join(',')}` };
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
    return { pass: false, names, reason: `missing_negated:${tc.expectNegated}` };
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
  for (let i = 0; i < ADVERSARIAL_248.length; i += 1) {
    const tc = ADVERSARIAL_248[i];
    const outcome = evaluateCase(tc, routeInternal, route, routeBatch);
    const p = tc.id.replace(/\d+$/, '');
    byCat[p] = byCat[p] || { total: 0, passed: 0 };
    byCat[p].total += 1;
    if (outcome.pass) { passed += 1; byCat[p].passed += 1; }
    else failures.push({ id: tc.id, cat: tc.cat, q: tc.q || '[batch]', got: outcome.names, reason: outcome.reason });
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4+ Adversarial-248',
    passed,
    total: ADVERSARIAL_248.length,
    accuracyPct: Number(((passed / ADVERSARIAL_248.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_248.length).toFixed(3)),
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
    },
    failures,
  };
  if (asJson) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`[SKR4+ Adversarial-248] ${summary.passed}/${summary.total} (${summary.accuracyPct}%) in ${summary.totalEvalTimeMs} ms (${summary.avgQueryMs} ms/query)`);
    console.log(`  Golden-24: ${summary.breakdown.golden24} | Typos: ${summary.breakdown.severeTypos} | IME: ${summary.breakdown.imeMistypes} | Loanwords: ${summary.breakdown.koreanLoanwords} | Compounds: ${summary.breakdown.unspacedCompounds} | Negations: ${summary.breakdown.queryNegations} | Virtual+File: ${summary.breakdown.virtualAndFileGuards} | Acronym: ${summary.breakdown.acronymAndChaosGuards}`);
    console.log(`  Jamo-Fuzzy: ${summary.breakdown.koreanJamoTypos} | PhaseDAG: ${summary.breakdown.phaseDagAndTripleChaos} | Choseong: ${summary.breakdown.choseongAndShorthand} | Mixed+CompJamo: ${summary.breakdown.compoundJamoAndMixedGlue} | FileSym: ${summary.breakdown.fileSymbolAndChatterGuards} | ContrastivePivot: ${summary.breakdown.contrastivePivotAndMigration} | Chained2Stage: ${summary.breakdown.chainedTwoStageTransduction} | WaveDAG+LeafCwd: ${summary.breakdown.parallelWaveDagAndLeafCwd}`);
    console.log(`  StacktraceDiag: ${summary.breakdown.stacktraceDiagnostics} | MixedParticle+MultiNeg: ${summary.breakdown.mixedParticleAndMultiNeg} | PhoneticAcronym: ${summary.breakdown.phoneticAcronymAndTelemetry} | InlinePath+Slash: ${summary.breakdown.inlinePathAndSlashPins} | ScopedPhraseNeg: ${summary.breakdown.scopedNounPhraseNegation} | ExtDiag+Abbr: ${summary.breakdown.extendedDiagAndAbbrev} | CodeAST: ${summary.breakdown.codeAstFingerprints} | DeferGate: ${summary.breakdown.temporalDeferralGate} | Slash+Homonym: ${summary.breakdown.slashFocusAndHomonymGuard}`);
    console.log(`  UnifiedDiffPolarity: ${summary.breakdown.unifiedDiffPolarity} | DefectPreventionGuard: ${summary.breakdown.defectPreventionPolarity} | ManifestAST+PhaseLock: ${summary.breakdown.manifestAstAndPhaseLock} | SessionContinuity: ${summary.breakdown.multiTurnSessionContinuity} | LoadedDedup: ${summary.breakdown.loadedSkillDeduplication} | 19-AST+CodeFence: ${summary.breakdown.extended19AstAndCodeFence} | WorkPackets+Batch: ${summary.breakdown.subagentWorkPacketsAndBatch}`);
    console.log(`  ContrastiveRetention: ${summary.breakdown.contrastiveRetentionGates} | CLI+DocsURL: ${summary.breakdown.cliAndOfficialDocsUrls} | FileAffinityIsolation: ${summary.breakdown.fileAffinityWorktreeIsolation} | GluedColloquial+URL: ${summary.breakdown.gluedColloquialAndUrlChaos}`);
    for (const f of failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
  }
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}

module.exports = {
  ADVERSARIAL_56: ADVERSARIAL_248,
  ADVERSARIAL_72: ADVERSARIAL_248,
  ADVERSARIAL_90: ADVERSARIAL_248,
  ADVERSARIAL_108: ADVERSARIAL_248,
  ADVERSARIAL_126: ADVERSARIAL_248,
  ADVERSARIAL_144: ADVERSARIAL_248,
  ADVERSARIAL_162: ADVERSARIAL_248,
  ADVERSARIAL_180: ADVERSARIAL_248,
  ADVERSARIAL_200: ADVERSARIAL_248,
  ADVERSARIAL_224: ADVERSARIAL_248,
  ADVERSARIAL_248,
  runEvalSuite,
};

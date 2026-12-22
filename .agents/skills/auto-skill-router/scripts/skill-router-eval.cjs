'use strict';
/**
 * skill-router-eval.cjs: 664-Case Deterministic Adversarial & Chaos Evaluation Runner for SKR4+ v6.3.0.
 * Evaluates 96 adversarial categories spanning 29-Format Envelopes (adding Kubernetes Kubectl/Helm & Terraform/OpenTofu IaC),
 * Ring-Fenced/Sunset-Adapter/Traffic-Drain/Cold-Archive Gates, 80-Domain ASTs, 54-Domain Diagnostics, 60-Domain CLIs,
 * and Realized Wall-Clock Savings (`realizedSaveSec`) + Idle Worker-Slot Capacity (`idleWorkerSlotSec`) LPT WorkPackets.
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
const { CASES_609_TO_636 } = require(path.join(__dirname, 'skill-router-eval-cloud.cjs'));
const { CASES_637_TO_664, printEvalBreakdownConsole } = require(path.join(__dirname, 'skill-router-eval-infra.cjs'));
const { verifyEmptyBundleZeroInvariants, verifyPlanAndPacketAssertions } = require(path.join(__dirname, 'skill-router-eval-assertions.cjs'));

const ADVERSARIAL_664 = [
  ...CASES_1_TO_150, ...CASES_151_TO_248, ...CASES_249_TO_300, ...CASES_301_TO_356,
  ...CASES_357_TO_412, ...CASES_413_TO_440, ...CASES_441_TO_468, ...CASES_469_TO_496,
  ...CASES_497_TO_524, ...CASES_525_TO_552, ...CASES_553_TO_580, ...CASES_581_TO_608,
  ...CASES_609_TO_636, ...CASES_637_TO_664,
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
    if (tc.expectZeroTimelineOnEmpty && !verifyEmptyBundleZeroInvariants(full.activationBundle)) {
      return { pass: false, names, reason: 'expected_zero_timeline_on_empty' };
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
  const planErr = verifyPlanAndPacketAssertions(tc, full, names, opts, routeInternalFn);
  if (planErr) return planErr;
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
  for (let i = 0; i < ADVERSARIAL_664.length; i += 1) {
    const tc = ADVERSARIAL_664[i];
    const outcome = evaluateCase(tc, routeInternal, route, routeBatch);
    const p = tc.id.replace(/\d+$/, '');
    byCat[p] = byCat[p] || { total: 0, passed: 0 };
    byCat[p].total += 1;
    if (outcome.pass) { passed += 1; byCat[p].passed += 1; }
    else failures.push({ id: tc.id, cat: tc.cat, q: tc.q || '[batch]', got: outcome.names, reason: outcome.reason });
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4+ Adversarial-664',
    passed,
    total: ADVERSARIAL_664.length,
    accuracyPct: Number(((passed / ADVERSARIAL_664.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_664.length).toFixed(3)),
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
      kubernetesKubectlAndTerraformIacEnvelopes: `${byCat.KT.passed}/${byCat.KT.total}`,
      ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates: `${byCat.RF.passed}/${byCat.RF.total}`,
      extended80Ast54Diag60Cli: `${byCat.AC.passed}/${byCat.AC.total}`,
      realizedSaveAndIdleWorkerSlot: `${byCat.SI.passed}/${byCat.SI.total}`,
    },
    failures,
  };
  if (asJson) console.log(JSON.stringify(summary, null, 2));
  else printEvalBreakdownConsole(summary);
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}

const LEGACY_EXPORTS = {};
for (const n of [56, 72, 90, 108, 126, 144, 162, 180, 200, 224, 248, 272, 300, 328, 356, 384, 412, 440, 468, 496, 524, 552, 580, 608, 636]) {
  LEGACY_EXPORTS[`ADVERSARIAL_${n}`] = ADVERSARIAL_664;
}
module.exports = { ...LEGACY_EXPORTS, ADVERSARIAL_664, runEvalSuite };

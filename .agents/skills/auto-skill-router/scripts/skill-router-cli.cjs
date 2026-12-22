'use strict';
/**
 * skill-router-cli.cjs: Modular CLI runner for SKR4+ v6.3.0 (`build`, `route`, `plan`, `explain`,
 * `eval`, `bench`, `mcp`, `stream`, `daemon`). Extracted to keep `skill-router.cjs` compact.
 */
const fs = require('node:fs');
const path = require('node:path');

function runRouterCli(argv, deps) {
  const {
    entryFilename, realDir, resolvePaths, buildIndex, loadBinaryIndex,
    compileVirtual, decodeFolderTupleFast, route, routeInternal, routeBatch,
    runBuiltInBench, runMcpServer, runStreamServer, runDaemonWorker, handleDaemonCmd,
  } = deps;
  const args = argv.slice(2);
  const cmd = args[0];
  if (cmd === '__daemon__') { runDaemonWorker({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'stream') { runStreamServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'mcp') { runMcpServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal, routeBatch }); return; }
  if (!cmd || cmd === 'build') { buildIndex(resolvePaths(), false, args.includes('--full')); return; }
  if (cmd === 'bench') { runBuiltInBench({ loadBinaryIndex, compileVirtual, decodeFolderTupleFast, route }); return; }
  if (cmd === 'eval') { require(path.join(realDir, 'skill-router-eval.cjs')).runEvalSuite({ route, routeInternal, routeBatch, loadBinaryIndex }, args.includes('--json')); return; }
  if (cmd === 'daemon') { handleDaemonCmd(fs.realpathSync(entryFilename), args[1] || 'status', args.slice(2), routeInternal); return; }
  if (cmd === 'route' || cmd === 'explain' || cmd === 'plan') {
    let topK = cmd === 'plan' ? 4 : 3, asJson = false, capsule = false, useMmr = true, gemini = false;
    let wantPlan = cmd === 'plan', noCache = false, gitChanged = false, chainSession = false;
    let cwd = null, files = null, alreadyLoadedSkills = null, priorQuery = null, minScore, maxContextTokens, maxParallelAgents;
    const batchQueries = [], qParts = [];
    for (let i = 1; i < args.length; i += 1) {
      const a = args[i];
      if (a === '--top' && i + 1 < args.length) topK = Math.max(1, Number.parseInt(args[++i], 10) || 3);
      else if (a === '--cwd' && i + 1 < args.length) cwd = args[++i];
      else if (a === '--files' && i + 1 < args.length) files = args[++i];
      else if (a === '--loaded' && i + 1 < args.length) alreadyLoadedSkills = args[++i];
      else if (a === '--prior' && i + 1 < args.length) priorQuery = args[++i];
      else if (a === '--min-score' && i + 1 < args.length) minScore = Number.parseFloat(args[++i]);
      else if ((a === '--budget' || a === '--max-tokens') && i + 1 < args.length) maxContextTokens = Number.parseInt(args[++i], 10);
      else if ((a === '--agents' || a === '--max-agents') && i + 1 < args.length) maxParallelAgents = Number.parseInt(args[++i], 10);
      else if (a === '--q' && i + 1 < args.length) batchQueries.push(args[++i]);
      else if (a === '--chain') chainSession = true;
      else if (a === '--json') asJson = true;
      else if (a === '--capsule') capsule = true;
      else if (a === '--plan') wantPlan = true;
      else if (a === '--no-cache') noCache = true;
      else if (a === '--git' || a === '--git-changed') gitChanged = true;
      else if (a === '--gemini' || a === '--include-virtual') gemini = true;
      else if (a === '--no-mmr') useMmr = false;
      else qParts.push(a);
    }
    const wantExplain = cmd === 'explain';
    const opts = {
      topK, capsule, useMmr, gemini, plan: wantPlan, noCache, gitChanged, chainSession,
      wantVirtualHints: !asJson && !wantExplain, cwd, files, alreadyLoadedSkills, priorQuery, minScore, maxContextTokens, maxParallelAgents, explain: wantExplain,
    };
    if (batchQueries.length > 0) {
      const batched = chainSession || wantPlan
        ? routeBatch(batchQueries, opts)
        : batchQueries.map((q) => ({ query: q, results: route(q, opts) }));
      console.log(JSON.stringify(batched, null, 2));
      return;
    }
    const out = routeInternal(qParts.join(' ').trim(), opts);
    if (asJson || wantExplain) {
      console.log(JSON.stringify(wantPlan ? {
        collectiveCoveragePct: out.collectiveCoveragePct, uncoveredFacets: out.uncoveredFacets,
        ...(out.envelopeFormatDetected ? { envelopeFormatDetected: out.envelopeFormatDetected } : {}),
        ...(out.diagnosticsDetected.length > 0 ? { diagnosticsDetected: out.diagnosticsDetected } : {}),
        ...(out.codeSignaturesDetected.length > 0 ? { codeSignaturesDetected: out.codeSignaturesDetected } : {}),
        ...(out.cliUrlSignalsDetected.length > 0 ? { cliUrlSignalsDetected: out.cliUrlSignalsDetected } : {}),
        ...(out.fencedLangsDetected.length > 0 ? { fencedLangsDetected: out.fencedLangsDetected } : {}),
        ...(out.completedTasksDetected.length > 0 ? { completedTasksDetected: out.completedTasksDetected } : {}),
        ...(out.transcriptTurnsDetected > 0 ? { transcriptTurnsDetected: out.transcriptTurnsDetected } : {}),
        ...(out.negatedTargets.length > 0 ? { negatedTargets: out.negatedTargets } : {}),
        ...(out.pinnedSkills.length > 0 ? { pinnedSkills: out.pinnedSkills } : {}),
        ...(out.dedupedLoadedSkills.length > 0 ? { dedupedLoadedSkills: out.dedupedLoadedSkills } : {}),
        ...(out.prunedByBudgetSkills && out.prunedByBudgetSkills.length > 0 ? { prunedByBudgetSkills: out.prunedByBudgetSkills } : {}),
        ...(out.sessionCarryoverUsed ? { sessionCarryoverUsed: true } : {}),
        ...(out.phaseLock ? { phaseLock: out.phaseLock } : {}),
        ...(out.inlineFilesDetected.length > 0 ? { inlineFilesDetected: out.inlineFilesDetected } : {}),
        ...(out.diffFilesDetected.length > 0 ? { diffFilesDetected: out.diffFilesDetected } : {}),
        ...(out.gitFilesDetected.length > 0 ? { gitFilesDetected: out.gitFilesDetected } : {}),
        activationBundle: out.activationBundle, results: out.results, executionPlan: out.executionPlan,
      } : out.results, null, 2));
      return;
    }
    const { results, virtualHints, collectiveCoveragePct, executionPlan, activationBundle } = out;
    if (results.length === 0 && virtualHints.length === 0) { console.log('No matching specialized skills above confidence threshold.'); return; }
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const fz = r.fuzzyRecovered ? ` [fuzzy: ${r.fuzzyRecovered.join(', ')}]` : '';
      const im = r.imeRecovered ? ` [ime: ${r.imeRecovered.join(', ')}]` : '';
      console.log(`${i + 1}. ${r.name} (score=${r.score.toFixed(1)}, conf=${r.confidence}%, cov=${r.facetCoveragePct}%, facets=[${r.matchedFacets.join(', ')}])${im}${fz} -> ${r.path}`);
      console.log(`   activate: ${r.activation}`);
      console.log(`   ${r.description}`);
      if (r.capsule) console.log(`   capsule: ${r.capsule}`);
    }
    if (wantPlan && executionPlan.length > 0) {
      const readyStr = activationBundle.readyLanes && activationBundle.readyLanes.length > 0 ? ` | ready=[${activationBundle.readyLanes.join(',')}]` : '';
      const savedStr = activationBundle.realizedSaveSec ? `, saved=-${activationBundle.realizedSaveSec}s` : '';
      const etaStr = activationBundle.estimatedWallClockSec ? ` | eta=~${activationBundle.estimatedWallClockSec}s (seq=~${activationBundle.estimatedSequentialSec}s${savedStr})` : '';
      const budgetStr = activationBundle.contextBudgetTokens ? ` | budget=${activationBundle.contextBudgetTokens} (${activationBundle.budgetUtilizationPct}%)` : '';
      const gainStr = activationBundle.marginalAgentGainSec ? `, +1agent=-${activationBundle.marginalAgentGainSec}s` : '';
      const gapStr = activationBundle.ceilingGapSec ? `, gap=-${activationBundle.ceilingGapSec}s` : '';
      const optAgStr = activationBundle.recommendedParallelAgents ? `, opt-agents=${activationBundle.recommendedParallelAgents}${gainStr}${gapStr}` : '';
      const capStr = activationBundle.concurrencyCapApplied ? ` (cap=${activationBundle.concurrencyCapApplied}${optAgStr})` : (optAgStr ? ` (opt-agents=${activationBundle.recommendedParallelAgents})` : '');
      const slackStr = activationBundle.totalSlackSec ? `, slack=${activationBundle.totalSlackSec}s` : '';
      const idleStr = activationBundle.idleWorkerSlotSec ? `, idle-slot=${activationBundle.idleWorkerSlotSec}s` : '';
      const utilStr = activationBundle.workerUtilizationPct ? ` | util=${activationBundle.workerUtilizationPct}% (skew=${activationBundle.workerLoadSkewPct ?? 0}%, crit-work=${activationBundle.criticalPathWorkSharePct ?? 100}%${slackStr}${idleStr})` : '';
      const shareStr = activationBundle.bottleneckSharePct ? `, share=${activationBundle.bottleneckSharePct}%` : '';
      const reliefStr = activationBundle.bottleneckReliefSec ? `, relief=-${activationBundle.bottleneckReliefSec}s` : '';
      const bneckStr = activationBundle.bottleneckLaneId ? ` | bottleneck=${activationBundle.bottleneckLaneId} (serial=${activationBundle.serialFractionPct ?? 0}%, barriers=${activationBundle.handoffBarrierCount ?? 0}${shareStr}${reliefStr})` : '';
      const satStr = typeof activationBundle.dagSaturationPct === 'number' && activationBundle.dagSaturationPct < 100 ? `, sat=${activationBundle.dagSaturationPct}%` : '';
      const realSpdStr = activationBundle.realizedSpeedup ? ` (real=${activationBundle.realizedSpeedup}x, max=${activationBundle.dagMaxSpeedup ?? activationBundle.realizedSpeedup}x${satStr})` : '';
      console.log(`   [execution-dag] collective-coverage=${collectiveCoveragePct}% | waves=${activationBundle.parallelWaves} | max-concurrency=${activationBundle.maxConcurrency}${capStr}${utilStr}${bneckStr} | speedup=${activationBundle.parallelSpeedup}x${realSpdStr}${etaStr} | tokens=~${activationBundle.totalEstimatedContextTokens} (crit=~${activationBundle.criticalPathTokens || activationBundle.totalEstimatedContextTokens}, slot-max=~${activationBundle.maxSlotTokens || activationBundle.totalEstimatedContextTokens})${budgetStr}${readyStr}`);
      for (let p = 0; p < executionPlan.length; p += 1) {
        const st = executionPlan[p];
        const deps = st.dependsOnSteps.length > 0 ? ` [after:${st.dependsOnSteps.join(',')}]` : '';
        console.log(`   step ${st.step} [${st.laneId}·${st.executionMode}] (${st.phaseKo})${deps}: ${st.skill} -> ${st.activation}`);
      }
      if (activationBundle.batchDirective) console.log(`   bundle: ${activationBundle.batchDirective}`);
    }
    for (let i = 0; i < virtualHints.length; i += 1) {
      const vh = virtualHints[i];
      console.log(`   [gemini-db] ${vh.activation} (score=${vh.score.toFixed(1)}) — ${vh.description.slice(0, 96)}`);
    }
    return;
  }
  console.log('Usage: skill-router build [--full] | route "<query>" [--top 3] [--cwd <dir>] [--files <f1,f2>] [--loaded <s1,s2>] [--prior "<prev>"] [--budget <tokens>] [--agents <n>] [--git] [--plan] [--capsule] [--gemini] [--json] | plan "<query>" | explain "<query>" | eval | bench | mcp | stream | daemon <start|stop|status|query>');
}

module.exports = { runRouterCli };

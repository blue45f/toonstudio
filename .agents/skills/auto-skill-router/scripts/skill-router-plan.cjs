'use strict';
/**
 * skill-router-plan.cjs: Deterministic Multi-Wave Parallel Execution DAG Synthesizer,
 * Collective Facet Coverage Analyzer, and Batch Activation Bundle Compiler.
 * Orders orthogonal routed skills into canonical execution phases and parallel execution waves:
 *   01 architecture-schema -> 02 core-implementation -> 03 ux-polish-prose -> 04 verification-audit
 */
const PHASE_CATALOG = [
  { order: 1, id: 'architecture-schema', labelKo: '01 설계 · 스키마 · 기획' },
  { order: 2, id: 'core-implementation', labelKo: '02 코어 엔진 · 기능 구현' },
  { order: 3, id: 'ux-polish-prose', labelKo: '03 UI 정돈 · 타이포 · 윤문' },
  { order: 4, id: 'verification-audit', labelKo: '04 테스트 · 보안 · 적대적 검증' },
];
const PHASE_4_RE = /(?:playwright|vitest|e2e|qa|test|verif|audit|lint|grammar|spell|red-team|adversarial|completeness|readiness|gan-generator|quality-harness|security-rules-auditor|preflight)/i;
const PHASE_3_RE = /(?:unslop|antislop|anti-slop|simplif|distill|quieter|impeccable|hallmark|chrome-design|typography|motion-micro|humanize|polisher|style-guide|writing-style|ux-writing)/i;
const PHASE_1_RE = /(?:architecture|c4-|prd|spec-|drizzle|postgres|supabase|\bsql\b|migration|schema|business-plan|psst|startup-grant|tam-sam-som|fresh-ideas|perspectives|meeting|prep-for|focus-my-energy|loop-graph)/i;

function classifySkillPhase(folderOrName, description = '') {
  const key = `${folderOrName} ${description.slice(0, 96)}`;
  const idOnly = String(folderOrName || '');
  if (PHASE_4_RE.test(idOnly)) return PHASE_CATALOG[3];
  if (PHASE_3_RE.test(idOnly)) return PHASE_CATALOG[2];
  if (PHASE_1_RE.test(idOnly)) return PHASE_CATALOG[0];
  if (PHASE_4_RE.test(key) && !/(?:brush|webgpu|blender|vrm)/i.test(idOnly)) return PHASE_CATALOG[3];
  if (PHASE_3_RE.test(key)) return PHASE_CATALOG[2];
  if (PHASE_1_RE.test(key) && !/(?:react|webgpu|blender)/i.test(idOnly)) return PHASE_CATALOG[0];
  return PHASE_CATALOG[1];
}

function computeCollectiveCoverage(facets, F, selectedEntries) {
  const domainIndices = [];
  for (let f = 0; f < F; f += 1) {
    if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) domainIndices.push(f);
  }
  if (domainIndices.length === 0) return { collectiveCoveragePct: selectedEntries.length > 0 ? 100 : 0, uncoveredFacets: [] };
  let covered = 0;
  const uncoveredFacets = [];
  for (let i = 0; i < domainIndices.length; i += 1) {
    const f = domainIndices[i];
    let hit = false;
    for (let s = 0; s < selectedEntries.length; s += 1) {
      if (selectedEntries[s].cand.fScores[f] >= 2.0) { hit = true; break; }
    }
    if (hit) covered += 1;
    else uncoveredFacets.push(facets[f].label);
  }
  return {
    collectiveCoveragePct: Math.min(100, Math.round((covered / domainIndices.length) * 100)),
    uncoveredFacets,
  };
}

function facetOverlapRatio(aFacets, bFacets) {
  if (!aFacets || !bFacets || aFacets.length === 0 || bFacets.length === 0) return 0;
  const setA = new Set(aFacets);
  let inter = 0;
  for (let i = 0; i < bFacets.length; i += 1) if (setA.has(bFacets[i])) inter += 1;
  const union = setA.size + bFacets.length - inter;
  return union > 0 ? inter / union : 0;
}

function synthesizeExecutionPlan(results) {
  if (!results || results.length === 0) return [];
  const tagged = results.map((item, rankIdx) => {
    const phase = classifySkillPhase(item.folder || item.name, item.description);
    return { item, rankIdx, phase };
  });
  tagged.sort((a, b) => a.phase.order - b.phase.order || a.rankIdx - b.rankIdx);

  const plan = [];
  let waveNum = 0;
  let prevWaveSteps = [];
  let cursor = 0;
  while (cursor < tagged.length) {
    const pOrder = tagged[cursor].phase.order;
    const group = [];
    while (cursor < tagged.length && tagged[cursor].phase.order === pOrder) {
      group.push(tagged[cursor]);
      cursor += 1;
    }
    let canParallelize = group.length >= 2;
    if (canParallelize) {
      for (let i = 0; i < group.length && canParallelize; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          if (facetOverlapRatio(group[i].item.matchedFacets, group[j].item.matchedFacets) >= 0.65) {
            canParallelize = false;
            break;
          }
        }
      }
    }
    if (canParallelize) {
      waveNum += 1;
      const curWaveSteps = [];
      for (let g = 0; g < group.length; g += 1) {
        const entry = group[g];
        const stepNo = plan.length + 1;
        curWaveSteps.push(stepNo);
        plan.push({
          step: stepNo,
          wave: waveNum,
          laneId: `W${waveNum}-${String.fromCharCode(65 + g)}`,
          executionMode: 'parallel',
          dependsOnSteps: prevWaveSteps.slice(),
          phaseOrder: entry.phase.order,
          phaseId: entry.phase.id,
          phaseKo: entry.phase.labelKo,
          skill: entry.item.name,
          folder: entry.item.folder,
          confidence: entry.item.confidence,
          activation: entry.item.activation,
          targetFacets: entry.item.matchedFacets,
        });
      }
      prevWaveSteps = curWaveSteps;
    } else {
      for (let g = 0; g < group.length; g += 1) {
        waveNum += 1;
        const entry = group[g];
        const stepNo = plan.length + 1;
        plan.push({
          step: stepNo,
          wave: waveNum,
          laneId: `W${waveNum}`,
          executionMode: 'sequential',
          dependsOnSteps: prevWaveSteps.slice(),
          phaseOrder: entry.phase.order,
          phaseId: entry.phase.id,
          phaseKo: entry.phase.labelKo,
          skill: entry.item.name,
          folder: entry.item.folder,
          confidence: entry.item.confidence,
          activation: entry.item.activation,
          targetFacets: entry.item.matchedFacets,
        });
        prevWaveSteps = [stepNo];
      }
    }
  }
  return plan;
}

function buildActivationBundle(results, executionPlan) {
  if (!results || results.length === 0) {
    return { parallelWaves: 0, maxConcurrency: 0, geminiSkills: [], localPaths: [], batchDirective: '' };
  }
  const geminiSkills = [];
  const localPaths = [];
  for (let i = 0; i < results.length; i += 1) {
    const act = String(results[i].activation || '');
    if (act.startsWith('lookup_skills("') && act.endsWith('")')) {
      geminiSkills.push(act.slice(15, -2));
    } else if (results[i].path && !String(results[i].path).startsWith('gemini://')) {
      localPaths.push(results[i].path);
    }
  }
  const waveCounts = new Map();
  let maxWave = 0;
  let maxConcurrency = 1;
  const steps = executionPlan && executionPlan.length > 0 ? executionPlan : [];
  for (let i = 0; i < steps.length; i += 1) {
    const w = steps[i].wave || (i + 1);
    if (w > maxWave) maxWave = w;
    const cnt = (waveCounts.get(w) || 0) + 1;
    waveCounts.set(w, cnt);
    if (cnt > maxConcurrency) maxConcurrency = cnt;
  }
  const parts = [];
  if (geminiSkills.length > 0) parts.push(`lookup_skills(${JSON.stringify(geminiSkills)})`);
  for (let i = 0; i < localPaths.length; i += 1) parts.push(`view_file(${JSON.stringify(localPaths[i])})`);
  return {
    parallelWaves: maxWave || results.length,
    maxConcurrency: steps.length > 0 ? maxConcurrency : 1,
    geminiSkills,
    localPaths,
    batchDirective: parts.join('; '),
  };
}

module.exports = {
  PHASE_CATALOG,
  classifySkillPhase,
  computeCollectiveCoverage,
  synthesizeExecutionPlan,
  buildActivationBundle,
};

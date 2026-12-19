'use strict';
/**
 * skill-router-plan.cjs: Deterministic Multi-Phase Workflow DAG Synthesizer & Collective Coverage Analyzer.
 * Orders orthogonal routed skills into canonical execution phases:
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
const PHASE_1_RE = /(?:architecture|c4-|prd|spec-|drizzle|postgres|supabase|sql|migration|schema|business-plan|psst|startup-grant|tam-sam-som|fresh-ideas|perspectives|meeting|prep-for|focus-my-energy|loop-graph)/i;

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

function synthesizeExecutionPlan(results) {
  if (!results || results.length === 0) return [];
  const tagged = results.map((item, rankIdx) => {
    const phase = classifySkillPhase(item.folder || item.name, item.description);
    return { item, rankIdx, phase };
  });
  tagged.sort((a, b) => a.phase.order - b.phase.order || a.rankIdx - b.rankIdx);
  return tagged.map((entry, idx) => ({
    step: idx + 1,
    phaseOrder: entry.phase.order,
    phaseId: entry.phase.id,
    phaseKo: entry.phase.labelKo,
    skill: entry.item.name,
    folder: entry.item.folder,
    confidence: entry.item.confidence,
    activation: entry.item.activation,
    targetFacets: entry.item.matchedFacets,
  }));
}

module.exports = { PHASE_CATALOG, classifySkillPhase, computeCollectiveCoverage, synthesizeExecutionPlan };

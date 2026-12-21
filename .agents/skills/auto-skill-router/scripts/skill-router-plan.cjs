'use strict';
/**
 * skill-router-plan.cjs: Deterministic Multi-Wave Parallel Execution DAG Synthesizer,
 * Phase-Gate Checkpoint Annotator, Collective Facet Coverage Analyzer, and Batch Activation Bundle Compiler.
 * Orders orthogonal routed skills into canonical execution phases and parallel execution waves:
 *   01 architecture-schema -> 02 core-implementation -> 03 ux-polish-prose -> 04 verification-audit
 */
const PHASE_CATALOG = [
  { order: 1, id: 'architecture-schema', labelKo: '01 설계 · 스키마 · 기획', gateCheckKo: '스키마·인터페이스 계약 동결' },
  { order: 2, id: 'core-implementation', labelKo: '02 코어 엔진 · 기능 구현', gateCheckKo: '코어 데이터 플레인 구현·단위 검증' },
  { order: 3, id: 'ux-polish-prose', labelKo: '03 UI 정돈 · 타이포 · 윤문', gateCheckKo: '표면 밀도·타이포·문체 일관성 점검' },
  { order: 4, id: 'verification-audit', labelKo: '04 테스트 · 보안 · 적대적 검증', gateCheckKo: '종단간 회귀·접근성·적대적 게이트 통과' },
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

function classifySkillPhaseBits(folderOrName, description = '') {
  return (classifySkillPhase(folderOrName, description).order - 1) & 3;
}

function computeCollectiveCoverage(facets, F, selectedEntries, dedupedCands = null) {
  const domainIndices = [];
  const extraCount = dedupedCands ? dedupedCands.length : 0;
  for (let f = 0; f < F; f += 1) {
    if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) domainIndices.push(f);
  }
  if (domainIndices.length === 0) {
    return { collectiveCoveragePct: (selectedEntries.length + extraCount) > 0 ? 100 : 0, uncoveredFacets: [] };
  }
  let covered = 0;
  const uncoveredFacets = [];
  for (let i = 0; i < domainIndices.length; i += 1) {
    const f = domainIndices[i];
    let hit = false;
    for (let s = 0; s < selectedEntries.length; s += 1) {
      if (selectedEntries[s].cand.fScores[f] >= 2.0) { hit = true; break; }
    }
    if (!hit && extraCount > 0) {
      for (let d = 0; d < extraCount; d += 1) {
        if (dedupedCands[d].fScores[f] >= 2.0) { hit = true; break; }
      }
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
          gateCheckKo: entry.phase.gateCheckKo,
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
          gateCheckKo: entry.phase.gateCheckKo,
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

const FILE_DOMAIN_RULES = [
  [/\.(?:spec|test)\.[cm]?[jt]sx?$|(?:\b|\/)(?:e2e|playwright|tests?|__tests__)(?:\/|$)/i, /(?:playwright|vitest|e2e|qa|test|verif|audit|completeness|readiness)/i, 4],
  [/(?:\.sql$|drizzle|migration|schema\.ts|supabase|prisma)/i, /(?:postgres|drizzle|supabase|sql|migration|schema|database)/i, 1],
  [/(?:\.wgsl$|(?:\b|\/)(?:gpu|shaders?|wgsl|brush|canvas)(?:\/|-|_|\b))/i, /(?:webgpu|wgsl|shader|brush|canvas)/i, 2],
  [/(?:\.rs$|Cargo\.toml$|(?:\b|\/)(?:crates|wasm)(?:\/|$))/i, /(?:rust|wasm|cargo|memory)/i, 2],
  [/(?:\.(?:vrm|glb|gltf|blend)$|(?:\b|\/)(?:vrm|blender|scene-3d|rig)(?:\/|$))/i, /(?:blender|vrm|3d|three|mesh|rig|retarget)/i, 2],
  [/(?:opfs|sqlite|sync|collab|loro|crdt|pwa|offline)/i, /(?:opfs|sqlite|offline|pwa|sync|crdt|durability)/i, 2],
  [/\.(?:tsx|jsx|css)$|(?:\b|\/)(?:ui|components?|panels?|styles?|theme)(?:\/|$)/i, /(?:unslop|simplif|impeccable|hallmark|chrome|typography|motion|react|tailwind)/i, 3],
  [/\.(?:md|mdx|txt)$/i, /(?:humanize|grammar|style-guide|polisher|lint|business-plan|psst|architecture|c4|mermaid)/i, 3],
];

function computeFileStepAffinity(filePath, step) {
  const idKey = String(step.folder || step.skill || '');
  const facetKey = (step.targetFacets || []).join(' ');
  let best = 0;
  for (let i = 0; i < FILE_DOMAIN_RULES.length; i += 1) {
    const [fileRx, skillRx, preferredPhase] = FILE_DOMAIN_RULES[i];
    if (fileRx.test(filePath)) {
      if (skillRx.test(idKey)) best = Math.max(best, 4);
      else if (skillRx.test(facetKey)) best = Math.max(best, 2.5);
      else if (step.phaseOrder === preferredPhase) best = Math.max(best, 1);
    }
  }
  if (best === 0 && /\.[cm]?[jt]s$/i.test(filePath) && !/\.(?:spec|test)\./i.test(filePath)) {
    if (/(?:nestjs|api|controller|zod|react|typescript|refactor|hardening)/i.test(idKey)) best = 3;
    else if (/(?:nestjs|api|controller|zod|react|typescript|refactor|hardening)/i.test(facetKey)) best = 2;
    else if (step.phaseOrder === 2) best = 1;
  }
  if (best === 0 && step.phaseOrder === 4) best = 0.5;
  return best;
}

function partitionFilesAcrossSteps(steps, candidateFiles) {
  const stepFiles = steps.map(() => []);
  if (!candidateFiles || candidateFiles.length === 0 || steps.length === 0) return stepFiles;
  const uniqFiles = [];
  for (let i = 0; i < candidateFiles.length && uniqFiles.length < 8; i += 1) {
    const f = String(candidateFiles[i] || '').trim();
    if (f && !uniqFiles.includes(f)) uniqFiles.push(f);
  }
  for (let f = 0; f < uniqFiles.length; f += 1) {
    const fp = uniqFiles[f];
    let maxAff = 0;
    const scores = new Array(steps.length);
    for (let s = 0; s < steps.length; s += 1) {
      const sc = computeFileStepAffinity(fp, steps[s]);
      scores[s] = sc;
      if (sc > maxAff) maxAff = sc;
    }
    if (maxAff <= 0) {
      for (let s = 0; s < steps.length; s += 1) stepFiles[s].push(fp);
    } else {
      for (let s = 0; s < steps.length; s += 1) {
        if (scores[s] === maxAff || (steps[s].phaseOrder === 4 && maxAff >= 1 && scores[s] >= 0.5 && steps.length <= 4 && /\.(?:spec|test)\./i.test(fp))) {
          if (!stepFiles[s].includes(fp)) stepFiles[s].push(fp);
        }
      }
    }
  }
  return stepFiles;
}

function buildActivationBundle(results, executionPlan, phaseLockOrder = 0, candidateFiles = null) {
  if (!results || results.length === 0) {
    return { parallelWaves: 0, maxConcurrency: 0, criticalPathSteps: 0, parallelSpeedup: 1, geminiSkills: [], localPaths: [], batchDirective: '', workPackets: [] };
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
  const stepToLane = new Map();
  let maxWave = 0;
  let maxConcurrency = 1;
  const steps = executionPlan && executionPlan.length > 0 ? executionPlan : [];
  for (let i = 0; i < steps.length; i += 1) {
    const w = steps[i].wave || (i + 1);
    stepToLane.set(steps[i].step, steps[i].laneId || `W${w}`);
    if (w > maxWave) maxWave = w;
    const cnt = (waveCounts.get(w) || 0) + 1;
    waveCounts.set(w, cnt);
    if (cnt > maxConcurrency) maxConcurrency = cnt;
  }
  const partitionedFiles = partitionFilesAcrossSteps(steps, candidateFiles);
  const waveWriteFileCounts = new Map();
  for (let i = 0; i < steps.length; i += 1) {
    const isReadOnly = phaseLockOrder === 4 || steps[i].phaseOrder === 4;
    if (isReadOnly || steps[i].executionMode !== 'parallel') continue;
    const w = steps[i].wave || (i + 1);
    let fMap = waveWriteFileCounts.get(w);
    if (!fMap) { fMap = new Map(); waveWriteFileCounts.set(w, fMap); }
    for (const fp of partitionedFiles[i]) fMap.set(fp, (fMap.get(fp) || 0) + 1);
  }
  const workPackets = steps.map((st, idx) => {
    const readOnlyAudit = phaseLockOrder === 4 || st.phaseOrder === 4;
    const scopedFiles = partitionedFiles[idx] || [];
    const w = st.wave || st.step;
    let isolationMode = 'sequential-main';
    if (readOnlyAudit) {
      isolationMode = 'readonly-shared';
    } else if (st.executionMode === 'parallel') {
      const fMap = waveWriteFileCounts.get(w);
      const hasFileOverlap = Boolean(fMap && scopedFiles.some((fp) => (fMap.get(fp) || 0) > 1));
      isolationMode = hasFileOverlap ? 'cow-worktree' : 'disjoint-files';
    }
    return {
      laneId: st.laneId || `W${w}`,
      wave: w,
      executionMode: st.executionMode || 'sequential',
      isolationMode,
      dependsOnLanes: (st.dependsOnSteps || []).map((dep) => stepToLane.get(dep) || `W${dep}`),
      phaseId: st.phaseId,
      readOnlyAudit,
      skill: st.skill,
      activation: st.activation,
      scopedFacets: st.targetFacets || [],
      scopedFiles,
      gateCheckKo: st.gateCheckKo || '',
    };
  });
  const effectiveWaves = maxWave || results.length;
  const totalSteps = steps.length > 0 ? steps.length : results.length;
  const parallelSpeedup = effectiveWaves > 0 ? Number((totalSteps / effectiveWaves).toFixed(2)) : 1;
  const parts = [];
  if (geminiSkills.length > 0) parts.push(`lookup_skills(${JSON.stringify(geminiSkills)})`);
  for (let i = 0; i < localPaths.length; i += 1) parts.push(`view_file(${JSON.stringify(localPaths[i])})`);
  return {
    parallelWaves: effectiveWaves,
    maxConcurrency: steps.length > 0 ? maxConcurrency : 1,
    criticalPathSteps: effectiveWaves,
    parallelSpeedup,
    geminiSkills,
    localPaths,
    batchDirective: parts.join('; '),
    workPackets,
  };
}

module.exports = {
  PHASE_CATALOG,
  classifySkillPhase,
  classifySkillPhaseBits,
  computeCollectiveCoverage,
  synthesizeExecutionPlan,
  partitionFilesAcrossSteps,
  buildActivationBundle,
};

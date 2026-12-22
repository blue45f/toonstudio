'use strict';
/**
 * skill-router-plan.cjs: Deterministic Multi-Wave Parallel Execution DAG Synthesizer,
 * File-Affinity Subagent WorkPacket Partitioner, Inter-Wave Typed Handoff Artifact Contracts (`handoffBarrierCount`),
 * Failure Escalation Policy, and Context-Token Budget Cap Enforcer.
 * (LPT wave scheduling & DAG theoretical metrics are modularized in `skill-router-plan-metrics.cjs`.)
 */
const fs = require('node:fs');
const path = require('node:path');
const { scheduleWavesAndComputeDagMetrics } = require(path.join(__dirname, 'skill-router-plan-metrics.cjs'));

const PHASE_CATALOG = [
  { order: 1, id: 'architecture-schema', labelKo: '01 설계 · 스키마 · 기획', gateCheckKo: '스키마·인터페이스 계약 동결', role: 'architect-planner' },
  { order: 2, id: 'core-implementation', labelKo: '02 코어 엔진 · 기능 구현', gateCheckKo: '코어 데이터 플레인 구현·단위 검증', role: 'core-implementer' },
  { order: 3, id: 'ux-polish-prose', labelKo: '03 UI 정돈 · 타이포 · 윤문', gateCheckKo: '표면 밀도·타이포·문체 일관성 점검', role: 'ux-prose-polisher' },
  { order: 4, id: 'verification-audit', labelKo: '04 테스트 · 보안 · 적대적 검증', gateCheckKo: '종단간 회귀·접근성·적대적 게이트 통과', role: 'readonly-verifier' },
];
const PHASE_4_RE = /(?:playwright|vitest|e2e|qa|test|verif|audit|lint|grammar|spell|red-team|adversarial|completeness|readiness|gan-generator|quality-harness|security-rules-auditor|preflight|semgrep|codeql|yara|vulnerability)/i;
const PHASE_3_RE = /(?:unslop|antislop|anti-slop|simplif|distill|quieter|impeccable|hallmark|chrome-design|typography|motion-micro|rive-lottie|lottie-bodymovin|swiftui-liquid-glass|humanize|polisher|style-guide|writing-style|ux-writing)/i;
const PHASE_1_RE = /(?:architecture|c4-|prd|spec-|drizzle|postgres|supabase|\bsql\b|migration|schema|business-plan|psst|startup-grant|tam-sam-som|fresh-ideas|perspectives|meeting|prep-for|focus-my-energy|loop-graph)/i;

const tokenBudgetCache = new Map();
function estimateSkillContextTokens(resultItem) {
  if (!resultItem) return 420;
  const p = String(resultItem.path || '');
  if (!p || p.startsWith('gemini://')) return 520;
  const cached = tokenBudgetCache.get(p);
  if (cached !== undefined) return cached;
  let est = 640;
  try {
    const st = fs.lstatSync(p);
    if (st.isFile() && !st.isSymbolicLink()) {
      est = Math.min(4800, Math.max(180, Math.round(st.size / 3.6)));
    }
  } catch {}
  if (tokenBudgetCache.size > 512) tokenBudgetCache.clear();
  tokenBudgetCache.set(p, est);
  return est;
}

function applyContextTokenBudget(results, rawBudget) {
  const numBudget = rawBudget !== undefined && rawBudget !== null ? Number(rawBudget) : 0;
  if (!Number.isFinite(numBudget) || numBudget <= 0 || !results || results.length === 0) {
    return { keptResults: results || [], prunedByBudgetSkills: [], contextBudgetTokens: null };
  }
  const budget = Math.max(180, Math.floor(numBudget));
  const keptResults = [];
  const prunedByBudgetSkills = [];
  let runningTokens = 0;
  for (let i = 0; i < results.length; i += 1) {
    const item = results[i];
    const est = estimateSkillContextTokens(item);
    if (i === 0 || runningTokens + est <= budget) {
      keptResults.push(item);
      runningTokens += est;
    } else {
      prunedByBudgetSkills.push(item.folder || item.name);
    }
  }
  return { keptResults, prunedByBudgetSkills, contextBudgetTokens: budget };
}

function normalizeConcurrencyCap(rawCap) {
  const num = rawCap !== undefined && rawCap !== null ? Number(rawCap) : 0;
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.min(8, Math.floor(num)));
}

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
  [/(?:\.sql$|drizzle|migration|schema\.ts|supabase|prisma)/i, /(?:postgres|drizzle|supabase|sql|migration|schema|database|prisma|bigquery)/i, 1],
  [/(?:\.wgsl$|(?:\b|\/)(?:gpu|shaders?|wgsl|brush|canvas)(?:\/|-|_|\b))/i, /(?:webgpu|wgsl|shader|brush|canvas|pixi)/i, 2],
  [/(?:\.rs$|Cargo\.toml$|(?:\b|\/)(?:crates|wasm)(?:\/|$))/i, /(?:rust|wasm|cargo|memory)/i, 2],
  [/\.go$/i, /(?:cosmos|go|golang|vulnerability)/i, 4],
  [/\.(?:fc|func)$/i, /(?:ton|func|jetton|vulnerability)/i, 4],
  [/\.apk$/i, /(?:firebase-apk|apk|android|firebase)/i, 4],
  [/\.(?:pdb|mmcif|cif)$/i, /(?:biomolecular|alphafold|mol|structure)/i, 2],
  [/\.FCStd$/i, /(?:freecad|cad|parametric)/i, 2],
  [/\.pbxproj$/i, /(?:xcode|swift|ios)/i, 1],
  [/\.mcpb$/i, /(?:mcpb|mcp|bundle)/i, 2],
  [/dataconnect\.yaml$/i, /(?:firebase-data-connect|dataconnect|firebase|postgres)/i, 1],
  [/apphosting\.yaml$/i, /(?:firebase-app-hosting|apphosting|firebase)/i, 1],
  [/\.tf(?:vars)?$/i, /(?:terraform|opentofu|iac|cloud|infra)/i, 1],
  [/(?:^|\/)Dockerfile(?:\.[A-Za-z0-9_.-]+)?$|(?:docker-)?compose\.ya?ml$/i, /(?:devcontainer|docker|deployment)/i, 2],
  [/\.swift$/i, /(?:swiftui|swift|ios|expo-module)/i, 2],
  [/\.kts?$/i, /(?:compose|android|expo)/i, 2],
  [/(?:\.(?:vrma?|glb|gltf|blend)$|(?:\b|\/)(?:vrma?|blender|scene-3d|rig)(?:\/|$))/i, /(?:blender|vrm|3d|three|r3f|mesh|rig|retarget|humanoid)/i, 2],
  [/(?:opfs|sqlite|sync|collab|loro|crdt|yjs|durable|pwa|offline)/i, /(?:opfs|sqlite|offline|pwa|sync|crdt|yjs|durable)/i, 2],
  [/\.(?:tsx|jsx|css)$|(?:\b|\/)(?:ui|components?|panels?|styles?|theme)(?:\/|$)/i, /(?:unslop|simplif|impeccable|hallmark|chrome|typography|motion|rive|lottie|gsap|shadcn|react|tailwind|figma|token)/i, 3],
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
    if (/(?:nestjs|api|controller|zod|react|tanstack|typescript|refactor|hardening|stripe|otel|mcp|vercel|upstash|durable)/i.test(idKey)) best = 3;
    else if (/(?:nestjs|api|controller|zod|react|tanstack|typescript|refactor|hardening|stripe|otel|mcp|vercel|upstash|durable)/i.test(facetKey)) best = 2;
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

function resolveRoleForPhase(phaseOrder, readOnlyAudit) {
  if (readOnlyAudit || phaseOrder === 4) return 'readonly-verifier';
  if (phaseOrder === 1) return 'architect-planner';
  if (phaseOrder === 3) return 'ux-prose-polisher';
  return 'core-implementer';
}

function resolveMergeGate(isolationMode) {
  if (isolationMode === 'readonly-shared') return 'no-merge-needed';
  if (isolationMode === 'cow-worktree') return 'three-way-ast-merge';
  return 'direct-fast-forward';
}

function resolveConflictRisk(isolationMode, scopedFiles) {
  if (isolationMode === 'readonly-shared') return 'none';
  if (isolationMode === 'cow-worktree') return 'high';
  if (isolationMode === 'disjoint-files' && scopedFiles && scopedFiles.length > 0) return 'none';
  return 'low';
}

function resolveRollbackStrategy(isolationMode, scopedFiles) {
  if (isolationMode === 'readonly-shared') return 'none';
  if (isolationMode === 'cow-worktree') return 'git-worktree-drop';
  if (scopedFiles && scopedFiles.length > 0) return 'scoped-file-checkout';
  return 'git-stash-checkpoint';
}

function resolveEscalationPolicy(isolationMode, readOnlyAudit, scopedFiles) {
  if (readOnlyAudit || isolationMode === 'readonly-shared') return 'report-blocker-only';
  if (isolationMode === 'cow-worktree') return 'retry-in-isolated-worktree';
  if (scopedFiles && scopedFiles.length > 0) return 'targeted-repair-and-reverify';
  return 'rollback-and-replan';
}

function estimatePacketDurationSec(step, isolationMode, scopedFiles, estimatedContextTokens) {
  const base = step.phaseOrder === 1 ? 45 : (step.phaseOrder === 3 ? 50 : (step.phaseOrder === 4 ? 40 : 75));
  const fileSec = Math.min(24, (scopedFiles ? scopedFiles.length : 0) * 8);
  const cowSec = isolationMode === 'cow-worktree' ? 15 : 0;
  const e2eSec = /playwright/i.test(step.folder || step.skill) ? 15 : 0;
  const tokSec = Math.min(18, Math.round((estimatedContextTokens || 480) / 320) * 3);
  return base + fileSec + cowSec + e2eSec + tokSec;
}

function resolveVerifyCommand(step, scopedFiles) {
  const joinedFiles = (scopedFiles || []).join(' ');
  const key = `${step.folder || step.skill} ${(step.targetFacets || []).join(' ')}`;
  if (/\.spec\.[cm]?[jt]sx?\b/i.test(joinedFiles) || /playwright|visual-diff|screenshot-diff/i.test(key)) return 'npx playwright test';
  if (/\.test\.[cm]?[jt]sx?\b/i.test(joinedFiles) || /vitest|e2e-qa/i.test(key)) return 'npx vitest run';
  if (/mutation-testing/i.test(step.folder || step.skill)) return 'npx stryker run';
  if (/semgrep/i.test(key)) return 'npx semgrep scan --error';
  if (/cargo-fuzz/i.test(step.folder || step.skill)) return 'cargo +nightly fuzz check';
  if (/\.cairo\b/i.test(joinedFiles) || /cairo-vulnerability/i.test(step.folder || step.skill)) return 'scarb test';
  if (/\.go\b/i.test(joinedFiles) || /cosmos-vulnerability/i.test(step.folder || step.skill)) return 'go test ./...';
  if (/\.kts?\b/i.test(joinedFiles) || /(?:^|-)android-(?:emulator|performance)|compose-preview/i.test(step.folder || step.skill)) return './gradlew testDebugUnitTest';
  if (/\.swift\b/i.test(joinedFiles) || /(?:^|-)swift(?:ui|pm)?\b/i.test(step.folder || step.skill)) return 'swift test';
  if (/\.(?:rs|toml)\b/i.test(joinedFiles) || /(?:^|-)rust|cargo|wasm|solana-vulnerability|substrate-vulnerability|zeroize-audit/i.test(step.folder || step.skill)) return 'cargo check --workspace';
  if (/\.(?:py|teal|h5ad)\b/i.test(joinedFiles) || /cheminformatics|algorand|airflow-dag|composer-troubleshooting|single-cell-rna|gcp-dataflow/i.test(step.folder || step.skill)) return 'pytest -q';
  if (/\.tf(?:vars)?\b/i.test(joinedFiles) || /\bterraform\b/i.test(key)) return 'terraform validate';
  if (/\.sql\b|drizzle/i.test(joinedFiles) || /drizzle|postgres/i.test(step.folder || step.skill)) return 'npx drizzle-kit check';
  if (/\.(?:md|mdx|txt)\b/i.test(joinedFiles) || /humanize|grammar|style-guide|polisher|ko-text-lint|psst|business-plan/i.test(key)) return 'korean-prose-and-fact-parity-check';
  return 'npx tsc --noEmit';
}

function resolveProducedArtifacts(step, scopedFiles, readOnlyAudit) {
  const joinedFiles = (scopedFiles || []).join(' ');
  const key = `${step.folder || step.skill} ${(step.targetFacets || []).join(' ')}`;
  if (readOnlyAudit || step.phaseOrder === 4) {
    if (/semgrep|codeql|yara|vulnerability|security/i.test(key)) return ['security-sast-verdict'];
    if (/playwright|axe|wcag|a11y/i.test(key)) return ['e2e-a11y-trace-verdict'];
    return ['verification-audit-verdict'];
  }
  if (step.phaseOrder === 1) {
    if (/drizzle|postgres|supabase|sql|prisma|migration|schema|bigquery/i.test(key)) return ['schema-migration-contract'];
    if (/psst|business-plan|meeting|prep-for|perspectives|fresh-ideas|focus-my-energy/i.test(key)) return ['strategy-decision-brief'];
    return ['architecture-adr-spec'];
  }
  if (step.phaseOrder === 3) {
    if (/\.(?:md|mdx|txt)\b/i.test(joinedFiles) || /humanize|grammar|style-guide|polisher|writing-style/i.test(key)) {
      return ['polished-prose-manuscript'];
    }
    return ['ui-surface-polish-diff'];
  }
  if (/\.(?:rs|toml)\b/i.test(joinedFiles) || /(?:^|-)rust|wasm|cargo|ghidra|frida|rea\b/i.test(step.folder || step.skill)) {
    return ['native-wasm-module-artifact'];
  }
  if (/webgpu|wgsl|shader|brush|canvas|blender|vrm|three|r3f|pixi|remotion/i.test(key)) return ['gpu-render-pipeline-diff'];
  if (/opfs|sqlite|offline|pwa|crdt|loro|yjs|durable|sync/i.test(key)) return ['durable-sync-state-diff'];
  return ['core-implementation-diff'];
}

function buildActivationBundle(
  results,
  executionPlan,
  phaseLockOrder = 0,
  candidateFiles = null,
  contextBudgetTokens = null,
  rawMaxParallelAgents = null,
) {
  const concurrencyCapApplied = normalizeConcurrencyCap(rawMaxParallelAgents);
  if (!results || results.length === 0) {
    return {
      parallelWaves: 0,
      handoffBarrierCount: 0,
      maxConcurrency: 0,
      concurrencyCapApplied,
      recommendedParallelAgents: 0,
      marginalAgentGainSec: 0,
      dagSaturationPct: 0,
      ceilingGapSec: 0,
      workerUtilizationPct: 0,
      workerLoadSkewPct: 0,
      serialFractionPct: 0,
      criticalPathWorkSharePct: 0,
      bottleneckLaneId: null,
      bottleneckReliefSec: 0,
      bottleneckSharePct: 0,
      criticalPathSteps: 0,
      parallelSpeedup: 1,
      realizedSpeedup: 1,
      dagMaxSpeedup: 1,
      totalEstimatedContextTokens: 0,
      criticalPathTokens: 0,
      maxSlotTokens: 0,
      contextBudgetTokens: contextBudgetTokens ?? null,
      budgetUtilizationPct: contextBudgetTokens ? 0 : null,
      estimatedSequentialSec: 0,
      estimatedWallClockSec: 0,
      realizedSaveSec: 0,
      idleWorkerSlotSec: 0,
      totalSlackSec: 0,
      criticalPathLanes: [],
      readyLanes: [],
      geminiSkills: [],
      localPaths: [],
      batchDirective: '',
      workPackets: [],
    };
  }
  const geminiSkills = [];
  const localPaths = [];
  const resultBySkill = new Map();
  for (let i = 0; i < results.length; i += 1) {
    const r = results[i];
    resultBySkill.set(r.folder || r.name, r);
    resultBySkill.set(r.name, r);
    const act = String(r.activation || '');
    if (act.startsWith('lookup_skills("') && act.endsWith('")')) {
      geminiSkills.push(act.slice(15, -2));
    } else if (r.path && !String(r.path).startsWith('gemini://')) {
      localPaths.push(r.path);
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
  let totalEstimatedContextTokens = 0;
  let estimatedSequentialSec = 0;
  const waveMaxTokens = new Map();
  const wavePacketsMap = new Map();
  const producedByLane = new Map();
  const rawPackets = steps.map((st, idx) => {
    const readOnlyAudit = phaseLockOrder === 4 || st.phaseOrder === 4;
    const scopedFiles = partitionedFiles[idx] || [];
    const w = st.wave || st.step;
    let isolationMode = 'sequential-main';
    if (readOnlyAudit) {
      isolationMode = 'readonly-shared';
    } else if (st.executionMode === 'parallel' && concurrencyCapApplied !== 1) {
      const fMap = waveWriteFileCounts.get(w);
      const hasFileOverlap = Boolean(fMap && scopedFiles.some((fp) => (fMap.get(fp) || 0) > 1));
      isolationMode = hasFileOverlap ? 'cow-worktree' : 'disjoint-files';
    }
    const rItem = resultBySkill.get(st.folder) || resultBySkill.get(st.skill);
    const estimatedContextTokens = estimateSkillContextTokens(rItem);
    totalEstimatedContextTokens += estimatedContextTokens;
    if (estimatedContextTokens > (waveMaxTokens.get(w) || 0)) waveMaxTokens.set(w, estimatedContextTokens);
    const estimatedDurationSec = estimatePacketDurationSec(st, isolationMode, scopedFiles, estimatedContextTokens);
    estimatedSequentialSec += estimatedDurationSec;
    const laneId = st.laneId || `W${w}`;
    const dependsOnLanes = (st.dependsOnSteps || []).map((dep) => stepToLane.get(dep) || `W${dep}`);
    const producesArtifacts = resolveProducedArtifacts(st, scopedFiles, readOnlyAudit);
    producedByLane.set(laneId, producesArtifacts);
    const consumesArtifacts = [];
    for (let d = 0; d < dependsOnLanes.length; d += 1) {
      const upstream = producedByLane.get(dependsOnLanes[d]) || [];
      for (let u = 0; u < upstream.length; u += 1) {
        if (!consumesArtifacts.includes(upstream[u])) consumesArtifacts.push(upstream[u]);
      }
    }
    const pkt = {
      laneId,
      wave: w,
      executionMode: concurrencyCapApplied === 1 ? 'sequential' : (st.executionMode || 'sequential'),
      isolationMode,
      conflictRisk: resolveConflictRisk(isolationMode, scopedFiles),
      mergeGate: resolveMergeGate(isolationMode),
      rollbackStrategy: resolveRollbackStrategy(isolationMode, scopedFiles),
      escalationPolicy: resolveEscalationPolicy(isolationMode, readOnlyAudit, scopedFiles),
      recommendedRole: resolveRoleForPhase(st.phaseOrder, readOnlyAudit),
      verifyCommand: resolveVerifyCommand(st, scopedFiles),
      producesArtifacts,
      consumesArtifacts,
      dependsOnLanes,
      phaseId: st.phaseId,
      readOnlyAudit,
      skill: st.skill,
      activation: st.activation,
      estimatedContextTokens,
      estimatedDurationSec,
      scopedFacets: st.targetFacets || [],
      scopedFiles,
      gateCheckKo: st.gateCheckKo || '',
    };
    let wArr = wavePacketsMap.get(w);
    if (!wArr) { wArr = []; wavePacketsMap.set(w, wArr); }
    wArr.push(pkt);
    return pkt;
  });

  const dagMetrics = scheduleWavesAndComputeDagMetrics({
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
  });
  const parts = [];
  if (geminiSkills.length > 0) parts.push(`lookup_skills(${JSON.stringify(geminiSkills)})`);
  for (let i = 0; i < localPaths.length; i += 1) parts.push(`view_file(${JSON.stringify(localPaths[i])})`);
  return {
    ...dagMetrics,
    geminiSkills,
    localPaths,
    batchDirective: parts.join('; '),
  };
}

module.exports = {
  PHASE_CATALOG,
  classifySkillPhase,
  classifySkillPhaseBits,
  estimateSkillContextTokens,
  applyContextTokenBudget,
  normalizeConcurrencyCap,
  computeCollectiveCoverage,
  synthesizeExecutionPlan,
  partitionFilesAcrossSteps,
  buildActivationBundle,
};

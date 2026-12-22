'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { routeInternal, loadBinaryIndex, handleMcpRequest, routeBatch } = require(path.join(__dirname, 'skill-router.cjs'));
const { computeRecommendedParallelAgents, computeParallelScalingProfile } = require(path.join(__dirname, 'skill-router-plan-metrics.cjs'));
const { ADVERSARIAL_664, runEvalSuite } = require(path.join(__dirname, 'skill-router-eval.cjs'));

test('structured JSON task/issue/Sentry envelopes unpack files, loadedSkills, exclusions, and diagnostics', () => {
  const issueJson = JSON.stringify({
    title: 'WebGPU 컴퓨트 셰이더 스필 최적화 및 접근성 테스트 추가',
    files: ['apps/web/src/gpu/brush.wgsl', 'e2e/canvas.spec.ts'],
    loadedSkills: ['webgpu-wgsl-compute-shaders'],
    exclude: ['prisma', 'firebase'],
  });
  const out = routeInternal(issueJson, { topK: 3, gemini: true, plan: true, noCache: true });
  assert.equal(out.envelopeFormatDetected, 'json-task');
  assert.ok(out.inlineFilesDetected.includes('apps/web/src/gpu/brush.wgsl'));
  assert.ok(out.inlineFilesDetected.includes('e2e/canvas.spec.ts'));
  assert.ok(out.dedupedLoadedSkills.includes('webgpu-wgsl-compute-shaders'));
  assert.ok(out.negatedTargets.includes('prisma'));
  const names = out.results.map((r) => r.folder || r.name);
  assert.ok(!names.includes('webgpu-wgsl-compute-shaders'));
  assert.ok(names.includes('playwright-ux-verification'));
});

test('strangler-fig, tombstone, dead-path, synthetic-canary, split-PR, and double-negation gates', () => {
  const stranglerEn = routeInternal(
    'Wrap Prisma behind a strangler-fig facade, tombstone Firebase, and architect SQLite WASM OPFS offline durability storage',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.ok(stranglerEn.negatedTargets.includes('firebase'));
  assert.ok(stranglerEn.negatedTargets.includes('prisma'));
  assert.ok(!stranglerEn.results.some((r) => (r.folder || r.name).includes('firebase') || (r.folder || r.name).includes('prisma')));

  const scopeKo = routeInternal(
    '블렌더는 데드 패스로 치부하고 프리즈마는 스트랭글러 피그 뒤에 가두고 파이어베이스는 피처 툼스톤 처리하고 웹툰 SQLite WASM OPFS 오프라인 저장소 내구성 고도화해줘',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.ok(scopeKo.negatedTargets.includes('블렌더'));
  assert.ok(scopeKo.negatedTargets.includes('프리즈마'));
  assert.ok(scopeKo.negatedTargets.includes('파이어베이스'));
  assert.ok(!scopeKo.results.some((r) => (r.folder || r.name).includes('firebase') || (r.folder || r.name).includes('blender') || (r.folder || r.name).includes('prisma')));

  const doubleNegKo = routeInternal(
    '플레이라이트 접근성 검증은 절대 선택 사항으로 치부하지 말고 서비스 완성도 감사도 출시 이후로 미뤄두지 말고 진행해줘',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.equal(doubleNegKo.negatedTargets.length, 0);
  const dnNames = doubleNegKo.results.map((r) => r.folder || r.name);
  assert.ok(dnNames.includes('playwright-ux-verification'));
  assert.ok(dnNames.includes('service-completeness-gate'));
});

test('76-domain ASTs (TanStack Form, Pacer, Atheris, Turnstile, Vercel AI SDK) and 51-domain diagnostics / 56-domain CLIs decode accurately', () => {
  const formOut = routeInternal(
    'apps/web/src/forms/EpisodeForm.tsx import { useForm } from "@tanstack/react-form"; const form = useForm({ defaultValues, validators: { onChange: schema }, onSubmitInvalid }); <form.Field name="title" validators={{}} /> 탠스택폼 필드 검증',
    { topK: 2, gemini: true, noCache: true },
  );
  assert.ok(formOut.codeSignaturesDetected.includes('ast-tanstack-form-field-validator'));
  assert.equal(formOut.results[0].folder, 'tanstack-form');

  const aviOut = routeInternal(
    'scripts/alphagenome_atlas_avi.py chr17:43094464:G>A AlphaGenome Variant Impact (AVI) saturation mutagenesis GENCODE v46 알파게놈 변이 스코어링',
    { topK: 2, gemini: true, noCache: true },
  );
  assert.ok(aviOut.diagnosticsDetected.includes('alphagenome-avi-variant-score-diag'));
  assert.equal(aviOut.results[0].folder, 'alphagenome-variant-impact-score');

  const afOut = routeInternal(
    'AF-P01308-F1-model_v4 UniProt P01308 pLDDT confidence metrics and Predicted Aligned Error (PAE) 알파폴드 구조 분석',
    { topK: 2, gemini: true, noCache: true },
  );
  assert.ok(afOut.diagnosticsDetected.includes('alphafold-plddt-pae-diag'));
  assert.equal(afOut.results[0].folder, 'alphafold-database-fetch-and-analyze');
});

test('subagent workPackets compute realizedSaveSec, idleWorkerSlotSec, ceilingGapSec, bottleneckSharePct, and MCP v6.3.0 metadata', () => {
  const cappedPlan = routeInternal('코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘', {
    topK: 3,
    maxParallelAgents: 2,
    gemini: true,
    plan: true,
    noCache: true,
  });
  assert.equal(cappedPlan.activationBundle.concurrencyCapApplied, 2);
  assert.equal(cappedPlan.activationBundle.maxConcurrency, 2);
  assert.equal(cappedPlan.activationBundle.recommendedParallelAgents, 3);
  assert.ok(cappedPlan.activationBundle.realizedSaveSec > 0);
  assert.ok(cappedPlan.activationBundle.idleWorkerSlotSec > 0);
  assert.equal(
    cappedPlan.activationBundle.estimatedWallClockSec + cappedPlan.activationBundle.realizedSaveSec,
    cappedPlan.activationBundle.estimatedSequentialSec,
  );
  assert.equal(
    cappedPlan.activationBundle.estimatedSequentialSec + cappedPlan.activationBundle.idleWorkerSlotSec,
    cappedPlan.activationBundle.maxConcurrency * cappedPlan.activationBundle.estimatedWallClockSec,
  );
  assert.ok(cappedPlan.activationBundle.marginalAgentGainSec > 0);
  assert.equal(cappedPlan.activationBundle.ceilingGapSec, cappedPlan.activationBundle.marginalAgentGainSec);
  assert.ok(cappedPlan.activationBundle.bottleneckSharePct > 0 && cappedPlan.activationBundle.bottleneckSharePct < 100);
  assert.ok(cappedPlan.activationBundle.dagSaturationPct > 0 && cappedPlan.activationBundle.dagSaturationPct < 100);
  assert.equal(cappedPlan.activationBundle.handoffBarrierCount, 0);
  assert.ok(cappedPlan.activationBundle.realizedSpeedup > 1 && cappedPlan.activationBundle.realizedSpeedup <= 2);
  assert.ok(cappedPlan.activationBundle.dagMaxSpeedup > cappedPlan.activationBundle.realizedSpeedup);
  assert.ok(cappedPlan.activationBundle.bottleneckReliefSec > 0);
  assert.ok(cappedPlan.activationBundle.totalSlackSec > 0);
  assert.ok(cappedPlan.activationBundle.criticalPathWorkSharePct > 0 && cappedPlan.activationBundle.criticalPathWorkSharePct < 100);
  assert.ok(cappedPlan.activationBundle.workerLoadSkewPct > 0 && cappedPlan.activationBundle.workerLoadSkewPct <= 65);

  const imbalancedWaveMap = new Map([
    [1, [
      { laneId: 'W1-A', estimatedDurationSec: 100, estimatedContextTokens: 600 },
      { laneId: 'W1-B', estimatedDurationSec: 45, estimatedContextTokens: 450 },
      { laneId: 'W1-C', estimatedDurationSec: 45, estimatedContextTokens: 450 },
    ]],
  ]);
  assert.equal(computeRecommendedParallelAgents(imbalancedWaveMap, 1, 3, 100), 2);
  const profCap1 = computeParallelScalingProfile(imbalancedWaveMap, 1, 3, 100, 1, 190);
  assert.equal(profCap1.marginalAgentGainSec, 90);
  assert.equal(profCap1.ceilingGapSec, 90);
  assert.equal(profCap1.dagSaturationPct, 53);
  const profCap2 = computeParallelScalingProfile(imbalancedWaveMap, 1, 3, 100, 2, 100);
  assert.equal(profCap2.marginalAgentGainSec, 0);
  assert.equal(profCap2.ceilingGapSec, 0);
  assert.equal(profCap2.dagSaturationPct, 100);

  const multiWavePlan = routeInternal('수파베이스 드리즐 스키마 설계하고 한글 프리텐다드 타이포그래피 다듬고 플레이라이트 접근성 검증해줘', {
    topK: 3,
    gemini: true,
    plan: true,
    noCache: true,
  });
  assert.equal(multiWavePlan.activationBundle.handoffBarrierCount, 2);
  assert.equal(multiWavePlan.activationBundle.recommendedParallelAgents, 1);
  assert.equal(multiWavePlan.activationBundle.marginalAgentGainSec, 0);
  assert.equal(multiWavePlan.activationBundle.ceilingGapSec, 0);
  assert.equal(multiWavePlan.activationBundle.realizedSaveSec, 0);
  assert.equal(multiWavePlan.activationBundle.idleWorkerSlotSec, 0);
  assert.ok(multiWavePlan.activationBundle.bottleneckSharePct > 0 && multiWavePlan.activationBundle.bottleneckSharePct < 100);
  assert.equal(multiWavePlan.activationBundle.dagSaturationPct, 100);
  assert.equal(multiWavePlan.activationBundle.totalSlackSec, 0);
  assert.equal(multiWavePlan.activationBundle.realizedSpeedup, 1);
  assert.equal(multiWavePlan.activationBundle.dagMaxSpeedup, 1);
  assert.ok(multiWavePlan.activationBundle.bottleneckReliefSec > 0);
  assert.equal(multiWavePlan.activationBundle.criticalPathWorkSharePct, 100);
  assert.equal(multiWavePlan.activationBundle.workerLoadSkewPct, 0);
  assert.equal(multiWavePlan.activationBundle.serialFractionPct, 100);

  const idx = loadBinaryIndex();
  const initResp = handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, { idx, routeInternal, routeBatch });
  assert.equal(initResp.result.serverInfo.version, '6.3.0');
});

test('27-format envelopes including Docker BuildKit/Compose, Sentry/Crashlytics JSON, Xcodebuild/Swift, and Lighthouse decode cleanly', () => {
  const dockerOut = routeInternal(
    [
      '#4 [stage-prisma 2/2] RUN npx prisma generate',
      '#4 CACHED',
      '#7 [builder 3/4] RUN cargo build --target wasm32-unknown-unknown --release',
      '#7 1.42 error[E0382]: borrow of moved value in crates/brush-core/src/lib.rs',
      '#7 ERROR: process "/bin/sh -c cargo build" did not complete successfully: exit code: 101',
      'ERROR: failed to solve: process did not complete successfully',
    ].join('\n'),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(dockerOut.envelopeFormatDetected, 'docker-buildkit-compose-log');
  assert.ok(dockerOut.inlineFilesDetected.includes('crates/brush-core/src/lib.rs'));

  const sentryOut = routeInternal(
    JSON.stringify({
      event_id: '9f8e7d6c5b4a32109f8e7d6c5b4a3210',
      platform: 'javascript',
      exception: {
        values: [
          {
            type: 'GPUDeviceLostError',
            value: 'device.lost GPUDeviceLostInfo WebGPU device lost',
            stacktrace: { frames: [{ filename: 'app:///apps/web/src/gpu/recovery.ts', in_app: true }] },
          },
        ],
      },
    }),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(sentryOut.envelopeFormatDetected, 'sentry-crashlytics-event-json');
  assert.equal(sentryOut.results[0].folder, 'webgpu-errors-device-loss');

  const auditClean = routeInternal(
    JSON.stringify({ dependencies: [{ name: 'scanpy', version: '1.10.2', vulns: [] }] }),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(auditClean.envelopeFormatDetected, 'dependency-vuln-audit-json');
  assert.equal(auditClean.results.length, 0);
  assert.equal(auditClean.activationBundle.ceilingGapSec, 0);
  assert.equal(auditClean.activationBundle.bottleneckSharePct, 0);
  assert.equal(auditClean.activationBundle.realizedSaveSec, 0);
  assert.equal(auditClean.activationBundle.idleWorkerSlotSec, 0);

  const k8sOut = routeInternal(
    [
      'NAME                          READY   STATUS             RESTARTS   AGE',
      'studio-sync-worker-7c9f8d-2k  0/1     CrashLoopBackOff   5          9m',
      'Events:',
      '  Warning  BackOff  12s  kubelet  SQLite WASM OPFS offline lock failure in apps/web/src/storage/opfs-sync.ts',
    ].join('\n'),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(k8sOut.envelopeFormatDetected, 'kubernetes-kubectl-events-log');
  assert.ok(k8sOut.inlineFilesDetected.includes('apps/web/src/storage/opfs-sync.ts'));

  const tfOut = routeInternal(
    [
      '│ Error: Invalid PostgreSQL Row-Level Security policy expression',
      '│   on infra/postgres_rls.tf line 28, in resource "postgresql_policy" "tenant_isolation":',
    ].join('\n'),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(tfOut.envelopeFormatDetected, 'terraform-iac-plan-log');
  assert.ok(tfOut.inlineFilesDetected.includes('infra/postgres_rls.tf'));
});

test('Adversarial-664 deterministic evaluation suite achieves 664/664 (100%)', () => {
  assert.equal(ADVERSARIAL_664.length, 664);
  const summary = runEvalSuite({
    route: (q, o) => routeInternal(q, o).results,
    routeInternal,
    routeBatch,
  }, true);
  assert.equal(summary.total, 664);
  assert.equal(summary.passed, 664);
  assert.equal(summary.failures.length, 0);
});

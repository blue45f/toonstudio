'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { routeInternal, loadBinaryIndex, handleMcpRequest, routeBatch } = require(path.join(__dirname, 'skill-router.cjs'));
const { ADVERSARIAL_524, runEvalSuite } = require(path.join(__dirname, 'skill-router-eval.cjs'));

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

test('black-box, version-pin, third-party/vendor-owned, no-op/dry-run, shadow/quarantine, and double-negation gates', () => {
  const blackBoxEn = routeInternal(
    'Treat legacy Firebase as a black-box, pin Prisma to its current version, and architect SQLite WASM OPFS offline durability storage',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.ok(blackBoxEn.negatedTargets.includes('firebase'));
  assert.ok(blackBoxEn.negatedTargets.includes('prisma'));
  assert.ok(!blackBoxEn.results.some((r) => (r.folder || r.name).includes('firebase') || (r.folder || r.name).includes('prisma')));

  const scopeKo = routeInternal(
    '블렌더 어댑터는 노옵 처리하고 프리즈마는 현재 버전으로 고정해 두고 파이어베이스는 서드파티 소관이라 웹툰 SQLite WASM OPFS 오프라인 저장소 내구성 고도화해줘',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.ok(scopeKo.negatedTargets.includes('블렌더'));
  assert.ok(scopeKo.negatedTargets.includes('프리즈마'));
  assert.ok(scopeKo.negatedTargets.includes('파이어베이스'));
  assert.ok(!scopeKo.results.some((r) => (r.folder || r.name).includes('firebase') || (r.folder || r.name).includes('blender') || (r.folder || r.name).includes('prisma')));

  const doubleNegKo = routeInternal(
    '플레이라이트 접근성 검증은 절대 허투루 하지 말고 서비스 완성도 감사도 대충 넘기지 말고 진행해줘',
    { topK: 3, gemini: true, noCache: true },
  );
  assert.equal(doubleNegKo.negatedTargets.length, 0);
  const dnNames = doubleNegKo.results.map((r) => r.folder || r.name);
  assert.ok(dnNames.includes('playwright-ux-verification'));
  assert.ok(dnNames.includes('service-completeness-gate'));
});

test('60-domain ASTs (Solana Anchor, Cairo Starknet, Scanpy scRNA, Proptest, Algorand, RDKit) and 39-domain diagnostics / 40-domain CLIs decode accurately', () => {
  const solanaOut = routeInternal(
    'programs/vault/src/lib.rs #[program] #[derive(Accounts)] invoke_signed Pubkey::find_program_address 솔라나 앵커프로그램 CPI PDA 취약점 스캔',
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.ok(solanaOut.codeSignaturesDetected.includes('ast-solana-anchor-program'));
  assert.equal(solanaOut.results[0].folder, 'solana-vulnerability-scanner');
  assert.equal(solanaOut.activationBundle.workPackets[0].verifyCommand, 'cargo check --workspace');

  const cairoOut = routeInternal(
    'contracts/vault.cairo #[starknet::contract] #[storage] struct Storage { balance: felt252 } fn deposit(ref self: ContractState) { let c = get_caller_address(); } 카이로 스타크넷 보안 감사',
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.ok(cairoOut.codeSignaturesDetected.includes('ast-cairo-starknet-contract'));
  assert.equal(cairoOut.results[0].folder, 'cairo-vulnerability-scanner');
  assert.equal(cairoOut.activationBundle.workPackets[0].verifyCommand, 'scarb test');

  const ctOut = routeInternal(
    'dudect --measurements 100000 && valgrind --tool=memcheck ./timecop_bench dudect: not constant time (max t = 14.82 exceeds threshold) 상수시간 타이밍 부채널 검증',
    { topK: 2, gemini: true, noCache: true },
  );
  assert.ok(ctOut.cliUrlSignalsDetected.includes('cli-dudect-valgrind-timecop'));
  assert.ok(ctOut.diagnosticsDetected.includes('dudect-timing-leak-err'));
  assert.equal(ctOut.results[0].folder, 'constant-time-testing');
});

test('subagent workPackets compute realizedSpeedup, criticalPathWorkSharePct, handoffBarrierCount, workerLoadSkewPct, and MCP v5.8.0 metadata', () => {
  const cappedPlan = routeInternal('코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘', {
    topK: 3,
    maxParallelAgents: 2,
    gemini: true,
    plan: true,
    noCache: true,
  });
  assert.equal(cappedPlan.activationBundle.concurrencyCapApplied, 2);
  assert.equal(cappedPlan.activationBundle.maxConcurrency, 2);
  assert.equal(cappedPlan.activationBundle.handoffBarrierCount, 0);
  assert.ok(cappedPlan.activationBundle.realizedSpeedup > 1 && cappedPlan.activationBundle.realizedSpeedup <= 2);
  assert.ok(cappedPlan.activationBundle.realizedSpeedup < cappedPlan.activationBundle.parallelSpeedup);
  assert.ok(cappedPlan.activationBundle.criticalPathWorkSharePct > 0 && cappedPlan.activationBundle.criticalPathWorkSharePct < 100);
  assert.ok(cappedPlan.activationBundle.workerLoadSkewPct > 0 && cappedPlan.activationBundle.workerLoadSkewPct <= 65);

  const multiWavePlan = routeInternal('수파베이스 드리즐 스키마 설계하고 한글 프리텐다드 타이포그래피 다듬고 플레이라이트 접근성 검증해줘', {
    topK: 3,
    gemini: true,
    plan: true,
    noCache: true,
  });
  assert.equal(multiWavePlan.activationBundle.handoffBarrierCount, 2);
  assert.equal(multiWavePlan.activationBundle.realizedSpeedup, 1);
  assert.equal(multiWavePlan.activationBundle.criticalPathWorkSharePct, 100);
  assert.equal(multiWavePlan.activationBundle.workerLoadSkewPct, 0);
  assert.equal(multiWavePlan.activationBundle.serialFractionPct, 100);

  const idx = loadBinaryIndex();
  const initResp = handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, { idx, routeInternal, routeBatch });
  assert.equal(initResp.result.serverInfo.version, '5.8.0');
});

test('19-format envelopes including Pytest Console Log, Ruff/Mypy/Pyright, ESLint/Biome JSON, and TSC Compiler Log decode cleanly', () => {
  const pytestOut = routeInternal(
    [
      '============================= test session starts ==============================',
      'PASSED tests/test_prisma_legacy.py::test_ok',
      'FAILED pipelines/scrna_qc.py::test_scrna_anndata_qc - ValueError: sc.pp.calculate_qc_metrics(adata) pct_counts_mt failed on ad.read_h5ad("pbmc.h5ad")',
      '========================= 1 failed, 1 passed in 0.91s ==========================',
    ].join('\n'),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(pytestOut.envelopeFormatDetected, 'pytest-console-log');
  assert.ok(pytestOut.inlineFilesDetected.includes('pipelines/scrna_qc.py'));
  assert.equal(pytestOut.results[0].folder, 'single-cell-rna-qc');

  const pyrightOut = routeInternal(
    JSON.stringify({
      version: '1.1.390',
      summary: { filesAnalyzed: 2, errorCount: 1, warningCount: 1 },
      generalDiagnostics: [
        { file: '/workspace/packages/db/prisma_sync.py', severity: 'warning', rule: 'reportUnusedImport', message: 'Prisma unused import' },
        { file: '/workspace/scripts/escrow_contract.py', severity: 'error', rule: 'reportAttributeAccessIssue', message: 'Assert(Txn.rekey_to() == Global.zero_address()) Algorand PyTEAL rekey vulnerability' },
      ],
    }),
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(pyrightOut.envelopeFormatDetected, 'ruff-mypy-pyright-log');
  assert.ok(pyrightOut.inlineFilesDetected.includes('scripts/escrow_contract.py'));
  assert.equal(pyrightOut.results[0].folder, 'algorand-vulnerability-scanner');

  const pytestClean = routeInternal(
    '============================= test session starts ==============================\n============================== 4 passed in 0.14s ===============================',
    { topK: 2, gemini: true, plan: true, noCache: true },
  );
  assert.equal(pytestClean.envelopeFormatDetected, 'pytest-console-log');
  assert.equal(pytestClean.results.length, 0);
  assert.equal(pytestClean.activationBundle.realizedSpeedup, 1);
  assert.equal(pytestClean.activationBundle.criticalPathWorkSharePct, 0);
});

test('Adversarial-524 deterministic evaluation suite achieves 524/524 (100%)', () => {
  assert.equal(ADVERSARIAL_524.length, 524);
  const summary = runEvalSuite({
    route: (q, o) => routeInternal(q, o).results,
    routeInternal,
    routeBatch,
  }, true);
  assert.equal(summary.total, 524);
  assert.equal(summary.passed, 524);
  assert.equal(summary.failures.length, 0);
});

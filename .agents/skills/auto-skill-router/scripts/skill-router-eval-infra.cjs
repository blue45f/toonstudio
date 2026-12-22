'use strict';
/**
 * skill-router-eval-infra.cjs: Adversarial cases 637..664 (SKR4+ v6.3.0) covering:
 *   - 29-Format Envelopes (`kubernetes-kubectl-events-log` & `terraform-iac-plan-log` + clean abstains)
 *   - Ring-Fenced, Sunset-Adapter, Zero-Traffic / Traffic-Drain, Cold-Archive & Double-Negation Mandatory-Inclusion Gates
 *   - 80-Domain ASTs (Sonner Toast, Prefers-Reduced-Motion, Vercel Chat SDK, Humanoid VRMA Retarget),
 *     54-Domain Diagnostics (Flake Ledger Retry-Pass, Reactome Pathway Enrichment, EMBL-EBI OLS Ontology),
 *     and 60-Domain CLIs (Vercel AI Gateway, Firebase App Hosting, Harness Threat Model, Foldseek Structural Search)
 *   - Realized Wall-Clock Savings (`realizedSaveSec`) & Provisioned Idle Worker-Slot Capacity (`idleWorkerSlotSec`) Conservation Laws
 */

const CASES_637_TO_664 = [
  // Category 93: Kubernetes Kubectl/Helm Events & Terraform/OpenTofu IaC Plan Envelopes (7)
  {
    id: 'KT637',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      'NAME                          READY   STATUS             RESTARTS      AGE',
      'studio-prisma-0               1/1     Running            0             4d',
      'studio-sync-worker-7c9f8d-2k  0/1     CrashLoopBackOff   6 (32s ago)   12m',
      'Events:',
      '  Type     Reason   Age                From     Message',
      '  ----     ------   ----               ----     -------',
      '  Normal   Pulled   12m                kubelet  Successfully pulled image "blender-preview:4.2"',
      '  Warning  BackOff  15s (x24 over 9m)  kubelet  Back-off restarting failed container: SQLite WASM OPFS offline durability lock failure in apps/web/src/storage/opfs-sync.ts',
    ].join('\n'),
    opts: { topK: 3, gemini: true, plan: true },
    expectEnvelopeFormat: 'kubernetes-kubectl-events-log',
    expectPacketFile: 'apps/web/src/storage/opfs-sync.ts',
    forbidAnyInTop3: ['blender-3d-vrm-modeling'],
    expectAny: ['offline-pwa-firebase-sync', 'toonstudio-domain-suite'],
  },
  {
    id: 'KT638',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      'Error: UPGRADE FAILED: post-upgrade hooks failed: 1 error occurred:',
      '  * job studio-rls-migrate failed: BackoffLimitExceeded',
      'Events:',
      '  Warning  Failed  4s  job-controller  PostgreSQL Drizzle Row-Level Security migration failed on migrations/0042_tenant_rls.sql',
    ].join('\n'),
    opts: { topK: 2, gemini: true, plan: true },
    expectEnvelopeFormat: 'kubernetes-kubectl-events-log',
    expectPacketFile: 'migrations/0042_tenant_rls.sql',
    expectAny: ['postgres-drizzle-migrations'],
  },
  {
    id: 'KT639',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      'NAME                      READY   STATUS    RESTARTS   AGE',
      'studio-api-6d8f9b7c-4x2p  1/1     Running   0          2d',
      'studio-web-5b4c7a9d-9m1n  1/1     Running   0          2d',
      'Events:',
      '  Type    Reason     Age   From               Message',
      '  Normal  Scheduled  2d    default-scheduler  Successfully assigned default/studio-api to node-1',
      '  Normal  Started    2d    kubelet            Started container studio-api',
    ].join('\n'),
    opts: { topK: 3, maxParallelAgents: 2, gemini: true, plan: true },
    expectEnvelopeFormat: 'kubernetes-kubectl-events-log',
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },
  {
    id: 'KT640',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      'blender_render_node.pool: Refreshing state... [id=pool-blender-01]',
      'Planning failed. Terraform encountered an error while generating this plan.',
      '╷',
      '│ Error: Invalid PostgreSQL Row-Level Security policy expression in Drizzle migration schema',
      '│',
      '│   with postgresql_policy.tenant_isolation,',
      '│   on infra/postgres_rls.tf line 28, in resource "postgresql_policy" "tenant_isolation":',
      '│   28:   using = "tenant_id = current_setting(app.tenant_id)::uuid"',
      '╵',
    ].join('\n'),
    opts: { topK: 3, gemini: true, plan: true },
    expectEnvelopeFormat: 'terraform-iac-plan-log',
    expectPacketFile: 'infra/postgres_rls.tf',
    expectPacketVerifyCmd: 'terraform validate',
    forbidAnyInTop3: ['blender-3d-vrm-modeling'],
    expectAny: ['postgres-drizzle-migrations'],
  },
  {
    id: 'KT641',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: JSON.stringify({
      format_version: '1.0',
      valid: false,
      error_count: 1,
      warning_count: 0,
      diagnostics: [
        {
          severity: 'error',
          summary: 'WebGPU WGSL compute shader pipeline binding validation failed',
          detail: 'Storage buffer binding group mismatch in brush compute shader module',
          range: { filename: 'infra/cdn_shaders.tf', start: { line: 14, column: 3 } },
        },
      ],
    }),
    opts: { topK: 3, gemini: true, plan: true },
    expectEnvelopeFormat: 'terraform-iac-plan-log',
    expectPacketFile: 'infra/cdn_shaders.tf',
    expectAny: ['canvas-webgpu-3d-guard', 'webgpu-wgsl-compute-shaders'],
  },
  {
    id: 'KT642',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      JSON.stringify({ '@level': 'info', '@message': 'blender_worker.preview: Refresh complete [id=preview-1]', type: 'refresh_complete' }),
      JSON.stringify({
        '@level': 'error',
        '@message': 'Error: firebase apphosting:backends:create failed for apphosting.yaml',
        type: 'diagnostic',
        diagnostic: {
          severity: 'error',
          summary: 'firebase apphosting:backends:create rollout failed on apphosting.yaml runConfig concurrency',
          range: { filename: 'infra/apphosting.tf' },
        },
      }),
    ].join('\n'),
    opts: { topK: 2, gemini: true, plan: true },
    expectEnvelopeFormat: 'terraform-iac-plan-log',
    expectCliUrl: 'cli-firebase-apphosting',
    expectPacketFile: 'infra/apphosting.tf',
    expectAny: ['firebase-app-hosting-basics'],
  },
  {
    id: 'KT643',
    cat: 'kubernetesKubectlAndTerraformIacEnvelopes',
    q: [
      'Terraform used the selected providers to generate the following execution plan.',
      'No changes. Your infrastructure matches the configuration.',
      'Apply complete! Resources: 0 added, 0 changed, 0 destroyed.',
    ].join('\n'),
    opts: { topK: 3, gemini: true, plan: true },
    expectEnvelopeFormat: 'terraform-iac-plan-log',
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },

  // Category 94: Ring-Fenced, Sunset-Adapter, Traffic-Drain, Cold-Archive & Double-Negation Gates (7)
  {
    id: 'RF644',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: 'Ring-fence Prisma in legacy billing, keep Firebase on a sunset-adapter only, and architect SQLite WASM OPFS offline durability storage',
    opts: { topK: 3, gemini: true },
    expectNegated: 'prisma',
    forbidAnyInTop3: ['offline-first-firebase', 'firebase-app-hosting-basics', 'offline-pwa-firebase-sync'],
    expectAny: ['toonstudio-opfs-sqlite-durability'],
  },
  {
    id: 'RF645',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: 'Drain traffic off Blender preview workers, move Stripe webhooks to cold-archive storage, and optimize WebGPU WGSL brush compute shaders',
    opts: { topK: 3, gemini: true },
    expectNegated: 'blender',
    forbidAnyInTop3: ['blender-3d-vrm-modeling'],
    expectAny: ['canvas-webgpu-3d-guard', 'webgpu-wgsl-compute-shaders'],
  },
  {
    id: 'RF646',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: '프리즈마는 레거시 모듈에 링펜스 격리해 두고 파이어베이스는 선셋 어댑터로만 유지하고 수파베이스 드리즐 RLS 무중단 마이그레이션 설계해줘',
    opts: { topK: 3, gemini: true },
    expectNegated: '프리즈마',
    forbidAnyInTop3: ['offline-first-firebase', 'firebase-app-hosting-basics'],
    expectAny: ['postgres-drizzle-migrations'],
  },
  {
    id: 'RF647',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: '블렌더는 트래픽 드레인 상태로 빼두고 딥그램은 콜드 아카이브로 넘겨두고 프리텐다드 한글 타이포그래피 줄바꿈 다듬어줘',
    opts: { topK: 3, gemini: true },
    expectNegated: '블렌더',
    forbidAnyInTop3: ['blender-3d-vrm-modeling'],
    expectAny: ['korean-typography'],
  },
  {
    id: 'RF648',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: 'Never ring-fence Playwright WCAG E2E accessibility verification as non-blocking and do not drain focus away from service completeness gates',
    opts: { topK: 3, gemini: true },
    expectZeroNegated: true,
    expectAllInTop3: [['playwright-ux-verification'], ['service-completeness-gate']],
  },
  {
    id: 'RF649',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: '플레이라이트 접근성 감사는 절대 비차단 항목으로 치부하지 말고 레드팀 적대적 코드 검증도 함께 실행해줘',
    opts: { topK: 3, gemini: true },
    expectZeroNegated: true,
    expectAllInTop3: [['playwright-ux-verification'], ['adversarial-fresh-verifier']],
  },
  {
    id: 'RF650',
    cat: 'ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates',
    q: 'Put GraphQL on a deprecation-track, keep Docker in a zero-traffic pool, and humanize Korean business report MTPE 번역투 윤문',
    opts: { topK: 3, gemini: true },
    expectNegated: 'graphql',
    expectAny: ['humanize-korean', 'humanizer-ko', 'korean-translation-polisher'],
  },

  // Category 95: Extended 80-AST / 54-Diag / 60-CLI Signatures (7)
  {
    id: 'AC651',
    cat: 'extended80Ast54Diag60Cli',
    q: 'apps/web/src/ui/ToastHost.tsx import { Toaster, toast } from "sonner"; <Toaster richColors closeButton position="bottom-right" /> toast.promise(saveEpisode(), { loading: "Saving", success: "Saved", error: "Error" }); 소너토스트 알림 정리',
    opts: { topK: 2, gemini: true },
    expectCodeAst: 'ast-sonner-toast-promise',
    expectTop1: 'ask-sonner',
  },
  {
    id: 'AC652',
    cat: 'extended80Ast54Diag60Cli',
    q: 'apps/web/src/motion/spring.css @media (prefers-reduced-motion: reduce) { .drawer { transition: none; } } const reduced = useReducedMotion(); 저모션접근성 애니메이션 폴백 구성',
    opts: { topK: 2, gemini: true },
    expectCodeAst: 'ast-prefers-reduced-motion-tier',
    expectTop1: 'accessible-animation',
  },
  {
    id: 'AC653',
    cat: 'extended80Ast54Diag60Cli',
    q: 'apps/bot/src/index.ts import { createSlackAdapter } from "@chat-adapter/slack"; const bot = new Chat({ adapters: { slack: createSlackAdapter() } }); 버셀챗에스디케이 멀티플랫폼 봇 핸들러',
    opts: { topK: 2, gemini: true },
    expectCodeAst: 'ast-vercel-chat-sdk-bot',
    expectTop1: 'chat-sdk',
  },
  {
    id: 'AC654',
    cat: 'extended80Ast54Diag60Cli',
    q: 'assets/motions/walk_cycle.vrma bpy.ops.export_scene.vrma() vrma-create humanoid retarget BVH skeleton human_bones 브이알엠에이리타겟 모션 파이프라인',
    opts: { topK: 2, gemini: true },
    expectCodeAst: 'ast-humanoid-vrma-retarget',
    expectTop1: 'humanoid-motion-retarget',
  },
  {
    id: 'AC655',
    cat: 'extended80Ast54Diag60Cli',
    q: 'ci/flake-audit.ts npx playwright test --fail-on-flaky-tests --trace on-first-retry --repeat-each=20 NEXTEST_EXPERIMENTAL_LIBTEST_JSON=1 플레이크원장 재시도 통과 테스트 격리',
    opts: { topK: 2, gemini: true },
    expectDiag: 'flake-ledger-retry-pass-diag',
    expectTop1: 'flake-ledger',
  },
  {
    id: 'AC656',
    cat: 'extended80Ast54Diag60Cli',
    q: 'Reactome pathway enrichment AnalysisService unmapped identifiers R-HSA-1640170 리액톰경로 과발현 분석 및 --obo_id GO:0006915 EMBL-EBI OLS ontology hierarchy ancestors 올스온톨로지 계층 탐색',
    opts: { topK: 3, gemini: true },
    expectDiag: 'reactome-pathway-enrichment-diag',
    expectAllInTop3: [['reactome-database'], ['embl-ebi-ols']],
  },
  {
    id: 'AC657',
    cat: 'extended80Ast54Diag60Cli',
    q: 'vercel ai-gateway budgets --json 에이아이게이트웨이 비용 한도 점검하고 harness threat-model --stride 하네스위협모델 보안 경계 감사 및 foldseek easy-search query.pdb targetDB aln.m8 tmpDir 폴드시크 단백질 구조 검색',
    opts: { topK: 3, gemini: true },
    expectCliUrl: 'cli-vercel-ai-gateway',
    expectAllInTop3: [['ai-gateway'], ['harness-threat-model'], ['foldseek-structural-search']],
  },

  // Category 96: Realized Parallel Wall-Clock Savings (`realizedSaveSec`) & Provisioned Idle Worker-Slot Capacity (`idleWorkerSlotSec`) Conservation Laws (7)
  {
    id: 'SI658',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 1, gemini: true, plan: true },
    expectConcurrencyCap: 1,
    expectMaxConcurrency: 1,
    expectRealizedSaveExact: 0,
    expectIdleSlotExact: 0,
    expectCeilingGapPositive: true,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI659',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 2, gemini: true, plan: true },
    expectConcurrencyCap: 2,
    expectMaxConcurrency: 2,
    expectRealizedSavePositive: true,
    expectIdleSlotPositive: true,
    expectCeilingGapPositive: true,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI660',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 3, gemini: true, plan: true },
    expectConcurrencyCap: 3,
    expectMaxConcurrency: 3,
    expectRealizedSavePositive: true,
    expectIdleSlotPositive: true,
    expectCeilingGapExact: 0,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI661',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '프리텐다드 한글 타이포그래피 줄바꿈 다듬고 에디터 툴바 프로퍼티 인스펙터 크롬 밀도 정돈한 뒤 플레이라이트 접근성 E2E 테스트 검증해줘',
    opts: { topK: 3, gemini: true, plan: true },
    expectParallelWave: true,
    expectHandoffBarriersMin: 1,
    expectRealizedSavePositive: true,
    expectIdleSlotGtTotalSlack: true,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI662',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '수파베이스 드리즐 스키마 설계하고 한글 프리텐다드 타이포그래피 다듬고 플레이라이트 접근성 검증해줘',
    opts: { topK: 3, gemini: true, plan: true },
    expectMaxConcurrency: 1,
    expectHandoffBarriersExact: 2,
    expectRealizedSaveExact: 0,
    expectIdleSlotExact: 0,
    expectCeilingGapExact: 0,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI663',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: '수파베이스 드리즐 RLS 무중단 마이그레이션 스키마 설계해줘',
    opts: { topK: 1, gemini: true, plan: true },
    expectMaxConcurrency: 1,
    expectRealizedSaveExact: 0,
    expectIdleSlotExact: 0,
    expectBottleneckShareExact: 100,
    expectSaveAndIdleConservationInvariants: true,
  },
  {
    id: 'SI664',
    cat: 'realizedSaveAndIdleWorkerSlot',
    q: 'No changes. Your infrastructure matches the configuration.\n\nTerraform has compared your real infrastructure against your configuration and found no differences, so no changes are needed.',
    opts: { topK: 3, maxParallelAgents: 3, gemini: true, plan: true },
    expectEnvelopeFormat: 'terraform-iac-plan-log',
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },
];

function printEvalBreakdownConsole(summary) {
  const b = summary.breakdown;
  console.log(`[${summary.suite}] ${summary.passed}/${summary.total} (${summary.accuracyPct}%) in ${summary.totalEvalTimeMs} ms (${summary.avgQueryMs} ms/query)`);
  console.log(`  Golden-24: ${b.golden24} | Typos: ${b.severeTypos} | IME: ${b.imeMistypes} | Loanwords: ${b.koreanLoanwords} | Compounds: ${b.unspacedCompounds} | Negations: ${b.queryNegations} | Virtual+File: ${b.virtualAndFileGuards} | Acronym: ${b.acronymAndChaosGuards}`);
  console.log(`  Jamo-Fuzzy: ${b.koreanJamoTypos} | PhaseDAG: ${b.phaseDagAndTripleChaos} | Choseong: ${b.choseongAndShorthand} | Mixed+CompJamo: ${b.compoundJamoAndMixedGlue} | FileSym: ${b.fileSymbolAndChatterGuards} | ContrastivePivot: ${b.contrastivePivotAndMigration} | Chained2Stage: ${b.chainedTwoStageTransduction} | WaveDAG+LeafCwd: ${b.parallelWaveDagAndLeafCwd}`);
  console.log(`  StacktraceDiag: ${b.stacktraceDiagnostics} | MixedParticle+MultiNeg: ${b.mixedParticleAndMultiNeg} | PhoneticAcronym: ${b.phoneticAcronymAndTelemetry} | InlinePath+Slash: ${b.inlinePathAndSlashPins} | ScopedPhraseNeg: ${b.scopedNounPhraseNegation} | ExtDiag+Abbr: ${b.extendedDiagAndAbbrev} | CodeAST: ${b.codeAstFingerprints} | DeferGate: ${b.temporalDeferralGate} | Slash+Homonym: ${b.slashFocusAndHomonymGuard}`);
  console.log(`  UnifiedDiffPolarity: ${b.unifiedDiffPolarity} | DefectPreventionGuard: ${b.defectPreventionPolarity} | ManifestAST+PhaseLock: ${b.manifestAstAndPhaseLock} | SessionContinuity: ${b.multiTurnSessionContinuity} | LoadedDedup: ${b.loadedSkillDeduplication} | 19-AST+CodeFence: ${b.extended19AstAndCodeFence} | WorkPackets+Batch: ${b.subagentWorkPacketsAndBatch}`);
  console.log(`  ContrastiveRetention: ${b.contrastiveRetentionGates} | CLI+DocsURL: ${b.cliAndOfficialDocsUrls} | FileAffinityIsolation: ${b.fileAffinityWorktreeIsolation} | GluedColloquial+URL: ${b.gluedColloquialAndUrlChaos}`);
  console.log(`  ChecklistPolarity: ${b.checklistStatePolarity} | TranscriptSplitter: ${b.transcriptAutoTurnSplitter} | 24-AST+12-Diag: ${b.extended24AstAnd12Diag} | MergeGate+Role+Tokens: ${b.mergeGatesRolesAndTokenBudgets}`);
  console.log(`  JSONEnvelopes: ${b.structuredJsonEnvelopes} | Paren+IgnoreGates: ${b.parentheticalAndIgnoreGates} | 28-AST+15-Diag: ${b.containerCssGraphqlPerfAstDiag} | ConflictRisk+VerifyCmd: ${b.conflictRiskAndVerifyCommands}`);
  console.log(`  YAMLEnvelopes: ${b.yamlTicketEnvelopes} | XMLEnvelopes: ${b.xmlStructuredTagEnvelopes} | ClauseComma+32AST: ${b.clauseCommaAnd32Ast18Diag} | ReadyLanes+Rollback: ${b.readyLanesCriticalTokensRollback}`);
  console.log(`  SARIF+HTTPWire: ${b.sarifAndHttpWireEnvelopes} | DoubleNeg+Aside: ${b.doubleNegationAndAsideGates} | 36-AST+21-Diag+16-CLI: ${b.extended36Ast21Diag16Cli} | HandoffArtifacts+Budget: ${b.handoffArtifactsAndTokenBudget}`);
  console.log(`  JUnitTAP+NDJSON: ${b.ciTestReportAndNdjsonLogs} | PreferOver+Deprecate: ${b.comparativePreferenceAndDeprecation} | 40-AST+24-Diag+20-CLI: ${b.mcpBigqueryD3TokensFfmpegAstDiagCli} | CPMTimeline+Escalation: ${b.criticalPathTimelineAndEscalation}`);
  console.log(`  GHA+OTelTrace: ${b.githubActionsAndOtelTraceEnvelopes} | OffMigrate+Freeze: ${b.offMigrationAndFrozenZoneGates} | 44-AST+27-Diag+24-CLI: ${b.extended44Ast27Diag24Cli} | CPMSlack+ConcurrencyCap: ${b.cpmSlackFloatAndConcurrencyCap}`);
  console.log(`  PlaywrightJSON+GitLabCI: ${b.playwrightJsonAndGitlabCiEnvelopes} | ReadOnly+OutOfScope+Retire: ${b.readOnlyRefOutOfScopeAndRetireGates} | 48-AST+30-Diag+28-CLI: ${b.extended48Ast30Diag28Cli} | LPTWorkerSlots+Util: ${b.lptWorkerSlotsAndUtilization}`);
  console.log(`  VitestJest+CargoRustc: ${b.vitestJestAndCargoRustcEnvelopes} | LockIn+KillSwitch+OffLimits: ${b.vendorLockInKillSwitchAndOffLimits} | 52-AST+33-Diag+32-CLI: ${b.extended52Ast33Diag32Cli} | AmdahlSerial+Bottleneck+SlotTok: ${b.amdahlSerialBottleneckAndSlotTokens}`);
  console.log(`  ESLintBiome+TSCLog: ${b.eslintBiomeAndTscCompilerEnvelopes} | ShadowStub+Quarantine+Team: ${b.shadowStubQuarantineAndTeamGates} | 56-AST+36-Diag+36-CLI: ${b.extended56Ast36Diag36Cli} | HandoffBarriers+WorkerSkew: ${b.handoffBarriersAndWorkerLoadSkew}`);
  console.log(`  Pytest+RuffMypyPyright: ${b.pytestAndRuffMypyPyrightEnvelopes} | BlackBox+Pin+3rdParty+NoOp: ${b.blackBoxVersionPinThirdPartyAndNoOpGates} | 60-AST+39-Diag+40-CLI: ${b.extended60Ast39Diag40Cli} | RealizedSpeedup+CritShare: ${b.realizedSpeedupAndCritWorkShare}`);
  console.log(`  GoTestGolangCI+AppleIPS: ${b.goTestGolangciAndAppleIpsEnvelopes} | AirGap+Shim+CodeFreeze: ${b.airGapLegacyShimAndCodeFreezeGates} | 64-AST+42-Diag+44-CLI: ${b.extended64Ast42Diag44Cli} | DagMaxSpeedup+Relief: ${b.dagMaxSpeedupAndBottleneckRelief}`);
  console.log(`  GradleMaven+DepAudit: ${b.gradleMavenAndDepVulnEnvelopes} | SplitPR+Sprint+Compliance+Canary: ${b.splitPrNextSprintComplianceAndCanaryGates} | 68-AST+45-Diag+48-CLI: ${b.extended68Ast45Diag48Cli} | OptimalAgents+TotalSlack: ${b.optimalAgentsAndTotalSlack}`);
  console.log(`  XcodeSwift+Lighthouse: ${b.xcodebuildSwiftAndLighthouseEnvelopes} | Icebox+Sunset+DarkLaunch+Mock: ${b.iceboxSunsetDarkLaunchAndMockBoundaryGates} | 72-AST+48-Diag+52-CLI: ${b.extended72Ast48Diag52Cli} | MarginalGain+Saturation: ${b.marginalAgentGainAndDagSaturation}`);
  console.log(`  DockerBuildKit+SentryCrashlytics: ${b.dockerBuildkitComposeAndSentryCrashlyticsEnvelopes} | Strangler+Tombstone+DeadPath+Canary: ${b.stranglerFigTombstoneDeadPathAndSyntheticCanaryGates} | 76-AST+51-Diag+56-CLI: ${b.extended76Ast51Diag56Cli} | CeilingGap+BottleneckShare: ${b.ceilingGapAndBottleneckShare}`);
  console.log(`  K8sKubectl+TerraformIaC: ${b.kubernetesKubectlAndTerraformIacEnvelopes} | RingFence+SunsetAdapter+Drain+Archive: ${b.ringFencedSunsetAdapterTrafficDrainAndColdArchiveGates} | 80-AST+54-Diag+60-CLI: ${b.extended80Ast54Diag60Cli} | RealizedSave+IdleSlot: ${b.realizedSaveAndIdleWorkerSlot}`);
  for (const f of summary.failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
}

module.exports = { CASES_637_TO_664, printEvalBreakdownConsole };

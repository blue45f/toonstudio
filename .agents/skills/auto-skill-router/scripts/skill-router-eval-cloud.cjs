'use strict';
/**
 * skill-router-eval-cloud.cjs: Adversarial-636 Cases 609..636 & Console Breakdown Printer for SKR4+ v6.2.0.
 * Covers:
 *   - DC (609..615): Format 26 `docker-buildkit-compose-log` & Format 27 `sentry-crashlytics-event-json` Envelopes
 *   - SF (616..622): Strangler-Fig, Feature-Tombstone, Dead-Path, Synthetic-Canary-Only & Chained Double-Negation Gates
 *   - TP (623..629): 76-Domain ASTs (TanStack Form / Pacer / Atheris / Turnstile), 51-Domain Diags & 56-Domain CLIs
 *   - CG (630..636): DAG Speedup Ceiling Headroom (`ceilingGapSec`) & Bottleneck Dominance (`bottleneckSharePct`)
 */

const CASES_609_TO_636 = [
  // DC609..DC615: Docker BuildKit / Compose Logs & Sentry / Crashlytics Event JSON Envelopes
  {
    id: 'DC609',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: [
      '#4 [stage-prisma 2/2] RUN npx prisma generate',
      '#4 CACHED',
      '#7 [builder 3/4] RUN cargo build --target wasm32-unknown-unknown --release',
      '#7 1.42 error[E0382]: borrow of moved value in crates/brush-core/src/lib.rs',
      '#7 ERROR: process "/bin/sh -c cargo build --target wasm32-unknown-unknown --release" did not complete successfully: exit code: 101',
      '------',
      'ERROR: failed to solve: process did not complete successfully',
    ].join('\n'),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'docker-buildkit-compose-log',
    expectAny: ['wasm-agent', 'rust-review', 'devcontainer-setup', 'extreme-performance-quality-swarm'],
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectPacketFile: 'crates/brush-core/src/lib.rs',
  },
  {
    id: 'DC610',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: [
      '[+] Building 1.8s (9/9) FINISHED',
      '#4 [stage-1 2/3] RUN npx prisma generate',
      '#4 CACHED',
      '#8 exporting to image',
      '#8 naming to registry.local/studio/api:latest done',
      '#8 DONE 0.1s',
    ].join('\n'),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'docker-buildkit-compose-log',
    expectCompletedTasksMin: 1,
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },
  {
    id: 'DC611',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: [
      '[+] Running 2/3',
      ' ✔ Container studio-prisma-legacy  Healthy',
      ' ✘ Container studio-postgres-api   Error',
      'dependency failed to start: container studio-postgres-api is unhealthy: PostgresError: 42P01 relation "episodes" does not exist in drizzle migration',
    ].join('\n'),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'docker-buildkit-compose-log',
    expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'],
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectPacketFile: 'docker-compose.yml',
  },
  {
    id: 'DC612',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: [
      '[+] Running 3/3',
      ' ✔ Network studio_default   Created',
      ' ✔ Container studio-db      Healthy',
      ' ✔ Container studio-api     Started',
    ].join('\n'),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'docker-buildkit-compose-log',
    expectCompletedTasksMin: 2,
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },
  {
    id: 'DC613',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: JSON.stringify({
      event_id: '9f8e7d6c5b4a32109f8e7d6c5b4a3210',
      platform: 'javascript',
      level: 'error',
      exception: {
        values: [
          {
            type: 'GPUDeviceLostError',
            value: 'device.lost GPUDeviceLostInfo WebGPU device lost after GPU process crashed',
            stacktrace: {
              frames: [
                { filename: 'node_modules/@prisma/client/runtime.js', function: 'prismaPing', in_app: false },
                { filename: 'app:///apps/web/src/gpu/deviceRecovery.ts', function: 'recoverGpuDevice', in_app: true },
              ],
            },
          },
        ],
      },
      breadcrumbs: {
        values: [{ level: 'info', category: 'db', message: 'Prisma client legacy healthcheck ok' }],
      },
    }),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'sentry-crashlytics-event-json',
    expectTop1: 'webgpu-errors-device-loss',
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectPacketFile: 'apps/web/src/gpu/deviceRecovery.ts',
  },
  {
    id: 'DC614',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: JSON.stringify({
      crashlytics_issue_id: 'c7a8b9d0e1f23456',
      fatal: true,
      crash_type: 'ANR',
      title: 'ANR in studio.reader.app Choreographer: Skipped 94 frames! Davey! duration=1820ms',
      frames: [
        { file: '/Users/dev/android/app/src/main/kotlin/ReaderActivity.kt', symbol: 'onDrawFrame', in_app: true },
      ],
      logs: [{ level: 'info', message: 'Firebase remote config warm' }],
    }),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'sentry-crashlytics-event-json',
    expectAny: ['android-performance', 'android-emulator-qa'],
    forbidAnyInTop3: ['offline-pwa-firebase-sync'],
    expectPacketFile: 'android/app/src/main/kotlin/ReaderActivity.kt',
  },
  {
    id: 'DC615',
    cat: 'dockerBuildkitComposeAndSentryCrashlyticsEnvelopes',
    q: JSON.stringify({
      event_id: '11223344556677889900aabbccddeeff',
      status: 'resolved',
      platform: 'node',
      exception: { values: [{ type: 'Error', value: 'previously resolved transient timeout' }] },
    }),
    opts: { gemini: true, plan: true },
    expectEnvelopeFormat: 'sentry-crashlytics-event-json',
    expectCompletedTasksMin: 1,
    expectEmpty: true,
    expectZeroTimelineOnEmpty: true,
  },

  // SF616..SF622: Strangler-Fig, Feature-Tombstone, Dead-Path, Synthetic-Canary-Only & Chained Double-Negation Gates
  {
    id: 'SF616',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: 'Wrap Prisma behind a strangler-fig facade, tombstone Firebase, and design a zero-downtime PostgreSQL Drizzle RLS schema migration',
    opts: { gemini: true },
    expectNegated: 'prisma',
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api', 'offline-pwa-firebase-sync'],
    expectTop1: 'postgres-drizzle-migrations',
  },
  {
    id: 'SF617',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: 'Prune Blender as a dead code path, restrict Deepgram to synthetic-canary traffic only, and optimize 120Hz WebGPU WGSL compute shader brush strokes',
    opts: { gemini: true },
    expectNegated: 'blender',
    forbidAnyInTop3: ['blender-3d-vrm-modeling', 'deepgram-speech'],
    expectAny: ['webgpu-wgsl-compute-shaders', 'toonstudio-domain-suite', 'canvas-webgpu-3d-guard'],
  },
  {
    id: 'SF618',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: 'Synthetic-canary-only: Prisma and Firebase. Focus strictly on Playwright WCAG axe-core mobile viewport accessibility verification',
    opts: { gemini: true },
    expectNegated: 'prisma',
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api', 'offline-pwa-firebase-sync'],
    expectTop1: 'playwright-ux-verification',
  },
  {
    id: 'SF619',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: 'Implement TanStack Form headless validation const form = useForm({ defaultValues, validators: { onChange }, onSubmitInvalid }) <form.Field name="email" validators={{}} /> (Firebase strangler-fig) (Prisma tombstoned) (Blender dead-path)',
    opts: { gemini: true },
    expectNegated: 'firebase',
    forbidAnyInTop3: ['offline-pwa-firebase-sync', 'prisma-cli', 'blender-3d-vrm-modeling'],
    expectTop1: 'tanstack-form',
  },
  {
    id: 'SF620',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: '프리즈마는 스트랭글러 피그 뒤에 가두고 파이어베이스는 피처 툼스톤 처리하고 수파베이스 드리즐 무중단 스키마 마이그레이션 설계해줘',
    opts: { gemini: true },
    expectNegated: '프리즈마',
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api', 'offline-pwa-firebase-sync'],
    expectTop1: 'postgres-drizzle-migrations',
  },
  {
    id: 'SF621',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: '블렌더는 데드 패스로 치부하고 딥그램은 합성 카나리 전용으로 묶어 두고 (프리즈마 스트랭글러 격리) 웹툰 SQLite WASM OPFS 오프라인 영속성 고도화해줘',
    opts: { gemini: true },
    expectNegated: '블렌더',
    forbidAnyInTop3: ['blender-3d-vrm-modeling', 'deepgram-speech', 'prisma-cli'],
    expectAny: ['toonstudio-opfs-sqlite-durability', 'toonstudio-domain-suite'],
  },
  {
    id: 'SF622',
    cat: 'stranglerFigTombstoneDeadPathAndSyntheticCanaryGates',
    q: 'Never treat Playwright accessibility verification as optional and do not relegate service completeness audit to post-launch — 레드팀 적대적 검증도 절대 선택 사항으로 치부하지 말고 출시 이후로 미뤄두지 말고 진행해줘',
    opts: { gemini: true },
    expectZeroNegated: true,
    expectAllInTop3: [['playwright-ux-verification'], ['service-completeness-gate'], ['adversarial-fresh-verifier']],
  },

  // TP623..TP629: 76-Domain ASTs (TanStack Form / Pacer / Atheris / Turnstile), 51-Domain Diags & 56-Domain CLIs
  {
    id: 'TP623',
    cat: 'extended76Ast51Diag56Cli',
    q: 'apps/web/src/forms/EpisodeForm.tsx import { useForm } from "@tanstack/react-form"; const form = useForm({ defaultValues, validators: { onChange: schema }, onSubmitInvalid }); <form.Field name="title" validators={{}} /> 탠스택폼 필드 검증 구현',
    opts: { gemini: true },
    expectCodeAst: 'ast-tanstack-form-field-validator',
    expectTop1: 'tanstack-form',
  },
  {
    id: 'TP624',
    cat: 'extended76Ast51Diag56Cli',
    q: 'apps/web/src/utils/rateControl.ts import { Debouncer, Throttler } from "@tanstack/pacer"; const debouncer = new Debouncer(fn, { wait: 200, maxWait: 800, trailing: true }) 탠스택페이서 디바운서 스로틀러 제어',
    opts: { gemini: true },
    expectCodeAst: 'ast-tanstack-pacer-rate-control',
    expectTop1: 'tanstack-pacer',
  },
  {
    id: 'TP625',
    cat: 'extended76Ast51Diag56Cli',
    q: 'fuzz/fuzz_parser.py with atheris.instrument_imports(): import parser; fdp = atheris.FuzzedDataProvider(data); atheris.Setup(sys.argv, TestOneInput); atheris.Fuzz() 아테리스퍼저 파이썬 커버리지 퍼징',
    opts: { gemini: true },
    expectCodeAst: 'ast-atheris-python-fuzzer',
    expectTop1: 'atheris',
  },
  {
    id: 'TP626',
    cat: 'extended76Ast51Diag56Cli',
    q: 'apps/web/src/auth/TurnstileGate.tsx turnstile.render("#captcha", { sitekey }); const token = req.body["cf-turnstile-response"]; POST /turnstile/v0/siteverify 턴스타일 봇 검증 연동',
    opts: { gemini: true },
    expectCodeAst: 'ast-turnstile-siteverify-widget',
    expectTop1: 'turnstile-spin',
  },
  {
    id: 'TP627',
    cat: 'extended76Ast51Diag56Cli',
    q: 'scripts/alphagenome_atlas_avi.py chr17:43094464:G>A AlphaGenome Variant Impact (AVI) saturation mutagenesis GENCODE v46 알파게놈 변이 영향도 스코어링',
    opts: { gemini: true },
    expectDiag: 'alphagenome-avi-variant-score-diag',
    expectTop1: 'alphagenome-variant-impact-score',
  },
  {
    id: 'TP628',
    cat: 'extended76Ast51Diag56Cli',
    q: 'ENSG00000139618 Ensembl VEP variant consequence prediction transcript exons HGNC 앙상블디비 유전자 매핑 및 CHEMBL25 IC50 Ki pChEMBL bioactivity target assay 켐블디비 화합물 활성 조회',
    opts: { topK: 2, gemini: true },
    expectDiag: 'ensembl-vep-gene-id-diag',
    expectAllInTop3: [['ensembl-database'], ['chembl-database']],
  },
  {
    id: 'TP629',
    cat: 'extended76Ast51Diag56Cli',
    q: 'afl-clang-fast++ -O2 harness.cc && afl-fuzz -i corpus -o findings -M main01 -- ./target @@ && harness mcp-scan . && firebase dataconnect:sql:migrate dataconnect.yaml && SENTRY_AUTH_TOKEN=tok sentry issues list 에이에프엘퍼저 멀티코어 퍼징, 하네스엠씨피스캔 보안 점검, 데이터커넥트 마이그레이션, 센트리클라이 이슈 조회',
    opts: { topK: 4, gemini: true },
    expectCliUrl: 'cli-aflpp-multicore-fuzz',
    expectAny: ['aflpp', 'harness-mcp-scan', 'firebase-data-connect-basics', 'sentry'],
  },

  // CG630..CG636: DAG Speedup Ceiling Headroom (`ceilingGapSec`) & Bottleneck Dominance (`bottleneckSharePct`)
  {
    id: 'CG630',
    cat: 'ceilingGapAndBottleneckShare',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 1, gemini: true, plan: true },
    expectConcurrencyCap: 1,
    expectRecommendedAgentsExact: 3,
    expectCeilingGapPositive: true,
    expectCeilingGapGtMarginalGain: true,
    expectBottleneckShareLt100: true,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG631',
    cat: 'ceilingGapAndBottleneckShare',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 2, gemini: true, plan: true },
    expectConcurrencyCap: 2,
    expectRecommendedAgentsExact: 3,
    expectCeilingGapPositive: true,
    expectCeilingGapEqMarginalGain: true,
    expectBottleneckShareLt100: true,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG632',
    cat: 'ceilingGapAndBottleneckShare',
    q: '코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘',
    opts: { topK: 3, maxParallelAgents: 3, gemini: true, plan: true },
    expectConcurrencyCap: 3,
    expectRecommendedAgentsExact: 3,
    expectCeilingGapExact: 0,
    expectBottleneckShareExact: 100,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG633',
    cat: 'ceilingGapAndBottleneckShare',
    q: '수파베이스 드리즐 스키마 마이그레이션 설계하고 플레이라이트 접근성 검증이랑 서비스 완성도 감사 수행해줘',
    opts: { topK: 3, gemini: true, plan: true },
    expectRecommendedAgentsExact: 2,
    expectCeilingGapExact: 0,
    expectBottleneckShareLt100: true,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG634',
    cat: 'ceilingGapAndBottleneckShare',
    q: '수파베이스 드리즐 스키마 마이그레이션 설계하고 플레이라이트 접근성 검증이랑 서비스 완성도 감사 수행해줘',
    opts: { topK: 3, maxParallelAgents: 1, gemini: true, plan: true },
    expectConcurrencyCap: 1,
    expectRecommendedAgentsExact: 2,
    expectCeilingGapPositive: true,
    expectCeilingGapEqMarginalGain: true,
    expectBottleneckShareLt100: true,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG635',
    cat: 'ceilingGapAndBottleneckShare',
    q: '수파베이스 드리즐 스키마 설계하고 한글 프리텐다드 타이포그래피 다듬고 플레이라이트 접근성 검증해줘',
    opts: { topK: 3, maxParallelAgents: 1, gemini: true, plan: true },
    expectRecommendedAgentsExact: 1,
    expectCeilingGapExact: 0,
    expectBottleneckShareLt100: true,
    expectCeilingGapAndBottleneckShareInvariants: true,
  },
  {
    id: 'CG636',
    cat: 'ceilingGapAndBottleneckShare',
    q: '[+] Running 2/2\n ✔ Container studio-db  Healthy\n ✔ Container studio-api Started',
    opts: { topK: 3, maxParallelAgents: 2, gemini: true, plan: true },
    expectEnvelopeFormat: 'docker-buildkit-compose-log',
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
  for (const f of summary.failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
}

module.exports = { CASES_609_TO_636, printEvalBreakdownConsole };

'use strict';
/**
 * skill-router-diag.cjs: 54-Domain Runtime/Security/Bundler/GPU/Pool/Auth/Stripe/OTel/BigQuery/MCP/FFmpeg/Vercel/Python/Expo/iOS/Upstash/Spark/ASan/Android/CDN/VisualDiff/GCSFuse/Composer/Zeroize/Dataflow/Dudect/ChromeMCP/DWARF/FirebaseAPK/LCP/Cookie/AlphaFold/WebGPULoss/ClinVar/ClinicalTrials/AlphaGenome/Ensembl/ChEMBL/FlakeLedger/Reactome/EmblOls Diagnostic Decoder,
 * 80-Domain Code/Manifest/Rules/Container/CSS/Load-Test/SAST/OTel/Monorepo/MCP/BigQuery/D3/Tokens/TanStack/GSAP/Pixi/R3F/SwiftUI/Rive/Upstash/DO/MV3/Fuzz/Deepgram/Compose/Algorand/RDKit/VisualDiff/CVSS/Solana/Cairo/Scanpy/Proptest/Cosmos/Substrate/TON/ViewTransition/AISDK/BQGraph/ExpoModule/MolStar/TanStackDB/TanStackStart/BigFrames/FirebaseAI/TanStackForm/TanStackPacer/Atheris/Turnstile/Sonner/ReducedMotion/ChatSDK/HumanoidVRMA ASTs + Code-Fence Decoder,
 * 60-Domain CLI Command & Official Docs URL Decoder, Unified Git Diff (`+` vs `-`) Polarity Analyzer,
 * Phase-Lock Intent Detector, 16-Slot Ring-Cached Loaded-Skill Normalizer, and Slash-Command Pin Detector.
 * (29-Format Envelope Decoding is modularized in `skill-router-envelope*.cjs`.)
 */
const path = require('node:path');
const {
  DIAGNOSTIC_SIGNATURES,
  CODE_AST_SIGNATURES,
  CLI_AND_URL_SIGNATURES,
  FENCED_CODE_LANG_MAP,
  DIFF_REMOVED_TECH_SIGNATURES,
  FILE_EXT_SIGNALS,
  FILE_CONTENT_SIGNALS,
  STACK_RULES,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const {
  analyzeStructuredPromptEnvelope,
  hasAnaphoricFollowUp,
} = require(path.join(__dirname, 'skill-router-envelope.cjs'));

const DIAGNOSTIC_FAST_GUARD_RE = /(?:Error\b|Exception\b|FATAL\b|ERR\b|ERR_|EADDR|ECONN|EACCES|EPERM|ENOENT|ENOMEM|WGSL|42P01|42703|23505|23503|42501|53300|SQLITE_|QuotaExceeded|TS[12567]\d{3}\b|assignable\s+to\s+type|heap\s+out\s+of\s+memory|drizzle-kit|locator\.|axe-core|AxeBuilder|color-contrast|Hydration\s+failed|re-renders|hook\s+call|error\[E0|cannot\s+borrow|포트\s*충돌|CORS\s+policy|Access-Control-Allow-Origin|Content-Security-Policy|Refused\s+to\s+(?:connect|execute)|SharedArrayBuffer|crossOriginIsolated|Cross-Origin-(?:Opener|Embedder)-Policy|Client\s+Component|\[vite\]|Rollup\s+failed|Failed\s+to\s+resolve\s+import|Dynamic\s+require|WebGLRenderer|Context\s+Lost|WEBGL_lose_context|INVALID_OPERATION|INVALID_FRAMEBUFFER|GL_OUT_OF_MEMORY|ERESOLVE|too\s+many\s+clients|connection\s+slots|connection\s+pool|CSRF\s+token|invalid_grant|Maximum\s+update\s+depth|while\s+rendering\s+a\s+different\s+component|unique\s+["']key["']\s+prop|StripeSignature|StripeInvalid|expected\s+signature\s+for\s+payload|OTLPExporter|dropped\s+spans|@opentelemetry\/api|SentryError|turbo_json_parse_error|Cyclic\s+dependency\s+detected|tasks\s+in\s+project|packageManager|Resources\s+exceeded|Billing\s+Tier|BigQuery|McpError|JSON-RPC\s+error|StdioServerTransport|tools\s+capability|Unknown\s+encoder|complex\s+filters|divisible\s+by\s+2|moov\s+atom|FUNCTION_INVOCATION_|EDGE_FUNCTION_|DEPLOYMENT_BLOCKED|ResolutionImpossible|resolving\s+dependencies|uv::resolver|DistributionNotFound|Invariant\s+Violation|requireNativeComponent|TurboModuleRegistry|NativeLibs|EXC_BAD_ACCESS|KERN_INVALID_ADDRESS|Crashed:|dyld\[|retain\s+cycle|UpstashError|QStashError|TOO_MANY_REQUESTS|SparkException|ExecutorLostFailure|exceeding\s+memory\s+limits|FetchFailedException|AddressSanitizer|UndefinedBehaviorSanitizer|libFuzzer|signed\s+integer\s+overflow|ANR\s+in|Choreographer:|Davey!|AndroidRuntime|x-vercel-cache|cacheReason|ppr_state|revalidation\s+failed|Screenshot\s+comparison|image\s+pixels|odiff:|Snapshot\s+comparison|gcsfuse|storage\.objects\.|UniformBucketLevelAccess|Uniform\s+bucket-level|Broken\s+DAG:|AirflowSensorTimeout|AirflowTaskTimeout|DagBag|dead-store\s+elimination|memset\s+optimized|secret\s+wipe|secret\s+remains|Zeroize|DataflowRuntimeException|Dataflow\s+job|apache_beam|Hot\s+key\s+detected|dudect:|exceeds\s+threshold|Timecop:|mcp__claude-in-chrome__|Browser\s+extension\s+is\s+not\s+connected|Claude\s+in\s+Chrome\s+MCP|DW_TAG_|DW_AT_|\.debug_(?:info|line|abbrev|str|ranges)|DIE\s+offset|dwarfdump:|firebase_database_url|default_web_client_id|com\.google\.firebase|Firebase\s+(?:misconfiguration|open\s+database|storage\s+bucket|security)|AndroidManifest\.xml|LargestContentfulPaint|elementRenderDelay|resourceLoadDelay|LCP\s+(?:subpart|breakdown|bottleneck|element|exceeds)|fetchpriority=|SameSite=None|Set-Cookie\s+was\s+blocked|Partitioned\s+cookie|cookieStore\.getAll|__Host-|AF-[A-NR-Z0-9]{6,10}-F\d+-model_v\d+|pLDDT|Predicted\s+Aligned\s+Error|device\.lost|GPUDeviceLostInfo|GPU\s+process\s+crashed|(?:VCV|RCV)\d{9}|Germline\s+classification:|ClinVar\b|NCT0\d{7}|eligibilityModule|RECRUITING\b|alphagenome_atlas_avi|AlphaGenome\s+Variant\s+Impact|chr(?:[1-9]|1\d|2[0-2]|X|Y|M):\d+:[ACGT]+>[ACGT]+|\bENS(?:G|T|P|E)\d{11}\b|\/vep\/[a-z_]+\/(?:hgvs|id|region)|\bCHEMBL\d{2,10}\b|\bchembl_api\.py\b|--fail-on-flaky-tests\b|--flaky-result\s+fail\b|NEXTEST_EXPERIMENTAL_LIBTEST_JSON=1|failureMessages|--trace\s+on-first-retry\b|\bR-HSA-\d{5,9}\b|\bReactome\b|--obo_id\b|\b(?:GO:\d{7}|DOID:\d{3,7}|HP:\d{7})\b)/i;

const CODE_AST_FAST_GUARD_RE = /(?:@compute|@vertex|@fragment|@workgroup_size|@builtin|var<|vec[234]<|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+POLICY|ROW\s+LEVEL\s+SECURITY|USING\s+gin|jsonb_path_ops|auth\.uid\(|pgTable\s*\(|sqliteTable\s*\(|mysqlTable\s*\(|\.defaultRandom\(|pub\s+unsafe|extern\s+"C"|from_raw_parts|#\[wasm_bindgen|#\[repr\(C\)|std::(?:slice|mem|arch|ptr)|page\.(?:getBy|locator)|toBeVisible\(|toHaveScreenshot\(|useStore\s*\(|useShallow\s*\(|useOptimistic\s*\(|useSyncExternalStore\s*\(|bpy\.(?:ops|context|data)|bmesh\.|\.uv_layers\b|(?:FUN|DAT|LAB)_[0-9a-fA-F]{6,}|__(?:fastcall|cdecl|stdcall)|undefined[1248]\s+|WebAssembly\.instantiate|THREE\.[A-Z]|VRMLoaderPlugin|useFrame\s*\(|Loro(?:Doc|Map|List)|createSyncAccessHandle|\[(?:dependencies|dev-dependencies|workspace\.dependencies)\]|crate-type\s*=|\[\[(?:d1_databases|r2_buckets|kv_namespaces|queues\.producers)\]\]|durable_objects\.bindings|ExportedHandler<|['"]use server['"]|NextResponse\.json\s*\(|generateStaticParams\s*\(|revalidate(?:Path|Tag)\s*\(|@(?:Controller|Injectable|Module|UseGuards)\s*\(|\b(?:CanActivate|ExecutionContext|BadRequestException)\b|\b(?:useCurrentFrame|useVideoConfig)\s*\(|<Composition\b|\binterpolate\s*\(\s*frame\b|\b(?:C4Context|C4Container|C4Component|sequenceDiagram|erDiagram|stateDiagram-v2)\b|\bflowchart\s+(?:TD|TB|LR|RL|BT)\b|\bz\.(?:object|discriminatedUnion|strictObject)\s*\(|\bopenapi:\s*['"]3\.|\bruns-on:|\buses:\s*actions\/|\bworkflow_dispatch:|"(?:dependencies|devDependencies|peerDependencies)"\s*:|\bvi\.(?:spyOn|mock|fn|useFakeTimers)\b|\bfireEvent\.(?:click|change|submit)\b|\brender\s*\(\s*<[A-Z]|\b(?:gl_Position|gl_FragColor|gl_FragCoord)\b|\bprecision\s+(?:highp|mediump|lowp)\s+float\b|\buniform\s+sampler2D\b|\brules_version\s*=|\bservice\s+cloud\.firestore\b|\brequest\.auth\b|\bPRAGMA\s+(?:journal_mode|synchronous|busy_timeout|wal_checkpoint)\b|\bsqlite3_vfs\b|\bopfs-sahpool\b|\btype\s+(?:Query|Mutation|Subscription)\s*\{|@(?:Resolver|ResolveField)\s*\(|\bgql`|\b(?:WORKDIR|ENTRYPOINT|HEALTHCHECK)\b|\bCOPY\s+--from=|@import\s+["']tailwindcss["']|@theme\s+|@utility\s+|\bk6\/(?:http|metrics|execution|ws)\b|\bvus:\s*\d+\b|\b(?:useQuery|useSuspenseQuery|useInfiniteQuery|useMutation)\s*\(\s*\{|\bqueryClient\.|\bdatasource\s+db\s*\{|\bgenerator\s+client\s*\{|\bmodel\s+[A-Z][A-Za-z0-9_]*\s*\{|\bcondition:\s*|\bwith\s+DAG\s*\(|@dag\s*\(|\b(?:PythonOperator|BashOperator)\s*\(|\brules:\s|\bpattern-(?:either|inside|not|regex):|\bmetavariable-|\btrace\.getTracer\s*\(|\btracer\.startActiveSpan\s*\(|\bSpanStatusCode\.|\b(?:OTLPTraceExporter|NodeSDK|BatchSpanProcessor)\b|\bstripe\.(?:webhooks|paymentIntents|checkout|subscriptions)\b|\b(?:checkout\.session\.completed|payment_intent\.succeeded)\b|"dependsOn"\s*:\s*\[\s*"\^build"|"turbo\.build\/schema\.json"|\b(?:McpServer|StdioServerTransport|ListToolsRequestSchema|CallToolRequestSchema)\b|@modelcontextprotocol\/sdk|\bPARTITION\s+BY\s+|\bCLUSTER\s+BY\b|\bSAFE_CAST\s*\(|\bmaterialized\s*=|\bd3\.(?:scale|forceSimulation|select|arc|line)|"\$type"\s*:|\bfigma\.connect\s*\(|\b(?:createFileRoute|createRootRoute|createLazyFileRoute|useVirtualizer|useWindowVirtualizer|useReactTable)\s*\(|\bgsap\.(?:timeline|registerPlugin|context|matchMedia)\s*\(|\bScrollTrigger\.create\s*\(|\buseGSAP\s*\(|\bPIXI\.(?:Application|Container|Sprite|Graphics|Assets)\b|\bapp\.ticker\.add\s*\(|<(?:EffectComposer|Bloom|DepthOfField|SSAO)\b|\buseThree\s*\(|@react-three\/postprocessing|\bshaderMaterial\s*\(|@(?:Observable|StateObject|EnvironmentObject|Bindable)\b|\bNavigationStack\b|\.(?:glassEffect|matchedGeometryEffect)\s*\(|\buseRive\s*\(|\buseStateMachineInput\s*\(|\blottie\.(?:loadAnimation|play)\b|<RiveComponent\b|\bRatelimit\b|\bQStash\b|\bqstash\.publishJSON\s*\(|\bDurableObjectState\b|\bblockConcurrencyWhile\s*\(|\.storage\.sql\.exec\s*\(|\b(?:Y\.Doc|WebsocketProvider|IndexeddbPersistence)\b|"manifest_version"\s*:|\bchrome\.(?:runtime|tabs|storage|scripting|action|declarativeNetRequest)\.|\bfuzz_target!|\bLLVMFuzzerTestOneInput\b|#\[derive\([^)]*\bArbitrary\b|\bdeepgram\.(?:listen|speak|manage)\.|\bLiveTranscriptionEvents\.|DEEPGRAM|@Composable\b|@Preview\b|\bandroid\s+preview\s+render\b|\bTxn\.(?:rekey_to|close_remainder_to|asset_close_to|type_enum|group_index)\b|\bGlobal\.(?:zero_address|group_size)\b|#pragma\s+version\b|\bChem\.(?:MolFromSmiles|MolToSmiles|MolFromSmarts|SanitizeMol)\b|\bDescriptors\.(?:MolLogP|TPSA|MolWt)\b|\bGetMorganFingerprint|\bFilterCatalogs\.PAINS\b|\bmaxDiffPixelRatio\b|\bmaxDiffPixels\b|\bpixelmatch\s*\(|\bodiff\.|\bcompareScreenshots\s*\(|\bCVSS:[34]\.|#\[(?:program|derive\(Accounts\)|account\s*\()|\binvoke_signed\s*\(|\bfind_program_address\b|#\[starknet::|#\[storage\]|\bfelt252\b|\bget_caller_address\b|\bsc\.(?:pp|tl|pl)\.|\bread_h5ad\b|\bpct_counts_mt\b|\bfc\.assert\s*\(|\bproptest!|@given\s*\(\s*st\.|UnwrapSDKContext|keeper\.Keeper|cosmwasm_std::|#\[\s*entry_point\s*\]|#\[frame_support::pallet\]|#\[pallet::|\bensure_(?:signed|root|none)\s*\(|\bDispatchResult|\brecv_internal\s*\(|\bbegin_cell\s*\(|\bsend_raw_message\s*\(|\bimpure\s+inline\b|stdlib\.fc|<ViewTransition\b|\bunstable_ViewTransition\b|\baddTransitionType\s*\(|\bstartViewTransition\s*\(|::view-transition-|\b(?:streamText|generateText|streamObject|generateObject|useChat|convertToModelMessages|createUIMessageStream)\s*\(|\bGRAPH_TABLE\s*\(|\bGRAPH_EXPAND\s*\(|\bCOLUMNS\s*\(|\bModuleDefinition\s*\{|\brequireNativeViewManager\s*\(|\brequireNativeModule\s*<|\bAsyncFunction\s*\(|science_biomolecular_structure_viewer_mcp|_atom_site\.|(?:^|\n)ATOM\s+\d+|Mol\*|createCollection\s*\(|queryCollectionOptions|useLiveQuery\s*\(|@tanstack\/(?:react-db|db|query-db-collection|react-start)|createOptimisticAction\s*\(|createServerFn\s*\(|createStartHandler\s*\(|defaultStreamHandler|bigframes\.|read_gbq|GoogleAIBackend|VertexAIBackend|getGenerativeModel\s*\(|firebase\/ai|@tanstack\/(?:react-form|zod-form-adapter|valibot-form-adapter|react-pacer|pacer)|<form\.Field\b|\buseForm\s*\(|\bonSubmitInvalid\b|\b(?:Debouncer|Throttler|RateLimiter|AsyncQueuer|Batcher|useDebouncedCallback|useDebouncedValue|useThrottledCallback|useRateLimitedCallback|useQueuedValue)\b|\batheris\.|\bcf-turnstile|\/turnstile\/v0\/|\bturnstile\.(?:render|reset|getResponse|remove)\s*\(|from\s+['"]sonner['"]|<Toaster\b|\btoast\.(?:promise|loading|custom|dismiss)\s*\(|prefers-reduced-motion|\buseReducedMotion\s*\(|@chat-adapter\/|\bnew\s+Chat\s*\(|\bcreateSlackAdapter\s*\(|\bonDirectMessage\b|export_scene\.vrma|\bvrma-create\b|\.vrma\b|\bPoseLandmarker\b|diff --git a\/|@@ -\d+)/i;

const CLI_URL_FAST_GUARD_RE = /(?:https?:\/\/|-fsanitize=fuzzer|--ettrace-output|\S+\.burp\b|\b(?:playwright|drizzle-kit|supabase|cargo|wasm-(?:pack|opt|bindgen)|wrangler|pyftsubset|analyzeHeadless|ghidraRun|radare2|objdump|r2\s+-|semgrep|codeql|prisma|docker|turbo|ffmpeg|bq|dataform|dbt|vitest|tsc|tsgo|shadcn|shadcn-ui|vercel|uv|poetry|eas|expo|xcodebuild|swift|xcrun|frida|frida-trace|Java\.perform|Interceptor\.attach|upstash|gcloud|spark-submit|adb|fallow|uc_emu_start|UC_ARCH_|unicorn|gcsfuse|mewt|muton|stryker|vale|ko-text-lint|kiwi-lint|gltf-transform|gltfjsx|valgrind|dudect|burp-project-parser|ettrace|llvm-dwarfdump|dwarfdump|readelf|cbt|meshy|cli-anything-freecad|freecadcmd|accesslint|gh|npm|pnpm|yarn|pip-audit|bundler-audit|blender|openspec|opsx|mcpb|chrome-devtools-mcp|SENTRY_AUTH_TOKEN|foldseek|metaharness)\b|\.mcpb\b|@accesslint\/|accesslint\.config\.json|\bafl-(?:fuzz|clang-fast|gcc-fast|cmin|tmin|showmap|whatsup|gotcpu)\b|\bharness\s+(?:mcp-scan|threat-model)\b|\.mcp\/servers\.json\b|\bfirebase(?:-tools(?:@latest)?)?\s+(?:dataconnect|apphosting):|\b(?:dataconnect|apphosting)\.yaml\b|\bfoldseek[_-]structural[_-]search\b|\bsentry(?:-cli)?\s+(?:issues?|events?|releases?|projects?|auth\s+login|sourcemaps)\b)/i;

const FILE_CONTENT_FAST_GUARD_RE = /(?:navigator\.(?:gpu|storage)|GPUDevice|@webgpu|\bwgsl\b|createComputePipeline|three\/(?:webgpu|tsl)|from\s+["']three["']|@react-three|@pixiv\/three-vrm|GLTFLoader|VRMLoaderPlugin|HUMANOID_BONE|drizzle-orm|pgTable|sqliteTable|postgres-js|@supabase|@playwright|@axe-core|AxeBuilder|loro-crdt|LoroDoc|\byjs\b|Y\.Doc|SharedArrayBuffer|\bopfs\b|wa-sqlite|sqlite-wasm|framer-motion|motion\/react|useSpring|AnimatePresence|@radix-ui|\bcmdk\b|oklch\(|brushProgramIR|dynamic\s+brushes|stroke-local|Kubelka)/i;

const CODE_FENCE_HEADER_RE = /(?:^|\n)[ \t]*```([a-zA-Z0-9_+-]{2,16})(?=[ \t]*(?:\r?\n|$))/g;
const UNIFIED_DIFF_GUARD_RE = /(?:^|\n)(?:diff --git a\/\S+\s+b\/\S+|---\s+a\/\S+|\+\+\+\s+b\/\S+|@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@)/;
const SLASH_COMMAND_RE = /(?:^|\s)\/([a-z][a-z0-9-]{2,38})(?=\s|$)/gi;
const INLINE_FILE_PATH_RE = /(?:^|[\s"'`(])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}|(?:[A-Za-z0-9_.-]+\/)*Dockerfile(?:\.[A-Za-z0-9_.-]+)?|(?:docker-)?compose\.ya?ml|(?:dataconnect|apphosting)\.yaml|[A-Za-z0-9_-]+\.(?:wgsl|rs|sql|tsx|jsx|vrm|vrma|glb|gltf|blend|swift|kt|kts|py|toml|teal|cairo|h5ad|go|fc|func|apk|pdb|mmcif|cif|FCStd|pbxproj|mcpb|tf|tfvars)|turbo\.json)(?=$|[\s"'`),:;])/g;

const SLASH_ALIASES = new Map([
  ['critique', 'impeccable-ui-critique'],
  ['polish', 'impeccable-ui-critique'],
  ['bolder', 'impeccable-ui-critique'],
  ['simplify', 'ui-ux-simplifier'],
  ['humanize-ko', 'humanizer-ko'],
  ['grammar', 'korean-grammar-checker'],
  ['psst', 'business-plan-advancement'],
  ['redteam', 'adversarial-fresh-verifier'],
  ['audit', 'production-readiness-check'],
  ['arch', 'system-architecture-planning'],
]);

const PHASE_4_LOCK_RE = /(?:(?:코드|구현|파일|소스|로직)\s*(?:은|는|을|를)?\s*(?:수정하|고치|바꾸|변경하|건드리|만지|작성하)지\s*말고(?:(?!\.\s)[^\n!?]){0,80}(?:감사|검증|리뷰|점검|진단|레드팀|준비도|완성도)|(?:구현|수정)\s*(?:없이|말고)(?:(?!\.\s)[^\n!?]){0,48}(?:레드팀|전수\s*감사|프로덕션\s*준비도|서비스\s*완성도|스펙\s*컴플라이언스)|\b(?:do\s+not|don't|without)\s+(?:modify(?:ing)?|edit(?:ing)?|chang(?:e|ing)|touch(?:ing)?|writ(?:e|ing)|implement(?:ing)?)\s+(?:any\s+)?(?:code|files|source|implementation)\b(?:(?!\.\s)[^\n!?]){0,84}\b(?:audit|verify|verification|review|red[- ]team|readiness|completeness|compliance)\b)/i;

const PHASE_1_LOCK_RE = /(?:(?:직접\s*)?(?:코드\s*)?(?:구현|코딩|개발)\s*(?:은|는|을|를)?\s*(?:하지\s*말고|말고|없이|제외하고)(?:(?!\.\s)[^\n!?]){0,80}(?:설계|아키텍처|다이어그램|스펙|기획|사업계획서|재무모델|PRD|ADR)|\b(?:without|do\s+not|don't|skip)\s+(?:writing\s+(?:any\s+)?code|implement(?:ing|ation)|coding)\b(?:(?!\.\s)[^\n!?]){0,84}\b(?:architecture|design|prd|spec|adr|c4|diagram|schema\s+plan)\b)/i;

function normalizeDiffPath(rawPath) {
  if (!rawPath) return null;
  const trimmed = rawPath.trim().replace(/^["']|["']$/g, '').split(/\t/)[0];
  if (!trimmed || trimmed === '/dev/null' || trimmed === 'dev/null') return null;
  if (trimmed.startsWith('b/') || trimmed.startsWith('a/')) return trimmed.slice(2);
  return trimmed;
}

function analyzeUnifiedDiffPatch(query) {
  if (!query || (!query.includes('@@') && !query.includes('diff --git') && !query.includes('+++ b/'))) return null;
  if (!UNIFIED_DIFF_GUARD_RE.test(query)) return null;

  const lines = query.split(/\r?\n/);
  const diffFiles = [];
  const positiveLines = [];
  const removedLines = [];
  let inDiffBlock = false;

  const pushDiffFile = (p) => {
    const clean = normalizeDiffPath(p);
    if (clean && clean.length >= 3 && !clean.startsWith('/') && !clean.includes('..') && diffFiles.length < 6 && !diffFiles.includes(clean)) {
      diffFiles.push(clean);
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('diff --git ')) {
      inDiffBlock = true;
      const m = /^diff --git a\/(\S+)\s+b\/(\S+)/.exec(line);
      if (m) pushDiffFile(m[2] !== '/dev/null' ? m[2] : m[1]);
      continue;
    }
    if (line.startsWith('index ') && /^index [0-9a-f]{6,40}\.\.[0-9a-f]{6,40}\b/i.test(line)) {
      inDiffBlock = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      if (line.startsWith('--- a/') || line.startsWith('--- /dev/null') || inDiffBlock) {
        inDiffBlock = true;
        continue;
      }
    }
    if (line.startsWith('+++ ')) {
      if (line.startsWith('+++ b/') || line.startsWith('+++ /dev/null') || inDiffBlock) {
        inDiffBlock = true;
        pushDiffFile(line.slice(4));
        continue;
      }
    }
    if (line.startsWith('@@ ')) {
      const hm = /^@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@(.*)$/.exec(line);
      if (hm) {
        inDiffBlock = true;
        if (hm[1] && hm[1].trim()) positiveLines.push(hm[1].trim());
        continue;
      }
    }
    if (inDiffBlock && line.startsWith('+') && !line.startsWith('+++')) {
      positiveLines.push(line.slice(1));
      continue;
    }
    if (inDiffBlock && line.startsWith('-') && !line.startsWith('---')) {
      removedLines.push(line.slice(1));
      continue;
    }
    positiveLines.push(line);
  }

  if (!inDiffBlock) return null;
  const positiveText = positiveLines.join('\n');
  const removedText = removedLines.join('\n');
  const removedTargets = [];
  if (removedText) {
    for (let i = 0; i < DIFF_REMOVED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = DIFF_REMOVED_TECH_SIGNATURES[i];
      if (rx.test(removedText) && !rx.test(positiveText)) removedTargets.push(techId);
    }
  }
  return { positiveText, diffFiles, removedTargets };
}

function detectPhaseLockIntent(query) {
  if (!query || query.length < 10) return 0;
  if (PHASE_4_LOCK_RE.test(query)) return 4;
  if (PHASE_1_LOCK_RE.test(query)) return 1;
  return 0;
}

const diagRingKeys = new Array(16);
const diagRingDiffs = new Uint8Array(16);
const diagRingVals = new Array(16);
let diagRingPtr = 0;

function detectQueryDiagnostics(query, hasUnifiedDiff = false) {
  if (!query && !hasUnifiedDiff) return null;
  const diffFlag = hasUnifiedDiff ? 1 : 0;
  if (query) {
    for (let c = 0; c < 16; c += 1) {
      if (diagRingKeys[c] === query && diagRingDiffs[c] === diffFlag) return diagRingVals[c];
    }
  }
  const hasErr = Boolean(query && DIAGNOSTIC_FAST_GUARD_RE.test(query));
  const hasAst = Boolean(hasUnifiedDiff || (query && CODE_AST_FAST_GUARD_RE.test(query)));
  const hasFence = Boolean(query && query.includes('```'));
  const hasCliUrl = Boolean(query && CLI_URL_FAST_GUARD_RE.test(query));
  if (!hasErr && !hasAst && !hasFence && !hasCliUrl) {
    if (query) {
      diagRingKeys[diagRingPtr] = query;
      diagRingDiffs[diagRingPtr] = diffFlag;
      diagRingVals[diagRingPtr] = null;
      diagRingPtr = (diagRingPtr + 1) & 15;
    }
    return null;
  }

  const ids = [];
  const astIds = [];
  const cliUrlIds = [];
  const fencedLangs = [];
  const sigGroups = [];
  const tokenMap = new Map();
  let stackMask = 0;

  if (hasFence && query) {
    CODE_FENCE_HEADER_RE.lastIndex = 0;
    let fm;
    while ((fm = CODE_FENCE_HEADER_RE.exec(query)) !== null) {
      const rawLang = fm[1].toLowerCase();
      const mapped = FENCED_CODE_LANG_MAP.get(rawLang);
      if (mapped) {
        const [canonicalLang, toks, bit] = mapped;
        if (!fencedLangs.includes(canonicalLang)) {
          fencedLangs.push(canonicalLang);
          if (toks.length > 0 && sigGroups.length < 4) {
            sigGroups.push([`@fence:${canonicalLang}`, toks.map((tk, t) => [tk, t === 0 ? 1.48 : 1.24]), true]);
          }
        }
        stackMask |= (bit || 0);
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.48 : 1.24;
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasCliUrl && query) {
    for (let i = 0; i < CLI_AND_URL_SIGNATURES.length; i += 1) {
      const [sigId, rx, toks, bit] = CLI_AND_URL_SIGNATURES[i];
      if (rx.test(query)) {
        cliUrlIds.push(sigId);
        stackMask |= (bit || 0);
        if (toks.length > 0 && sigGroups.length < 4) {
          sigGroups.push([`@cli:${sigId}`, toks.map((tk, t) => [tk, t === 0 ? 1.56 : (t === 1 ? 1.36 : 1.18)]), true]);
        }
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.56 : (t === 1 ? 1.36 : 1.18);
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasErr) {
    for (let i = 0; i < DIAGNOSTIC_SIGNATURES.length; i += 1) {
      const [diagId, rx, toks, bit] = DIAGNOSTIC_SIGNATURES[i];
      if (rx.test(query)) {
        ids.push(diagId);
        stackMask |= (bit || 0);
        if (toks.length > 0 && sigGroups.length < 4) {
          sigGroups.push([`@diag:${diagId}`, toks.map((tk, t) => [tk, t === 0 ? 1.34 : 1.14]), false]);
        }
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.34 : 1.14;
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasAst && query) {
    for (let i = 0; i < CODE_AST_SIGNATURES.length; i += 1) {
      const [astId, rx, toks, bit] = CODE_AST_SIGNATURES[i];
      if (astId === 'ast-unified-git-diff') continue;
      if (rx.test(query)) {
        astIds.push(astId);
        stackMask |= (bit || 0);
        if (toks.length > 0 && sigGroups.length < 4) {
          sigGroups.push([`@ast:${astId}`, toks.map((tk, t) => [tk, t === 0 ? 1.62 : (t === 1 ? 1.42 : 1.22)]), true]);
        }
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.62 : (t === 1 ? 1.42 : 1.22);
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }
  if (hasUnifiedDiff && !astIds.includes('ast-unified-git-diff')) {
    astIds.push('ast-unified-git-diff');
  }

  const out = (ids.length === 0 && astIds.length === 0 && fencedLangs.length === 0 && cliUrlIds.length === 0)
    ? null
    : {
      ids,
      astIds,
      cliUrlIds,
      fencedLangs,
      sigGroups,
      stackMask,
      tokens: Array.from(tokenMap.entries()),
    };
  if (query) {
    diagRingKeys[diagRingPtr] = query;
    diagRingDiffs[diagRingPtr] = diffFlag;
    diagRingVals[diagRingPtr] = out;
    diagRingPtr = (diagRingPtr + 1) & 15;
  }
  return out;
}

function sanitizeCodeSnippetNoise(query, hasAst) {
  if (!query) return query;
  let cleaned = query.includes('```')
    ? query.replace(/(?:^|\n)[ \t]*```[a-zA-Z0-9_+-]{0,16}[ \t]*(?=\r?\n|$)/g, '\n')
    : query;
  if (cleaned.includes('http')) {
    cleaned = cleaned.replace(/https?:\/\/\S+/gi, ' ');
  }
  if (!hasAst) return cleaned;
  if (/FROM\s/i.test(cleaned)) {
    cleaned = cleaned
      .replace(/(?:^|\n)[ \t]*FROM\s+[a-z0-9._/-]+(?::[a-z0-9._-]+)?(?:\s+AS\s+[A-Za-z0-9_-]+)?/gi, '\n docker_container ')
      .replace(/(?:^|\n)[ \t]*(?:WORKDIR\s+\S+|COPY\s+--from=\S+\s+\S+\s+\S+|HEALTHCHECK\s+[^\r\n]+|EXPOSE\s+\d+)/gi, '\n ');
  }
  if (cleaned.includes('_')) {
    cleaned = cleaned.replace(/\b(?:FUN|DAT|LAB|PTR)_[0-9a-fA-F]{6,16}\b/g, ' ghidra_decompile ');
  }
  if (cleaned.includes('export ') || cleaned.includes('=')) {
    cleaned = cleaned
      .replace(/\bexport\s+(?:default\s+)?(?:const|let|var|function|async|type|interface|class)\b/g, ' ')
      .replace(/\b(?:const|let|var)\s+(?:list|items|data|res|result|arr|obj|val|row|rows|frame|opacity)\s*=/g, ' ')
      .replace(/\b(?:version|edition|compatibility_date|rules_version)\s*=\s*["'][^"'\n]{1,32}["']/g, ' ');
  }
  if (cleaned.includes('(')) {
    cleaned = cleaned
      .replace(/\b((?:page|screen)\.(?:getByTestId|getByRole|getByText|getByLabel|locator)|revalidate(?:Path|Tag))\s*\([^()\n]{1,96}\)/g, '$1')
      .replace(/\b(?:Person|System|Container|ContainerDb|ContainerQueue|Component)(?:_Ext)?\s*\([^()\n]{1,120}\)/g, ' c4_node ')
      .replace(/\b(?:useCurrentFrame|useVideoConfig)\s*\(\s*\)|\binterpolate\s*\(\s*frame\b/g, ' remotion ')
      .replace(/\bauth\.uid\s*\(\s*\)/g, ' rls_tenant ');
  }
  if (cleaned.includes('@')) {
    cleaned = cleaned.replace(/\b(?:String|Int|Boolean|DateTime|Float|Decimal|BigInt|Bytes)\??\s+@(?:id|default|updatedAt|unique|relation)\b/g, ' prisma_field ');
  }
  if (cleaned.includes('z.')) {
    cleaned = cleaned.replace(/\bz\.(?:string|number|boolean|bigint|date|symbol|undefined|null|void|any|unknown)\s*\([^()\n]{0,48}\)/g, ' zod_field ');
  }
  if (cleaned.includes('bpy.')) {
    cleaned = cleaned.replace(/\bbpy\.context\.active_object\b/g, ' blender_mesh ');
  }
  if (cleaned.includes('"')) {
    cleaned = cleaned.replace(/"(?:version|name|private|type|license|packageManager)"\s*:\s*(?:"[^"\n]{1,48}"|true|false)/g, ' ');
  }
  if (cleaned.includes('--')) {
    cleaned = cleaned.replace(/\s--[a-z0-9_-]+(?:=[^\s"']+)?/gi, ' ');
  }
  return cleaned;
}

function extractInlinePromptSignals(query, preExtractedDiffFiles = null) {
  if (!query) return { slashPins: null, inlineFiles: preExtractedDiffFiles, pkgTokens: null, stackMask: 0 };
  const urlScrubbed = query.includes('http') ? query.replace(/https?:\/\/\S+/gi, ' ') : query;
  let slashPins = null;
  if (urlScrubbed.includes('/') && !/\bmatch\s+\/databases\//.test(urlScrubbed)) {
    SLASH_COMMAND_RE.lastIndex = 0;
    let sm;
    while ((sm = SLASH_COMMAND_RE.exec(urlScrubbed)) !== null) {
      const rawPin = sm[1].toLowerCase();
      if (rawPin === 'tmp' || rawPin === 'var' || rawPin === 'usr' || rawPin === 'etc' || rawPin === 'dev' || rawPin === 'opt' || rawPin === 'users' || rawPin === 'home' || rawPin === 'databases' || rawPin === 'documents' || rawPin === 'api' || rawPin === 'webhooks') continue;
      if (!slashPins) slashPins = new Set();
      slashPins.add(rawPin);
      const aliased = SLASH_ALIASES.get(rawPin);
      if (aliased) slashPins.add(aliased);
    }
  }

  let inlineFiles = preExtractedDiffFiles && preExtractedDiffFiles.length > 0 ? preExtractedDiffFiles.slice(0, 6) : null;
  let stackMask = 0;
  const pkgTokenMap = new Map();

  const applyFileExtSignals = (fp) => {
    for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
      const [rx, sigs] = FILE_EXT_SIGNALS[r];
      if (rx.test(fp)) {
        for (let s = 0; s < sigs.length; s += 1) {
          if ((pkgTokenMap.get(sigs[s]) || 0) < 0.78) pkgTokenMap.set(sigs[s], 0.78);
        }
        const joined = sigs.join(' ');
        for (let k = 0; k < STACK_RULES.length; k += 1) {
          if (STACK_RULES[k][2].test(joined)) stackMask |= STACK_RULES[k][1];
        }
      }
    }
  };

  if (inlineFiles) {
    for (let i = 0; i < inlineFiles.length; i += 1) applyFileExtSignals(inlineFiles[i]);
  }

  if (urlScrubbed.includes('.') || urlScrubbed.includes('/')) {
    INLINE_FILE_PATH_RE.lastIndex = 0;
    let fm;
    while ((fm = INLINE_FILE_PATH_RE.exec(urlScrubbed)) !== null) {
      const fp = (preExtractedDiffFiles && (fm[1].startsWith('a/') || fm[1].startsWith('b/')))
        ? fm[1].slice(2)
        : fm[1];
      if (!inlineFiles) inlineFiles = [];
      if (inlineFiles.length < 6 && !inlineFiles.includes(fp)) {
        inlineFiles.push(fp);
        applyFileExtSignals(fp);
      }
    }
  }

  if (FILE_CONTENT_FAST_GUARD_RE.test(urlScrubbed)) {
    for (let i = 0; i < FILE_CONTENT_SIGNALS.length; i += 1) {
      const [rx, toks, bit] = FILE_CONTENT_SIGNALS[i];
      if (rx.test(urlScrubbed)) {
        stackMask |= bit;
        for (let t = 0; t < toks.length; t += 1) {
          if ((pkgTokenMap.get(toks[t]) || 0) < 0.72) pkgTokenMap.set(toks[t], 0.72);
        }
      }
    }
  }

  return {
    slashPins,
    inlineFiles,
    pkgTokens: pkgTokenMap.size > 0 ? Array.from(pkgTokenMap.entries()) : null,
    stackMask,
  };
}

const loadedRingKeys = new Array(16);
const loadedRingVals = new Array(16);
let loadedRingPtr = 0;

function normalizeLoadedSkillsCached(rawLoaded) {
  if (!rawLoaded) return { set: null, key: '' };
  const rawKey = Array.isArray(rawLoaded) ? rawLoaded.join('|') : String(rawLoaded);
  if (!rawKey) return { set: null, key: '' };
  for (let i = 0; i < 16; i += 1) {
    if (loadedRingKeys[i] === rawKey) return loadedRingVals[i];
  }
  const items = Array.isArray(rawLoaded) ? rawLoaded : rawKey.split(/[\s,;]+/);
  let out = null;
  for (let i = 0; i < items.length && (!out || out.size < 32); i += 1) {
    let s = String(items[i] || '').trim().toLowerCase();
    if (!s) continue;
    s = s.replace(/^(?:gemini:\/\/)?(?:user|system|plugin):/, '').replace(/^\/+/, '').replace(/\/skill\.md$/i, '').replace(/\.md$/i, '').trim();
    if (s.length >= 2 && /^[a-z0-9][a-z0-9_-]{1,63}$/.test(s)) {
      if (!out) out = new Set();
      out.add(s);
      const aliased = SLASH_ALIASES.get(s);
      if (aliased) out.add(aliased);
    }
  }
  const entry = { set: out, key: out ? Array.from(out).sort().join(',') : '' };
  loadedRingKeys[loadedRingPtr] = rawKey;
  loadedRingVals[loadedRingPtr] = entry;
  loadedRingPtr = (loadedRingPtr + 1) & 15;
  return entry;
}

function normalizeLoadedSkillSet(rawLoaded) {
  return normalizeLoadedSkillsCached(rawLoaded).set;
}

module.exports = {
  analyzeStructuredPromptEnvelope,
  analyzeUnifiedDiffPatch,
  detectPhaseLockIntent,
  detectQueryDiagnostics,
  sanitizeCodeSnippetNoise,
  extractInlinePromptSignals,
  normalizeLoadedSkillsCached,
  normalizeLoadedSkillSet,
  hasAnaphoricFollowUp,
};

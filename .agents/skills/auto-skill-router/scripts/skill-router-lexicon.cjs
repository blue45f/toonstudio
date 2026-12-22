'use strict';
/**
 * skill-router-lexicon.cjs: Cross-lingual KO<->EN concept lattice, phonetic tech-loanword decoder,
 * 54-domain runtime/security/bundler/GPU/pool/auth/Stripe/OTel/BigQuery/MCP/FFmpeg/Vercel/Python/Expo/iOS/Upstash/Spark/ASan/Android/CDN/VisualDiff/GCSFuse/Composer/Zeroize/Dataflow/Dudect/ChromeMCP/DWARF/FirebaseAPK/LCP/Cookie/AlphaFold/WebGPULoss/ClinVar/ClinicalTrials/AlphaGenome/Ensembl/ChEMBL/FlakeLedger/Reactome/EmblOls stacktraces,
 * 80-domain code/manifest/rules/SAST/OTel/monorepo/MCP/BigQuery/D3/Tokens/TanStack/GSAP/Pixi/R3F/SwiftUI/Rive/Upstash/DO/MV3/Fuzz/Deepgram/Compose/Algorand/RDKit/VisualDiff/CVSS/Solana/Cairo/Scanpy/Proptest/Cosmos/Substrate/TON/ViewTransition/AISDK/BQGraph/ExpoModule/MolStar/TanStackDB/TanStackStart/BigFrames/FirebaseAI/TanStackForm/TanStackPacer/Atheris/Turnstile/Sonner/ReducedMotion/ChatSDK/HumanoidVRMA ASTs,
 * 29-format envelope signatures, 60-domain CLI & docs URLs, brand/stack/phase bitmasks, negation grammar, and virtual user:* catalog.
 */
const GEMINI_USER_SKILLS = new Set(
  'adversarial-fresh-verifier auto-skill-router blender-3d-vrm-modeling business-plan-advancement canvas-webgpu-3d-guard codebase-advancement-hardening desktop-commander desktop-commander-terminal editor-chrome-design exhaustive-e2e-qa extreme-performance-quality-swarm focus-my-energy gan-generator-evaluator generate-fresh-ideas get-more-perspectives hallmark-taste-anti-slop humanize-korean humanizer humanizer-ko impeccable-ui-critique korean-grammar-checker korean-style-guide korean-translation-polisher korean-typography loop-graph-engineer match-my-writing-style motion-micro-interactions offline-pwa-firebase-sync pilates-flow-domain-suite playwright-ux-verification postgres-drizzle-migrations prep-for-meetings production-readiness-check rea react-ts-architecture relentless-quality-harness reverse-engineer-anything service-completeness-gate spec-compliance-auditor system-architecture-planning toonstudio-domain-suite ui-ux-simplifier unslop'.split(' ')
);
// Gemini user:* skills that exist in Gemini's cloud DB (not duplicated as separate folders in ~/.agents/skills)
const GEMINI_VIRTUAL_CATALOG = [
  ['focus-my-energy', 'Prioritize or sequence tasks by energy, chronotype, mental bandwidth, tired, fried, burnout, overwhelmed, deadline overload (에너지 기반 할 일 우선순위 크로노타입 골든타임 번아웃 피로 마감 과부하 10분 쪼개기 Deep Work)', 'calendar booking medical advice meeting briefs decision panels drafting'],
  ['match-my-writing-style', 'Draft, reply to, or rewrite emails, messages, pre-meeting agenda memos, posts, creator notes in personal voice or 6-dimension Voice Card (내 말투로 초안 작성 개인 문체 학습 보정 보이스 카드 회의 사전 공유 메모)', 'objective factual code literal translation content angle generation meeting briefs ui dashboard layout'],
  ['get-more-perspectives', 'Multiple expert perspectives on a decision, strategy, trade-off, dilemma, 5-lens advisory panel vote split and decision-flip threshold (다각도 의사결정 검증 5인 자문단 투표 전문 자문 교체 반전 임계치 도출)', 'factual content remixes meeting briefs task triage'],
  ['prep-for-meetings', 'Prep for an upcoming meeting, call, editorial review, sprint sync, pitch, 1:1, 30-Second Glance Card and 4-Block Brief (회의 준비 브리프 미팅 전 30초 요약 입실 직전 브리프 내가 챙겨야 할 약속 결정 사항)', 'booking calendar events energy task triage voice drafting decision panels'],
  ['toonstudio-domain-suite', 'ToonStudio end-to-end engineering, UI consolidation, 120Hz/240Hz 2D WGSL Kubelka-Munk Vello Skia brush engine, BG3D CAD OpenSKP NPR, 64KB CoW tile, SQLite WASM OPFS, Loro HLC CRDT, webtoon lettering SFX, Rights BOM C2PA', ''],
  ['extreme-performance-quality-swarm', '120Hz/240Hz zero-allocation data planes, Rust WASM64 WGSL Zig SoA Signal Axum, Kubelka-Munk spectral mixing, OKLab Display-P3, 1-Euro filter, Centripetal Catmull-Rom splines, CoW GAN swarm verification', ''],
  ['canvas-webgpu-3d-guard', '120Hz/240Hz 2D Canvas, WebGPU, WGSL, Three.js TSL, React Three Fiber, Babylon.js, VRM, MediaPipe ONNX WebGPU, Remotion pipelines with SharedArrayBuffer SPSC zero-copy rings and OKLab Display-P3', ''],
  ['pilates-flow-domain-suite', 'Pilates Flow Atelier Calm Wellness UI, 50-minute biomechanical sequence builder, exercise motion atlas, spring breathing voice cue rehearsal, booking pass recurrence, offline PWA sync', ''],
  ['loop-graph-engineer', 'Autonomous Agent Loops Maker Checker pipeline, Ralph fresh-context state, HLC causal event logs, CoW worktree DAGs, Knowledge Graph and GraphRAG modeling (루프 엔지니어링 그래프 엔지니어링 병렬 스웜 DAG)', ''],
  ['react-ts-architecture', 'Optimize and structure React 19, Next.js, TypeScript, Zustand, Tailwind CSS component composition, typecheck props, SSR hydration mismatch debugging, custom hooks, state stores, data fetching, list virtualization, bundle splitting', 'data visualization charts'],
  ['postgres-drizzle-migrations', 'Design and verify PostgreSQL schemas, Drizzle ORM models, Supabase Row-Level Security RLS policies, connection pools, zero-downtime SQL migrations', ''],
  ['blender-3d-vrm-modeling', 'Model, texture, light, rig, retarget, optimize 3D assets, scenes, VRM characters, pose references across Blender MCP, GLTF GLB, KTX2, Meshopt, Three.js, React Three Fiber, Babylon.js, NPR toon shaders', ''],
  ['korean-grammar-checker', '국립국어원 표준 한국어 어문 규정 기반 맞춤법 띄어쓰기 영문 약어 조사 호응 구두점 오류 검사 최종 교열 오탈자 점검', ''],
  ['korean-style-guide', '한국어 문서 어조 합쇼체 해요체 해라체 용어 통일 숫자 단위 표기 목록 종결어미 날짜 인용 형식 스타일 일관성 통일', ''],
  ['korean-translation-polisher', '영문 외국어 번역 초안 번역투 한국어 비즈니스 문서 메일 제품 소개 시놉시스 보도자료 기술 문서 자연스러운 한국어 어순 교정 MTPE', ''],
  ['humanizer-ko', 'KatFishNet 한국어 언어학 연구 37개 한국어 AI 문체 패턴 점검 자연도 등급 공문서 개조식 보고서 웹툰 대사 발표 대본 학술 초록 윤문', 'react tailwind css component refactoring'],
  ['desktop-commander-terminal', 'Troubleshoot terminal errors command not found permission denied EADDRINUSE ECONNREFUSED address already in use port conflict npm ERR ModuleNotFoundError ENOENT inspect ports processes zsh bash persistent REPL Docker SSH via dc-mcp', ''],
  ['codebase-advancement-hardening', 'Systematic root-cause debugging, TypeScript typecheck errors, hydration mismatch, memory leaks, TDD red-green-refactor cycles, monorepo boundary enforcement, dead-code and circular-dependency elimination, bundle runtime optimization', ''],
  ['hallmark-taste-anti-slop', 'Eliminate AI-generated look and distributional convergence from web pages, SaaS apps, studio interfaces using Hallmark Floor Reflex gates, Taste one-idea composition, DESIGN.md tokens', ''],
  ['impeccable-ui-critique', 'Critique, steer, audit, polish frontend interfaces using Impeccable vocabulary, UX heuristics P0 to P3, visual boldness or restraint tuning before shipping', ''],
  ['system-architecture-planning', 'End-to-end product planning, PRD technical specification, system architecture design, Domain-Driven Design DDD, SPARC lifecycle, C4 Mermaid diagrams, ADRs, implementation tickets', ''],
  ['rea', 'Reverse engineer native, managed, Electron JavaScript, packaged, firmware, WASM, and browser targets with REA Ghidra static provider and clean-room AgentEnv Evidence contracts', ''],
  ['ui-ux-simplifier', 'Simplify complex cluttered AI-generated UI screens into intuitive calm interfaces using Delete-Demote-Defer, Progressive Disclosure, Hick Law, Don Norman affordances, cognitive load reduction', ''],
  ['playwright-ux-verification', 'Playwright E2E browser testing, WCAG axe-core accessibility verification, desktop mobile viewport layout audit, console network error zero checks (플레이라이트 모바일 뷰포트 접근성 자동화 검증)', ''],
];
const BRAND_NAMESPACES = [
  ['toonstudio', 1 << 1, ['toonstudio', '툰스튜디오', '웹툰', 'bg3d', 'openskp'], false],
  ['pilates', 1 << 2, ['pilates', '필라테스'], false],
  ['bccard', 1 << 3, ['bccard', '비씨카드', 'eatpl'], true],
  ['hola-poke', 1 << 4, ['hola', 'poke', '포케'], true],
  ['toss', 1 << 5, ['toss', '토스'], true],
  ['lck', 1 << 6, ['lck', '롤챔스', 'esports'], true],
  ['git-teacher', 1 << 7, ['teacher', '입문'], true],
  ['bmad', 1 << 8, ['bmad'], true],
  ['beard', 1 << 9, ['beard'], true],
  ['stitch', 1 << 18, ['stitch', '스티치'], true],
];
const GENERIC_BRAND_META_RE = /-(?:upgrade|audit|maintenance)$/;
const BIT_GENERIC_BRAND_META = 1 << 20;
const BIT_PHASE_SHIFT = 21; // bits 21..22 encode canonical phase (0..3 -> Phase 01..04)
const BIT_PHASE_TAGGED = 1 << 23;
const ALL_BRAND_MASK = BRAND_NAMESPACES.reduce((acc, row) => acc | row[1], 0);
const STACK_RULES = [
  ['rust', 1 << 10, /\b(?:rust|cargo|tokio|axum|wasm|wasm64|crates?|wgpu)\b/],
  ['webgpu', 1 << 11, /\b(?:webgpu|wgsl|wgpu|threejs|three|tsl|canvas|shader|vello|skia|webgl)\b/],
  ['react', 1 << 12, /\b(?:react|nextjs|tsx|jsx|zustand|tailwind|vite|framer)\b/],
  ['postgres', 1 << 13, /\b(?:postgres|postgresql|drizzle|supabase|sql|sqlite|opfs)\b/],
  ['playwright', 1 << 14, /\b(?:playwright|e2e|vitest|axe|wcag|qa)\b/],
  ['blender', 1 << 15, /\b(?:blender|vrm|gltf|glb|rigging|mesh|3d)\b/],
  ['python', 1 << 16, /\b(?:python|pytest|fastapi|pandas|pytorch)\b/],
];
const FILE_EXT_SIGNALS = [
  [/\.wgsl$/i, ['wgsl', 'shader', 'webgpu']],
  [/\.rs$/i, ['rust', 'cargo']],
  [/Cargo\.toml$/i, ['rust', 'cargo', 'wasm']],
  [/wrangler\.(?:toml|jsonc?)$/i, ['cloudflare', 'workers', 'deploy']],
  [/turbo\.json$/i, ['turborepo', 'monorepo', 'workspace']],
  [/\.(?:spec|test)\.[cm]?[jt]sx?$/i, ['playwright', 'e2e', 'verification']],
  [/\.(?:tsx|jsx)$/i, ['react', 'component', 'ui']],
  [/\.(?:sql)$/i, ['sql', 'postgres', 'migration']],
  [/drizzle/i, ['drizzle', 'schema', 'migration']],
  [/\.(?:blend|vrm|glb|gltf)$/i, ['blender', '3d', 'vrm']],
  [/\.swift$/i, ['swiftui', 'swift', 'ios']],
  [/\.kts?$/i, ['compose', 'android', 'preview']],
  [/\.teal$/i, ['algorand', 'teal', 'pyteal', 'vulnerability']],
  [/\.cairo$/i, ['cairo', 'starknet', 'felt252', 'vulnerability']],
  [/\.h5ad$/i, ['single', 'cell', 'rna', 'scanpy', 'h5ad', 'qc']],
  [/\.(?:fc|func)$/i, ['ton-vulnerability-scanner', 'ton', 'func', 'jetton']],
  [/\.apk$/i, ['firebase-apk-scanner', 'firebase', 'apk', 'scanner']],
  [/\.(?:pdb|mmcif|cif)$/i, ['biomolecular-structure-viewer', 'biomolecular', 'mol', 'mmcif']],
  [/\.FCStd$/i, ['cli-anything-freecad', 'freecad', 'parametric', 'workbenches']],
  [/\.pbxproj$/i, ['xcode-project-setup', 'xcode', 'pbxproj', 'swift']],
  [/\.mcpb$/i, ['build-mcpb', 'mcpb', 'bundle', 'mcp']],
  [/\.vrma$/i, ['humanoid-motion-retarget', 'retarget', 'vrma', 'humanoid']],
  [/apphosting\.yaml$/i, ['firebase-app-hosting-basics', 'apphosting', 'firebase', 'ssr']],
  [/\.(?:tf|tfvars)$/i, ['deployment-and-ops', 'deployments-cicd', 'cloudflare-deploy', 'infrastructure']],
  [/dataconnect\.yaml$/i, ['firebase-data-connect-basics', 'dataconnect', 'firebase', 'postgresql']],
  [/(?:^|\/)Dockerfile(?:\.[A-Za-z0-9_.-]+)?$|(?:docker-)?compose\.ya?ml$/i, ['devcontainer-setup', 'docker', 'deployment-and-ops', 'deployments-cicd']],
  [/\.go$/i, ['go', 'golang']],
  [/\.py$/i, ['python']],
];
const MODIFIER_ANCHORS = new Set(
  '고도화 최적화 개선 설계 구현 분석 추가 작성 구축 적용 정리 확인 체크 점검 검사 진단 검토 극한 다듬기 다듬어 다듬어줘 다듬고 깔끔하게 깔끔히 해결 수정 잡아줘 가볍게 빠르게 줄이기 막기 방지 예방 보정 재사용 엔진 시스템 모듈 그룹 패치 리뷰 검수 upgrade optimize improve design build add create analyze polish fix prevent reuse review'.split(' ')
);
const STOP_WORDS = new Set(
  'use used using when whenever the and for with from that this into your user users any all are can not will or to of in on at by as is be it an via also only more most need needs make makes based including includes include support supports tool tools skill skills should must before after across through without within between how what where which who why such other than then them their these those each every both either over under about does did didnt doesnt cannot could would during because failed failure fatal reached out locked domexception uncaught error timeouterror postgreserror runtimeerror target closed serious violation exist exists match matched module listen listening line favor drop ditch avoid undefined assignable await async const let var return true false null ulong usize param later first focus moment now skip defer postpone delay shelve zero free 작업 코드 파일 프로젝트 기반 대한 위한 통해 및 등 수 것 있는 없는 하는 되는 그리고 거나 또는 바탕 모두 전체 새로 오늘 내일 지금 빨리 일단 먼저 나중에 이따가 다음에 추후에 방금 알려줘 해줘 만들어줘 추가해줘 작성해줘 세팅해줘 세팅 준비해줘 준비 기존 나는 같은 것처럼 한 줄도 빠짐없이 직접 말고 마세요 짜고 짜줘 빼줘 잡아줘 깨짐'.split(' ')
);
const KO_SUFFIXES = (
  '으로부터 에서는 이라서 이라도 이라며 이니까 해주고 해줘서 해줄래 다듬어줘 고도화해줘 최적화해줘 추가해줘 설계해줘 분석해줘 검증해줘 감사해줘 교정해줘 단순화해줘 추출해줘 구축해줘 점검해줘 해결해줘 구현해줘 정리해줘 수정해줘 붙여줘 붙이고 돌려줘 돌리고 줄여줘 고쳐줘 바꿔줘 올려줘 넣어줘 ' +
  '이랑은 으로는 에서도 에게서 까지의 부터의 처럼은 으로 에서 에게 까지 부터 처럼 보다 이랑 하고 하며 해서 해줘 하기 하는 되는 없는 있는 이라 이나 에는 에도 만을 만은 이고 이며 ' +
  '을 를 이 가 은 는 와 과 의 에 로 도 만 랑'
).split(' ');
const KO_PARTICLES_AFTER_ASCII_RE = /^([A-Za-z0-9][A-Za-z0-9.+_-]{1,36})(으로부터|에서는|에서도|으로는|이랑은|에게서|처럼은|으로|에서|에게|까지|부터|처럼|이랑|이나|에는|에도|만을|만은|이고|이며|은|는|을|를|이|가|와|과|의|에|로|도|만|랑)$/;
// Topic/container nouns that frame the whole user prompt and must not be swallowed by preceding noun-phrase negation
const TOPIC_CONTAINER_NOUNS = new Set(
  '한국어 한글 영문 영어 원고 문서 사업계획서 사계서 사엽계획서 보고서 공문서 기획서 시놉시스 초록 대본 웹툰 툰스튜디오 필라테스 프로젝트 서비스 앱 화면 페이지 컴포넌트 데이터 데이터베이스 수파베이스 포스트그레스 postgresql supabase react nextjs'.split(' ')
);
// 30-Domain Runtime Stacktrace, Bundler/Monorepo, DB Pool, Auth/JWT, Render-Loop, WebGL, Stripe, OTel, BigQuery, MCP, FFmpeg, Vercel, Python, Expo, iOS, Upstash & Spark Diagnostics
const DIAGNOSTIC_SIGNATURES = [
  ['terminal-port-fs', /\b(?:EADDRINUSE|ECONNREFUSED|EACCES|EPERM|ENOENT|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|command\s+not\s+found|address\s+already\s+in\s+use)\b|포트\s*충돌/i, ['terminal', 'eaddrinuse', 'process', 'ports'], 0],
  ['wgsl-webgpu-validation', /\b(?:GPUValidationError|GPUOutOfMemoryError|createComputePipeline|workgroup\s+uniformity)\b|\bWGSL\b.*\b(?:Tint|compilation|failed|error)\b/i, ['webgpu', 'wgsl', 'shader', 'uniformity'], 1 << 11],
  ['postgres-drizzle-sqlstate', /\b(?:PostgresError|drizzle-kit|42P01|42703|23505|23503|42501)\b|relation\s+["'][^"']+["']\s+does\s+not\s+exist|row-level\s+security\s+policy/i, ['postgres', 'drizzle', 'schema', 'migration'], 1 << 13],
  ['playwright-axe-a11y', /\b(?:locator\.(?:click|fill|waitFor)|Target\s+closed|axe-core|AxeBuilder|color-contrast)\b|\bTimeoutError\b.*\b(?:locator|page|expect)\b/i, ['playwright', 'accessibility', 'wcag', 'axe'], 1 << 14],
  ['react-hydration-hooks', /\b(?:Hydration\s+failed|server\s+rendered\s+HTML|Too\s+many\s+re-renders|Invalid\s+hook\s+call|Minified\s+React\s+error)\b/i, ['hydration', 'mismatch', 'ssr', 'debugging'], 1 << 12],
  ['rust-borrow-wasm', /\berror\[E0(?:382|499|502|505|507|597)\]|cannot\s+borrow\s+.+\s+as\s+mutable|RuntimeError:\s+unreachable\b/i, ['rust', 'cargo', 'wasm'], 1 << 10],
  ['sqlite-opfs-storage', /\b(?:QuotaExceededError|SQLITE_BUSY|SQLITE_CORRUPT|SQLITE_LOCKED|SyncAccessHandle)\b|database\s+is\s+locked/i, ['opfs', 'sqlite', 'durability', 'storage'], 1 << 13],
  ['typescript-type-check', /\berror\s+TS[12567]\d{3}\b|is\s+not\s+assignable\s+to\s+(?:parameter\s+of\s+)?type\b/i, ['typescript', 'typecheck', 'refactoring', 'react'], 1 << 12],
  ['v8-oom-memory-leak', /\b(?:JavaScript\s+heap\s+out\s+of\s+memory|Reached\s+heap\s+limit|Allocation\s+failed|ENOMEM)\b/i, ['memory', 'leak', 'debugging', 'performance'], 0],
  ['cors-csp-preflight', /\b(?:blocked\s+by\s+CORS\s+policy|Access-Control-Allow-Origin|Content-Security-Policy|ERR_BLOCKED_BY_RESPONSE)\b|Refused\s+to\s+(?:connect|execute\s+inline\s+script)/i, ['security', 'cors', 'headers', 'readiness', 'production'], 0],
  ['wasm-sharedarraybuffer-coop', /\b(?:SharedArrayBuffer\s+is\s+not\s+defined|crossOriginIsolated|Cross-Origin-Opener-Policy|Cross-Origin-Embedder-Policy)\b|\b(?:CompileError|LinkError):\s*WebAssembly\b/i, ['sharedarraybuffer', 'wasm', 'webgpu', 'canvas-webgpu-3d-guard'], 1 << 11],
  ['nextjs-rsc-client-boundary', /You're\s+importing\s+a\s+component\s+that\s+needs\s+`?(?:useState|useEffect|useRef)`?|Event\s+handlers\s+cannot\s+be\s+passed\s+to\s+Client\s+Component\s+props|async\/await\s+is\s+not\s+yet\s+supported\s+in\s+Client\s+Components/i, ['nextjs', 'next-cache-components', 'hydration', 'ssr', 'typescript'], 1 << 12],
  ['vite-rollup-bundle-resolve', /\[vite\]:\s*Rollup\s+failed\s+to\s+resolve\s+import\b|\bFailed\s+to\s+resolve\s+import\s+["'][^"']+["']\s+from\b|\bDynamic\s+require\s+of\s+["'][^"']+["']\s+is\s+not\s+supported\b/i, ['vite', 'bundle', 'typescript', 'codebase-advancement-hardening'], 1 << 12],
  ['webgl-context-lost-gpu', /\bTHREE\.WebGLRenderer:\s*Context\s+Lost\b|\bWEBGL_lose_context\b|\bWebGL:\s*INVALID_(?:OPERATION|ENUM|VALUE|FRAMEBUFFER_OPERATION)\b|\bGL_OUT_OF_MEMORY\b/i, ['webgl', 'threejs', 'canvas-webgpu-3d-guard', 'shader'], 1 << 11],
  ['pnpm-peer-workspace-err', /\bERR_PNPM_(?:PEER_DEP_ISSUES|WORKSPACE_PKG_NOT_FOUND|NO_MATCHING_VERSION|LOCKFILE_MISSING_DEPENDENCY|OUTDATED_LOCKFILE)\b|\bERESOLVE\s+unable\s+to\s+resolve\s+dependency\s+tree\b/i, ['terminal', 'desktop-commander-terminal', 'monorepo', 'package'], 0],
  ['postgres-pool-exhausted', /\bFATAL:\s*sorry,\s*too\s+many\s+clients\s+already\b|\bremaining\s+connection\s+slots\s+are\s+reserved\b|\bTimed\s+out\s+acquiring\s+a\s+connection\s+from\s+connection\s+pool\b|\bKnexTimeoutError\b|\bSQLSTATE\s+53300\b/i, ['supabase', 'postgres', 'connection', 'pool'], 1 << 13],
  ['jwt-oauth-csrf-auth', /\b(?:JsonWebTokenError|TokenExpiredError|NotBeforeError|ERR_JWT_(?:EXPIRED|CLAIM_VALIDATION_FAILED)|OAuthCallbackError)\b|\bCSRF\s+token\s+(?:mismatch|missing|invalid)\b|\binvalid_grant\b/i, ['auth', 'browser', 'official', 'security'], 0],
  ['react-render-loop-keys', /\bMaximum\s+update\s+depth\s+exceeded\b|Cannot\s+update\s+a\s+component\s*\([^)]+\)\s*while\s+rendering\s+a\s+different\s+component|Each\s+child\s+in\s+a\s+list\s+should\s+have\s+a\s+unique\s+["']key["']\s+prop/i, ['react', 'rerender', 'zustand', 'debugging'], 1 << 12],
  ['stripe-webhook-sig-err', /\bStripeSignatureVerificationError\b|No\s+signatures\s+found\s+matching\s+the\s+expected\s+signature\s+for\s+payload|\bStripeInvalidRequestError\b/i, ['stripe', 'webhook', 'payment', 'best'], 0],
  ['otel-exporter-span-drop', /\bOTLPExporterError\b|\bBatchSpanProcessor:\s*dropped\s+spans\b|@opentelemetry\/api:\s*Attempted\s+duplicate\s+registration|\bSentryError:\s*HTTP\s+Error\b/i, ['agent', 'sdk', 'otel', 'sentry', 'telemetry'], 0],
  ['turborepo-cache-cycle-err', /\bturbo_json_parse_error\b|Cyclic\s+dependency\s+detected[\s\S]{0,80}#build|Could\s+not\s+find\s+the\s+following\s+tasks\s+in\s+project|Missing\s+`?packageManager`?\s+field\s+in\s+package\.json/i, ['turborepo', 'monorepo', 'workspace', 'turbopack'], 0],
  ['bigquery-quota-billing-err', /\bResources\s+exceeded\s+during\s+query\s+execution\b|\bBilling\s+Tier\s+Limit\b|\bAccess\s+Denied:\s*BigQuery\b|\bBigQueryError\b/i, ['bigquery', 'troubleshooting', 'optimization', 'observability'], 0],
  ['mcp-jsonrpc-transport-err', /\bMcpError:\s*MCP\s+error\s+-32\d{3}\b|\bJSON-RPC\s+error\s+-326\d{2}\b|\bStdioServerTransport\s+closed\b|\bServer\s+does\s+not\s+support\s+tools\s+capability\b/i, ['agent', 'sdk', 'mcp', 'auth', 'debug'], 0],
  ['ffmpeg-codec-filter-err', /\bUnknown\s+encoder\s+['"]lib(?:vpx|x26[45]|aom|opus)[^'"]*['"]|\bError\s+initializing\s+complex\s+filters\b|\b(?:width|height)\s+not\s+divisible\s+by\s+2\b|\bmoov\s+atom\s+not\s+found\b/i, ['ffmpeg', 'hero', 'video', 'mastering'], 0],
  ['vercel-function-edge-err', /\bFUNCTION_INVOCATION_(?:TIMEOUT|FAILED)\b|\bEDGE_FUNCTION_INVOCATION_FAILED\b|\bDEPLOYMENT_BLOCKED\b|\bVercel\s+CLI\s+Error\b/i, ['vercel', 'functions', 'deploy', 'optimize'], 0],
  ['python-uv-pip-resolver-err', /\bResolutionImpossible\b|\bNo\s+solution\s+found\s+when\s+resolving\s+dependencies\b|\buv::resolver\b|\bDistributionNotFound\b/i, ['managing', 'python', 'dependencies', 'modern'], 1 << 16],
  ['expo-native-module-err', /\bInvariant\s+Violation:\s*requireNativeComponent\b|\bTurboModuleRegistry\.getEnforcing\b|\bExecution\s+failed\s+for\s+task\s+['"]:app:merge[A-Za-z]+NativeLibs['"]\b/i, ['expo', 'module', 'dev', 'deployment'], 0],
  ['ios-memgraph-exc-crash', /\bEXC_BAD_ACCESS\b|\bKERN_INVALID_ADDRESS\b|\bThread\s+\d+\s+Crashed:|\bdyld\[\d+\]:\s*Library\s+not\s+loaded\b|\bretain\s+cycle\s+detected\b/i, ['ios', 'memgraph', 'leaks', 'debugger'], 0],
  ['upstash-redis-ratelimit-err', /\bUpstashError\b|\bERR\s+max\s+daily\s+request\s+limit\s+exceeded\b|\bQStashError\b|\bTOO_MANY_REQUESTS\b.*\bratelimit\b/i, ['upstash', 'ratelimit', 'qstash', 'queues'], 0],
  ['spark-shuffle-executor-oom', /\bSparkException:\s*Job\s+aborted\b|\bExecutorLostFailure\b|\bContainer\s+killed\s+by\s+YARN\s+for\s+exceeding\s+memory\s+limits\b|\bFetchFailedException\b/i, ['gcp', 'spark', 'troubleshooting', 'observability'], 0],
  ['asan-ubsan-fuzzer-crash', /\bERROR:\s*(?:AddressSanitizer|libFuzzer):\s*(?:heap-buffer-overflow|heap-use-after-free|stack-buffer-overflow|global-buffer-overflow|SEGV|deadly\s+signal)|\bruntime\s+error:\s*signed\s+integer\s+overflow\b|\bSUMMARY:\s*(?:AddressSanitizer|UndefinedBehaviorSanitizer)\b/i, ['libfuzzer', 'address', 'sanitizer', 'fuzzing'], 0],
  ['android-anr-perf-jank', /\bANR\s+in\s+[a-z][a-z0-9_.]+\b|\bChoreographer:\s*Skipped\s+\d+\s+frames!|\bDavey!\s*duration=\d+ms\b|\bE\/AndroidRuntime:\s*FATAL\s+EXCEPTION\b/i, ['android', 'performance', 'emulator', 'adb'], 0],
  ['vercel-cdn-isr-cache-miss', /\bx-vercel-cache:\s*(?:MISS|STALE|BYPASS)\b|\bcacheReason:\s*['"]?[A-Za-z0-9_-]+['"]?|\bppr_state\b|\bISR\s+revalidation\s+failed\b/i, ['cdn', 'caching', 'vercel', 'revalidate'], 0],
  ['visual-pixel-diff-mismatch-err', /\bError:\s*Screenshot\s+comparison\s+failed\b|\bpixels\s+\(ratio\s+0\.\d+\s+of\s+all\s+image\s+pixels\)\s+are\s+different\b|\bodiff:\s*Images\s+are\s+different\b|\bSnapshot\s+comparison\s+failed:\s*\d+\s+different\s+pixels\b/i, ['visual', 'diff', 'oracle', 'screenshot'], 1 << 14],
  ['gcs-fuse-storage-bucket-err', /\bgcsfuse(?:\[\d+\])?:\s*(?:error|mountWithArgs|Fatal\s+error)\b|\bstorage\.objects\.(?:get|create|list|delete)\s+access\s+denied\b|\bUniformBucketLevelAccess\b.*\bACLs\b|\bUniform\s+bucket-level\s+access\s+is\s+enabled\b/i, ['google', 'cloud', 'storage', 'fuse', 'bucket'], 0],
  ['airflow-cloud-composer-dag-err', /\bBroken\s+DAG:\s*\[[^\]]+\]|\bAirflowSensorTimeout\b|\bAirflowTaskTimeout\b|\bDagBag\s+import\s+timeout\b|\bComposer\s+environment\s+update\s+failed\b/i, ['gcp', 'composer', 'airflow', 'dag', 'troubleshooting'], 1 << 16],
  ['zeroize-dead-store-elim-err', /\bdead-store\s+elimination\s+removed\s+zeroiz|\bmemset\s+optimized\s+away\b|\bnon-volatile\s+secret\s+wipe\b|\bsecret\s+remains\s+in\s+(?:stack|heap|register)\s+after\s+drop\b|#\[derive\([^)]*\bZeroize(?:OnDrop)?\b/i, ['zeroize', 'sensitive', 'secret', 'compiler'], 1 << 10],
  ['dataflow-beam-worker-err', /\bDataflowRuntimeException\b|\bWorkflow\s+failed\.\s*Causes:\s*The\s+Dataflow\s+job\b|\bapache_beam\.runners\.dataflow\b.*\b(?:failed|Error)\b|\bHot\s+key\s+detected\s+in\s+step\b/i, ['apache', 'beam', 'dataflow', 'pipeline'], 1 << 16],
  ['dudect-timing-leak-err', /\bdudect:\s*not\s+constant\s+time\b|\bmax\s+t\s*=\s*[+-]?\d+\.\d+.*\bexceeds\s+threshold\b|\bTimecop:\s*conditional\s+jump\s+or\s+move\s+depends\s+on\s+secret\b/i, ['dudect', 'timecop', 'constant', 'time', 'timing'], 0],
  ['chrome-mcp-ext-disconnected-err', /\bmcp__claude-in-chrome__[A-Za-z0-9_]+\b|\bBrowser\s+extension\s+is\s+not\s+connected\b|\bClaude\s+in\s+Chrome\s+MCP\b.*\b(?:disconnected|not\s+connected|erratic|failed)\b/i, ['chrome-mcp-troubleshooting', 'chrome', 'mcp', 'extension', 'troubleshooting'], 0],
  ['dwarf-debug-info-verify-err', /\bDW_TAG_[A-Za-z0-9_]+\b|\bDW_AT_[A-Za-z0-9_]+\b|\b(?:\.debug_info|\.debug_line|\.debug_abbrev|\.debug_str|\.debug_ranges)\b|\bDIE\s+offset\s+0x[0-9a-fA-F]+\b|\bdwarfdump:\s*error\b/i, ['dwarf-expert', 'dwarf', 'dwarfdump', 'debug', 'die'], 0],
  ['firebase-apk-misconfig-leak-err', /\bfirebase_database_url\b|\bdefault_web_client_id\b[\s\S]{0,120}\bgoogle_api_key\b|\bAPK\b[\s\S]{0,80}\bFirebase\s+(?:misconfiguration|open\s+database|storage\s+bucket|security)\b|\bAndroidManifest\.xml\b[\s\S]{0,120}\bcom\.google\.firebase\b/i, ['firebase-apk-scanner', 'firebase', 'apk', 'misconfigurations', 'scanner'], 0],
  ['lcp-cwv-render-delay-diag', /\bLargestContentfulPaint\b[\s\S]{0,120}\b(?:elementRenderDelay|resourceLoadDelay|resourceLoadDuration|renderTime)\b|\bLCP\s+(?:subpart|breakdown|bottleneck|element\s+render\s+delay|exceeds\s+4(?:\.0)?s)\b|\bfetchpriority=["']high["'][\s\S]{0,100}\bLCP\b/i, ['debug-optimize-lcp', 'lcp', 'largest', 'contentful', 'paint'], 0],
  ['cookie-samesite-partitioned-diag', /\bSameSite=None\b[\s\S]{0,100}\bSecure\b[\s\S]{0,100}\b(?:blocked|rejected|Set-Cookie)\b|\bSet-Cookie\s+was\s+blocked\b|\bChips\s+Partitioned\s+cookie\b|\bcookieStore\.getAll\s*\(\s*\)|\b__Host-[A-Za-z0-9_-]+\b[\s\S]{0,80}\bSet-Cookie\b/i, ['cookie-debugging', 'cookie', 'cookies', 'samesite', 'httponly'], 0],
  ['alphafold-plddt-pae-diag', /\bAF-[A-NR-Z0-9]{6,10}-F\d+-model_v\d+\b|\bpLDDT\b[\s\S]{0,120}\b(?:Predicted\s+Aligned\s+Error|PAE|UniProt|disordered\s+regions)\b|\bPredicted\s+Aligned\s+Error\s*\(PAE\)/i, ['alphafold-database-fetch-and-analyze', 'alphafold', 'plddt', 'uniprot', 'pae'], 1 << 16],
  ['webgpu-device-lost-recovery-diag', /\bdevice\.lost(?:\.then)?\b|\bGPUDeviceLostInfo\b|\bWebGPU\s+device\s+lost\b|\bGPU\s+process\s+crashed\b[\s\S]{0,80}\b(?:WebGPU|device)\b/i, ['webgpu-errors-device-loss', 'gpudevicelostinfo', 'device', 'lost', 'webgpu'], 1 << 11],
  ['clinvar-variant-pathogenicity-diag', /\b(?:VCV|RCV)\d{9}\b|\bGermline\s+classification:\s*(?:Pathogenic|Likely\s+pathogenic|Uncertain\s+significance|Benign|Likely\s+benign)\b|\bClinVar\b[\s\S]{0,100}\b(?:pathogenicity|VUS|review\s+status|clinical\s+significance)\b/i, ['clinvar-database', 'clinvar', 'pathogenicity', 'vus', 'genomic'], 1 << 16],
  ['clinical-trials-nct-eligibility-diag', /\bNCT0\d{7}\b[\s\S]{0,120}\b(?:recruiting|phase|eligibility|sponsor|trial|interventional|outcome)\b|\b(?:overallStatus:\s*['"]?RECRUITING['"]?|eligibilityModule|protocolSection\.identificationModule)\b/i, ['clinical-trials-database', 'clinicaltrials', 'trials', 'nct', 'eligibility'], 1 << 16],
  ['alphagenome-avi-variant-score-diag', /\balphagenome_atlas_avi\.py\b|\bAlphaGenome\s+Variant\s+Impact\s*\(AVI\)|\bchr(?:[1-9]|1\d|2[0-2]|X|Y|M):\d+:[ACGT]+>[ACGT]+\b[\s\S]{0,120}\b(?:AVI|AlphaGenome|mutagenesis|GENCODE)\b/i, ['alphagenome-variant-impact-score', 'alphagenome', 'avi', 'mutagenesis', 'gencode'], 1 << 16],
  ['ensembl-vep-gene-id-diag', /\bENS(?:G|T|P|E)\d{11}(?:\.\d+)?\b[\s\S]{0,120}\b(?:Ensembl|VEP|consequence|transcript|exon|RefSeq|HGNC)\b|\bensembl\b[\s\S]{0,60}\/vep\/[a-z_]+\/(?:hgvs|id|region)\b/i, ['ensembl-database', 'ensembl', 'vep', 'exons', 'transcript'], 1 << 16],
  ['chembl-bioactivity-ic50-diag', /\bCHEMBL\d{2,10}\b[\s\S]{0,120}\b(?:IC50|Ki|Kd|EC50|bioactivity|pChEMBL|target|assay|ChEMBL)\b|\bchembl_api\.py\b/i, ['chembl-database', 'chembl', 'ic50', 'bioactivity', 'bioactive'], 1 << 16],
  ['flake-ledger-retry-pass-diag', /--fail-on-flaky-tests\b|--flaky-result\s+fail\b|\bNEXTEST_EXPERIMENTAL_LIBTEST_JSON=1\b|\bstatus\s*===\s*["']passed["']\s*&&\s*(?:[A-Za-z0-9_.?]+)?failureMessages|--trace\s+on-first-retry\b[\s\S]{0,100}--repeat-each=/i, ['flake-ledger', 'flaky', 'ledger', 'nextest', 'rerun'], 1 << 14],
  ['reactome-pathway-enrichment-diag', /\bR-HSA-\d{5,9}\b|\bReactome\b[\s\S]{0,100}\b(?:pathway\s+enrichment|unmapped\s+identifiers|AnalysisService|ContentService)\b/i, ['reactome-database', 'reactome', 'pathway', 'enrichment', 'identifiers'], 1 << 16],
  ['embl-ols-ontology-obo-diag', /--obo_id\s+["']?(?:GO|DOID|HP|MONDO|UBERON|CL|CHEBI):\d{3,8}["']?|\b(?:GO:\d{7}|DOID:\d{3,7}|HP:\d{7})\b[\s\S]{0,120}\b(?:OLS|EMBL-EBI|ontology\s+hierarchy|ancestors)\b/i, ['embl-ebi-ols', 'ols', 'embl-ebi', 'ontology', 'hierarchies'], 1 << 16],
];
// 48-Domain Raw Code-Snippet, Manifest, Rules, Container, CSS, Load-Test, SAST, OTel, Billing, Monorepo, MCP, BigQuery, D3, Tokens, TanStack, GSAP, Pixi, R3F, SwiftUI, Rive, Upstash & DurableObject ASTs
const CODE_AST_SIGNATURES = [
  ['ast-wgsl-shader', /@(?:compute|vertex|fragment)\b|@workgroup_size\s*\(|@builtin\s*\(|\bvar<(?:storage|uniform|workgroup)\b|\bvec[234]<(?:f32|u32|i32)>/, ['webgpu', 'wgsl', 'compute', 'shader'], 1 << 11],
  ['ast-postgres-rls-ddl', /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b|\bCREATE\s+POLICY\b|\bENABLE\s+ROW\s+LEVEL\s+SECURITY\b|\bUSING\s+gin\b|\bjsonb_path_ops\b|\bauth\.uid\s*\(\s*\)/i, ['postgresql', 'drizzle', 'rls', 'migration', 'supabase'], 1 << 13],
  ['ast-drizzle-orm-schema', /\b(?:pgTable|sqliteTable|mysqlTable)\s*\(|\.(?:defaultRandom|primaryKey)\s*\(\s*\)/, ['drizzle', 'postgresql', 'schema', 'migration'], 1 << 13],
  ['ast-rust-ffi-unsafe', /\bpub\s+unsafe\b|\bunsafe\s+extern\s+"C"|\bextern\s+"C"\s+fn\b|\bfrom_raw_parts(?:_mut)?\b|#\[(?:wasm_bindgen|repr\(C\))\]|\bstd::(?:slice|mem|arch|ptr)::/, ['rust', 'memory', 'unsafe', 'cargo'], 1 << 10],
  ['ast-playwright-locator', /\bpage\.(?:getByRole|getByTestId|getByLabel|getByText|locator)\s*\(|\.(?:toBeVisible|toHaveScreenshot)\s*\(/, ['playwright', 'e2e', 'accessibility', 'verification'], 1 << 14],
  ['ast-react-zustand-hook', /\buseStore\s*\(|\buseShallow\s*\(|\buseOptimistic\s*\(|\buseSyncExternalStore\s*\(/, ['react', 'zustand', 'typescript', 'component'], 1 << 12],
  ['ast-blender-bpy', /\bbpy\.(?:ops|context|data|types)\b|\bbmesh\.from_edit_mesh\b|\.uv_layers\b/, ['blender', '3d', 'modeling', 'mesh', 'vrm'], 1 << 15],
  ['ast-ghidra-reverse-eng', /\b(?:FUN|DAT|LAB)_[0-9a-fA-F]{6,16}\b|\b__(?:fastcall|cdecl|stdcall)\b|\bundefined[1248]\s+[A-Za-z_]|\bWebAssembly\.instantiate(?:Streaming)?\b/, ['ghidra', 'reverse', 'decompile', 'binary', 'rea'], 0],
  ['ast-three-vrm-tsl', /\bTHREE\.[A-Z][A-Za-z0-9_]+|\bVRMLoaderPlugin\b|\buseFrame\s*\(\s*\(/, ['threejs', 'vrm', '3d', 'shader'], 1 << 15],
  ['ast-loro-crdt-opfs', /\bLoro(?:Doc|Map|List)\b|\bcreateSyncAccessHandle\s*\(/, ['opfs', 'sqlite', 'crdt', 'durability'], 1 << 13],
  ['ast-cargo-wasm-manifest', /\[(?:dependencies|dev-dependencies|workspace\.dependencies)\][\s\S]{0,260}\b(?:wgpu|wasm-bindgen|bytemuck|tokio|axum|rayon)\b|\bcrate-type\s*=\s*\[\s*"cdylib"/, ['rust', 'cargo', 'wasm'], 1 << 10],
  ['ast-cloudflare-wrangler', /\[\[(?:d1_databases|r2_buckets|kv_namespaces|queues\.producers)\]\]|\bdurable_objects\.bindings\b|\bExportedHandler<\s*Env\s*>/, ['cloudflare', 'workers', 'deploy'], 0],
  ['ast-nextjs-app-router', /['"]use server['"]|\bNextResponse\.json\s*\(|\bgenerateStaticParams\s*\(|\brevalidate(?:Path|Tag)\s*\(/, ['nextjs', 'cache', 'revalidate', 'ssr'], 1 << 12],
  ['ast-nestjs-decorator', /@(?:Controller|Injectable|Module|UseGuards)\s*\(|\b(?:CanActivate|ExecutionContext|BadRequestException)\b/, ['nestjs', 'nestjs-zod', 'nestjs-architecture', 'controller'], 0],
  ['ast-remotion-composition', /\b(?:useCurrentFrame|useVideoConfig)\s*\(\s*\)|<Composition\b[\s\S]{0,160}\bfps=|\binterpolate\s*\(\s*frame\b/, ['remotion', 'remotion-best-practices', 'captions', 'video'], 1 << 12],
  ['ast-mermaid-c4-diagram', /(?:^|\n)\s*(?:C4Context|C4Container|C4Component|sequenceDiagram|erDiagram|stateDiagram-v2)\b|(?:^|\n)\s*flowchart\s+(?:TD|TB|LR|RL|BT)\b/, ['mermaid', 'c4', 'c4-architecture', 'diagrams'], 0],
  ['ast-zod-openapi-contract', /\bz\.(?:discriminatedUnion|strictObject)\s*\(|\bz\.object\s*\(\s*\{[\s\S]{0,160}\bz\.(?:string|number|enum|uuid)\s*\(|\bopenapi:\s*['"]3\.[01]\.\d+['"]/, ['openapi', 'openapi-to-typescript', 'nestjs-zod', 'zod'], 0],
  ['ast-github-actions-ci', /\bruns-on:\s*(?:ubuntu|macos|windows|self-hosted)|\buses:\s*actions\/(?:checkout|cache|setup-node|upload-artifact)@v\d+|\bworkflow_dispatch:/, ['agentic-actions-auditor', 'actions', 'workflow', 'security'], 0],
  ['ast-package-json-deps', /"(?:dependencies|devDependencies|peerDependencies)"\s*:\s*\{[\s\S]{0,420}"(?:@pixiv\/three-vrm|drizzle-orm|@playwright\/test|loro-crdt|remotion|@nestjs\/common|zustand|framer-motion|@sqlite\.org\/sqlite-wasm|@axe-core\/playwright)"/, ['typescript', 'package'], 0],
  ['ast-vitest-rtl-assertion', /\b(?:vi\.(?:spyOn|mock|fn|useFakeTimers)|fireEvent\.(?:click|change|submit))\b|\brender\s*\(\s*<[A-Z][A-Za-z0-9_]*\b/, ['vitest', 'exhaustive-e2e-qa', 'verification', 'e2e'], 1 << 14],
  ['ast-webgl-glsl-shader', /\b(?:gl_Position|gl_FragColor|gl_FragCoord)\b|\bprecision\s+(?:highp|mediump|lowp)\s+float\b|\buniform\s+(?:sampler2D|mat[34]|vec[234])\b/, ['shader', 'webgl', 'threejs', 'canvas-webgpu-3d-guard'], 1 << 11],
  ['ast-firebase-firestore-rules', /\brules_version\s*=\s*['"]2['"]|\bservice\s+cloud\.firestore\b|\bmatch\s+\/databases\/\{database\}\/documents\b|\ballow\s+(?:read|write|create|update|delete)(?:\s*,\s*(?:read|write|create|update|delete))*\s*:\s*if\s+request\.auth\b/, ['firebase', 'firestore', 'offline-pwa-firebase-sync', 'security'], 0],
  ['ast-sqlite-wasm-pragma', /\bPRAGMA\s+(?:journal_mode\s*=\s*WAL|synchronous\s*=|busy_timeout|wal_checkpoint)\b|\bsqlite3_vfs\b|\bopfs-sahpool\b/i, ['sqlite', 'opfs', 'toonstudio-opfs-sqlite-durability', 'durability'], 1 << 13],
  ['ast-graphql-gql-schema', /\b(?:type\s+(?:Query|Mutation|Subscription)\s*\{|extend\s+type\s+(?:Query|Mutation)\b|@(?:Resolver|Query|Mutation|ResolveField)\s*\()|\bgql`[\s\S]{0,160}\b(?:query|mutation|fragment)\b/, ['graphql', 'api-and-interface-design', 'firebase-data-connect-basics', 'schema'], 0],
  ['ast-dockerfile-container', /(?:^|\n)\s*FROM\s+[a-z0-9._/-]+(?::[a-z0-9._-]+)?(?:\s+AS\s+[a-zA-Z0-9_-]+)?\s*(?:\r?\n|$)[\s\S]{0,360}\b(?:WORKDIR|COPY\s+--from=|ENTRYPOINT|HEALTHCHECK|EXPOSE)\b/, ['docker', 'devcontainer-setup', 'deployment-and-ops', 'deployments-cicd'], 0],
  ['ast-tailwind-v4-css', /@import\s+["']tailwindcss["']|@theme\s+(?:inline\s+)?\{[\s\S]{0,240}--(?:color|font|spacing|radius)-|@utility\s+[a-z0-9-]+\s*\{/, ['tailwind', 'oklch', 'editor-chrome-design', 'hallmark-taste-anti-slop'], 1 << 12],
  ['ast-k6-perf-loadtest', /\bk6\/(?:http|metrics|execution|ws)\b|\bhttp\.batch\s*\(|\bvus:\s*\d+\b[\s\S]{0,140}\bduration:\s*['"]\d+[smh]['"]/, ['benchmark', 'perf', 'regress', 'gates'], 0],
  ['ast-tanstack-query-cache', /\b(?:useQuery|useSuspenseQuery|useInfiniteQuery)\s*\(\s*\{\s*queryKey:|\buseMutation\s*\(\s*\{\s*mutationFn:|\bqueryClient\.(?:invalidateQueries|setQueryData)\s*\(/, ['tanstack', 'query', 'cache', 'optimistic'], 1 << 12],
  ['ast-prisma-schema-dsl', /\bdatasource\s+db\s*\{[\s\S]{0,120}\bprovider\s*=|\bgenerator\s+client\s*\{|\bmodel\s+[A-Z][A-Za-z0-9_]*\s*\{[\s\S]{0,220}@(?:id|default|relation)\b/, ['prisma', 'client', 'cli', 'orm'], 0],
  ['ast-yara-malware-rule', /\brule\s+[A-Za-z_][A-Za-z0-9_]{2,}\s*\{\s*(?:meta:|strings:)[\s\S]{0,260}\bcondition:\s*/, ['yara', 'rule', 'author', 'binary'], 0],
  ['ast-airflow-dag-pipeline', /\bwith\s+DAG\s*\(\s*['"][A-Za-z0-9_.-]+['"]|@dag\s*\([^)]*schedule|\b(?:PythonOperator|BashOperator)\s*\(\s*task_id\s*=/, ['airflow', 'dag', 'author', 'python'], 1 << 16],
  ['ast-semgrep-sast-rule', /\brules:\s*\r?\n\s*-\s*id:\s*[A-Za-z0-9_.-]+[\s\S]{0,320}\b(?:pattern(?:-either|-inside|-not|-regex)?|patterns|metavariable-(?:regex|pattern)|mode:\s*taint)\s*:/, ['semgrep', 'rule', 'creator', 'vulnerability'], 0],
  ['ast-opentelemetry-span-trace', /\btrace\.getTracer\s*\(|\btracer\.startActiveSpan\s*\(|\bSpanStatusCode\.(?:ERROR|OK)\b|\bnew\s+(?:OTLPTraceExporter|NodeSDK|BatchSpanProcessor)\s*\(/, ['agent', 'sdk', 'otel', 'telemetry'], 0],
  ['ast-stripe-webhook-payment', /\bstripe\.webhooks\.constructEvent\s*\(|\bstripe\.(?:paymentIntents|checkout\.sessions|subscriptions)\.(?:create|retrieve|update)\s*\(|\b['"](?:checkout\.session\.completed|payment_intent\.succeeded|invoice\.payment_failed)['"]/, ['stripe', 'payment', 'webhook', 'best'], 0],
  ['ast-turborepo-monorepo-json', /"(?:tasks|pipeline)"\s*:\s*\{[\s\S]{0,260}"dependsOn"\s*:\s*\[\s*"\^build"|"turbo\.build\/schema\.json"/, ['turborepo', 'monorepo', 'turbopack', 'workspace'], 0],
  ['ast-mcp-jsonrpc-server', /\bnew\s+(?:McpServer|StdioServerTransport)\s*\(|\b(?:ListToolsRequestSchema|CallToolRequestSchema)\b|@modelcontextprotocol\/sdk/, ['agent', 'sdk', 'mcp', 'auth'], 0],
  ['ast-bigquery-sql-dbt', /\bPARTITION\s+BY\s+(?:DATE|TIMESTAMP_TRUNC)\s*\(|\bCLUSTER\s+BY\b[\s\S]{0,120}\b(?:FROM|SELECT|WHERE)\b|\bSAFE_CAST\s*\([^)]+\s+AS\s+|\{\{\s*config\(\s*materialized\s*=\s*['"]incremental['"]/i, ['bigquery', 'optimization', 'dataform', 'dbt'], 0],
  ['ast-d3-data-viz-scale', /\bd3\.(?:scaleLinear|scaleBand|scaleTime|forceSimulation|select|selectAll|arc|line)\s*\(/, ['d3', 'data', 'visualization', 'chart'], 0],
  ['ast-design-tokens-w3c', /"\$type"\s*:\s*"(?:color|dimension|typography|fontFamily|shadow|cubicBezier)"[\s\S]{0,140}"\$value"\s*:|\bfigma\.connect\s*\(/, ['token', 'integration', 'analyzer', 'figma', 'design'], 0],
  ['ast-tanstack-router-virtual', /\b(?:createFileRoute|createRootRoute|createLazyFileRoute)\s*\(|\b(?:useVirtualizer|useWindowVirtualizer|useReactTable)\s*\(\s*\{/, ['tanstack', 'router', 'routing', 'table', 'virtual'], 1 << 12],
  ['ast-gsap-scrolltrigger-tl', /\bgsap\.(?:timeline|registerPlugin|context|matchMedia)\s*\(|\bScrollTrigger\.create\s*\(|\buseGSAP\s*\(/, ['gsap', 'scrolltrigger', 'timeline', 'greensock'], 1 << 12],
  ['ast-pixijs-2d-stage', /\bnew\s+PIXI\.Application\b|\bPIXI\.(?:Container|Sprite|Graphics|Assets)\b|\bapp\.ticker\.add\s*\(/, ['pixijs', '2d', 'canvas', 'shader'], 1 << 11],
  ['ast-r3f-effect-composer', /<(?:EffectComposer|Bloom|DepthOfField|SSAO)\b|\buseThree\s*\(\s*(?:\(|\))|@react-three\/postprocessing|\bshaderMaterial\s*\(/, ['r3f', 'postprocessing', 'threejs', 'shaders'], 1 << 15],
  ['ast-swiftui-observable-glass', /@(?:Observable|StateObject|EnvironmentObject|Bindable)\b|\bNavigationStack\s*\{|\.(?:glassEffect|matchedGeometryEffect)\s*\(/, ['swiftui', 'liquid', 'glass', 'patterns', 'refactor'], 0],
  ['ast-rive-lottie-state-machine', /\buseRive\s*\(\s*\{|\buseStateMachineInput\s*\(|\blottie\.(?:loadAnimation|play)\s*\(|<RiveComponent\b/, ['rive', 'lottie', 'signature', 'motion', 'animations'], 0],
  ['ast-upstash-ratelimit-qstash', /\bnew\s+Ratelimit\s*\(\s*\{|\bRatelimit\.(?:slidingWindow|fixedWindow|tokenBucket)\s*\(|\bnew\s+QStash\b|\bqstash\.publishJSON\s*\(/, ['upstash', 'ratelimit', 'qstash', 'queues'], 0],
  ['ast-durable-object-yjs-collab', /\bDurableObjectState\b|\b(?:state|ctx)\.blockConcurrencyWhile\s*\(|\bctx\.storage\.sql\.exec\s*\(|\bnew\s+(?:Y\.Doc|WebsocketProvider|IndexeddbPersistence)\s*\(/, ['durable', 'objects', 'yjs', 'crdt', 'collab'], 0],
  ['ast-chrome-extension-mv3', /"manifest_version"\s*:\s*3\b|\bchrome\.(?:runtime|tabs|storage|scripting|action|declarativeNetRequest)\.(?:onMessage|sendMessage|executeScript|onInstalled|local|sync)\b/, ['chrome', 'extensions', 'manifest', 'browser'], 0],
  ['ast-fuzzing-harness-target', /\bfuzz_target!\s*\(\s*\||\bLLVMFuzzerTestOneInput\s*\(|#\[derive\([^)]*\bArbitrary\b/, ['cargo', 'fuzz', 'libfuzzer', 'fuzzing'], 1 << 10],
  ['ast-deepgram-voice-stt-tts', /\bdeepgram\.(?:listen|speak|manage)\.(?:prerecorded|live|v\d)\b|\bLiveTranscriptionEvents\.(?:Transcript|Open|Close)\b|\bcreateClient\s*\([^)]*DEEPGRAM/i, ['deepgram', 'speech', 'listen', 'voice'], 0],
  ['ast-jetpack-compose-preview', /@Preview\s*(?:\([^)]*\))?\s*@Composable\b|@Composable\b[\s\S]{0,140}\bremember\s*\{\s*mutableStateOf\s*\(|\bandroid\s+preview\s+render\b/, ['compose', 'preview', 'jetpack', 'android'], 0],
  ['ast-algorand-pyteal-smart-contract', /\bTxn\.(?:rekey_to|close_remainder_to|asset_close_to|type_enum|group_index)\b|\bGlobal\.(?:zero_address|group_size)\b|#pragma\s+version\s+\d+[\s\S]{0,160}\btxn\s+(?:RekeyTo|CloseRemainderTo|Fee|TypeEnum)\b/, ['algorand', 'pyteal', 'teal', 'rekey'], 0],
  ['ast-rdkit-cheminformatics-mol', /\bChem\.(?:MolFromSmiles|MolToSmiles|MolFromSmarts|SanitizeMol)\s*\(|\b(?:Descriptors\.(?:MolLogP|TPSA|MolWt)|AllChem\.GetMorganFingerprintAsBitVect|FilterCatalogParams\.FilterCatalogs\.PAINS)\b/, ['cheminformatics', 'rdkit', 'smiles', 'admet'], 1 << 16],
  ['ast-visual-screenshot-diff-oracle', /\btoHaveScreenshot\s*\([^)]*\b(?:maxDiffPixelRatio|maxDiffPixels|threshold)\b|\bpixelmatch\s*\(|\bodiff\.(?:compare|compareBuffers)\b|\bcompareScreenshots\s*\(/, ['visual', 'diff', 'oracle', 'screenshot'], 1 << 14],
  ['ast-cvss-v4-vector-string', /\bCVSS:4\.0\/AV:[NALP]\/AC:[LH]\/AT:[NP]\/PR:[NLH]\/UI:[NPA]\b|\bCVSS:3\.[01]\/AV:[NALP]\/AC:[LH]\/PR:[NLH]\/UI:[NR]\/S:[UC]\b/, ['cvss', 'scoring', 'vector', 'severity'], 0],
  ['ast-solana-anchor-program', /#\[(?:program|derive\(Accounts\))\]|#\[account\s*\([^)]*\b(?:init|mut|seeds|bump|has_one|constraint)\b|\b(?:invoke_signed|Pubkey::find_program_address)\s*\(/, ['solana', 'anchor', 'cpi', 'pda'], 1 << 10],
  ['ast-cairo-starknet-contract', /#\[starknet::(?:contract|interface)\]|#\[storage\]\s*struct\s+Storage\b|\bfelt252\b[\s\S]{0,120}\bContractState\b|\bget_caller_address\s*\(\s*\)/, ['cairo', 'starknet', 'felt252', 'vulnerability'], 0],
  ['ast-scanpy-scrna-anndata', /\bsc\.(?:pp|tl|pl)\.(?:calculate_qc_metrics|filter_cells|filter_genes|highly_variable_genes|pca|umap|leiden)\s*\(|\bad\.read_h5ad\s*\(|\bpct_counts_mt\b/, ['single', 'cell', 'rna', 'scanpy', 'h5ad', 'qc'], 1 << 16],
  ['ast-property-based-proptest', /\bfc\.assert\s*\(\s*fc\.(?:property|asyncProperty)\s*\(|\bproptest!\s*\{|@given\s*\(\s*st\.[a-z_]+\s*\(/, ['property', 'based', 'testing', 'hypothesis', 'proptest'], 0],
  ['ast-cosmos-sdk-keeper-msg', /\bsdk\.UnwrapSDKContext\s*\(|\bkeeper\.Keeper\b[\s\S]{0,120}\bsdk\.Context\b|\bcosmwasm_std::(?:DepsMut|Env|MessageInfo|Response)\b|#\[\s*entry_point\s*\][\s\S]{0,140}\bDepsMut\b/, ['cosmos-vulnerability-scanner', 'cosmos', 'cosmwasm', 'ibc', 'consensus'], 0],
  ['ast-substrate-frame-pallet', /#\[frame_support::pallet\]|#\[pallet::(?:call|weight|storage|config|event|error|hooks)\b|\bensure_(?:signed|root|none)\s*\(|\bDispatchResult(?:WithPostInfo)?\b/, ['substrate-vulnerability-scanner', 'substrate', 'polkadot', 'pallets', 'frame'], 1 << 10],
  ['ast-ton-func-jetton-contract', /\brecv_internal\s*\(\s*int\b|\bbegin_cell\s*\(\s*\)\s*\.(?:store_uint|store_coins|store_slice)\b|\bsend_raw_message\s*\(|\bimpure\s+inline\b|#include\s+["']stdlib\.fc["']/, ['ton-vulnerability-scanner', 'ton', 'func', 'jetton', 'gas'], 0],
  ['ast-react-view-transition-api', /<ViewTransition\b|\bunstable_ViewTransition\b|\baddTransitionType\s*\(|\bdocument\.startViewTransition\s*\(|::view-transition-(?:old|new|group|image-pair)\s*\(/, ['vercel-react-view-transitions', 'view', 'transition', 'transitions', 'animations'], 1 << 12],
  ['ast-vercel-ai-sdk-stream', /\b(?:streamText|generateText|streamObject|generateObject)\s*\(\s*\{|\buseChat\s*\(\s*\{[\s\S]{0,140}\b(?:api|transport|maxSteps|onFinish)\b|\bconvertToModelMessages\s*\(|\bcreateUIMessageStream\s*\(/, ['ai_sdk', 'vercel_ai', 'embeddings', 'reranking', 'sdk'], 0],
  ['ast-bigquery-gql-property-graph', /\bGRAPH_TABLE\s*\(\s*[A-Za-z0-9_.`]+\s+MATCH\b|\bGRAPH_EXPAND\s*\(|\bMATCH\s*\([A-Za-z0-9_:]+\)\s*-\s*\[[A-Za-z0-9_:*+{,}.-]*\]\s*->\s*\([A-Za-z0-9_:]+\)[\s\S]{0,120}\bCOLUMNS\s*\(/i, ['bigquery-graph-query', 'bigquery', 'gql', 'property', 'semantic'], 0],
  ['ast-expo-modules-swift-kotlin-dsl', /\bModuleDefinition\s*\{\s*Name\s*\(\s*["'][A-Za-z0-9_.-]+["']\s*\)|\brequireNativeViewManager\s*\(|\brequireNativeModule\s*<|\bAsyncFunction\s*\(\s*["'][A-Za-z0-9_]+["']\s*\)\s*\{/, ['expo-module', 'expo', 'modules', 'native', 'autolinking'], 0],
  ['ast-molstar-pdb-mmcif-structure', /\bscience_biomolecular_structure_viewer_mcp\b|\bdata_[A-Za-z0-9_]+\s*\r?\nloop_\s*\r?\n_atom_site\.|(?:^|\n)ATOM\s+\d+\s+[A-Z0-9]{1,4}\s+[A-Z]{3}\s+[A-Z]\s+\d+|\bMol\*\b[\s\S]{0,80}\b(?:\.mmcif|\.cif|\.pdb|highlighted\s+residues)\b/, ['biomolecular-structure-viewer', 'biomolecular', 'mol', 'mmcif', 'residues'], 0],
  ['ast-tanstack-db-live-collection', /\bcreateCollection\s*\(\s*queryCollectionOptions\s*\(|\buseLiveQuery\s*\(\s*\(\s*q\s*\)\s*=>|@tanstack\/(?:react-db|db|query-db-collection)\b|\bcreateOptimisticAction\s*\(/, ['tanstack-db', 'tanstack', 'collections', 'live', 'optimistic'], 1 << 12],
  ['ast-tanstack-start-server-fn', /\bcreateServerFn\s*\(\s*(?:\{\s*method:\s*['"](?:GET|POST)['"]\s*\})?\s*\)\s*\.(?:validator|inputValidator|handler)\b|@tanstack\/react-start\b|\bcreateStartHandler\s*\(\s*\{[\s\S]{0,120}\bdefaultStreamHandler\b/, ['tanstack-start', 'tanstack', 'vinxi', 'nitro', 'ssr'], 1 << 12],
  ['ast-bigquery-bigframes-df', /\bimport\s+bigframes\.pandas\s+as\s+bpd\b|\bbpd\.(?:read_gbq|read_gbq_table|read_gbq_query|DataFrame)\s*\(|\bbigframes\.(?:ml|bigquery|option_context)\b/, ['bigquery-bigframes', 'bigframes', 'bigquery', 'dataframe'], 1 << 16],
  ['ast-firebase-ai-logic-gemini', /\bnew\s+(?:GoogleAIBackend|VertexAIBackend)\s*\(|\bgetAI\s*\(\s*[A-Za-z0-9_]+[\s\S]{0,80}\b(?:GoogleAIBackend|VertexAIBackend)\b|\bgetGenerativeModel\s*\(\s*ai\s*,|from\s+['"]firebase\/ai['"]/, ['firebase-ai-logic-basics', 'firebase', 'gemini', 'multimodal'], 0],
  ['ast-tanstack-form-field-validator', /@tanstack\/(?:react-form|zod-form-adapter|valibot-form-adapter)\b|<form\.Field\b[\s\S]{0,140}\bvalidators=|\buseForm\s*\(\s*\{[\s\S]{0,180}\b(?:onSubmitInvalid|validators)\s*:/, ['tanstack-form', 'tanstack', 'validators', 'headless', 'valibot'], 1 << 12],
  ['ast-tanstack-pacer-rate-control', /@tanstack\/(?:react-)?pacer\b|\bnew\s+(?:Debouncer|Throttler|RateLimiter|AsyncQueuer|Batcher)\s*\(|\b(?:useDebouncedCallback|useDebouncedValue|useThrottledCallback|useRateLimitedCallback|useQueuedValue)\s*\([\s\S]{0,120}\b(?:maxWait|leading|trailing)\s*:/, ['tanstack-pacer', 'pacer', 'debouncer', 'throttler', 'queuer'], 1 << 12],
  ['ast-atheris-python-fuzzer', /\batheris\.(?:Setup|Fuzz|FuzzedDataProvider|instrument_imports|instrument_all)\b|\bwith\s+atheris\.instrument_imports\s*\(\s*\):/, ['atheris', 'fuzzeddataprovider', 'instrument_imports', 'libfuzzer', 'fuzzing'], 1 << 16],
  ['ast-turnstile-siteverify-widget', /\bcf-turnstile(?:-response)?\b|\/turnstile\/v0\/(?:api\.js|siteverify)\b|\bturnstile\.(?:render|reset|getResponse|remove)\s*\(/, ['turnstile-spin', 'turnstile', 'siteverify', 'cf-turnstile', 'cloudflare'], 0],
  ['ast-sonner-toast-promise', /from\s+['"]sonner['"]|<Toaster\b[^>]*(?:richColors|closeButton|position=|visibleToasts=)|\btoast\.(?:promise|loading|custom|dismiss)\s*\(/, ['ask-sonner', 'sonner', 'toaster', 'toasts', 'toast'], 1 << 12],
  ['ast-prefers-reduced-motion-tier', /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)|\buseReducedMotion\s*\(\s*\)|matchMedia\s*\(\s*['"]\(\s*prefers-reduced-motion:\s*reduce\s*\)['"]\s*\)/, ['accessible-animation', 'prefers-reduced-motion', 'usereducedmotion', 'vestibular', 'wcag'], 1 << 12],
  ['ast-vercel-chat-sdk-bot', /@chat-adapter\/(?:slack|teams|discord|telegram|gchat|linear|github|state-redis|shared)\b|\bnew\s+Chat\s*\(\s*\{[\s\S]{0,160}\badapters\s*:|\bcreateSlackAdapter\s*\(|\bonDirectMessage\b[\s\S]{0,80}\bChat\b/, ['chat-sdk', 'adapters', 'ondirectmessage', 'slack', 'bots'], 0],
  ['ast-humanoid-vrma-retarget', /\bexport_scene\.vrma\b|\bvrma-create\b|\.vrma\b[\s\S]{0,120}\b(?:humanoid|retarget|BVH|MediaPipe|human_bones)\b|\bPoseLandmarker\b[\s\S]{0,120}\bworldLandmarks\b[\s\S]{0,120}\b(?:VRM|humanoid|retarget)\b/i, ['humanoid-motion-retarget', 'retarget', 'retargeting', 'vrma', 'bvh'], 1 << 15],
  ['ast-unified-git-diff', /(?:^|\n)diff --git a\/\S+ b\/\S+|(?:^|\n)@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/, [], 0],
];
// Markdown Code-Fence Language Tag Map (` ```wgsl `, ` ```sql `, ` ```rust `, ` ```mermaid `, etc.)
const FENCED_CODE_LANG_MAP = new Map([
  ['wgsl', ['wgsl', ['webgpu', 'wgsl', 'shader'], 1 << 11]],
  ['glsl', ['glsl', ['shader', 'webgl', 'threejs'], 1 << 11]],
  ['hlsl', ['hlsl', ['shader', 'webgpu'], 1 << 11]],
  ['rust', ['rust', ['rust', 'cargo', 'wasm'], 1 << 10]],
  ['rs', ['rust', ['rust', 'cargo', 'wasm'], 1 << 10]],
  ['sql', ['sql', ['postgresql', 'sql', 'migration', 'schema'], 1 << 13]],
  ['pgsql', ['sql', ['postgresql', 'sql', 'migration', 'schema'], 1 << 13]],
  ['postgresql', ['sql', ['postgresql', 'sql', 'migration', 'schema'], 1 << 13]],
  ['bigquery', ['bigquery', ['bigquery', 'optimization', 'dataform'], 0]],
  ['mermaid', ['mermaid', ['mermaid', 'c4', 'architecture', 'diagrams'], 0]],
  ['tsx', ['tsx', ['react', 'typescript', 'component'], 1 << 12]],
  ['jsx', ['jsx', ['react', 'component'], 1 << 12]],
  ['toml', ['toml', ['cargo', 'rust', 'manifest'], 1 << 10]],
  ['swift', ['swift', ['swiftui', 'swift', 'patterns'], 0]],
  ['python', ['python', ['python', 'blender'], 1 << 16]],
  ['py', ['python', ['python', 'blender'], 1 << 16]],
  ['wat', ['wat', ['wasm', 'reverse', 'binary'], 1 << 10]],
  ['graphql', ['graphql', ['graphql', 'api-and-interface-design', 'firebase-data-connect-basics', 'schema'], 0]],
  ['gql', ['graphql', ['graphql', 'api-and-interface-design', 'firebase-data-connect-basics', 'schema'], 0]],
  ['dockerfile', ['dockerfile', ['docker', 'devcontainer-setup', 'deployment-and-ops', 'deployments-cicd'], 0]],
  ['docker', ['dockerfile', ['docker', 'devcontainer-setup', 'deployment-and-ops', 'deployments-cicd'], 0]],
  ['css', ['css', ['tailwind', 'css', 'oklch'], 1 << 12]],
  ['prisma', ['prisma', ['prisma', 'client', 'cli', 'orm'], 0]],
  ['yara', ['yara', ['yara', 'rule', 'author', 'binary'], 0]],
  ['semgrep', ['semgrep', ['semgrep', 'rule', 'creator', 'vulnerability'], 0]],
  ['teal', ['teal', ['algorand', 'teal', 'pyteal', 'vulnerability'], 0]],
  ['cairo', ['cairo', ['cairo', 'starknet', 'felt252', 'vulnerability'], 0]],
  ['go', ['go', ['go', 'golang'], 0]],
  ['golang', ['go', ['go', 'golang'], 0]],
  ['func', ['func', ['ton-vulnerability-scanner', 'ton', 'func', 'jetton'], 0]],
  ['diff', ['diff', [], 0]],
  ['patch', ['diff', [], 0]],
]);
// Technology identifiers recognized inside unified git diff `-` removed lines to infer migration-off negations
const DIFF_REMOVED_TECH_SIGNATURES = [
  ['prisma', /(?:@prisma\/client|\bPrismaClient\b|\bprisma\.)/i],
  ['firebase', /(?:firebase\/(?:app|firestore|auth)|@firebase\/|\bfirestore\b)/i],
  ['framer', /(?:framer-motion|\bmotion\/react\b|<motion\.|\bAnimatePresence\b)/i],
  ['gsap', /(?:\bgsap\.(?:to|from|timeline)\b|from\s+['"]gsap['"])/i],
  ['threejs', /(?:from\s+['"]three['"]|@react-three\/fiber|\bTHREE\.[A-Z])/],
  ['blender', /(?:\bbpy\.(?:ops|context|data)\b|\bbmesh\.)/],
  ['yjs', /(?:from\s+['"]yjs['"]|\bnew\s+Y\.Doc\b)/],
  ['redux', /(?:@reduxjs\/toolkit|\bcreateSlice\s*\(|from\s+['"]react-redux['"])/],
];
// Completed Markdown checklist / CI passing test domain signatures excluded from active Top-K unless also present in pending/failing tasks
const CHECKLIST_COMPLETED_TECH_SIGNATURES = [
  ['drizzle', /(?:\bdrizzle\b|드리즐|드리쥴)/i],
  ['postgres', /(?:\bpostgres(?:ql)?\b|포스트그레스|수파베이스|\bsupabase\b)/i],
  ['prisma', /(?:\bprisma\b|프리즈마)/i],
  ['firebase', /(?:\bfirebase\b|\bfirestore\b|파이어베이스)/i],
  ['playwright', /(?:\bplaywright\b|플레이라이트|플래이라이트|ㅍㄹㅇㄹㅇㅌ)/i],
  ['blender', /(?:\bblender\b|블렌더|\bvrm\b)/i],
  ['webgpu', /(?:\bwebgpu\b|\bwgsl\b|웹지피유)/i],
  ['docker', /(?:\bdocker\b|도커)/i],
  ['framer', /(?:\bframer\b|프레이머)/i],
  ['typography', /(?:\btypography\b|\bpretendard\b|타이포그래피|타이포|프리텐다드)/i],
  ['unslop', /(?:\bunslop\b|슬롭|바이브코딩)/i],
  ['humanize', /(?:\bhumanize\b|윤문|번역투)/i],
  ['grammar', /(?:\bgrammar\b|맞춤법|마춤법|교열)/i],
  ['psst', /(?:\bpsst\b|사업계획서|예창패|예비창업)/i],
  ['opfs', /(?:\bopfs\b|오피에프에스)/i],
];
// 1-to-1 Semantic Concept Lattice + Korean Phonetic Tech-Loanword Transliterations
const KO_CONCEPT_MAP = (
  '툰스튜디오:toonstudio,webtoon|웹툰:webtoon,toonstudio,lettering,comic|브러시:brush,brushes,2d_brush,stroke,pigment,vello,skia|' +
  '캔버스:canvas,2d,konva,skia|웹어셈블리:wasm,webassembly,wasm64,simd|컴퓨트:compute,workgroup|셰이더:shader,shaders,wgsl,tsl,fragment|' +
  '툰셰이더:npr,toon,shader,cel,vrm|렌더링:rendering,render,pipeline|랜더링:rendering,render,pipeline|파이프라인:pipeline,rendering,architecture|' +
  '바인딩:binding,bindings,wgsl,webgpu,uniform|병목:bottleneck,performance,optimization,latency|메모리:memory,layout,leak,arena|누수:leak,leaks,memory,debugging|' +
  '레이아웃:layout,memory,ui,grid|시프트:cls,layout,typography,subset|' +
  '리타겟팅:retarget,rigging,vrm,humanoid,animation|스트로크:stroke,strokes,brush,2d_brush|멀티탭:multi_tab,sync,crdt,opfs|' +
  '대시보드:dashboard,ui,cards,analytics|간격:spacing,layout,unslop,padding|색감:color,palette,oklch,unslop|튜닝:optimization,performance,query,index|' +
  '데이터베이스:database,postgres,sql,schema|디비:database,postgres,sql,schema|db:database,postgres,sql,schema|' +
  '영속성:durability,persistence,recovery,checkpoint|내구성:durability,persistence,recovery|' +
  '저장소:storage,opfs,sqlite,persistence|백업:backup,multicloud,recovery|예약:booking,copilot,pass|' +
  '동기화:sync,synchronization,realtime|협업:collab,collaboration,yjs,crdt,multi|오프라인:offline,pwa,cache|' +
  '경합:race,concurrency,sync,crdt|데드락:deadlock,concurrency,sqlite,opfs|불일치:mismatch,hydration,ssr,react|' +
  '워커:workers,worker,cloudflare|매니페스트:manifest,cargo,plugin|' +
  '예비창업패키지:psst,예비,창업패키지,grant,grants,startup|창업패키지:psst,창업패키지,grant,grants,startup|' +
  '사업계획서:business,business_plan,plan,advancement,psst,pitch|재무모델:financial,modeling,ltv,cac,bep,runway|창업:startup,grant,founder,ir|' +
  '윤문:humanize,humanizer,natural,prose|번역투:humanize,translation|기계적:mechanical,parallel,humanize|' +
  '린트:lint,ko_text_lint,vale,kiwi|금지어:lint,vale,ko_text_lint|점검:lint,check,verify,audit|' +
  '맞춤법:맞춤법,lint,kiwi,vale,grammar,spelling|오탈자:오탈자,맞춤법,grammar,typo,spelling,lint|띄어쓰기:spacing,kiwi,lint|교열:lint,reviewer,proofread,vale|문장:writing,sentence,reviewer|' +
  '호응:writing,reviewer,grammar|원고:writing,draft,reviewer,lint|어색한:writing,reviewer,awkward|' +
  '타이포그래피:typography,korean_typography,hangul,typeset|타이포:typography,korean_typography,hangul,typeset|자간:spacing,letter,leading,rhythm,typography|' +
  '줄바꿈:keep_all,keep,breaking,line|서브셋:subset,pyftsubset,unicode_range,dynamic|폰트:font,face,pairing,pretendard|' +
  '프리텐다드:pretendard,korean_typography,hangul|한글:hangul,korean|한국어:korean,ko,hangul|' +
  '시선:angles,angle,contrarian,perspectives|비틀:contrarian,orthogonal,remix,angles|직교:orthogonal,angles|각도:angles,angle,lens,lenses|' +
  '소재:ideas,idea,hook,story|콘텐츠:content,channel,storyboards,drafts|리믹스:remix,repurpose,fresh|멀티유즈:channel,drafts,storyboards|' +
  '스토리보드:storyboards,storyboard,cut|미팅:meeting,meetings|회의:meeting,meetings,negotiations,board|' +
  '브리핑:briefing,briefings,structured|요약:summary,briefing,overview|리팩토링:refactoring,refactor,best_practices,component|' +
  '리팩터링:refactoring,refactor,best_practices,component|리팩터:refactor,refactoring,tdd|컴포넌트:component,components,react|상태관리:state,zustand,store|디자인:design,ui,tailwind|' +
  '차트:chart,charts,canvas2d,visualization,data|데이터:data,visualization,analytics|시각화:visualization,chart,canvas2d,d3|' +
  '포트:port,ports,eaddrinuse,terminal|충돌:conflict,eaddrinuse,race|하이드레이션:hydration,nextjs,react,ssr|' +
  '바이브코딩:vibecoded,unslop,antislop,slop|슬롭:unslop,slop,antislop,bloat,entropy|클리셰:slop,bloat,entropy|' +
  '정돈:unslop,declutter,clean,fixes|단순화:simplifier,simplify,declutter,quieter,distill|어지러운:cluttered,bloat,entropy,declutter|' +
  '인지:cognitive,load,usability|접근성:accessibility,wcag,axe,a11y,ux_verification|테스트:verification,e2e,tests,test,deterministic|' +
  '쿼리:queries,query,sql|인덱스:indexes,index,sql|스키마:schema,schemas,relations|마이그레이션:migrations,migration|' +
  '패턴:patterns,pattern,best_practices|블렌더:blender|모델링:modeling,modeler,mesh,hero|머티리얼:materials,material,pbr,npr|' +
  '리깅:rigging,rig,armature,vrm|데스크톱:desktop,desktop_class|스튜디오:studio,app|툴바:tool,palettes,menu,bars,toolbar|' +
  '인스펙터:inspectors,inspector,property,rows|레이어:layer,lists,layers|패널:palettes,command,region,dense|크롬:chrome,oklch|' +
  '모션:motion,spring,tactile|물리:physics,spring|팝오버:popover,origins|드로어:drawer,sheet|마이크로:micro,tactile|인터랙션:interactions,interaction,micro_interactions|캐릭터:character,characters,avatar,vrm|뷰포트:viewport,responsive|애니메이션:animation,transitions,choreographed|프로세스:process,processes,daemon,diagnostics|' +
  '터미널:terminal,shell,zsh,repl|네이티브:native,managed,firmware|바이너리:binary,binaries,targets|' +
  '번들:packaged,bundles,bundle,agentenv|타겟:targets,target,browser|역공학:reverse,engineer,anything,decompile|' +
  '배포:release,deploy,shipping|프로덕션:production,operational|준비도:readiness,pillars,score|지표:pillars,score,maintainability,scalability|' +
  '스텁:stubbed,fake,mock|버튼:buttons,stubbed|에러:errors,silent,states,loading,empty|서비스:service,features|' +
  '완성도:completeness,gate,finish,100|전수:completeness,audit,unvalidated|감사:audit,audits,auditor,auditing|' +
  '필라테스:pilates|시퀀스:sequence,50,minute,transitions|생체역학:biomechanics,biomechanical,spinal,symmetry|' +
  '스프링:spring,apparatus|호흡:breathing,cadence|보이스:voice,instructor|큐:cue,cueing|리허설:rehearsal,teaching|' +
  '스프린트:sprint,contracts,negotiated|계약:contracts,contract|독립:independent,skeptical|평가자:evaluator,grading|' +
  '하네스:harness,relentless|루프:loop,loops,iteration|커밋:committing,commit,prs|호출:caller,upstream,downstream|' +
  '그래프:graphs,graph,dag|동시성:concurrency,race|경계:boundary,boundaries,paths|레드팀:red_team,red,team,bias|' +
  '적대적:adversarial,fresh,verifier|검증:verification,verifier,verify,defeat|요구사항:requirements,omitted,fidelity|' +
  '스펙:spec,prompt,line|컴플라이언스:compliance,stage,post_implementation|다이어그램:diagrams,diagram,mermaid,visualize|' +
  '컨테이너:container,context,deployment|클린:clean,solid|아키텍처:architecture,structure,system|' +
  '저작권:rights,c2pa,provenance,bom|권리:rights,bom,c2pa,provenance|식자:lettering,sfx,balloon,webtoon|말풍선:balloon,lettering,sfx|' +
  '보안:security,vulnerability,rls,auth|성능:performance,fps,latency|최적화:optimization,optimize,optimal|고도화:advancement,upgrade,refine|' +
  // Korean startup, creator studio & developer shorthand abbreviations
  '예창패:psst,예비,창업패키지,grant,grants,startup,business_plan|초창패:psst,초기,창업패키지,grant,startup,business_plan|' +
  '도창패:psst,도약,창업패키지,grant,startup,business_plan|청창사:psst,창업패키지,grant,startup,business_plan|' +
  '사계서:business,business_plan,plan,advancement,psst,pitch|클튜:brush,2d_brush,stroke,toonstudio,webtoon|' +
  '포샵:photoshop,layer,brush,canvas|필압:brush,2d_brush,stroke,dynamics,pigment|선화:lineart,stroke,2d_brush,inking|' +
  '채색:cel,shading,pigment,color|콘티:storyboards,storyboard,cut,webtoon|' +
  '노말:normal,normals,mesh,blender|플래키:flaky,playwright,e2e,verification|리렌더:rerender,react,zustand|리렌더링:rerender,react,zustand|' +
  '디컴파일:decompile,ghidra,reverse,binary|무중단:zero_downtime,migration,postgres,drizzle|스필:spill,register,wgsl,compute,shader|레지스터:register,wgsl,shader,simd|' +
  '타스:typescript,ts|자스:javascript,js|넥제:nextjs,next|리쿼리:tanstack,query|' +
  // Korean phonetic tech loanwords & ASCII tech shorthand
  '플레이라이트:playwright,e2e|수파베이스:supabase,postgres|슈파베이스:supabase,postgres|포스트그레스:postgres,postgresql,sql|포스그레스:postgres,postgresql,sql|드리즐:drizzle,orm|' +
  '테일윈드:tailwind,css|주스탄드:zustand,state|탠스택:tanstack,query,router,table|라우터:router,routing,routes|가상스크롤:virtual,virtualization,scroll|스크롤:scroll,scrolltrigger,virtual|파이어베이스:firebase,firestore|' +
  '클라우드플레어:cloudflare,workers|리모션:remotion,video|스리제이에스:threejs,three,webgl|바빌론:babylon,3d|' +
  '웹지피유:webgpu,wgsl|더블유지피유:wgpu,webgpu,wgsl|wgpu:webgpu,wgsl,shader,rust|벨로:vello,2d_brush,webgpu,skia|' +
  '스키아:skia,canvas,2d_brush|오피에프에스:opfs,sqlite,storage,durability|러스트:rust,cargo|' +
  '타입스크립트:typescript,ts|리액트:react,reactjs,jsx|넥스트:nextjs,next|' +
  '기드라:ghidra,reverse,decompile|지드라:ghidra,reverse|프리다:frida,rev,dynamic,reverse|세미그렙:semgrep,rule,creator,vulnerability|코드큐엘:codeql,vulnerability|' +
  '웹소켓:websocket,realtime|서비스워커:service_worker,pwa,offline|도커:docker,container|비테스트:vitest,test|' +
  '스토리북:storybook,component|머메이드:mermaid,diagram|프레이머:framer,motion|프리즈마:prisma,orm|래딕스:radix,primitives|네스트:nestjs,controller,zod|오픈에이피아이:openapi,schema,typescript|' +
  '스트라이프:stripe,payment,webhook|오픈텔레메트리:otel,telemetry,observability|센트리:sentry,telemetry|터보레포:turborepo,monorepo|' +
  '빅쿼리:bigquery,optimization,troubleshooting|데이터폼:dataform,bigquery|디비티:dbt,bigquery|에프에프엠펙:ffmpeg,hero,video,mastering|디쓰리:d3,visualization,chart|피그마:figma,design,token|디자인토큰:token,integration,analyzer,design|' +
  '샤드씨엔:shadcn,ui,tailwind,radix|버셀:vercel,functions,deploy,cli|엑스포:expo,deployment,dev,module|지삽:gsap,scrolltrigger,timeline,greensock|픽시제이에스:pixijs,2d,canvas|알쓰리에프:r3f,postprocessing,threejs|유브이:uv,managing,python,dependencies|' +
  '스위프트유아이:swiftui,liquid,glass,patterns|스위프트:swift,swiftui,ios|리퀴드:liquid,glass,swiftui|글래스:glass,liquid,swiftui|업스태시:upstash,ratelimit,qstash|큐스태시:qstash,upstash,queues|라이브:rive,lottie,signature,motion|로티:lottie,bodymovin,rive,motion|듀러블오브젝트:durable,objects,cloudflare|와이제이에스:yjs,crdt,collab|스파크:spark,gcp,troubleshooting|' +
  '크롬확장:chrome,extensions,manifest|익스텐션:extensions,chrome,manifest|퍼징:fuzz,fuzzing,libfuzzer,cargo|립퍼저:libfuzzer,fuzz,fuzzing|카고퍼즈:cargo,fuzz,fuzzing,rust|딥그램:deepgram,speech,listen,voice|안드로이드:android,emulator,performance,adb|컴포즈:compose,preview,jetpack|에이디비:adb,android,emulator|유니콘엔진:unicorn,emulate,debug,reverse|뮤테이션테스트:mutation,testing,mutants|시디엔:cdn,caching,vercel,revalidate|' +
  '알고랜드:algorand,pyteal,teal,vulnerability|파이틸:pyteal,algorand,teal|화학정보학:cheminformatics,rdkit,smiles,admet|알디킷:rdkit,cheminformatics,smiles|시각회귀:visual,diff,oracle,screenshot|픽셀디프:visual,diff,pixel,screenshot|씨브이에스에스:cvss,scoring,vector,severity|지씨에스퓨즈:google,cloud,storage,fuse|클라우드스토리지:google,cloud,storage,bucket|클라우드컴포저:gcp,composer,airflow,dag|에어플로우:airflow,dag,composer|한국어린트:ko_text_lint,vale,kiwi,lint|' +
  '솔라나:solana,anchor,cpi,pda,vulnerability|앵커프로그램:anchor,solana,cpi,pda|카이로:cairo,starknet,felt252,vulnerability|스타크넷:starknet,cairo,felt252|단일세포:single,cell,rna,scanpy,h5ad,qc|스캔파이:scanpy,scverse,single,cell,rna,h5ad|속성기반테스트:property,based,testing,proptest,hypothesis|프로프테스트:proptest,property,based,testing|제로화:zeroize,sensitive,secret,compiler|상수시간:constant,time,dudect,timecop,timing|버프스위트:burpsuite-project-parser,burpsuite,burp,proxy,parser|지엘티에프압축:threejs-asset-pipeline,gltf-transform,draco,gltfjsx,quantization|이티트레이스:ios-ettrace-performance,ettrace,ios,simulator,profile|데이터플로우:gcp-dataflow,dataflow,apache,beam,pipeline|' +
  '코스모스체인:cosmos-vulnerability-scanner,cosmos,cosmwasm,ibc,consensus|코즘와즘:cosmos-vulnerability-scanner,cosmwasm,cosmos,ibc|서브스트레이트:substrate-vulnerability-scanner,substrate,polkadot,pallets,frame|폴카닷팰릿:substrate-vulnerability-scanner,polkadot,substrate,pallets,frame|톤펀씨:ton-vulnerability-scanner,ton,func,jetton,gas|뷰트랜지션:vercel-react-view-transitions,view,transition,transitions,animations|드워프디버그:dwarf-expert,dwarf,dwarfdump,readelf,debug|파이어베이스에이피케이:firebase-apk-scanner,firebase,apk,scanner,android|빅테이블:bigtable-basics,bigtable,cbt,column,hotspotting|메시클라이:meshy-cli,meshy,cli,schema|버셀방화벽:vercel-firewall,vercel,firewall,waf,ddos|크롬엠씨피:chrome-mcp-troubleshooting,chrome,mcp,extension,troubleshooting|' +
  '버셀에이아이:ai_sdk,vercel_ai,embeddings,reranking,sdk|빅쿼리그래프:bigquery-graph-query,bigquery,gql,property,semantic|프리캐드:cli-anything-freecad,freecad,parametric,workbenches|액세스린트:accesslint-scan,accesslint,wcag,violations|깃허브클라이:gh-cli,gh,authenticated,pull|의존성감사:dependency-audit,dependencies,vulnerabilities,outdated|최대콘텐츠페인트:debug-optimize-lcp,lcp,largest,contentful,paint|쿠키디버깅:cookie-debugging,cookie,cookies,samesite,httponly|알파폴드:alphafold-database-fetch-and-analyze,alphafold,plddt,uniprot|생체분자뷰어:biomolecular-structure-viewer,biomolecular,mol,mmcif|엑스포모듈:expo-module,expo,modules,native,autolinking|' +
  '탠스택디비:tanstack-db,tanstack,collections,live,optimistic|탠스택스타트:tanstack-start,tanstack,vinxi,nitro,ssr|빅프레임즈:bigquery-bigframes,bigframes,bigquery,dataframe|파이어베이스에이아이:firebase-ai-logic-basics,firebase,gemini,multimodal|디바이스로스:webgpu-errors-device-loss,gpudevicelostinfo,device,lost,webgpu|클린바:clinvar-database,clinvar,pathogenicity,vus,genomic|임상시험디비:clinical-trials-database,clinicaltrials,trials,nct,eligibility|블렌더헤드리스:blender-headless-asset-ops,blender,headless,decimate,remesh|오픈스펙:openspec-verify-change,openspec,opsx,artifacts|엠씨피비번들:build-mcpb,mcpb,bundle,mcp|크롬데브툴즈:chrome-devtools,chrome-devtools-mcp,devtools,chrome|' +
  '탠스택폼:tanstack-form,tanstack,validators,headless|탠스택페이서:tanstack-pacer,pacer,debouncer,throttler|아테리스퍼저:atheris,fuzzeddataprovider,instrument_imports,fuzzing|턴스타일:turnstile-spin,turnstile,siteverify,cloudflare|알파게놈:alphagenome-variant-impact-score,alphagenome,avi,mutagenesis|앙상블디비:ensembl-database,ensembl,vep,transcript|켐블디비:chembl-database,chembl,ic50,bioactivity|에이에프엘퍼저:aflpp,afl,afl-clang-fast,fuzzing|하네스엠씨피스캔:harness-mcp-scan,mcp-scan,harness,claims|데이터커넥트:firebase-data-connect-basics,dataconnect,firebase,postgresql|센트리클라이:sentry,issues,events,observability|' +
  '소너토스트:ask-sonner,sonner,toaster,toasts|저모션접근성:accessible-animation,prefers-reduced-motion,usereducedmotion,vestibular|버셀챗에스디케이:chat-sdk,adapters,ondirectmessage,bots|브이알엠에이리타겟:humanoid-motion-retarget,retarget,vrma,bvh|플레이크원장:flake-ledger,flaky,ledger,nextest|리액톰경로:reactome-database,reactome,pathway,enrichment|올스온톨로지:embl-ebi-ols,ols,embl-ebi,ontology|에이아이게이트웨이:ai-gateway,byok,gateway,fallbacks|앱호스팅:firebase-app-hosting-basics,apphosting,blaze,ssr|하네스위협모델:harness-threat-model,threat-model,mcp-surface,threats|폴드시크:foldseek-structural-search,foldseek,cath,mgnify'
).split('|').map((row) => { const idx = row.indexOf(':'); return [row.slice(0, idx), row.slice(idx + 1).split(',')]; });
const FILE_CONTENT_SIGNALS = [
  [/(?:navigator\.gpu|GPUDevice|@webgpu\/types|\bwgsl\b|createComputePipeline|three\/webgpu|three\/tsl)/i, ['webgpu', 'wgsl', 'shader'], 1 << 11],
  [/(?:drizzle-orm|pgTable|sqliteTable|postgres-js|@supabase\/supabase-js)/i, ['drizzle', 'postgres', 'schema'], 1 << 13],
  [/(?:@playwright\/test|@axe-core\/playwright|AxeBuilder)/i, ['playwright', 'accessibility', 'e2e'], 1 << 14],
  [/(?:loro-crdt|LoroDoc|\byjs\b|Y\.Doc|SharedArrayBuffer)/i, ['crdt', 'sync', 'collab'], 0],
  [/(?:navigator\.storage\.getDirectory|\bopfs\b|wa-sqlite|@sqlite\.org\/sqlite-wasm)/i, ['opfs', 'sqlite', 'durability'], 1 << 13],
  [/(?:framer-motion|motion\/react|useSpring|AnimatePresence)/i, ['framer', 'motion', 'spring'], 1 << 12],
  [/(?:@radix-ui\/react-|\bcmdk\b|oklch\()/i, ['radix', 'chrome', 'oklch'], 1 << 12],
  [/(?:from\s+["']three["']|@react-three\/fiber|@pixiv\/three-vrm|GLTFLoader|VRMLoaderPlugin|HUMANOID_BONE)/i, ['threejs', 'vrm', '3d', 'rigging'], 1 << 15],
  [/(?:brushProgramIR|dynamic\s+brushes|stroke-local\s+coverage|Kubelka)/i, ['brush', 'canvas', 'stroke'], 1 << 11],
];
// 28-Domain CLI Command-Line & Official Tech-Docs URL Fingerprint Signatures [id, regex, tokens, stackMask]
const CLI_AND_URL_SIGNATURES = [
  ['cli-playwright-test', /\b(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+playwright\s+(?:test|codegen|show-report)\b|\bplaywright\s+test\s+--project=/i, ['playwright', 'playwright-ux-verification', 'e2e', 'accessibility'], 1 << 14],
  ['cli-drizzle-supabase', /\bdrizzle-kit\s+(?:generate|migrate|push|studio|check)\b|\bsupabase\s+(?:db\s+(?:push|reset|diff)|migration\s+new)\b/i, ['drizzle', 'postgres-drizzle-migrations', 'postgresql', 'migration'], 1 << 13],
  ['cli-cargo-wasm-opt', /\bcargo\s+(?:build|check|clippy|test)\b[^\n]{0,80}wasm32|\bwasm-(?:pack|opt|bindgen)\b/i, ['wasm', 'rust', 'cargo', 'wasm-agent'], 1 << 10],
  ['cli-wrangler-edge', /\bwrangler\s+(?:deploy|dev|d1|r2|kv|queues|tail)\b/i, ['cloudflare', 'workers', 'cloudflare-deploy'], 0],
  ['cli-pyftsubset-font', /\bpyftsubset\b[^\n]{0,96}(?:--unicodes|--output-file|--flavor=woff2)/i, ['korean-typography', 'typography', 'subset', 'pretendard'], 0],
  ['cli-ghidra-radare-rea', /\b(?:analyzeHeadless|ghidraRun|r2\s+-[A-Za-z]*A|radare2|objdump\s+-[dD])\b/, ['ghidra', 'reverse', 'decompile', 'rea'], 0],
  ['cli-semgrep-codeql-scan', /\bsemgrep\s+(?:scan|ci|--config[=\s]|--sarif)\b|\bcodeql\s+(?:database|query)\s+(?:create|analyze|run)\b/i, ['semgrep', 'rule', 'creator', 'codeql', 'vulnerability'], 0],
  ['cli-prisma-migrate-gen', /\b(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+prisma\s+(?:migrate|generate|db\s+push|studio|validate)\b|\bprisma\s+migrate\s+(?:dev|deploy|status|reset)\b/i, ['prisma', 'cli', 'client', 'orm'], 0],
  ['cli-docker-buildx-compose', /\bdocker\s+(?:buildx\s+build|compose\s+(?:up|down|build|config|logs))\b/i, ['docker', 'devcontainer-setup', 'deployment-and-ops', 'deployments-cicd'], 0],
  ['cli-turbo-run-prune', /\b(?:(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+)?turbo\s+(?:run\s+[A-Za-z0-9_:-]+|prune\b)(?:\s+--(?:filter|affected|dry-run|graph|cache|concurrency)\b)?/i, ['turborepo', 'monorepo', 'turbopack', 'workspace'], 0],
  ['cli-ffmpeg-video-master', /\bffmpeg\s+-i\s+\S+[^\n]{0,140}(?:-c:v|-crf|-filter_complex|-vf|-pix_fmt|-movflags)\b/i, ['ffmpeg', 'hero', 'video', 'mastering'], 0],
  ['cli-bq-dataform-dbt', /\bbq\s+(?:query|load|mk|extract|show)\b|\bdataform\s+(?:compile|run|test)\b|\bdbt\s+(?:run|test|build|compile)\b/i, ['bigquery', 'optimization', 'dataform', 'dbt'], 0],
  ['cli-vitest-coverage-run', /\b(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+vitest\s+(?:run|watch|bench|--coverage)\b|\bvitest\s+run\s+--coverage\b/i, ['vitest', 'exhaustive', 'verification', 'e2e'], 1 << 14],
  ['cli-tsc-tsgo-typecheck', /\b(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+(?:tsc|tsgo)\s+(?:--noEmit|-p\b|--build)\b/i, ['typescript', 'typecheck', 'refactoring', 'hardening'], 1 << 12],
  ['cli-shadcn-ui-add', /\b(?:npx|pnpm\s+dlx|bunx)\s+shadcn(?:@latest|-ui@latest)?\s+(?:add|init|diff)\b/i, ['shadcn', 'ui', 'tailwind', 'radix'], 1 << 12],
  ['cli-vercel-deploy-env', /\bvercel\s+(?:deploy|build|env\s+(?:pull|add|ls)|pull|promote|rollback)(?:\s+--(?:prod|prebuilt|yes))?\b/i, ['vercel', 'functions', 'deploy', 'cli'], 0],
  ['cli-uv-poetry-python', /\buv\s+(?:sync|lock|add|run|pip\s+install|venv)\b|\bpoetry\s+(?:install|lock|add|run)\b/i, ['managing', 'python', 'dependencies', 'modern'], 1 << 16],
  ['cli-eas-expo-build', /\beas\s+(?:build|submit|update|deploy)\b|\b(?:npx|bunx)\s+expo\s+(?:prebuild|run:(?:ios|android)|install)\b/i, ['expo', 'cicd', 'deployment', 'dev'], 0],
  ['cli-xcodebuild-swift-test', /\bxcodebuild\s+(?:test|build|archive)\b|\bswift\s+(?:build|test|package)\b|\bxcrun\s+(?:simctl|xctrace|leaks)\b/i, ['ios', 'memgraph', 'leaks', 'swiftpm', 'swiftui'], 0],
  ['cli-frida-dynamic-hook', /\bfrida(?:-trace|-ps|-ls-devices)?\s+-(?:U|f|n|l|p)\b|\bJava\.perform\s*\(\s*function|\bInterceptor\.attach\s*\(/, ['frida', 'rev', 'reverse', 'dynamic'], 0],
  ['cli-upstash-redis-qstash', /\b(?:npx\s+)?@?upstash\/cli\b|\bupstash\s+(?:redis|qstash|vector)\b/i, ['upstash', 'cli', 'ratelimit', 'qstash'], 0],
  ['cli-gcloud-dataproc-spark', /\bgcloud\s+(?:dataproc|dataflow)\s+(?:jobs|batches|clusters)\s+(?:submit|create|describe|list)\b|\bspark-submit\s+--(?:master|deploy-mode|executor-memory)\b/i, ['gcp', 'spark', 'troubleshooting', 'dataflow'], 0],
  ['cli-adb-perfetto-simpleperf', /\badb\s+(?:shell\s+(?:am\s+start|input|uiautomator|dumpsys\s+(?:gfxinfo|meminfo)|simpleperf)|logcat\b|exec-out\s+screencap)/i, ['android', 'emulator', 'performance', 'adb'], 0],
  ['cli-cargo-fuzz-libfuzzer', /\bcargo\s+(?:\+nightly\s+)?fuzz\s+(?:run|init|add|coverage|cmin|tmin)\b|-fsanitize=fuzzer(?:,address|,undefined)?\b/i, ['cargo', 'fuzz', 'libfuzzer', 'fuzzing'], 1 << 10],
  ['cli-fallow-deadcode-mutant', /\b(?:(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+)?fallow\s+(?:check|dead-code|dupes|health|audit|mutate)\b/i, ['fallow', 'fallow-review', 'duplication', 'circular'], 0],
  ['cli-unicorn-emulate-trace', /\b(?:uc_emu_start|UC_ARCH_(?:ARM64|X86|ARM)|Uc\s*\(\s*UC_ARCH_)\b|\bunicorn\.(?:unicorn_const|arm64_const|x86_const)\b/, ['unicorn', 'emulate', 'debug', 'reverse'], 0],
  ['cli-gcsfuse-gsutil-storage', /\bgcsfuse\s+(?:--implicit-dirs|--only-dir|--file-cache|--stat-cache-ttl|-o\b)|\bgcloud\s+storage\s+buckets\s+(?:create|update|describe|add-iam-policy-binding)\b/i, ['google', 'cloud', 'storage', 'fuse', 'bucket'], 0],
  ['cli-mewt-muton-mutation-test', /\b(?:mewt|muton)\s+(?:run|campaign|surviving|status|init|mutants)\b|\b(?:npx\s+)?stryker\s+run\b/i, ['mutation', 'testing', 'mutants', 'surviving'], 0],
  ['cli-vale-kiwi-ko-text-lint', /\bvale\s+(?:--config|--output=JSON|--minAlertLevel|sync\b)|\bko-text-lint\b|\bkiwi-lint\b/i, ['ko-text-lint', 'vale', 'kiwi', 'lint'], 0],
  ['cli-gcloud-composer-airflow', /\bgcloud\s+composer\s+environments\s+(?:run|describe|update|create|storage|list)\b/i, ['gcp', 'composer', 'airflow', 'dag', 'troubleshooting'], 1 << 16],
  ['cli-gltf-transform-draco-ktx2', /\b(?:@gltf-transform\/cli|gltf-transform)\s+(?:optimize|draco|meshopt|ktx2|webp|avif|inspect|validate|prune|quantize)\b|\b(?:npx\s+)?gltfjsx\b/i, ['threejs-asset-pipeline', 'gltf-transform', 'draco', 'gltfjsx', 'quantization'], 0],
  ['cli-dudect-valgrind-timecop', /\bvalgrind\s+--tool=memcheck[^\n]{0,80}timecop\b|\bdudect(?:_[A-Za-z0-9_]+)?\s+--(?:measurements|timeout|samples)\b|\bcargo\s+ct\b/i, ['constant-time-testing', 'dudect', 'timecop', 'valgrind', 'timing'], 0],
  ['cli-burpsuite-project-parser', /\bburp-project-parser\b|\S+\.burp\b[^\n]{0,60}--(?:search|proxy-history|site-map|findings)\b/i, ['burpsuite-project-parser', 'burpsuite', 'burp', 'proxy', 'parser'], 0],
  ['cli-ettrace-ios-simulator', /\bettrace\s+(?:record|capture|analyze|diff|symbolicate|launch)\b|--ettrace-output\b/i, ['ios-ettrace-performance', 'ettrace', 'ios', 'simulator', 'latency'], 0],
  ['cli-llvm-dwarfdump-readelf', /\b(?:llvm-)?dwarfdump\s+(?:--verify|--debug-(?:info|line|abbrev|str|ranges)|--uuid|--lookup|-a\b)|\breadelf\s+--debug-dump(?:=[A-Za-z0-9_,]+)?\b|\bobjdump\s+--dwarf(?:=[A-Za-z0-9_,]+)?\b/i, ['dwarf-expert', 'dwarf', 'dwarfdump', 'readelf', 'debug'], 0],
  ['cli-cbt-gcloud-bigtable', /\bcbt\s+(?:-project[=\s]|-instance[=\s]|createtable|createfamily|ls|lookup|read|count|setgcpolicy)\b|\bgcloud\s+bigtable\s+(?:instances|clusters|backups|app-profiles)\s+(?:create|update|describe|list|delete)\b/i, ['bigtable-basics', 'bigtable', 'cbt', 'column', 'hotspotting'], 0],
  ['cli-meshy-3d-gen-rig', /\bmeshy\s+(?:text-to-3d|image-to-3d|retexture|rig|animate|remesh|schema|login|auth|task)\b/i, ['meshy-cli', 'meshy', 'cli', 'schema'], 0],
  ['cli-vercel-firewall-waf', /\bvercel\s+firewall\s+(?:rules|ip-blocks|attack-mode|bypass|system-bypass|managed-rulesets|list|add|enable|disable)\b/i, ['vercel-firewall', 'vercel', 'firewall', 'waf', 'ddos'], 0],
  ['cli-freecad-headless-cad', /\bcli-anything-freecad\b|\bfreecadcmd\b[^\n]{0,100}(?:\.FCStd|\.step|\.iges|--json|PartDesign|TechDraw|Sketcher)\b/i, ['cli-anything-freecad', 'freecad', 'parametric', 'workbenches', 'techdraw'], 0],
  ['cli-accesslint-live-wcag', /\b@accesslint\/(?:cli|chrome|core)\b|\baccesslint(?::scan|\s+scan|\s+init|\.config\.json)\b/i, ['accesslint-scan', 'accesslint', 'wcag', 'violations', 'live'], 0],
  ['cli-gh-authenticated-workflow', /\bgh\s+(?:pr\s+(?:view|list|checks|diff|create|merge|checkout)|issue\s+(?:view|list|create)|repo\s+(?:view|clone)|api\s+\/?repos\/|run\s+(?:view|list|watch))\b/i, ['gh-cli', 'gh', 'authenticated', 'pull', 'issues'], 0],
  ['cli-dependency-vuln-audit', /\b(?:npm|pnpm|yarn)\s+audit(?:\s+--(?:json|audit-level|prod|omit))?\b|\bpip-audit(?:\s+-(?:f|--format)\s+json|\s+-r\b)?\b|\bcargo\s+audit(?:\s+--json)?\b|\bbundler-audit\b/i, ['dependency-audit', 'dependencies', 'vulnerabilities', 'outdated', 'audit'], 0],
  ['cli-blender-headless-asset-ops', /\bblender\s+(?:--background|-b)\b[^\n]{0,140}(?:--factory-startup|--python\b|-P\b)/i, ['blender-headless-asset-ops', 'blender', 'headless', 'decimate', 'remesh'], 1 << 15],
  ['cli-openspec-change-workflow', /\b(?:openspec|opsx)\s+(?:verify|validate|archive|apply|propose|status|store\s+list)\b/i, ['openspec-verify-change', 'openspec', 'opsx', 'artifacts'], 0],
  ['cli-mcpb-bundle-pack', /\bmcpb\s+(?:pack|init|validate|info|unpack|sign)\b|\S+\.mcpb\b/i, ['build-mcpb', 'mcpb', 'bundle', 'mcp'], 0],
  ['cli-chrome-devtools-mcp', /\bchrome-devtools-mcp(?:@latest)?\b/i, ['chrome-devtools', 'chrome-devtools-mcp', 'devtools', 'chrome'], 0],
  ['cli-aflpp-multicore-fuzz', /\bafl-(?:fuzz|clang-fast(?:\+\+)?|gcc-fast|cmin|tmin|showmap|whatsup|gotcpu)\b/i, ['aflpp', 'afl', 'afl-clang-fast', 'fuzzing', 'corpus'], 0],
  ['cli-harness-mcp-threat-scan', /\bharness\s+mcp-scan\b|\.mcp\/servers\.json\b[\s\S]{0,100}\.harness\/claims\.json\b/i, ['harness-mcp-scan', 'mcp-scan', 'harness', 'claims', 'servers'], 0],
  ['cli-firebase-dataconnect-sql', /\bfirebase\s+dataconnect:[A-Za-z0-9:_-]+\b|\bdataconnect\.yaml\b/i, ['firebase-data-connect-basics', 'dataconnect', 'firebase', 'postgresql'], 1 << 13],
  ['cli-sentry-observability-query', /\bsentry(?:-cli)?\s+(?:issues?|events?|releases?|projects?|auth\s+login|sourcemaps)\s+(?:list|view|describe|info|upload|explain|summarize)\b|\bSENTRY_AUTH_TOKEN\b/i, ['sentry', 'sentry-cli', 'issues', 'events', 'observability'], 0],
  ['cli-vercel-ai-gateway', /\bvercel\s+ai-gateway\s+(?:setup|models|keys|budgets|spend|endpoints|logs|inspect|--help)\b/i, ['ai-gateway', 'byok', 'gateway', 'spend', 'fallbacks'], 0],
  ['cli-firebase-apphosting', /\bfirebase(?:-tools(?:@latest)?)?\s+apphosting:[A-Za-z0-9:_-]+\b|\bapphosting\.yaml\b/i, ['firebase-app-hosting-basics', 'apphosting', 'blaze', 'firebase', 'ssr'], 0],
  ['cli-harness-threat-model', /\bharness\s+threat-model\b|\bmetaharness\s+genome\b/i, ['harness-threat-model', 'threat-model', 'mcp-surface', 'threats', 'infosec'], 0],
  ['cli-foldseek-structural-search', /\bfoldseek\s+(?:easy-search|search|createdb|convertalis|easy-cluster)\b|\bfoldseek[_-]structural[_-]search\b/i, ['foldseek-structural-search', 'foldseek', 'cath', 'mgnify', 'structurally'], 1 << 16],
  ['url-webgpu-wgsl-spec', /https?:\/\/(?:www\.)?gpuweb\.github\.io\/(?:gpuweb\/)?(?:wgsl\b)?/i, ['webgpu', 'wgsl', 'shader', 'uniformity'], 1 << 11],
  ['url-drizzle-supabase-docs', /https?:\/\/(?:orm\.drizzle\.team|supabase\.com\/docs)\b/i, ['drizzle', 'postgresql', 'supabase', 'migration'], 1 << 13],
  ['url-playwright-docs', /https?:\/\/playwright\.dev\/docs\b/i, ['playwright', 'playwright-ux-verification', 'e2e', 'accessibility'], 1 << 14],
  ['url-remotion-docs', /https?:\/\/(?:www\.)?remotion\.dev\/docs\b/i, ['remotion', 'remotion-best-practices', 'video', 'render'], 1 << 12],
  ['url-nestjs-docs', /https?:\/\/docs\.nestjs\.com\b/i, ['nestjs', 'nestjs-zod', 'nestjs-architecture', 'controller'], 0],
  ['url-mermaid-docs', /https?:\/\/mermaid\.js\.org\b/i, ['mermaid', 'mermaid-diagrams', 'c4-architecture', 'diagrams'], 0],
];
// Fast trigger guard: skips all negation/deferral/retention regexes in <0.3us when no exclusion/migration/pivot/deferral/retention cue exists
const NEGATION_FAST_GUARD_RE = /(?:말고|말아|건드리|만지지|바꾸지|변경하지|수정하지|넣지|쓰지\s*마|사용하지\s*마|빼고|빼줘|빼놓|걷어내|폐기하|덜어내|버리고|버리며|탈피하|동결하|은퇴시키|청산하|의존하지|종속되지|얽매이지|락인|비활성화|플래그|폴백|플러그|접근\s*금지|금기|우회하지|타협하지|소홀히\s*하지|허투루\s*하지|대충\s*넘기지|축소하지|간과하지|등한시하지|가볍게\s*넘기지|뒷전으로\s*미루지|열외로\s*두지|백버너로\s*밀어두지|후순위로\s*밀어내지|부차적인\s*걸로\s*취급하지|아이스박스|선셋\s*(?:브랜치|어댑터)|폐기\s*트랙|파킹해|파킹\)|다크런치|기술부채\s*백로그|목\s*바운더리|별도\s*PR|후속\s*PR|다음\s*스프린트|차기\s*스프린트|컴플라이언스\s*홀드|법무\s*홀드|카나리\s*(?:동결|프리즈)|스텁\s*처리|노옵\s*처리|빈\s*껍데기|블랙박스|버전\s*고정|현재\s*버전으로\s*고정|에어갭|망분리|레거시\s*심|호환성\s*(?:심|래퍼)|코드\s*(?:동결|프리즈)|유지보수\s*(?:전용|모드)|목업으로\s*대체|격리해|격리하|샌드박스에\s*가두|섀도우\s*모드|타\s*팀\s*(?:소관|담당)|외부\s*팀\s*(?:소관|담당)|서드파티|외부\s*벤더\s*관리|업스트림\s*관리|범위\s*(?:밖|외)|스코프|읽기\s*전용|벗어나|제외|생략|금지|대신|없이|안\s*쓰|논외|제쳐놓|신경\s*쓰지|볼\s*필요\s*없|에서\s+\S|보다(?:는)?(?=\s|[,.;)]|$)|나중에|이따가|다음에|추후에|보류하|미루고|미뤄|제쳐|건너뛰|그대로|그냥\s*(?:두|놔두)|놔두고|손대지|패스하|스킵하|(?:패스|스킵|폐기|동결|범위\s*외|비활성화|접근\s*금지|금기|격리|스텁\s*처리|노옵\s*처리|블랙박스|버전\s*고정|서드파티|에어갭\s*격리|레거시\s*심|호환성\s*래퍼|목\s*바운더리|코드\s*동결|카나리\s*동결|컴플라이언스\s*홀드|법무\s*홀드|별도\s*PR|후속\s*PR|다음\s*스프린트|차기\s*스프린트|아이스박스|선셋\s*(?:브랜치|어댑터)|파킹|다크런치|기술부채\s*백로그|유지보수\s*전용|섀도우\s*전용|타\s*팀\s*소관|외부\s*팀\s*담당)(?=\s*\))|참고만|무시(?:하|\s*\))|유지(?:하고|한\s*채)|[,;—]\s*not\s+|\(\s*(?:not|no|without|skip|ignore|excluding|freeze|code[- ]freeze|canary[- ]freeze|icebox|park|retire|disable|quarantine|stub|mock|pin|black[- ]box|no[- ]op|air[- ]gap|carve\s+out|split\s+out|ring[- ]fence|drain|cold[- ]archive)\s+|\bout\s+of\s+scope\b|\boff[- ]limits\b|\block[- ]in\b|\bread[- ]only\b|\bshadow[- ]mode\b|\bshadow[- ]only\b|\bblack[- ]box(?:ed)?\b|\bversion[- ]pinned\b|\bthird[- ]party\b|\bvendor[- ]owned\b|\bno[- ]op(?:ped)?\b|\bdry[- ]run\s+only\b|\bair[- ]gap(?:ped)?\b|\b(?:legacy|compat(?:ibility)?)[- ]shim\b|\bmock[- ]boundary\b|\bcode[- ]fr(?:eeze|ozen)\b|\bcanary[- ]fr(?:eeze|ozen)\b|\b(?:compliance|legal)[- ]hold\b|\b(?:separate|follow[- ]up)\s+pr\b|\bseparate[- ]pr\b|\bnext\s+sprint\b|\bnext[- ]sprint\b|\bicebox(?:ed)?\b|\bpark(?:ed)?\b|\bsunset[- ](?:branch|adapter)\b|\bdeprecation\s+track\b|\bdark[- ]launch(?:ed)?\b|\btech[- ]debt\s+backlog\b|\bmaintenance[- ]only\b|\bexternal[- ]team\b|\b(?:owned|managed|maintained)\s+by\s+(?:another|external|platform|infra|upstream|third[- ]party|vendor)(?:\s+team)?\b|\b(?:without|excluding|except|exclude|instead|rather|apart\s+from|aside\s+from|other\s+than|leave\s+out|no\s+need|bother\s+with|stay\s+away|steer\s+clear|replace|migrate|migrating|migration|transition|transitioning|switch|switching|move|moving|port|porting|drop|ditch|avoid|remove|deprecate|deprecating|phase\s+out|phasing\s+out|sunset|sunsetting|rip\s+out|ripping\s+out|retire|retiring|decommission|decommissioning|freeze|freezing|kill[- ]switch|gate\s+off|turn\s+off|disable|disabled|unplug|hands\s+off|quarantine|quarantined|stub|stubbed|mock|mocked|pin|pinned|lock|locked|wrap|wrapping|isolate|isolating|put|putting|place|placing|carve|carving|split|splitting|bump|bumping|push|pushing|send|sending|deprioritize|afterthought|sideline|back[- ]burner|water\s+down|shortchange|gloss\s+over|skimp\s+on|compromise|cut\s+corners|treat|treating|prefer|favor|choose|pick|over|skip|defer|postpone|delay|shelve|hold\s+off|put\s+off|keep|leave|run|running|pass\s+on|ignore|disregard|strangler[- ]fig|tombstone|tombstoned|tombstoning|dead[- ]path|dead\s+code\s+path|synthetic[- ]canary(?:-only)?|ring[- ]fenc(?:e|ed|ing)|traffic[- ]drained|drain(?:ing)?\s+traffic|drain\s+focus|zero[- ]traffic|cold[- ]archiv(?:e|ed|ing)|archive[- ]only|non[- ]blocking|relegate|optional|prune|pruning|restrict|restricting)\b|스트랭글러|툼스톤|데드\s*패스|죽은\s*(?:코드\s*)?경로|합성\s*카나리|링펜스|트래픽\s*드레인|제로\s*트래픽|콜드\s*아카이브|아카이브\s*전용|비차단\s*항목으로\s*치부하지|선택\s*사항으로\s*치부하지|출시\s*이후로\s*미뤄두지)/i;
// Query-level negative & contrastive replacement patterns (supports 1-to-3 token Korean noun-phrase scope before negation predicates)
const QUERY_NEGATION_PATTERNS = [
  /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s+){0,2}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|을|를|이|가)?\s*(?:(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*말(?:고|아줘|아|며)?\s*,?|(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*마(?:세요|요)?\s*,?|(?:건드리|만지|바꾸|변경하|수정하)지\s*않는\s*선에서\s*,?|안\s*쓰(?:고|며)\s*,?|하지\s*말(?:고|아줘|아|며)?\s*,?|말고(?!삐|리)\s*,?|제외하(?:고|여|줘)?\s*,?|빼(?:고|줘|서)\s*,?|걷어내(?:고|서|며)\s*,?|폐기하(?:고|며)\s*,?|덜어내(?:고|서|며)\s*,?|버리(?:고|며)\s*,?|탈피하(?:고|여|며)\s*,?|동결하(?:고|여|며)\s*,?|은퇴시키(?:고|며)\s*,?|청산하(?:고|며)\s*,?|생략하(?:고|여|줘)?\s*,?|금지(?![어칙])\s*,?|없이(?=\s|[,.;)]|$)\s*,?|대신(?:에)?(?=\s|[,.;)]|$)\s*,?|보다(?:는)?(?=\s|[,.;)]|$)\s*,?)/g,
  /\b(?:without|excluding|except|exclude|instead\s+of|rather\s+than|apart\s+from|aside\s+from|other\s+than)\s+([a-z0-9_.-]{2,22})(?:\s+(?:or|and)\s+([a-z0-9_.-]{2,22}))?\b/gi,
];
// Defect/symptom nouns where "<domain> <symptom> 없이" or "without <domain> <symptom>" expresses a POSITIVE quality goal, not skill exclusion
const SYMPTOM_DEFECT_NOUNS = new Set(
  'leak leaks 누수 spill spills 스필 shift shifts 시프트 drift 드리프트 race races 경합 충돌 deadlock deadlocks 데드락 bottleneck bottlenecks 병목 glitch glitches 글리치 flaky flake flakes 플래키 mismatch mismatches 불일치 overflow 오버플로우 regression regressions 회귀 corruption 깨짐 손상 유실 bloat 비대화 starvation contention thrashing stutter tearing 프리징 블로킹 깜빡임 렉 버그 크래시 타임아웃 드랍'.split(' ')
);
const NON_NEGATED_NOUNS = new Set(
  'jank lag downtime loss allocation allocations gc source reload errors error friction flicker cls blocking mocks mock stubs stub shim shims wrapper wrappers dependencies dependency legacy old current existing previous local remote server client code data state implementation coding facts numbers meaning behavior compatibility interface api 손실 오류 에러 중단 끊김 지연 할당 누락 빠짐 의존성 기존 예전 레거시 구버전 현재 수동 로컬 서버 구현 코딩 사실 수치 의미 격식 동작 호환성 인터페이스 심 래퍼'.split(' ')
);
const NEG_CLAUSE_RE = /(?:do\s+not\s+(?:use|trigger|apply)|don't\s+use|not\s+(?:intended\s+)?for|skip\s+(?:it\s+)?for|never\s+use|윤문은\s*하지\s*않는다|탐지기가\s*아니다|대신하지\s*않는다|확대\s*적용하지\s*않는다)[^.\n;!]*/gi;
const HEADING_RE = /^#{1,3}\s+(.+)$/gm;
const RAW_WORD_RE = /[A-Za-z0-9][A-Za-z0-9_+./:-]{1,42}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,36}/g;
module.exports = {
  GEMINI_USER_SKILLS,
  GEMINI_VIRTUAL_CATALOG,
  BRAND_NAMESPACES,
  GENERIC_BRAND_META_RE,
  BIT_GENERIC_BRAND_META,
  BIT_PHASE_SHIFT,
  BIT_PHASE_TAGGED,
  ALL_BRAND_MASK,
  STACK_RULES,
  FILE_EXT_SIGNALS,
  FILE_CONTENT_SIGNALS,
  DIAGNOSTIC_SIGNATURES,
  CODE_AST_SIGNATURES,
  CLI_AND_URL_SIGNATURES,
  FENCED_CODE_LANG_MAP,
  DIFF_REMOVED_TECH_SIGNATURES,
  CHECKLIST_COMPLETED_TECH_SIGNATURES,
  MODIFIER_ANCHORS,
  STOP_WORDS,
  KO_SUFFIXES,
  KO_PARTICLES_AFTER_ASCII_RE,
  TOPIC_CONTAINER_NOUNS,
  KO_CONCEPT_MAP,
  NEGATION_FAST_GUARD_RE,
  QUERY_NEGATION_PATTERNS,
  SYMPTOM_DEFECT_NOUNS,
  NON_NEGATED_NOUNS,
  NEG_CLAUSE_RE,
  HEADING_RE,
  RAW_WORD_RE,
};

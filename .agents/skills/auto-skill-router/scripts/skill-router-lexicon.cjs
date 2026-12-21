'use strict';
/**
 * skill-router-lexicon.cjs: Cross-lingual KO<->EN concept lattice, phonetic tech-loanword decoder,
 * 9-domain runtime stacktrace & 19-domain code/manifest/diff/contract ASTs + Markdown code-fence map,
 * brand/stack/phase bitmasks, defect-prevention polarity lexicon, negation grammar, and virtual user:* catalog.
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
  [/\.(?:spec|test)\.[cm]?[jt]sx?$/i, ['playwright', 'e2e', 'verification']],
  [/\.(?:tsx|jsx)$/i, ['react', 'component', 'ui']],
  [/\.(?:sql)$/i, ['sql', 'postgres', 'migration']],
  [/drizzle/i, ['drizzle', 'schema', 'migration']],
  [/\.(?:blend|vrm|glb|gltf)$/i, ['blender', '3d', 'vrm']],
  [/\.py$/i, ['python']],
];
const MODIFIER_ANCHORS = new Set(
  '고도화 최적화 개선 설계 구현 분석 추가 작성 구축 적용 정리 확인 체크 점검 진단 검토 극한 다듬기 다듬어 다듬어줘 다듬고 깔끔하게 깔끔히 해결 수정 잡아줘 가볍게 빠르게 줄이기 막기 방지 예방 보정 재사용 엔진 시스템 모듈 그룹 패치 리뷰 검수 upgrade optimize improve design build add create analyze polish fix prevent reuse review'.split(' ')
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
// 9-Domain Runtime Stacktrace, Compiler Error Code & Diagnostic Telemetry Signatures [id, regex, tokens, stackMask]
const DIAGNOSTIC_SIGNATURES = [
  ['terminal-port-fs', /\b(?:EADDRINUSE|ECONNREFUSED|EACCES|EPERM|ENOENT|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|command\s+not\s+found|address\s+already\s+in\s+use)\b|포트\s*충돌/i, ['terminal', 'eaddrinuse', 'process', 'ports'], 0],
  ['wgsl-webgpu-validation', /\b(?:GPUValidationError|GPUOutOfMemoryError|GPUDeviceLostInfo|createComputePipeline|workgroup\s+uniformity)\b|\bWGSL\b.*\b(?:Tint|compilation|failed|error)\b/i, ['webgpu', 'wgsl', 'shader', 'uniformity'], 1 << 11],
  ['postgres-drizzle-sqlstate', /\b(?:PostgresError|drizzle-kit|42P01|42703|23505|23503|42501)\b|relation\s+["'][^"']+["']\s+does\s+not\s+exist|row-level\s+security\s+policy/i, ['postgres', 'drizzle', 'schema', 'migration'], 1 << 13],
  ['playwright-axe-a11y', /\b(?:locator\.(?:click|fill|waitFor)|Target\s+closed|axe-core|AxeBuilder|color-contrast)\b|\bTimeoutError\b.*\b(?:locator|page|expect)\b/i, ['playwright', 'accessibility', 'wcag', 'axe'], 1 << 14],
  ['react-hydration-hooks', /\b(?:Hydration\s+failed|server\s+rendered\s+HTML|Too\s+many\s+re-renders|Invalid\s+hook\s+call|Minified\s+React\s+error)\b/i, ['hydration', 'mismatch', 'ssr', 'debugging'], 1 << 12],
  ['rust-borrow-wasm', /\berror\[E0(?:382|499|502|505|507|597)\]|cannot\s+borrow\s+.+\s+as\s+mutable|RuntimeError:\s+unreachable\b/i, ['rust', 'cargo', 'wasm'], 1 << 10],
  ['sqlite-opfs-storage', /\b(?:QuotaExceededError|SQLITE_BUSY|SQLITE_CORRUPT|SQLITE_LOCKED|SyncAccessHandle)\b|database\s+is\s+locked/i, ['opfs', 'sqlite', 'durability', 'storage'], 1 << 13],
  ['typescript-type-check', /\berror\s+TS(?:2322|2345|2339|2304|2305|2551|2769|7006|7053)\b|is\s+not\s+assignable\s+to\s+(?:parameter\s+of\s+)?type\b/i, ['typescript', 'typecheck', 'refactoring', 'react'], 1 << 12],
  ['v8-oom-memory-leak', /\b(?:JavaScript\s+heap\s+out\s+of\s+memory|Reached\s+heap\s+limit|Allocation\s+failed|ENOMEM)\b/i, ['memory', 'leak', 'debugging', 'performance'], 0],
];
// 19-Domain Raw Code-Snippet, Manifest, App-Router, CI, Diagram, Contract & Unified Diff AST Signatures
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
  ['mermaid', ['mermaid', ['mermaid', 'c4', 'architecture', 'diagrams'], 0]],
  ['tsx', ['tsx', ['react', 'typescript', 'component'], 1 << 12]],
  ['jsx', ['jsx', ['react', 'component'], 1 << 12]],
  ['toml', ['toml', ['cargo', 'rust', 'manifest'], 1 << 10]],
  ['python', ['python', ['python', 'blender'], 1 << 16]],
  ['py', ['python', ['python', 'blender'], 1 << 16]],
  ['wat', ['wat', ['wasm', 'reverse', 'binary'], 1 << 10]],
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
  '맞춤법:lint,kiwi,vale,grammar,spelling|띄어쓰기:spacing,kiwi,lint|교열:lint,reviewer,proofread,vale|문장:writing,sentence,reviewer|' +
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
  '테일윈드:tailwind,css|주스탄드:zustand,state|탠스택:tanstack,query|파이어베이스:firebase,firestore|' +
  '클라우드플레어:cloudflare,workers|리모션:remotion,video|스리제이에스:threejs,three,webgl|바빌론:babylon,3d|' +
  '웹지피유:webgpu,wgsl|더블유지피유:wgpu,webgpu,wgsl|wgpu:webgpu,wgsl,shader,rust|벨로:vello,2d_brush,webgpu,skia|' +
  '스키아:skia,canvas,2d_brush|오피에프에스:opfs,sqlite,storage,durability|러스트:rust,cargo|' +
  '타입스크립트:typescript,ts|리액트:react,reactjs,jsx|넥스트:nextjs,next|' +
  '기드라:ghidra,reverse,decompile|지드라:ghidra,reverse|프리다:frida,dynamic|세미그렙:semgrep,sast|' +
  '웹소켓:websocket,realtime|서비스워커:service_worker,pwa,offline|도커:docker,container|비테스트:vitest,test|' +
  '스토리북:storybook,component|머메이드:mermaid,diagram|프레이머:framer,motion|래딕스:radix,primitives|네스트:nestjs,controller,zod|오픈에이피아이:openapi,schema,typescript'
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
// 12-Domain CLI Command-Line & Official Tech-Docs URL Fingerprint Signatures [id, regex, tokens, stackMask]
const CLI_AND_URL_SIGNATURES = [
  ['cli-playwright-test', /\b(?:npx|pnpm(?:\s+exec)?|yarn|bunx)\s+playwright\s+(?:test|codegen|show-report)\b|\bplaywright\s+test\s+--project=/i, ['playwright', 'playwright-ux-verification', 'e2e', 'accessibility'], 1 << 14],
  ['cli-drizzle-supabase', /\bdrizzle-kit\s+(?:generate|migrate|push|studio|check)\b|\bsupabase\s+(?:db\s+(?:push|reset|diff)|migration\s+new)\b/i, ['drizzle', 'postgres-drizzle-migrations', 'postgresql', 'migration'], 1 << 13],
  ['cli-cargo-wasm-opt', /\bcargo\s+(?:build|check|clippy|test)\b[^\n]{0,80}wasm32|\bwasm-(?:pack|opt|bindgen)\b/i, ['wasm', 'rust', 'cargo', 'wasm-agent'], 1 << 10],
  ['cli-wrangler-edge', /\bwrangler\s+(?:deploy|dev|d1|r2|kv|queues|tail)\b/i, ['cloudflare', 'workers', 'cloudflare-deploy'], 0],
  ['cli-pyftsubset-font', /\bpyftsubset\b[^\n]{0,96}(?:--unicodes|--output-file|--flavor=woff2)/i, ['korean-typography', 'typography', 'subset', 'pretendard'], 0],
  ['cli-ghidra-radare-rea', /\b(?:analyzeHeadless|ghidraRun|r2\s+-[A-Za-z]*A|radare2|objdump\s+-[dD])\b/, ['ghidra', 'reverse', 'decompile', 'rea'], 0],
  ['url-webgpu-wgsl-spec', /https?:\/\/(?:www\.)?gpuweb\.github\.io\/(?:gpuweb\/)?(?:wgsl\b)?/i, ['webgpu', 'wgsl', 'shader', 'uniformity'], 1 << 11],
  ['url-drizzle-supabase-docs', /https?:\/\/(?:orm\.drizzle\.team|supabase\.com\/docs)\b/i, ['drizzle', 'postgresql', 'supabase', 'migration'], 1 << 13],
  ['url-playwright-docs', /https?:\/\/playwright\.dev\/docs\b/i, ['playwright', 'playwright-ux-verification', 'e2e', 'accessibility'], 1 << 14],
  ['url-remotion-docs', /https?:\/\/(?:www\.)?remotion\.dev\/docs\b/i, ['remotion', 'remotion-best-practices', 'video', 'render'], 1 << 12],
  ['url-nestjs-docs', /https?:\/\/docs\.nestjs\.com\b/i, ['nestjs', 'nestjs-zod', 'nestjs-architecture', 'controller'], 0],
  ['url-mermaid-docs', /https?:\/\/mermaid\.js\.org\b/i, ['mermaid', 'mermaid-diagrams', 'c4-architecture', 'diagrams'], 0],
];
// Fast trigger guard: skips all negation/deferral/retention regexes in <0.3us when no exclusion/migration/pivot/deferral/retention cue exists
const NEGATION_FAST_GUARD_RE = /(?:말고|말아|건드리|만지지|바꾸지|변경하지|수정하지|넣지|쓰지\s*마|사용하지\s*마|빼고|빼줘|제외|생략|금지|대신|없이|안\s*쓰|에서\s+\S|보다(?:는)?(?=\s|$)|나중에|이따가|다음에|추후에|보류하|미루고|미뤄|제쳐|건너뛰|그대로|그냥\s*(?:두|놔두)|놔두고|손대지|패스하|스킵하|유지(?:하고|한\s*채)|\b(?:without|excluding|except|exclude|instead|rather|replace|migrate|migrating|migration|switch|switching|move|moving|port|porting|drop|ditch|avoid|remove|skip|defer|postpone|delay|shelve|hold\s+off|put\s+off|keep|leave|pass\s+on)\b)/i;
// Query-level negative & contrastive replacement patterns (supports 1-to-3 token Korean noun-phrase scope before negation predicates)
const QUERY_NEGATION_PATTERNS = [
  /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s+){0,2}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|을|를|이|가)?\s*(?:(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*말(?:고|아줘|아|며)?|(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*마(?:세요|요)?|안\s*쓰(?:고|며)|하지\s*말(?:고|아줘|아|며)?|말고(?!삐|리)|제외하(?:고|여|줘)?|빼(?:고|줘|서)|생략하(?:고|여|줘)?|금지(?![어칙])|없이(?=\s|$)|대신(?:에)?(?=\s|$)|보다(?:는)?(?=\s|$))/g,
  /\b(?:without|excluding|except|exclude|instead\s+of|rather\s+than)\s+([a-z0-9_.-]{2,22})(?:\s+(?:or|and)\s+([a-z0-9_.-]{2,22}))?\b/gi,
];
// Defect/symptom nouns where "<domain> <symptom> 없이" or "without <domain> <symptom>" expresses a POSITIVE quality goal, not skill exclusion
const SYMPTOM_DEFECT_NOUNS = new Set(
  'leak leaks 누수 spill spills 스필 shift shifts 시프트 drift 드리프트 race races 경합 충돌 deadlock deadlocks 데드락 bottleneck bottlenecks 병목 glitch glitches 글리치 flaky flake flakes 플래키 mismatch mismatches 불일치 overflow 오버플로우 regression regressions 회귀 corruption 깨짐 손상 유실 bloat 비대화 starvation contention thrashing stutter tearing 프리징 블로킹 깜빡임 렉 버그 크래시 타임아웃 드랍'.split(' ')
);
const NON_NEGATED_NOUNS = new Set(
  'jank lag downtime loss allocation allocations gc source reload errors error friction flicker cls blocking mocks mock stubs stub dependencies dependency legacy old current existing previous local remote server client code data state implementation coding facts numbers meaning behavior compatibility interface api 손실 오류 에러 중단 끊김 지연 할당 누락 빠짐 의존성 기존 예전 레거시 구버전 현재 수동 로컬 서버 구현 코딩 사실 수치 의미 격식 동작 호환성 인터페이스'.split(' ')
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

'use strict';
/**
 * skill-router-eval.cjs: 224-Case Deterministic Adversarial & Chaos Evaluation Suite for SKR4+ v4.7.0.
 * Covers 32 adversarial categories including Multi-Turn Elliptical Session Continuity (priorQuery),
 * Submodular Already-Loaded Skill Deduplication (alreadyLoadedSkills), 19-Domain Code/Infra/Diagram/Contract ASTs,
 * Markdown Code-Fence Language Decoding, Unified Git Diff (+/-) Polarity, Defect-Prevention Polarity Guards,
 * Phase-Lock Intent Steering, Subagent Parallel Work-Packets, and Chained Multi-Ticket Batch Routing.
 */
const ADVERSARIAL_224 = [
  // 1..24: Golden-24 Cross-Lingual, Multi-Facet MMR, Brand Isolation & Noise Abstention
  { id: 'G01', cat: 'ko-graphics', q: '브러시를 웹어셈블리랑 WebGPU 컴퓨트 셰이더로 극한까지 고도화해줘', expectAny: ['webgpu-wgsl-compute-shaders', 'toonstudio-2d-brush-canvas-engine'] },
  { id: 'G02', cat: 'ko-durability', q: '툰스튜디오 OPFS SQLite 영속성 내구성이랑 멀티클라우드 백업 복구 설계', expectAny: ['toonstudio-opfs-sqlite-durability', 'offline-pwa-firebase-sync'] },
  { id: 'G03', cat: 'ko-psst-grant', q: '예비창업패키지 사업계획서 PSST 양식이랑 TAM SAM SOM 재무모델 고도화해줘', expectAny: ['business-plan-advancement', 'korean-startup-grants', 'business-plan-psst'] },
  { id: 'G04', cat: 'ko-humanize', q: 'AI가 쓴 한국어 사업계획서 번역투랑 기계적인 문장 사람처럼 자연스럽게 윤문해줘', expectAny: ['humanize-korean'] },
  { id: 'G05', cat: 'ko-lint-boundary', q: '한국어 원고 맞춤법 띄어쓰기랑 어색한 문장 호응 교열 린트 돌려줘', expectAny: ['ko-text-lint', 'korean-writing-reviewer'], forbidTop1: ['humanize-korean'] },
  { id: 'G06', cat: 'ko-typography', q: '한글 프리텐다드 타이포그래피 자간 줄바꿈 keep-all 이랑 다이나믹 서브셋 폰트 최적화', expectAny: ['korean-typography'] },
  { id: 'G07', cat: 'ko-fresh-ideas', q: '기존 기획서를 다른 시선으로 비틀어서 직교하는 콘텐츠 소재 5개랑 스토리보드 추출해줘', expectAny: ['generate-fresh-ideas'] },
  { id: 'G08', cat: 'ko-meeting-prep', q: '내일 투자자 미팅 들어가기 전에 회의 브리핑 요약이랑 내가 챙겨야 할 약속 정리해줘', expectAny: ['meeting-briefing'] },
  { id: 'G09', cat: 'mmr-3facet-fe', q: 'React 컴포넌트 리팩토링하고 바이브코딩 AI 티 나는 UI 정돈하고 Playwright 접근성 테스트 추가해줘', expectAllInTop3: [['react-best-practices'], ['unslop', 'antislop', 'ui-ux-simplifier'], ['playwright-ux-verification']] },
  { id: 'G10', cat: 'ko-ui-simplify', q: '복잡하고 어지러운 대시보드 화면 인지 부하 줄이고 직관적으로 단순화해줘', expectAny: ['ui-simplifier', 'distill', 'unslop'] },
  { id: 'G11', cat: 'mmr-db-offline', q: 'Supabase PostgreSQL 쿼리 인덱스 최적화랑 Drizzle ORM 스키마 그리고 오프라인 PWA 동기화 설계', expectAllInTop3: [['supabase-postgres-best-practices', 'drizzle-orm-patterns'], ['offline-pwa-firebase-sync']] },
  { id: 'G12', cat: 'ko-blender-vrm', q: '블렌더 VRM 캐릭터 모델링 리깅이랑 NPR 툰 셰이더 머티리얼 최적화', expectAny: ['vrm-avatar-authoring', 'blender-modeler', 'blender-materials', 'blender-modeling', 'biomech-anatomical-rig-modeling'] },
  { id: 'G13', cat: 'ko-editor-chrome', q: '데스크톱 스튜디오 툴바 인스펙터 레이어 패널 OKLCH 크롬 디자인해줘', expectAny: ['editor-chrome-design'] },
  { id: 'G14', cat: 'ko-motion-spring', q: 'Framer Motion 스프링 물리 기반 팝오버 드로어 마이크로 인터랙션 애니메이션 구현', expectAny: ['motion-micro-interactions'] },
  { id: 'G15', cat: 'ko-dc-mcp', q: 'Desktop Commander MCP로 백그라운드 프로세스 진단하고 영구 파이썬 REPL 터미널 제어해줘', expectAny: ['desktop-commander'] },
  { id: 'G16', cat: 'ko-rea-ghidra', q: '네이티브 바이너리랑 Electron 번들 Ghidra REA로 역공학해서 클린룸 분석해줘', expectAny: ['rea', 'reverse-engineer-anything'] },
  { id: 'G17', cat: 'ko-prod-ready', q: '배포 전에 보안 성능 유지보수 확장성 5대 지표로 프로덕션 준비도 점수 매겨줘', expectAny: ['production-readiness-check'] },
  { id: 'G18', cat: 'ko-completeness', q: '스텁 버튼이나 가짜 목 데이터 숨은 에러 상태 없는지 서비스 완성도 100% 전수 감사해줘', expectAny: ['service-completeness-gate'] },
  { id: 'G19', cat: 'ko-pilates', q: '필라테스 50분 생체역학 시퀀스 스프링 호흡 보이스 큐 리허설 고도화해줘', expectAny: ['pilates-spring-breathing-cadence', 'pilates-voice-cue-rehearsal-engine', 'pilates-sequence-biomechanics'] },
  { id: 'G20', cat: 'ko-gan-harness', q: '스프린트 계약 기반으로 독립 평가자 GAN 루프 돌려서 기능 구현하고 검증해줘', expectAny: ['gan-generator-evaluator', 'relentless-quality-harness'] },
  { id: 'G21', cat: 'ko-redteam-diff', q: '커밋 전에 git diff 전체랑 상하류 호출 그래프 동시성 경계 조건 레드팀 적대적 검증해줘', expectAny: ['adversarial-fresh-verifier'] },
  { id: 'G22', cat: 'ko-spec-audit', q: '구현 끝난 작업 요구사항 한 줄도 빠짐없이 스펙 컴플라이언스 2단계 감사해줘', expectAny: ['spec-compliance-auditor'] },
  { id: 'G23', cat: 'ko-c4-arch', q: '신규 서비스 PRD 기술 스펙이랑 C4 Mermaid 컨테이너 다이어그램 클린 아키텍처 설계', expectAny: ['c4-architecture', 'clean-architecture', 'architecture-patterns'] },
  { id: 'G24', cat: 'noise-abstain-1', q: '오늘 저녁 메뉴로 김치찌개 먹을까 삼겹살 구워 먹을까 배고프다', expectEmpty: true },
  // 25..30: Severe ASCII Typos & Adjacent Transpositions
  { id: 'T25', cat: 'typo-playwright', q: 'playwirght wcag accessibilty ux verificaton tests', expectAny: ['playwright-ux-verification'] },
  { id: 'T26', cat: 'typo-postgres-drizzle', q: 'posgresql drizle schema indexes optimization', expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'T27', cat: 'typo-blender', q: 'blneder 3d character riging and materails', expectAny: ['blender-materials', 'blender-modeling', 'blender-modeler', 'scenario-blender-expert', 'r3f-materials'] },
  { id: 'T28', cat: 'typo-typography', q: 'pretendard hangul typograpy dynamic font subseting', expectAny: ['korean-typography'] },
  { id: 'T29', cat: 'typo-webgpu', q: 'webgup threejs compute shdaer rendering pipeline', expectAny: ['webgpu-core-pipeline-architecture', 'webgpu-threejs-tsl', 'webgpu-wgsl-compute-shaders'] },
  { id: 'T30', cat: 'typo-zustand-tailwind', q: 'zutsand v5 state store and tailwnid design system', expectAny: ['zustand-v5-patterns', 'tailwind-design-system', 'tailwind-4-docs'] },
  // 31..38: Bidirectional 2-Beolsik Hangul <-> QWERTY IME Toggle Mistypes
  { id: 'I31', cat: 'ime-ko2en-webgpu', q: 'ㅈ듀헤ㅕ 컴퓨트 셰이더 파이프라인 최적화해줘', expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-impl-performance', 'webgpu-core-pipeline-architecture'] },
  { id: 'I32', cat: 'ime-ko2en-playwright', q: 'ㅔㅣ묮갸홋 모바일 뷰포트 접근성 테스트 검증', expectAny: ['playwright-ux-verification'] },
  { id: 'I33', cat: 'ime-ko2en-blender', q: 'ㅠㅣ둥ㄷㄱ VRM 캐릭터 리깅 머티리얼 최적화', expectAny: ['vrm-avatar-authoring', 'blender-modeler', 'blender-materials', 'blender-modeling'] },
  { id: 'I34', cat: 'ime-ko2en-drizzle', q: '수파베이스 ㅇ갘킻 스키마 마이그레이션 설계', expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'I35', cat: 'ime-ko2en-react-zustand', q: 'ㄱㄷㅁㅊㅅ 켠ㅅ뭉 상태관리 컴포넌트 리팩토링', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'react-best-practices', 'zustand-v5-patterns'] },
  { id: 'I36', cat: 'ime-en2ko-psst', q: '예비창업패키지 tkdjqrPghlrtj PSST 재무모델 고도화', expectAny: ['business-plan-advancement', 'korean-startup-grants', 'business-plan-psst'] },
  { id: 'I37', cat: 'ime-en2ko-brush', q: '툰스튜디오 qmfjtl WebGPU 컴퓨트 셰이더 최적화', expectAny: ['toonstudio-2d-brush-canvas-engine', 'webgpu-wgsl-compute-shaders'] },
  { id: 'I38', cat: 'ime-en2ko-negation', q: '한국어 원고 dbsans 말고 akwcnaqjq 오탈자 점검해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'], forbidAnyInTop3: ['humanize-korean', 'humanizer'] },
  // 39..44: Korean Phonetic Tech-Loanword Transliterations
  { id: 'L39', cat: 'loan-supabase-drizzle', q: '수파베이스 포스트그레스 인덱스 튜닝이랑 드리즐 ORM 연결', expectAny: ['supabase-postgres-best-practices', 'drizzle-orm-patterns'] },
  { id: 'L40', cat: 'loan-playwright', q: '플레이라이트 모바일 뷰포트랑 접근성 자동화 테스트 작성', expectAny: ['playwright-ux-verification'] },
  { id: 'L41', cat: 'loan-ghidra-frida', q: '기드라랑 프리다로 바이너리 역공학 정적 동적 분석', expectAny: ['ghidra-reverse', 'rev-frida', 'reverse-engineer-anything'] },
  { id: 'L42', cat: 'loan-framer-radix', q: '프레이머 모션 스프링 물리랑 팝오버 마이크로 인터랙션 다듬기', expectAny: ['motion-micro-interactions'] },
  { id: 'L43', cat: 'loan-zustand-tailwind', q: '리액트 타입스크립트 주스탄드 상태관리랑 테일윈드 컴포넌트 리팩토링', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'react-best-practices', 'zustand-v5-patterns'] },
  { id: 'L44', cat: 'loan-remotion-video', q: '리모션 제품 프로모션 영상 시네마 자막 렌더링 구성', expectAny: ['remotion-product-promo-cinema', 'remotion-best-practices', 'remotion-captions', 'remotion-render'] },
  // 45..50: Zero-Space Unspaced Korean Agglutinative Tech Compounds
  { id: 'C45', cat: 'compound-db-orm', q: '수파베이스포스트그레스드리즐스키마마이그레이션해줘', expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'C46', cat: 'compound-playwright-a11y', q: '플레이라이트뷰포트접근성테스트작성해줘', expectAny: ['playwright-ux-verification'] },
  { id: 'C47', cat: 'compound-webgpu-shader', q: '웹지피유컴퓨트셰이더렌더링최적화해줘', expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-impl-performance', 'webgpu-core-pipeline-architecture'] },
  { id: 'C48', cat: 'compound-psst-humanize', q: '사업계획서번역투기계적문장윤문해줘', expectAny: ['humanize-korean'] },
  { id: 'C49', cat: 'compound-studio-chrome', q: '데스크톱스튜디오툴바인스펙터레이어패널크롬설계해줘', expectAny: ['editor-chrome-design'] },
  { id: 'C50', cat: 'compound-3facet-mmr', q: '리액트컴포넌트리팩토링바이브코딩슬롭정돈플레이라이트접근성테스트', expectAllInTop3: [['react-best-practices'], ['unslop', 'antislop'], ['playwright-ux-verification']] },
  // 51..56: Explicit Query-Level Negation Gate
  { id: 'N51', cat: 'neg-no-humanize', q: '한국어 문서 윤문하지 말고 맞춤법 금지어 린트만 점검해줘', expectAny: ['ko-text-lint', 'korean-writing-reviewer'], forbidAnyInTop3: ['humanize-korean', 'humanizer'] },
  { id: 'N52', cat: 'neg-prisma-to-drizzle', q: 'PostgreSQL 데이터베이스 스키마 설계 Prisma 말고 Drizzle ORM으로 구성해줘', expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'] },
  { id: 'N53', cat: 'neg-without-animations', q: 'refactor React TypeScript component architecture without animations or framer', expectAny: ['refactoring-patterns', 'react-best-practices'], forbidAnyInTop3: ['animated-component-libraries', 'motion-micro-interactions', 'framer-motion-animator'] },
  { id: 'N54', cat: 'neg-paired-ko', q: '한국어 원고 윤문이나 번역은 하지 말고 국립국어원 맞춤법 오탈자 점검해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'], forbidAnyInTop3: ['humanize-korean', 'korean-translation-polisher'] },
  { id: 'N55', cat: 'neg-canvas2d-no-threejs', q: 'Three.js 제외하고 순수 Canvas2D 데이터 시각화 차트 구현해줘', expectAny: ['canvas2d-data-visualization', 'data-visualization'], forbidAnyInTop3: ['threejs-data-visualization'] },
  { id: 'N56', cat: 'neg-supabase-no-firebase', q: '파이어베이스 빼고 수파베이스 포스트그레스 RLS 보안 정책 최적화', expectAny: ['supabase-postgres-best-practices', 'supabase-best-practices'], forbidAnyInTop3: ['firebase-firestore', 'firestore-rules-creation', 'firebase-security-rules-auditor'] },
  // 57..64: Virtual Gemini Cloud Catalog, Active-File / Branch Disambiguation & Noise Abstention Guards
  { id: 'V57', cat: 'virtual-energy-triage', q: '지금 너무 번아웃 오고 피곤한데 마감 과부하 걸린 할 일 에너지 기반으로 우선순위 정해줘', opts: { gemini: true }, expectAny: ['focus-my-energy'] },
  { id: 'V58', cat: 'virtual-voice-card', q: '내 평소 말투 학습해서 6차원 보이스 카드로 회의 사전 공유 메모 초안 작성해줘', opts: { gemini: true }, expectAny: ['match-my-writing-style'] },
  { id: 'V59', cat: 'virtual-perspectives', q: '아키텍처 의사결정 딜레마 5인 자문단 투표랑 반전 임계치 도출해줘', opts: { gemini: true }, expectAny: ['get-more-perspectives'] },
  { id: 'V60', cat: 'virtual-terminal-err', q: 'EADDRINUSE address already in use 포트 충돌 프로세스 dc-mcp로 진단해줘', opts: { gemini: true }, expectAny: ['desktop-commander-terminal', 'desktop-commander'] },
  { id: 'F61', cat: 'files-wgsl-disambig', q: '렌더링 파이프라인 성능 병목 점검 및 최적화', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio', files: 'src/gpu/brush.wgsl' }, expectAny: ['webgpu-impl-performance', 'webgpu-wgsl-compute-shaders'] },
  { id: 'F62', cat: 'files-sql-disambig', q: '쿼리 슬로우 병목 점검 및 마이그레이션 설계', opts: { files: 'drizzle/0004_idx.sql,src/db/drizzle.config.ts' }, expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices', 'sql-queries', 'database-migration-guide'] },
  { id: 'F63', cat: 'brand-cross-guard', q: '툰스튜디오 OPFS SQLite 저장소 영속성 복구', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio' }, expectAny: ['toonstudio-opfs-sqlite-durability'], forbidAnyInTop3: ['pilates-offline-backup-multicloud-ops', 'pilates-audit'] },
  { id: 'F64', cat: 'cwd-files-noise-guard', q: '주말에 점심 메뉴로 돈까스 먹을까 라멘 먹을까 고민된다', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio', files: 'src/gpu/brush.wgsl,crates/core/lib.rs' }, expectEmpty: true },
  // 65..72: Technical Acronym Exact-Case Boost & Chaos Keyboard-Smash Abstention Guards
  { id: 'A65', cat: 'acronym-wasm64-wgsl', q: 'WASM64 WGSL Kubelka-Munk zero-allocation brush data plane verification', opts: { gemini: true }, expectAny: ['extreme-performance-quality-swarm', 'toonstudio-domain-suite', 'webgpu-wgsl-compute-shaders'] },
  { id: 'A66', cat: 'acronym-opfs-crdt-hlc', q: 'OPFS SQLite WASM durability and Loro HLC CRDT multi-tab sync', opts: { gemini: true }, expectAny: ['toonstudio-domain-suite', 'offline-pwa-firebase-sync', 'toonstudio-opfs-sqlite-durability'] },
  { id: 'A67', cat: 'acronym-rls-drizzle', q: 'PostgreSQL Drizzle ORM zero-downtime migration with Supabase RLS policies', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'supabase-postgres-best-practices', 'drizzle-orm-patterns'] },
  { id: 'A68', cat: 'acronym-vrm-ktx2-gltf', q: 'VRM GLTF KTX2 Meshopt 3D character shader and asset optimization', opts: { gemini: true }, expectAny: ['blender-3d-vrm-modeling', 'vrm-avatar-authoring', 'canvas-webgpu-3d-guard'] },
  { id: 'A69', cat: 'acronym-oklch-radix', q: 'OKLCH Radix 4px density studio toolbar and property inspector chrome', expectAny: ['editor-chrome-design'] },
  { id: 'A70', cat: 'acronym-mtpe-polisher', q: '영문 기술 문서 번역투 한국어 어순 교정 및 MTPE 후편집', opts: { gemini: true }, expectAny: ['korean-translation-polisher', 'humanize-korean'] },
  { id: 'A71', cat: 'acronym-graphrag-dag', q: 'HLC causal event log CoW worktree DAG and GraphRAG loop engineering', opts: { gemini: true }, expectAny: ['loop-graph-engineer'] },
  { id: 'A72', cat: 'chaos-jamo-smash-abstain', q: 'ㅋㅋㅋㅋㅎㅎㅎㅎ ㅠㅠㅠㅠ qqqqzzzzxxxx 오늘 야식으로 치킨 먹을까 피자 먹을까 배고프다', expectEmpty: true },
  // 73..82: Sub-Syllable Korean Atomic Jamo Typos, Orthographic Variants & Jamo-Negation Clauses
  { id: 'K73', cat: 'jamo-typo-psst', q: '예비창업패키지 사엽계획서 재무모댈 고도화해줘', expectAny: ['business-plan-psst', 'business-plan-advancement', 'korean-startup-grants'] },
  { id: 'K74', cat: 'jamo-typo-brush-shader', q: '웹지피우 컴퓨트 쉐이더랑 브러쉬 렌더링 파이프라인 최적화', expectAny: ['toonstudio-2d-brush-canvas-engine', 'webgpu-wgsl-compute-shaders', 'webgpu-impl-performance'] },
  { id: 'K75', cat: 'jamo-typo-typography', q: '한글 프리탠다드 타이포그레피 다이나믹 서브셋 최적화', expectAny: ['korean-typography'] },
  { id: 'K76', cat: 'jamo-typo-playwright', q: '플래이라이트 모바일 뷰포트 접근성 자동화 테스트', expectAny: ['playwright-ux-verification'] },
  { id: 'K77', cat: 'jamo-typo-supabase-drizzle', q: '수파배이스 포스트그래스 드리쥴 스키마 마이그레이션', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'supabase-postgres-best-practices', 'drizzle-orm-patterns'] },
  { id: 'K78', cat: 'jamo-typo-grammar', q: '한국어 공문서 마춤법 띄어스기 오탈자 교열해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'] },
  { id: 'K79', cat: 'jamo-typo-pilates', q: '필라태스 50분 시퀀스 호흡 보이스 큐 리허설 점검', opts: { gemini: true }, expectAny: ['pilates-flow-domain-suite', 'pilates-spring-breathing-cadence', 'pilates-voice-cue-rehearsal-engine'] },
  { id: 'K80', cat: 'jamo-typo-negation', q: '한국어 사엽계획서 마춤법 말고 사람처럼 자연스럽게 윤문해줘', opts: { gemini: true }, expectAny: ['humanize-korean', 'humanize', 'humanizer-ko'], forbidAnyInTop3: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'] },
  { id: 'K81', cat: 'jamo-typo-animation', q: '프레이머 모션 스프링 팝오버 에니메이션 인터랙션 다듬기', expectAny: ['motion-micro-interactions'] },
  { id: 'K82', cat: 'jamo-typo-noise-guard', q: '오늘 점심에 떡뽂이랑 순대 튀김 먹을까 말까 너무 졸리다', expectEmpty: true },
  // 83..90: Deterministic 4-Phase Execution DAG Ordering & Triple-Corrupted Chaos
  { id: 'P83', cat: 'dag-4phase-fullstack', q: 'PostgreSQL Drizzle 스키마 설계하고 React 컴포넌트 리팩토링하고 바이브코딩 슬롭 UI 정돈하고 Playwright 접근성 E2E 검증해줘', opts: { topK: 4, gemini: true, plan: true }, expectPlanMinSteps: 3, expectMonotonicPhases: true, expectMinCollectiveCov: 75 },
  { id: 'P84', cat: 'dag-psst-humanize-lint', q: '예비창업패키지 사업계획서 재무모델 작성하고 AI 번역투 자연스럽게 윤문하고 국립국어원 맞춤법 최종 교열해줘', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['business-plan-psst', 'business-plan-advancement', 'korean-startup-grants'], ['humanize-korean', 'humanizer-ko'], ['korean-grammar-checker', 'ko-text-lint']], expectMonotonicPhases: true },
  { id: 'P85', cat: 'dag-webgpu-chrome-redteam', q: '웹툰 WebGPU WGSL 컴퓨트 셰이더 브러시 엔진 구현하고 데스크톱 스튜디오 툴바 인스펙터 크롬 디자인하고 커밋 전 git diff 레드팀 적대적 검증해줘', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['webgpu-wgsl-compute-shaders', 'toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite'], ['editor-chrome-design'], ['adversarial-fresh-verifier']], expectMonotonicPhases: true },
  { id: 'P86', cat: 'chaos-triple-ime-jamo-ascii', q: 'ㅈ듀헤ㅕ 컴퓨트 쉐이더 브러쉬 파이프라인이랑 playwirght 접근성 테스트', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['webgpu-wgsl-compute-shaders', 'toonstudio-2d-brush-canvas-engine', 'webgpu-impl-performance'], ['playwright-ux-verification']], expectMonotonicPhases: true },
  { id: 'P87', cat: 'chaos-ime-jamo-negation', q: '수파배이스 posgresql 스키마 설계 prisma 말고 ㅇ걐킫 ORM으로 마이그레이션', opts: { topK: 3, gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'] },
  { id: 'P88', cat: 'chaos-en2ko-jamo-typography', q: '한글 프리탠다드 타이포그레피랑 tkdjqrPghlrtj 윤문 다듬기', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['korean-typography'], ['business-plan-advancement', 'humanize-korean']], expectMonotonicPhases: true },
  { id: 'P89', cat: 'dag-arch-impl-completeness', q: '신규 서비스 C4 Mermaid 아키텍처 설계하고 오프라인 PWA 동기화 구현하고 스텁 버튼 없는지 서비스 완성도 100% 감사해줘', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['system-architecture-planning', 'c4-architecture'], ['offline-pwa-firebase-sync'], ['service-completeness-gate']], expectMonotonicPhases: true },
  { id: 'P90', cat: 'chaos-mixed-gibberish-abstain', q: 'asdfqwerzxcv ㅎㅎㅎㅋㅋㅋ 점심 산책 갔다 와서 커피 마실까 녹차 마실까', opts: { cwd: '/Users/hjunkim/WebstormProjects/pilates-flow', files: 'src/App.tsx', plan: true }, expectEmpty: true },
  // 91..96: Hangul Choseong (초성) Tech Abbreviations & Korean Startup/Creator Shorthand
  { id: 'H91', cat: 'choseong-playwright', q: 'ㅍㄹㅇㄹㅇㅌ 모바일 뷰포트 접근성 테스트', expectAny: ['playwright-ux-verification'] },
  { id: 'H92', cat: 'choseong-supabase-drizzle', q: 'ㅅㅍㅂㅇㅅ ㄷㄹㅈ 스키마 마이그레이션', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'H93', cat: 'choseong-psst-grant', q: 'ㅇㅊㅍ ㅅㅇㄱㅎㅅ 재무모델 고도화', opts: { gemini: true }, expectAny: ['business-plan-psst', 'business-plan-advancement', 'korean-startup-grants'] },
  { id: 'H94', cat: 'choseong-vibecoding-ui', q: 'ㅂㅇㅂㅋㄷ AI 슬롭 UI 정돈해줘', opts: { gemini: true }, expectAny: ['unslop', 'hallmark-taste-anti-slop', 'ui-ux-simplifier', 'antislop'] },
  { id: 'H95', cat: 'shorthand-startup-psst', q: '예창패 청창사 사계서 재무모델 고도화해줘', opts: { gemini: true }, expectAny: ['business-plan-psst', 'business-plan-advancement', 'korean-startup-grants'] },
  { id: 'H96', cat: 'shorthand-clipstudio-brush', q: '클튜 브러시 필압 선화 스트로크 엔진 최적화', opts: { gemini: true }, expectAny: ['toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite'] },
  // 97..102: Jamo-Corrupted Zero-Space Korean Compounds & Glued Mixed-Script Negation Boundaries
  { id: 'M97', cat: 'compound-jamo-db', q: '수파배이스드리쥴스키마마이그레이션', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'M98', cat: 'compound-jamo-humanize', q: '사엽계획서번역투윤문해줘', opts: { gemini: true }, expectAny: ['humanize-korean', 'humanize', 'business-plan-advancement'] },
  { id: 'M99', cat: 'compound-jamo-playwright', q: '플래이라이트뷰포트접근성테스트', expectAny: ['playwright-ux-verification'] },
  { id: 'M100', cat: 'mixed-glue-webgpu', q: 'WebGPU브러시셰이더최적화해줘', expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-wgsl-fragment-shaders', 'toonstudio-2d-brush-canvas-engine'] },
  { id: 'M101', cat: 'mixed-glue-negation-orm', q: 'Prisma말고Drizzle스키마마이그레이션해줘', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'] },
  { id: 'M102', cat: 'mixed-glue-negation-ko', q: '한국어원고 윤문말고맞춤법오탈자점검해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'], forbidAnyInTop3: ['humanize-korean', 'humanizer'] },
  // 103..108: Active-File 2KiB Symbol Probe, Choseong Negation & Choseong Chatter Abstention Guards
  { id: 'S103', cat: 'choseong-typography', q: '한글 ㅍㄹㅌㄷㄷ ㅌㅇㅍㄱㄹㅍ 서브셋 폰트 최적화', expectAny: ['korean-typography'] },
  { id: 'S104', cat: 'choseong-brush-shader', q: '웹툰 ㅂㄹㅅ 컴퓨트 ㅅㅇㄷ 렌더링 파이프라인', expectAny: ['toonstudio-2d-brush-canvas-engine', 'webgpu-wgsl-compute-shaders', 'webgpu-core-pipeline-architecture'] },
  { id: 'S105', cat: 'choseong-in-negation', q: '한국어 원고 윤문 말고 ㅁㅊㅂ 교열해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint', 'korean-writing-reviewer'], forbidAnyInTop3: ['humanize-korean', 'humanizer'] },
  { id: 'S106', cat: 'active-file-ts-vrm-symbol', q: '캐릭터 포즈 변환 및 렌더링 병목 최적화', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio', files: 'apps/web/src/domains/creator/vrm/studio-vrm-poser-utils.ts', gemini: true }, expectAny: ['blender-3d-vrm-modeling', 'vrm-avatar-authoring', 'canvas-webgpu-3d-guard', 'toonstudio-domain-suite'] },
  { id: 'S107', cat: 'choseong-chatter-abstain-1', q: 'ㅋㅋㅋ ㅎㅎㅎ ㄱㄱㄱ ㄷㄷㄷ ㅇㅁ 오늘 저녁에 치킨 시켜 먹을까', expectEmpty: true },
  { id: 'S108', cat: 'choseong-chatter-abstain-2', q: 'ㅠㅠㅠ ㅜㅜㅜ ㅎㅎ 점심 먹고 졸린데 낮잠 잘까 커피 마실까', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio' }, expectEmpty: true },
  // 109..114: Contrastive Replacement ("A 대신 B", "instead of A") & Directional Migration-Off ("A에서 B로 전환", "migrate from A to B")
  { id: 'R109', cat: 'contrast-ko-daeshin-orm', q: 'Prisma 대신 Drizzle ORM으로 스키마 설계해줘', opts: { gemini: true }, expectAny: ['drizzle-orm-patterns', 'postgres-drizzle-migrations'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'] },
  { id: 'R110', cat: 'contrast-ko-migration-db', q: '파이어베이스에서 수파베이스 포스트그레스로 마이그레이션해줘', opts: { gemini: true }, expectAny: ['supabase-postgres-best-practices', 'postgres-drizzle-migrations'], forbidAnyInTop3: ['firebase-firestore', 'firestore-rules-creation', 'offline-pwa-firebase-sync'] },
  { id: 'R111', cat: 'contrast-en-replace-motion', q: 'replace Framer Motion with pure CSS view transitions in React', expectAny: ['vercel-react-view-transitions', 'css-native'], forbidAnyInTop3: ['framer-motion', 'framer-motion-animator', 'motion-micro-interactions'] },
  { id: 'R112', cat: 'contrast-en-migrate-orm', q: 'migrate from Prisma to Drizzle ORM on PostgreSQL', opts: { gemini: true }, expectAny: ['drizzle-orm-patterns', 'postgres-drizzle-migrations'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'] },
  { id: 'R113', cat: 'contrast-en-instead-of-3d', q: 'build Canvas2D chart instead of Three.js visualization', expectAny: ['canvas2d-data-visualization', 'data-visualization'], forbidAnyInTop3: ['threejs-data-visualization', 'threejs-react-three-fiber'] },
  { id: 'R114', cat: 'contrast-ime-daeshin-ko', q: '한국어 사계서 akwcnaqjq 대신 자연스럽게 dbsans 해줘', opts: { gemini: true }, expectAny: ['humanize-korean', 'humanizer-ko', 'humanize'], forbidAnyInTop3: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'] },
  // 115..120: Two-Stage Chained Transduction (QWERTY -> Hangul -> Atomic Jamo Fuzzy & Hangul -> QWERTY -> KeyDrop Trigram Fuzzy)
  { id: 'X115', cat: 'chain-en2ko-shift-miss-psst', q: 'tkdjqrpghlrtj 재무모델 고도화해줘', opts: { gemini: true }, expectAny: ['business-plan-advancement', 'business-plan-psst', 'startup-financial-modeler'] },
  { id: 'X116', cat: 'chain-ko2en-keydrop-webgpu', q: 'ㅈ듀혀 컴퓨트 셰이더 렌더링 파이프라인', expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-core-pipeline-architecture'], forbidAnyInTop3: ['webgl-shader-hero-backgrounds'] },
  { id: 'X117', cat: 'chain-ko2en-typo-playwright', q: 'ㅔㅣ묮샤홋 모바일 뷰포트 접근성 테스트', expectAny: ['playwright-ux-verification'] },
  { id: 'X118', cat: 'chain-ko2en-keydrop-blender', q: 'ㅠㅣ둥ㄷ VRM 캐릭터 리깅 머티리얼 최적화', expectAny: ['vrm-avatar-authoring', 'blender-modeler', 'blender-materials', 'blender-modeling'] },
  { id: 'X119', cat: 'chain-ko2en-typo-drizzle', q: '수파베이스 ㅇ갘킫 스키마 마이그레이션', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
  { id: 'X120', cat: 'chain-triple-contrastive', q: '한국어 tkdjqrpghlrtj 마춤법 대신 자연스럽게 dbsans 다듬기', opts: { gemini: true }, expectAny: ['humanize-korean', 'humanizer-ko', 'business-plan-advancement'], forbidAnyInTop3: ['korean-grammar-checker', 'ko-text-lint', 'korean-spell-check'] },
  // 121..126: Parallel-Wave Execution DAG Topology, Batch Activation Bundle & Leaf-Directory Auto-Symbol Probe
  { id: 'W121', cat: 'wave-dag-parallel-lanes', q: 'PostgreSQL Drizzle 스키마 설계하고 웹툰 WebGPU 브러시 엔진과 오프라인 OPFS 동기화 구현하고 Playwright 접근성 검증해줘', opts: { topK: 4, gemini: true, plan: true }, expectPlanMinSteps: 3, expectMonotonicPhases: true, expectParallelWave: true, expectValidBundle: true },
  { id: 'W122', cat: 'wave-dag-migration-audit', q: '파이어베이스에서 수파배이스드리쥴로 마이그레이션하고 ㅍㄹㅇㄹㅇㅌ 접근성 검증해줘', opts: { topK: 3, gemini: true, plan: true }, expectAny: ['postgres-drizzle-migrations', 'supabase-postgres-best-practices', 'playwright-ux-verification'], forbidAnyInTop3: ['firebase-firestore', 'offline-pwa-firebase-sync'], expectMonotonicPhases: true, expectValidBundle: true },
  { id: 'W123', cat: 'leaf-cwd-auto-vrm-symbol', q: '캐릭터 포즈 변환 및 관절 렌더링 최적화', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio/apps/web/src/domains/creator/vrm', gemini: true }, expectAny: ['blender-3d-vrm-modeling', 'vrm-avatar-authoring', 'canvas-webgpu-3d-guard', 'toonstudio-domain-suite'] },
  { id: 'W124', cat: 'leaf-cwd-noise-abstain', q: '오늘 밤 야식으로 족발 먹을까 보쌈 먹을까 고민된다', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio/apps/web/src/domains/creator/vrm', gemini: true, plan: true }, expectEmpty: true },
  { id: 'W125', cat: 'legacy-non-negated-guard', q: '기존 레거시에서 클린 아키텍처로 전환 및 리팩토링 설계', opts: { gemini: true }, expectAny: ['clean-architecture', 'refactoring-patterns', 'codebase-advancement-hardening', 'system-architecture-planning'] },
  { id: 'W126', cat: 'wave-dag-psst-typo-lint', q: '예창패 tkdjqrpghlrtj 작성하고 ㅍㄹㅌㄷㄷ 타이포그레피 다듬고 국립국어원 마춤법 최종 교열', opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['business-plan-psst', 'business-plan-advancement'], ['korean-typography'], ['korean-grammar-checker', 'ko-text-lint']], expectMonotonicPhases: true, expectValidBundle: true },
  // 127..132: Runtime Stacktraces, Compiler Error Codes & Diagnostic Telemetry Without Noise Leakage
  { id: 'D127', cat: 'diag-eaddrinuse-port', q: 'Error: listen EADDRINUSE: address already in use :::3000 포트 충돌 해결해줘', opts: { gemini: true }, expectAny: ['desktop-commander-terminal', 'desktop-commander'], expectDiag: 'terminal-port-fs' },
  { id: 'D128', cat: 'diag-webgpu-wgsl-tint', q: 'GPUValidationError: WGSL Tint shader module compilation failed: workgroup uniformity violation', opts: { gemini: true }, expectAny: ['webgpu-wgsl-uniformity', 'webgpu-errors-debugging'], forbidAnyInTop3: ['expo-module'], expectDiag: 'wgsl-webgpu-validation' },
  { id: 'D129', cat: 'diag-postgres-42p01', q: 'PostgresError: 42P01 relation "studio_episodes" does not exist during drizzle-kit push', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], forbidAnyInTop3: ['identify-assumptions-existing'], expectDiag: 'postgres-drizzle-sqlstate' },
  { id: 'D130', cat: 'diag-playwright-axe', q: 'TimeoutError: locator.click: Target closed & axe-core Serious violation color-contrast WCAG 2.1 AA', opts: { gemini: true }, expectAny: ['playwright-ux-verification', 'accessibility-review'], forbidAnyInTop3: ['closed-surface-uv-coverage'], expectDiag: 'playwright-axe-a11y' },
  { id: 'D131', cat: 'diag-react-hydration', q: 'Uncaught Error: Hydration failed because the server rendered HTML didnt match the client in Next.js', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'nextjs', 'frontend-testing-debugging'], forbidAnyInTop3: ['react-and-nextjs-data-visualization', 'call-review'], expectDiag: 'react-hydration-hooks' },
  { id: 'D132', cat: 'diag-rust-borrow-e0502', q: 'error[E0502]: cannot borrow `tile_arena` as mutable because it is also borrowed as immutable in WASM crate', opts: { gemini: true }, expectAny: ['rust-review', 'wasm-agent', 'extreme-performance-quality-swarm'], expectDiag: 'rust-borrow-wasm' },
  // 133..138: Mixed-Script Korean Postposition De-Gluing & Multi-Source Contrastive Exclusions
  { id: 'Q133', cat: 'particle-en-ko-clean', q: 'WebGPU로 브러시 렌더링 파이프라인 고도화하고 Playwright으로 E2E 검증해줘', opts: { gemini: true }, expectAllInTop3: [['playwright-ux-verification'], ['webgpu-core-pipeline-architecture', 'toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite']], expectZeroUncovered: true },
  { id: 'Q134', cat: 'colloquial-neg-ppaejwo', q: 'Drizzle이랑 PostgreSQL로 스키마 짜고 Prisma는 빼줘', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'], expectNegated: 'prisma' },
  { id: 'Q135', cat: 'multi-neg-drop-in-favor', q: 'drop Prisma and Firebase in favor of Drizzle PostgreSQL schema', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], forbidAnyInTop3: ['prisma-cli', 'prisma-client-api', 'offline-pwa-firebase-sync', 'firebase-firestore'], expectNegated: 'firebase' },
  { id: 'Q136', cat: 'multi-neg-rather-than-or', q: 'use CSS View Transitions rather than Framer Motion or GSAP', expectAny: ['vercel-react-view-transitions', 'css-native'], forbidAnyInTop3: ['framer-motion', 'framer-motion-animator', 'gsap-core', 'gsap-greensock'], expectNegated: 'gsap' },
  { id: 'Q137', cat: 'ko-boda-preference-pivot', q: 'Three.js보다 Canvas2D 차트 데이터 시각화로 가볍게 구현해줘', expectAny: ['canvas2d-data-visualization', 'data-visualization'], forbidAnyInTop3: ['threejs-react-three-fiber', 'threejs-data-visualization'], expectZeroUncovered: true },
  { id: 'Q138', cat: 'ko-eopsi-colloquial-neg', q: 'Framer없이 순수 CSS 뷰 트랜지션 페이지 전환 구현', expectAny: ['vercel-react-view-transitions', 'page-transitions', 'css-native'], forbidAnyInTop3: ['framer-motion', 'framer-motion-animator'], expectNegated: 'framer' },
  // 139..144: Phonetic Tech Acronyms, Modifier De-Slopping & Combined Diag+Migration Wave DAG
  { id: 'Z139', cat: 'acronym-wgpu-choseong', q: '웹툰 wgpu 브러쉬 필압이랑 ㅅㅍㅂㅇㅅ 스키마 설계', opts: { gemini: true }, expectAllInTop3: [['toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite'], ['supabase-postgres-best-practices', 'postgres-drizzle-migrations']], expectZeroUncovered: true },
  { id: 'Z140', cat: 'modifier-dadeumgi-no-prose-leak', q: '리액트 컴포넌트 리펙토링하고 테일윈드 디자인 다듬기', opts: { gemini: true }, expectAny: ['tailwind-design-system', 'react-best-practices', 'react-ts-architecture'], forbidAnyInTop3: ['humanizer-ko', 'humanize-korean'] },
  { id: 'Z141', cat: 'phonetic-vello-skia-opfs', q: '벨로 스키아 브러시 엔진이랑 오피에프에스 저장소 내구성 검증', opts: { gemini: true }, expectAllInTop3: [['toonstudio-domain-suite', 'toonstudio-2d-brush-canvas-engine'], ['toonstudio-opfs-sqlite-durability', 'toonstudio-domain-suite']], expectZeroUncovered: true },
  { id: 'Z142', cat: 'diag-plus-migration-wave', q: 'PostgresError 42P01 에러 해결하고 Prisma 대신 Drizzle 스키마 설계 뒤 ㅍㄹㅇㄹㅇㅌ 접근성 검증', opts: { topK: 3, gemini: true, plan: true }, expectAny: ['postgres-drizzle-migrations', 'playwright-ux-verification'], forbidAnyInTop3: ['prisma-cli'], expectDiag: 'postgres-drizzle-sqlstate', expectNegated: 'prisma', expectMonotonicPhases: true, expectValidBundle: true },
  { id: 'Z143', cat: 'ko-multi-comma-neg', q: '파이어베이스, 프레이머 쓰지 말고 수파베이스 스키마랑 순수 CSS 트랜지션 구성', opts: { gemini: true }, expectAny: ['supabase-postgres-best-practices', 'postgres-drizzle-migrations', 'vercel-react-view-transitions'], forbidAnyInTop3: ['firebase-firestore', 'offline-pwa-firebase-sync', 'framer-motion'] },
  { id: 'Z144', cat: 'stacktrace-like-noise-guard', q: '오늘 점심 메뉴 고르기 실패 배고파서 큰일인데 치킨 먹을까 국밥 먹을까', expectEmpty: true },
  // 145..150: Inline Prompt File-Paths, Scoped Packages & Explicit Slash-Command Pinning (Without --files Flag)
  { id: 'E145', cat: 'inline-path-wgsl', q: 'apps/web/src/gpu/brush_kernel.wgsl 바인딩 그룹 병목 잡아줘', opts: { gemini: true }, expectAny: ['webgpu-wgsl-fragment-shaders', 'webgpu-impl-performance', 'webgpu-wgsl-compute-shaders'], expectZeroUncovered: true },
  { id: 'E146', cat: 'inline-path-rust-crate', q: 'crates/brush-engine/src/lib.rs 메모리 레이아웃 최적화', opts: { gemini: true }, expectAny: ['rust-review', 'webgpu-wgsl-memory-layout', 'extreme-performance-quality-swarm'], forbidAnyInTop3: ['speech-engine'], expectZeroUncovered: true },
  { id: 'E147', cat: 'inline-pkg-three-vrm', q: '@pixiv/three-vrm 이랑 @react-three/fiber 본 리타겟팅 깨짐 수정', opts: { gemini: true }, expectAny: ['blender-3d-vrm-modeling', 'vrm-avatar-authoring', 'humanoid-motion-retarget'], expectZeroUncovered: true },
  { id: 'E148', cat: 'inline-pkg-loro-sqlite', q: 'loro-crdt 랑 wa-sqlite 멀티탭 충돌 해결', opts: { gemini: true }, expectAny: ['toonstudio-opfs-sqlite-durability', 'toonstudio-yjs-crdt-collab', 'toonstudio-domain-suite'], expectZeroUncovered: true },
  { id: 'E149', cat: 'slash-pin-unslop', q: '/unslop 이 대시보드 간격이랑 색감 정리해줘', opts: { gemini: true }, expectTop1: 'unslop', forbidAnyInTop3: ['match-my-writing-style'] },
  { id: 'E150', cat: 'slash-alias-critique', q: '/critique 스튜디오 툴바 인스펙터 화면 UX 휴리스틱 검수', opts: { gemini: true }, expectAny: ['impeccable-ui-critique', 'editor-chrome-design'] },
  // 151..156: Bounded Multi-Token Korean Noun-Phrase Scoped Negations & Topic-Container Preservation
  { id: 'B151', cat: 'scoped-neg-3d-blender-to-2d', q: '3D 블렌더 모델링 말고 2D 웹툰 브러시 스트로크 엔진만 고도화해줘', opts: { gemini: true }, expectAny: ['toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite'], forbidAnyInTop3: ['3d-spatial', 'blender-3d-vrm-modeling', 'blender-modeling'], expectNegated: '블렌더' },
  { id: 'B152', cat: 'scoped-neg-db-dont-touch', q: 'DB 스키마 마이그레이션은 건드리지 말고 바이브코딩 UI 슬롭만 정돈해줘', opts: { gemini: true }, expectAny: ['unslop', 'hallmark-taste-anti-slop', 'ui-ux-simplifier'], forbidAnyInTop3: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], expectNegated: '스키마' },
  { id: 'B153', cat: 'scoped-neg-animation-dont-put', q: '리액트 컴포넌트 리팩토링하고 프레이머 모션 애니메이션은 넣지 말고 깔끔하게 정리', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'react-best-practices', 'refactoring-patterns'], forbidAnyInTop3: ['framer-motion', 'motion-micro-interactions'], expectNegated: '프레이머' },
  { id: 'B154', cat: 'scoped-neg-preserve-topic-psst', q: '예창패 사업계획서 맞춤법 교열은 하지 말고 재무모델만 고도화해줘', opts: { gemini: true }, expectAny: ['business-plan-advancement', 'business-plan-psst', 'startup-financial-modeler'], forbidAnyInTop3: ['korean-grammar-checker', 'ko-text-lint'], expectNegated: '맞춤법' },
  { id: 'B155', cat: 'scoped-neg-dont-modify-backend', q: '파이어베이스 백엔드 인증은 수정하지 말고 한글 프리텐다드 타이포그래피만 다듬어줘', opts: { gemini: true }, expectAny: ['korean-typography'], forbidAnyInTop3: ['firebase-auth-basics', 'offline-pwa-firebase-sync'], expectNegated: '파이어베이스' },
  { id: 'B156', cat: 'scoped-neg-unspaced-topic-guard', q: '사계서초안 마춤법말고 자연스럽게 윤문해줘', opts: { gemini: true }, expectAny: ['humanize-korean', 'humanizer-ko', 'business-plan-advancement'], forbidAnyInTop3: ['korean-grammar-checker', 'ko-text-lint'] },
  // 157..162: Extended 9-Domain Diagnostics (TS2322, SQLITE_BUSY/QuotaExceeded, V8 OOM) & Dev Abbreviations
  { id: 'Y157', cat: 'diag-sqlite-opfs-quota', q: 'DOMException: QuotaExceededError & SQLITE_BUSY database is locked in OPFS worker', opts: { gemini: true }, expectAny: ['toonstudio-opfs-sqlite-durability', 'toonstudio-domain-suite', 'offline-pwa-firebase-sync'], expectDiag: 'sqlite-opfs-storage' },
  { id: 'Y158', cat: 'diag-ts2322-no-protein-db', q: 'error TS2322: Type string | undefined is not assignable to type string in React props', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'codebase-advancement-hardening'], forbidAnyInTop3: ['string-database'], expectDiag: 'typescript-type-check' },
  { id: 'Y159', cat: 'diag-v8-heap-oom', q: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory during bundle build', opts: { gemini: true }, expectAny: ['memory-leak-debugging', 'codebase-advancement-hardening'], expectDiag: 'v8-oom-memory-leak' },
  { id: 'Y160', cat: 'abbr-taseu-react-refactor', q: '타스 리액트 컴퍼넌트 상태관리 리팩터링', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'react-best-practices'], expectZeroUncovered: true },
  { id: 'Y161', cat: 'vowel-syupabeiseu-tuning', q: '슈파베이스 스키마 마이그래이션이랑 쿼리 튜닝', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'supabase-postgres-best-practices'], expectZeroUncovered: true },
  { id: 'Y162', cat: 'slash-like-unix-dir-noise-guard', q: '/tmp 폴더 비우고 오늘 저녁에 라멘 먹을까 우동 먹을까 고민중', expectEmpty: true },
  // 163..168: 10-Domain Raw Code-Snippet & DSL AST Fingerprinting + Boilerplate Noise Sanitization
  { id: 'U163', cat: 'ast-postgres-rls-ddl', q: 'CREATE INDEX CONCURRENTLY idx_orders_tenant ON orders USING gin (payload jsonb_path_ops); CREATE POLICY tenant_iso ON orders USING (tenant_id = auth.uid()); 무중단 점검', opts: { gemini: true }, expectTop1: 'postgres-drizzle-migrations', forbidAnyInTop3: ['agent-sdk-mcp-auth'], expectCodeAst: 'ast-postgres-rls-ddl' },
  { id: 'U164', cat: 'ast-rust-ffi-unsafe', q: 'pub unsafe extern "C" fn blend_dab_simd(dst: *mut f32, len: usize) { std::slice::from_raw_parts_mut(dst, len); } 안전성 감사', opts: { gemini: true }, expectTop1: 'rust-review', forbidAnyInTop3: ['firebase-security-rules-auditor', 'source-part-segmentation'], expectCodeAst: 'ast-rust-ffi-unsafe' },
  { id: 'U165', cat: 'ast-playwright-locator', q: "await page.getByRole('button', { name: '출고' }).click(); await expect(page.getByTestId('toast')).toBeVisible(); 플래키 수정", opts: { gemini: true }, expectTop1: 'playwright-ux-verification', forbidAnyInTop3: ['notifications-toasts'], expectCodeAst: 'ast-playwright-locator' },
  { id: 'U166', cat: 'ast-drizzle-pgtable', q: "export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() }); 마이그레이션", opts: { gemini: true }, expectTop1: 'postgres-drizzle-migrations', forbidAnyInTop3: ['blender-export', 'tanstack-table'], expectCodeAst: 'ast-drizzle-orm-schema' },
  { id: 'U167', cat: 'ast-blender-bpy-ops', q: 'bpy.ops.mesh.primitive_uv_sphere_add(); bpy.context.active_object.data.uv_layers 노말 보정', opts: { gemini: true }, expectTop1: 'blender-3d-vrm-modeling', forbidAnyInTop3: ['durable-objects'], expectCodeAst: 'ast-blender-bpy' },
  { id: 'U168', cat: 'ast-ghidra-fun-decompile', q: 'undefined8 FUN_004012a0(long param_1, ulong param_2) __fastcall 디컴파일 분석', opts: { gemini: true }, expectAny: ['rea', 'reverse-engineer-anything', 'ghidra-reverse'], forbidAnyInTop3: ['playfulness-fun'], expectCodeAst: 'ast-ghidra-reverse-eng' },
  // 169..174: Bilingual Temporal Deferral & Focus-First Scope Gates ("나중에 하고 일단 B부터", "skip A for now")
  { id: 'J169', cat: 'defer-ko-deploy-e2e-later', q: '배포랑 플레이라이트 E2E 테스트는 나중에 하고 일단 드리즐 스키마 마이그레이션부터 설계해줘', opts: { gemini: true }, expectTop1: 'postgres-drizzle-migrations', forbidAnyInTop3: ['playwright-ux-verification', 'shipping-and-launch'], expectNegated: '플레이라이트' },
  { id: 'J170', cat: 'defer-ko-blender-on-hold', q: '3D 블렌더 리깅은 보류하고 웹툰 브러시 필압 커브 먼저 고도화해줘', opts: { gemini: true }, expectAny: ['toonstudio-2d-brush-canvas-engine', 'toonstudio-domain-suite'], forbidAnyInTop3: ['blender-3d-vrm-modeling', 'blender-modeling'], expectNegated: '블렌더' },
  { id: 'J171', cat: 'defer-ko-humanize-later', q: '윤문은 이따가 하고 맞춤법 오탈자부터 검사해줘', opts: { gemini: true }, expectAny: ['korean-grammar-checker', 'ko-text-lint'], forbidAnyInTop3: ['humanize-korean', 'humanizer-ko'], expectNegated: '윤문' },
  { id: 'J172', cat: 'defer-ko-preserve-prior-clause', q: '먼저 드리즐 스키마 짜고 도커 배포는 나중에 하자', opts: { gemini: true }, expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'], forbidAnyInTop3: ['docker-expert', 'shipping-and-launch'], expectNegated: '도커' },
  { id: 'J173', cat: 'defer-en-skip-for-now', q: 'skip Playwright E2E tests for now and focus on PostgreSQL Drizzle schema migration first', opts: { gemini: true }, expectTop1: 'postgres-drizzle-migrations', forbidAnyInTop3: ['playwright-ux-verification'], expectNegated: 'playwright' },
  { id: 'J174', cat: 'defer-en-until-later', q: 'defer Blender 3D rigging until later, optimize WebGPU WGSL compute shader first', opts: { gemini: true }, expectTop1: 'webgpu-wgsl-compute-shaders', forbidAnyInTop3: ['blender-3d-vrm-modeling', 'blender-modeling'], expectNegated: 'blender' },
  // 175..180: Slash-Pin Single-Intent Tail Suppression, Homonym Tail Pruning & Combined AST + Deferral Wave DAG
  { id: 'O175', cat: 'slash-single-intent-clean', q: '/unslop 이 화면만 깔끔하게 다듬어줘', opts: { gemini: true }, expectTop1: 'unslop', expectMaxCount: 1 },
  { id: 'O176', cat: 'ast-wgsl-no-realestate-register', q: '@compute @workgroup_size(64, 1, 1) fn main(@builtin(global_invocation_id) gid: vec3<u32>) 레지스터 스필 줄이기', opts: { gemini: true }, expectTop1: 'webgpu-wgsl-compute-shaders', forbidAnyInTop3: ['building-register-search'], expectCodeAst: 'ast-wgsl-shader' },
  { id: 'O177', cat: 'ast-zustand-no-lists-grids', q: 'const list = useStore((s) => s.items.filter(Boolean)); 리렌더 폭주 막기', opts: { gemini: true }, expectAny: ['zustand-v5-patterns', 'react-ts-architecture'], forbidAnyInTop3: ['lists-grids'], expectCodeAst: 'ast-react-zustand-hook' },
  { id: 'O178', cat: 'combined-ast-defer-dag', q: "배포는 나중에 하고 export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() }); 무중단 마이그레이션이랑 ㅍㄹㅇㄹㅇㅌ 접근성 검증", opts: { topK: 3, gemini: true, plan: true }, expectAllInTop3: [['postgres-drizzle-migrations'], ['playwright-ux-verification']], expectCodeAst: 'ast-drizzle-orm-schema', expectNegated: '배포', expectMonotonicPhases: true, expectValidBundle: true },
  { id: 'O179', cat: 'hold-off-on-en-defer', q: 'hold off on Framer Motion animations and refactor React TypeScript state store first', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'zustand-v5-patterns', 'react-best-practices'], forbidAnyInTop3: ['framer-motion', 'motion-micro-interactions'], expectNegated: 'framer' },
  { id: 'O180', cat: 'temporal-noise-abstain-guard', q: '청소는 나중에 하고 일단 저녁 메뉴로 삼겹살 먹을까 김치찌개 먹을까', expectEmpty: true },
  // 181..187: Unified Git Diff Polarity (`+` Added vs `-` Removed Library Negation & Canonical `b/` Path Extraction)
  {
    id: 'UD181',
    cat: 'diff-prisma-to-drizzle-polarity',
    q: "diff --git a/apps/api/src/db/schema.ts b/apps/api/src/db/schema.ts\n--- a/apps/api/src/db/schema.ts\n+++ b/apps/api/src/db/schema.ts\n@@ -1,3 +1,3 @@\n-import { PrismaClient } from '@prisma/client';\n-const prisma = new PrismaClient();\n+import { pgTable, uuid } from 'drizzle-orm/pg-core';\n+export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() });\n스키마 패치 마이그레이션 점검",
    opts: { gemini: true },
    expectTop1: 'postgres-drizzle-migrations',
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectCodeAst: 'ast-unified-git-diff',
    expectNegated: 'prisma',
    expectDiffFile: 'apps/api/src/db/schema.ts',
  },
  {
    id: 'UD182',
    cat: 'diff-framer-to-view-transition',
    q: "--- a/apps/web/src/PageTransition.tsx\n+++ b/apps/web/src/PageTransition.tsx\n@@ -4,3 +4,2 @@\n-import { motion, AnimatePresence } from 'framer-motion';\n-<motion.div initial={{ opacity: 0 }} />\n+document.startViewTransition(() => navigate(nextRoute));\n순수 CSS 뷰 트랜지션 페이지 전환 패치 검증",
    opts: { gemini: true },
    expectAny: ['vercel-react-view-transitions', 'page-transitions', 'css-native'],
    forbidAnyInTop3: ['framer-motion', 'framer-motion-animator', 'motion-micro-interactions'],
    expectCodeAst: 'ast-unified-git-diff',
    expectNegated: 'framer',
    expectDiffFile: 'apps/web/src/PageTransition.tsx',
  },
  {
    id: 'UD183',
    cat: 'diff-yjs-to-loro-opfs',
    q: "diff --git a/apps/web/src/sync/collab.ts b/apps/web/src/sync/collab.ts\n--- a/apps/web/src/sync/collab.ts\n+++ b/apps/web/src/sync/collab.ts\n@@ -1,2 +1,3 @@\n-import * as Y from 'yjs';\n-const doc = new Y.Doc();\n+const doc = new LoroDoc();\n+const handle = await fileHandle.createSyncAccessHandle();\nOPFS 내구성 동기화 패치",
    opts: { gemini: true },
    expectAny: ['toonstudio-opfs-sqlite-durability', 'toonstudio-domain-suite', 'offline-pwa-firebase-sync'],
    forbidAnyInTop3: ['yjs-best-practices'],
    expectCodeAst: 'ast-loro-crdt-opfs',
    expectNegated: 'yjs',
    expectDiffFile: 'apps/web/src/sync/collab.ts',
  },
  {
    id: 'UD184',
    cat: 'diff-wgsl-compute-added',
    q: "diff --git a/apps/web/src/gpu/dab.wgsl b/apps/web/src/gpu/dab.wgsl\n--- a/apps/web/src/gpu/dab.wgsl\n+++ b/apps/web/src/gpu/dab.wgsl\n@@ -1,2 +1,4 @@\n+@compute @workgroup_size(64, 1, 1)\n+fn main(@builtin(global_invocation_id) gid: vec3<u32>) {}\n컴퓨트 셰이더 워크그룹 최적화",
    opts: { gemini: true },
    expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-impl-performance'],
    expectCodeAst: 'ast-wgsl-shader',
    expectDiffFile: 'apps/web/src/gpu/dab.wgsl',
  },
  {
    id: 'UD185',
    cat: 'diff-threejs-to-canvas2d-chart',
    q: "--- a/apps/web/src/Chart.tsx\n+++ b/apps/web/src/Chart.tsx\n@@ -1,3 +1,3 @@\n-import * as THREE from 'three';\n-const scene = new THREE.Scene();\n+const ctx = canvas.getContext('2d');\n순수 Canvas2D 데이터 시각화 차트 전환",
    expectAny: ['canvas2d-data-visualization', 'data-visualization'],
    forbidAnyInTop3: ['threejs-data-visualization', 'threejs-fundamentals'],
    expectNegated: 'threejs',
  },
  {
    id: 'UD186',
    cat: 'diff-firebase-to-supabase-rls',
    q: "diff --git a/supabase/migrations/009_rls.sql b/supabase/migrations/009_rls.sql\n--- a/src/firebase.ts\n+++ b/supabase/migrations/009_rls.sql\n@@ -1,2 +1,3 @@\n-import { getFirestore } from 'firebase/firestore';\n+ALTER TABLE episodes ENABLE ROW LEVEL SECURITY;\n+CREATE POLICY ep_iso ON episodes USING (owner_id = auth.uid());\n수파베이스 RLS 정책 전환",
    opts: { gemini: true },
    expectAny: ['postgres-drizzle-migrations', 'supabase-postgres-best-practices'],
    forbidAnyInTop3: ['firebase-firestore', 'firestore-rules-creation', 'offline-pwa-firebase-sync'],
    expectCodeAst: 'ast-postgres-rls-ddl',
    expectNegated: 'firebase',
  },
  {
    id: 'UD187',
    cat: 'diff-plus-playwright-wave-dag',
    q: "diff --git a/src/db/schema.ts b/src/db/schema.ts\n--- a/src/db/schema.ts\n+++ b/src/db/schema.ts\n@@ -1,2 +1,2 @@\n-import { PrismaClient } from '@prisma/client';\n+export const cuts = pgTable('cuts', { id: uuid('id').defaultRandom().primaryKey() });\n드리즐 스키마 패치랑 플레이라이트 접근성 E2E 검증",
    opts: { topK: 3, gemini: true, plan: true },
    expectAllInTop3: [['postgres-drizzle-migrations'], ['playwright-ux-verification']],
    forbidAnyInTop3: ['prisma-cli'],
    expectMonotonicPhases: true,
    expectValidBundle: true,
  },
  // 188..194: Bilingual Defect-Prevention Polarity Guards ("<증상> 없이" / "without <symptom>")
  {
    id: 'DP188',
    cat: 'defect-ko-memory-leak-free',
    q: '메모리 누수 없이 WebGPU 스트로크 버퍼 레이아웃 재사용 최적화',
    opts: { gemini: true },
    expectAny: ['webgpu-wgsl-memory-layout', 'memory-leak-debugging', 'canvas-webgpu-3d-guard', 'extreme-performance-quality-swarm'],
    expectZeroNegated: true,
  },
  {
    id: 'DP189',
    cat: 'defect-ko-register-spill-free',
    q: '레지스터 스필 없이 WGSL 컴퓨트 셰이더 워크그룹 최적화해줘',
    opts: { gemini: true },
    expectAny: ['webgpu-wgsl-compute-shaders', 'webgpu-impl-performance'],
    expectZeroNegated: true,
  },
  {
    id: 'DP190',
    cat: 'defect-ko-layout-shift-free',
    q: '레이아웃 시프트 없이 한글 프리텐다드 다이나믹 서브셋 폰트 최적화',
    opts: { gemini: true },
    expectTop1: 'korean-typography',
    expectZeroNegated: true,
  },
  {
    id: 'DP191',
    cat: 'defect-ko-race-conflict-free',
    q: '동시성 경합 없이 툰스튜디오 OPFS SQLite 멀티탭 저장소 동기화',
    opts: { gemini: true },
    expectAny: ['toonstudio-opfs-sqlite-durability', 'toonstudio-domain-suite', 'offline-pwa-firebase-sync'],
    expectZeroNegated: true,
  },
  {
    id: 'DP192',
    cat: 'defect-en-without-memory-leaks',
    q: 'optimize WebGPU WGSL compute buffer arena without memory leaks or register spills',
    opts: { gemini: true },
    expectAny: ['webgpu-wgsl-memory-layout', 'webgpu-wgsl-compute-shaders', 'memory-leak-debugging'],
    expectZeroNegated: true,
  },
  {
    id: 'DP193',
    cat: 'defect-en-without-hydration-mismatch',
    q: 'refactor Next.js React 19 server components without hydration mismatch',
    opts: { gemini: true },
    expectAny: ['react-ts-architecture', 'nextjs', 'react-best-practices'],
    expectZeroNegated: true,
  },
  {
    id: 'DP194',
    cat: 'defect-mixed-real-neg-plus-defect-goal',
    q: 'Prisma 말고 Drizzle ORM으로 데이터 손실이나 데드락 없이 무중단 마이그레이션 설계',
    opts: { gemini: true },
    expectAny: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'],
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectNegated: 'prisma',
  },
  // 195..200: Extended 14-Domain Manifest/App-Router ASTs & Phase-Locked Audit/Spec Steering
  {
    id: 'MP195',
    cat: 'ast-cargo-toml-cdylib-wgpu',
    q: '[package]\nname = "brush-core"\nversion = "0.4.2"\nedition = "2021"\n[lib]\ncrate-type = ["cdylib"]\n[dependencies]\nwgpu = "24.0"\nwasm-bindgen = "0.2"\n빌드 크기 및 SIMD 최적화',
    opts: { gemini: true },
    expectAny: ['wasm-agent', 'rust-review', 'extreme-performance-quality-swarm'],
    forbidAnyInTop3: ['version-bump'],
    expectCodeAst: 'ast-cargo-wasm-manifest',
  },
  {
    id: 'MP196',
    cat: 'ast-cloudflare-wrangler-d1-r2',
    q: 'name = "studio-edge"\ncompatibility_date = "2026-10-01"\n[[d1_databases]]\nbinding = "DB"\n[[r2_buckets]]\nbinding = "ASSETS"\n워커 배포 구성 점검',
    expectAny: ['cloudflare-deploy', 'workers-best-practices', 'workers-development', 'cloudflare'],
    forbidAnyInTop3: ['version-bump'],
    expectCodeAst: 'ast-cloudflare-wrangler',
  },
  {
    id: 'MP197',
    cat: 'ast-nextjs-use-server-action',
    q: "'use server'; export async function saveEpisode() { revalidatePath('/studio'); return NextResponse.json({ ok: true }); } 캐시 무효화 점검",
    opts: { gemini: true },
    expectAny: ['nextjs', 'next-cache-components', 'react-ts-architecture'],
    forbidAnyInTop3: ['blender-export'],
    expectCodeAst: 'ast-nextjs-app-router',
  },
  {
    id: 'MP198',
    cat: 'phase-lock-readonly-redteam-audit',
    q: '코드는 수정하지 말고 현재 변경분에 대해 레드팀 적대적 검증이랑 프로덕션 준비도 감사만 해줘',
    opts: { gemini: true },
    expectAllInTop3: [['adversarial-fresh-verifier'], ['production-readiness-check']],
  },
  {
    id: 'MP199',
    cat: 'phase-lock-arch-spec-only',
    q: '직접 코드 구현은 하지 말고 신규 서비스 PRD 기술 스펙이랑 C4 Mermaid 아키텍처 다이어그램만 설계해줘',
    opts: { gemini: true },
    expectAny: ['system-architecture-planning', 'c4-architecture', 'design-doc-mermaid'],
  },
  {
    id: 'MP200',
    cat: 'defect-guard-noise-abstain',
    q: '후회 없이 오늘 저녁 메뉴로 짬뽕 먹을까 짜장면 먹을까 탕수육 시킬까',
    expectEmpty: true,
  },
  // 201..206: Multi-Turn Elliptical / Anaphoric Session Continuity (priorQuery + Brand/Stack Carryover + Chatter Guard)
  {
    id: 'SC201',
    cat: 'session-carry-wgsl-bottleneck',
    q: '방금 짠 거 렌더링 병목 점검하고 최적화해줘',
    opts: { gemini: true, priorQuery: '웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현' },
    expectTop1: 'webgpu-impl-performance',
    forbidAnyInTop3: ['ko-text-lint'],
    expectSessionCarryover: true,
  },
  {
    id: 'SC202',
    cat: 'session-carry-pgtable-rls',
    q: '거기에 RLS 테넌트 격리 보안 정책이랑 무중단 인덱스도 추가해줘',
    opts: { gemini: true, priorQuery: "export const cuts = pgTable('cuts', { id: uuid('id').defaultRandom().primaryKey() });" },
    expectTop1: 'postgres-drizzle-migrations',
    expectSessionCarryover: true,
  },
  {
    id: 'SC203',
    cat: 'session-carry-brand-pilates',
    q: '이어서 호흡 보이스 큐 리허설 점검해줘',
    opts: { gemini: true, priorQuery: '필라테스 50분 시퀀스 빌더 설계' },
    expectAny: ['pilates-flow-domain-suite', 'pilates-voice-cue-rehearsal-engine'],
    forbidAnyInTop3: ['toonstudio-domain-suite', 'ko-text-lint'],
    expectSessionCarryover: true,
  },
  {
    id: 'SC204',
    cat: 'session-carry-en-vrm-retarget',
    q: 'now optimize humanoid bone retargeting and shader performance on it',
    opts: { gemini: true, priorQuery: 'Blender VRM 3D 캐릭터 아바타 임포트' },
    expectAny: ['humanoid-motion-retarget', 'blender-3d-vrm-modeling', 'vrm-avatar-authoring'],
    expectSessionCarryover: true,
  },
  {
    id: 'SC205',
    cat: 'session-carry-pivot-kills-prior-neg',
    q: '방금 거 Prisma 대신 Drizzle ORM으로 마이그레이션해줘',
    opts: { gemini: true, priorQuery: 'Prisma ORM으로 데이터베이스 스키마 구성' },
    expectAny: ['drizzle-orm-patterns', 'postgres-drizzle-migrations'],
    forbidAnyInTop3: ['prisma-cli', 'prisma-client-api'],
    expectNegated: 'prisma',
    expectSessionCarryover: true,
  },
  {
    id: 'SC206',
    cat: 'session-carry-chatter-abstain-guard',
    q: '방금 점심 먹었는데 오늘 저녁 메뉴로 치킨 먹을까 피자 먹을까',
    opts: { gemini: true, priorQuery: '웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현' },
    expectEmpty: true,
  },
  // 207..212: Submodular Already-Loaded Skill Deduplication (alreadyLoadedSkills Incremental Conditioning)
  {
    id: 'LD207',
    cat: 'loaded-dedup-db-to-pwa-playwright',
    q: '수파베이스 드리즐 스키마에 오프라인 PWA 동기화랑 플레이라이트 접근성 검증도 붙여줘',
    opts: { gemini: true, alreadyLoadedSkills: ['user:postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'] },
    expectAllInTop3: [['offline-pwa-firebase-sync'], ['playwright-ux-verification']],
    forbidAnyInTop3: ['postgres-drizzle-migrations', 'drizzle-orm-patterns', 'supabase-postgres-best-practices'],
    expectDeduped: 'postgres-drizzle-migrations',
    expectMinCollectiveCov: 80,
  },
  {
    id: 'LD208',
    cat: 'loaded-dedup-csv-ui-to-typo-redteam',
    q: '바이브코딩 슬롭 화면 정돈하고 한글 프리텐다드 타이포그래피랑 커밋 전 레드팀 검증 돌려줘',
    opts: { gemini: true, alreadyLoadedSkills: 'user:unslop, hallmark-taste-anti-slop' },
    expectAllInTop3: [['korean-typography'], ['adversarial-fresh-verifier']],
    forbidAnyInTop3: ['unslop', 'hallmark-taste-anti-slop'],
    expectDeduped: 'unslop',
  },
  {
    id: 'LD209',
    cat: 'loaded-dedup-psst-to-humanize-grammar',
    q: '예창패 사업계획서 AI 번역투 윤문하고 국립국어원 맞춤법 최종 교열해줘',
    opts: { gemini: true, alreadyLoadedSkills: ['business-plan-advancement', 'business-plan-psst', 'korean-startup-grants'] },
    expectAllInTop3: [['humanize-korean', 'humanizer-ko'], ['korean-grammar-checker', 'ko-text-lint']],
    forbidAnyInTop3: ['business-plan-advancement', 'business-plan-psst', 'korean-startup-grants'],
    expectDeduped: 'business-plan-advancement',
  },
  {
    id: 'LD210',
    cat: 'loaded-dedup-plus-prior-defect-guard',
    q: '거기에 메모리 누수 없이 스트로크 버퍼 레이아웃 최적화도 해줘',
    opts: { gemini: true, priorQuery: 'WGSL 컴퓨트 셰이더 커널 작성', alreadyLoadedSkills: ['webgpu-wgsl-compute-shaders'] },
    expectAny: ['memory-leak-debugging', 'webgpu-wgsl-memory-layout', 'toonstudio-2d-brush-canvas-engine'],
    forbidAnyInTop3: ['webgpu-wgsl-compute-shaders'],
    expectDeduped: 'webgpu-wgsl-compute-shaders',
    expectZeroNegated: true,
    expectSessionCarryover: true,
  },
  {
    id: 'LD211',
    cat: 'slash-pin-overrides-loaded-dedup',
    q: '/unslop 이 화면 간격 다시 한 번만 점검해줘',
    opts: { gemini: true, alreadyLoadedSkills: ['unslop'] },
    expectTop1: 'unslop',
  },
  {
    id: 'LD212',
    cat: 'loaded-dedup-chatter-abstain-guard',
    q: '오늘 야식으로 라멘 먹을까 떡볶이 먹을까 고민중',
    opts: { gemini: true, alreadyLoadedSkills: ['postgres-drizzle-migrations', 'playwright-ux-verification'] },
    expectEmpty: true,
  },
  // 213..218: 19-Domain Framework/Diagram/Contract/CI ASTs + Markdown Code-Fence Language Tag Decoder
  {
    id: 'FC213',
    cat: 'ast-nestjs-controller-injectable',
    q: "@Controller('studio-ecosystem') export class EcoController { constructor(private readonly svc: EcoService) {} } @Injectable() 가드 및 DTO 스키마 검증",
    opts: { gemini: true },
    expectTop1: 'nestjs-zod',
    forbidAnyInTop3: ['blender-export'],
    expectCodeAst: 'ast-nestjs-decorator',
  },
  {
    id: 'FC214',
    cat: 'ast-remotion-usecurrentframe',
    q: 'const frame = useCurrentFrame(); const { fps } = useVideoConfig(); const opacity = interpolate(frame, [0, 30], [0, 1]); 자막 시네마 렌더링',
    opts: { gemini: true },
    expectAny: ['remotion-render', 'remotion-captions', 'remotion-best-practices', 'canvas-webgpu-3d-guard'],
    expectCodeAst: 'ast-remotion-composition',
  },
  {
    id: 'FC215',
    cat: 'fence-mermaid-c4-container',
    q: '```mermaid\nC4Container\nContainer(api, "Studio API", "NestJS")\n```\n컨테이너 아키텍처 다이어그램 정리',
    opts: { gemini: true },
    expectTop1: 'c4-architecture',
    forbidAnyInTop3: ['nestjs-zod'],
    expectCodeAst: 'ast-mermaid-c4-diagram',
    expectFencedLang: 'mermaid',
  },
  {
    id: 'FC216',
    cat: 'ast-zod-openapi-no-protein-db',
    q: 'openapi: "3.1.0" 스펙이랑 const RouteReq = z.object({ query: z.string(), topK: z.number() }); 타입스크립트 스키마 생성',
    opts: { gemini: true },
    expectTop1: 'openapi-to-typescript',
    forbidAnyInTop3: ['string-database'],
    expectCodeAst: 'ast-zod-openapi-contract',
  },
  {
    id: 'FC217',
    cat: 'ast-github-actions-workflow-audit',
    q: 'on: workflow_dispatch:\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n워크플로 보안 권한 감사',
    opts: { gemini: true },
    expectTop1: 'agentic-actions-auditor',
    expectCodeAst: 'ast-github-actions-ci',
  },
  {
    id: 'FC218',
    cat: 'fence-wgsl-minimal-snippet',
    q: '```wgsl\nlet out_color = src * alpha;\n```\n이 코드 연산 병목 최적화',
    opts: { gemini: true },
    expectAny: ['webgpu-wgsl-fragment-shaders', 'webgpu-impl-performance', 'webgpu-wgsl-compute-shaders'],
    expectFencedLang: 'wgsl',
  },
  // 219..224: Subagent Parallel Work-Packets, Phase-Lock Telemetry & Chained Multi-Ticket Batch Routing
  {
    id: 'WP219',
    cat: 'workpackets-parallel-lanes-dag',
    q: 'PostgreSQL Drizzle 스키마 설계하고 웹툰 WebGPU 브러시 엔진과 오프라인 OPFS 동기화 구현하고 Playwright 접근성 검증해줘',
    opts: { topK: 4, gemini: true, plan: true },
    expectParallelWave: true,
    expectWorkPacketsMin: 3,
    expectMonotonicPhases: true,
  },
  {
    id: 'WP220',
    cat: 'workpackets-phaselock-readonly-audit',
    q: '코드는 수정하지 말고 현재 변경분에 대해 레드팀 적대적 검증이랑 서비스 완성도 전수 감사만 해줘',
    opts: { topK: 3, gemini: true, plan: true },
    expectAllInTop3: [['adversarial-fresh-verifier'], ['service-completeness-gate']],
    expectPhaseLock: 'readonly-audit',
    expectAllPacketsReadOnly: true,
  },
  {
    id: 'WP221',
    cat: 'workpackets-phaselock-arch-only',
    q: '직접 코드 구현은 하지 말고 신규 서비스 PRD 기술 스펙이랑 C4 Mermaid 아키텍처 다이어그램만 설계해줘',
    opts: { topK: 3, gemini: true, plan: true },
    expectAny: ['system-architecture-planning', 'c4-architecture'],
    expectPhaseLock: 'architecture-only',
    expectWorkPacketsMin: 1,
  },
  {
    id: 'WP222',
    cat: 'diff-plus-loaded-dedup-workpackets',
    q: "diff --git a/src/db/schema.ts b/src/db/schema.ts\n--- a/src/db/schema.ts\n+++ b/src/db/schema.ts\n@@ -1,2 +1,2 @@\n-import { PrismaClient } from '@prisma/client';\n+export const cuts = pgTable('cuts', { id: uuid('id').defaultRandom().primaryKey() });\n드리즐 스키마 패치에 플레이라이트 접근성 테스트랑 커밋 전 레드팀 검증 추가",
    opts: { topK: 3, gemini: true, plan: true, alreadyLoadedSkills: ['postgres-drizzle-migrations', 'drizzle-orm-patterns'] },
    expectAllInTop3: [['playwright-ux-verification'], ['adversarial-fresh-verifier']],
    forbidAnyInTop3: ['prisma-cli', 'postgres-drizzle-migrations', 'drizzle-orm-patterns'],
    expectDeduped: 'postgres-drizzle-migrations',
    expectNegated: 'prisma',
    expectWorkPacketsMin: 2,
  },
  {
    id: 'WP223',
    cat: 'batch-chained-3turn-zero-overlap',
    batchQueries: [
      '수파베이스 드리즐 스키마 설계',
      '거기에 웹툰 WebGPU 브러시 셰이더 구현',
      '방금 만든 거 플레이라이트 접근성 검증과 레드팀 감사',
    ],
    opts: { topK: 2, gemini: true, chainSession: true, plan: true },
    expectBatchDisjoint: true,
  },
  {
    id: 'WP224',
    cat: 'fence-unknown-lang-chatter-abstain',
    q: '```txt\n치킨 vs 피자\n```\n오늘 야식 메뉴 뭐 시킬지 골라줘',
    opts: { gemini: true, plan: true },
    expectEmpty: true,
  },
];

function evaluateCase(tc, routeInternalFn, routeFn, routeBatchFn) {
  if (tc.batchQueries) {
    if (typeof routeBatchFn !== 'function') return { pass: false, names: [], reason: 'missing_routeBatch' };
    const batchOut = routeBatchFn(tc.batchQueries, { ...(tc.opts || {}), noCache: true });
    if (batchOut.length !== tc.batchQueries.length) return { pass: false, names: [], reason: 'batch_len_mismatch' };
    const seen = new Set();
    const flatNames = [];
    for (let i = 0; i < batchOut.length; i += 1) {
      const stepNames = batchOut[i].results.map((r) => r.folder || r.name);
      if (stepNames.length === 0) return { pass: false, names: flatNames, reason: `empty_batch_step:${i + 1}` };
      for (const n of stepNames) {
        flatNames.push(n);
        if (tc.expectBatchDisjoint && seen.has(n)) return { pass: false, names: flatNames, reason: `duplicate_across_chained_batch:${n}` };
        seen.add(n);
      }
      if (i > 0 && !batchOut[i].sessionCarryoverUsed) return { pass: false, names: flatNames, reason: `missing_batch_carryover:${i + 1}` };
    }
    return { pass: true, names: flatNames, reason: 'batch_chained_verified' };
  }
  const opts = { topK: 3, ...(tc.opts || {}), noCache: true };
  const full = routeInternalFn
    ? routeInternalFn(tc.q, opts)
    : { results: routeFn(tc.q, opts), collectiveCoveragePct: 100, uncoveredFacets: [], diagnosticsDetected: [], codeSignaturesDetected: [], fencedLangsDetected: [], negatedTargets: [], dedupedLoadedSkills: [], sessionCarryoverUsed: false, phaseLock: null, diffFilesDetected: [], executionPlan: [], activationBundle: null };
  const res = full.results;
  const names = res.map((r) => r.folder || r.name);
  if (tc.expectEmpty) {
    const emptyOk = res.length === 0 && !full.sessionCarryoverUsed && (!opts.plan || (full.executionPlan || []).length === 0);
    return { pass: emptyOk, names, reason: emptyOk ? 'clean_abstain' : `unexpected_hit:${names.join(',')}` };
  }
  if (res.length === 0) return { pass: false, names, reason: 'empty_results' };
  if (tc.expectMaxCount && res.length > tc.expectMaxCount) return { pass: false, names, reason: `exceeded_max_count:${res.length}>${tc.expectMaxCount}:${names.join(',')}` };
  if (tc.expectTop1 && names[0] !== tc.expectTop1) return { pass: false, names, reason: `expected_top1:${tc.expectTop1}:got:${names[0]}` };
  if (tc.forbidTop1 && tc.forbidTop1.includes(names[0])) return { pass: false, names, reason: `forbidden_top1:${names[0]}` };
  if (tc.forbidAnyInTop3 && names.some((n) => tc.forbidAnyInTop3.includes(n))) return { pass: false, names, reason: `forbidden_in_top3:${names.join(',')}` };
  if (tc.expectDiag && !(full.diagnosticsDetected || []).includes(tc.expectDiag)) {
    return { pass: false, names, reason: `missing_diag:${tc.expectDiag}` };
  }
  if (tc.expectCodeAst && !(full.codeSignaturesDetected || []).includes(tc.expectCodeAst)) {
    return { pass: false, names, reason: `missing_code_ast:${tc.expectCodeAst}` };
  }
  if (tc.expectFencedLang && !(full.fencedLangsDetected || []).includes(tc.expectFencedLang)) {
    return { pass: false, names, reason: `missing_fenced_lang:${tc.expectFencedLang}` };
  }
  if (tc.expectDeduped && !(full.dedupedLoadedSkills || []).includes(tc.expectDeduped)) {
    return { pass: false, names, reason: `missing_deduped:${tc.expectDeduped}` };
  }
  if (tc.expectSessionCarryover && !full.sessionCarryoverUsed) {
    return { pass: false, names, reason: 'missing_session_carryover' };
  }
  if (tc.expectPhaseLock && full.phaseLock !== tc.expectPhaseLock) {
    return { pass: false, names, reason: `expected_phase_lock:${tc.expectPhaseLock}:got:${full.phaseLock}` };
  }
  if (tc.expectNegated && !(full.negatedTargets || []).includes(tc.expectNegated)) {
    return { pass: false, names, reason: `missing_negated:${tc.expectNegated}` };
  }
  if (tc.expectZeroNegated && (full.negatedTargets || []).length > 0) {
    return { pass: false, names, reason: `unexpected_negation:${full.negatedTargets.join(',')}` };
  }
  if (tc.expectDiffFile && !(full.diffFilesDetected || []).includes(tc.expectDiffFile)) {
    return { pass: false, names, reason: `missing_diff_file:${tc.expectDiffFile}` };
  }
  if (tc.expectZeroUncovered && (full.uncoveredFacets || []).length > 0) {
    return { pass: false, names, reason: `unexpected_uncovered:${full.uncoveredFacets.join(',')}` };
  }
  if (tc.expectPlanMinSteps && (!full.executionPlan || full.executionPlan.length < tc.expectPlanMinSteps)) {
    return { pass: false, names, reason: `plan_steps_short:${(full.executionPlan || []).length}` };
  }
  if (tc.expectWorkPacketsMin && (!full.activationBundle?.workPackets || full.activationBundle.workPackets.length < tc.expectWorkPacketsMin)) {
    return { pass: false, names, reason: `workpackets_short:${(full.activationBundle?.workPackets || []).length}` };
  }
  if (tc.expectAllPacketsReadOnly && (!(full.activationBundle?.workPackets?.length > 0) || !full.activationBundle.workPackets.every((p) => p.readOnlyAudit === true))) {
    return { pass: false, names, reason: 'expected_all_packets_readonly' };
  }
  if (tc.expectMonotonicPhases && full.executionPlan) {
    for (let i = 1; i < full.executionPlan.length; i += 1) {
      if (full.executionPlan[i].phaseOrder < full.executionPlan[i - 1].phaseOrder) return { pass: false, names, reason: 'non_monotonic_dag_phases' };
      if (full.executionPlan[i].wave < full.executionPlan[i - 1].wave) return { pass: false, names, reason: 'non_monotonic_dag_waves' };
      for (const dep of full.executionPlan[i].dependsOnSteps || []) {
        if (dep >= full.executionPlan[i].step) return { pass: false, names, reason: 'invalid_dag_dep_edge' };
      }
    }
  }
  if (tc.expectParallelWave && (!full.activationBundle || full.activationBundle.maxConcurrency < 2)) {
    return { pass: false, names, reason: `expected_parallel_wave:${full.activationBundle?.maxConcurrency}` };
  }
  if (tc.expectValidBundle && (!full.activationBundle || !full.activationBundle.batchDirective)) {
    return { pass: false, names, reason: 'missing_activation_bundle' };
  }
  if (tc.expectMinCollectiveCov && (full.collectiveCoveragePct || 0) < tc.expectMinCollectiveCov) {
    return { pass: false, names, reason: `low_collective_cov:${full.collectiveCoveragePct}` };
  }
  if (tc.expectAllInTop3) {
    for (let g = 0; g < tc.expectAllInTop3.length; g += 1) {
      const group = tc.expectAllInTop3[g];
      if (!names.some((n) => group.includes(n))) return { pass: false, names, reason: `missing_facet_group:${group.join('|')}` };
    }
    return { pass: true, names, reason: 'all_facets_covered' };
  }
  if (tc.expectAny) {
    const hit = names.some((n) => tc.expectAny.includes(n));
    return { pass: hit, names, reason: hit ? `hit:${names[0]}` : `expected:${tc.expectAny.join('|')}` };
  }
  return { pass: true, names, reason: 'dag_verified' };
}
function runEvalSuite({ route, routeInternal, routeBatch }, asJson = false) {
  const t0 = process.hrtime.bigint();
  let passed = 0;
  const failures = [];
  const byCat = {};
  for (let i = 0; i < ADVERSARIAL_224.length; i += 1) {
    const tc = ADVERSARIAL_224[i];
    const outcome = evaluateCase(tc, routeInternal, route, routeBatch);
    const p = tc.id.replace(/\d+$/, '');
    byCat[p] = byCat[p] || { total: 0, passed: 0 };
    byCat[p].total += 1;
    if (outcome.pass) { passed += 1; byCat[p].passed += 1; }
    else failures.push({ id: tc.id, cat: tc.cat, q: tc.q || '[batch]', got: outcome.names, reason: outcome.reason });
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4+ Adversarial-224',
    passed,
    total: ADVERSARIAL_224.length,
    accuracyPct: Number(((passed / ADVERSARIAL_224.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_224.length).toFixed(3)),
    breakdown: {
      golden24: `${byCat.G.passed}/${byCat.G.total}`,
      severeTypos: `${byCat.T.passed}/${byCat.T.total}`,
      imeMistypes: `${byCat.I.passed}/${byCat.I.total}`,
      koreanLoanwords: `${byCat.L.passed}/${byCat.L.total}`,
      unspacedCompounds: `${byCat.C.passed}/${byCat.C.total}`,
      queryNegations: `${byCat.N.passed}/${byCat.N.total}`,
      virtualAndFileGuards: `${(byCat.V?.passed || 0) + (byCat.F?.passed || 0)}/${(byCat.V?.total || 0) + (byCat.F?.total || 0)}`,
      acronymAndChaosGuards: `${byCat.A.passed}/${byCat.A.total}`,
      koreanJamoTypos: `${byCat.K.passed}/${byCat.K.total}`,
      phaseDagAndTripleChaos: `${byCat.P.passed}/${byCat.P.total}`,
      choseongAndShorthand: `${byCat.H.passed}/${byCat.H.total}`,
      compoundJamoAndMixedGlue: `${byCat.M.passed}/${byCat.M.total}`,
      fileSymbolAndChatterGuards: `${byCat.S.passed}/${byCat.S.total}`,
      contrastivePivotAndMigration: `${byCat.R.passed}/${byCat.R.total}`,
      chainedTwoStageTransduction: `${byCat.X.passed}/${byCat.X.total}`,
      parallelWaveDagAndLeafCwd: `${byCat.W.passed}/${byCat.W.total}`,
      stacktraceDiagnostics: `${byCat.D.passed}/${byCat.D.total}`,
      mixedParticleAndMultiNeg: `${byCat.Q.passed}/${byCat.Q.total}`,
      phoneticAcronymAndTelemetry: `${byCat.Z.passed}/${byCat.Z.total}`,
      inlinePathAndSlashPins: `${byCat.E.passed}/${byCat.E.total}`,
      scopedNounPhraseNegation: `${byCat.B.passed}/${byCat.B.total}`,
      extendedDiagAndAbbrev: `${byCat.Y.passed}/${byCat.Y.total}`,
      codeAstFingerprints: `${byCat.U.passed}/${byCat.U.total}`,
      temporalDeferralGate: `${byCat.J.passed}/${byCat.J.total}`,
      slashFocusAndHomonymGuard: `${byCat.O.passed}/${byCat.O.total}`,
      unifiedDiffPolarity: `${byCat.UD.passed}/${byCat.UD.total}`,
      defectPreventionPolarity: `${byCat.DP.passed}/${byCat.DP.total}`,
      manifestAstAndPhaseLock: `${byCat.MP.passed}/${byCat.MP.total}`,
      multiTurnSessionContinuity: `${byCat.SC.passed}/${byCat.SC.total}`,
      loadedSkillDeduplication: `${byCat.LD.passed}/${byCat.LD.total}`,
      extended19AstAndCodeFence: `${byCat.FC.passed}/${byCat.FC.total}`,
      subagentWorkPacketsAndBatch: `${byCat.WP.passed}/${byCat.WP.total}`,
    },
    failures,
  };
  if (asJson) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`[SKR4+ Adversarial-224] ${summary.passed}/${summary.total} (${summary.accuracyPct}%) in ${summary.totalEvalTimeMs} ms (${summary.avgQueryMs} ms/query)`);
    console.log(`  Golden-24: ${summary.breakdown.golden24} | Typos: ${summary.breakdown.severeTypos} | IME: ${summary.breakdown.imeMistypes} | Loanwords: ${summary.breakdown.koreanLoanwords} | Compounds: ${summary.breakdown.unspacedCompounds} | Negations: ${summary.breakdown.queryNegations} | Virtual+File: ${summary.breakdown.virtualAndFileGuards} | Acronym: ${summary.breakdown.acronymAndChaosGuards}`);
    console.log(`  Jamo-Fuzzy: ${summary.breakdown.koreanJamoTypos} | PhaseDAG: ${summary.breakdown.phaseDagAndTripleChaos} | Choseong: ${summary.breakdown.choseongAndShorthand} | Mixed+CompJamo: ${summary.breakdown.compoundJamoAndMixedGlue} | FileSym: ${summary.breakdown.fileSymbolAndChatterGuards} | ContrastivePivot: ${summary.breakdown.contrastivePivotAndMigration} | Chained2Stage: ${summary.breakdown.chainedTwoStageTransduction} | WaveDAG+LeafCwd: ${summary.breakdown.parallelWaveDagAndLeafCwd}`);
    console.log(`  StacktraceDiag: ${summary.breakdown.stacktraceDiagnostics} | MixedParticle+MultiNeg: ${summary.breakdown.mixedParticleAndMultiNeg} | PhoneticAcronym: ${summary.breakdown.phoneticAcronymAndTelemetry} | InlinePath+Slash: ${summary.breakdown.inlinePathAndSlashPins} | ScopedPhraseNeg: ${summary.breakdown.scopedNounPhraseNegation} | ExtDiag+Abbr: ${summary.breakdown.extendedDiagAndAbbrev} | CodeAST: ${summary.breakdown.codeAstFingerprints} | DeferGate: ${summary.breakdown.temporalDeferralGate} | Slash+Homonym: ${summary.breakdown.slashFocusAndHomonymGuard}`);
    console.log(`  UnifiedDiffPolarity: ${summary.breakdown.unifiedDiffPolarity} | DefectPreventionGuard: ${summary.breakdown.defectPreventionPolarity} | ManifestAST+PhaseLock: ${summary.breakdown.manifestAstAndPhaseLock} | SessionContinuity: ${summary.breakdown.multiTurnSessionContinuity} | LoadedDedup: ${summary.breakdown.loadedSkillDeduplication} | 19-AST+CodeFence: ${summary.breakdown.extended19AstAndCodeFence} | WorkPackets+Batch: ${summary.breakdown.subagentWorkPacketsAndBatch}`);
    for (const f of failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
  }
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}
module.exports = {
  ADVERSARIAL_56: ADVERSARIAL_224, ADVERSARIAL_72: ADVERSARIAL_224,
  ADVERSARIAL_90: ADVERSARIAL_224, ADVERSARIAL_108: ADVERSARIAL_224,
  ADVERSARIAL_126: ADVERSARIAL_224, ADVERSARIAL_144: ADVERSARIAL_224,
  ADVERSARIAL_162: ADVERSARIAL_224, ADVERSARIAL_180: ADVERSARIAL_224,
  ADVERSARIAL_200: ADVERSARIAL_224, ADVERSARIAL_224, runEvalSuite,
};

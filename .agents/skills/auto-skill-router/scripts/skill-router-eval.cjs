'use strict';
/**
 * skill-router-eval.cjs: 40-Case Deterministic Adversarial Evaluation Suite for SKR4.
 * Covers Golden-24 + Severe Typos (Trigram+OSA) + Korean Phonetic Loanwords +
 * Explicit Query-Level Negations + Active-File/CWD Fusion + Gemini Virtual Cloud Catalog.
 */
const ADVERSARIAL_40 = [
  // --- 1..24: Golden-24 Cross-Lingual, Multi-Facet MMR, Brand Isolation & Noise Abstention ---
  { id: 'G01', cat: 'ko-graphics', q: '브러시를 웹어셈블리랑 WebGPU 컴퓨트 셰이더로 극한까지 고도화해줘', expectAny: ['webgpu-wgsl-compute-shaders', 'toonstudio-2d-brush-canvas-engine'] },
  { id: 'G02', cat: 'ko-durability', q: '툰스튜디오 OPFS SQLite 영속성 내구성이랑 멀티클라우드 백업 복구 설계', expectAny: ['toonstudio-opfs-sqlite-durability', 'offline-pwa-firebase-sync'] },
  { id: 'G03', cat: 'ko-psst-grant', q: '예비창업패키지 사업계획서 PSST 양식이랑 TAM SAM SOM 재무모델 고도화해줘', expectAny: ['business-plan-advancement', 'korean-startup-grants'] },
  { id: 'G04', cat: 'ko-humanize', q: 'AI가 쓴 한국어 사업계획서 번역투랑 기계적인 문장 사람처럼 자연스럽게 윤문해줘', expectAny: ['humanize-korean'] },
  { id: 'G05', cat: 'ko-lint-boundary', q: '한국어 원고 맞춤법 띄어쓰기랑 어색한 문장 호응 교열 린트 돌려줘', expectAny: ['ko-text-lint', 'korean-writing-reviewer'], forbidTop1: ['humanize-korean'] },
  { id: 'G06', cat: 'ko-typography', q: '한글 프리텐다드 타이포그래피 자간 줄바꿈 keep-all 이랑 다이나믹 서브셋 폰트 최적화', expectAny: ['korean-typography'] },
  { id: 'G07', cat: 'ko-fresh-ideas', q: '기존 기획서를 다른 시선으로 비틀어서 직교하는 콘텐츠 소재 5개랑 스토리보드 추출해줘', expectAny: ['generate-fresh-ideas'] },
  { id: 'G08', cat: 'ko-meeting-prep', q: '내일 투자자 미팅 들어가기 전에 회의 브리핑 요약이랑 내가 챙겨야 할 약속 정리해줘', expectAny: ['meeting-briefing'] },
  { id: 'G09', cat: 'mmr-3facet-fe', q: 'React 컴포넌트 리팩토링하고 바이브코딩 AI 티 나는 UI 정돈하고 Playwright 접근성 테스트 추가해줘', expectAllInTop3: [['react-best-practices'], ['unslop', 'antislop', 'ui-ux-simplifier'], ['playwright-ux-verification']] },
  { id: 'G10', cat: 'ko-ui-simplify', q: '복잡하고 어지러운 대시보드 화면 인지 부하 줄이고 직관적으로 단순화해줘', expectAny: ['ui-simplifier', 'distill', 'unslop'] },
  { id: 'G11', cat: 'mmr-db-offline', q: 'Supabase PostgreSQL 쿼리 인덱스 최적화랑 Drizzle ORM 스키마 그리고 오프라인 PWA 동기화 설계', expectAllInTop3: [['supabase-postgres-best-practices', 'drizzle-orm', 'postgresql'], ['offline-pwa-firebase-sync']] },
  { id: 'G12', cat: 'ko-blender-vrm', q: '블렌더 VRM 캐릭터 모델링 리깅이랑 NPR 툰 셰이더 머티리얼 최적화', expectAny: ['vrm-avatar-authoring', 'blender-modeler', 'blender-materials', 'blender-modeling', 'biomech-anatomical-rig-modeling'] },
  { id: 'G13', cat: 'ko-editor-chrome', q: '데스크톱 스튜디오 툴바 인스펙터 레이어 패널 OKLCH 크롬 디자인해줘', expectAny: ['editor-chrome-design'] },
  { id: 'G14', cat: 'ko-motion-spring', q: 'Framer Motion 스프링 물리 기반 팝오버 드로어 마이크로 인터랙션 애니메이션 구현', expectAny: ['motion-micro-interactions'] },
  { id: 'G15', cat: 'ko-dc-mcp', q: 'Desktop Commander MCP로 백그라운드 프로세스 진단하고 영구 파이썬 REPL 터미널 제어해줘', expectAny: ['desktop-commander'] },
  { id: 'G16', cat: 'ko-rea-ghidra', q: '네이티브 바이너리랑 Electron 번들 Ghidra REA로 역공학해서 클린룸 분석해줘', expectAny: ['rea', 'reverse-engineer-anything'] },
  { id: 'G17', cat: 'ko-prod-ready', q: '배포 전에 보안 성능 유지보수 확장성 5대 지표로 프로덕션 준비도 점수 매겨줘', expectAny: ['production-readiness-check'] },
  { id: 'G18', cat: 'ko-completeness', q: '스텁 버튼이나 가짜 목 데이터 숨은 에러 상태 없는지 서비스 완성도 100% 전수 감사해줘', expectAny: ['service-completeness-gate'] },
  { id: 'G19', cat: 'ko-pilates', q: '필라테스 50분 생체역학 시퀀스 스프링 호흡 보이스 큐 리허설 고도화해줘', expectAny: ['pilates-spring-breathing-cadence', 'pilates-voice-cue-rehearsal-engine', 'pilates-50min-sequence-builder'] },
  { id: 'G20', cat: 'ko-gan-harness', q: '스프린트 계약 기반으로 독립 평가자 GAN 루프 돌려서 기능 구현하고 검증해줘', expectAny: ['gan-generator-evaluator', 'relentless-quality-harness'] },
  { id: 'G21', cat: 'ko-redteam-diff', q: '커밋 전에 git diff 전체랑 상하류 호출 그래프 동시성 경계 조건 레드팀 적대적 검증해줘', expectAny: ['adversarial-fresh-verifier'] },
  { id: 'G22', cat: 'ko-spec-audit', q: '구현 끝난 작업 요구사항 한 줄도 빠짐없이 스펙 컴플라이언스 2단계 감사해줘', expectAny: ['spec-compliance-auditor'] },
  { id: 'G23', cat: 'ko-c4-arch', q: '신규 서비스 PRD 기술 스펙이랑 C4 Mermaid 컨테이너 다이어그램 클린 아키텍처 설계', expectAny: ['c4-architecture', 'clean-architecture', 'architecture-patterns'] },
  { id: 'G24', cat: 'noise-abstain-1', q: '오늘 저녁 메뉴로 김치찌개 먹을까 삼겹살 구워 먹을까 배고프다', expectEmpty: true },
  // --- 25..29: Severe Typos (Character-Trigram CSR + Bounded Damerau-Levenshtein <= 2) ---
  { id: 'T25', cat: 'typo-playwright', q: 'playwirght wcag accessibilty ux verificaton tests', expectAny: ['playwright-ux-verification'] },
  { id: 'T26', cat: 'typo-postgres-drizzle', q: 'posgresql drizle schema indexes optimization', expectAny: ['supabase-postgres-best-practices', 'drizzle-orm-patterns'] },
  { id: 'T27', cat: 'typo-blender', q: 'blneder 3d character riging and materails', expectAny: ['blender-materials', 'blender-modeling', 'blender-modeler', 'scenario-blender-expert', 'r3f-materials'] },
  { id: 'T28', cat: 'typo-typography', q: 'pretendard hangul typograpy dynamic font subseting', expectAny: ['korean-typography'] },
  { id: 'T29', cat: 'typo-webgpu', q: 'webgup threejs compute shdaer rendering pipeline', expectAny: ['webgpu-core-pipeline-architecture', 'webgpu-threejs-tsl', 'webgpu-wgsl-compute-shaders'] },
  // --- 30..34: Korean Phonetic Tech-Loanword Transliterations ---
  { id: 'L30', cat: 'loan-supabase-drizzle', q: '수파베이스 포스트그레스 인덱스 튜닝이랑 드리즐 ORM 연결', expectAny: ['supabase-postgres-best-practices', 'drizzle-orm-patterns'] },
  { id: 'L31', cat: 'loan-playwright', q: '플레이라이트 모바일 뷰포트랑 접근성 자동화 테스트 작성', expectAny: ['playwright-ux-verification'] },
  { id: 'L32', cat: 'loan-ghidra-frida', q: '기드라랑 프리다로 바이너리 역공학 정적 동적 분석', expectAny: ['ghidra-reverse', 'rev-frida', 'reverse-engineer-anything'] },
  { id: 'L33', cat: 'loan-framer-radix', q: '프레이머 모션 스프링 물리랑 팝오버 마이크로 인터랙션 다듬기', expectAny: ['motion-micro-interactions'] },
  { id: 'L34', cat: 'loan-zustand-tailwind', q: '리액트 타입스크립트 주스탄드 상태관리랑 테일윈드 컴포넌트 리팩토링', opts: { gemini: true }, expectAny: ['react-ts-architecture', 'react-best-practices'] },
  // --- 35..37: Explicit Query-Level Negation Gate ("하지 말고", "말고", "without") ---
  { id: 'N35', cat: 'neg-no-humanize', q: '한국어 문서 윤문하지 말고 맞춤법 금지어 린트만 점검해줘', expectAny: ['ko-text-lint', 'korean-writing-reviewer'], forbidAnyInTop3: ['humanize-korean', 'humanizer'] },
  { id: 'N36', cat: 'neg-prisma-to-drizzle', q: 'PostgreSQL 데이터베이스 스키마 설계 Prisma 말고 Drizzle ORM으로 구성해줘', expectAny: ['drizzle-orm-patterns', 'supabase-postgres-best-practices'], forbidAnyInTop3: ['prisma', 'prisma-orm'] },
  { id: 'N37', cat: 'neg-without-animations', q: 'refactor React TypeScript component architecture without animations or framer', expectAny: ['refactoring-patterns', 'react-best-practices'], forbidAnyInTop3: ['animated-component-libraries', 'motion-micro-interactions', 'framer-motion-animator'] },
  // --- 38..40: Active-File/CWD Fusion, Gemini Virtual Cloud Catalog & Noise Abstention under CWD ---
  { id: 'V38', cat: 'virtual-energy-triage', q: '지금 너무 번아웃 오고 피곤한데 마감 과부하 걸린 할 일 에너지 기반으로 우선순위 정해줘', opts: { gemini: true }, expectAny: ['focus-my-energy'] },
  { id: 'V39', cat: 'virtual-voice-card', q: '내 평소 말투 학습해서 6차원 보이스 카드로 회의 사전 공유 메모 초안 작성해줘', opts: { gemini: true }, expectAny: ['match-my-writing-style'] },
  { id: 'F40', cat: 'cwd-files-noise-guard', q: '주말에 점심 메뉴로 돈까스 먹을까 라멘 먹을까 고민된다', opts: { cwd: '/Users/hjunkim/WebstormProjects/toonstudio', files: 'src/gpu/brush.wgsl,crates/core/lib.rs' }, expectEmpty: true },
];
function evaluateCase(tc, routeFn) {
  const res = routeFn(tc.q, { topK: 3, ...(tc.opts || {}) });
  const names = res.map((r) => r.folder || r.name);
  if (tc.expectEmpty) {
    return { pass: res.length === 0, names, reason: res.length === 0 ? 'clean_abstain' : `unexpected_hit:${names.join(',')}` };
  }
  if (res.length === 0) return { pass: false, names, reason: 'empty_results' };
  if (tc.forbidTop1 && tc.forbidTop1.includes(names[0])) {
    return { pass: false, names, reason: `forbidden_top1:${names[0]}` };
  }
  if (tc.forbidAnyInTop3 && names.some((n) => tc.forbidAnyInTop3.includes(n))) {
    return { pass: false, names, reason: `forbidden_in_top3:${names.join(',')}` };
  }
  if (tc.expectAllInTop3) {
    for (let g = 0; g < tc.expectAllInTop3.length; g += 1) {
      const group = tc.expectAllInTop3[g];
      if (!names.some((n) => group.includes(n))) {
        return { pass: false, names, reason: `missing_facet_group:${group.join('|')}` };
      }
    }
    return { pass: true, names, reason: 'all_facets_covered' };
  }
  const hit = names.some((n) => tc.expectAny.includes(n));
  return { pass: hit, names, reason: hit ? `hit:${names[0]}` : `expected:${tc.expectAny.join('|')}` };
}
function runEvalSuite({ route }, asJson = false) {
  const t0 = process.hrtime.bigint();
  let passed = 0;
  const failures = [];
  const byCategory = {};
  for (let i = 0; i < ADVERSARIAL_40.length; i += 1) {
    const tc = ADVERSARIAL_40[i];
    const outcome = evaluateCase(tc, route);
    const prefix = tc.id[0];
    byCategory[prefix] = byCategory[prefix] || { total: 0, passed: 0 };
    byCategory[prefix].total += 1;
    if (outcome.pass) {
      passed += 1;
      byCategory[prefix].passed += 1;
    } else {
      failures.push({ id: tc.id, cat: tc.cat, q: tc.q, got: outcome.names, reason: outcome.reason });
    }
  }
  const elapsedMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(2));
  const summary = {
    suite: 'SKR4 Adversarial-40',
    passed,
    total: ADVERSARIAL_40.length,
    accuracyPct: Number(((passed / ADVERSARIAL_40.length) * 100).toFixed(1)),
    totalEvalTimeMs: elapsedMs,
    avgQueryMs: Number((elapsedMs / ADVERSARIAL_40.length).toFixed(3)),
    breakdown: {
      golden24: `${byCategory.G.passed}/${byCategory.G.total}`,
      severeTypos: `${byCategory.T.passed}/${byCategory.T.total}`,
      koreanLoanwords: `${byCategory.L.passed}/${byCategory.L.total}`,
      queryNegations: `${byCategory.N.passed}/${byCategory.N.total}`,
      virtualAndFileGuards: `${(byCategory.V?.passed || 0) + (byCategory.F?.passed || 0)}/${(byCategory.V?.total || 0) + (byCategory.F?.total || 0)}`,
    },
    failures,
  };
  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`[SKR4 Adversarial-40] ${summary.passed}/${summary.total} (${summary.accuracyPct}%) in ${summary.totalEvalTimeMs} ms (${summary.avgQueryMs} ms/query)`);
    console.log(`  Golden-24: ${summary.breakdown.golden24} | Typos: ${summary.breakdown.severeTypos} | Loanwords: ${summary.breakdown.koreanLoanwords} | Negations: ${summary.breakdown.queryNegations} | Virtual+Guards: ${summary.breakdown.virtualAndFileGuards}`);
    for (const f of failures) console.log(`  FAIL ${f.id} (${f.cat}): got=[${f.got.join(', ')}] reason=${f.reason}`);
  }
  if (failures.length > 0) process.exitCode = 1;
  return summary;
}
module.exports = { ADVERSARIAL_40, runEvalSuite };

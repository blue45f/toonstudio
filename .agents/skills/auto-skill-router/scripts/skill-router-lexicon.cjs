'use strict';
const GEMINI_USER_SKILLS = new Set(
  'adversarial-fresh-verifier auto-skill-router blender-3d-vrm-modeling business-plan-advancement canvas-webgpu-3d-guard codebase-advancement-hardening desktop-commander desktop-commander-terminal editor-chrome-design exhaustive-e2e-qa extreme-performance-quality-swarm focus-my-energy gan-generator-evaluator generate-fresh-ideas get-more-perspectives hallmark-taste-anti-slop humanize-korean humanizer humanizer-ko impeccable-ui-critique korean-grammar-checker korean-style-guide korean-translation-polisher korean-typography loop-graph-engineer match-my-writing-style motion-micro-interactions offline-pwa-firebase-sync pilates-flow-domain-suite playwright-ux-verification postgres-drizzle-migrations prep-for-meetings production-readiness-check rea react-ts-architecture relentless-quality-harness reverse-engineer-anything service-completeness-gate spec-compliance-auditor system-architecture-planning toonstudio-domain-suite ui-ux-simplifier unslop'.split(' ')
);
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
const ALL_BRAND_MASK = BRAND_NAMESPACES.reduce((acc, row) => acc | row[1], 0);
const STACK_RULES = [
  ['rust', 1 << 10, /\b(?:rust|cargo|tokio|axum|wasm|wasm64|crates?)\b/],
  ['webgpu', 1 << 11, /\b(?:webgpu|wgsl|threejs|three|tsl|canvas|shader|vello|skia|webgl)\b/],
  ['react', 1 << 12, /\b(?:react|nextjs|tsx|jsx|zustand|tailwind|vite|framer)\b/],
  ['postgres', 1 << 13, /\b(?:postgres|postgresql|drizzle|supabase|sql|sqlite|opfs)\b/],
  ['playwright', 1 << 14, /\b(?:playwright|e2e|vitest|axe|wcag|qa)\b/],
  ['blender', 1 << 15, /\b(?:blender|vrm|gltf|glb|rigging|mesh|3d)\b/],
  ['python', 1 << 16, /\b(?:python|pytest|fastapi|pandas|pytorch)\b/],
];
const MODIFIER_ANCHORS = new Set(
  '고도화 최적화 개선 설계 구현 분석 추가 작성 구축 적용 정리 확인 체크 극한 upgrade optimize improve design build add create analyze'.split(' ')
);
const STOP_WORDS = new Set(
  'use used using when whenever the and for with from that this into your user users any all are can not will or to of in on at by as is be it an via also only more most need needs make makes based including includes include support supports tool tools skill skills should must before after across through without within between how what where which who why such other than then them their these those each every both either over under about 작업 코드 파일 프로젝트 기반 대한 위한 통해 및 등 수 것 있는 없는 하는 되는 그리고 거나 또는 바탕 모두 전체 새로 오늘 내일 지금 빨리 알려줘 해줘 만들어줘 추가해줘 작성해줘 세팅해줘 세팅 준비해줘 준비 기존 나는 같은 것처럼 한 줄도 빠짐없이 직접'.split(' ')
);
const KO_SUFFIXES = (
  '으로부터 에서는 이라서 이라도 이라며 이니까 해주고 해줘서 해줄래 다듬어줘 고도화해줘 최적화해줘 추가해줘 설계해줘 분석해줘 검증해줘 감사해줘 교정해줘 단순화해줘 추출해줘 구축해줘 ' +
  '이랑은 으로는 에서도 에게서 까지의 부터의 처럼은 으로 에서 에게 까지 부터 처럼 보다 이랑 하고 하며 해서 해줘 하기 하는 되는 없는 있는 이라 이나 에는 에도 만을 만은 이고 이며 ' +
  '을 를 이 가 은 는 와 과 의 에 로 도 만 랑'
).split(' ');
const KO_CONCEPT_MAP = (
  '툰스튜디오:toonstudio,webtoon|웹툰:webtoon,toonstudio,lettering,comic|브러시:brush,brushes,2d_brush,stroke,pigment,vello,skia|' +
  '캔버스:canvas,2d,konva,skia|웹어셈블리:wasm,webassembly,wasm64,simd|컴퓨트:compute,workgroup|셰이더:shader,shaders,wgsl,tsl,fragment|' +
  '렌더링:rendering,render,pipeline|영속성:durability,persistence,recovery,checkpoint|내구성:durability,persistence,recovery|저장소:storage,opfs,sqlite,persistence|백업:backup,multicloud,recovery|예약:booking,copilot,pass|' +
  '동기화:sync,synchronization,realtime|협업:collab,collaboration,yjs,crdt,multi|오프라인:offline,pwa,cache|' +
  '예비창업패키지:psst,예비,창업패키지,grant,grants,startup|창업패키지:psst,창업패키지,grant,grants,startup|' +
  '사업계획서:business,business_plan,plan,advancement,psst,pitch|재무모델:financial,modeling,ltv,cac,bep,runway|창업:startup,grant,founder,ir|' +
  '윤문:humanize,humanizer,natural,prose|번역투:humanize,translation|기계적:mechanical,parallel,humanize|' +
  '맞춤법:lint,kiwi,vale,grammar,spelling|띄어쓰기:spacing,kiwi,lint|교열:lint,reviewer,proofread,vale|문장:writing,sentence,reviewer|' +
  '호응:writing,reviewer,grammar|원고:writing,draft,reviewer,lint|어색한:writing,reviewer,awkward|' +
  '타이포그래피:typography,hangul,typeset|타이포:typography,hangul,typeset|자간:spacing,letter,leading,rhythm,typography|' +
  '줄바꿈:keep_all,keep,breaking,line|서브셋:subset,pyftsubset,unicode_range,dynamic|폰트:font,face,pairing,pretendard|' +
  '프리텐다드:pretendard,font,hangul|한글:hangul,korean|한국어:korean,ko,hangul|' +
  '시선:angles,angle,contrarian,perspectives|비틀:contrarian,orthogonal,remix,angles|직교:orthogonal,angles|각도:angles,angle,lens,lenses|' +
  '소재:ideas,idea,hook,story|콘텐츠:content,channel,storyboards,drafts|리믹스:remix,repurpose,fresh|멀티유즈:channel,drafts,storyboards|' +
  '스토리보드:storyboards,storyboard,cut|미팅:meeting,meetings|회의:meeting,meetings,negotiations,board|' +
  '브리핑:briefing,briefings,structured|요약:summary,briefing,overview|리팩토링:refactoring,refactor,best_practices,vercel|' +
  '리팩터:refactor,refactoring,tdd|컴포넌트:component,components|상태관리:state,zustand,store|' +
  '바이브코딩:vibecoded,unslop,antislop,slop|슬롭:slop,unslop,antislop,bloat,entropy|클리셰:slop,bloat,entropy|' +
  '정돈:unslop,declutter,clean,fixes|단순화:simplifier,simplify,declutter,quieter,distill|어지러운:cluttered,bloat,entropy,declutter|' +
  '인지:cognitive,load,usability|접근성:accessibility,wcag,axe,a11y,ux_verification|테스트:verification,e2e,tests,test,deterministic|' +
  '쿼리:queries,query,sql|인덱스:indexes,index,sql|스키마:schema,schemas,relations|마이그레이션:migrations,migration|' +
  '패턴:patterns,pattern,best_practices|블렌더:blender|모델링:modeling,modeler,mesh,hero|머티리얼:materials,material,pbr,npr|' +
  '리깅:rigging,rig,armature,vrm|데스크톱:desktop,desktop_class|스튜디오:studio,app|툴바:tool,palettes,menu,bars,toolbar|' +
  '인스펙터:inspectors,inspector,property,rows|레이어:layer,lists,layers|패널:palettes,command,region,dense|크롬:chrome,oklch|' +
  '모션:motion,spring,tactile|애니메이션:animation,transitions,choreographed|프로세스:process,processes,daemon,diagnostics|' +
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
  '보안:security,vulnerability,rls,auth|성능:performance,fps,latency|최적화:optimization,optimize,optimal|고도화:advancement,upgrade,refine'
).split('|').map((row) => { const idx = row.indexOf(':'); return [row.slice(0, idx), row.slice(idx + 1).split(',')]; });
const NEG_CLAUSE_RE = /(?:do\s+not\s+(?:use|trigger|apply)|don't\s+use|not\s+(?:intended\s+)?for|skip\s+(?:it\s+)?for|never\s+use|윤문은\s*하지\s*않는다|탐지기가\s*아니다|대신하지\s*않는다|확대\s*적용하지\s*않는다)[^.\n;!]*/gi;
const HEADING_RE = /^#{1,3}\s+(.+)$/gm;
const RAW_WORD_RE = /[A-Za-z0-9][A-Za-z0-9_+./:-]{1,42}|[가-힣]{2,24}/g;

module.exports = {
  GEMINI_USER_SKILLS, BRAND_NAMESPACES, GENERIC_BRAND_META_RE, BIT_GENERIC_BRAND_META,
  ALL_BRAND_MASK, STACK_RULES, MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES,
  KO_CONCEPT_MAP, NEG_CLAUSE_RE, HEADING_RE, RAW_WORD_RE,
};

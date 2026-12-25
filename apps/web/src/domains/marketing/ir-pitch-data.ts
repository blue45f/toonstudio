/**
 * IR 페이지(/ir)의 표시 데이터 — 문제·파편화 지도·제작 흐름·제품 역량·BM·GTM·검증 목표·Ask·예비 창업 도전자 경력.
 * IrPitchPage.tsx의 파일 크기 제한(800줄)에 맞춰 상수만 분리한 파일로, 문안·수치의 정본은 이 파일이 소유한다.
 */
import {
  Boxes,
  Database,
  Layers,
  PenTool,
  ShieldCheck,
  UsersRound,
  Wand2,
} from "lucide-react";

import { INVESTOR_DEFENSE_QA } from "./ir-bizplan-shared-facts";
import { productTourChapterById } from "./product-tour-content";

/** 이전 제품 투어에서 발췌한 IR 편집 영상. 현재 전체 투어의 길이·챕터 구성과 구분한다. */
export const IR_FILM_SRC = "/brand/toonstudio-ir-tour.mp4";
export const IR_FILM_POSTER = "/brand/toonstudio-product-tour-poster.jpg";

/** 웹 발표의 24개 주제에 최신 확인 근거를 반영한 검토용 발표자료. */
export const IR_DECK_PPTX = "/brand/toonstudio-ir-deck.pptx";
export const IR_DECK_PDF = "/brand/toonstudio-ir-deck.pdf";
export const IR_DECK_UPDATED_AT = "2026-11-21";
export const IR_DECK_STATUS = "review";
export const IR_DECK_SLIDE_COUNT = 24;

/** 발표 중 질의가 나오면 전체 투어의 해당 챕터로 바로 점프한다. 시작 초는 product-tour-content의 챕터 정본을 쓴다. */
export const CHAPTER_JUMPS = [
  { start: productTourChapterById("draw").start, ko: "드로잉", en: "Drawing" },
  { start: productTourChapterById("three-d").start, ko: "3D 배경", en: "3D sets" },
  { start: productTourChapterById("assist").start, ko: "AI 보조", en: "AI assist" },
  { start: productTourChapterById("production").start, ko: "협업·연재 관리", en: "Production" },
] as const;

export const PROBLEMS = [
  {
    icon: Layers,
    ko: { title: "도구 파편화", body: "대본, 콘티, 드로잉, 3D, 파일 공유, 일정이 전부 다른 앱에 흩어져 있어요." },
    en: { title: "Fragmented tools", body: "Scripts, storyboards, drawing, 3D, file sharing and schedules — all in different apps." },
  },
  {
    icon: UsersRound,
    ko: { title: "협업 손실", body: "누가 뭘 맡았고, 어떤 피드백이 오갔고, 뭐가 승인됐는지가 메신저와 파일 이름 속에 묻혀요. 그러다 보면 같은 작업을 두 번 하게 됩니다." },
    en: { title: "Collaboration loss", body: "Who owns what, which feedback was given, what got approved — it all sinks into messengers and file names, and the same work gets done twice." },
  },
  {
    icon: ShieldCheck,
    ko: { title: "연재 리스크", body: "회차가 얼마나 진행됐는지, 마감이 위험한지, 플랫폼 규격에 맞는지를 뒤늦게 알게 돼요. 품질도 일정도 흔들립니다." },
    en: { title: "Release risk", body: "You find out too late how far an episode has come, whether the deadline is at risk, or whether the file meets platform specs — and quality and schedule both wobble." },
  },
] as const;

/** 제작 현장의 파편화 지도. 카테고리마다 표준으로 굳은 도구가 따로 있고, 그 사이를 창작자가 오간다. */
export const LANDSCAPE = [
  { ko: { category: "전문 드로잉", tools: "클립스튜디오 · 포토샵 · 메디방" }, en: { category: "Pro drawing", tools: "Clip Studio · Photoshop · MediBang" } },
  { ko: { category: "3D 배경·소재", tools: "스케치업 · 에이콘3D · 블렌더" }, en: { category: "3D sets & assets", tools: "SketchUp · Acon3D · Blender" } },
  { ko: { category: "3D 포즈", tools: "Design Doll · Magic Poser" }, en: { category: "3D posing", tools: "Design Doll · Magic Poser" } },
  { ko: { category: "협업·관리", tools: "크레코(CRECO) · 메신저 · 드라이브 · 노션" }, en: { category: "Collaboration", tools: "CRECO · messengers · Drive · Notion" } },
  { ko: { category: "AI 보조", tools: "내 작품을 모르는 생성형 AI" }, en: { category: "AI assist", tools: "Generative AI that knows nothing about your work" } },
] as const;

/** 이름난 전문 드로잉 툴의 원산지 — 공식 점유율 통계가 없어 구조로 어림잡은 내용이며, 국산 전문 드로잉 툴은 없다. */
export const MARKET_DRAWING_TOOLS = [
  { ko: { tool: "클립스튜디오", origin: "일본(셀시스)" }, en: { tool: "Clip Studio", origin: "Japan (Celsys)" } },
  { ko: { tool: "포토샵", origin: "미국" }, en: { tool: "Photoshop", origin: "United States" } },
  { ko: { tool: "프로크리에이트", origin: "호주" }, en: { tool: "Procreate", origin: "Australia" } },
  { ko: { tool: "메디방 · 이비스", origin: "일본" }, en: { tool: "MediBang · ibis", origin: "Japan" } },
  { ko: { tool: "국산 전문 드로잉 툴", origin: "없음" }, en: { tool: "Korean professional drawing tool", origin: "None" } },
] as const;

export const MARKET_LEAD = {
  ko: "그런데 정작 웹툰 종주국인 한국에서 제작 표준은 일본 셀시스의 클립스튜디오예요(누적 5,000만 부 — 2025년 4월 공식 발표, 구독 ARR 46억 엔 초과). 이름난 전문 드로잉 툴을 놓고 보면 전부 외산이고, 국산 전문 드로잉 툴은 없어요.",
  en: "And yet, in Korea — the home of webtoons — the production standard is Japan's Clip Studio by Celsys (50 million copies cumulative, officially announced April 2025; subscription ARR above JPY 4.6 billion). Line up the well-known professional drawing tools and they are all foreign; there is no Korean professional drawing tool.",
} as const;

export const MARKET_GAP = {
  ko: "공식 점유율 통계가 따로 없어 구조로 어림잡은 수치지만, 전문 드로잉 코어는 사실상 전부 외산이고 국산은 0%에 가깝습니다. 국산 도구는 협업이나 소재 같은 주변에 머물러 있고, 기획부터 연재까지 잇는 제작 중심은 비어 있어요. ToonStudio가 들어가려는 자리가 여기입니다.",
  en: "There are no official share statistics, so this is a structural estimate — but the pro drawing core is effectively all foreign, and the Korean share is close to zero. Korean tools stay around the edges, in collaboration and assets, while the production core from planning to release sits empty. That is exactly where ToonStudio aims to be.",
} as const;

/** 왜 웹툰인가 — 두 가지 이유. */
export const WHY_WEBTOON = [
  { ko: "웹툰 제작 툴 시장은 클립스튜디오가 거의 독과점하고 있어, 클립스튜디오 하나와 경쟁할 수 있으면 어느 정도 시장 경쟁력을 확보할 수 있다고 봅니다.", en: "The webtoon production-tool market is almost a Clip Studio monopoly, so competing with Clip Studio alone can secure market competitiveness." },
  { ko: "웹툰은 분업화가 잘 된 산업이라 툴과 플랫폼의 사용성이 들어가기 좋습니다.", en: "Webtoons are a well-divided industry, so a tool and platform fit naturally into its workflow." },
] as const;

export const FLOW_STEPS = [
  { ko: "기획", en: "Plan" },
  { ko: "대본", en: "Script" },
  { ko: "콘티", en: "Storyboard" },
  { ko: "드로잉", en: "Draw" },
  { ko: "검수", en: "Review" },
  { ko: "연재·운영", en: "Release & run" },
] as const;

/** 제품 역량 다섯 가지. 이미지는 전부 제품 투어 제작 때 찍은 실제 제품 화면 캡처다. */
export const CAPABILITIES = [
  {
    id: "drawing",
    image: "/brand/product-tour/03-draw.png",
    href: "/studio/canvas",
    chapterStart: productTourChapterById("draw").start,
    icon: PenTool,
    stats: [
      { ko: "브러시·레이어·선택", en: "Brushes, layers and selection" },
      { ko: "스타일에 맞는 브러시", en: "Brushes for your style" },
      { ko: "브러시 실험 도구는 별도 제공", en: "Separate brush experiments" },
    ],
    ko: { title: "그리기와 보정", body: "브러시·레이어·선택·보정으로 작화를 이어갑니다. 고급 브러시 실험은 사용 환경과 도구의 준비 상태를 확인한 뒤 이용하세요.", cta: "캔버스 열기" },
    en: { title: "Drawing and adjustments", body: "Continue drawing with brushes, layers, selections and adjustments. Check your environment and tool readiness before using advanced brush experiments.", cta: "Open the canvas" },
  },
  {
    id: "three-d",
    image: "/brand/feature-captures/character-workbench.webp",
    href: "/studio/bg3d",
    chapterStart: productTourChapterById("three-d").start,
    icon: Boxes,
    stats: [
      { ko: "배경 선택", en: "Choose a setting" },
      { ko: "캐릭터 배치", en: "Place characters" },
      { ko: "원고에 연결", en: "Connect to your draft" },
      { ko: "소재별 이용 조건 확인", en: "Check each asset’s terms" },
    ],
    ko: { title: "3D 배경·캐릭터 준비", body: "배경 구도를 맞추고 캐릭터를 배치하는 도구를 모았어요. 소재의 이용 조건과 각 도구의 준비 상태를 확인하고, 실험 기능은 운영 기능과 구분해 사용하세요.", cta: "3D 배경" },
    en: { title: "Prepare 3D settings and characters", body: "Find tools for composing a setting and placing characters. Check asset terms and tool readiness, and distinguish experimental tools from production features.", cta: "Open the 3D studio" },
  },
  {
    id: "collaboration",
    image: "/brand/product-tour/07-production.png",
    href: "/production",
    chapterStart: productTourChapterById("production").start,
    icon: UsersRound,
    stats: [{ ko: "권한에 따른 공유", en: "Share with appropriate permissions" }],
    ko: { title: "실시간 협업·연재 관리", body: "원고 코멘트와 역할, 승인 기록, 일정을 작품별로 살펴봐요. 실제 공동 작업은 연결 상태와 참여자 권한을 확인한 뒤 이용해요.", cta: "연재 관리 열기" },
    en: { title: "Real-time collaboration", body: "Review comments, roles, approvals and schedules in the context of the same work. Check connection status and participant permissions before collaborating.", cta: "Open production" },
  },
  {
    id: "ai",
    image: "/brand/product-tour/06-ai.png",
    href: "/studio/ai-lab",
    chapterStart: productTourChapterById("assist").start,
    icon: Wand2,
    stats: [
      { ko: "사용할 AI와 비용 확인", en: "Check the AI provider and costs" },
      { ko: "결과·권리 직접 확인", en: "Review results and rights" },
    ],
    ko: { title: "AI 보조와 결과 확인", body: "작품에 맞는 AI 도구를 선택하고 실행 조건과 비용을 먼저 확인해요. 결과의 일관성·읽기 편함·이용 권한을 검토하는 일과 최종 승인은 사람이 맡습니다.", cta: "AI 도구 보기" },
    en: { title: "AI assistance and result review", body: "Choose AI tools for your work and check requirements and costs first. People remain responsible for reviewing consistency, readability and usage rights, and for final approval.", cta: "See AI tools" },
  },
  {
    id: "local-first",
    image: "/brand/product-tour/01-overview.png",
    href: "/about/technology",
    chapterStart: null,
    icon: Database,
    stats: [
      { ko: "이 브라우저에 임시 보관", en: "Temporary storage in this browser" },
      { ko: "원본 파일·개인 드라이브 별도 저장", en: "Separate file or personal-drive save" },
    ],
    ko: { title: "작업 보관과 별도 저장", body: "기기 내 임시 보관과 원본 파일 저장을 구분해 안내합니다. 기기를 옮기기 전에는 원본 파일이나 개인 드라이브에 별도로 저장하세요.", cta: "기술 자세히 보기" },
    en: { title: "Keep your work and save a copy", body: "Temporary device storage and saving an original file are different. Save a separate copy as a file or to your personal drive before changing devices.", cta: "Read the engineering hub" },
  },
] as const;

export const BUSINESS_MODEL = [
  { ko: { tier: "Free", body: "기획·드로잉·협업의 기본 흐름을 무료로 제공하고, AI는 크레딧 한도 안에서 이용하는 방향입니다. 사용 가능한 범위와 추가 비용은 실행 전에 확인합니다." }, en: { tier: "Free", body: "The plan is to offer the basic planning, drawing and collaboration flow for free, with AI use within credit limits. Check availability and additional costs before running AI." } },
  { ko: { tier: "개인 구독", body: "고급 제작 기능, 저장·버전 관리와 자동화를 묶은 개인 유료 플랜이에요. 개인 구독은 월 9,900원(20GB, 부가세 별도)이며, 과금은 2027년 6월부터 시작합니다." }, en: { tier: "Personal", body: "An individual paid plan bundling advanced tools, storage, versions and automation. Personal subscription is KRW 9,900 a month (20 GB, VAT excluded); billing starts June 2027." } },
  { ko: { tier: "Team", body: "팀의 권한·공정·자산 관리를 위한 플랜이에요. 팀 5석 월 29,000원(80GB), 팀 15석 월 79,000원(250GB), 부가세 별도이며, 과금은 2027년 6월부터 시작합니다. 제작사 요금은 월 99만 원으로 2년차에 엽니다." }, en: { tier: "Team", body: "Plans for team permissions, workflow and assets. Team 5 seats KRW 29,000 a month (80 GB) and 15 seats KRW 79,000 a month (250 GB), VAT excluded; billing starts June 2027. The studio plan is KRW 990,000 a month from year 2." } },
  { ko: { tier: "Marketplace", body: "향후 계획이에요. 브러시·소재·3D·템플릿을 사고팔고, 산 것은 제작 화면에 바로 갖다 쓰는 거래 수수료 모델로 준비하고 있어요. 아직 운영 중인 마켓은 아니에요." }, en: { tier: "Marketplace", body: "A future plan, not a running market: brushes, materials, 3D and templates traded on transaction fees, usable right in the studio." } },
] as const;

/** 고객 확보 계획 — 전문가·제작팀 검증 뒤에 도입 범위를 넓히며 확보 실적으로 표시하지 않는다. */
export const GTM_STEPS = [
  { ko: { title: "전문가·제작팀부터 검증해요", body: "작가 지망생 이상 전문가와 소규모 제작팀의 베타에서 실제 제작 흐름을 확인할 계획입니다. 커뮤니티와 카페는 전문 사용자 피드백을 받는 경로로 활용합니다." }, en: { title: "Validate with professional creators and teams", body: "We plan to test real production workflows with aspiring professionals and small production teams in beta. Communities and forums provide feedback from professional users." } },
  { ko: { title: "스튜디오 도입 조건을 확인해요", body: "분업 스튜디오·제작팀 대표에게 직접 소개하고, 파일 이동·검수 기록과 결제 의사를 확인할 계획입니다. 사용 근거가 쌓인 뒤 더 큰 전문팀으로 넓힙니다." }, en: { title: "Validate studio adoption", body: "We plan direct outreach to studio and production-team decision makers to examine file handoffs, review records and willingness to pay. Expansion to larger professional teams follows usage evidence." } },
  { ko: { title: "교육기관으로 확대를 검토해요", body: "교육기관은 초기 유입 경로가 아니라 확대 단계입니다. 제작 현장 검증 뒤 한 학기 시범 운영과 기관 도입을 검토할 계획입니다." }, en: { title: "Consider education after validation", body: "Education is an expansion stage. After validation in production settings, we plan to consider a semester-long pilot and institutional adoption." } },
] as const;

/** 아래 수치는 성과가 아니라 검증 목표다. */
export const VALIDATION_GOALS = [
  { value: "30명", ko: "무료 베타 창작자", en: "Free beta creators" },
  { value: "10명+", ko: "직무별 심층 인터뷰", en: "In-depth interviews by role" },
  { value: "3–6개월", ko: "유료로 쓸 의향 검증", en: "Willingness-to-pay validation" },
] as const;

/** 최종 제출 사업계획서 기준 중장기 매출 목표 — 목표이며 실적이 아니다. 과금은 2027년 6월부터 시작한다. */
export const REVENUE_GOALS = [
  { value: "0.37억 원", ko: "1년차 목표 매출 (~2027.11)", en: "Year 1 target revenue (~Nov 2027)" },
  { value: "3.35억 원", ko: "2년차 목표 매출 (~2028.11)", en: "Year 2 target revenue (~Nov 2028)" },
  { value: "12.70억 원", ko: "3년차 목표 매출 (~2029.11)", en: "Year 3 target revenue (~Nov 2029)" },
  { value: "28.90억 원", ko: "4년차 목표 매출 (~2030.11)", en: "Year 4 target revenue (~Nov 2030)" },
  { value: "50.46억 원", ko: "5년차 목표 매출 (~2031.11)", en: "Year 5 target revenue (~Nov 2031)" },
] as const;

export const ASKS = [
  { ko: "초기 창작자 코호트 연결", en: "Early creator cohort access" },
  { ko: "BM·가격 검증 조언", en: "Advice on model & pricing validation" },
  { ko: "콘텐츠 업계 네트워크", en: "Content industry network" },
  { ko: "후속 투자·정부 지원 연결", en: "Follow-on investment & public programs" },
] as const;

/** 예비 창업 도전자(김희준) 주요 경력. 출처는 본인 포트폴리오(heejun.cloud)이고, 근무 기간·연도는 사용자 지시로 넣지 않는다. */
export const FOUNDER_CAREER = [
  { ko: "배달의민족(우아한형제들) — 주문·결제·장바구니 구조를 설계하고 이끌었어요. 국내에서 처음으로 애플페이 결제를 붙였고, React로 갈아타며 번들을 70% 줄이고 성능은 30% 끌어올렸습니다.", en: "Baemin (Woowa Brothers) — designed and led the order, payment and cart architecture. Shipped Korea's first Apple Pay checkout, and cut the bundle by 70% while improving performance 30% in the move to React." },
  { ko: "스마일게이트 스토브 — 웹서비스개발팀 팀장으로 10명 팀을 이끌며 STOVE 플랫폼을 맡았어요.", en: "Smilegate STOVE — led a 10-person web service team running the STOVE platform." },
  { ko: "삼쩜삼(자비스앤빌런즈) — Tax그룹 FE 챕터 리드로 프론트엔드를 이끌었어요.", en: "Samjjeomsam (Jarvis & Villains) — front-end chapter lead in the Tax group." },
  { ko: "카카오 — 다음 메일 프론트엔드를 만들었어요.", en: "Kakao — built the Daum Mail front-end." },
  { ko: "엔씨소프트 — 모바일 퍼블리싱 플랫폼을 다뤘어요.", en: "NCSOFT — worked on the mobile publishing platform." },
] as const;

/** 10씬 발표 오버레이의 씬 제목 목록. */
export const IR_PRESENT_SCENE_TITLES = [
  { ko: "표지", en: "Cover" },
  { ko: "IR 영상", en: "IR film" },
  { ko: "문제", en: "Problem" },
  { ko: "경쟁 지형", en: "Landscape" },
  { ko: "솔루션", en: "Solution" },
  { ko: "차별화", en: "Differentiation" },
  { ko: "제품 역량", en: "Product" },
  { ko: "시장", en: "Market" },
  { ko: "비즈니스 모델·검증", en: "Model & validation" },
  { ko: "예비 창업 도전자·Ask", en: "Aspiring founder & ask" },
] as const;

/** 10씬 발표 오버레이의 네 가지 차별화 요약. */
export const DIFFERENTIATION_SLIDE_POINTS = [
  { ko: "아직 비어 있는 자리 — 브라우저 로컬 WebGPU·Wasm64(1 GiB 3D) + 전 공정 통합", en: "A position still open — browser-local WebGPU/Wasm64 (1 GiB 3D) + full workflow" },
  { ko: "WebGPU 7밴드 KM 분광 안료(₩0 자체 IP) · 클린룸 자체 제작 엔진 8종", en: "WebGPU 7-band KM spectral pigment (KRW 0 IP) · 8 cleanroom engines" },
  { ko: "베타 인프라 월 ₩0 (Cloudflare Static·R2 + 서울 onpod) · 상용 라이선스 590 통과 (2026-11-22 실측)", en: "KRW 0/mo beta infra (Cloudflare Static/R2 + Seoul onpod) · 590 license checks passed (measured 2026-11-22)" },
  { ko: "PostgreSQL 17 스키마 0133 (2026-11-22 실측) · 크로스-LLM 배포 매니페스트 · 웹툰식 분업 내장", en: "PostgreSQL 17 schema 0133 (measured 2026-11-22) · cross-LLM deploy manifest · webtoon workflow built in" },
] as const;

/** 본문 섹션의 네 가지 차별화 상세 카드. */
export const DIFFERENTIATION_POINTS = [
  {
    ko: { title: "아직 비어 있는 자리", body: "전문 도구는 데스크톱 앱에 있고, 협업 도구는 결과물을 관리하는 허브에 머물러 있어요. 브라우저에서 전문 드로잉부터 전 공정을 하나로 합친 자리는 아직 비어 있습니다." },
    en: { title: "A position still open", body: "Pro tools live in desktop apps, and collaboration tools stop at managing outputs. Nobody has yet put pro drawing and the whole process together in a browser." },
  },
  {
    ko: { title: "필압·질감 브러시 · WebGPU 스트로크 렌더링", body: "브러시의 필압·크기·질감을 조절하고 GPU 렌더링을 활용하는 제작 환경을 개발하고 있어요. 선택 가능한 브러시와 품질 검증 범위는 현재 제품에서 확인할 수 있습니다." },
    en: { title: "Pressure and texture brushes · WebGPU stroke rendering", body: "We are developing a production environment with adjustable brush pressure, size and texture, and GPU rendering. Check the current product for available brushes and their validation status." },
  },
  {
    ko: { title: "지망생 이상 전문 창작자부터 팀까지, 한곳에서 협업", body: "지금은 지망생 이상 전문 작가와 소규모 팀이 실제로 연재하는 흐름에 맞춰 설계하고 검증하고 있어요. 대규모 스튜디오로 넓히는 건 같은 구조를 키우는 일이라, 지원 설계와 로드맵 단계로 구분해 둡니다." },
    en: { title: "Collaboration in one place, from aspiring professionals to teams", body: "Right now we design and validate around how aspiring professionals and small teams actually publish. Growing to large studios means scaling the same structure — we keep that clearly marked as support design and roadmap." },
  },
  {
    ko: { title: "회차-공정-담당-승인, 웹툰식 분업 그대로", body: "웹툰 팀이 일하는 방식 그대로, 회차·공정·담당자·승인을 제품 구조에 넣었어요. 팀이 커져도 흐름이 흐트러지지 않습니다." },
    en: { title: "Division of labor, the webtoon way", body: "Episodes, processes, owners and approvals are built into the product, exactly the way webtoon teams already work — so the flow holds as the team grows." },
  },
] as const;

/** 투자자·심사위원 5대 핵심 방어 Q&A — ir-bizplan-shared-facts.ts 단일 정본을 공유한다. */
export const INVESTOR_QA_ITEMS = INVESTOR_DEFENSE_QA.map(({ ko, en }) => ({ ko, en }));

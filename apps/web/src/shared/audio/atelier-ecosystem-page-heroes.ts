/**
 * 발견·랭킹·컷·연재 프로덕션·리서치·생태계·계정·연동 24개 정적 라우트 Calm Atelier 히어로 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export type AtelierEcosystemHeroKey =
  | "discover-hub"
  | "ranking-transparent"
  | "news-editorial"
  | "reader-guide"
  | "catalog-insights"
  | "cuts-studio"
  | "production-landing"
  | "create-start"
  | "creator-showcase"
  | "market-seller"
  | "market-orders"
  | "early-access"
  | "research-hub"
  | "reference-assets"
  | "publishing-checklist"
  | "education-hub"
  | "collaboration-hub"
  | "fandom-cosplay"
  | "my-space"
  | "ai-settings"
  | "creator-growth-lab"
  | "integration-center"
  | "automation-hub"
  | "developer-platform";

export interface AtelierEcosystemHeroChip {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly valueKo: string;
  readonly valueEn: string;
}

export interface AtelierEcosystemPageHero {
  readonly key: AtelierEcosystemHeroKey;
  readonly route: string;
  readonly src: string;
  readonly width: 960;
  readonly height: 540;
  readonly altKo: string;
  readonly altEn: string;
  readonly eyebrowKo: string;
  readonly eyebrowEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly subtitleKo: string;
  readonly subtitleEn: string;
  readonly chips: readonly [
    AtelierEcosystemHeroChip,
    AtelierEcosystemHeroChip,
    AtelierEcosystemHeroChip,
  ];
}

export const ATELIER_ECOSYSTEM_PAGE_HEROES_24: Readonly<
  Record<AtelierEcosystemHeroKey, AtelierEcosystemPageHero>
> = Object.freeze({
  "discover-hub": {
    key: "discover-hub",
    route: "/discover",
    src: "/brand/atelier-page-heroes/discover-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 원목 독서대 위 황동 나침반과 리넨 표지 웹툰 단행본 일러스트",
    altEn: "Sunlit oak reading table with brass compass and linen-bound webtoon volumes",
    eyebrowKo: "취향 발견 아틀리에",
    eyebrowEn: "Discovery Atelier",
    titleKo: "장르·연재 주기·호흡으로 오늘 읽을 작품 찾기",
    titleEn: "Find tonight's read by genre, schedule, and pacing",
    subtitleKo: "복잡한 배너 대신 바로 펼쳐 볼 수 있는 큐레이션 선반으로 정리했어요.",
    subtitleEn: "Open curated shelves directly without noisy promotional banners.",
    chips: [
      { labelKo: "탐색 축", labelEn: "Axes", valueKo: "장르 · 호흡", valueEn: "Genre · Pace" },
      { labelKo: "진입 동선", labelEn: "Entry", valueKo: "1화 즉시 열기", valueEn: "Instant Ep. 1" },
      { labelKo: "로컬 보관", labelEn: "Local", valueKo: "최근 검색 유지", valueEn: "Saved Queries" },
    ],
  },
  "ranking-transparent": {
    key: "ranking-transparent",
    route: "/ranking",
    src: "/brand/atelier-page-heroes/ranking-transparent-hero.webp",
    width: 960,
    height: 540,
    altKo: "호두나무 3단 서가와 균형 잡힌 황동 저울이 놓인 차분한 전시 카운터 일러스트",
    altEn: "Walnut three-tier display counter beside a balanced brass scale in warm daylight",
    eyebrowKo: "투명 랭킹 기준",
    eyebrowEn: "Transparent Ranking",
    titleKo: "독자 호응 순위와 스폰서 슬롯을 엄격히 분리",
    titleEn: "Reader rankings strictly separated from sponsored slots",
    subtitleKo: "집계 산식과 표본 신뢰도를 누구나 직접 펼쳐 검증할 수 있어요.",
    subtitleEn: "Inspect scoring criteria and sample confidence openly at any time.",
    chips: [
      { labelKo: "집계 원칙", labelEn: "Policy", valueKo: "광고 분리", valueEn: "Ad-Separated" },
      { labelKo: "검증 공개", labelEn: "Formula", valueKo: "산식 투명 공개", valueEn: "Open Formula" },
      { labelKo: "비교 연동", labelEn: "Compare", valueKo: "1·2위 대조", valueEn: "Top-2 Diff" },
    ],
  },
  "news-editorial": {
    key: "news-editorial",
    route: "/news",
    src: "/brand/atelier-page-heroes/news-editorial-hero.webp",
    width: 960,
    height: 540,
    altKo: "먹물 병과 황동 문진, 정돈된 크림빛 지면이 놓인 편집 데스크 일러스트",
    altEn: "Quiet editorial desk with cream broadsheet folios, ink bottle, and brass weight",
    eyebrowKo: "웹툰 소식 브리프",
    eyebrowEn: "Editorial News Brief",
    titleKo: "연재 동향·공모전·업계 소식을 카테고리별로 정리",
    titleEn: "Follow serialization updates, contests, and industry news by category",
    subtitleKo: "출처와 날짜를 함께 표기해 필요한 헤드라인만 빠르게 훑어요.",
    subtitleEn: "Scan verified headlines with source and date labels at a glance.",
    chips: [
      { labelKo: "분류 필터", labelEn: "Filters", valueKo: "카테고리별", valueEn: "By Category" },
      { labelKo: "연결 작품", labelEn: "Linked", valueKo: "관련작 필터", valueEn: "Related Works" },
      { labelKo: "공유 링크", labelEn: "Share", valueKo: "조건 URL 복사", valueEn: "Copy Filter URL" },
    ],
  },
  "reader-guide": {
    key: "reader-guide",
    route: "/guide",
    src: "/brand/atelier-page-heroes/reader-guide-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 리본 책갈피가 꽂힌 펼쳐진 가이드북과 청자 찻잔이 놓인 원목 책상 일러스트",
    altEn: "Open cream handbook with forest-green ribbon and celadon teacup on cedar desk",
    eyebrowKo: "독자·점수 가이드",
    eyebrowEn: "Reader & Score Guide",
    titleKo: "랭킹 계산 방식과 신뢰 계수를 그림과 시뮬레이터로 이해",
    titleEn: "Understand ranking weights and trust factors visually",
    subtitleKo: "어려운 수식은 접어 두고 필요한 항목만 골라 직접 시험해 보세요.",
    subtitleEn: "Keep formulas folded and test parameters interactively only when needed.",
    chips: [
      { labelKo: "도식 안내", labelEn: "Diagrams", valueKo: "5대 핵심 도식", valueEn: "5 Core Diagrams" },
      { labelKo: "직접 계산", labelEn: "Simulator", valueKo: "점수 모의 실험", valueEn: "Score Simulator" },
      { labelKo: "가독성", labelEn: "Readability", valueKo: "단계별 접기", valueEn: "Folded Details" },
    ],
  },
  "catalog-insights": {
    key: "catalog-insights",
    route: "/insights",
    src: "/brand/atelier-page-heroes/catalog-insights-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 막대 블록과 황동 디바이더, 말린 도면이 정돈된 작업대 일러스트",
    altEn: "Oak studio table with carved wooden bar blocks, brass dividers, and rolled scrolls",
    eyebrowKo: "작품 트렌드 분석",
    eyebrowEn: "Catalog Insights",
    titleKo: "장르 분포·평점 흐름·연재 리듬을 한눈에 대조",
    titleEn: "Review genre balance, ratings, and serialization tempo at a glance",
    subtitleKo: "추정 지표와 실측 기준을 구분해 표시하고 요약 CSV로 저장해요.",
    subtitleEn: "Separate estimates from verified counts and export summaries as CSV.",
    chips: [
      { labelKo: "지표 구분", labelEn: "Clarity", valueKo: "추정값(≈) 명시", valueEn: "Marked Estimates" },
      { labelKo: "요약 저장", labelEn: "Export", valueKo: "CSV · 클립보드", valueEn: "CSV · Clipboard" },
      { labelKo: "연계 자료", labelEn: "Research", valueKo: "오픈 데이터 연결", valueEn: "Open Data Link" },
    ],
  },
  "cuts-studio": {
    key: "cuts-studio",
    route: "/cuts/studio",
    src: "/brand/atelier-page-heroes/cuts-studio-hero.webp",
    width: 960,
    height: 540,
    altKo: "세로 컷 분할 보드와 황동 T자, 딥펜, 수채 물감이 놓인 햇살 작업대 일러스트",
    altEn: "Vertical panel board on sunlit oak desk with brass T-square, nib pen, and washes",
    eyebrowKo: "세로 숏폼 컷 스튜디오",
    eyebrowEn: "Vertical Cuts Studio",
    titleKo: "회차 명장면을 9:16 세로 클립과 자막 호흡으로 재구성",
    titleEn: "Turn episode highlights into 9:16 vertical clips with timed captions",
    subtitleKo: "회차를 고르면 패널·자막·내레이션 호흡을 단계별 흐름으로 묶어 줘요.",
    subtitleEn: "Pick an episode to pair panels, captions, and pacing in three clean steps.",
    chips: [
      { labelKo: "출력 비율", labelEn: "Aspect", valueKo: "9:16 세로형", valueEn: "9:16 Vertical" },
      { labelKo: "음성 대본", labelEn: "Script", valueKo: "SSML 복사", valueEn: "SSML Copy" },
      { labelKo: "세부 조절", labelEn: "Tuning", valueKo: "접이식 엔진 설정", valueEn: "Folded Tuning" },
    ],
  },
  "production-landing": {
    key: "production-landing",
    route: "/production",
    src: "/brand/atelier-page-heroes/production-landing-hero.webp",
    width: 960,
    height: 540,
    altKo: "벽면 원고 일정 보드와 원목 연재 작업실 책상이 정돈된 밝은 스튜디오 일러스트",
    altEn: "Sunlit serialization studio with wall episode schedule board and oak workstations",
    eyebrowKo: "주간 연재 프로덕션",
    eyebrowEn: "Weekly Production Hub",
    titleKo: "원고 벽·마감 일정·검수 대기열을 한 화면에서 관리",
    titleEn: "Track manuscript wall, deadlines, and review queues in one desk",
    subtitleKo: "이번 주 마감 위험 작품부터 먼저 골라 보고 CSV로 팀과 공유해요.",
    subtitleEn: "Spot at-risk episodes first and share portfolio checklists as CSV.",
    chips: [
      { labelKo: "우선 보기", labelEn: "Priority", valueKo: "이번 주 원고 벽", valueEn: "Weekly Wall" },
      { labelKo: "협업 상태", labelEn: "Status", valueKo: "건강·위험 필터", valueEn: "Health Filters" },
      { labelKo: "자료 공유", labelEn: "Export", valueKo: "할 일 CSV 저장", valueEn: "Task CSV" },
    ],
  },
  "create-start": {
    key: "create-start",
    route: "/create",
    src: "/brand/atelier-page-heroes/create-start-hero.webp",
    width: 960,
    height: 540,
    altKo: "새 한지 스케치북과 원목 펜대, 황동 연필깎이가 놓인 아침 창작 책상 일러스트",
    altEn: "Morning creator starter desk with blank sketchpad, wooden dip pen, and brass sharpener",
    eyebrowKo: "게스트 즉시 시작",
    eyebrowEn: "Instant Guest Start",
    titleKo: "로그인 대기 없이 그림 또는 이야기부터 바로 열기",
    titleEn: "Open a canvas or story draft right away with no sign-in wall",
    subtitleKo: "로컬 브라우저에 먼저 저장되고 필요할 때만 보조 도구를 펼쳐 쓰세요.",
    subtitleEn: "Save locally first and expand optional starter tools only when helpful.",
    chips: [
      { labelKo: "진입 방식", labelEn: "Access", valueKo: "비차단 게스트", valueEn: "No-Wall Guest" },
      { labelKo: "저장 권위", labelEn: "Storage", valueKo: "로컬 우선 저장", valueEn: "Local-First" },
      { labelKo: "출발 선택", labelEn: "Paths", valueKo: "그림 · 이야기", valueEn: "Draw · Story" },
    ],
  },
  "creator-showcase": {
    key: "creator-showcase",
    route: "/showcase",
    src: "/brand/atelier-page-heroes/creator-showcase-hero.webp",
    width: 960,
    height: 540,
    altKo: "자연광 아래 원목 선반에 수채 캐릭터 초상 액자가 정렬된 갤러리 벽면 일러스트",
    altEn: "Sunlit gallery wall of matted watercolor character portraits on oak picture ledges",
    eyebrowKo: "창작자 작품 전시",
    eyebrowEn: "Creator Showcase",
    titleKo: "완성 원고와 공정 노트를 한눈에 둘러보는 아틀리에 갤러리",
    titleEn: "Browse finished episodes and craft notes in a calm gallery",
    subtitleKo: "장르·출처·태그 필터를 조합하고 현재 보기 조건을 링크나 CSV로 보관해요.",
    subtitleEn: "Combine genre, provenance, and tag filters and share the exact view.",
    chips: [
      { labelKo: "보기 조건", labelEn: "Filters", valueKo: "출처 · 태그 조합", valueEn: "Provenance · Tags" },
      { labelKo: "사양 기록", labelEn: "Spec", valueKo: "보기 사양 CSV", valueEn: "Spec CSV" },
      { labelKo: "참여 안내", labelEn: "Join", valueKo: "접이식 출품 서랍", valueEn: "Folded Submit" },
    ],
  },
  "market-seller": {
    key: "market-seller",
    route: "/market/seller",
    src: "/brand/atelier-page-heroes/market-seller-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 면끈으로 묶은 소재 소포와 황동 씰, 소품 블록이 정돈된 판매대 일러스트",
    altEn: "Tidy studio packaging counter with kraft parcels tied in forest-green cord and brass seal",
    eyebrowKo: "판매자 소재 패키징",
    eyebrowEn: "Seller Asset Packaging",
    titleKo: "브러시·3D 배경·효과음 패키지를 투명한 권리 표기와 함께 등록",
    titleEn: "Publish brushes, 3D sets, and sound packs with clear license notes",
    subtitleKo: "활동 포인트 리스팅·공동구매 목표·예상 정산표를 한곳에서 검증해요.",
    subtitleEn: "Verify listings, group-buy goals, and payout estimates in one desk.",
    chips: [
      { labelKo: "권리 검증", labelEn: "Rights", valueKo: "Rights BOM 연동", valueEn: "Rights BOM" },
      { labelKo: "공동구매", labelEn: "Group Buy", valueKo: "미달 시 100% 환불", valueEn: "Auto Refund" },
      { labelKo: "정산 모의", labelEn: "Payout", valueKo: "수수료 시뮬레이터", valueEn: "Fee Preview" },
    ],
  },
  "market-orders": {
    key: "market-orders",
    route: "/market/orders",
    src: "/brand/atelier-page-heroes/market-orders-hero.webp",
    width: 960,
    height: 540,
    altKo: "리넨 아카이브 상자와 황동 영수증 꽂이, 정돈된 원장이 놓인 데스크 일러스트",
    altEn: "Oak fulfillment desk with linen archive boxes, brass receipt spike, and cloth ledger",
    eyebrowKo: "주문 · 권리 영수증",
    eyebrowEn: "Orders & Entitlements",
    titleKo: "구매한 소재 영수증과 환불 반영 내역을 투명하게 보관",
    titleEn: "Keep asset receipts, refund adjustments, and licenses in clear order",
    subtitleKo: "상태·검색어·정렬 조건을 링크로 남기고 정산용 CSV로 내려받을 수 있어요.",
    subtitleEn: "Filter by status or keyword, keep URL state, and export order CSVs.",
    chips: [
      { labelKo: "금액 기준", labelEn: "Totals", valueKo: "환불 반영 집계", valueEn: "Net of Refunds" },
      { labelKo: "증빙 복사", labelEn: "Receipt", valueKo: "주문번호 원클릭", valueEn: "1-Click Order ID" },
      { labelKo: "정산 자료", labelEn: "Export", valueKo: "주문 내역 CSV", valueEn: "Orders CSV" },
    ],
  },
  "early-access": {
    key: "early-access",
    route: "/creator/early-access",
    src: "/brand/atelier-page-heroes/early-access-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 벨벳 양장본이 황동 독서대에 놓이고 밀랍 봉인 카드가 곁들여진 서재 일러스트",
    altEn: "Collector alcove with forest-green slipcase volume on brass stand and wax-sealed card",
    eyebrowKo: "회차 얼리액세스",
    eyebrowEn: "Episode Early Access",
    titleKo: "선공개 회차 기간과 무료 미리보기 컷 수를 작품별로 설정",
    titleEn: "Configure early-access windows and free preview cut counts per title",
    subtitleKo: "7·14·21·30일 프리셋으로 일정을 맞추고 정책 표를 CSV로 보관해요.",
    subtitleEn: "Apply 7, 14, 21, or 30-day presets and back up policy tables as CSV.",
    chips: [
      { labelKo: "미리보기", labelEn: "Preview", valueKo: "컷 구분선 미리보기", valueEn: "Cut Divider" },
      { labelKo: "기간 프리셋", labelEn: "Presets", valueKo: "7 · 14 · 21 · 30일", valueEn: "7–30 Days" },
      { labelKo: "정책 백업", labelEn: "Export", valueKo: "정책 목록 CSV", valueEn: "Policies CSV" },
    ],
  },
  "research-hub": {
    key: "research-hub",
    route: "/research",
    src: "/brand/atelier-page-heroes/research-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "건축 자료집과 은행잎, 황동 확대경, 도자기 머그가 놓인 리서치 책상 일러스트",
    altEn: "Quiet reference desk with architectural folios, ginkgo leaves, loupe, and ceramic mug",
    eyebrowKo: "창작 리서치 데스크",
    eyebrowEn: "Creator Research Desk",
    titleKo: "장면 고증·배경 출처·기획 노트를 로컬 작업공간에 정리",
    titleEn: "Organize scene references, citations, and story notes in one desk",
    subtitleKo: "검색·메모·보드를 탭으로 전환하고 리서치 브리프를 바로 내보내요.",
    subtitleEn: "Switch smoothly between search, notes, and board tabs and export briefs.",
    chips: [
      { labelKo: "작업 탭", labelEn: "Desk Tabs", valueKo: "5개 영역 전환", valueEn: "5 Desk Views" },
      { labelKo: "자동 보관", labelEn: "Local Save", valueKo: "브라우저 즉시 저장", valueEn: "Instant Local" },
      { labelKo: "브리프 출력", labelEn: "Export", valueKo: "브리프 파일 저장", valueEn: "Brief Export" },
    ],
  },
  "reference-assets": {
    key: "reference-assets",
    route: "/research/assets",
    src: "/brand/atelier-page-heroes/reference-assets-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 표본 서랍장에 직물 스와치, 목재 타일, 도자기 유약 칩이 정렬된 일러스트",
    altEn: "Wooden specimen cabinet displaying fabric swatches, timber tiles, and glaze chips",
    eyebrowKo: "레퍼런스 아틀라스",
    eyebrowEn: "Reference Atlas",
    titleKo: "박물관·공공 아카이브 원화에서 합법 자료와 출처를 바로 대조",
    titleEn: "Search museum and public archive references with provenance intact",
    subtitleKo: "한글 장면어 자동 변환과 다중 비교 표로 필요한 고증만 추려 내요.",
    subtitleEn: "Translate Korean scene queries automatically and compare selected plates.",
    chips: [
      { labelKo: "검색 지원", labelEn: "Query", valueKo: "한글 장면어 변환", valueEn: "KO Query Bridge" },
      { labelKo: "출처 기록", labelEn: "Rights", valueKo: "출처·비교 CSV", valueEn: "Source CSV" },
      { labelKo: "시각 보드", labelEn: "Moodboard", valueKo: "질감 아틀라스", valueEn: "Texture Atlas" },
    ],
  },
  "publishing-checklist": {
    key: "publishing-checklist",
    route: "/research/checklist",
    src: "/brand/atelier-page-heroes/publishing-checklist-hero.webp",
    width: 960,
    height: 540,
    altKo: "흰 면장갑과 황동 선폭 게이지, 인쇄 교정지가 정돈된 출고 검수대 일러스트",
    altEn: "Oak print inspection bench with cotton gloves, brass line gauge, and folded proofs",
    eyebrowKo: "연재·출판 준비실",
    eyebrowEn: "Publishing Preflight",
    titleKo: "6대 플랫폼 규격·원고 점검·권리 명세를 출고 전에 한 번에 확인",
    titleEn: "Check platform specs, manuscript readiness, and rights before upload",
    subtitleKo: "분류·완료 상태별로 걸러 보고 Markdown·CSV 체크리스트로 내려받아요.",
    subtitleEn: "Filter items by stage or status and export Markdown or CSV checklists.",
    chips: [
      { labelKo: "플랫폼 대조", labelEn: "Platforms", valueKo: "규격 매트릭스", valueEn: "Spec Matrix" },
      { labelKo: "진행률", labelEn: "Progress", valueKo: "실시간 체크 집계", valueEn: "Live Progress" },
      { labelKo: "문서 저장", labelEn: "Export", valueKo: "MD · CSV 지원", valueEn: "MD · CSV" },
    ],
  },
  "education-hub": {
    key: "education-hub",
    route: "/ecosystem/education",
    src: "/brand/atelier-page-heroes/education-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "관절 목각 인형과 석고 도형, 대나무 붓말이, 스케치북이 놓인 교육 작업대 일러스트",
    altEn: "Sunlit workshop table with wooden figure, plaster solids, brush roll, and sketchbooks",
    eyebrowKo: "창작 교육 디렉터리",
    eyebrowEn: "Creator Education Hub",
    titleKo: "대학·아카데미·실무 교육과정을 유형과 키워드로 비교",
    titleEn: "Compare university, academy, and studio training programs cleanly",
    subtitleKo: "세부 커리큘럼은 카드 안에서 펼쳐 보고 비교 표를 CSV로 저장해요.",
    subtitleEn: "Expand curriculum details per card and export comparison sheets as CSV.",
    chips: [
      { labelKo: "유형 분류", labelEn: "Types", valueKo: "대학 · 전문과정", valueEn: "Program Types" },
      { labelKo: "공유 링크", labelEn: "Share", valueKo: "검색 조건 복사", valueEn: "Copy Search URL" },
      { labelKo: "비교 저장", labelEn: "Export", valueKo: "기관 비교 CSV", valueEn: "Compare CSV" },
    ],
  },
  "collaboration-hub": {
    key: "collaboration-hub",
    route: "/ecosystem/collaboration",
    src: "/brand/atelier-page-heroes/collaboration-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "네 자리 원목 제도 책상이 중앙 잉크 트레이로 연결된 공동 작업실 일러스트",
    altEn: "Bright four-seat oak drafting studio linked by a shared ink and pencil tray",
    eyebrowKo: "팀 분업·협업 허브",
    eyebrowEn: "Studio Collaboration Hub",
    titleKo: "포지션별 파트너 탐색부터 제안 기록·공동 작업까지 한 흐름으로 연결",
    titleEn: "Connect partner discovery, proposals, and shared workspace in one flow",
    subtitleKo: "협업 유형 필터로 맞는 동료를 찾고 공개 목록과 제안 현황을 CSV로 관리해요.",
    subtitleEn: "Filter partners by role and export public rosters or proposals as CSV.",
    chips: [
      { labelKo: "작업 화면", labelEn: "Screens", valueKo: "탐색 · 제안 · 공동", valueEn: "Find · Propose" },
      { labelKo: "안전 안내", labelEn: "Access", valueKo: "공개 열람 우선", valueEn: "Public Browse" },
      { labelKo: "기록 저장", labelEn: "Export", valueKo: "목록 · 제안 CSV", valueEn: "Roster CSV" },
    ],
  },
  "fandom-cosplay": {
    key: "fandom-cosplay",
    route: "/ecosystem/fandom",
    src: "/brand/atelier-page-heroes/fandom-cosplay-hero.webp",
    width: 960,
    height: 540,
    altKo: "비단 원단 견본과 채색 가면, 자수틀이 정갈하게 놓인 팬덤 공예 테이블 일러스트",
    altEn: "Serene craft table showing silk costume swatches, painted masks, and embroidery hoops",
    eyebrowKo: "팬덤 · 코스프레 공간",
    eyebrowEn: "Fandom & Cosplay Hub",
    titleKo: "촬영 동의·크레딧 표기 기준 안에서 작품 팬덤과 행사 소식을 공유",
    titleEn: "Share cosplay, fan events, and credits with clear consent norms",
    subtitleKo: "범위 버튼과 작품 태그로 피드를 좁히고 참여 체크리스트를 CSV로 받아요.",
    subtitleEn: "Filter feeds by scope or work tag and download consent checklists as CSV.",
    chips: [
      { labelKo: "핵심 원칙", labelEn: "Norms", valueKo: "촬영 동의 우선", valueEn: "Consent First" },
      { labelKo: "피드 필터", labelEn: "Scope", valueKo: "범위 · 작품 태그", valueEn: "Scope · Tag" },
      { labelKo: "기준표", labelEn: "Checklist", valueKo: "체크리스트 CSV", valueEn: "Checklist CSV" },
    ],
  },
  "my-space": {
    key: "my-space",
    route: "/my",
    src: "/brand/atelier-page-heroes/my-space-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 원목 창가 책상 위 리넨 노트와 붓꽂이, 작은 고사리 화분 일러스트",
    altEn: "Sunlit wooden window nook with walnut desk, linen journal, brush cup, and fern",
    eyebrowKo: "내 작업·독서 허브",
    eyebrowEn: "Personal Space Hub",
    titleKo: "이어 보던 작품과 최근 원고를 한곳에서 바로 다시 열기",
    titleEn: "Resume recent reads, saved shelves, and active drafts from one hub",
    subtitleKo: "기기 로컬 기록을 우선 보여 주고 필요한 바로가기와 기록 CSV를 정리했어요.",
    subtitleEn: "Keep local activity first with clear shortcuts and one-click CSV export.",
    chips: [
      { labelKo: "바로가기", labelEn: "Shortcuts", valueKo: "6대 핵심 공간", valueEn: "6 Core Tiles" },
      { labelKo: "로컬 보관", labelEn: "Local", valueKo: "기기 기록 우선", valueEn: "Device First" },
      { labelKo: "기록 백업", labelEn: "Export", valueKo: "활동 기록 CSV", valueEn: "Activity CSV" },
    ],
  },
  "ai-settings": {
    key: "ai-settings",
    route: "/settings/ai",
    src: "/brand/atelier-page-heroes/ai-settings-hero.webp",
    width: 960,
    height: 540,
    altKo: "밝은 알라바스터 상판 위 황동 다이얼과 원목 토글 블록, 유리 잉크병 일러스트",
    altEn: "Alabaster tray holding brushed-brass rotary dials, wooden toggles, and ink vials",
    eyebrowKo: "AI 제어 · 가드레일",
    eyebrowEn: "AI Controls & Guardrails",
    titleKo: "무료 기본 모델·개인 키·어시스턴트 연결을 한 화면에서 직접 통제",
    titleEn: "Control free defaults, personal keys, and assistant links directly",
    subtitleKo: "원고별 보조 기능과 비용 경계를 투명하게 나누어 관리할 수 있어요.",
    subtitleEn: "Manage per-manuscript assist rules and billing boundaries clearly.",
    chips: [
      { labelKo: "기본 동작", labelEn: "Default", valueKo: "자동 무료 AI 우선", valueEn: "Free Default" },
      { labelKo: "구역 이동", labelEn: "Sections", valueKo: "모델 · 어시스턴트", valueEn: "Models · Assist" },
      { labelKo: "설정 백업", labelEn: "Export", valueKo: "설정 요약 CSV", valueEn: "Summary CSV" },
    ],
  },
  "creator-growth-lab": {
    key: "creator-growth-lab",
    route: "/studio/growth",
    src: "/brand/atelier-page-heroes/creator-growth-lab-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 가득한 온실 작업대에 단계별로 자라는 토분 묘목과 스케치북 일러스트",
    altEn: "Sunlit greenhouse desk with ascending clay seedlings, sketchbooks, and brass calipers",
    eyebrowKo: "독자 전환 · 성장 실험",
    eyebrowEn: "Creator Growth Lab",
    titleKo: "클릭률만이 아닌 완독·구독 흐름을 함께 비교하는 실험 기록장",
    titleEn: "Evaluate completion and retention alongside clicks in calm experiments",
    subtitleKo: "5렌즈 진단과 대본 호흡 시뮬레이터로 다음 회차 개선안을 차분히 검증해요.",
    subtitleEn: "Pair 5-lens diagnostics with script pacing previews before publishing.",
    chips: [
      { labelKo: "평가 원칙", labelEn: "Principle", valueKo: "완독·구독 동시 검토", valueEn: "Read + Retain" },
      { labelKo: "진단 도구", labelEn: "Tools", valueKo: "5렌즈 · 호흡 모의", valueEn: "5-Lens · Pacing" },
      { labelKo: "실험 기록", labelEn: "Export", valueKo: "실험 결과 CSV", valueEn: "Results CSV" },
    ],
  },
  "integration-center": {
    key: "integration-center",
    route: "/settings/integrations",
    src: "/brand/atelier-page-heroes/integration-center-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 작업대 위 정교하게 맞물린 황동 연결 고리와 리넨 케이블 일러스트",
    altEn: "Minimalist oak workbench displaying interlocking brass joinery rings and braided cords",
    eyebrowKo: "외부 도구 연동 센터",
    eyebrowEn: "Integration Center",
    titleKo: "계정 잔액 조회 없이 안전한 외부 창작·구독 도구만 선택 연결",
    titleEn: "Connect trusted creative services safely without reading account balances",
    subtitleKo: "서비스 찾기·연결 안내·실행 상태를 화면별로 나누어 혼선을 줄였어요.",
    subtitleEn: "Separate discovery, setup guides, and runtime status into focused views.",
    chips: [
      { labelKo: "안전 원칙", labelEn: "Safety", valueKo: "결제·잔액 미조회", valueEn: "No Balance Read" },
      { labelKo: "실행 필터", labelEn: "Filter", valueKo: "즉시 실행 가능만", valueEn: "Executable Only" },
      { labelKo: "목록 보관", labelEn: "Export", valueKo: "연동 현황 CSV", valueEn: "Status CSV" },
    ],
  },
  "automation-hub": {
    key: "automation-hub",
    route: "/automation",
    src: "/brand/atelier-page-heroes/automation-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "황동 기계식 메트로놈과 나무 릴레이 블록, 아카이브 폴더가 놓인 책상 일러스트",
    altEn: "Sunlit desk with brass mechanical metronome, wooden relay blocks, and folders",
    eyebrowKo: "자동화 레시피 허브",
    eyebrowEn: "Automation Recipe Hub",
    titleKo: "반복 백업·마감 알림·출고 점검 레시피를 검증 후 켜고 끄기",
    titleEn: "Validate and toggle backup, deadline, and preflight recipes safely",
    subtitleKo: "전체 레시피 사전 검증과 JSON·CSV 내보내기로 변경 이력을 투명하게 남겨요.",
    subtitleEn: "Validate every recipe upfront and archive configurations as JSON or CSV.",
    chips: [
      { labelKo: "사전 점검", labelEn: "Validation", valueKo: "전체 레시피 검증", valueEn: "Validate All" },
      { labelKo: "소유 범위", labelEn: "Scope", valueKo: "작업자 권한 격리", valueEn: "Owner-Scoped" },
      { labelKo: "백업 형식", labelEn: "Export", valueKo: "JSON · CSV", valueEn: "JSON · CSV" },
    ],
  },
  "developer-platform": {
    key: "developer-platform",
    route: "/developers",
    src: "/brand/atelier-page-heroes/developer-platform-hero.webp",
    width: 960,
    height: 540,
    altKo: "등각 격자 도면과 황동 컴퍼스, 정밀 금속 블록이 놓인 설계 제도대 일러스트",
    altEn: "Architectural oak drafting table with isometric grid paper, brass compass, and metal block",
    eyebrowKo: "개발자 API · 웹훅 계약",
    eyebrowEn: "Developer API & Webhooks",
    titleKo: "HMAC 서명 웹훅 계약과 첫 요청 코드를 한곳에서 확인·테스트",
    titleEn: "Inspect HMAC-signed webhook contracts and starter curl calls in one desk",
    subtitleKo: "API 계약, 시작 안내, 연결 미리보기를 탭으로 분리하고 사양을 CSV로 저장해요.",
    subtitleEn: "Switch between API contracts, quickstart, and live previews with CSV export.",
    chips: [
      { labelKo: "서명 검증", labelEn: "Security", valueKo: "HMAC-SHA256", valueEn: "HMAC-SHA256" },
      { labelKo: "빠른 시작", labelEn: "Starter", valueKo: "curl 원클릭 복사", valueEn: "1-Click curl" },
      { labelKo: "계약 보관", labelEn: "Export", valueKo: "엔드포인트 CSV", valueEn: "Contract CSV" },
    ],
  },
});

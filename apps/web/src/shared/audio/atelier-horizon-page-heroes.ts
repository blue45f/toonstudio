/**
 * 태그·랜덤·레퍼런스·컷 리워드·캐릭터 챗·타임랩스·창작자·분기 컷툰·협업·오픈 아카이브·
 * 환경 설정·역할 워크스페이스·알림·뉴스레터·API 키·기능·투어·이벤트·기술·도움말·상태
 * 24개 정적 라우트 Calm Atelier 히어로 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export type AtelierHorizonHeroKey =
  | "tags-index"
  | "random-pick"
  | "catalog-references"
  | "cuts-rewards"
  | "character-chat"
  | "timelapse-gallery"
  | "creator-directory"
  | "branching-cuttoon"
  | "hiring-positions"
  | "global-books"
  | "open-creation"
  | "content-packs"
  | "account-settings"
  | "role-workspace"
  | "notification-settings"
  | "notification-center"
  | "my-newsletters"
  | "api-key-hub"
  | "features-overview"
  | "product-tour"
  | "events-hub"
  | "technology-overview"
  | "help-center"
  | "service-status";

export interface AtelierHorizonHeroChip {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly valueKo: string;
  readonly valueEn: string;
}

export interface AtelierHorizonPageHero {
  readonly key: AtelierHorizonHeroKey;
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
  readonly disclosureLabelKo: string;
  readonly disclosureLabelEn: string;
  readonly chips: readonly [
    AtelierHorizonHeroChip,
    AtelierHorizonHeroChip,
    AtelierHorizonHeroChip,
  ];
}

export interface ResolvedAtelierHorizonHeroCopy {
  readonly imageSrc: string;
  readonly imageAlt: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly disclosureLabel: string;
  readonly chips: readonly { readonly label: string; readonly value: string }[];
}

export const ATELIER_HORIZON_PAGE_HEROES_24: Readonly<
  Record<AtelierHorizonHeroKey, AtelierHorizonPageHero>
> = Object.freeze({
  "tags-index": {
    key: "tags-index",
    route: "/tags",
    src: "/brand/atelier-page-heroes/tags-index-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 원목 선반 위에 황동 분류 태그와 식물 표본 카드가 정돈된 일러스트",
    altEn: "Sunlit oak catalog tray holding botanical brass tags and pressed wildflower swatches",
    eyebrowKo: "분위기·소재 태그 색인",
    eyebrowEn: "Mood & Motif Tag Index",
    titleKo: "분위기와 키워드 조합으로 작품 결 바로 좁히기",
    titleEn: "Narrow stories quickly by mood and motif tags",
    subtitleKo: "복잡한 설명 대신 원하는 태그를 바로 눌러 해당 연재작 목록으로 이동해요.",
    subtitleEn: "Select matching tags directly to open curated webtoon shelves without clutter.",
    disclosureLabelKo: "태그 묶음·정렬 기준 안내",
    disclosureLabelEn: "Tag grouping & sorting guide",
    chips: [
      { labelKo: "탐색 방식", labelEn: "Browse", valueKo: "태그 즉시 필터", valueEn: "Instant Filter" },
      { labelKo: "정렬 축", labelEn: "Sort", valueKo: "인기 · 가나다", valueEn: "Popular · A-Z" },
      { labelKo: "이동 경로", labelEn: "Path", valueKo: "작품 목록 직결", valueEn: "Direct Catalog" },
    ],
  },
  "random-pick": {
    key: "random-pick",
    route: "/random",
    src: "/brand/atelier-page-heroes/random-pick-hero.webp",
    width: 960,
    height: 540,
    altKo: "삼나무 탁자 위 원목 다면체 주사위와 펼쳐진 리넨 만화 소책자, 찻잔 일러스트",
    altEn: "Warm cedar table with carved wooden discovery dice, linen comic booklets, and teacup",
    eyebrowKo: "우연한 첫 화 추천",
    eyebrowEn: "Serendipity Pick",
    titleKo: "고를 고민 없이 오늘의 새 연재작 바로 펼치기",
    titleEn: "Open a fresh episode right away without browsing fatigue",
    subtitleKo: "조건을 좁히거나 한 번 뽑기로 뜻밖의 취향 작품을 가볍게 만나 보세요.",
    subtitleEn: "Roll once or narrow mood filters to land on a fitting series effortlessly.",
    disclosureLabelKo: "추천 추출·필터 기준 보기",
    disclosureLabelEn: "Selection & filter notes",
    chips: [
      { labelKo: "시작 속도", labelEn: "Speed", valueKo: "원클릭 추천", valueEn: "One-Click Roll" },
      { labelKo: "선택 보조", labelEn: "Filters", valueKo: "장르 · 상태 지정", valueEn: "Genre · Status" },
      { labelKo: "독서 연동", labelEn: "Reader", valueKo: "1화 바로 이동", valueEn: "Open Episode 1" },
    ],
  },
  "catalog-references": {
    key: "catalog-references",
    route: "/references",
    src: "/brand/atelier-page-heroes/catalog-references-hero.webp",
    width: 960,
    height: 540,
    altKo: "황동 문진으로 눌러 둔 식물·건축 참고 도판이 펼쳐진 조용한 아카이브 책상 일러스트",
    altEn: "Quiet archive desk displaying open botanical and architectural reference folios under brass weights",
    eyebrowKo: "작화 참고 도판 서고",
    eyebrowEn: "Reference Plate Library",
    titleKo: "출처가 확인된 배경·소품 참고 자료를 한눈에 탐색",
    titleEn: "Explore source-verified background and prop references",
    subtitleKo: "라이선스 표시와 출처 링크를 함께 확인해 안심하고 작화 고증에 활용해요.",
    subtitleEn: "Review attribution and license markers alongside every reference plate.",
    disclosureLabelKo: "출처 표기·탐색 흐름 안내",
    disclosureLabelEn: "Attribution & browsing guide",
    chips: [
      { labelKo: "출처 투명성", labelEn: "Source", valueKo: "라이선스 병기", valueEn: "License Shown" },
      { labelKo: "분류 탐색", labelEn: "Search", valueKo: "키워드 · 유형", valueEn: "Keyword · Kind" },
      { labelKo: "고증 활용", labelEn: "Use", valueKo: "보관 · 링크 복사", valueEn: "Save · Copy Link" },
    ],
  },
  "cuts-rewards": {
    key: "cuts-rewards",
    route: "/cuts/rewards",
    src: "/brand/atelier-page-heroes/cuts-rewards-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 리본을 묶은 원목 보관함과 황동 메달, 세로 콘티 묶음이 놓인 작업대 일러스트",
    altEn: "Sunlit oak desk holding a forest-green ribboned keepsake box, brass medallions, and storyboard strips",
    eyebrowKo: "컷 리워드 정산 기준",
    eyebrowEn: "Cuts Rewards Ledger",
    titleKo: "세로 컷 반응과 창작자 보상 산정 내역을 투명하게 확인",
    titleEn: "Track vertical cut engagement and reward breakdowns clearly",
    subtitleKo: "정산 구분 필터로 회차별 기여도와 지급 상태를 깔끔하게 대조해요.",
    subtitleEn: "Filter settlement buckets to compare episode contribution and payout status.",
    disclosureLabelKo: "정산 산정 기준·데모 안내",
    disclosureLabelEn: "Reward calculation & demo notes",
    chips: [
      { labelKo: "집계 기준", labelEn: "Basis", valueKo: "구분별 투명 필터", valueEn: "Transparent Filter" },
      { labelKo: "확인 범위", labelEn: "Scope", valueKo: "컷별 기여도", valueEn: "Per-Cut Share" },
      { labelKo: "기록 관리", labelEn: "Ledger", valueKo: "정산 내역 대조", valueEn: "Ledger Check" },
    ],
  },
  "character-chat": {
    key: "character-chat",
    route: "/character-chat",
    src: "/brand/atelier-page-heroes/character-chat-hero.webp",
    width: 960,
    height: 540,
    altKo: "도자기 찻잔 두 개와 수채 캐릭터 스케치, 작은 황동 종이 놓인 햇살 살롱 책상 일러스트",
    altEn: "Sunlit illustration salon desk with two ceramic teacups, character watercolor sketches, and a brass bell",
    eyebrowKo: "작품 캐릭터 살롱",
    eyebrowEn: "Character Dialogue Salon",
    titleKo: "세계관 설정과 말투를 지키는 작품 캐릭터 대화 공간",
    titleEn: "Converse with story characters grounded in canonical lore",
    subtitleKo: "원작 설정집 기준을 유지하면서 가볍게 질문을 주고받고 장면을 상상해요.",
    subtitleEn: "Exchange calm in-world messages while keeping canonical character voice intact.",
    disclosureLabelKo: "대화 안전 원칙·로어북 안내",
    disclosureLabelEn: "Safety & lorebook notes",
    chips: [
      { labelKo: "설정 준수", labelEn: "Canon", valueKo: "로어북 연동", valueEn: "Lorebook Grounded" },
      { labelKo: "대화 집중", labelEn: "Focus", valueKo: "입력창 우선 배치", valueEn: "Composer First" },
      { labelKo: "안전 경계", labelEn: "Safety", valueKo: "원작 보호 규칙", valueEn: "Creator Guardrails" },
    ],
  },
  "timelapse-gallery": {
    key: "timelapse-gallery",
    route: "/community/timelapses",
    src: "/brand/atelier-page-heroes/timelapse-gallery-hero.webp",
    width: 960,
    height: 540,
    altKo: "밑그림부터 채색까지 네 단계 그림과 황동 모래시계가 놓인 원목 이젤 작업대 일러스트",
    altEn: "Wooden easel bench showing four progressive ink-to-watercolor drawing stages beside a brass hourglass",
    eyebrowKo: "작화 공정 타임랩스",
    eyebrowEn: "Craft Timelapse Gallery",
    titleKo: "밑그림부터 채색까지 그림이 완성되는 과정을 한눈에 감상",
    titleEn: "Watch pages come together from first sketch to final color",
    subtitleKo: "편집한 순서를 빠르게 이어 보여 주는 짧은 영상이에요. 참고할 부분만 골라 봐요.",
    subtitleEn: "Short clips that replay a page's edit steps in order, so you can pick out what helps.",
    disclosureLabelKo: "영상·필터 사용 안내",
    disclosureLabelEn: "Clip & filter notes",
    chips: [
      { labelKo: "영상 내용", labelEn: "Clips", valueKo: "편집 순서 빨리 보기", valueEn: "Edit Steps, Sped Up" },
      { labelKo: "탐색 필터", labelEn: "Filters", valueKo: "검색 · 정렬 · 내 기록", valueEn: "Search · Sort · Mine" },
      { labelKo: "공유 링크", labelEn: "Share", valueKo: "조건 URL 복사", valueEn: "Copy Filter URL" },
    ],
  },
  "creator-directory": {
    key: "creator-directory",
    route: "/creators",
    src: "/brand/atelier-page-heroes/creator-directory-hero.webp",
    width: 960,
    height: 540,
    altKo: "호두나무 포트폴리오 수납장과 도자기 필통, 식물 액자가 정돈된 한국 작업실 복도 일러스트",
    altEn: "Sunlit Korean creator studio hallway lined with walnut portfolio cubbies and botanical leaf frames",
    eyebrowKo: "공개 창작자 디렉터리",
    eyebrowEn: "Public Creator Directory",
    titleKo: "역할·전문 분야·협업 가능 여부로 함께할 창작자 찾기",
    titleEn: "Find collaborators by role, craft specialty, and availability",
    subtitleKo: "공개 동의된 프로필과 포트폴리오만 정리해 필요한 조건으로 빠르게 좁혀요.",
    subtitleEn: "Browse opt-in creator profiles and portfolios with clear specialty filters.",
    disclosureLabelKo: "공개 동의·프로필 표시 기준",
    disclosureLabelEn: "Opt-in visibility & sorting notes",
    chips: [
      { labelKo: "검색 기준", labelEn: "Filters", valueKo: "직무 · 전문 · 협업", valueEn: "Role · Craft · Open" },
      { labelKo: "정보 보호", labelEn: "Privacy", valueKo: "공개 동의분만 노출", valueEn: "Opt-In Only" },
      { labelKo: "공유 기능", labelEn: "Share", valueKo: "조건 링크 복사", valueEn: "Copy Filter Link" },
    ],
  },
  "branching-cuttoon": {
    key: "branching-cuttoon",
    route: "/studio/branching-cuttoon",
    src: "/brand/atelier-page-heroes/branching-cuttoon-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 제도판 위 분기 나무 블록과 빈 만화 컷 프레임이 초록 실로 연결된 일러스트",
    altEn: "Sunlit oak drafting table with branching wooden tiles linking blank comic panel frames via green thread",
    eyebrowKo: "분기형 컷툰 실험실",
    eyebrowEn: "Branching Cuttoon Lab",
    titleKo: "독자 선택에 따라 장면이 갈라지는 분기 흐름 설계",
    titleEn: "Design and preview interactive branching comic episodes",
    subtitleKo: "장면 노드와 선택지 연결을 로컬에서 편집하고 막다른 길을 바로 점검해요.",
    subtitleEn: "Author branching scenes locally, check dead ends, and play-test routes instantly.",
    disclosureLabelKo: "로컬 보관 범위 · JSON 내보내기 안내",
    disclosureLabelEn: "Local draft scope & JSON export guide",
    chips: [
      { labelKo: "작업 모드", labelEn: "Modes", valueKo: "편집 · 미리 읽기", valueEn: "Edit · Preview" },
      { labelKo: "구조 점검", labelEn: "Audit", valueKo: "막다른 길 검출", valueEn: "Dead-End Check" },
      { labelKo: "보관 방식", labelEn: "Storage", valueKo: "로컬 · JSON 백업", valueEn: "Local · JSON" },
    ],
  },
  "hiring-positions": {
    key: "hiring-positions",
    route: "/collaborate/positions",
    src: "/brand/atelier-page-heroes/hiring-positions-hero.webp",
    width: 960,
    height: 540,
    altKo: "네 자리 원목 회의 탁자 위에 펼쳐진 포트폴리오와 네 가지 색 역할 블록이 놓인 일러스트",
    altEn: "Four-seat sunlit studio meeting table with open portfolios and wooden role blocks",
    eyebrowKo: "공개 협업 포지션",
    eyebrowEn: "Open Studio Positions",
    titleKo: "선화·채색·3D 배경·식자 공개 모집 조건을 한눈에 비교",
    titleEn: "Compare open lineart, coloring, 3D background, and lettering roles",
    subtitleKo: "회차 컷수 기준 단가 범위와 작업 조건을 확인하고 원공고에서 바로 지원해요.",
    subtitleEn: "Review per-episode cut rates and role requirements before applying directly.",
    disclosureLabelKo: "비중개 원칙 · 단가 참고 안내",
    disclosureLabelEn: "Direct-apply & rate guide",
    chips: [
      { labelKo: "직무 기준", labelEn: "Roles", valueKo: "4대 분업 포지션", valueEn: "4 Studio Roles" },
      { labelKo: "단가 기준", labelEn: "Rates", valueKo: "60 · 70 · 85컷", valueEn: "60 · 70 · 85 Cuts" },
      { labelKo: "자료 보관", labelEn: "Export", valueKo: "조건 CSV · 링크", valueEn: "CSV · Link Copy" },
    ],
  },
  "global-books": {
    key: "global-books",
    route: "/research/books",
    src: "/brand/atelier-page-heroes/global-books-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 창가 서점 책상 위에 천 표지 그래픽 노블과 황동 천구의가 놓인 일러스트",
    altEn: "Sunlit international comic bookshop reading window with cloth-bound editions and brass armillary globe",
    eyebrowKo: "글로벌 도서·판본 탐색",
    eyebrowEn: "Global Book & Edition Lookup",
    titleKo: "해외 단행본·ISBN·원서 서지를 공개 서지 출처로 교차 확인",
    titleEn: "Cross-check international editions and ISBNs across open book catalogs",
    subtitleKo: "Open Library·Google Books·openBD 서지를 한 번에 찾아 출처 보드에 담아요.",
    subtitleEn: "Search Open Library, Google Books, and openBD together and save verified citations.",
    disclosureLabelKo: "서지 제공처 · 저작권 참고 안내",
    disclosureLabelEn: "Catalog sources & metadata notes",
    chips: [
      { labelKo: "연동 서지", labelEn: "Sources", valueKo: "3대 공개 카탈로그", valueEn: "3 Open Catalogs" },
      { labelKo: "결과 정리", labelEn: "Board", valueKo: "보드 저장 · CSV", valueEn: "Board · CSV" },
      { labelKo: "원문 연결", labelEn: "Links", valueKo: "원문 서지 바로가기", valueEn: "Direct Source" },
    ],
  },
  "open-creation": {
    key: "open-creation",
    route: "/research/open-creation",
    src: "/brand/atelier-page-heroes/open-creation-hero.webp",
    width: 960,
    height: 540,
    altKo: "삼나무 공구함과 펼쳐진 빈 한지 두루마리, 먹물 병과 올리브 가지가 놓인 공방 일러스트",
    altEn: "Bright community craft bench with cedar toolboxes, blank hanji scrolls, ink pots, and olive twigs",
    eyebrowKo: "오픈 창작 재료 워크벤치",
    eyebrowEn: "Open Creation Workbench",
    titleKo: "공공 저작물·CC0 소재를 모아 나만의 제작 브리프로 정리",
    titleEn: "Collect public-domain assets and assemble reusable creation briefs",
    subtitleKo: "무료 공개 제공처에서 찾은 참고 자료를 순서대로 담고 출처 CSV로 보관해요.",
    subtitleEn: "Curate verified public-domain sources in sequence and export clean attribution CSVs.",
    disclosureLabelKo: "무료 검색 규칙 · 캐시·비용 안내",
    disclosureLabelEn: "Free search rules & cache notes",
    chips: [
      { labelKo: "소재 범위", labelEn: "Assets", valueKo: "공공 · CC0 출처", valueEn: "Public · CC0" },
      { labelKo: "보드 정원", labelEn: "Board", valueKo: "최대 60건 정리", valueEn: "Up to 60 Items" },
      { labelKo: "외부 전송", labelEn: "Privacy", valueKo: "메모 로컬 보관", valueEn: "Local Notes Only" },
    ],
  },
  "content-packs": {
    key: "content-packs",
    route: "/research/packs",
    src: "/brand/atelier-page-heroes/content-packs-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 리본으로 묶은 리넨 소재 번들과 미니어처 건축 모형, 색 견본이 정돈된 선반 일러스트",
    altEn: "Artist supply shelf holding linen-wrapped theme bundles, miniature architectural models, and swatch cards",
    eyebrowKo: "주제별 고증 콘텐츠 팩",
    eyebrowEn: "Themed Reference Packs",
    titleKo: "박물관 공개 소장품과 시대 배경 묶음으로 준비 시간 단축",
    titleEn: "Speed up worldbuilding with curated open-access museum packs",
    subtitleKo: "공개 이용 표시가 확인된 소장품만 골라 마크다운 브리프와 CSV로 내려받아요.",
    subtitleEn: "Filter verified open-access museum collections and export Markdown briefs or CSVs.",
    disclosureLabelKo: "무료 제작 방식 · 소장품 이용 안내",
    disclosureLabelEn: "Open-access pack & usage guide",
    chips: [
      { labelKo: "검증 출처", labelEn: "Museums", valueKo: "AIC · CMA · Met", valueEn: "AIC · CMA · Met" },
      { labelKo: "내보내기", labelEn: "Export", valueKo: "브리프 MD · CSV", valueEn: "Brief MD · CSV" },
      { labelKo: "비용 조건", labelEn: "Cost", valueKo: "추가 키·과금 없음", valueEn: "Zero Extra Keys" },
    ],
  },
  "account-settings": {
    key: "account-settings",
    route: "/settings",
    src: "/brand/atelier-page-heroes/account-settings-hero.webp",
    width: 960,
    height: 540,
    altKo: "호두나무 조절 트레이 위에 황동 다이얼과 원목 슬라이더, 리넨 수첩이 놓인 일러스트",
    altEn: "Serene walnut studio console tray holding brushed-brass knobs, wooden sliders, and linen notebook",
    eyebrowKo: "작업실 환경 설정",
    eyebrowEn: "Atelier Preferences",
    titleKo: "화면 테마·언어·계정 환경을 한곳에서 차분히 정돈",
    titleEn: "Configure display theme, language, and account preferences calmly",
    subtitleKo: "자주 바꾸는 항목만 탭별로 앞단에 두고 세부 조정은 접어 두었어요.",
    subtitleEn: "Keep everyday preferences upfront by tab while folding advanced controls away.",
    disclosureLabelKo: "설정 저장 범위 · 탭 구성 안내",
    disclosureLabelEn: "Preference scope & tab overview",
    chips: [
      { labelKo: "화면 맞춤", labelEn: "Display", valueKo: "테마 · 글꼴 · 대비", valueEn: "Theme · Type · Contrast" },
      { labelKo: "접이식 정리", labelEn: "Clarity", valueKo: "고급 항목 숨김", valueEn: "Folded Advanced" },
      { labelKo: "바로 찾기", labelEn: "Finder", valueKo: "키워드 빠른 이동", valueEn: "Quick Jump" },
    ],
  },
  "role-workspace": {
    key: "role-workspace",
    route: "/settings/role",
    src: "/brand/atelier-page-heroes/role-workspace-hero.webp",
    width: 960,
    height: 540,
    altKo: "딥펜·수채 팔레트·콘티 카드 세 가지 모듈 원목 트레이가 나란히 놓인 작업대 일러스트",
    altEn: "Sunlit Korean artist workstation with three modular oak desk trays for ink, color, and storyboards",
    eyebrowKo: "역할별 작업실 구성",
    eyebrowEn: "Role Workspace Setup",
    titleKo: "독자·1인 작가·팀 역할에 맞춰 꼭 필요한 메뉴만 앞단에 배치",
    titleEn: "Tailor visible workspace menus for readers, solo creators, or teams",
    subtitleKo: "내 역할과 활동 프로필을 고르면 불필요한 도구를 줄여 작업 집중도를 높여요.",
    subtitleEn: "Pick your primary role and profile defaults to trim unused chrome automatically.",
    disclosureLabelKo: "역할 전환 · 프로필 반영 안내",
    disclosureLabelEn: "Role switching & profile notes",
    chips: [
      { labelKo: "역할 맞춤", labelEn: "Roles", valueKo: "독자 · 작가 · 팀", valueEn: "Reader · Solo · Team" },
      { labelKo: "메뉴 단순화", labelEn: "Focus", valueKo: "필요 도구 우선", valueEn: "Focused Chrome" },
      { labelKo: "즉시 전환", labelEn: "Switch", valueKo: "저장 즉시 반영", valueEn: "Instant Apply" },
    ],
  },
  "notification-settings": {
    key: "notification-settings",
    route: "/settings/notifications",
    src: "/brand/atelier-page-heroes/notification-settings-hero.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 창턱 위 작은 황동 탁상 종과 접힌 리넨 천, 나뭇잎 그림자 일러스트",
    altEn: "Calm alabaster window ledge with a small brushed-brass desk bell and folded linen cloth",
    eyebrowKo: "알림 수신 제어",
    eyebrowEn: "Notification Controls",
    titleKo: "작화 몰입을 깨지 않도록 꼭 필요한 소식만 골라 받기",
    titleEn: "Choose only the alerts you need so drawing focus stays intact",
    subtitleKo: "종류별 수신 스위치와 방해 금지 시간대를 한눈에 점검하고 바꿀 수 있어요.",
    subtitleEn: "Toggle categories individually and set quiet hours in one calm view.",
    disclosureLabelKo: "채널별 전달 · 방해 금지 안내",
    disclosureLabelEn: "Channel delivery & quiet hours guide",
    chips: [
      { labelKo: "세부 제어", labelEn: "Granular", valueKo: "항목별 ON/OFF", valueEn: "Per-Topic Toggle" },
      { labelKo: "집중 보호", labelEn: "Focus", valueKo: "방해 금지 시간", valueEn: "Quiet Hours" },
      { labelKo: "즉시 저장", labelEn: "Save", valueKo: "변경 상태 표시", valueEn: "Live Status" },
    ],
  },
  "notification-center": {
    key: "notification-center",
    route: "/notifications",
    src: "/brand/atelier-page-heroes/notification-center-hero.webp",
    width: 960,
    height: 540,
    altKo: "깨끗한 크림 봉투와 식물 왁스 씰이 정돈된 원목 서신 정리대 일러스트",
    altEn: "Tidy oak correspondence desk with wooden letter rack, cream envelopes, and botanical wax seal",
    eyebrowKo: "통합 알림 센터",
    eyebrowEn: "Notification Inbox",
    titleKo: "연재 마감·댓글·협업 피드백을 유형별로 차분히 확인",
    titleEn: "Review deadlines, reader comments, and team feedback by category",
    subtitleKo: "유형 필터와 일괄 읽음 정리로 중요한 협업 요청을 놓치지 않아요.",
    subtitleEn: "Filter inbox categories and mark items read cleanly so key updates stand out.",
    disclosureLabelKo: "필터 분류 · 보관 주기 안내",
    disclosureLabelEn: "Filter categories & retention notes",
    chips: [
      { labelKo: "유형 분류", labelEn: "Filters", valueKo: "8종 빠른 필터", valueEn: "8 Quick Filters" },
      { labelKo: "읽음 관리", labelEn: "Triage", valueKo: "안 읽은 항목 우선", valueEn: "Unread Focus" },
      { labelKo: "설정 연결", labelEn: "Controls", valueKo: "수신 규칙 직결", valueEn: "Direct Rules" },
    ],
  },
  "my-newsletters": {
    key: "my-newsletters",
    route: "/newsletter",
    src: "/brand/atelier-page-heroes/my-newsletters-hero.webp",
    width: 960,
    height: 540,
    altKo: "삼끈으로 묶은 크림빛 인쇄 소식지와 도자기 주전자, 황동 편지칼이 놓인 아침 책상 일러스트",
    altEn: "Warm morning studio desk holding folded cream print journals tied with twine beside a ceramic teapot",
    eyebrowKo: "창작 뉴스레터 서재",
    eyebrowEn: "Creator Newsletters",
    titleKo: "구독 중인 작가 소식지와 연재 레터를 한곳에서 관리",
    titleEn: "Manage subscribed creator letters and issue history in one shelf",
    subtitleKo: "읽고 싶은 연재 노트만 깔끔하게 모아 보고 필요할 때 발행 작성으로 이어가요.",
    subtitleEn: "Keep followed serialization letters organized and jump to drafting when ready.",
    disclosureLabelKo: "작가 발행 시작 · 구독 안내",
    disclosureLabelEn: "Publishing & subscription notes",
    chips: [
      { labelKo: "구독 정리", labelEn: "Shelf", valueKo: "작가별 모음", valueEn: "By Creator" },
      { labelKo: "발행 연동", labelEn: "Publish", valueKo: "새 레터 바로 쓰기", valueEn: "Quick Compose" },
      { labelKo: "수신 제어", labelEn: "Delivery", valueKo: "언제든 해지 가능", valueEn: "Easy Unsubscribe" },
    ],
  },
  "api-key-hub": {
    key: "api-key-hub",
    route: "/settings/api-keys",
    src: "/brand/atelier-page-heroes/api-key-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 벨벳 안감의 호두나무 보관함 안에 황동 열쇠 세 개가 가지런히 놓인 일러스트",
    altEn: "Open walnut lockbox on sunlit alabaster table revealing three brushed-brass keys on forest-green velvet",
    eyebrowKo: "개인 API 키 보관소",
    eyebrowEn: "Personal API Key Vault",
    titleKo: "로컬 저장 경계와 키별 권한을 투명하게 통제하는 보안 허브",
    titleEn: "Control local key storage boundaries and per-provider scopes safely",
    subtitleKo: "등록한 키의 용도·보관 위치·전송 시점을 먼저 확인하고 언제든 즉시 삭제해요.",
    subtitleEn: "Inspect each key's purpose, storage location, and outbound boundary before saving.",
    disclosureLabelKo: "보안 경계 · 과금 예방 안내",
    disclosureLabelEn: "Security boundary & spend guard",
    chips: [
      { labelKo: "보관 원칙", labelEn: "Storage", valueKo: "로컬 경계 분리", valueEn: "Local Boundary" },
      { labelKo: "전송 범위", labelEn: "Scope", valueKo: "명시 호출 시만", valueEn: "Explicit Calls Only" },
      { labelKo: "즉시 회수", labelEn: "Revoke", valueKo: "원클릭 키 삭제", valueEn: "One-Click Clear" },
    ],
  },
  "features-overview": {
    key: "features-overview",
    route: "/features",
    src: "/brand/atelier-page-heroes/features-overview-hero.webp",
    width: 960,
    height: 540,
    altKo: "제도판, 3D 미니어처 무대, 먹물 수납장, 독서 코너가 어우러진 햇살 작업실 전경 일러스트",
    altEn: "Panoramic sunlit Korean atelier showing drafting bench, miniature 3D stage, ink cabinet, and reading nook",
    eyebrowKo: "전체 기능 지도",
    eyebrowEn: "Full Feature Atlas",
    titleKo: "2D 작화·3D 배경·VRM 포저·출고 검수까지 한 흐름으로 연결",
    titleEn: "Connect 2D drawing, 3D staging, VRM posing, and export checks in one flow",
    subtitleKo: "각 기능이 실제 연재 공정의 어느 단계를 돕는지 시각 맵으로 빠르게 파악해요.",
    subtitleEn: "See where each tool fits in the episode workflow through a calm visual map.",
    disclosureLabelKo: "핵심 공정별 바로가기 안내",
    disclosureLabelEn: "Workflow stage guide",
    chips: [
      { labelKo: "작화 통합", labelEn: "Studio", valueKo: "2D · 3D · 오디오", valueEn: "2D · 3D · Audio" },
      { labelKo: "저작권 검수", labelEn: "Rights", valueKo: "Rights BOM 자동", valueEn: "Rights BOM Gate" },
      { labelKo: "진입 방식", labelEn: "Entry", valueKo: "설치 없이 웹 시작", valueEn: "Instant Web Start" },
    ],
  },
  "product-tour": {
    key: "product-tour",
    route: "/product-tour",
    src: "/brand/atelier-page-heroes/product-tour-hero.webp",
    width: 960,
    height: 540,
    altKo: "연필 스케치북에서 천 표지 완성 단행본까지 도구가 단계별로 놓인 작업실 입구 탁자 일러스트",
    altEn: "Sunlit studio entrance table arranging tools step by step from pencil sketchpad to finished comic book",
    eyebrowKo: "첫 방문 3분 투어",
    eyebrowEn: "3-Minute Guided Tour",
    titleKo: "스케치 한 장에서 출고 검수까지 툰스튜디오 흐름 체험",
    titleEn: "Walk through ToonStudio from first sketch to final export check",
    subtitleKo: "로그인 없이도 핵심 도구의 작동 순서와 로컬 저장 구조를 한눈에 살펴봐요.",
    subtitleEn: "Preview core workflow steps and local-first durability with no sign-in wall.",
    disclosureLabelKo: "단계별 체험 경로 안내",
    disclosureLabelEn: "Tour step highlights",
    chips: [
      { labelKo: "체험 방식", labelEn: "Tour", valueKo: "단계별 시각 카드", valueEn: "Visual Step Cards" },
      { labelKo: "계정 조건", labelEn: "Access", valueKo: "게스트 즉시 체험", valueEn: "Guest Ready" },
      { labelKo: "로컬 권위", labelEn: "Storage", valueKo: "브라우저 우선 저장", valueEn: "Local-First" },
    ],
  },
  "events-hub": {
    key: "events-hub",
    route: "/events",
    src: "/brand/atelier-page-heroes/events-hub-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 이젤과 리넨 배너, 따뜻한 종이 등이 준비된 햇살 정원 작업실 파빌리온 일러스트",
    altEn: "Sunlit Korean garden studio pavilion prepared for a creator gathering with wooden easels and paper lanterns",
    eyebrowKo: "창작 이벤트 · 공모전",
    eyebrowEn: "Creator Events & Contests",
    titleKo: "진행 중인 창작 챌린지·공모전·시즌 일정을 한곳에서 확인",
    titleEn: "Follow active drawing challenges, contests, and seasonal schedules",
    subtitleKo: "마감 일정과 참가 조건을 깔끔한 카드 흐름으로 정리해 필요한 행사만 골라 봐요.",
    subtitleEn: "Scan deadlines and entry rules cleanly so you focus only on events that fit.",
    disclosureLabelKo: "참여 조건 · 일정 확인 안내",
    disclosureLabelEn: "Participation & schedule notes",
    chips: [
      { labelKo: "행사 분류", labelEn: "Events", valueKo: "공모전 · 챌린지", valueEn: "Contests · Challenges" },
      { labelKo: "일정 표시", labelEn: "Dates", valueKo: "마감 기준 정렬", valueEn: "Deadline Sorted" },
      { labelKo: "참여 진입", labelEn: "Entry", valueKo: "공고 상세 직결", valueEn: "Direct Details" },
    ],
  },
  "technology-overview": {
    key: "technology-overview",
    route: "/about/technology",
    src: "/brand/atelier-page-heroes/technology-overview-hero.webp",
    width: 960,
    height: 540,
    altKo: "투명 유리 프리즘 렌즈와 황동 기어, 정밀 제도 도구가 놓인 햇살 건축 작업대 일러스트",
    altEn: "Sunlit precision workshop table holding glass prism lenses, brass gears, and fine drafting tools",
    eyebrowKo: "엔진 · 아키텍처 소개",
    eyebrowEn: "Engine & Architecture",
    titleKo: "로컬 우선 저장과 60fps 캔버스 권위를 지키는 기술 설계",
    titleEn: "Engineering behind local-first durability and 60fps canvas authority",
    subtitleKo: "브라우저 안에서 SQLite WASM·OPFS·3D 렌더가 어떻게 맞물리는지 투명하게 공개해요.",
    subtitleEn: "Inspect how SQLite WASM, OPFS storage, and 3D rendering coordinate in the browser.",
    disclosureLabelKo: "핵심 기술 계층 요약",
    disclosureLabelEn: "Core engine layers summary",
    chips: [
      { labelKo: "입력 권위", labelEn: "Canvas", valueKo: "60fps 저지연 렌더", valueEn: "60fps Low-Latency" },
      { labelKo: "저장 엔진", labelEn: "Durability", valueKo: "SQLite WASM · OPFS", valueEn: "SQLite WASM · OPFS" },
      { labelKo: "검증 공개", labelEn: "Proof", valueKo: "엔지니어링 아틀라스", valueEn: "Engineering Atlas" },
    ],
  },
  "help-center": {
    key: "help-center",
    route: "/help",
    src: "/brand/atelier-page-heroes/help-center-hero.webp",
    width: 960,
    height: 540,
    altKo: "색인된 삼나무 안내서와 황동 스탠드, 도자기 찻잔, 로즈메리가 놓인 안내 데스크 일러스트",
    altEn: "Welcoming sunlit studio concierge desk with indexed handbooks, brass lamp, porcelain teacup, and rosemary",
    eyebrowKo: "도움말 · 문제 해결",
    eyebrowEn: "Help & Troubleshooting",
    titleKo: "자주 묻는 질문과 작업 복구 절차를 빠르게 찾기",
    titleEn: "Find answers and recovery steps quickly without wading through walls of text",
    subtitleKo: "증상별 해결 방법과 지원 문의 경로를 짧은 질문 카드로 정리해 두었어요.",
    subtitleEn: "Scan concise symptom-based answers and jump straight to support when needed.",
    disclosureLabelKo: "빠른 해결 팁 · 문의 안내",
    disclosureLabelEn: "Quick troubleshooting & support notes",
    chips: [
      { labelKo: "검색 탐색", labelEn: "Search", valueKo: "질문 즉시 필터", valueEn: "Instant FAQ Filter" },
      { labelKo: "복구 안내", labelEn: "Recovery", valueKo: "저장·백업 점검", valueEn: "Draft Recovery" },
      { labelKo: "문의 연결", labelEn: "Support", valueKo: "상태 · 문의 직결", valueEn: "Status · Contact" },
    ],
  },
  "service-status": {
    key: "service-status",
    route: "/status",
    src: "/brand/atelier-page-heroes/service-status-hero.webp",
    width: 960,
    height: 540,
    altKo: "황동 크로노미터와 수평계, 유리 기압계가 안정적으로 놓인 햇살 관측 데스크 일러스트",
    altEn: "Calm observatory oak desk featuring a steady brass marine chronometer, spirit level, and glass barometer",
    eyebrowKo: "실시간 서비스 상태",
    eyebrowEn: "Live Service Status",
    titleKo: "웹·API·저장소 가동 현황과 점검 이력을 투명하게 공개",
    titleEn: "Monitor web, API, and storage uptime plus maintenance notices openly",
    subtitleKo: "오류 발생 시 재시도와 로컬 작업 보호 방법을 같은 화면에서 바로 확인해요.",
    subtitleEn: "Check live component health, retry probes, and verify local draft safety in one view.",
    disclosureLabelKo: "상태 점검 기준 · 로컬 보호 안내",
    disclosureLabelEn: "Health check & local safety notes",
    chips: [
      { labelKo: "점검 대상", labelEn: "Scope", valueKo: "웹 · API · 스토리지", valueEn: "Web · API · Storage" },
      { labelKo: "실시간 갱신", labelEn: "Refresh", valueKo: "즉시 재확인 지원", valueEn: "On-Demand Retry" },
      { labelKo: "작업 안전", labelEn: "Offline", valueKo: "로컬 초안 유지", valueEn: "Local Drafts Safe" },
    ],
  },
});

export function resolveAtelierHorizonHeroLocale(
  key: AtelierHorizonHeroKey,
  lang: string,
): ResolvedAtelierHorizonHeroCopy {
  const hero = ATELIER_HORIZON_PAGE_HEROES_24[key];
  const ko = lang.startsWith("ko");
  return {
    imageSrc: hero.src,
    imageAlt: ko ? hero.altKo : hero.altEn,
    eyebrow: ko ? hero.eyebrowKo : hero.eyebrowEn,
    title: ko ? hero.titleKo : hero.titleEn,
    subtitle: ko ? hero.subtitleKo : hero.subtitleEn,
    disclosureLabel: ko ? hero.disclosureLabelKo : hero.disclosureLabelEn,
    chips: hero.chips.map((chip) => ({
      label: ko ? chip.labelKo : chip.labelEn,
      value: ko ? chip.valueKo : chip.valueEn,
    })),
  };
}

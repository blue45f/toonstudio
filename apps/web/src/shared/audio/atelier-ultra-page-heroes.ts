/**
 * 마켓 장바구니·클라우드 보관함·보유 소재·핏 랩·셀러·스토어프런트·비즈니스·브랜드 필름·
 * 사업 계획·경쟁 비교·멤버십·고유 기능·아키텍처·모듈 아틀라스·용어집·플레이북·벤치마크·
 * 기술 쇼케이스·스토리 도구·펜카페·연출 실습·따라 그리기·컷 연출·연재 캘린더
 * 24개 정적 라우트 Calm Atelier 시각화 히어로 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export type AtelierUltraHeroKey =
  | "market-cart-basket"
  | "market-cloud-vault"
  | "market-owned-shelf"
  | "market-fit-workbench"
  | "market-seller-counter"
  | "market-creator-booth"
  | "atelier-business-desk"
  | "atelier-brand-cinema"
  | "atelier-business-blueprint"
  | "atelier-compare-scales"
  | "atelier-membership-charter"
  | "atelier-signature-craft"
  | "eng-system-blueprint"
  | "eng-module-atlas"
  | "eng-lexicon-folio"
  | "eng-craft-playbook"
  | "eng-benchmark-lab"
  | "eng-tech-showcase"
  | "story-tools-desk"
  | "pencafe-salon-lounge"
  | "atelier-craft-recipes"
  | "trace-practice-sheet"
  | "panel-direction-study"
  | "release-calendar-folio";

export interface AtelierUltraHeroChip {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly valueKo: string;
  readonly valueEn: string;
}

export interface AtelierUltraPageHero {
  readonly key: AtelierUltraHeroKey;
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
    AtelierUltraHeroChip,
    AtelierUltraHeroChip,
    AtelierUltraHeroChip,
  ];
}

export interface ResolvedAtelierUltraHeroCopy {
  readonly imageSrc: string;
  readonly imageAlt: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly disclosureLabel: string;
  readonly chips: readonly { readonly label: string; readonly value: string }[];
}

export const ATELIER_ULTRA_PAGE_HEROES_24: Readonly<
  Record<AtelierUltraHeroKey, AtelierUltraPageHero>
> = Object.freeze({
  "market-cart-basket": {
    key: "market-cart-basket",
    route: "/market/cart",
    src: "/brand/atelier-page-heroes/market-cart-basket-hero.webp",
    width: 960,
    height: 540,
    altKo: "묶인 붓 두루마리와 도자기 안료가 담긴 오크 장바구니 일러스트",
    altEn: "Sunlit oak studio basket holding tied brush rolls and ceramic pigment jars",
    eyebrowKo: "마켓 장바구니",
    eyebrowEn: "Asset Basket",
    titleKo: "담아 둔 소재와 이용 범위 점검",
    titleEn: "Review Selected Assets & Terms",
    subtitleKo: "무료 소재 일괄 수령과 유료 항목별 결제 이동을 깔끔히 정리합니다.",
    subtitleEn: "Claim free assets together and open individual checkouts cleanly.",
    disclosureLabelKo: "장바구니 이용 안내",
    disclosureLabelEn: "Cart guide",
    chips: [
      { labelKo: "무료 수령", labelEn: "Free Batch", valueKo: "한 번에 담기", valueEn: "Claim at once" },
      { labelKo: "보관 방식", labelEn: "Storage", valueKo: "계정 연동", valueEn: "Account synced" },
      { labelKo: "권리 확인", labelEn: "License", valueKo: "항목별 표시", valueEn: "Per-item terms" },
    ],
  },
  "market-cloud-vault": {
    key: "market-cloud-vault",
    route: "/market/library",
    src: "/brand/atelier-page-heroes/market-cloud-vault-hero.webp",
    width: 960,
    height: 540,
    altKo: "삼나무 평면 서랍장에 정리된 창작 소재 보관함 일러스트",
    altEn: "Sunlit cedar flat-file archive room storing indexed studio asset folios",
    eyebrowKo: "내 소재 보관함",
    eyebrowEn: "Cloud Library",
    titleKo: "소장한 소재를 스튜디오로 즉시 설치",
    titleEn: "Install Owned Assets into Studio",
    subtitleKo: "새 릴리스가 있는 소재만 골라 보고 빠른 미리보기로 확인합니다.",
    subtitleEn: "Filter assets with new updates and inspect releases via quick preview.",
    disclosureLabelKo: "보관함 관리 안내",
    disclosureLabelEn: "Library notes",
    chips: [
      { labelKo: "상태 구분", labelEn: "Views", valueKo: "소장·보관됨", valueEn: "Owned & archived" },
      { labelKo: "업데이트", labelEn: "Updates", valueKo: "새 릴리스 필터", valueEn: "New release filter" },
      { labelKo: "목록 보관", labelEn: "Export", valueKo: "CSV 받기", valueEn: "CSV export" },
    ],
  },
  "market-owned-shelf": {
    key: "market-owned-shelf",
    route: "/market/manage",
    src: "/brand/atelier-page-heroes/market-owned-shelf-hero.webp",
    width: 960,
    height: 540,
    altKo: "대나무 붓과 유리 잉크병, 목재 소품이 정리된 작업실 선반 일러스트",
    altEn: "Tidy sunlit studio shelf holding brushes, ink jars, and architectural props",
    eyebrowKo: "패키지 관리",
    eyebrowEn: "Release Shelf",
    titleKo: "내가 게시한 소재 패키지 공개 관리",
    titleEn: "Manage Published Asset Releases",
    subtitleKo: "공개·비공개 전환과 일괄 상태 정리를 한 화면에서 처리합니다.",
    subtitleEn: "Toggle public listings and inspect release manifests from one shelf.",
    disclosureLabelKo: "게시·버전 안내",
    disclosureLabelEn: "Release notes",
    chips: [
      { labelKo: "버전 정책", labelEn: "Immutability", valueKo: "불변 릴리스", valueEn: "Immutable tags" },
      { labelKo: "일괄 관리", labelEn: "Bulk", valueKo: "선택 공개·내림", valueEn: "Bulk toggle" },
      { labelKo: "미리보기", labelEn: "Preview", valueKo: "행별 즉시 확인", valueEn: "Row preview" },
    ],
  },
  "market-fit-workbench": {
    key: "market-fit-workbench",
    route: "/market/fit",
    src: "/brand/atelier-page-heroes/market-fit-workbench-hero.webp",
    width: 960,
    height: 540,
    altKo: "소재 견본과 미니어처 건축 모형, 황동 캘리퍼스가 놓인 작업대 일러스트",
    altEn: "Precision sunlit testing table with texture swatches and wooden house model",
    eyebrowKo: "소재 맞춤 랩",
    eyebrowEn: "Asset Fit Lab",
    titleKo: "내 원고에 어울리는지 미리 올려보기",
    titleEn: "Test Asset Compatibility Live",
    subtitleKo: "선화 굵기와 장면 톤에 맞춰 본 뒤 스튜디오로 바로 적용합니다.",
    subtitleEn: "Overlay assets onto your scene and brush canvas before applying.",
    disclosureLabelKo: "적합성 판정 기준",
    disclosureLabelEn: "Fit check notes",
    chips: [
      { labelKo: "장면 합성", labelEn: "Overlay", valueKo: "실시간 확인", valueEn: "Live composite" },
      { labelKo: "직접 테스트", labelEn: "Canvas", valueKo: "브러시 획 시험", valueEn: "Stroke trial" },
      { labelKo: "필터", labelEn: "Filter", valueKo: "조건 일치·차단", valueEn: "Ready & blocked" },
    ],
  },
  "market-seller-counter": {
    key: "market-seller-counter",
    route: "/market/seller",
    src: "/brand/atelier-page-heroes/market-seller-counter-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 실로 묶인 브러시 세트와 황동 저울이 놓인 판매자 작업대 일러스트",
    altEn: "Creator shop workbench displaying wrapped brush kits and brass sealing stamp",
    eyebrowKo: "판매자 센터",
    eyebrowEn: "Seller Studio",
    titleKo: "소재 등록부터 공동구매·정산 시뮬레이션까지",
    titleEn: "Listings, Group Buys & Payouts",
    subtitleKo: "작업 화면 메뉴로 리스팅·공동구매·정산 계산기를 깔끔히 전환합니다.",
    subtitleEn: "Switch cleanly between listings, group buys, and net payout tools.",
    disclosureLabelKo: "판매자 운영 기준",
    disclosureLabelEn: "Seller notes",
    chips: [
      { labelKo: "등록 마법사", labelEn: "Wizard", valueKo: "단계별 입력", valueEn: "Guided steps" },
      { labelKo: "수익 계산", labelEn: "Simulator", valueKo: "순정산 미리보기", valueEn: "Net payout calc" },
      { labelKo: "권리 검증", labelEn: "Rights BOM", valueKo: "출고 전 확인", valueEn: "Pre-flight check" },
    ],
  },
  "market-creator-booth": {
    key: "market-creator-booth",
    route: "/market/creator",
    src: "/brand/atelier-page-heroes/market-creator-booth-hero.webp",
    width: 960,
    height: 540,
    altKo: "수채화 액자와 세라믹 붓통이 놓인 밝은 오크 창작자 부스 일러스트",
    altEn: "Warm oak artisan booth displaying framed botanical prints and ceramic cups",
    eyebrowKo: "창작자 스토어",
    eyebrowEn: "Creator Storefront",
    titleKo: "배급자별 검수 소재와 팔로우 관리",
    titleEn: "Curated Creator Asset Catalog",
    subtitleKo: "AI 미포함·상업 이용 조건으로 원하는 배급자의 소재만 모아 봅니다.",
    subtitleEn: "Filter creator catalogs by commercial terms and non-AI tags.",
    disclosureLabelKo: "스토어 안내",
    disclosureLabelEn: "Storefront notes",
    chips: [
      { labelKo: "소재 분류", labelEn: "Kinds", valueKo: "브러시·3D·톤", valueEn: "Brushes & 3D" },
      { labelKo: "AI 필터", labelEn: "AI Filter", valueKo: "AI 미포함 지원", valueEn: "No-AI toggle" },
      { labelKo: "목록 보관", labelEn: "Export", valueKo: "카탈로그 CSV", valueEn: "Catalog CSV" },
    ],
  },
  "atelier-business-desk": {
    key: "atelier-business-desk",
    route: "/business",
    src: "/brand/atelier-page-heroes/atelier-business-desk-hero.webp",
    width: 960,
    height: 540,
    altKo: "포트폴리오 바인더와 황동 만년필, 청자 찻잔이 놓인 제휴 테이블 일러스트",
    altEn: "Sunlit Korean partnership table with cream portfolio binders and celadon cups",
    eyebrowKo: "비즈니스·제휴",
    eyebrowEn: "Partnerships",
    titleKo: "출판·교육·IR·IP 제휴 문의 경로",
    titleEn: "Structured Partnership Channels",
    subtitleKo: "목적에 맞는 문의 유형을 고르면 필요한 항목만 간결히 입력합니다.",
    subtitleEn: "Pick your inquiry track to submit only the details needed for review.",
    disclosureLabelKo: "문의 보호 기준",
    disclosureLabelEn: "Privacy notes",
    chips: [
      { labelKo: "비공개 접수", labelEn: "Private", valueKo: "게시판 미노출", valueEn: "Not public" },
      { labelKo: "경로 필터", labelEn: "Tracks", valueKo: "유형별 안내", valueEn: "Track presets" },
      { labelKo: "자료 보관", labelEn: "Export", valueKo: "문의 경로 CSV", valueEn: "Paths CSV" },
    ],
  },
  "atelier-brand-cinema": {
    key: "atelier-brand-cinema",
    route: "/brand-film",
    src: "/brand/atelier-page-heroes/atelier-brand-cinema-hero.webp",
    width: 960,
    height: 540,
    altKo: "겹겹이 종이 산맥 디오라마가 빛나는 원목 그림자 극장 일러스트",
    altEn: "Sunlit wooden storybook shadow-box theater with layered watercolor mountains",
    eyebrowKo: "브랜드 필름",
    eyebrowEn: "Brand Film",
    titleKo: "작업실의 첫 호흡을 담은 24초 브랜드 필름",
    titleEn: "24-Second Atelier Brand Film",
    subtitleKo: "긴 소개 대신 짧은 영상 한 편으로 툰스튜디오의 제작 흐름을 전합니다.",
    subtitleEn: "Experience the core ToonStudio craft flow in one concise 24-second reel.",
    disclosureLabelKo: "제작 사양 보기",
    disclosureLabelEn: "Film specs",
    chips: [
      { labelKo: "상영 길이", labelEn: "Duration", valueKo: "24초 · 30fps", valueEn: "24s · 30fps" },
      { labelKo: "판형", labelEn: "Editions", valueKo: "가로·세로 지원", valueEn: "Wide & vertical" },
      { labelKo: "자료 받기", labelEn: "Export", valueKo: "메타 CSV", valueEn: "Metadata CSV" },
    ],
  },
  "atelier-business-blueprint": {
    key: "atelier-business-blueprint",
    route: "/business-plan",
    src: "/brand/atelier-page-heroes/atelier-business-blueprint-hero.webp",
    width: 960,
    height: 540,
    altKo: "반투명 설계 도면과 황동 컴퍼스, 소나무색 밀랍 인장이 놓인 제도판 일러스트",
    altEn: "Architectural oak drafting desk with translucent vellum plans and brass dividers",
    eyebrowKo: "사업 계획·PSST",
    eyebrowEn: "Business Blueprint",
    titleKo: "실측 근거와 구조를 투명하게 담은 PSST 문서",
    titleEn: "Evidence-Backed PSST Plan",
    subtitleKo: "문항 전환 메뉴로 핵심 항목만 집중해 읽고 PDF·DOCX로 내려받습니다.",
    subtitleEn: "Jump directly to PSST sections and export clean print-ready files.",
    disclosureLabelKo: "실측·인쇄 기준",
    disclosureLabelEn: "Evidence notes",
    chips: [
      { labelKo: "문서 출력", labelEn: "Export", valueKo: "PDF · DOCX · A4", valueEn: "PDF, DOCX, A4" },
      { labelKo: "기준 구분", labelEn: "Clarity", valueKo: "실측·추정 분리", valueEn: "Measured vs est." },
      { labelKo: "실증 체험", labelEn: "Live Proof", valueKo: "혼색 인터랙티브", valueEn: "Interactive proof" },
    ],
  },
  "atelier-compare-scales": {
    key: "atelier-compare-scales",
    route: "/about/compare",
    src: "/brand/atelier-page-heroes/atelier-compare-scales-hero.webp",
    width: 960,
    height: 540,
    altKo: "균형 잡힌 황동 천칭 저울과 원목 도구 블록이 놓인 제도 종이 일러스트",
    altEn: "Balanced brushed-brass scale resting beside oak tool blocks on cream paper",
    eyebrowKo: "서비스 비교",
    eyebrowEn: "Honest Comparison",
    titleKo: "현재 구현과 향후 목표를 분리한 투명 비교표",
    titleEn: "Current vs Target Tool Matrix",
    subtitleKo: "작업 상황에 맞는 도구를 고르고 공개 출처 경로까지 함께 확인합니다.",
    subtitleEn: "Compare real capabilities and public references without inflated claims.",
    disclosureLabelKo: "비교 원칙 보기",
    disclosureLabelEn: "Comparison basis",
    chips: [
      { labelKo: "상태 범례", labelEn: "Legend", valueKo: "현재·목표·영역 외", valueEn: "Current / Target" },
      { labelKo: "시나리오", labelEn: "Cases", valueKo: "상황별 추천", valueEn: "Pick by case" },
      { labelKo: "문서 저장", labelEn: "Export", valueKo: "PDF·DOCX·CSV", valueEn: "PDF, DOCX, CSV" },
    ],
  },
  "atelier-membership-charter": {
    key: "atelier-membership-charter",
    route: "/membership",
    src: "/brand/atelier-page-heroes/atelier-membership-charter-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 리본으로 묶인 크림색 멤버십 헌장 책자와 원목 열쇠 일러스트",
    altEn: "Cream linen charter booklet tied with forest-green ribbon beside a wooden key",
    eyebrowKo: "멤버십 정책",
    eyebrowEn: "Membership Charter",
    titleKo: "로컬 무료 작화 원칙과 투명한 등급 기준",
    titleEn: "Local-First Free Tier & Policy",
    subtitleKo: "핵심 수치와 등급별 한도를 탭으로 나눠 한눈에 비교합니다.",
    subtitleEn: "Review core quotas, activity points, and plan limits cleanly by tab.",
    disclosureLabelKo: "요금·포인트 기준",
    disclosureLabelEn: "Policy notes",
    chips: [
      { labelKo: "로컬 우선", labelEn: "Local First", valueKo: "기본 작화 무료", valueEn: "Free core studio" },
      { labelKo: "활동 보상", labelEn: "Points", valueKo: "출석·기여 적립", valueEn: "Activity rewards" },
      { labelKo: "표 받기", labelEn: "Export", valueKo: "기준표 CSV", valueEn: "Policy CSV" },
    ],
  },
  "atelier-signature-craft": {
    key: "atelier-signature-craft",
    route: "/about/technology/exclusive-capabilities",
    src: "/brand/atelier-page-heroes/atelier-signature-craft-hero.webp",
    width: 960,
    height: 540,
    altKo: "수제 G펜, 황동 팬터그래프, 목재 인체 모형이 놓인 작업대 일러스트",
    altEn: "Sunlit master desk featuring handmade G-pens, brass pantograph, and wooden mannequin",
    eyebrowKo: "고유 기술 역량",
    eyebrowEn: "Signature Craft",
    titleKo: "웹툰 제작에 특화된 로컬 엔진과 분업 계층",
    titleEn: "Webtoon-Native Engine Layers",
    subtitleKo: "분야와 구현 상태 필터로 현재 동작하는 고유 기능만 추려 봅니다.",
    subtitleEn: "Filter native capabilities by craft domain and live implementation status.",
    disclosureLabelKo: "계층 구조 요약",
    disclosureLabelEn: "Layer summary",
    chips: [
      { labelKo: "5대 계층", labelEn: "Layers", valueKo: "도식 연동", valueEn: "Linked diagram" },
      { labelKo: "상태 구분", labelEn: "Status", valueKo: "현재 구현 필터", valueEn: "Live status filter" },
      { labelKo: "팀 규모", labelEn: "Scale", valueKo: "1인·소규모 팀", valueEn: "Solo to studio" },
    ],
  },
  "eng-system-blueprint": {
    key: "eng-system-blueprint",
    route: "/about/technology/architecture",
    src: "/brand/atelier-page-heroes/eng-system-blueprint-hero.webp",
    width: 960,
    height: 540,
    altKo: "맞물린 오크 목조 블록과 반투명 유리 층, 황동 핀이 놓인 설계 테이블 일러스트",
    altEn: "Interlocking oak structural joinery blocks and frosted glass layers on cream vellum",
    eyebrowKo: "시스템 아키텍처",
    eyebrowEn: "System Architecture",
    titleKo: "브라우저 로컬 권위와 모듈 경계 설계도",
    titleEn: "Local Authority & Module Map",
    subtitleKo: "전체 구조 도식부터 세부 구간까지 목차와 검색으로 바로 찾아갑니다.",
    subtitleEn: "Navigate from high-level diagrams to module boundaries with quick search.",
    disclosureLabelKo: "아키텍처 읽기 팁",
    disclosureLabelEn: "Reading guide",
    chips: [
      { labelKo: "로컬 권위", labelEn: "Authority", valueKo: "SQLite + OPFS", valueEn: "SQLite + OPFS" },
      { labelKo: "구간 탐색", labelEn: "Sections", valueKo: "검색·일괄 펼침", valueEn: "Search & expand" },
      { labelKo: "자료 받기", labelEn: "Export", valueKo: "구간 목록 CSV", valueEn: "Sections CSV" },
    ],
  },
  "eng-module-atlas": {
    key: "eng-module-atlas",
    route: "/about/technology/atlas",
    src: "/brand/atelier-page-heroes/eng-module-atlas-hero.webp",
    width: 960,
    height: 540,
    altKo: "황동 선으로 연결된 목재 지형 모듈 타일이 펼쳐진 지도 테이블 일러스트",
    altEn: "Overhead sunlit map table with modular wooden tiles linked by brass bridges",
    eyebrowKo: "기술 도감",
    eyebrowEn: "Technology Atlas",
    titleKo: "핵심 기술 카드와 비교 지도를 한눈에 검색",
    titleEn: "Search Tech Cards & System Maps",
    subtitleKo: "분야·현재 상태 필터로 필요한 모듈의 코드 예시와 출처를 펼칩니다.",
    subtitleEn: "Filter modules by category and status to inspect code examples on demand.",
    disclosureLabelKo: "도감 활용 안내",
    disclosureLabelEn: "Atlas tips",
    chips: [
      { labelKo: "보기 전환", labelEn: "Views", valueKo: "카드·비교 지도", valueEn: "Cards & maps" },
      { labelKo: "지연 펼침", labelEn: "On Demand", valueKo: "필요 카드만 열기", valueEn: "Lazy disclosure" },
      { labelKo: "목록 보관", labelEn: "Export", valueKo: "도감 CSV", valueEn: "Atlas CSV" },
    ],
  },
  "eng-lexicon-folio": {
    key: "eng-lexicon-folio",
    route: "/about/technology/glossary",
    src: "/brand/atelier-page-heroes/eng-lexicon-folio-hero.webp",
    width: 960,
    height: 540,
    altKo: "초록 실크 책갈피가 꽂힌 크림색 기술 사전과 황동 돋보기 일러스트",
    altEn: "Thick stitched cream reference lexicon with green ribbon bookmarks and brass loupe",
    eyebrowKo: "기술 용어집",
    eyebrowEn: "Engineering Glossary",
    titleKo: "낯선 웹툰·엔진 용어를 쉬운 비유로 풀이",
    titleEn: "Plain-Language Tech Lexicon",
    subtitleKo: "영역 필터와 검색으로 필요한 용어 뜻과 연결 문서를 바로 확인합니다.",
    subtitleEn: "Look up engine terms by craft area and jump straight to related chapters.",
    disclosureLabelKo: "용어집 보기 안내",
    disclosureLabelEn: "Glossary notes",
    chips: [
      { labelKo: "초기 노출", labelEn: "Paged", valueKo: "24개씩 정돈", valueEn: "24 per page" },
      { labelKo: "문서 연결", labelEn: "Links", valueKo: "도감·챕터 직결", valueEn: "Linked docs" },
      { labelKo: "내보내기", labelEn: "Export", valueKo: "용어 CSV", valueEn: "Glossary CSV" },
    ],
  },
  "eng-craft-playbook": {
    key: "eng-craft-playbook",
    route: "/about/technology/playbook",
    src: "/brand/atelier-page-heroes/eng-craft-playbook-hero.webp",
    width: 960,
    height: 540,
    altKo: "병풍식 기술 도표와 정밀 목재 게이지, 제도 연필이 놓인 작업 테이블 일러스트",
    altEn: "Sunlit workshop desk with accordion technical diagrams, wood gauges, and pencils",
    eyebrowKo: "기술 플레이북",
    eyebrowEn: "Engineering Playbook",
    titleKo: "설계 원칙부터 실무 점검표까지 접이식 구성",
    titleEn: "Principles & Delivery Playbook",
    subtitleKo: "원칙·도시에·벤치마크·AI 작업 방식을 목차에 따라 필요한 구간만 엽니다.",
    subtitleEn: "Open principles, dossiers, and AI workbench checklists only as needed.",
    disclosureLabelKo: "플레이북 구성 안내",
    disclosureLabelEn: "Playbook notes",
    chips: [
      { labelKo: "상태 필터", labelEn: "Filter", valueKo: "실운영 기준", valueEn: "Live status" },
      { labelKo: "목차 이동", labelEn: "TOC", valueKo: "구간 바로가기", valueEn: "Quick anchors" },
      { labelKo: "보관", labelEn: "Export", valueKo: "요약 CSV", valueEn: "Playbook CSV" },
    ],
  },
  "eng-benchmark-lab": {
    key: "eng-benchmark-lab",
    route: "/about/technology/benchmarks",
    src: "/brand/atelier-page-heroes/eng-benchmark-lab-hero.webp",
    width: 960,
    height: 540,
    altKo: "황동 스톱워치와 유리 추, 수평계, 교정 분동이 놓인 측정 벤치 일러스트",
    altEn: "Sunlit observatory instrument bench with brass stopwatch, spirit level, and weights",
    eyebrowKo: "성능·도구 벤치마크",
    eyebrowEn: "Benchmark Hub",
    titleKo: "역할과 제작 단계별로 비교하는 5대 벤치마크",
    titleEn: "Role-Filtered Benchmark Suites",
    subtitleKo: "내 작업 역할에 맞는 비교 지표만 강조하고 세부 도메인은 펼쳐 확인합니다.",
    subtitleEn: "Highlight benchmarks matching your role and expand domain matrices cleanly.",
    disclosureLabelKo: "측정 기준 안내",
    disclosureLabelEn: "Benchmark basis",
    chips: [
      { labelKo: "비교 축", labelEn: "Suites", valueKo: "5대 핵심 스위트", valueEn: "5 core suites" },
      { labelKo: "역할 강조", labelEn: "Role Focus", valueKo: "직무·단계 하이라이트", valueEn: "Role highlight" },
      { labelKo: "데이터", labelEn: "Export", valueKo: "벤치마크 CSV", valueEn: "Benchmark CSV" },
    ],
  },
  "eng-tech-showcase": {
    key: "eng-tech-showcase",
    route: "/tech",
    src: "/brand/atelier-page-heroes/eng-tech-showcase-hero.webp",
    width: 960,
    height: 540,
    altKo: "투명 광학 프리즘과 목재 카메라 리그, 작업 스크린이 놓인 로프트 일러스트",
    altEn: "Sunlit studio loft featuring optical glass prisms, wooden camera rig, and greenery",
    eyebrowKo: "기술 쇼케이스",
    eyebrowEn: "Technology Showcase",
    titleKo: "7대 핵심 엔진을 주제 선택기 하나로 탐색",
    titleEn: "Explore 7 Core Engines Cleanly",
    subtitleKo: "한 번에 한 주제만 선명히 보여 주고 발표 자료와 문서 출력을 이어 줍니다.",
    subtitleEn: "Focus on one engine topic at a time with instant deck and document export.",
    disclosureLabelKo: "쇼케이스 보기 팁",
    disclosureLabelEn: "Showcase tips",
    chips: [
      { labelKo: "주제 전환", labelEn: "Picker", valueKo: "7대 아키텍처", valueEn: "7 core topics" },
      { labelKo: "발표 모드", labelEn: "Deck", valueKo: "슬라이드 연결", valueEn: "Live deck" },
      { labelKo: "문서 저장", labelEn: "Export", valueKo: "PDF·DOCX·MD", valueEn: "PDF, DOCX, MD" },
    ],
  },
  "story-tools-desk": {
    key: "story-tools-desk",
    route: "/studio/story-tools",
    src: "/brand/atelier-page-heroes/story-tools-desk-hero.webp",
    width: 960,
    height: 540,
    altKo: "삼나무 인덱스 서랍과 목재 인물 말, 펼쳐진 콘티 용지가 놓인 책상 일러스트",
    altEn: "Cozy sunlit story desk with cedar card drawers, wooden pegs, and blank storyboards",
    eyebrowKo: "스토리 집필 도구",
    eyebrowEn: "Story Writing Tools",
    titleKo: "프리셋 하나로 첫 장면 초안부터 대본까지",
    titleEn: "Draft Scenes & Scripts by Preset",
    subtitleKo: "복잡한 옵션은 접어 두고 프리셋 선택과 초안 생성에 바로 집중합니다.",
    subtitleEn: "Pick a writing preset and generate editable drafts with zero screen clutter.",
    disclosureLabelKo: "집필·기록 안내",
    disclosureLabelEn: "Writing notes",
    chips: [
      { labelKo: "프리셋", labelEn: "Presets", valueKo: "75종 구성", valueEn: "75 presets" },
      { labelKo: "로컬 이력", labelEn: "History", valueKo: "최근 초안 보관", valueEn: "Local drafts" },
      { labelKo: "연결", labelEn: "Handoff", valueKo: "코믹·대본 적용", valueEn: "Send to comic" },
    ],
  },
  "pencafe-salon-lounge": {
    key: "pencafe-salon-lounge",
    route: "/pencafe",
    src: "/brand/atelier-page-heroes/pencafe-salon-lounge-hero.webp",
    width: 960,
    height: 540,
    altKo: "오크 테이블과 커피잔, 펼쳐진 잉크 스케치북이 놓인 햇살 펜카페 일러스트",
    altEn: "Inviting sunlit Korean artist cafe with pale oak tables, coffee, and sketchbooks",
    eyebrowKo: "작가 펜카페",
    eyebrowEn: "Creator Pencafe",
    titleKo: "작품 뒷이야기와 독자 피드를 차분히 나누는 라운지",
    titleEn: "Calm Fan Lounge & Feed",
    subtitleKo: "피드 감상을 맨 앞에 두고 함께 보기·초대 도구는 접이식 서랍에 정리합니다.",
    subtitleEn: "Lead with the creator feed while tucking watch-party and invite controls away.",
    disclosureLabelKo: "펜카페 이용 안내",
    disclosureLabelEn: "Lounge guide",
    chips: [
      { labelKo: "피드 우선", labelEn: "Feed First", valueKo: "즉시 감상", valueEn: "Direct stream" },
      { labelKo: "함께 보기", labelEn: "Watch Party", valueKo: "초대 링크 복사", valueEn: "Invite link" },
      { labelKo: "이동", labelEn: "Explore", valueKo: "쇼케이스·협업", valueEn: "Showcase & collab" },
    ],
  },
  "atelier-craft-recipes": {
    key: "atelier-craft-recipes",
    route: "/learn/recipes",
    src: "/brand/atelier-page-heroes/atelier-craft-recipes-hero.webp",
    width: 960,
    height: 540,
    altKo: "단계별 수채화 스와치 스케치북과 도자기 팔레트, 대나무 붓이 놓인 책상 일러스트",
    altEn: "Sunlit atelier recipe table with step-by-step watercolor spreads and bamboo brushes",
    eyebrowKo: "연출 실습 레시피",
    eyebrowEn: "Direction Recipes",
    titleKo: "슬라이더를 움직이며 몸으로 익히는 6가지 연출 공식",
    titleEn: "6 Hands-On Visual Recipes",
    subtitleKo: "긴 이론 대신 그림 카드와 비율 조절 바로 컷 리듬의 차이를 바로 확인합니다.",
    subtitleEn: "Adjust live visual sliders to feel pacing and framing differences directly.",
    disclosureLabelKo: "실습 가이드",
    disclosureLabelEn: "Practice notes",
    chips: [
      { labelKo: "실습 카드", labelEn: "Recipes", valueKo: "6가지 핵심 공식", valueEn: "6 visual labs" },
      { labelKo: "조작 방식", labelEn: "Control", valueKo: "실시간 슬라이더", valueEn: "Live slider" },
      { labelKo: "기록", labelEn: "Export", valueKo: "체크리스트 CSV", valueEn: "Checklist CSV" },
    ],
  },
  "trace-practice-sheet": {
    key: "trace-practice-sheet",
    route: "/learn/trace",
    src: "/brand/atelier-page-heroes/trace-practice-sheet-hero.webp",
    width: 960,
    height: 540,
    altKo: "오크 라이트박스 위 반투명 트레이싱지와 잉크 선화, 딥펜 일러스트",
    altEn: "Sunlit oak lightbox with translucent tracing vellum over fine ink gesture lines",
    eyebrowKo: "따라 그리기 연습",
    eyebrowEn: "Trace Practice",
    titleKo: "30초 동세부터 선 정리까지 부담 없는 손풀기",
    titleEn: "Focused Line & Gesture Warm-Ups",
    subtitleKo: "핵심 흐름 요약만 남기고 연습 프리셋과 공개 전 확인 사항은 접어 둡니다.",
    subtitleEn: "Jump straight into tracing canvas while folding timer presets and rights checks.",
    disclosureLabelKo: "연습·저작권 안내",
    disclosureLabelEn: "Trace notes",
    chips: [
      { labelKo: "빠른 시작", labelEn: "Launch", valueKo: "트레이스 캔버스", valueEn: "Trace canvas" },
      { labelKo: "프리셋", labelEn: "Presets", valueKo: "30초·2분·투시", valueEn: "30s / 2m / grid" },
      { labelKo: "안전 안내", labelEn: "Rights", valueKo: "공개 전 확인", valueEn: "Pre-publish check" },
    ],
  },
  "panel-direction-study": {
    key: "panel-direction-study",
    route: "/learn/direction",
    src: "/brand/atelier-page-heroes/panel-direction-study-hero.webp",
    width: 960,
    height: 540,
    altKo: "원목 뷰파인더 프레임과 세로 컷 레이아웃 용지, 황동 자가 놓인 책상 일러스트",
    altEn: "Comic director desk with wooden viewfinder masks, vertical strips, and brass ruler",
    eyebrowKo: "컷 연출 학습",
    eyebrowEn: "Panel Direction",
    titleKo: "14가지 컷 연출 카드로 익히는 시선 유도",
    titleEn: "14 Visual Direction Studies",
    subtitleKo: "주제 필터와 검색으로 필요한 연출 기법만 골라 바로 이어 학습합니다.",
    subtitleEn: "Filter 14 panel framing lessons by theme and resume your last study.",
    disclosureLabelKo: "연출 학습 안내",
    disclosureLabelEn: "Study guide",
    chips: [
      { labelKo: "커리큘럼", labelEn: "Lessons", valueKo: "14개 핵심 컷", valueEn: "14 lessons" },
      { labelKo: "이어 하기", labelEn: "Resume", valueKo: "최근 학습 저장", valueEn: "Local progress" },
      { labelKo: "효과 표", labelEn: "Reference", valueKo: "접이식 요약", valueEn: "Folded table" },
    ],
  },
  "release-calendar-folio": {
    key: "release-calendar-folio",
    route: "/calendar",
    src: "/brand/atelier-page-heroes/release-calendar-folio-hero.webp",
    width: 960,
    height: 540,
    altKo: "목재 계절 토큰과 말린 은행잎, 황동 클립이 놓인 연재 달력 수첩 일러스트",
    altEn: "Stitched cream linen desk calendar marked with wooden tokens and a ginkgo leaf",
    eyebrowKo: "연재 캘린더",
    eyebrowEn: "Release Calendar",
    titleKo: "요일별 신작과 휴재·복귀 일정을 한눈에",
    titleEn: "Weekly Serial Schedule at a Glance",
    subtitleKo: "보고 싶은 요일과 장르만 가볍게 걸러 오늘 올라온 작품을 바로 펼칩니다.",
    subtitleEn: "Filter by weekday and genre to open today's fresh episodes immediately.",
    disclosureLabelKo: "캘린더 안내",
    disclosureLabelEn: "Schedule notes",
    chips: [
      { labelKo: "요일 탐색", labelEn: "Weekdays", valueKo: "월~일 즉시 전환", valueEn: "Mon–Sun tabs" },
      { labelKo: "상태 표시", labelEn: "Badges", valueKo: "연재·신작·완결", valueEn: "Live & new" },
      { labelKo: "내보내기", labelEn: "Export", valueKo: "일정 CSV", valueEn: "Schedule CSV" },
    ],
  },
});

export function resolveAtelierUltraHeroLocale(
  key: AtelierUltraHeroKey,
  lang: "ko" | "en",
): ResolvedAtelierUltraHeroCopy {
  const hero = ATELIER_ULTRA_PAGE_HEROES_24[key];
  const isKo = lang === "ko";
  return {
    imageSrc: hero.src,
    imageAlt: isKo ? hero.altKo : hero.altEn,
    eyebrow: isKo ? hero.eyebrowKo : hero.eyebrowEn,
    title: isKo ? hero.titleKo : hero.titleEn,
    subtitle: isKo ? hero.subtitleKo : hero.subtitleEn,
    disclosureLabel: isKo ? hero.disclosureLabelKo : hero.disclosureLabelEn,
    chips: hero.chips.map((chip) => ({
      label: isKo ? chip.labelKo : chip.labelEn,
      value: isKo ? chip.valueKo : chip.valueEn,
    })),
  };
}

/**
 * 계정·포인트·메시지·캐릭터 대화·뉴스레터·작품 서재·소재 아틀라스·자료 탐색·출처·소식·스토리 랩·
 * 컷 피드·협업 모집·홍보·출고·결제·플레이·학습·제작 공정·작가 지원·디자인·드로잉 비교
 * 24개 정적 라우트 Calm Atelier 시각화 히어로 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 */

export type AtelierClarityHeroKey =
  | "account-profile-atelier"
  | "points-ledger-clarity"
  | "messages-salon-desk"
  | "message-request-letter"
  | "character-persona-studio"
  | "newsletter-compose-press"
  | "comic-edition-library"
  | "material-swatch-atlas"
  | "open-resource-finder"
  | "verified-sources-ledger"
  | "atelier-now-bulletin"
  | "story-seed-workbench"
  | "cuts-vertical-stage"
  | "collab-recruit-draft"
  | "promo-showcase-draft"
  | "multi-channel-publish"
  | "market-rights-checkout"
  | "interactive-play-arcade"
  | "atelier-live-classes"
  | "atelier-study-kits"
  | "five-stage-workflow"
  | "creator-care-concierge"
  | "living-atelier-tokens"
  | "drawing-engine-compare";

export interface AtelierClarityHeroChip {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly valueKo: string;
  readonly valueEn: string;
}

export interface AtelierClarityPageHero {
  readonly key: AtelierClarityHeroKey;
  readonly route: string;
  readonly src: string;
  readonly jewelIconSrc: string;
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
    AtelierClarityHeroChip,
    AtelierClarityHeroChip,
    AtelierClarityHeroChip,
  ];
}

export interface ResolvedAtelierClarityHeroCopy {
  readonly imageSrc: string;
  readonly jewelIconSrc: string;
  readonly imageAlt: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly disclosureLabel: string;
  readonly chips: readonly { readonly label: string; readonly value: string }[];
}

export const ATELIER_CLARITY_PAGE_HEROES_24: Readonly<
  Record<AtelierClarityHeroKey, AtelierClarityPageHero>
> = Object.freeze({
  "account-profile-atelier": {
    key: "account-profile-atelier",
    route: "/me",
    src: "/brand/atelier-page-heroes/account-profile-atelier-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/character.webp",
    width: 960,
    height: 540,
    altKo: "창작자 도장과 프로필 수첩이 놓인 따뜻한 작업실 책상 일러스트",
    altEn: "Warm sunlit creator desk with carved cedar seal and profile notebook",
    eyebrowKo: "내 공간",
    eyebrowEn: "My Space",
    titleKo: "공개 프로필과 내 작품 관리",
    titleEn: "Public Profile & Works",
    subtitleKo: "공개 작품과 작가 소개를 한 화면에서 정리하고 바로 미리 봅니다.",
    subtitleEn: "Manage your public bio and published works cleanly in one view.",
    disclosureLabelKo: "프로필 안내 열기",
    disclosureLabelEn: "Profile notes",
    chips: [
      { labelKo: "공개 프로필", labelEn: "Public Bio", valueKo: "즉시 미리보기", valueEn: "Live preview" },
      { labelKo: "작품 목록", labelEn: "Works", valueKo: "검색·정렬", valueEn: "Search & sort" },
      { labelKo: "협업 상태", labelEn: "Collab", valueKo: "선택 공개", valueEn: "Opt-in" },
    ],
  },
  "points-ledger-clarity": {
    key: "points-ledger-clarity",
    route: "/account/points",
    src: "/brand/atelier-page-heroes/points-ledger-clarity-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/wallet.webp",
    width: 960,
    height: 540,
    altKo: "황동 코인과 정돈된 포인트 원장 카드가 놓인 오크 쟁반 일러스트",
    altEn: "Sunlit oak ledger tray with brushed-brass tokens and cream tally cards",
    eyebrowKo: "활동 포인트",
    eyebrowEn: "Activity Points",
    titleKo: "적립과 사용 내역 한눈에 보기",
    titleEn: "Points Ledger at a Glance",
    subtitleKo: "사용 가능 잔액과 만료 예정 포인트를 군더더기 없이 확인합니다.",
    subtitleEn: "Check available balance, upcoming expirations, and material swaps cleanly.",
    disclosureLabelKo: "적립·만료 기준 보기",
    disclosureLabelEn: "Points policy",
    chips: [
      { labelKo: "첫 로그인", labelEn: "Daily Bonus", valueKo: "+10P 적립", valueEn: "+10P daily" },
      { labelKo: "교환 대상", labelEn: "Redeem", valueKo: "마켓 소재", valueEn: "Market assets" },
      { labelKo: "원장 내보내기", labelEn: "Export", valueKo: "CSV 지원", valueEn: "CSV ready" },
    ],
  },
  "messages-salon-desk": {
    key: "messages-salon-desk",
    route: "/messages",
    src: "/brand/atelier-page-heroes/messages-salon-desk-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/messages.webp",
    width: 960,
    height: 540,
    altKo: "편지와 찻잔 두 개가 마주 놓인 조용한 작업실 대화 책상 일러스트",
    altEn: "Sunlit Korean salon correspondence desk with two letters and porcelain teacups",
    eyebrowKo: "메시지함",
    eyebrowEn: "Messages",
    titleKo: "협업 제안과 피드백 대화",
    titleEn: "Direct Salon Messages",
    subtitleKo: "읽지 않은 대화와 요청을 나눠 보고 안전하게 답장합니다.",
    subtitleEn: "Separate unread threads and new requests for calm direct replies.",
    disclosureLabelKo: "안전한 대화 안내",
    disclosureLabelEn: "Messaging guide",
    chips: [
      { labelKo: "필터", labelEn: "Filter", valueKo: "안 읽음 우선", valueEn: "Unread first" },
      { labelKo: "보호 장치", labelEn: "Safety", valueKo: "차단·신고", valueEn: "Block & report" },
      { labelKo: "분류", labelEn: "Tabs", valueKo: "대화·요청·보관", valueEn: "Inbox & archive" },
    ],
  },
  "message-request-letter": {
    key: "message-request-letter",
    route: "/messages/new",
    src: "/brand/atelier-page-heroes/message-request-letter-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/messages.webp",
    width: 960,
    height: 540,
    altKo: "초록 밀랍으로 봉인된 크림색 첫 연락 편지가 놓인 창가 일러스트",
    altEn: "Cream vellum envelope sealed in forest-green wax on a sunlit studio sill",
    eyebrowKo: "첫 연락",
    eyebrowEn: "First Message",
    titleKo: "간결한 첫 메시지 요청",
    titleEn: "Send a First Request",
    subtitleKo: "목적에 맞는 짧은 인사를 골라 부담 없이 첫 대화를 건넵니다.",
    subtitleEn: "Send one clear introductory note before starting a full thread.",
    disclosureLabelKo: "첫 연락 안전 규칙",
    disclosureLabelEn: "Request safety rules",
    chips: [
      { labelKo: "전송 제한", labelEn: "Guard", valueKo: "수락 전 1건", valueEn: "1 before accept" },
      { labelKo: "초안", labelEn: "Templates", valueKo: "협업·문의", valueEn: "Collab & inquiry" },
      { labelKo: "링크 확인", labelEn: "Links", valueKo: "자동 경고", valueEn: "Auto-check" },
    ],
  },
  "character-persona-studio": {
    key: "character-persona-studio",
    route: "/character-chat/manage",
    src: "/brand/atelier-page-heroes/character-persona-studio-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/sculpt.webp",
    width: 960,
    height: 540,
    altKo: "작은 점토 두상과 표정 스와치 카드가 놓인 캐릭터 작업 책상 일러스트",
    altEn: "Sunlit character craft table with sculpted clay busts and expression swatches",
    eyebrowKo: "캐릭터 설정",
    eyebrowEn: "Character Studio",
    titleKo: "세계관과 말투를 지키는 캐릭터 관리",
    titleEn: "Canon & Voice Management",
    subtitleKo: "핵심 성격과 말투만 먼저 적고 세부 설정은 필요할 때 펼쳐 봅니다.",
    subtitleEn: "Define core persona and tone upfront while folding extended canon notes.",
    disclosureLabelKo: "캐논 설정 요약",
    disclosureLabelEn: "Canon setup notes",
    chips: [
      { labelKo: "핵심 입력", labelEn: "Core Fields", valueKo: "이름·성격·말투", valueEn: "Name & tone" },
      { labelKo: "음성 미리듣기", labelEn: "Voice Preview", valueKo: "속도·높낮이", valueEn: "Rate & pitch" },
      { labelKo: "백업", labelEn: "Export", valueKo: "요약 CSV", valueEn: "Summary CSV" },
    ],
  },
  "newsletter-compose-press": {
    key: "newsletter-compose-press",
    route: "/newsletter/compose",
    src: "/brand/atelier-page-heroes/newsletter-compose-press-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/publish.webp",
    width: 960,
    height: 540,
    altKo: "접힌 소식지 묶음과 황동 만년필이 놓인 편집 책상 일러스트",
    altEn: "Editorial desk with folded cream artisanal newsletters and brass fountain pen",
    eyebrowKo: "뉴스레터 작성",
    eyebrowEn: "Newsletter Desk",
    titleKo: "구독자에게 전할 연재 소식 쓰기",
    titleEn: "Write Reader Dispatches",
    subtitleKo: "제목과 본문 작성에 집중하고 미리보기와 발송 이력을 오갑니다.",
    subtitleEn: "Draft reader updates cleanly and switch to preview or send history.",
    disclosureLabelKo: "발송 준비 안내",
    disclosureLabelEn: "Dispatch notes",
    chips: [
      { labelKo: "읽기 시간", labelEn: "Read Time", valueKo: "실시간 계산", valueEn: "Live estimate" },
      { labelKo: "점검표", labelEn: "Checklist", valueKo: "3단계 확인", valueEn: "3-step check" },
      { labelKo: "이력 관리", labelEn: "History", valueKo: "초안·발송 분리", valueEn: "Drafts & sent" },
    ],
  },
  "comic-edition-library": {
    key: "comic-edition-library",
    route: "/ecosystem/library",
    src: "/brand/atelier-page-heroes/comic-edition-library-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/library.webp",
    width: 960,
    height: 540,
    altKo: "천 양장 단행본들이 가지런히 꽂힌 햇살 드는 삼나무 서재 일러스트",
    altEn: "Sunlit cedar library alcove lined with cloth-bound Korean comic editions",
    eyebrowKo: "만화 서재",
    eyebrowEn: "Comic Library",
    titleKo: "소장·완독 단행본을 한눈에 정리",
    titleEn: "Personal Comic Shelf",
    subtitleKo: "읽는 중과 소장본만 빠르게 걸러 보고 서재 목록을 CSV로 보관합니다.",
    subtitleEn: "Filter owned and completed volumes quickly and export your shelf to CSV.",
    disclosureLabelKo: "서재 정리 도움말",
    disclosureLabelEn: "Shelf guide",
    chips: [
      { labelKo: "상태 필터", labelEn: "Filters", valueKo: "소장·완독", valueEn: "Owned & read" },
      { labelKo: "도서 탐색", labelEn: "Lookup", valueKo: "판본 연결", valueEn: "Edition sync" },
      { labelKo: "목록 보관", labelEn: "Backup", valueKo: "CSV 내보내기", valueEn: "CSV export" },
    ],
  },
  "material-swatch-atlas": {
    key: "material-swatch-atlas",
    route: "/research/materials",
    src: "/brand/atelier-page-heroes/material-swatch-atlas-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/materials.webp",
    width: 960,
    height: 540,
    altKo: "스크린톤과 수채화 질감 견본 카드가 정리된 원목 서랍 일러스트",
    altEn: "Open sunlit oak cabinet displaying screen-tone vellum and botanical texture swatches",
    eyebrowKo: "무료 소재 도감",
    eyebrowEn: "Material Atlas",
    titleKo: "CC0 배경·질감 소재 바로 찾기",
    titleEn: "CC0 Textures & Props Atlas",
    subtitleKo: "종류별로 고른 소재를 담아 스튜디오 작업판으로 곧장 옮깁니다.",
    subtitleEn: "Pick CC0 textures by kind and send selected assets straight to Studio.",
    disclosureLabelKo: "소재 이용 범위",
    disclosureLabelEn: "License scope",
    chips: [
      { labelKo: "권리 확인", labelEn: "Rights", valueKo: "CC0 우선", valueEn: "CC0 first" },
      { labelKo: "해상도", labelEn: "Scale", valueKo: "1K·2K·4K", valueEn: "1K / 2K / 4K" },
      { labelKo: "연동", labelEn: "Handoff", valueKo: "스튜디오 전송", valueEn: "Send to Studio" },
    ],
  },
  "open-resource-finder": {
    key: "open-resource-finder",
    route: "/research/space-assets",
    src: "/brand/atelier-page-heroes/open-resource-finder-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/discover.webp",
    width: 960,
    height: 540,
    altKo: "황동 돋보기와 식물·건축 고증 도판이 놓인 자료 탐색 책상 일러스트",
    altEn: "Sunlit archive table with brushed-brass loupe over botanical and architectural plates",
    eyebrowKo: "오픈 자료 탐색",
    eyebrowEn: "Open Resource Finder",
    titleKo: "공개 고증 자료를 출처와 함께 검색",
    titleEn: "Search Open Reference Archives",
    subtitleKo: "추천 검색어와 대표 자료 타일로 검색 부담 없이 참고 도판을 찾습니다.",
    subtitleEn: "Browse curated visual tiles and open archives with clear source attribution.",
    disclosureLabelKo: "자료 검색 팁",
    disclosureLabelEn: "Search tips",
    chips: [
      { labelKo: "추천 타일", labelEn: "Curation", valueKo: "대표 자료 바로 보기", valueEn: "Curated starters" },
      { labelKo: "저장 보드", labelEn: "Board", valueKo: "원클릭 보관", valueEn: "One-click save" },
      { labelKo: "출처 표기", labelEn: "Credits", valueKo: "원문 링크 포함", valueEn: "Source linked" },
    ],
  },
  "verified-sources-ledger": {
    key: "verified-sources-ledger",
    route: "/insights/resources",
    src: "/brand/atelier-page-heroes/verified-sources-ledger-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/guide.webp",
    width: 960,
    height: 540,
    altKo: "황동 모서리 클립으로 묶인 린넨 출처 원장 파일들이 놓인 책상 일러스트",
    altEn: "Stitched archival linen folios with brass corner clips on a calm study desk",
    eyebrowKo: "출처 투명성",
    eyebrowEn: "Verified Sources",
    titleKo: "공개 데이터 출처와 상업 이용 기준",
    titleEn: "Public Data Sources & Rights Ledger",
    subtitleKo: "제공처별 비용·가입 여부·상업 활용 가능 상태를 한눈에 비교합니다.",
    subtitleEn: "Compare cost, key requirements, and commercial readiness across public archives.",
    disclosureLabelKo: "권리 판정 기준",
    disclosureLabelEn: "Review criteria",
    chips: [
      { labelKo: "비용 필터", labelEn: "Cost", valueKo: "무료 우선", valueEn: "Free first" },
      { labelKo: "상업 검토", labelEn: "Commercial", valueKo: "분포 바 표시", valueEn: "Distribution bar" },
      { labelKo: "스튜디오 연동", labelEn: "Studio", valueKo: "가져오기 후보", valueEn: "Import ready" },
    ],
  },
  "atelier-now-bulletin": {
    key: "atelier-now-bulletin",
    route: "/now",
    src: "/brand/atelier-page-heroes/atelier-now-bulletin-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/notifications.webp",
    width: 960,
    height: 540,
    altKo: "황동 핀으로 고정된 아침 수채화 무드 스케치 보드 일러스트",
    altEn: "Warm sunlit studio pinboard with fresh watercolor mood studies and wild branches",
    eyebrowKo: "오늘의 영감",
    eyebrowEn: "Daily Spark",
    titleKo: "오늘의 5컷 미션과 짧은 집중 루프",
    titleEn: "Today's 5-Cut Mission & Focus Loop",
    subtitleKo: "복잡한 기획 대신 오늘 주제 하나와 10분 타이머로 가볍게 손을 풉니다.",
    subtitleEn: "Start light with one daily theme, a 5-cut board, and a 10-minute sketch loop.",
    disclosureLabelKo: "오늘의 루프 안내",
    disclosureLabelEn: "Daily loop notes",
    chips: [
      { labelKo: "미션", labelEn: "Mission", valueKo: "5컷 단계 체크", valueEn: "5-cut checklist" },
      { labelKo: "타이머", labelEn: "Timer", valueKo: "10·20·40분", valueEn: "10 / 20 / 40 min" },
      { labelKo: "아카이브", labelEn: "Archive", valueKo: "최근 14일", valueEn: "Last 14 days" },
    ],
  },
  "story-seed-workbench": {
    key: "story-seed-workbench",
    route: "/story-lab",
    src: "/brand/atelier-page-heroes/story-seed-workbench-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/story.webp",
    width: 960,
    height: 540,
    altKo: "세 개의 원목 스토리보드 상자와 펼쳐진 플롯 카드 일러스트",
    altEn: "Cozy sunlit workbench with three wooden storyboard boxes and fanned blank plot cards",
    eyebrowKo: "스토리 연구실",
    eyebrowEn: "Story Lab",
    titleKo: "3단계 질문으로 첫 화 뼈대 세우기",
    titleEn: "3-Step Episode Story Seed",
    subtitleKo: "인물·갈등·전환 세 질문만 채우면 콘티 작업판으로 바로 이어집니다.",
    subtitleEn: "Answer three focused questions to send a clean episode seed into Studio.",
    disclosureLabelKo: "기획 워크시트 안내",
    disclosureLabelEn: "Worksheet notes",
    chips: [
      { labelKo: "입력 흐름", labelEn: "Steps", valueKo: "3단계 구성", valueEn: "3 clear steps" },
      { labelKo: "로컬 보관", labelEn: "Local Save", valueKo: "초안 자동 유지", valueEn: "Draft preserved" },
      { labelKo: "다음 단계", labelEn: "Handoff", valueKo: "콘티 바로 열기", valueEn: "Open storyboard" },
    ],
  },
  "cuts-vertical-stage": {
    key: "cuts-vertical-stage",
    route: "/cuts",
    src: "/brand/atelier-page-heroes/cuts-vertical-stage-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/cuts.webp",
    width: 960,
    height: 540,
    altKo: "원목 홈에 세워진 세로 컷 프레임 세 장이 햇살을 받는 무대 일러스트",
    altEn: "Three vertical wooden storyboard frames standing neatly in sunlit oak grooves",
    eyebrowKo: "세로 컷 피드",
    eyebrowEn: "Cuts Stage",
    titleKo: "방해 없이 감상하는 세로 컷 클립",
    titleEn: "Distraction-Free Vertical Cuts",
    subtitleKo: "화면을 가리는 설명을 비우고 클립 감상과 리믹스 선택만 남깁니다.",
    subtitleEn: "Watch vertical highlights cleanly with playback and remix tools tucked aside.",
    disclosureLabelKo: "컷 감상 단축키",
    disclosureLabelEn: "Playback shortcuts",
    chips: [
      { labelKo: "이동", labelEn: "Navigate", valueKo: "↑/↓ 키 지원", valueEn: "Up/Down keys" },
      { labelKo: "소리", labelEn: "Audio", valueKo: "M 음소거", valueEn: "M mute toggle" },
      { labelKo: "연결", labelEn: "Remix", valueKo: "회차 바로 만들기", valueEn: "Remix to episode" },
    ],
  },
  "collab-recruit-draft": {
    key: "collab-recruit-draft",
    route: "/collaborate/new",
    src: "/brand/atelier-page-heroes/collab-recruit-draft-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/collab.webp",
    width: 960,
    height: 540,
    altKo: "네 개의 작화판과 공동 잉크병이 정돈된 4인 협업 테이블 일러스트",
    altEn: "Sunlit four-seat oak atelier table set with matching drafting boards and ink jars",
    eyebrowKo: "협업 모집 작성",
    eyebrowEn: "Collab Draft",
    titleKo: "직무·보수·일정을 차례대로 채우기",
    titleEn: "Step-by-Step Collaboration Post",
    subtitleKo: "템플릿으로 시작해 5단계만 채우면 목록 카드 미리보기까지 완성됩니다.",
    subtitleEn: "Start from a template and fill five clean steps with live card preview.",
    disclosureLabelKo: "모집 작성 기준",
    disclosureLabelEn: "Posting tips",
    chips: [
      { labelKo: "작성 단계", labelEn: "Steps", valueKo: "5단계 분할", valueEn: "5 guided steps" },
      { labelKo: "예시 초안", labelEn: "Templates", valueKo: "배경·선화·팀", valueEn: "Role templates" },
      { labelKo: "미리보기", labelEn: "Preview", valueKo: "실제 카드 확인", valueEn: "Live listing card" },
    ],
  },
  "promo-showcase-draft": {
    key: "promo-showcase-draft",
    route: "/community/promote",
    src: "/brand/atelier-page-heroes/promo-showcase-draft-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/promo.webp",
    width: 960,
    height: 540,
    altKo: "크림 린넨 천을 두른 전시 이젤 위 수채화 일러스트",
    altEn: "Sunlit studio exhibition easel holding a framed watercolor piece draped in cream linen",
    eyebrowKo: "작품 홍보",
    eyebrowEn: "Work Showcase",
    titleKo: "작품 이미지 중심의 깔끔한 홍보 글",
    titleEn: "Visual-First Work Showcase",
    subtitleKo: "분류 태그와 링크는 귀퉁이 서랍에 정리하고 작품 화면을 먼저 보여 줍니다.",
    subtitleEn: "Put artwork first while keeping genre metadata and share tools neatly docked.",
    disclosureLabelKo: "홍보 공유 옵션",
    disclosureLabelEn: "Share options",
    chips: [
      { labelKo: "공유", labelEn: "Share", valueKo: "링크·요약 CSV", valueEn: "Link & CSV" },
      { labelKo: "댓글 탐색", labelEn: "Comments", valueKo: "키워드 필터", valueEn: "Keyword filter" },
      { labelKo: "분류 연결", labelEn: "Tags", valueKo: "장르·단계 탐색", valueEn: "Genre links" },
    ],
  },
  "multi-channel-publish": {
    key: "multi-channel-publish",
    route: "/publish",
    src: "/brand/atelier-page-heroes/multi-channel-publish-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/publish.webp",
    width: 960,
    height: 540,
    altKo: "완성된 단행본과 인쇄 원고가 네 개의 원목 배송 쟁반에 담긴 일러스트",
    altEn: "Finished cloth-bound editions and rolled prints arranged in four wooden dispatch trays",
    eyebrowKo: "게시 준비 센터",
    eyebrowEn: "Publish Center",
    titleKo: "작품 정보 확인부터 출고 파일 준비까지",
    titleEn: "Prepare Multi-Channel Release Files",
    subtitleKo: "작품·채널·파일 확인 3단계로 외부 업로드 전 빠진 항목을 점검합니다.",
    subtitleEn: "Verify work details, channels, and output files across three structured steps.",
    disclosureLabelKo: "게시 준비 안내",
    disclosureLabelEn: "Release notes",
    chips: [
      { labelKo: "준비 단계", labelEn: "Flow", valueKo: "작품·채널·파일", valueEn: "Work, channels, file" },
      { labelKo: "출력 형식", labelEn: "Formats", valueKo: "JSON · RSS", valueEn: "JSON & RSS" },
      { labelKo: "안전 원칙", labelEn: "Safety", valueKo: "자동 게시 없음", valueEn: "No auto-publish" },
    ],
  },
  "market-rights-checkout": {
    key: "market-rights-checkout",
    route: "/market/checkout",
    src: "/brand/atelier-page-heroes/market-rights-checkout-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/market.webp",
    width: 960,
    height: 540,
    altKo: "초록 실크 끈과 밀랍 인장으로 포장된 창작 소재 꾸러미 일러스트",
    altEn: "Linen-wrapped creator asset parcel tied with forest-green silk cord and brass seal",
    eyebrowKo: "마켓 결제",
    eyebrowEn: "Asset Checkout",
    titleKo: "권리 범위와 결제 금액을 투명하게 확인",
    titleEn: "Transparent Rights & Checkout",
    subtitleKo: "가격·포인트 차감·보관함 추가 절차를 군더더기 없는 한 장으로 확인합니다.",
    subtitleEn: "Review pricing, point deductions, and library delivery on one clear sheet.",
    disclosureLabelKo: "결제·보관 안내",
    disclosureLabelEn: "Checkout notes",
    chips: [
      { labelKo: "권리 확인", labelEn: "Rights", valueKo: "이용 범위 명시", valueEn: "License shown" },
      { labelKo: "결제 수단", labelEn: "Options", valueKo: "무료·포인트·결제", valueEn: "Free, points, pay" },
      { labelKo: "증빙", labelEn: "Receipt", valueKo: "견적 CSV 저장", valueEn: "Quote CSV" },
    ],
  },
  "interactive-play-arcade": {
    key: "interactive-play-arcade",
    route: "/play",
    src: "/brand/atelier-page-heroes/interactive-play-arcade-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/motion.webp",
    width: 960,
    height: 540,
    altKo: "나무 스토리 주사위와 채색 퍼즐 타일이 놓인 따뜻한 작업실 테이블 일러스트",
    altEn: "Sunlit studio table with hand-carved story dice and painted botanical puzzle tiles",
    eyebrowKo: "창작 놀이터",
    eyebrowEn: "Creative Play",
    titleKo: "1분 워밍업으로 가볍게 시작하는 창작 놀이",
    titleEn: "1-Minute Creative Warm-Ups",
    subtitleKo: "복잡한 설명을 접어 두고 바로 시작 버튼 하나에 집중합니다.",
    subtitleEn: "Keep one clear start action upfront and fold exploration filters until needed.",
    disclosureLabelKo: "놀이터 안내",
    disclosureLabelEn: "Play notes",
    chips: [
      { labelKo: "워밍업", labelEn: "Warm-up", valueKo: "1분 드로잉", valueEn: "1-min sketch" },
      { labelKo: "분류", labelEn: "Categories", valueKo: "6가지 활동", valueEn: "6 activities" },
      { labelKo: "기록", labelEn: "Export", valueKo: "요약 CSV", valueEn: "Summary CSV" },
    ],
  },
  "atelier-live-classes": {
    key: "atelier-live-classes",
    route: "/learn/classes",
    src: "/brand/atelier-page-heroes/atelier-live-classes-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/learn.webp",
    width: 960,
    height: 540,
    altKo: "햇살 드는 세미나 공간에 계단식으로 놓인 원목 이젤 일러스트",
    altEn: "Warm sunlit Korean seminar room with tiered oak easels facing a studio desk",
    eyebrowKo: "아틀리에 클래스",
    eyebrowEn: "Atelier Classes",
    titleKo: "단계별 커리큘럼을 활동 포인트로 수강",
    titleEn: "Guided Classes with Activity Points",
    subtitleKo: "입문부터 심화까지 필요한 수준만 골라 보고 세부 주차는 펼쳐 확인합니다.",
    subtitleEn: "Pick your level upfront and expand weekly outcomes only when comparing.",
    disclosureLabelKo: "수강·포인트 안내",
    disclosureLabelEn: "Enrollment notes",
    chips: [
      { labelKo: "수준 필터", labelEn: "Levels", valueKo: "입문·기초·심화", valueEn: "Starter to Pro" },
      { labelKo: "등록 방식", labelEn: "Access", valueKo: "무료·포인트", valueEn: "Free & points" },
      { labelKo: "실습 연결", labelEn: "Practice", valueKo: "강좌 바로 이동", valueEn: "Linked lessons" },
    ],
  },
  "atelier-study-kits": {
    key: "atelier-study-kits",
    route: "/learn/resources",
    src: "/brand/atelier-page-heroes/atelier-study-kits-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/learn.webp",
    width: 960,
    height: 540,
    altKo: "딥펜과 스케치북, 도자기 팔레트가 담긴 삼나무 학습 키트 선반 일러스트",
    altEn: "Sunlit cedar shelf holding curated starter boxes with dip pens and sketchbooks",
    eyebrowKo: "강좌·학습 자료",
    eyebrowEn: "Study Kits",
    titleKo: "직무와 연습 분야로 꼭 맞는 자료 고르기",
    titleEn: "Focused Lessons by Craft Area",
    subtitleKo: "네 가지 핵심 연습 트랙을 눌러 바로 실습할 수 있는 자료만 모아 봅니다.",
    subtitleEn: "Select one of four craft areas to jump directly into hands-on practice.",
    disclosureLabelKo: "자료 선별 기준",
    disclosureLabelEn: "Curation notes",
    chips: [
      { labelKo: "핵심 트랙", labelEn: "Tracks", valueKo: "4대 연습 분야", valueEn: "4 craft tracks" },
      { labelKo: "검증 출처", labelEn: "Sources", valueKo: "공식·검증 자료", valueEn: "Verified sources" },
      { labelKo: "실습 연결", labelEn: "Hands-on", valueKo: "바로 실습 필터", valueEn: "Practice filter" },
    ],
  },
  "five-stage-workflow": {
    key: "five-stage-workflow",
    route: "/about/workflow",
    src: "/brand/atelier-page-heroes/five-stage-workflow-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/workflow.webp",
    width: 960,
    height: 540,
    altKo: "연필 밑그림부터 완성 단행본까지 다섯 단계 도구가 놓인 작업대 일러스트",
    altEn: "Panoramic sunlit oak bench presenting five craft stations from pencil to bound book",
    eyebrowKo: "웹툰 제작 흐름",
    eyebrowEn: "Production Workflow",
    titleKo: "기획부터 출고까지 한 줄로 잇는 작업 흐름",
    titleEn: "From Story Seed to Final Release",
    subtitleKo: "슬라이더 하나로 각 제작 단계의 화면과 다음 연결 도구를 바로 확인합니다.",
    subtitleEn: "Scrub through every production stage and jump straight to the matching tool.",
    disclosureLabelKo: "단계별 안내",
    disclosureLabelEn: "Stage notes",
    chips: [
      { labelKo: "단계 탐색", labelEn: "Scrubber", valueKo: "인터랙티브 전환", valueEn: "Interactive slider" },
      { labelKo: "역할 연결", labelEn: "Roles", valueKo: "담당별 검색", valueEn: "Role lookup" },
      { labelKo: "자료 받기", labelEn: "Export", valueKo: "단계 표 CSV", valueEn: "Stage table CSV" },
    ],
  },
  "creator-care-concierge": {
    key: "creator-care-concierge",
    route: "/support-creators",
    src: "/brand/atelier-page-heroes/creator-care-concierge-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/community.webp",
    width: 960,
    height: 540,
    altKo: "황동 스탠드와 삼나무 안내 바인더, 청자 찻잔이 놓인 작가 지원 데스크 일러스트",
    altEn: "Welcoming sunlit Korean concierge table with brass lamp, cedar handbooks, and tea",
    eyebrowKo: "작가 지원",
    eyebrowEn: "Creator Support",
    titleKo: "지원받기와 지원하기를 두 갈래로 명쾌하게",
    titleEn: "Clear Paths to Support Creators",
    subtitleKo: "복잡한 약관 설명은 접어 두고 참여 경로와 공개 프로젝트만 선명히 보여 줍니다.",
    subtitleEn: "Choose to receive or give support upfront while folding policy details neatly.",
    disclosureLabelKo: "지원 안전 안내",
    disclosureLabelEn: "Support safety notes",
    chips: [
      { labelKo: "참여 경로", labelEn: "Paths", valueKo: "지원받기·지원하기", valueEn: "Receive & give" },
      { labelKo: "공개 목록", labelEn: "Directory", valueKo: "검색·CSV 보관", valueEn: "Search & CSV" },
      { labelKo: "투명 기준", labelEn: "Clarity", valueKo: "조건 사전 공개", valueEn: "Clear terms" },
    ],
  },
  "living-atelier-tokens": {
    key: "living-atelier-tokens",
    route: "/design",
    src: "/brand/atelier-page-heroes/living-atelier-tokens-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/brush.webp",
    width: 960,
    height: 540,
    altKo: "알라바스터·린넨·소나무 그린·황동 유약 타일과 곡률 자가 놓인 디자인 테이블 일러스트",
    altEn: "Precision studio design table displaying ceramic glaze swatches and radius gauges",
    eyebrowKo: "디자인 시스템",
    eyebrowEn: "Design System",
    titleKo: "차분한 작업실 감각을 이루는 OKLCH 토큰",
    titleEn: "Living Calm Atelier OKLCH Tokens",
    subtitleKo: "색·글자·간격·움직임·컴포넌트 다섯 갈래 규격을 필요할 때만 펼쳐 봅니다.",
    subtitleEn: "Inspect color, type, spacing, motion, and component standards on demand.",
    disclosureLabelKo: "디자인 원칙 보기",
    disclosureLabelEn: "Design principles",
    chips: [
      { labelKo: "색 체계", labelEn: "Color", valueKo: "OKLCH 의미 토큰", valueEn: "OKLCH tokens" },
      { labelKo: "대비 기준", labelEn: "Contrast", valueKo: "WCAG 4.5:1+", valueEn: "WCAG 4.5:1+" },
      { labelKo: "토큰 검색", labelEn: "Search", valueKo: "CSV 내보내기", valueEn: "CSV export" },
    ],
  },
  "drawing-engine-compare": {
    key: "drawing-engine-compare",
    route: "/about/technology/drawing-compare",
    src: "/brand/atelier-page-heroes/drawing-engine-compare-hero.webp",
    jewelIconSrc: "/brand/toonstudio-premium-icons/canvas.webp",
    width: 960,
    height: 540,
    altKo: "G펜, 세필 잉크붓, 황동 오구자가 크림 종이 위에 나란히 놓인 작화 비교 책상 일러스트",
    altEn: "Sunlit craftsman desk showing G-pen, sable ink brush, and brass ruling pen side by side",
    eyebrowKo: "작화 도구 비교",
    eyebrowEn: "Drawing Engine Compare",
    titleKo: "공개 자료 기준으로 정리한 드로잉 도구 비교",
    titleEn: "Transparent Drawing Tool Comparison",
    subtitleKo: "도구별 강점과 솔직한 한계를 카테고리 탭과 필터로 깔끔하게 대조합니다.",
    subtitleEn: "Compare strengths and honest limits cleanly across categories and presets.",
    disclosureLabelKo: "비교 기준 보기",
    disclosureLabelEn: "Methodology notes",
    chips: [
      { labelKo: "비교 범위", labelEn: "Scope", valueKo: "8종 도구 매트릭스", valueEn: "8-tool matrix" },
      { labelKo: "검증 방식", labelEn: "Basis", valueKo: "공개 문서 기준", valueEn: "Public docs basis" },
      { labelKo: "데이터 받기", labelEn: "Export", valueKo: "비교표 CSV", valueEn: "Matrix CSV" },
    ],
  },
});

export function resolveAtelierClarityHeroLocale(
  key: AtelierClarityHeroKey,
  lang: "ko" | "en",
): ResolvedAtelierClarityHeroCopy {
  const hero = ATELIER_CLARITY_PAGE_HEROES_24[key];
  const isKo = lang === "ko";
  return {
    imageSrc: hero.src,
    jewelIconSrc: hero.jewelIconSrc,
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

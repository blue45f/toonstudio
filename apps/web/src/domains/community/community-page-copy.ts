import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";
import type { FanCafeScopeFilter } from "@/shared/lib/types";

export type CommunityScopeCategory = Exclude<FanCafeScopeFilter, "all">;
export type SpectrumDomainId = "draw" | "3d" | "character" | "market" | "collab";

/**
 * 커뮤니티 메인(/community)과 범주 페이지(/community/:scope)가 공유하는
 * 한·영 바이링구얼 카피 정본과 아트워크 매핑.
 */
export const COMMUNITY_PAGE_COPY = {
  browseMenu: defineBilingualText("communityPage", "browseMenu", "커뮤니티 종류 · 참여하기", "Community spaces and participation"),
  sectionView: defineBilingualText("communityPage", "sectionView", "커뮤니티 구역 보기 전환", "Community sections"),
  allSections: defineBilingualText("communityPage", "allSections", "전체", "All"),
  leagueTab: defineBilingualText("communityPage", "leagueTab", "리그", "League"),
  promoteTab: defineBilingualText("communityPage", "promoteTab", "홍보", "Promote"),
  leagueSection: defineBilingualText("communityPage", "leagueSection", "승격 리그 · 활동", "Promotion league & activity"),
  feedSection: defineBilingualText("communityPage", "feedSection", "피드", "Feed"),
  promoteSection: defineBilingualText("communityPage", "promoteSection", "작품 홍보 · 예고편", "Promotion & trailers"),
  guideSection: defineBilingualText("communityPage", "guideSection", "커뮤니티 빠른 길잡이", "Community quick guide"),
  quickGuideRegion: defineBilingualText("communityPage", "quickGuideRegion", "커뮤니티 빠른 길잡이", "Community quick guide"),
  quickGuidePrompt: defineBilingualText(
    "communityPage",
    "quickGuidePrompt",
    "관심 있는 커뮤니티 활동부터 바로 참여해 보세요",
    "Jump right into a community activity that interests you",
  ),
  quickCheckin: defineBilingualText("communityPage", "quickCheckin", "작업 인증", "Work check-in"),
  quickReviews: defineBilingualText("communityPage", "quickReviews", "작품 리뷰·감상평 보기", "Read work reviews"),
  quickTimelapse: defineBilingualText("communityPage", "quickTimelapse", "작화 타임랩스 갤러리", "Drawing timelapse gallery"),
  quickPromoteNew: defineBilingualText("communityPage", "quickPromoteNew", "내 신작 홍보하기", "Promote my new work"),
  quickPromoVideo: defineBilingualText("communityPage", "quickPromoVideo", "홍보 영상·트레일러 만들기", "Create promo trailer"),
  quickCuts: defineBilingualText("communityPage", "quickCuts", "컷츠", "Cuts"),
  quickNewsletter: defineBilingualText("communityPage", "quickNewsletter", "뉴스레터 구독·발송", "Newsletter hub"),
  quickParticipate: defineBilingualText("communityPage", "quickParticipate", "독자·작가 참여와 소식 신청", "Reader and creator participation"),
  leagueRegion: defineBilingualText(
    "communityPage",
    "leagueRegion",
    "오픈 연재 승격 리그 및 창작자 성장 트랙",
    "Open serialization promotion league and creator growth tracks",
  ),
  leagueEyebrow: defineBilingualText("communityPage", "leagueEyebrow", "연재 성장 단계", "Serialization growth stages"),
  leagueHeading: defineBilingualText("communityPage", "leagueHeading", "지금 내 작품에 필요한 단계는?", "Where is your series now?"),
  stageSummary: defineBilingualText(
    "communityPage",
    "stageSummary",
    "연재 단계별로 작품을 소개할 곳과 다음 작업을 찾아보세요.",
    "Find a place to share your work and plan your next step.",
  ),
  promoteSummary: defineBilingualText(
    "communityPage",
    "promoteSummary",
    "신작을 소개하거나 예고편을 만들고 독자와 만나세요.",
    "Introduce a new work or make a trailer for readers.",
  ),
  stageHelp: defineBilingualText(
    "communityPage",
    "stageHelp",
    "단계를 고르면 필요한 작업과 이동할 곳을 볼 수 있어요.",
    "Choose a stage to see what to do and where to go.",
  ),
  tierChallengeBadge: defineBilingualText("communityPage", "tierChallengeBadge", "1단계 · 오픈 연재", "Stage 1 · Open Canvas"),
  tierChallengeLabel: defineBilingualText("communityPage", "tierChallengeLabel", "도전만화 · 오픈 캔버스", "Challenge · Open Canvas"),
  tierChallengeDesc: defineBilingualText(
    "communityPage",
    "tierChallengeDesc",
    "첫 화 공개 · 독자 첫인상 피드백 수집",
    "Publish Episode 1 and gather reader first impressions.",
  ),
  tierChallengeCta: defineBilingualText("communityPage", "tierChallengeCta", "오픈 연재 시작", "Start open series"),
  tierChallengeMeter: defineBilingualText("communityPage", "tierChallengeMeter", "열독 · 피드백 축적", "Reader feedback"),
  tierBestBadge: defineBilingualText("communityPage", "tierBestBadge", "2단계 · 승격 후보", "Stage 2 · Showcase"),
  tierBestLabel: defineBilingualText("communityPage", "tierBestLabel", "베스트도전 · 쇼케이스 승격", "Best Challenge · Showcase"),
  tierBestDesc: defineBilingualText(
    "communityPage",
    "tierBestDesc",
    "작품 소개·대표 컷 등록으로 독자 반응 검증",
    "Share your pitch and key panels to gauge reader response.",
  ),
  tierBestCta: defineBilingualText("communityPage", "tierBestCta", "작품 홍보관 등록", "Submit to showcase"),
  tierBestMeter: defineBilingualText("communityPage", "tierBestMeter", "승격 지표 심사", "Promotion index"),
  tierOriginalsBadge: defineBilingualText("communityPage", "tierOriginalsBadge", "3단계 · 정식 연재", "Stage 3 · Originals"),
  tierOriginalsLabel: defineBilingualText("communityPage", "tierOriginalsLabel", "정식 요일연재 · 오리지널", "Weekly Originals"),
  tierOriginalsDesc: defineBilingualText(
    "communityPage",
    "tierOriginalsDesc",
    "요일별 편성표 확인 · 정기 발행 주기 운영",
    "Explore the weekly lineup and manage release cadence.",
  ),
  tierOriginalsCta: defineBilingualText("communityPage", "tierOriginalsCta", "요일연재 편성표", "Weekly calendar"),
  tierOriginalsMeter: defineBilingualText("communityPage", "tierOriginalsMeter", "주간 독자 도달", "Weekly reach"),
  tierIpBadge: defineBilingualText("communityPage", "tierIpBadge", "4단계 · 수익·IP", "Stage 4 · Revenue & IP"),
  tierIpLabel: defineBilingualText("communityPage", "tierIpLabel", "수익화 · 2차 IP 사업화", "Monetization & IP Expansion"),
  tierIpDesc: defineBilingualText(
    "communityPage",
    "tierIpDesc",
    "작품별 수익·정산 기록 점검 · 다음 제작 설계",
    "Review earnings and settlement records to plan next works.",
  ),
  tierIpCta: defineBilingualText("communityPage", "tierIpCta", "수익·정산 센터", "Revenue center"),
  tierIpMeter: defineBilingualText("communityPage", "tierIpMeter", "정산 · IP 확장", "IP readiness"),
  reaSupportSummary: defineBilingualText("communityPage", "reaSupportSummary", "창작 활동 지원 도구", "Creator support tools"),
  reaLinkTimelapse: defineBilingualText("communityPage", "reaLinkTimelapse", "작업 과정 타임랩스 갤러리", "Production timelapse gallery"),
  reaLinkHuman: defineBilingualText("communityPage", "reaLinkHuman", "직접 그린 창작물 모아보기", "Hand-drawn creator works"),
  reaLinkAiProvenance: defineBilingualText("communityPage", "reaLinkAiProvenance", "AI 보조 표기·색상 팔레트 보기", "AI disclosure & color palette"),
  reaLinkMembership: defineBilingualText("communityPage", "reaLinkMembership", "창작자 멤버십·선공개 후원", "Creator membership & early access"),
  reaLinkRecruiting: defineBilingualText("communityPage", "reaLinkRecruiting", "스튜디오 어시스턴트 구인 매칭", "Studio assistant recruiting"),
  docTitle: defineBilingualText(
    "communityPage",
    "docTitle",
    "커뮤니티 · 웹툰을 함께 읽고 그리는 곳",
    "Community · Read and draw webtoons together",
  ),
  heroTitle: defineBilingualText("communityPage", "heroTitle", "커뮤니티", "Community"),
  heroSummary: defineBilingualText(
    "communityPage",
    "heroSummary",
    "관심 작품을 검색하거나 대화방·신작 홍보에 바로 참여하세요.",
    "Search a series or jump straight into boards and showcase posts.",
  ),
  headerPrimaryCta: defineBilingualText("communityPage", "headerPrimaryCta", "대화방 · 글쓰기", "Open boards & post"),
  headerSecondaryCta: defineBilingualText("communityPage", "headerSecondaryCta", "신작 홍보 등록", "Share a new work"),
  plazaRoleBadge: defineBilingualText("communityPage", "plazaRoleBadge", "독자 · 작가 광장", "Readers & Creators Plaza"),
  plazaFlowAria: defineBilingualText("communityPage", "plazaFlowAria", "커뮤니티 3단계 활동 흐름", "Community 3-step activity flow"),
  plazaStepThreads: defineBilingualText("communityPage", "plazaStepThreads", "대화방", "Threads"),
  plazaStepThreadsDetail: defineBilingualText("communityPage", "plazaStepThreadsDetail", "작품·팬카페 피드", "Works & fan cafes"),
  plazaStepPromote: defineBilingualText("communityPage", "plazaStepPromote", "신작 홍보", "Promote"),
  plazaStepPromoteDetail: defineBilingualText("communityPage", "plazaStepPromoteDetail", "대표 컷·예고편", "Key art & trailers"),
  plazaStepCollab: defineBilingualText("communityPage", "plazaStepCollab", "팀 협업", "Team up"),
  plazaStepCollabDetail: defineBilingualText("communityPage", "plazaStepCollabDetail", "구인·어시스턴트", "Recruiting & gigs"),
  plazaArtAlt: defineBilingualText(
    "communityPage",
    "plazaArtAlt",
    "독자와 작가가 작품 감상과 신작 홍보를 나누는 커뮤니티 광장 아트워크",
    "Community plaza artwork where readers and creators share discussions and new launches",
  ),
  plazaStageCaption: defineBilingualText(
    "communityPage",
    "plazaStageCaption",
    "대화방 → 신작 홍보 → 팀 협업",
    "Threads → Promote → Team up",
  ),
  tagline: defineBilingualText("communityPage", "tagline", "함께 읽고 함께 그리는 웹툰 공간", "Together, We Create More"),
  ctaGallery: defineBilingualText("communityPage", "ctaGallery", "창작자 갤러리", "Creator gallery"),
  ctaCollab: defineBilingualText("communityPage", "ctaCollab", "웹툰 구인·의뢰", "Jobs & commissions"),
  ctaEvents: defineBilingualText("communityPage", "ctaEvents", "이벤트 게시판", "Events board"),
  promoteTitle: defineBilingualText(
    "communityPage",
    "promoteTitle",
    "아마추어 작가의 첫 연재, 새로운 웹툰의 첫 독자",
    "An amateur creator's first series, a new webtoon's first readers",
  ),
  promoteDescription: defineBilingualText(
    "communityPage",
    "promoteDescription",
    "작품 소개·예고편·제작 과정을 공개하고 첫 독자와 피드백을 나눠요.",
    "Share your intro, trailers, and process to connect with early readers.",
  ),
  promoteAmateur: defineBilingualText("communityPage", "promoteAmateur", "아마추어 작가 찾기", "Find amateur creators"),
  promoteTrailer: defineBilingualText("communityPage", "promoteTrailer", "트레일러 상영관", "Trailer theater"),
  promoteNew: defineBilingualText("communityPage", "promoteNew", "내 작품 소개하기", "Introduce my work"),
  directoriesTitle: defineBilingualText("communityPage", "directoriesTitle", "어떤 이야기부터 나눌까요?", "Which story will you talk about first?"),
  directoriesCta: defineBilingualText("communityPage", "directoriesCta", "영감을 내 웹툰으로", "Turn inspiration into my webtoon"),
  promoteEyebrow: defineBilingualText("communityPage", "promoteEyebrow", "작품 쇼케이스", "Work showcase"),
  promoteAmateurBody: defineBilingualText("communityPage", "promoteAmateurBody", "첫 연재 작가 소개 · 응원 피드", "First-series creator intros & cheers"),
  promoteTrailerBody: defineBilingualText("communityPage", "promoteTrailerBody", "신작 예고편 · 제작 타임랩스 모음", "Work trailers & making-of clips"),
  promoteNewBody: defineBilingualText("communityPage", "promoteNewBody", "대표 컷·예고편 등록 및 독자 피드백", "Post key art, trailers & get feedback"),
  promoteStudio: defineBilingualText("communityPage", "promoteStudio", "홍보 영상 스튜디오", "Promo video studio"),
  promoteStudioBody: defineBilingualText("communityPage", "promoteStudioBody", "웹툰 컷 → 10~60초 세로 예고편", "Webtoon panels to 10–60s trailers"),
  promoteStudioCta: defineBilingualText("communityPage", "promoteStudioCta", "예고편 만들기", "Create trailer"),
  promoteOpen: defineBilingualText("communityPage", "promoteOpen", "둘러보기", "Browse"),
  unifiedFeedRegion: defineBilingualText("communityPage", "unifiedFeedRegion", "통합 커뮤니티 피드", "Unified community feed"),
  unifiedFeedLabel: defineBilingualText("communityPage", "unifiedFeedLabel", "통합 커뮤니티 피드", "Unified community feed"),
  scopeEyebrow: defineBilingualText("communityPage", "scopeEyebrow", "커뮤니티", "Community"),
  scopeTitleTemplate: defineBilingualText("communityPage", "scopeTitleTemplate", "{v0} 커뮤니티", "{v0} community"),
  scopeDocTitleTemplate: defineBilingualText("communityPage", "scopeDocTitleTemplate", "{v0} 커뮤니티 · 툰스튜디오", "{v0} community · ToonStudio"),
  scopeNotFoundTitle: defineBilingualText("communityPage", "scopeNotFoundTitle", "없는 커뮤니티예요", "No such community"),
  scopeNotFoundCta: defineBilingualText("communityPage", "scopeNotFoundCta", "통합 커뮤니티로 이동", "Go to the unified community"),
  copyViewLink: defineBilingualText("communityPage", "copyViewLink", "보기 링크 복사", "Copy view link"),
  copiedViewLink: defineBilingualText("communityPage", "copiedViewLink", "복사됨", "Copied"),
  writeCta: defineBilingualText("communityPage", "writeCta", "글쓰기", "Write"),
  moreMenu: defineBilingualText("communityPage", "moreMenu", "더보기", "More"),
  doorsLabel: defineBilingualText("communityPage", "doorsLabel", "커뮤니티 갈래", "Community spaces"),
  doorTalk: defineBilingualText("communityPage", "doorTalk", "대화", "Talk"),
  doorPromote: defineBilingualText("communityPage", "doorPromote", "홍보", "Promote"),
  doorHiring: defineBilingualText("communityPage", "doorHiring", "구인", "Hiring"),
  clearSearchChip: defineBilingualText("communityPage", "clearSearchChip", "검색어 {v0} 지우기", "Clear search {v0}"),
  copyViewLinkFailed: defineBilingualText("communityPage", "copyViewLinkFailed", "복사하지 못했어요. 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL manually."),
} as const;

export const LEAGUE_TIER_COPY_KEYS = {
  challenge: {
    badge: COMMUNITY_PAGE_COPY.tierChallengeBadge,
    label: COMMUNITY_PAGE_COPY.tierChallengeLabel,
    description: COMMUNITY_PAGE_COPY.tierChallengeDesc,
    cta: COMMUNITY_PAGE_COPY.tierChallengeCta,
    meter: COMMUNITY_PAGE_COPY.tierChallengeMeter,
  },
  "best-challenge": {
    badge: COMMUNITY_PAGE_COPY.tierBestBadge,
    label: COMMUNITY_PAGE_COPY.tierBestLabel,
    description: COMMUNITY_PAGE_COPY.tierBestDesc,
    cta: COMMUNITY_PAGE_COPY.tierBestCta,
    meter: COMMUNITY_PAGE_COPY.tierBestMeter,
  },
  originals: {
    badge: COMMUNITY_PAGE_COPY.tierOriginalsBadge,
    label: COMMUNITY_PAGE_COPY.tierOriginalsLabel,
    description: COMMUNITY_PAGE_COPY.tierOriginalsDesc,
    cta: COMMUNITY_PAGE_COPY.tierOriginalsCta,
    meter: COMMUNITY_PAGE_COPY.tierOriginalsMeter,
  },
  "creator-101": {
    badge: COMMUNITY_PAGE_COPY.tierIpBadge,
    label: COMMUNITY_PAGE_COPY.tierIpLabel,
    description: COMMUNITY_PAGE_COPY.tierIpDesc,
    cta: COMMUNITY_PAGE_COPY.tierIpCta,
    meter: COMMUNITY_PAGE_COPY.tierIpMeter,
  },
} as const;

export const LEAGUE_TIER_IMAGES: Readonly<Record<string, string>> = {
  challenge: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
  "best-challenge": "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp",
  originals: "/assets/site-experience/site-art-v1/cards/nb-ranking-constellation-640.webp",
  "creator-101": "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
};

export const COMMUNITY_DIRECTORY_VISUALS: Readonly<
  Record<CommunityScopeCategory, { readonly src: string; readonly domain: SpectrumDomainId }>
> = {
  title: {
    src: "/assets/site-experience/site-art-v1/cards/nb-discover-spotlight-640.webp",
    domain: "3d",
  },
  author: {
    src: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
    domain: "draw",
  },
  pencafe: {
    src: "/assets/site-experience/site-art-v1/cards/nb-community-plaza-640.webp",
    domain: "collab",
  },
  cafe: {
    src: "/assets/site-experience/site-art-v1/cards/nb-market-atelier-640.webp",
    domain: "market",
  },
};

export interface CommunityPromoteCardSpec {
  readonly id: "amateur" | "trailer" | "studio" | "new";
  readonly href: string;
  readonly src: string;
  readonly domain: SpectrumDomainId;
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly ctaKey: string;
}

export const COMMUNITY_PROMOTE_CARDS: readonly CommunityPromoteCardSpec[] = [
  {
    id: "amateur",
    href: "/community/promote?stage=amateur",
    src: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
    domain: "draw",
    titleKey: COMMUNITY_PAGE_COPY.promoteAmateur,
    descriptionKey: COMMUNITY_PAGE_COPY.promoteAmateurBody,
    ctaKey: COMMUNITY_PAGE_COPY.promoteOpen,
  },
  {
    id: "trailer",
    href: "/community/promote?kind=trailer",
    src: "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp",
    domain: "collab",
    titleKey: COMMUNITY_PAGE_COPY.promoteTrailer,
    descriptionKey: COMMUNITY_PAGE_COPY.promoteTrailerBody,
    ctaKey: COMMUNITY_PAGE_COPY.promoteOpen,
  },
  {
    id: "studio",
    href: "/showcase/promo",
    src: "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
    domain: "3d",
    titleKey: COMMUNITY_PAGE_COPY.promoteStudio,
    descriptionKey: COMMUNITY_PAGE_COPY.promoteStudioBody,
    ctaKey: COMMUNITY_PAGE_COPY.promoteStudioCta,
  },
  {
    id: "new",
    href: "/community/promote/new",
    src: "/assets/site-experience/site-art-v1/cards/nb-community-plaza-640.webp",
    domain: "character",
    titleKey: COMMUNITY_PAGE_COPY.promoteNew,
    descriptionKey: COMMUNITY_PAGE_COPY.promoteNewBody,
    ctaKey: COMMUNITY_PAGE_COPY.promoteNew,
  },
] as const;

import { canonicalSitePath } from "@/shared/lib/site-route-metadata";

import type { AppBreadcrumbItem } from "../components/breadcrumb";

const HOME: AppBreadcrumbItem = { ko: "홈", en: "Home", href: "/" };

function trail(parent: AppBreadcrumbItem, leafKo: string, leafEn: string): AppBreadcrumbItem[] {
  return [HOME, parent, { ko: leafKo, en: leafEn }];
}

const MARKET: AppBreadcrumbItem = { ko: "마켓", en: "Market", href: "/market" };
const COMMUNITY: AppBreadcrumbItem = { ko: "커뮤니티", en: "Community", href: "/community" };
const ABOUT: AppBreadcrumbItem = { ko: "소개", en: "About", href: "/about" };
const TECHNOLOGY: AppBreadcrumbItem = { ko: "기술", en: "Technology", href: "/about/technology" };
const TECH_BENCHMARKS: AppBreadcrumbItem = { ko: "세부 벤치마크", en: "Benchmarks", href: "/about/technology/benchmarks" };
const STUDIO: AppBreadcrumbItem = { ko: "Studio", en: "Studio", href: "/studio" };
const PRODUCTION: AppBreadcrumbItem = { ko: "제작", en: "Production", href: "/production" };
const RESEARCH: AppBreadcrumbItem = { ko: "창작 리서치", en: "Research", href: "/research" };
const CREATOR_HUB: AppBreadcrumbItem = { ko: "창작 허브", en: "Creator hub", href: "/creator-hub" };
const SETTINGS: AppBreadcrumbItem = { ko: "설정", en: "Settings", href: "/settings" };
const FORTUNE: AppBreadcrumbItem = { ko: "운세", en: "Fortune", href: "/fortune" };
const CUTS: AppBreadcrumbItem = { ko: "컷츠", en: "Cuts", href: "/cuts" };
const NEWSLETTER: AppBreadcrumbItem = { ko: "뉴스레터", en: "Newsletter", href: "/newsletter" };
const CHARACTER_CHAT: AppBreadcrumbItem = { ko: "캐릭터 토크", en: "Character Talk", href: "/character-chat" };
const COLLABORATE: AppBreadcrumbItem = { ko: "구인·의뢰", en: "Collaboration", href: "/collaborate" };
const SHOWCASE: AppBreadcrumbItem = { ko: "창작 갤러리", en: "Showcase", href: "/showcase" };
const CREATE: AppBreadcrumbItem = { ko: "작품 시작하기", en: "Start a work", href: "/create" };
const INSIGHTS: AppBreadcrumbItem = { ko: "트렌드", en: "Trends", href: "/insights" };
const DISCOVER: AppBreadcrumbItem = { ko: "탐색", en: "Discover", href: "/discover" };
const EVENTS: AppBreadcrumbItem = { ko: "이벤트", en: "Events", href: "/events" };
const OPEN_DATA: AppBreadcrumbItem = { ko: "공개 데이터 창작실", en: "Open data", href: "/research/open-data" };
const LEARN: AppBreadcrumbItem = { ko: "웹툰 배우기", en: "Learn" };

/** 홈 > 대분류 > 중분류 > 현재 페이지 형태의 4단 트레일. */
function trail2(
  parent: AppBreadcrumbItem,
  sub: AppBreadcrumbItem,
  leafKo: string,
  leafEn: string,
): AppBreadcrumbItem[] {
  return [HOME, parent, sub, { ko: leafKo, en: leafEn }];
}

/**
 * 주요 2뎁스 이상 경로의 브레드크럼 트레일.
 *
 * 큐레이션 방식으로 운영한다: 라벨은 사람이 고른 한·영 문구를 그대로 쓰며,
 * 등록되지 않은 경로는 빈 배열을 돌려준다(브레드크럼 미표시). 새 경로를 추가할
 * 때는 이 테이블에 한 줄을 더하고 `withRouteBreadcrumb`으로 감싸면 된다.
 *
 * 2026-10-13 UX 고도화: 정적 라우트 237개 중 2뎁스 이상 주요 경로의 커버리지를
 * 57개 → 121개로 넓혔다. 동적 세그먼트(:id 등)와 스튜디오 내부 경로는 각 셸이
 * 자체 위치 표시를 소유하므로 여기 넣지 않는다.
 */
const CURATED_TRAILS: Record<string, AppBreadcrumbItem[]> = {
  "/market/browse": trail(MARKET, "둘러보기", "Browse"),
  "/market/fit": trail(MARKET, "핏 랩", "Fit lab"),
  "/market/publish": trail(MARKET, "소재 등록", "Publish"),
  "/market/manage": trail(MARKET, "내 등록 소재", "My assets"),
  "/market/library": trail(MARKET, "내 소재", "Library"),
  "/market/wishlist": trail(MARKET, "찜한 소재", "Wishlist"),
  "/market/compare": trail(MARKET, "비교", "Compare"),
  "/market/orders": trail(MARKET, "주문·결제 내역", "Orders"),
  "/community/cafes": trail(COMMUNITY, "장르 카페", "Cafes"),
  "/community/events": trail(COMMUNITY, "이벤트", "Events"),
  "/community/promote": trail(COMMUNITY, "홍보 게시판", "Promote"),
  "/collaborate": [HOME, { ko: "구인·의뢰", en: "Collaboration" }],
  "/team/recruiting": [HOME, { ko: "협업", en: "Team", href: "/team" }, { ko: "인재·지원 관리", en: "Recruiting" }],
  "/about/compare": trail(ABOUT, "경쟁사 비교", "Competitor comparison"),
  "/compare/studio": [HOME, { ko: "작품 비교", en: "Compare", href: "/compare" }, { ko: "스튜디오 도구 벤치마크", en: "Studio tool benchmark" }],
  "/tech": [HOME, { ko: "차세대 기술 쇼케이스", en: "Next-Gen Tech Showcase" }],
  "/devices": [HOME, { ko: "보조 기기 허브", en: "Multi-device hub" }],
  "/watch": [HOME, { ko: "보조 기기 허브", en: "Multi-device hub", href: "/devices" }, { ko: "스마트워치 컴패니언", en: "Smartwatch companion" }],
  "/tech/infrastructure": [HOME, { ko: "기술 쇼케이스", en: "Tech Showcase", href: "/tech" }, { ko: "분산 인프라 구성도", en: "Infrastructure" }],
  "/docs/infrastructure": [HOME, TECHNOLOGY, { ko: "분산 인프라 구성도", en: "Infrastructure" }],
  "/about/workflow": trail(ABOUT, "제작 과정", "Workflow"),
  "/about/principles": trail(ABOUT, "제품 원칙", "Principles"),
  "/about/technology": [HOME, ABOUT, { ko: "기술", en: "Technology" }],
  "/about/technology/architecture": [HOME, ABOUT, TECHNOLOGY, { ko: "아키텍처", en: "Architecture" }],
  "/about/technology/infrastructure": [HOME, ABOUT, TECHNOLOGY, { ko: "분산 인프라 구성도", en: "Infrastructure" }],
  "/about/technology/exclusive-capabilities": [HOME, ABOUT, TECHNOLOGY, { ko: "독자 기술·신기능", en: "Exclusive capabilities" }],
  "/about/technology/3d-benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "3D 서비스 비교", en: "3D benchmarks" }],
  "/about/technology/ai-benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "AI 서비스 비교", en: "AI benchmarks" }],
  "/about/technology/collab-benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "협업 서비스 비교", en: "Collab benchmarks" }],
  "/about/technology/market-benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "마켓 서비스 비교", en: "Market benchmarks" }],
  "/about/technology/virtual-office-benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "가상 오피스 비교", en: "Virtual office benchmarks" }],
  "/about/technology/libraries": [HOME, ABOUT, TECHNOLOGY, { ko: "라이브러리", en: "Libraries" }],
  "/about/technology/story": [HOME, ABOUT, TECHNOLOGY, { ko: "제작 스토리", en: "Story" }],
  "/about/technology/guides": [HOME, ABOUT, TECHNOLOGY, { ko: "적용 가이드", en: "Guides" }],
  "/about/technology/references": [HOME, ABOUT, TECHNOLOGY, { ko: "참고 자료", en: "References" }],
  "/about/technology/field-notes": [HOME, ABOUT, TECHNOLOGY, { ko: "심화 노트", en: "Field notes" }],
  "/about/technology/deck": [HOME, ABOUT, TECHNOLOGY, { ko: "발표 모드", en: "Deck" }],
  "/about/technology/videos": [HOME, ABOUT, TECHNOLOGY, { ko: "영상", en: "Video" }],
  "/about/technology/licenses": [HOME, ABOUT, TECHNOLOGY, { ko: "라이선스", en: "Licenses" }],
  "/about/technology/glossary": [HOME, ABOUT, TECHNOLOGY, { ko: "용어집", en: "Glossary" }],
  "/about/technology/drawing-compare": [HOME, ABOUT, TECHNOLOGY, { ko: "드로잉 비교", en: "Draw compare" }],
  "/about/technology/atlas": [HOME, ABOUT, TECHNOLOGY, { ko: "기술 도감", en: "Tech atlas" }],
  "/about/technology/playbook": [HOME, ABOUT, TECHNOLOGY, { ko: "플레이북", en: "Playbook" }],
  "/about/technology/benchmarks": [HOME, ABOUT, TECHNOLOGY, { ko: "세부 벤치마크", en: "Benchmarks" }],
  "/about/technology/benchmarks/brushes": [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko: "브러시 비교", en: "Brushes" }],
  "/about/technology/benchmarks/filters": [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko: "필터 비교", en: "Filters" }],
  "/about/technology/benchmarks/collab-office": [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko: "협업·가상 오피스", en: "Collab & Virtual Office" }],
  "/about/technology/benchmarks/3d-studio": [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko: "3D·CAD·조형", en: "3D & CAD" }],
  "/about/technology/benchmarks/ai-assist": [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko: "AI 보조·권리", en: "AI Assist & Rights" }],
  "/product-tour": [HOME, { ko: "제품 투어", en: "Product tour" }],
  "/brand-film": [HOME, { ko: "브랜드 필름", en: "Brand film" }],
  "/promo-library": [HOME, { ko: "홍보 영상 자료실", en: "Promo video library" }],
  "/membership": [HOME, { ko: "멤버십", en: "Membership" }],
  "/membership/usage": [HOME, { ko: "멤버십", en: "Membership", href: "/membership" }, { ko: "이용 내역", en: "Usage" }],
  "/account/points": [HOME, { ko: "내 정보", en: "My profile", href: "/me" }, { ko: "포인트 지갑", en: "Points wallet" }],
  "/settings/ai": trail(SETTINGS, "AI 설정", "AI settings"),
  "/settings/integrations": trail(SETTINGS, "연동", "Integrations"),
  "/settings/api-keys": [HOME, SETTINGS, { ko: "연동", en: "Integrations", href: "/settings/integrations" }, { ko: "API 키 허브", en: "API key hub" }],
  "/studio/new": trail(STUDIO, "새 작품", "New work"),
  "/studio/import": trail(STUDIO, "가져오기", "Import"),
  "/studio/assets": trail(STUDIO, "작품 재료", "Assets"),
  "/studio/toolchain": trail(STUDIO, "툴체인", "Toolchain"),
  "/studio/engines": trail(STUDIO, "엔진", "Engines"),
  "/studio/jobs": trail(STUDIO, "작업", "Jobs"),
  "/studio/growth": trail(STUDIO, "그로스 랩", "Growth lab"),
  "/studio/manual": trail(STUDIO, "매뉴얼", "Manual"),
  "/production/projects": trail(PRODUCTION, "프로젝트", "Projects"),
  "/production/workspaces": trail(PRODUCTION, "워크스페이스", "Workspaces"),
  "/research/assets": trail(RESEARCH, "레퍼런스 아틀라스", "Reference atlas"),
  "/research/catalog": trail(RESEARCH, "작품 리서치 랩", "Catalog lab"),
  "/research/books": trail(RESEARCH, "만화·도서 판본", "Books"),
  "/research/open-data": trail(RESEARCH, "공개 데이터 창작실", "Open data"),
  "/creator-hub/references": trail(CREATOR_HUB, "창작 레퍼런스", "References"),
  "/story-lab": [HOME, { ko: "스토리 연구실", en: "Story lab" }],
  "/learn/recipes": [HOME, { ko: "웹툰 배우기", en: "Learn" }, { ko: "제작 레시피", en: "Recipes" }],
  "/ecosystem/education": [HOME, { ko: "생태계", en: "Ecosystem", href: "/ecosystem" }, { ko: "교육 허브", en: "Education" }],
  "/pricing": [HOME, { ko: "요금제", en: "Pricing" }],
  // 운세 — 가벼운 즐길 거리도 "지금 어디인지"는 항상 보여준다.
  "/fortune/today": trail(FORTUNE, "오늘의 운세", "Today"),
  "/fortune/tarot": trail(FORTUNE, "타로", "Tarot"),
  "/fortune/saju": trail(FORTUNE, "사주", "Saju"),
  "/fortune/zodiac": trail(FORTUNE, "별자리", "Zodiac"),
  "/fortune/compatibility": trail(FORTUNE, "궁합", "Compatibility"),
  "/fortune/monthly": trail(FORTUNE, "월간 운세", "Monthly"),
  "/fortune/yearly": trail(FORTUNE, "연간 운세", "Yearly"),
  "/fortune/prescription": trail(FORTUNE, "독서 처방", "Reading prescription"),
  // 리서치 데스크 하위 자료실
  "/research/3d-assets": trail(RESEARCH, "3D 소재", "3D assets"),
  "/research/archive": trail(RESEARCH, "아카이브", "Archive"),
  "/research/creatures": trail(RESEARCH, "생물 자료", "Creatures"),
  "/research/fonts": trail(RESEARCH, "폰트", "Fonts"),
  "/research/materials": trail(RESEARCH, "소재", "Materials"),
  "/research/material-assets": trail(RESEARCH, "PBR 소재", "Material assets"),
  "/research/music-metadata": trail(RESEARCH, "음악 메타데이터", "Music metadata"),
  "/research/open-creation": trail(RESEARCH, "오픈 창작", "Open creation"),
  "/research/packs": trail(RESEARCH, "리서치 팩", "Research packs"),
  "/research/space-assets": trail(RESEARCH, "우주 소재", "Space assets"),
  "/research/weather-light": trail(RESEARCH, "날씨·빛", "Weather & light"),
  "/research/rijksmuseum": trail(RESEARCH, "릭스미술관", "Rijksmuseum"),
  "/research/vam": trail(RESEARCH, "V&A", "V&A"),
  "/research/catalog/notebook": trail2(RESEARCH, { ko: "작품 리서치 랩", en: "Catalog lab", href: "/research/catalog" }, "리서치 노트", "Research notebook"),
  "/research/open-data/nasa": trail2(RESEARCH, OPEN_DATA, "NASA", "NASA"),
  "/research/open-data/smithsonian": trail2(RESEARCH, OPEN_DATA, "스미스소니언", "Smithsonian"),
  "/research/open-data/wikimedia": trail2(RESEARCH, OPEN_DATA, "위키미디어", "Wikimedia"),
  "/research/open-data/europeana": trail2(RESEARCH, OPEN_DATA, "유로피아나", "Europeana"),
  "/research/open-data/korean": trail2(RESEARCH, OPEN_DATA, "국내 공개 데이터", "Korean open data"),
  "/research/open-data/internetarchive": trail2(RESEARCH, OPEN_DATA, "인터넷 아카이브", "Internet Archive"),
  "/research/open-data/ambientcg": trail2(RESEARCH, OPEN_DATA, "ambientCG", "ambientCG"),
  "/research/open-data/dpla": trail2(RESEARCH, OPEN_DATA, "DPLA", "DPLA"),
  "/research/open-data/gbif": trail2(RESEARCH, OPEN_DATA, "GBIF", "GBIF"),
  "/research/open-data/kheritage": trail2(RESEARCH, OPEN_DATA, "국가유산", "Korean heritage"),
  "/research/open-data/musicbrainz": trail2(RESEARCH, OPEN_DATA, "MusicBrainz", "MusicBrainz"),
  "/research/open-data/neis": trail2(RESEARCH, OPEN_DATA, "나이스 교육정보", "NEIS"),
  "/research/open-data/tourapi": trail2(RESEARCH, OPEN_DATA, "관광 정보", "TourAPI"),
  "/research/open-data/vam": trail2(RESEARCH, OPEN_DATA, "V&A", "V&A"),
  // 컷츠·뉴스레터·캐릭터 토크
  "/cuts/studio": trail(CUTS, "컷츠 클립 만들기", "Create a Cuts clip"),
  "/cuts/rewards": trail(CUTS, "리워드", "Rewards"),
  "/newsletter/compose": trail(NEWSLETTER, "뉴스레터 보내기", "Send a newsletter"),
  "/character-chat/manage": trail(CHARACTER_CHAT, "캐릭터 챗 관리", "Manage chats"),
  // 커뮤니티·협업
  "/community/timelapses": trail(COMMUNITY, "타임랩스", "Timelapses"),
  "/collaborate/gallery": trail(COLLABORATE, "작업 갤러리", "Gallery"),
  "/collaborate/new": trail(COLLABORATE, "새 의뢰", "New request"),
  "/collaborate/positions": trail(COLLABORATE, "포지션", "Positions"),
  "/collaborate/workspace": trail(COLLABORATE, "워크스페이스", "Workspace"),
  // 제작·연재
  "/production/pinned-review": trail(PRODUCTION, "고정 검수", "Pinned review"),
  "/production/workspaces/join": trail2(PRODUCTION, { ko: "워크스페이스", en: "Workspaces", href: "/production/workspaces" }, "워크스페이스 합류", "Join workspace"),
  "/studio/analytics": trail(STUDIO, "창작자 애널리틱스", "Creator analytics"),
  "/studio/templates": trail(STUDIO, "템플릿", "Templates"),
  "/create/challenges": trail(CREATE, "챌린지", "Challenges"),
  "/create/promo": trail(CREATE, "홍보", "Promo"),
  "/showcase/challenges": trail(SHOWCASE, "챌린지", "Challenges"),
  "/showcase/promo": trail(SHOWCASE, "홍보", "Promo"),
  "/showcase/reviews": trail(SHOWCASE, "리뷰", "Reviews"),
  // 창작자·생태계·발견
  "/creator/early-access": trail(STUDIO, "얼리 액세스 관리", "Early access"),
  "/creator/membership": trail(STUDIO, "창작자 멤버십 설정", "Creator membership"),
  "/creator/revenue": trail(STUDIO, "창작자 수익·정산", "Creator revenue"),
  "/memberships": [HOME, { ko: "내 공간", en: "My space", href: "/my" }, { ko: "구독 중인 멤버십", en: "My memberships" }],
  "/market/seller": trail(MARKET, "판매자 센터", "Seller center"),
  "/asset-points": trail(MARKET, "포인트 지갑", "Asset points wallet"),
  "/research/checklist": [HOME, { ko: "리서치", en: "Research", href: "/research" }, { ko: "출판·권리 체크리스트", en: "Preflight checklist" }],
  "/community/reviews": trail(COMMUNITY, "작품 리뷰", "Reviews"),
  "/community/promote/new": trail2(COMMUNITY, { ko: "홍보 게시판", en: "Promote", href: "/community/promote" }, "홍보글 작성", "Write promo post"),
  "/studio/pdf-workbench": trail(STUDIO, "PDF·전자책 워크벤치", "PDF & eBook workbench"),
  "/studio/support": trail(STUDIO, "창작자 지원 센터", "Creator support"),
  "/studio/motion-webtoon": trail(STUDIO, "모션 웹툰 메이커", "Motion webtoon maker"),
  "/studio/ai-lab": trail(STUDIO, "AI 실험실", "AI lab"),
  "/studio/brushes": trail(STUDIO, "브러시 관리", "Brush manager"),
  "/studio/color": trail(STUDIO, "색상·팔레트", "Color & palette"),
  "/studio/character": trail(STUDIO, "캐릭터 시트", "Character sheets"),
  "/studio/poser": trail(STUDIO, "3D 포즈 도구", "3D poser"),
  "/studio/bg3d": trail(STUDIO, "3D 배경 도구", "3D backgrounds"),
  "/studio/publish": trail(STUDIO, "작품 발행", "Publish work"),
  "/publish": trail(STUDIO, "연재·발행 관리", "Publishing desk"),
  "/automation": trail(STUDIO, "작업 자동화", "Automation"),
  "/integrations": [HOME, TECHNOLOGY, { ko: "MCP · CLI · 플러그인 연동", en: "MCP, CLI & Plugins" }],
  "/developers": [HOME, { ko: "개발자·오픈 API", en: "Developers & API" }],
  "/features": trail(ABOUT, "전체 기능", "Features overview"),
  "/creator-support": trail(ABOUT, "신인·학생 창작자 지원", "Creator support program"),
  "/support-creators": trail(COMMUNITY, "창작자 응원·후원", "Support creators"),
  "/support-us": trail(ABOUT, "서비스 후원 안내", "Support ToonStudio"),
  "/ecosystem/collaboration": [HOME, { ko: "생태계", en: "Ecosystem", href: "/ecosystem" }, { ko: "협업", en: "Collaboration" }],
  "/ecosystem/fandom": [HOME, { ko: "생태계", en: "Ecosystem", href: "/ecosystem" }, { ko: "팬덤", en: "Fandom" }],
  "/ecosystem/library": [HOME, { ko: "생태계", en: "Ecosystem", href: "/ecosystem" }, { ko: "라이브러리", en: "Library" }],
  "/learn/education": [HOME, LEARN, { ko: "교육 허브", en: "Education" }],
  "/insights/resources": trail(INSIGHTS, "리소스 인사이트", "Resource insights"),
  "/discover/works": trail(DISCOVER, "작품 탐색", "Browse works"),
  "/events/beta-open": trail(EVENTS, "베타 오픈", "Beta open"),
  "/about/data": trail(ABOUT, "데이터 안내", "Data"),
  "/about/crawler": trail(ABOUT, "수집 안내", "Crawler"),
  "/team/organization": [HOME, { ko: "협업", en: "Team", href: "/team" }, { ko: "조직", en: "Organization" }],
};

/** 경로에 대한 브레드크럼 트레일을 돌려준다. 큐레이션에 없으면 빈 배열. */
export function resolveBreadcrumbTrail(pathname: string): AppBreadcrumbItem[] {
  const canonical = canonicalSitePath(pathname);
  return CURATED_TRAILS[canonical] ?? [];
}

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
const TECH_DECK: AppBreadcrumbItem = { ko: "발표 모드", en: "Deck", href: "/about/technology/deck" };
const TECH_BENCHMARKS: AppBreadcrumbItem = { ko: "세부 벤치마크", en: "Benchmarks", href: "/about/technology/benchmarks" };
const STUDIO: AppBreadcrumbItem = { ko: "스튜디오", en: "Studio", href: "/studio" };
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
const DISCOVER: AppBreadcrumbItem = { ko: "작품 찾기", en: "Discover", href: "/discover" };
const EVENTS: AppBreadcrumbItem = { ko: "이벤트", en: "Events", href: "/events" };
const OPEN_DATA: AppBreadcrumbItem = { ko: "공개 데이터 창작실", en: "Open data", href: "/research/open-data" };
const LEARN: AppBreadcrumbItem = { ko: "웹툰 배우기", en: "Learn", href: "/learn" };

const ECOSYSTEM: AppBreadcrumbItem = { ko: "생태계", en: "Ecosystem", href: "/ecosystem" };
const TEAM: AppBreadcrumbItem = { ko: "협업", en: "Team", href: "/team" };

/** 홈 > 대분류 > 중분류 > 현재 페이지 형태의 4단 트레일. */
function trail2(parent: AppBreadcrumbItem, sub: AppBreadcrumbItem, leafKo: string, leafEn: string): AppBreadcrumbItem[] {
  return [HOME, parent, sub, { ko: leafKo, en: leafEn }];
}

const tech = (ko: string, en: string): AppBreadcrumbItem[] => [HOME, ABOUT, TECHNOLOGY, { ko, en }];
const techBench = (ko: string, en: string): AppBreadcrumbItem[] => [HOME, ABOUT, TECHNOLOGY, TECH_BENCHMARKS, { ko, en }];
const root = (ko: string, en: string): AppBreadcrumbItem[] => [HOME, { ko, en }];
const openData = (ko: string, en = ko): AppBreadcrumbItem[] => trail2(RESEARCH, OPEN_DATA, ko, en);
const studio = (ko: string, en: string): AppBreadcrumbItem[] => trail(STUDIO, ko, en);
const res = (ko: string, en: string): AppBreadcrumbItem[] => trail(RESEARCH, ko, en);
const fort = (ko: string, en: string): AppBreadcrumbItem[] => trail(FORTUNE, ko, en);
const mkt = (ko: string, en: string): AppBreadcrumbItem[] => trail(MARKET, ko, en);

/** 주요 2뎁스 이상 경로의 큐레이션 브레드크럼 트레일(미등록 경로는 빈 배열). */
const CURATED_TRAILS: Record<string, AppBreadcrumbItem[]> = {
  "/market/browse": mkt("둘러보기", "Browse"),
  "/market/fit": mkt("소재 적용 테스트", "Fit lab"),
  "/market/publish": mkt("소재 등록", "Publish"),
  "/market/manage": mkt("내 등록 소재", "My assets"),
  "/market/library": mkt("내 소재", "Library"),
  "/market/wishlist": mkt("찜한 소재", "Wishlist"),
  "/market/compare": mkt("비교", "Compare"),
  "/market/orders": mkt("주문·결제 내역", "Orders"),
  "/community/cafes": trail(COMMUNITY, "장르 카페", "Cafes"),
  "/community/events": trail(COMMUNITY, "이벤트", "Events"),
  "/community/participate": trail(COMMUNITY, "독자·작가 참여", "Reader & creator participation"),
  "/community/promote": trail(COMMUNITY, "홍보 게시판", "Promote"),
  "/collaborate": [HOME, { ko: "구인·의뢰", en: "Collaboration" }],
  "/team/recruiting": trail(TEAM, "인재·지원 관리", "Recruiting"),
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
  "/about/technology/architecture": tech("아키텍처", "Architecture"),
  "/about/technology/infrastructure": tech("분산 인프라 구성도", "Infrastructure"),
  "/about/technology/exclusive-capabilities": tech("독자 기술·신기능", "Exclusive capabilities"),
  "/about/technology/3d-benchmarks": tech("3D 서비스 비교", "3D benchmarks"),
  "/about/technology/ai-benchmarks": tech("AI 서비스 비교", "AI benchmarks"),
  "/about/technology/story-benchmarks": tech("스토리·콘티 비교", "Story benchmarks"),
  "/about/technology/lettering-benchmarks": tech("식자·현지화 비교", "Lettering benchmarks"),
  "/about/technology/collab-benchmarks": tech("협업 서비스 비교", "Collab benchmarks"),
  "/about/technology/publish-benchmarks": tech("출판·권리 비교", "Publish benchmarks"),
  "/about/technology/runtime-benchmarks": tech("성능·로컬 GPU 비교", "Runtime benchmarks"),
  "/about/technology/market-benchmarks": tech("마켓 서비스 비교", "Market benchmarks"),
  "/about/technology/monetization-benchmarks": tech("수익화·IP 비교", "Monetization benchmarks"),
  "/about/technology/automation-benchmarks": tech("제작자 자동화 비교", "Automation benchmarks"),
  "/about/technology/virtual-office-benchmarks": tech("가상 오피스 비교", "Virtual office benchmarks"),
  "/about/technology/libraries": tech("라이브러리", "Libraries"),
  "/about/technology/story": tech("제작 스토리", "Story"),
  "/about/technology/guides": tech("적용 가이드", "Guides"),
  "/about/technology/references": tech("참고 자료", "References"),
  "/about/technology/field-notes": tech("심화 노트", "Field notes"),
  "/about/technology/deck": tech("발표 모드", "Deck"),
  "/about/technology/deck/ppt": [HOME, ABOUT, TECHNOLOGY, TECH_DECK, { ko: "10슬라이드 PPT 덱", en: "10-Slide PPT Deck" }],
  "/about/technology/videos": tech("영상", "Video"),
  "/about/technology/licenses": tech("라이선스", "Licenses"),
  "/about/technology/glossary": tech("용어집", "Glossary"),
  "/about/technology/drawing-compare": tech("드로잉 비교", "Draw compare"),
  "/about/technology/atlas": tech("기술 도감", "Tech atlas"),
  "/about/technology/playbook": tech("플레이북", "Playbook"),
  "/about/technology/benchmarks": tech("세부 벤치마크", "Benchmarks"),
  "/about/technology/benchmarks/brushes": techBench("브러시 비교", "Brushes"),
  "/about/technology/benchmarks/filters": techBench("필터 비교", "Filters"),
  "/about/technology/benchmarks/collab-office": techBench("협업·가상 오피스", "Collab & Virtual Office"),
  "/about/technology/benchmarks/3d-studio": techBench("3D·CAD·조형", "3D & CAD"),
  "/about/technology/benchmarks/ai-assist": techBench("AI 보조·권리", "AI Assist & Rights"),
  "/product-tour": root("제품 투어", "Product tour"),
  "/brand-film": root("브랜드 필름", "Brand film"),
  "/promo-library": root("홍보 영상 자료실", "Promo video library"),
  "/membership": root("멤버십", "Membership"),
  "/membership/usage": [HOME, { ko: "멤버십", en: "Membership", href: "/membership" }, { ko: "이용 내역", en: "Usage" }],
  "/account/points": [HOME, { ko: "내 정보", en: "My profile", href: "/me" }, { ko: "포인트 지갑", en: "Points wallet" }],
  "/settings/ai": trail(SETTINGS, "AI 설정", "AI settings"),
  "/settings/integrations": trail(SETTINGS, "작업 도구 연결", "Integrations"),
  "/settings/api-keys": [HOME, SETTINGS, { ko: "작업 도구 연결", en: "Integrations", href: "/settings/integrations" }, { ko: "API 키 관리", en: "API key hub" }],
  "/studio/new": studio("새 작품", "New work"),
  "/studio/import": studio("가져오기", "Import"),
  "/studio/assets": studio("작품 재료", "Assets"),
  "/studio/toolchain": studio("툴체인", "Toolchain"),
  "/studio/engines": studio("엔진", "Engines"),
  "/studio/jobs": studio("작업", "Jobs"),
  "/studio/growth": studio("그로스 랩", "Growth lab"),
  "/studio/manual": studio("매뉴얼", "Manual"),
  "/production/projects": trail(PRODUCTION, "프로젝트", "Projects"),
  "/production/workspaces": trail(PRODUCTION, "제작 작업실", "Workspaces"),
  "/research/assets": res("레퍼런스 아틀라스", "Reference atlas"),
  "/research/catalog": res("작품 비교 연구실", "Catalog lab"),
  "/research/books": res("만화·도서 판본", "Books"),
  "/research/open-data": res("공개 데이터 창작실", "Open data"),
  "/creator-hub/references": trail(CREATOR_HUB, "창작 레퍼런스", "References"),
  "/story-lab": root("스토리 연구실", "Story lab"),
  "/learn": root("웹툰 배우기", "Learn"),
  "/learn/resources": trail(LEARN, "강좌·자료", "Courses & resources"),
  "/learn/classroom": trail(LEARN, "클래스룸", "Classroom"),
  "/learn/classes": trail(LEARN, "클래스", "Classes"),
  "/learn/trace": trail(LEARN, "따라 그리기", "Trace practice"),
  "/learn/direction": trail(LEARN, "연출 실습", "Direction practice"),
  "/learn/recipes": trail(LEARN, "제작 레시피", "Recipes"),
  "/learn/studio": trail(LEARN, "스튜디오 실습 과정", "Studio practice"),
  "/learn/glossary": trail(LEARN, "용어 사전", "Glossary"),
  "/learn/process": trail(LEARN, "웹툰 제작 과정", "Production process"),
  "/learn/careers": trail(LEARN, "진로·직무 안내", "Careers & roles"),
  "/learn/contract-checklist": trail(LEARN, "계약서 검토", "Contract checklist"),
  "/learn/accessibility": trail(LEARN, "접근성 안내", "Accessible webtoons"),
  "/learn/records": trail(LEARN, "내 학습 기록", "My records"),
  "/learn/lti/deep-linking": trail(LEARN, "교육 플랫폼 연동", "LTI integration"),
  "/ecosystem/education": trail(ECOSYSTEM, "교육 허브", "Education"),
  "/pricing": root("요금제", "Pricing"),
  "/help": root("도움말", "Help"),
  "/market": root("마켓", "Market"),
  "/discover": root("작품 찾기", "Discover"),
  "/explore": trail(DISCOVER, "조건 탐색", "Explore"),
  "/ranking": trail(DISCOVER, "통합 랭킹", "Rankings"),
  "/calendar": trail(DISCOVER, "연재 캘린더", "Release calendar"),
  "/search": trail(DISCOVER, "작품 검색", "Search"),
  "/recommend": trail(DISCOVER, "취향 추천", "Recommendations"),
  "/random": trail(DISCOVER, "랜덤 작품", "Surprise pick"),
  "/compare": trail(DISCOVER, "작품 비교", "Compare stories"),
  "/tags": trail(DISCOVER, "태그 탐색", "Tags"),
  "/authors": trail(DISCOVER, "작가 디렉터리", "Authors"),
  "/insights": root("트렌드", "Trends"),
  "/news": trail(DISCOVER, "새 소식", "News"),
  "/guide": trail(DISCOVER, "작품 가이드", "Guide"),
  "/library": [HOME, { ko: "내 공간", en: "My space", href: "/my" }, { ko: "내 서재", en: "My library" }],
  "/my": root("내 공간", "My space"),
  "/me": [HOME, { ko: "내 공간", en: "My space", href: "/my" }, { ko: "공개 프로필", en: "Public profile" }],
  "/fortune/today": fort("오늘의 운세", "Today"),
  "/fortune/tarot": fort("타로", "Tarot"),
  "/fortune/saju": fort("사주", "Saju"),
  "/fortune/zodiac": fort("별자리", "Zodiac"),
  "/fortune/compatibility": fort("궁합", "Compatibility"),
  "/fortune/monthly": fort("월간 운세", "Monthly"),
  "/fortune/yearly": fort("연간 운세", "Yearly"),
  "/fortune/prescription": fort("독서 처방", "Reading prescription"),
  "/research/3d-assets": res("3D 모델·배경 재료", "3D assets"),
  "/research/archive": res("아카이브", "Archive"),
  "/research/creatures": res("생물 자료", "Creatures"),
  "/research/fonts": res("폰트", "Fonts"),
  "/research/materials": res("소재 도감", "Materials"),
  "/research/material-assets": res("3D 재질 소재", "Material assets"),
  "/research/music-metadata": res("음악 메타데이터", "Music metadata"),
  "/research/open-creation": res("오픈 창작", "Open creation"),
  "/research/packs": res("리서치 팩", "Research packs"),
  "/research/space-assets": res("우주 소재", "Space assets"),
  "/research/weather-light": res("날씨·빛", "Weather & light"),
  "/research/rijksmuseum": res("릭스미술관 고증 자료실", "Rijksmuseum"),
  "/research/vam": res("빅토리아 앨버트 박물관", "V&A"),
  "/research/catalog/notebook": trail2(RESEARCH, { ko: "작품 리서치 랩", en: "Catalog lab", href: "/research/catalog" }, "리서치 노트", "Research notebook"),
  "/research/open-data/nasa": openData("NASA"),
  "/research/open-data/smithsonian": openData("스미스소니언", "Smithsonian"),
  "/research/open-data/wikimedia": openData("위키미디어", "Wikimedia"),
  "/research/open-data/europeana": openData("유로피아나", "Europeana"),
  "/research/open-data/korean": openData("국내 공개 데이터", "Korean open data"),
  "/research/open-data/internetarchive": openData("인터넷 아카이브", "Internet Archive"),
  "/research/open-data/ambientcg": openData("ambientCG"),
  "/research/open-data/dpla": openData("DPLA"),
  "/research/open-data/gbif": openData("GBIF"),
  "/research/open-data/kheritage": openData("국가유산", "Korean heritage"),
  "/research/open-data/musicbrainz": openData("MusicBrainz"),
  "/research/open-data/neis": openData("나이스 교육정보", "NEIS"),
  "/research/open-data/tourapi": openData("관광 정보", "TourAPI"),
  "/research/open-data/vam": openData("빅토리아 앨버트 박물관", "V&A"),
  "/cuts/studio": trail(CUTS, "컷츠 클립 만들기", "Create a Cuts clip"),
  "/cuts/rewards": trail(CUTS, "리워드", "Rewards"),
  "/newsletter/compose": trail(NEWSLETTER, "뉴스레터 보내기", "Send a newsletter"),
  "/character-chat/manage": trail(CHARACTER_CHAT, "캐릭터 챗 관리", "Manage chats"),
  "/community/timelapses": trail(COMMUNITY, "타임랩스", "Timelapses"),
  "/collaborate/gallery": trail(COLLABORATE, "작업 갤러리", "Gallery"),
  "/collaborate/new": trail(COLLABORATE, "새 의뢰", "New request"),
  "/collaborate/positions": trail(COLLABORATE, "모집 공고", "Positions"),
  "/collaborate/workspace": trail(COLLABORATE, "협업 작업실", "Workspace"),
  "/production/pinned-review": trail(PRODUCTION, "고정 검수", "Pinned review"),
  "/production/workspaces/join": trail2(PRODUCTION, { ko: "제작 작업실", en: "Workspaces", href: "/production/workspaces" }, "작업실 합류", "Join workspace"),
  "/studio/analytics": studio("창작자 애널리틱스", "Creator analytics"),
  "/studio/templates": studio("템플릿", "Templates"),
  "/create/challenges": trail(CREATE, "챌린지", "Challenges"),
  "/create/promo": trail(CREATE, "홍보", "Promo"),
  "/showcase/challenges": trail(SHOWCASE, "챌린지", "Challenges"),
  "/showcase/promo": trail(SHOWCASE, "홍보", "Promo"),
  "/showcase/reviews": trail(SHOWCASE, "리뷰", "Reviews"),
  "/creator/early-access": studio("얼리 액세스 관리", "Early access"),
  "/creator/membership": studio("창작자 멤버십 설정", "Creator membership"),
  "/creator/revenue": studio("창작자 수익·정산", "Creator revenue"),
  "/memberships": [HOME, { ko: "내 공간", en: "My space", href: "/my" }, { ko: "구독 중인 멤버십", en: "My memberships" }],
  "/market/seller": mkt("판매자 센터", "Seller center"),
  "/asset-points": mkt("포인트 지갑", "Asset points wallet"),
  "/research/checklist": [HOME, { ko: "리서치", en: "Research", href: "/research" }, { ko: "출판·권리 체크리스트", en: "Preflight checklist" }],
  "/community/reviews": trail(COMMUNITY, "작품 리뷰", "Reviews"),
  "/community/promote/new": trail2(COMMUNITY, { ko: "홍보 게시판", en: "Promote", href: "/community/promote" }, "홍보글 작성", "Write promo post"),
  "/studio/pdf-workbench": studio("PDF·전자책 워크벤치", "PDF & eBook workbench"),
  "/studio/support": studio("창작자 지원 센터", "Creator support"),
  "/studio/motion-webtoon": studio("모션 웹툰 메이커", "Motion webtoon maker"),
  "/studio/ai-lab": studio("AI 창작 실험실", "AI Creative Lab"),
  "/studio/brushes": studio("브러시 관리", "Brush manager"),
  "/studio/color": studio("색상·팔레트", "Color & palette"),
  "/studio/character": studio("캐릭터 시트", "Character sheets"),
  "/studio/poser": studio("3D 포즈 도구", "3D poser"),
  "/studio/bg3d": studio("3D 배경 도구", "3D backgrounds"),
  "/studio/publish": studio("작품 발행", "Publish work"),
  "/publish": studio("연재·발행 관리", "Publishing desk"),
  "/automation": studio("작업 자동화", "Automation"),
  "/integrations": [HOME, TECHNOLOGY, { ko: "작업 도구 연결", en: "MCP, CLI & Plugins" }],
  "/developers": root("개발자·오픈 API", "Developers & API"),
  "/features": trail(ABOUT, "전체 기능", "Features overview"),
  "/creator-support": trail(ABOUT, "신인·학생 창작자 지원", "Creator support program"),
  "/support-creators": trail(COMMUNITY, "창작자 응원·후원", "Support creators"),
  "/support-us": trail(ABOUT, "서비스 후원 안내", "Support ToonStudio"),
  "/ecosystem/collaboration": trail(ECOSYSTEM, "협업", "Collaboration"),
  "/ecosystem/fandom": trail(ECOSYSTEM, "팬덤", "Fandom"),
  "/ecosystem/library": trail(ECOSYSTEM, "라이브러리", "Library"),
  "/learn/education": trail(LEARN, "교육 허브", "Education"),
  "/insights/resources": trail(INSIGHTS, "리소스 인사이트", "Resource insights"),
  "/discover/works": trail(DISCOVER, "작품 탐색", "Browse works"),
  "/events/beta-open": trail(EVENTS, "베타 오픈", "Beta open"),
  "/about/data": trail(ABOUT, "데이터 안내", "Data"),
  "/about/crawler": trail(ABOUT, "수집 안내", "Crawler"),
  "/team/organization": trail(TEAM, "조직", "Organization"),
};

/** 경로에 대한 브레드크럼 트레일을 돌려준다. 큐레이션에 없으면 빈 배열. */
export function resolveBreadcrumbTrail(pathname: string): AppBreadcrumbItem[] {
  const canonical = canonicalSitePath(pathname);
  if (CURATED_TRAILS[canonical]) return CURATED_TRAILS[canonical]!;
  if (canonical.startsWith("/learn/paths/")) return trail(LEARN, "학습 경로", "Learning path");
  if (canonical.startsWith("/learn/lessons/")) return trail(LEARN, "강좌 레슨", "Lesson");
  return [];
}

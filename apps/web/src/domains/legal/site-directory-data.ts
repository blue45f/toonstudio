import {
  Bell,
  BookOpen,
  Briefcase,
  Database,
  MessageCircle,
  Search,
  ShieldCheck,
  Paintbrush,
  UserRound,
  UsersRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { DECK_TRACKS } from "./technology/engineering-deck-state";
import { ENGINEERING_CHAPTER_COUNT } from "./technology/engineering-tech-pages";

import {
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  type SiteNavigationGroup,
  type SiteNavigationText,
} from "@/shared/components/site-navigation";
import {
  primarySiteRouteAuthority,
  type SitePrimaryRouteId,
} from "@/shared/lib/site-route-authority";

interface ExtendedDestination {
  readonly href: string;
  readonly label: SiteNavigationText;
  readonly description: SiteNavigationText;
}

interface ExtendedDestinationGroup {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly label: SiteNavigationText;
  readonly description: SiteNavigationText;
  readonly items: readonly ExtendedDestination[];
}

const destination = (
  href: string,
  ko: string,
  en: string,
  koDescription: string,
  enDescription: string,
): ExtendedDestination => ({
  href,
  label: { ko, en },
  description: { ko: koDescription, en: enDescription },
});

const authorityDestination = (id: SitePrimaryRouteId): ExtendedDestination => {
  const definition = primarySiteRouteAuthority(id);
  return destination(
    definition.canonicalPath,
    definition.label.ko,
    definition.label.en,
    definition.description.ko,
    definition.description.en,
  );
};

const I = SITE_NAVIGATION_ITEMS;

/**
 * Sitemap-specific primary information architecture.
 *
 * Global navigation intentionally stays compact and context-aware. The sitemap needs a different
 * job: expose the whole product without making creators understand the Studio/Spectrum split first.
 *
 * 그룹 구성은 사이트맵 전용이지만, 핵심 그룹의 이름은 단일 지도(SITE_NAVIGATION_GROUPS)의
 * 그룹 이름을 그대로 쓴다 — 같은 영역이 표면마다 다른 이름으로 불리면 사용자는 다른 곳으로
 * 착각한다. 대응: start-create→create, learn-prepare→grow, discover-inspire→discover,
 * connect-manage→connect.
 */
export const SITEMAP_CORE_DESTINATION_GROUPS: readonly SiteNavigationGroup[] = [
  {
    id: "start-create",
    label: { ko: "만들기", en: "Create" },
    description: {
      ko: "새 작품을 시작하고 기존 프로젝트, 소재, 출판 흐름으로 바로 이동",
      en: "Start a work or jump straight into projects, assets and publishing",
    },
    items: [I.production, I.studio, I.make, I.studioAssets, I.publish],
  },
  {
    id: "learn-prepare",
    label: { ko: "자료·성장", en: "Research & grow" },
    description: {
      ko: "제작 지식, 참고자료, 기회, 오늘의 영감을 실제 작업에 연결",
      en: "Connect learning, references, opportunities and daily inspiration to the work",
    },
    items: [I.learn, I.research, I.technology, I.opportunities, I.now],
  },
  {
    id: "discover-inspire",
    label: { ko: "작품 찾기", en: "Discover" },
    description: {
      ko: "검색, 랭킹, 연재 일정, 추천, 데이터에서 다음 작품과 아이디어 찾기",
      en: "Find the next story or idea through discovery, rankings, schedules and data",
    },
    items: [I.explore, I.ranking, I.calendar, I.recommend, I.fortune, I.insights],
  },
  {
    id: "connect-manage",
    label: { ko: "함께 보기", en: "Connect" },
    description: {
      ko: "작품을 공유하고 리뷰, 커뮤니티, 협업, 내 기록까지 이어서 관리",
      en: "Share work and continue through reviews, community, collaboration and your records",
    },
    items: [I.gallery, I.reviews, I.community, I.collaborate, I.play, I.library, I.me, I.home],
  },
];

export const PERSONAL_DESTINATIONS = [
  {
    id: "profile-account",
    href: "/me",
    icon: UserRound,
    label: { ko: "프로필·계정", en: "Profile & account" },
    description: {
      ko: "프로필과 계정 정보, 내 활동 관리",
      en: "Manage your profile, account details and activity",
    },
  },
  {
    id: "messages",
    href: "/messages",
    icon: MessageCircle,
    label: { ko: "쪽지", en: "Messages" },
    description: {
      ko: "회원 간 쪽지와 받은 요청 확인",
      en: "Review member messages and incoming requests",
    },
  },
  {
    id: "messages-new",
    href: "/messages/new",
    icon: MessageCircle,
    label: { ko: "새 쪽지", en: "New message" },
    description: {
      ko: "회원에게 새 쪽지 또는 대화 요청 보내기",
      en: "Send a new message or conversation request",
    },
  },
  {
    id: "notification-settings",
    href: "/settings/notifications",
    icon: Bell,
    label: { ko: "알림 설정", en: "Notification settings" },
    description: {
      ko: "종류별 알림 수신과 직군 알림 적용 상태 관리",
      en: "Manage per-category notifications and role notification settings",
    },
  },
  {
    id: "role-settings",
    href: "/settings/role",
    icon: Briefcase,
    label: { ko: "직군·작업환경", en: "Role & workspace" },
    description: {
      ko: "내 직군 프로필과 직군에 맞는 작업환경 개인화 관리",
      en: "Manage your role profile and role-based workspace personalization",
    },
  },
  ...SITE_UTILITY_NAVIGATION,
] as const;

/**
 * Canonical user-facing destinations only. Dynamic detail pages, administrator and authentication
 * routes, redirect aliases, Studio companion windows and unfinished placeholders stay out of the
 * public directory.
 */
export const SITEMAP_EXTENDED_DESTINATION_GROUPS: readonly ExtendedDestinationGroup[] = [
  {
    id: "creator-network",
    icon: UsersRound,
    label: { ko: "창작자 연결", en: "Creator network" },
    description: { ko: "협업, 교육, 팬 활동과 자료실", en: "Collaboration, education, fan activity and resources" },
    items: [
      destination("/creators", "창작자", "Creators", "창작자와 활동 살펴보기", "Explore creators and their activity"),
      destination("/home", "내 스튜디오", "My studio", "선택 작품의 공간과 목록에서 이어서 작업", "Continue your selected work in spatial or list view"),
      destination("/onboarding/character", "캐릭터 선택", "Choose character", "서비스와 가상스튜디오에서 사용할 내 캐릭터 선택", "Choose your identity for the service and virtual studio"),
      destination("/team", "팀 작업실", "Team workspace", "작품 멤버와 채용·면접 작업실 연결", "Connect project members, hiring and interviews"),
      destination("/team/organization", "조직 홈", "Organization home", "회사·스튜디오 단위 조직 프로필과 소속 팀 연결·현황 관리", "Manage your organization profile, linked teams and status rollups"),
      destination("/hub", "둘러보기", "Explore hub", "작품, 소재, 창작자, 학습 찾기", "Find works, materials, creators and learning"),
      destination("/about/studio", "스튜디오 소개", "Studio introduction", "기존 제작 가이드와 서비스 기능 살펴보기", "Explore the preserved production guides and features"),
      destination("/collaborate/positions", "조건별 인력 모집", "Find hiring positions", "역할, 도구, 보수 조건으로 모집 자리 찾기", "Find positions by role, tools and compensation"),
      destination("/team/recruiting", "받은 지원 관리", "Applications", "이력서, 지원, 제안, 면접, 합류를 관리", "Manage resumes, applications, offers, interviews and onboarding"),
      destination("/collaborate/gallery", "창작자 경력·포트폴리오", "Creator career gallery", "공개에 동의한 경력과 포트폴리오 링크 살펴보기", "Explore opted-in career records and portfolio links"),
      destination("/ecosystem", "창작 생태계", "Creator ecosystem", "창작 생태계 서비스 찾기", "Explore creator ecosystem services"),
      destination("/ecosystem/collaboration", "협업 연결", "Collaboration", "협업 서비스를 살펴보기", "Explore collaboration services"),
      destination("/ecosystem/education", "창작 교육", "Creator education", "창작 교육 서비스를 살펴보기", "Explore creator education services"),
      destination("/ecosystem/fandom", "팬 커뮤니티", "Fandom", "팬 활동과 커뮤니티 찾기", "Explore fan activity and communities"),
      destination("/ecosystem/library", "생태계 자료실", "Ecosystem library", "생태계 자료 모아보기", "Explore ecosystem resources"),
      destination("/learn/education", "교육 안내", "Education", "교육 과정과 기능 안내", "Explore education courses and tools"),
    ],
  },
  {
    id: "events-membership",
    icon: UsersRound,
    label: { ko: "이벤트, 멤버십, 후원", en: "Events, membership & support" },
    description: { ko: "이벤트에 참여하고 멤버십과 후원 확인", en: "Explore events, membership and support" },
    items: [
      destination("/community/events", "커뮤니티 이벤트", "Community events", "커뮤니티 이벤트 찾기", "Explore community events"),
      destination("/community/timelapses", "타임랩스 갤러리", "Timelapse gallery", "작품이 완성되는 과정을 짧은 영상으로 모아 보기", "Watch artworks come together in short timelapses"),
      destination("/events", "이벤트 안내", "Events", "이벤트 목록과 안내 확인", "Explore events and announcements"),
      destination("/events/beta-open", "베타 오픈 안내", "Beta opening", "베타 오픈 소식 확인", "Read the beta opening announcement"),
      destination("/pricing", "요금제", "Pricing", "무료·유료 플랜과 포함 기능 비교", "Compare free and paid plans and what they include"),
      destination("/membership", "멤버십", "Membership", "멤버십 안내 확인", "Explore membership"),
      destination("/membership/usage", "멤버십 사용 내역", "Membership usage", "멤버십 사용 내역 확인", "Review membership usage"),
      destination("/memberships", "내 구독 멤버십", "My memberships", "내가 가입 중인 창작자 멤버십과 혜택 관리", "Manage your active creator memberships and perks"),
      destination("/creator/revenue", "창작자 수익·정산", "Creator revenue", "후원, 멤버십, 선공개, 마켓 수익 집계와 정산 내역", "Track tips, memberships, early access and market revenue"),
      destination("/creator/membership", "창작자 멤버십 설정", "Creator membership", "창작자 후원 티어 생성·수정과 월 정기 수익 확인", "Create and manage supporter tiers and recurring revenue"),
      destination("/creator/early-access", "얼리 액세스 관리", "Early access settings", "작품별 얼리 액세스 기간과 정책 관리", "Configure supporter early-access windows per title"),
      destination("/account/points", "포인트 지갑", "Asset points wallet", "활동으로 모은 포인트 적립·사용과 판매·컷츠 리워드 내역 확인", "Review earned and spent activity points, sales and Cuts rewards"),
      destination("/support-creators", "신인·학생 창작자 지원·후원", "Support creators", "신인·학생 창작자 제작 지원 프로그램과 후원 안내 확인", "Explore creator support programs and sponsorship"),
      destination("/support-us", "서비스 후원", "Support the service", "서비스 후원 안내 확인", "Explore service support"),
    ],
  },
  {
    id: "studio-foundation",
    icon: Wrench,
    label: { ko: "Studio 시작·프로젝트", en: "Studio & projects" },
    description: {
      ko: "연재 관리·내 작업, 프로젝트, 작품 재료, 검수·내보내기로 이어지는 기본 진입점",
      en: "Entry points for series management, your work, projects, project assets and review & export",
    },
    items: [
      destination("/create", "작품 시작하기", "Start a work", "새 작품, 템플릿, 이어가기를 한 화면에서 고르기", "Start new, begin from a template or continue — in one place"),
      authorityDestination("production"),
      authorityDestination("studio-home"),
      authorityDestination("studio-new"),
      destination("/studio/space", "가상 스튜디오", "Virtual studio", "내 캐릭터로 걷고 만나고 함께 작업하는 공간", "Walk, meet and work together as your character"),
      destination("/production/projects", "제작 프로젝트 목록", "Production projects", "일정, 담당, 검수 상태를 기준으로 운영 프로젝트 찾기", "Find operating projects by schedule, assignment and review state"),
      authorityDestination("studio-assets"),
      destination(
        "/market",
        "소재 마켓",
        "Materials market",
        "호환성과 사용 권리를 확인하고 새 소재 탐색",
        "Discover assets with compatibility and rights information",
      ),
      authorityDestination("studio-publish"),
      destination("/studio/manual", "Studio 사용 설명서", "Studio manual", "도구·작업 흐름·문제 해결 안내", "Learn tools, workflows and troubleshooting"),
      destination("/studio/mcp", "MCP · CLI 연동 안내", "MCP & CLI integration guide", "외부 도구 연결과 명령행 사용 방법", "Connect external tools and use the command line"),
    ],
  },
  {
    id: "drawing-character-media",
    icon: Paintbrush,
    label: { ko: "드로잉, 캐릭터, 미디어", en: "Drawing, character & media" },
    description: {
      ko: "웹툰 컷, 브러시, 캐릭터, 애니메이션, 사운드 제작 도구",
      en: "Tools for panels, brushes, characters, animation and sound",
    },
    items: [
      destination("/studio/comic", "웹툰 만들기", "Create a webtoon", "컷, 말풍선, 대사를 한 화면에서 구성", "Arrange panels, balloons and dialogue in one workspace"),
      destination("/studio/easy-comic", "쉬운 웹툰", "Easy Comic", "컷과 대사 중심으로 4컷·세로 웹툰 빠르게 완성하기", "Assemble 4-panel and vertical webtoons fast with cuts and dialogue"),
      destination("/studio/assets/characters/new", "캐릭터 만들기", "Create a character", "캐릭터, 표정, 포즈와 3D 참고 제작", "Build characters, expressions, poses and 3D references"),
      destination("/studio/character", "캐릭터 작업실", "Character workspace", "캐릭터 외형, 표정, 자세 제작", "Build character looks, expressions and poses"),
      destination("/studio/animation", "애니메이션 작업실", "Animation workspace", "프레임과 움직임을 편집", "Edit frames and motion"),
      destination("/studio/motion-webtoon", "모션 웹툰", "Motion webtoon", "컷에 움직임과 자막을 넣어 영상으로 내보내기", "Add motion and captions to cuts and export a video"),
      destination("/studio/brushes", "Studio 브러시", "Studio brushes", "작업 중 브러시를 선택하고 조정", "Choose and tune brushes while editing"),
      destination("/studio/assets/brushes/new", "브러시 연구실", "Brush lab", "브러시를 만들고 시험하기", "Build and test custom brushes"),
      destination("/studio/assets/audio", "음악·사운드", "Music & sound", "작품에 연결할 음원 만들기", "Create audio for your work"),
      destination("/studio/storyworld", "스토리월드", "Storyworld", "인물, 장소, 설정의 관계 정리", "Organize characters, locations and story relationships"),
      destination("/studio/character-convert", "캐릭터 변환", "Character conversion", "2D 캐릭터를 제작용 형식으로 변환", "Convert 2D characters into production-ready formats"),
      destination("/studio/pdf-workbench", "PDF·전자책 워크벤치", "PDF & eBook workbench", "원고를 인쇄, 전자책, 포트폴리오용 PDF로 조판하고 내보내기", "Typeset and export manuscripts as print, eBook or portfolio PDFs"),
      destination("/cuts", "숏폼 컷츠 피드", "Cuts short-form feed", "세로형 웹툰 명장면 클립을 감상하고 원작으로 바로 이동", "Watch vertical webtoon highlight clips and jump to the original work"),
      destination("/cuts/studio", "컷츠 클립 스튜디오", "Cuts clip studio", "웹툰 컷에 자막·모션을 더해 숏폼 클립 만들기", "Add captions and motion to webtoon panels to create short-form clips"),
      destination("/cuts/rewards", "컷츠 창작 리워드", "Cuts creator rewards", "컷츠 클립 조회·원작 유입 기반 리워드 확인", "Review rewards earned from Cuts clip views and original work referrals"),
      destination("/character-chat", "AI 캐릭터 토크", "Character Talk", "작가가 승인한 캐논 설정으로 작품 속 캐릭터와 대화", "Chat with story characters using author-approved canon settings"),
      destination("/character-chat/manage", "캐릭터 챗 캐논 관리", "Manage Character Chats", "작가용 캐릭터 성격, 말투, 금지 주제 설정 및 챗 공개 관리", "Configure character personality, speech style, forbidden topics and chat visibility"),
    ],
  },
  {
    id: "three-d-scenes",
    icon: Database,
    label: { ko: "3D·장면 제작", en: "3D & scene building" },
    description: {
      ko: "배경, 포즈, 모델링, CAD, 조형, 재질, 카메라 컷까지 3D 장면 제작",
      en: "Build 3D scenes from backgrounds and poses to modeling, materials and shots",
    },
    items: [
      destination("/studio/bg3d", "3D 배경", "3D backgrounds", "장면 배경과 카메라 구도 설계", "Build scene backgrounds and camera composition"),
      destination("/studio/poser", "포즈 스튜디오", "Pose studio", "인체 포즈와 구도 참고 만들기", "Create pose and composition references"),
      destination("/studio/3d/dcc/model", "3D 모델링", "3D modeling", "메시를 만들고 편집하는 기본 작업 모드", "Create and edit meshes in the core modeling mode"),
      destination("/studio/3d/dcc/build", "3D 공간 제작", "3D environment build", "방, 배경, 공간 구조 제작", "Build rooms, backgrounds and spatial structures"),
      destination("/studio/3d/dcc/cad", "정밀 CAD", "Precision CAD", "치수 기반 솔리드와 소품 설계", "Design dimensioned solids and props"),
      destination("/studio/3d/dcc/sculpt", "3D 조형", "3D sculpting", "브러시로 형태와 디테일 조형", "Sculpt forms and detail with brushes"),
      destination("/studio/3d/dcc/material", "재질·UV", "Materials & UV", "표면 재질과 UV 구성", "Build surface materials and UV layouts"),
      destination("/studio/3d/dcc/shot", "컷·선화", "Shot & line art", "카메라 컷과 비사실 렌더 설계", "Design camera shots and non-photoreal rendering"),
      destination("/studio/lift3d", "2D → 3D 변환", "2D to 3D lift", "이미지 소재를 3D 장면으로 확장", "Lift image subjects into 3D scenes"),
      destination("/studio/anchor-lab", "캐릭터 앵커 연구실 (실험)", "Character anchor lab (experimental)", "정/반측 턴테이블 앵커 세트를 만들고 후보 이미지를 휴리스틱 참고 점수로 견주기", "Build front/side/back anchor sets and compare candidate images with a heuristic reference score"),
    ],
  },
  {
    id: "ai-production-tools",
    icon: Wrench,
    label: { ko: "AI·제작 도구·런타임", en: "AI, tools & runtimes" },
    description: {
      ko: "생성 기능·외부 엔진·처리 작업·개인 AI 런타임을 한곳에서 설정",
      en: "Configure generation, external engines, jobs and personal AI runtimes",
    },
    items: [
      destination("/studio/generate", "생성 도구 연결", "Generation tools", "생성 기능의 연결 상태와 사용 조건 확인", "Review generation availability and requirements"),
      destination("/studio/toolchain", "제작 도구", "Production tools", "효과, OCR, 영상, 3D, 출판 흐름 연결", "Connect effects, OCR, media, 3D and publishing workflows"),
      destination("/studio/engines", "설치·라이선스", "Engines & licenses", "외부 실행기 설치와 사용 조건 확인", "Review local engines and license boundaries"),
      destination("/studio/jobs", "처리 중 작업", "Production jobs", "무거운 제작 작업과 결과 영수증 관리", "Manage production jobs and result receipts"),
      destination("/studio/ai-lab", "AI 실험실", "AI lab", "사용자 키로 창작 추론 작업 실행", "Run creator-funded inference workflows"),
      destination("/studio/ai-runtime", "개인 AI 런타임", "Personal AI runtime", "직접 운영하는 추론 서버 연결", "Connect a creator-operated inference server"),
      destination("/studio/branching-cuttoon", "분기형 컷툰 실험", "Branching cuttoon lab", "독자가 선택지로 이야기를 고르는 컷툰을 만들고 미리 읽기", "Build and preview a cuttoon whose story branches by reader choices"),
      destination("/settings/ai", "AI 연결과 사용 순서", "AI connections and routing", "자동 무료 AI, 내 API 키와 기능별 사용 순서 관리", "Manage automatic free AI, personal credentials and per-capability routing"),
      destination("/studio/ecosystem", "창작 생태계", "Creator ecosystem", "제작 도구, 작업, 리소스를 한곳에서 관리", "Manage creation tools, work and resources together"),
      destination("/studio/analytics", "창작자 애널리틱스", "Creator analytics", "시리즈별 조회, 반응, 구독 전환과 회차별 리텐션 확인", "Review series views, reactions, subscriptions and episode retention"),
      destination("/studio/growth", "창작 성장 대시보드", "Creator growth dashboard", "작품 성과·운영 과제·다음 성장 단계를 한곳에서 관리", "Manage performance, operating tasks and the next growth stage in one place"),
      destination("/studio/growth-ip", "작가 성장·IP 확장", "Creator growth & IP", "신인 발굴, 지원, 웹소설 각색, 판권, 교육, 협업 관리", "Manage creator support, adaptation, rights, education and collaboration"),
      destination("/studio/environment", "사용 환경 안내", "Environment guide", "브라우저 기능·PWA 설치, 권한, 오프라인 준비 상태 점검", "Check browser capabilities, PWA installation, permissions and offline readiness"),
      destination("/devices", "보조 기기 연결 허브", "Multi-device hub", "태블릿, 보조 화면, 외장 입력기, E-Ink 교정 기기 연결과 브라우저 지원 점검", "Connect companion screens, input peripherals and E-Ink proofing devices, and check browser support"),
      destination("/studio/ecosystem/viewer", "생태계 뷰어", "Ecosystem viewer", "연결된 제작 자산과 흐름을 시각화", "Visualize connected creative assets and workflows"),
      destination("/studio/support", "작가 지원 센터", "Creator support center", "스토리, 제작, 인력, 판권, 현지화, 환경 지원 브리프 작성과 안내", "Support center and brief builder for story, production, staffing and rights"),
      destination("/automation", "작업 자동화", "Workflow automation", "반복 제작, 검수, 내보내기 작업을 자동화 레시피로 연결", "Connect repetitive production, review and export tasks into automation recipes"),
      destination("/developers", "개발자·오픈 API", "Developers & Open API", "외부 도구 연동, 웹훅, API 스키마와 확장 가이드", "External tool integration, webhooks, API schemas and extension guides"),
      destination("/integrations", "MCP · CLI · 플러그인 연동 안내", "MCP, CLI & plugin integration guide", "Claude·Cursor·Antigravity MCP, Blender 5.3 3D 브리지, 비개발자 페어링과 파일 왕복 규격 안내", "Guides for Claude/Cursor/Antigravity MCP, Blender 5.3 3D bridge, zero-CLI pairing and file roundtrips"),
      destination("/settings/integrations", "외부 서비스 연동", "Service integrations", "클라우드 저장소, 알림, 발행 채널 등 외부 연동 설정", "Manage cloud storage, notification and publishing channel integrations"),
      destination("/settings/api-keys", "API 키 허브", "API key hub", "개인 AI·연동 서비스용 API 키 등록과 사용 상태 점검", "Register and inspect API keys for personal AI and connected services"),
    ],
  },
  {
    id: "learning-planning",
    icon: BookOpen,
    label: { ko: "학습·기획", en: "Learning & planning" },
    description: { ko: "제작을 배우고 이야기, 연출, 진행 기록을 구체화", en: "Learn production and shape stories, direction and progress" },
    items: [
      destination("/learn", "웹툰 제작 강좌", "Creation courses", "기초부터 Studio 실습까지", "Learn from foundations to studio practice"),
      destination("/learn/direction", "컷 연출 실습", "Panel direction practice", "샷·앵글·컷 간격을 바꿔 보며 스크롤 연출 익히기", "Explore shots, camera angles, panel spacing and vertical scrolling"),
      destination("/learn/glossary", "웹툰 용어 사전", "Creation glossary", "제작 용어와 예시 빠르게 찾기", "Find production terms and examples"),
      destination("/learn/studio", "Studio 실습 과정", "Studio practice", "배운 내용을 작업공간에서 따라 하기", "Practice lessons inside the workspace"),
      destination("/learn/contract-checklist", "웹툰 계약서 검토 체크리스트", "Webtoon contract checklist", "표준계약서 항목과 내 계약서를 하나씩 대조", "Compare your contract with the standard contract item by item"),
      destination("/learn/records", "학습 기록 관리", "Learning records", "진행 기록을 백업하고 복원", "Back up and restore learning progress"),
      destination("/learn/recipes", "제작 레시피", "Creative recipes", "연출을 직접 조작하며 학습", "Learn direction through hands-on recipes"),
      destination("/learn/accessibility", "접근성 있는 웹툰 만들기", "Accessible webtoons", "키보드 작업, 받아쓰기, 보기 설정·대체 텍스트 안내", "Keyboard work, dictation, display settings and alt text"),
      destination("/story-lab", "스토리 연구실", "Story lab", "인물, 욕망, 갈등 설계", "Shape characters, desire and conflict"),
    ],
  },
  {
    id: "production-collaboration",
    icon: UsersRound,
    label: { ko: "검수, 협업, 홍보", en: "Review, collaboration & promotion" },
    description: {
      ko: "버전, 검수, 공유, 발표, 협업, 작품 홍보까지 완성 이후의 흐름",
      en: "Review, version, share, present, collaborate and promote finished work",
    },
    items: [
      destination("/team/people", "사람·권한 관리", "People and access", "팀 소속·프로젝트 접근·이용 한도 관리", "Manage team membership, project access and usage"),
      destination("/team/people/join", "팀 합류", "Join a team", "초대 코드·링크로 초대받은 팀에 합류", "Join an invited team with a code or link"),
      destination("/studio/review", "리뷰·승인", "Review & approval", "작업을 검수하고 의견 반영", "Review work and resolve feedback"),
      destination("/showcase/reviews", "승인 검수본 전시", "Approved review showcase", "공개에 동의한 고정 승인본을 안전하게 열람", "Browse immutable approved review snapshots that were explicitly published"),
      destination("/studio/versions", "버전·복구", "Versions & recovery", "저장 이력과 복구 지점 관리", "Manage version history and recovery points"),
      destination("/studio/present", "발표 모드", "Presentation mode", "작업을 발표용 화면으로 확인", "Preview work in presentation mode"),
      destination("/studio/share", "공유 설정", "Sharing", "링크와 협업 권한 관리", "Manage links and collaboration access"),
      destination("/studio/join", "협업 참여", "Join collaboration", "초대받은 공동 작업에 참여", "Join an invited collaborative session"),
      destination("/collaborate/new", "구인·의뢰 등록", "Post collaboration", "팀원 모집·작업 의뢰·작업자 홍보 등록", "Post a team opening, commission or availability listing"),
      destination("/community/promote", "작품 홍보", "Promote work", "작품과 창작 활동을 커뮤니티에 소개", "Share creative work with the community"),
      destination("/community/promote/new", "홍보 글 작성", "Create promotion", "새 작품, 연재, 창작 활동 홍보 글 작성", "Create a promotion for a release or creative activity"),
      destination("/showcase/promo", "프로모션 제작", "Promotion studio", "작품 홍보용 영상·이미지와 소재 만들기", "Create promotional videos, visuals and assets"),
      destination("/publish", "연재·발행 데스크", "Publishing desk", "완성 원고의 공개·연재 일정과 배포 채널 관리", "Manage release schedules and distribution channels for finished manuscripts"),
      destination("/newsletter", "내 뉴스레터 구독", "My newsletter subscriptions", "구독한 작가의 새 화 소식지 수신 주기와 구독 관리", "Manage your author newsletter subscriptions and delivery cadence"),
      destination("/newsletter/compose", "작가용 뉴스레터 발송", "Send author newsletter", "내 구독자에게 새 화 소식과 근황을 이메일로 발송", "Compose and send new-episode updates to your subscribers"),
    ],
  },
  {
    id: "asset-market",
    icon: Database,
    label: { ko: "소재 마켓·내 소재", en: "Asset market & library" },
    description: {
      ko: "소재를 찾고 비교하고 등록하며 내 소재와 배포 상태 관리",
      en: "Find, compare, publish and manage assets and listings",
    },
    items: [
      destination("/market/browse", "소재 둘러보기", "Browse assets", "종류·사용권으로 리소스 찾기", "Find resources by type and license"),
      destination("/market/fit", "핏 랩", "Asset fit lab", "현재 작업에 맞는 소재 점검", "Evaluate assets against the current project"),
      destination("/market/publish", "소재 등록", "Publish an asset", "마켓에 리소스 제출·배포", "Submit and publish resources to Market"),
      destination("/market/manage", "판매·배포 관리", "Manage listings", "등록한 소재와 배포 상태 관리", "Manage published assets and distribution"),
      destination("/market/seller", "포인트 판매·공동구매", "Point sales & group buys", "활동 포인트로 창작자 리스팅을 사고파고 공동구매로 함께 확정", "Buy and sell creator listings with activity points, or confirm together through group buys"),
      destination("/market/library", "내 소재", "My assets", "획득한 리소스 관리", "Manage acquired resources"),
      destination("/market/orders", "구매·주문 내역", "Orders", "소재 주문과 구매 내역 확인", "Review asset orders and purchase history"),
      destination("/market/cart", "소재 장바구니", "Asset cart", "담아 둔 소재를 확인하고 구매 이어가기", "Review saved cart items and continue purchasing"),
      destination("/market/wishlist", "찜한 소재", "Saved assets", "나중에 사용할 리소스", "Keep resources for later"),
      destination("/market/compare", "소재 비교", "Compare assets", "후보 리소스의 차이 비교", "Compare shortlisted resources"),
    ],
  },
  {
    id: "reference-library",
    icon: BookOpen,
    label: { ko: "작품·레퍼런스 자료실", en: "Works & reference library" },
    description: {
      ko: "공개 작품, 작가, 창작 참고자료와 출처가 확인된 리서치 묶음 탐색",
      en: "Explore public works, creators and sourced creative references",
    },
    items: [
      destination("/showcase/challenges", "창작 챌린지", "Creative challenges", "주제별 창작 이벤트", "Join themed creative events"),
      destination("/authors", "작가별 보기", "Browse creators", "작가와 대표 작품 탐색", "Explore creators and representative work"),
      destination("/discover/works", "만화·작법서 탐색", "Comics & craft books", "만화와 창작 참고서를 함께 검색", "Search comics and creative craft books"),
      destination("/read/spatial", "공간형 웹툰 감상", "Spatial comic reader", "준비한 컷을 공간형 또는 평면 화면으로 감상", "Read prepared panels in spatial or flat view"),
      destination("/references", "작품 레퍼런스", "Story references", "공식 자료 탐색과 연구 노트", "Explore official sources and notes"),
      destination("/research/assets", "레퍼런스 아틀라스", "Reference atlas", "복식, 소품, 미술 자료를 장면별로", "Browse costume, prop and art references by scene"),
      destination("/research/books", "글로벌 판본 탐색", "Global editions", "Open Library·Google Books·openBD 메타데이터 검색", "Search Open Library, Google Books and openBD metadata"),
      destination("/research/3d-assets", "무료 3D 재료실", "Free 3D assets", "Poly Haven CC0 3D, HDRI, 텍스처 검색", "Search Poly Haven CC0 models, HDRIs and textures"),
      destination("/research/material-assets", "CC0 PBR·3D 소재", "CC0 PBR & 3D assets", "ambientCG 재질, HDRI, 데칼, 3D 모델·지형 검색", "Search ambientCG materials, HDRIs, decals, models and terrain"),
      destination("/research/materials", "소재 아틀라스", "Materials atlas", "제공처별 CC0 소재를 모아 담고 스튜디오로 보내기", "Collect CC0 materials across providers and send them to the Studio"),
      destination("/research/space-assets", "NASA 우주·과학 자료", "NASA space references", "행성, 우주선, 과학 이미지를 출처와 함께 탐색", "Explore sourced planetary, spacecraft and science imagery"),
      destination("/research/vam", "V&A 패션·디자인", "V&A fashion & design", "복식, 직물, 가구, 장식미술 고증", "Research costume, textiles, furniture and decorative arts"),
      destination("/research/rijksmuseum", "Rijksmuseum 고증", "Rijksmuseum references", "제작자, 시대, 권리 표시가 있는 문화 자료", "Explore cultural references with maker, period and rights evidence"),
      destination("/research/fonts", "Google Fonts 매처", "Google Fonts matcher", "한글 지원, 장르, 굵기와 실제 문구 미리보기", "Compare Korean coverage, category, weights and live text previews"),
      destination("/research/open-data", "공개 데이터 창작실", "Open data creation lab", "국내외 공식 API를 장면, 고증, 대사 자료로 연결", "Connect official APIs to scenes, research and dialogue"),
      destination("/research/creatures", "생물·생태 자료", "Biodiversity references", "GBIF 생물 분류·관찰 기록을 캐릭터와 배경 고증에 활용", "Use GBIF taxonomy and observations for creature and environment research"),
      destination("/research/music-metadata", "음악 메타데이터", "Music metadata", "MusicBrainz의 아티스트, 앨범, 녹음 정보를 출처와 함께 탐색", "Explore sourced artist, release and recording metadata from MusicBrainz"),
      destination("/research/archive", "인터넷 아카이브", "Internet Archive", "공개 도서, 영상, 음원, 소프트웨어 자료를 검색", "Search public books, video, audio and software collections"),
      destination("/research/weather-light", "날씨·빛 참고", "Weather & light", "기상 관측을 장면의 날씨와 조명 참고로 변환", "Turn weather observations into scene and lighting references"),
      destination("/research/open-data/kheritage", "국가유산 데이터", "Korean heritage data", "국가유산청 공개 데이터를 시대·장소 고증에 활용", "Use Korean heritage open data for period and location research"),
      destination("/research/open-data/neis", "학교·교육 데이터", "School & education data", "나이스 공개 정보를 학원·학교 배경 조사에 활용", "Use NEIS public information for school and education settings"),
      destination("/research/open-data/tourapi", "관광·지역 데이터", "Tour & regional data", "TourAPI 장소 정보를 여행·지역 배경 참고로 탐색", "Explore TourAPI places for travel and regional settings"),
      destination("/research/open-data/korean", "한국어 사전 데이터", "Korean dictionary data", "표준국어대사전·한국어 자료를 대사와 명칭 검수에 활용", "Use Korean language data to review dialogue and naming"),
      destination("/research/open-data/smithsonian", "스미스소니언 자료", "Smithsonian open access", "박물관, 과학, 문화 컬렉션을 출처와 함께 탐색", "Explore sourced museum, science and cultural collections"),
      destination("/research/open-data/wikimedia", "위키미디어 관심도", "Wikimedia interest", "공개 문서와 관심도 신호를 리서치 보조 자료로 확인", "Review public knowledge and interest signals as research context"),
      destination("/research/open-data/europeana", "유로피아나 문화유산", "Europeana heritage", "유럽 문화유산 컬렉션을 시대, 복식, 미술 고증에 활용", "Use European cultural heritage collections for period, costume and art research"),
      destination("/research/open-data/dpla", "미국 디지털 문화유산", "DPLA collections", "미국 도서관, 기록관, 박물관 공개 자료를 탐색", "Explore open US library, archive and museum collections"),
      destination("/research/open-data/ambientcg", "ambientCG 공개 소재", "ambientCG open assets", "CC0 재질, HDRI, 데칼, 모델 데이터를 공개 데이터 흐름에서 탐색", "Explore CC0 materials, HDRIs, decals and models through the open-data flow"),
      destination("/research/open-data/vam", "V&A 공개 컬렉션", "V&A open collections", "복식, 직물, 가구, 장식미술 데이터를 공개 API로 탐색", "Explore fashion, textiles, furniture and decorative arts through the open API"),
      destination("/research/open-data/nasa", "NASA 공개 자료", "NASA open data", "우주, 행성, 과학 이미지를 공개 데이터 흐름에서 탐색", "Explore space, planetary and science imagery through NASA open data"),
      destination("/research/open-data/gbif", "GBIF 생물 데이터", "GBIF biodiversity data", "생물 종, 분포, 관찰 데이터를 공개 API로 탐색", "Explore species, distribution and observation data through GBIF"),
      destination("/research/open-data/musicbrainz", "MusicBrainz 공개 데이터", "MusicBrainz open data", "음악가, 발매, 녹음 메타데이터를 공개 API로 탐색", "Explore artist, release and recording metadata through MusicBrainz"),
      destination("/research/open-data/internetarchive", "Internet Archive 공개 데이터", "Internet Archive open data", "아카이브 컬렉션을 공개 API 흐름에서 검색", "Search archive collections through the public API flow"),
      destination("/research/catalog", "자료 카탈로그", "Research catalog", "출처가 확인된 창작 자료 모음", "Browse sourced creative research materials"),
      destination("/research/catalog/notebook", "연구 노트", "Research notebook", "선택한 자료와 장면 아이디어 정리", "Organize selected sources and scene ideas"),
      destination("/research/open-creation", "오픈 창작 자료", "Open creation", "자유롭게 활용할 수 있는 창작 자료 탐색", "Explore openly usable creation resources"),
      destination("/research/packs", "자료 팩", "Research packs", "주제별 참고자료 묶음으로 바로 시작", "Start from themed reference collections"),
      destination("/research/checklist", "출하 전 권리·규격 체크리스트", "Preflight checklist", "원고 제출·연재 전 권리, 규격, 백업 상태 점검", "Check manuscript specs, rights and backups before submission"),
    ],
  },
  {
    id: "data-discovery",
    icon: Search,
    label: { ko: "검색·데이터 도구", en: "Search & data tools" },
    description: {
      ko: "작품을 비교하고 취향, 태그, 공식 데이터로 더 깊게 탐색",
      en: "Compare stories and explore through taste, tags and official data",
    },
    items: [
      destination("/search", "통합 검색", "Unified search", "작품, 작가, 태그 검색", "Search stories, creators and tags"),
      destination("/explore", "취향 탐색", "Taste explorer", "장르, 태그, 조건으로 작품 둘러보기", "Browse stories by genre, tag and preference"),
      destination("/compare", "작품 비교", "Compare stories", "두 작품의 주요 지표 비교", "Compare key signals across two stories"),
      destination("/random", "랜덤 발견", "Random discovery", "조건에 맞는 작품 무작위 추천", "Discover a random matching story"),
      destination("/tags", "태그로 찾기", "Explore tags", "인기·유사 태그 탐색", "Explore popular and related tags"),
      destination("/news", "업계 소식", "Industry news", "웹툰·웹소설 관련 소식", "Follow webtoon and web novel news"),
      destination("/insights/resources", "공식 자료·API 안내", "Official data & APIs", "데이터 출처와 연동 방법 확인", "Review official sources and integration guidance"),
    ],
  },
  {
    id: "participation",
    icon: UsersRound,
    label: { ko: "참여·피드백", en: "Participation & feedback" },
    description: {
      ko: "관심사를 함께 나누고 서비스 개선에 참여",
      en: "Share interests with others and help improve the service",
    },
    items: [
      destination("/community/participate", "독자·작가 참여", "Reader & creator participation", "독서·창작 경험을 나누고 참여 소식 신청", "Share reading and creative experiences or sign up for participation updates"),
      destination("/community/cafes", "회원 카페", "Member cafés", "작품, 창작자, 장르, 스터디 소모임", "Member clubs around works, creators, genres and study"),
      destination("/community/share", "창작물 공유", "Share creative work", "완성한 작품과 창작 과정을 커뮤니티에 공유", "Share finished works and creative processes with the community"),
      destination("/feedback", "제보·제안", "Feedback", "버그, 아이디어, 기능 요청", "Report bugs and suggest ideas or features"),
      destination("/fortune/today", "오늘의 운세", "Today's fortune", "오늘 하루의 종합 운세 기운", "Your overall fortune energy for today"),
      destination("/fortune/monthly", "월간 운세", "Monthly fortune", "이번 달의 흐름과 테마", "The flow and themes of this month"),
      destination("/fortune/yearly", "연간 운세", "Yearly fortune", "올해의 큰 흐름과 월별 운세", "The big picture of this year, month by month"),
      destination("/fortune/zodiac", "별자리", "Zodiac horoscope", "생일로 보는 별자리 오늘의 운세", "Today's zodiac fortune from your birthday"),
      destination("/fortune/saju", "사주팔자", "Saju fortune", "생년월일 오행 밸런스 결과", "Five-element balance from your birth date"),
      destination("/fortune/compatibility", "인연 궁합", "Compatibility", "두 사람의 기운 융합 및 매칭 스코어", "Energy blend and match score for two people"),
      destination("/fortune/prescription", "독서 처방", "Reading prescription", "당신의 고민을 위로해 줄 맞춤 추천 책장", "A personal book prescription for your worries"),
      destination("/fortune/tarot", "타로 리딩", "Tarot reading", "선택한 카드의 오늘 기운", "Today's energy from the cards you pick"),
    ],
  },
  {
    id: "about-media",
    icon: ShieldCheck,
    label: { ko: "서비스 소개, 홍보영상, 기술", en: "About, films & engineering" },
    description: {
      ko: "툰스튜디오가 무엇인지 영상·제작 과정·기술 이야기로 빠르게 이해",
      en: "Understand ToonStudio through its film, workflow and engineering story",
    },
    items: [
      destination("/product-tour", "툰스튜디오 전체 제품 투어", "ToonStudio full product tour", "9분 18초 장편 영상으로 제품 화면 캡처와 개념 도해를 따라가며 전체 제작 흐름 이해", "Understand the full production journey through a 9m 18s tour of product captures and concept illustrations"),
      destination("/brand-film", "툰스튜디오 홍보영상", "ToonStudio brand film", "24초 브랜드 필름으로 핵심 제작 경험 빠르게 보기", "Watch the 24-second brand film for a quick product overview"),
      destination("/promo-library", "홍보 영상 자료실", "Promo video library", "홍보에 쓴 생성형 AI 영상 204편을 카테고리별로 모아 미리 보고 원본을 내려받는 자료실", "Preview and download the library of 204 AI-generated promo clips, organized by category"),
      destination("/features", "기능 한눈에 보기", "Features at a glance", "툰스튜디오의 모든 기능을 카테고리별로 한눈에 확인", "Browse every ToonStudio feature by category at a glance"),
      destination("/about/compare", "경쟁 도구 7종 비교", "Competitor tool comparison", "Clip Studio Paint, Procreate, Photoshop, Rebelle, Blender, Creco, ACON3D와 기능, UX, 비용 실측 대조", "Compare ToonStudio with 7 creative & webtoon tools across features, UX and cost"),
      destination("/compare/studio", "스튜디오 도구 비교", "Studio tool benchmark", "공개 사양과 구현 근거로 제작 도구 비교", "Compare creative tools using public specifications and implementation evidence"),
      destination("/about", "서비스 소개", "About ToonStudio", "핵심 기능·제작 흐름·역할별 시작점과 소개 영상을 한눈에", "Core features, the production flow, starting points by role and intro films at a glance"),
      destination("/ir", "IR · 투자 소개", "IR · Investor brief", "핵심 메시지·제품 역량, 시장, BM, 검증 로드맵과 IR 영상을 발표 흐름 한 페이지로", "The pitch in one page: key message, product capabilities, market, business model, validation roadmap and the IR film"),
      destination("/business-plan", "사업계획서", "Business plan", "문제 인식·실현 가능성, 성장전략, 향후 발전방안", "Problem, feasibility, growth strategy and future development"),
      destination("/ir/present", "IR 발표 플레이어", "IR presentation player", "24개 씬으로 구성된 전체 IR 발표와 씬별 내레이션·배경음", "Full 24-scene IR presentation with scene narration and background audio"),
      destination(
        "/about/workflow",
        "웹툰 제작 과정",
        "Webtoon workflow",
        "기획부터 저장·연재까지 단계별 제작 흐름",
        "Follow the production flow from planning to saving and release",
      ),
      destination(
        "/about/technology",
        "기술과 신뢰",
        "Technology & trust",
        "기술 자료의 시작점: 읽는 길, 웹, 2D, 3D, 저장, 협업 기술과 신뢰 원칙",
        "The engineering starting point: reading routes, plus the web, 2D, 3D, storage, collaboration and trust foundations",
      ),
      destination("/tech", "기술 쇼케이스", "Next-Gen Tech Showcase", "WebGPU·로컬 저장, 협업, Remotion, AI 기술 살펴보기", "Explore WebGPU, local storage, collaboration, Remotion and AI technology"),
      destination("/tech/infrastructure", "기술 쇼케이스 · 인프라 구성도", "Tech showcase: infrastructure", "엣지·서울 원점·AI 워터폴과 무과금 안전핀을 단독 화면으로 보는 분산 인프라 구성도", "Standalone view of the distributed edge, origin, AI waterfall and zero-overage infrastructure blueprint"),
      destination("/docs/infrastructure", "인프라 기술 문서", "Infrastructure documentation", "분산 인프라 구조와 공급자별 과금 안전 등급을 문서 경로로 바로 열람", "Direct documentation route for the distributed infrastructure architecture and provider safety tiers"),
      destination(
        "/about/technology/architecture",
        "기술 아키텍처 해설",
        "Architecture guide",
        "브라우저, 엣지, 서버, 데이터, AI가 맞물리는 구조를 도식과 쉬운 배경 지식으로",
        "How the browser, edge, server, data and AI fit together, with diagrams and plain background",
      ),
      destination(
        "/about/technology/infrastructure",
        "분산 인프라 구성도",
        "Infrastructure blueprint",
        "Cloudflare 엣지, 서울 원점, 홈 P2P, 무료 한도 안전핀까지 전체 분산 인프라 도해",
        "Visual blueprint of Cloudflare edge, Seoul origin, home P2P and free-tier safety rails",
      ),
      destination(
        "/about/technology/exclusive-capabilities",
        "독자 기술·신기능",
        "Exclusive capabilities",
        "구현·진행·목표 상태를 근거 경로와 함께 비교하는 툰스튜디오 독자 기능 목록",
        "ToonStudio-exclusive capabilities with live, in-progress and target status backed by source paths",
      ),
      destination(
        "/about/technology/libraries",
        "주요 라이브러리와 선택 이유",
        "Main libraries and why",
        "브러시 엔진, VRM, 3D, 협업, AI 등 쓰인 라이브러리와 고른 이유를 영역별로",
        "The libraries behind the brush engines, VRM, 3D, collaboration and AI, and why each was chosen",
      ),
      destination(
        "/about/technology/story",
        "기술 제작 스토리",
        "Engineering story",
        `문제 정의부터 검증까지 ${ENGINEERING_CHAPTER_COUNT}개 기술 챕터`,
        `Follow ${ENGINEERING_CHAPTER_COUNT} engineering chapters from problem definition to verification`,
      ),
      destination(
        "/about/technology/playbook",
        "서비스·기술 플레이북",
        "Service & engineering playbook",
        "설계 원칙·아키텍처 결정 10가지·시장 벤치마크·AI 작업 방식",
        "Design principles, ten architecture decisions, market benchmarks and the AI workbench",
      ),
      destination(
        "/about/technology/guides",
        "기술 적용 가이드",
        "Implementation guides",
        "인증, 저장, 브러시, 성능, AI를 다른 프로젝트에 적용",
        "Apply authentication, storage, brush, performance and AI patterns elsewhere",
      ),
      destination(
        "/about/technology/references",
        "기술 참고 자료",
        "Technical references",
        "사용, 평가, 참고 기술과 제품 구분",
        "Used, evaluated and referenced technology and products",
      ),
      destination(
        "/about/technology/field-notes",
        "기술 심화 노트",
        "Engineering field notes",
        "Worker, PWA, 무료 AI, Blender, 3D, Open API 심화 노트와 장애 기록",
        "Deep notes on Workers, PWA, free AI, Blender, 3D and Open APIs, plus incident records",
      ),
      destination(
        "/about/technology/deck",
        "기술 발표 모드",
        "Engineering deck",
        `트랙 ${DECK_TRACKS.length}개(세미나 발표·핵심 요약·심화 강의·도감 부록)의 웹 슬라이드와 발표자 도구, 워크숍 모듈`,
        `Web slides and presenter tools in ${DECK_TRACKS.length} tracks (seminar talk, brief, deep lecture, atlas appendix), plus workshop modules`,
      ),
      destination(
        "/about/technology/deck/ppt",
        "10슬라이드 PPT 발표 모드",
        "10-slide PPT deck",
        "기술 구조를 10장으로 넘겨 보는 발표 모드와 발표자 노트, 인쇄·PDF용 전체 덱",
        "A ten-slide walkthrough of the architecture with presenter notes and a full deck for print or PDF",
      ),
      destination(
        "/about/technology/videos",
        "기술 영상 제작",
        "Engineering video",
        "Remotion 구성과 검토 가능한 영상 산출물",
        "Remotion compositions and reviewable video artifacts",
      ),
      destination(
        "/about/technology/licenses",
        "오픈소스·라이선스",
        "Open source & licenses",
        "코드, 소재, AI 권리와 배포 시 유의점",
        "Rights and distribution considerations for code, assets and AI",
      ),
      destination(
        "/about/technology/glossary",
        "기술 용어집",
        "Technology glossary",
        "발표 용어를 쉬운 비유와 실제 사례로",
        "Talk terminology with plain analogies and real cases",
      ),
      destination(
        "/about/technology/drawing-compare",
        "드로잉 툴 8종 기술 비교",
        "Drawing tool technical comparison",
        "Clip Studio Paint, Krita, Magma, Procreate, Rebelle 7, Photoshop, ibisPaint와 브러시, 필터, 안료, 협업 37개 항목 비교",
        "37-point technical comparison of brushes, filters, pigment physics and collaboration across 8 drawing tools",
      ),
      destination(
        "/about/technology/atlas",
        "기술 도감",
        "Technology atlas",
        "쓰인 기술별 배경, 도식, 샘플 코드·적용 기능·참고 링크",
        "Per-technology background, diagrams, sample code, where it is used and references",
      ),
      destination(
        "/about/technology/3d-benchmarks",
        "웹툰·창작 3D 보조 서비스 19종 상호 비교",
        "3D assist peer-to-peer benchmarks",
        "Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll 등 19종 1:1~1:4 상호 비교",
        "Interactive 1:1–1:4 peer-to-peer benchmark across 19 webtoon 3D assist, posing, staging and AI 3D services",
      ),
      destination(
        "/about/technology/ai-benchmarks",
        "AI 보조·생성 서비스 8종 상호 비교",
        "AI assist peer-to-peer benchmarks",
        "Tooning Plus AI, Gentoon, CSP AI Assist, Adobe Firefly, Midjourney/Niji, ComfyUI, Tripo/Meshy 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 8 webtoon and creative AI services",
      ),
      destination(
        "/about/technology/collab-benchmarks",
        "실시간 협업·리뷰 서비스 6종 상호 비교",
        "Collaboration peer-to-peer benchmarks",
        "Creco, Figma, Frame.io, ShotGrid/Kitsu, Google Drive 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 6 webtoon and media collaboration services",
      ),
      destination(
        "/about/technology/market-benchmarks",
        "소재 마켓플레이스 8종 상호 비교",
        "Asset marketplace peer-to-peer benchmarks",
        "ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab, Poly Haven 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 8 webtoon and 3D asset marketplaces",
      ),
      destination(
        "/about/technology/virtual-office-benchmarks",
        "가상 오피스 서비스 6종 상호 비교",
        "Virtual office peer-to-peer benchmarks",
        "Gather, ZEP, SoWork, Discord/Huddle, FigJam/Miro 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 6 virtual office and spatial collaboration tools",
      ),
      destination(
        "/about/technology/story-benchmarks",
        "스토리 기획·세계관 바이블·콘티 9종 비교",
        "Story, world bible & storyboard benchmarks",
        "Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords, Tooning 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 9 story planning, world bible and storyboard services",
      ),
      destination(
        "/about/technology/lettering-benchmarks",
        "식자·말풍선·SFX·다국어 현지화 8종 비교",
        "Lettering, balloons & localization benchmarks",
        "Clip Studio Paint, Photoshop, InDesign, Canva, Affinity Designer, MediBang, Procreate 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 8 lettering, balloon, SFX and localization suites",
      ),
      destination(
        "/about/technology/publish-benchmarks",
        "출판 프리플라이트·슬라이싱·Rights BOM 7종 비교",
        "Publishing preflight & Rights BOM benchmarks",
        "Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, 연재 플랫폼 콘솔, C2PA, Notion QA 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 7 publishing preflight, slicing and provenance tools",
      ),
      destination(
        "/about/technology/runtime-benchmarks",
        "성능·오프라인·멀티기기·로컬 GPU 8종 비교",
        "Runtime, offline & local GPU benchmarks",
        "CSP Desktop/iPad, Procreate, Photopea, Figma, Blender, Krita, ibisPaint 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 8 native and web runtime, offline and local GPU stacks",
      ),
      destination(
        "/about/technology/monetization-benchmarks",
        "창작자 수익화·수수료·IP 딜룸 8종 비교",
        "Creator monetization & IP dealroom benchmarks",
        "Postype, Patreon, Pixiv FANBOX, Gumroad, ACON3D, BOOTH, Webtoon Canvas 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 8 creator monetization, commerce and IP ecosystems",
      ),
      destination(
        "/about/technology/automation-benchmarks",
        "제작자 자동화·원클릭 파이프라인 7종 비교",
        "Creator automation & autopilot benchmarks",
        "Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero, CSP Auto Action 2~4종 상호 비교",
        "Interactive 2–4 peer benchmark across 7 storyboard autopilot and production automation tools",
      ),
      destination(
        "/about/technology/benchmarks",
        "세부 항목별 5대 기술 벤치마크",
        "Granular technical benchmarks",
        "브러시, 필터, 협업/가상 오피스, 3D/CAD, AI 보조 및 Rights BOM 1:1 실측 비교 허브",
        "5-domain 1:1 benchmark hub covering brushes, filters, collaboration, 3D/CAD and AI assist",
      ),
      destination(
        "/about/technology/benchmarks/brushes",
        "브러시 종류별 정밀 벤치마크",
        "Granular brush benchmarks",
        "연필, G펜, 유체 수채화, 임파스토, 오일파스텔, 마커, 듀얼/갈필 15종 × 7개 툴 대조",
        "1:1 comparison across 15 brush types against CSP, Procreate, Krita, Rebelle 7, Photoshop and Magma",
      ),
      destination(
        "/about/technology/benchmarks/filters",
        "필터, 리터칭, 변형 정밀 벤치마크",
        "Granular filter benchmarks",
        "블러·Float32 주파수 분리·로컬 PatchMatch, 액화, 7밴드 분광 필터·스마트 스택 15종 대조",
        "1:1 comparison across 15 filters including frequency separation, PatchMatch, liquify and GPU screentone",
      ),
      destination(
        "/about/technology/benchmarks/collab-office",
        "실시간 협업·가상 오피스 벤치마크",
        "Collaboration & virtual office benchmarks",
        "Yjs CRDT·동시 드로잉·리뷰 핀·분업 OS·가상 오피스 모션/먼지/WebAudio 14종 × 8개 툴 대조",
        "Compare Yjs CRDT, review pins, Division OS and virtual office craft against 7 collaboration tools",
      ),
      destination(
        "/about/technology/benchmarks/3d-studio",
        "3D 배경, VRM, CAD, 조형 벤치마크",
        "3D stage, CAD & sculpt benchmarks",
        "Wasm64, SKP, HLR 선화·광원 동기화·PBD 천, CAD, 조형 15종 × 10개 툴 대조",
        "Compare Wasm64 intake, HLR lineart, light sync, PBD cloth, CAD and sculpt across 10 3D tools",
      ),
      destination(
        "/about/technology/benchmarks/ai-assist",
        "AI 보조, 자동화, 저작권 보호 벤치마크",
        "AI assist & copyright benchmarks",
        "₩0 로컬 Watershed 밑색, PatchMatch, 시선 검사·스마트 태깅·Rights BOM 12종 × 6개 생태계 대조",
        "Compare KRW 0 deterministic local assist and fail-closed Rights BOM against 5 AI ecosystems",
      ),
      destination(
        "/about/principles",
        "제품 원칙",
        "Product principles",
        "창작 흐름, 권리, AI, 협업, 접근성 의사결정 기준",
        "Product standards for creative flow, rights, AI, collaboration and accessibility",
      ),
      destination("/design", "디자인 시스템", "Design system", "색상, 타이포, 컴포넌트 원칙", "Colors, typography and component guidelines"),
    ],
  },
  {
    id: "support-policy",
    icon: ShieldCheck,
    label: { ko: "지원, 데이터, 정책", en: "Support, data & policy" },
    description: {
      ko: "문의, 접근성, 데이터 출처, 수집, 저작권, 약관, 개인정보 정책 확인",
      en: "Find support, accessibility, data, rights, terms and privacy information",
    },
    items: [
      destination("/about/data", "데이터 출처", "Data sources", "공급자별 연결·이용 준비 상태", "Provider connections and readiness"),
      destination("/about/crawler", "공개 데이터 수집 정책", "Public data policy", "자동수집 원칙, 제외, 중지 요청", "Collection rules, exclusions and opt-out"),
      destination("/guide", "랭킹 산정 방식", "Ranking guide", "데이터와 산식 설명", "Understand ranking data and formulas"),
      destination("/accessibility", "접근성 안내", "Accessibility", "키보드, 스크린리더, 표시 지원", "Keyboard, screen reader and display support"),
      destination("/support", "이용 문의", "Support", "서비스 이용 도움받기", "Get help using the service"),
      destination("/status", "서비스 상태", "Service status", "API, 데이터베이스, 실시간 기능 운영 상태 확인", "Check API, database and realtime service status"),
      destination("/business", "비즈니스 안내", "Business", "사업자용 서비스와 협업 안내", "Services and collaboration for businesses"),
      destination("/contact", "광고·제휴", "Business contact", "광고와 파트너십 문의", "Advertising and partnership inquiries"),
      destination("/copyright", "저작권 안내", "Copyright", "콘텐츠·권리 정책", "Content and rights policy"),
      destination("/terms", "이용약관", "Terms", "서비스 이용 조건", "Terms of service"),
      destination("/privacy", "개인정보처리방침", "Privacy", "개인정보 처리 기준", "Privacy practices"),
    ],
  },
];

const directoryEntries = [
  ...SITEMAP_CORE_DESTINATION_GROUPS.flatMap((group) => group.items),
  ...PERSONAL_DESTINATIONS,
  ...SITEMAP_EXTENDED_DESTINATION_GROUPS.flatMap((group) => group.items),
];

export const SITEMAP_DIRECTORY_ENTRIES = directoryEntries.filter(
  (entry, index) => directoryEntries.findIndex((candidate) => candidate.href === entry.href) === index,
);

/**
 * 12대 핵심 페이지 비주얼 아이덴티티 정본 카탈로그.
 *
 * 각 페이지는 1초 만에 역할을 파악할 수 있도록
 * 아이소메트릭 디오라마 엠블럼 WebP, 3단계 초간단 도식 칩,
 * 1클릭 CTA, OKLCH 무드 변수 매핑을 단일 출처로 소유한다.
 */

export const VIBRANT_PAGE_IDENTITY_IDS = [
  "discover",
  "studio",
  "character",
  "bg3d-stage",
  "market",
  "community",
  "production",
  "library",
  "pricing",
  "guide-map",
  "benchmark",
  "tech-lab",
] as const;

export type VibrantPageIdentityId = (typeof VIBRANT_PAGE_IDENTITY_IDS)[number];

export interface VibrantBilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export interface VibrantPageFlowStep {
  readonly stepNumber: 1 | 2 | 3;
  readonly label: VibrantBilingualCopy;
  readonly detail: VibrantBilingualCopy;
  readonly href: string;
}

export interface VibrantPageCta {
  readonly label: VibrantBilingualCopy;
  readonly href: string;
}

export interface VibrantPageMoodSpec {
  readonly key: VibrantPageIdentityId;
  readonly accentVar: string;
  readonly surfaceVar: string;
  readonly borderVar: string;
  readonly oklchHue: number;
  readonly oklchSecondaryHue: number;
  readonly label: VibrantBilingualCopy;
}

export interface VibrantPageIdentitySpec {
  readonly id: VibrantPageIdentityId;
  readonly emblemSrc: string;
  readonly emblemAlt: VibrantBilingualCopy;
  readonly roleBadge: VibrantBilingualCopy;
  readonly headline: VibrantBilingualCopy;
  readonly summary: VibrantBilingualCopy;
  readonly steps: readonly [VibrantPageFlowStep, VibrantPageFlowStep, VibrantPageFlowStep];
  readonly primaryCta: VibrantPageCta;
  readonly mood: VibrantPageMoodSpec;
}

export interface VibrantQuickHubLink {
  readonly id: "studio" | "compare-studio" | "tech";
  readonly href: "/studio" | "/compare/studio" | "/tech";
  readonly label: VibrantBilingualCopy;
  readonly shortLabel: VibrantBilingualCopy;
}

const bi = (ko: string, en: string): VibrantBilingualCopy => ({ ko, en });

const flowStep = (
  stepNumber: 1 | 2 | 3,
  koLabel: string,
  enLabel: string,
  koDetail: string,
  enDetail: string,
  href: string,
): VibrantPageFlowStep => ({
  stepNumber,
  label: bi(koLabel, enLabel),
  detail: bi(koDetail, enDetail),
  href,
});

function moodSpec(
  key: VibrantPageIdentityId,
  oklchHue: number,
  oklchSecondaryHue: number,
  koLabel: string,
  enLabel: string,
): VibrantPageMoodSpec {
  return {
    key,
    accentVar: `--vp-mood-${key}-accent`,
    surfaceVar: `--vp-mood-${key}-surface`,
    borderVar: `--vp-mood-${key}-border`,
    oklchHue,
    oklchSecondaryHue,
    label: bi(koLabel, enLabel),
  };
}

/** 전 페이지 배너에서 원클릭으로 건너갈 수 있는 3대 핵심 허브 빠른 링크. */
export const VIBRANT_GLOBAL_QUICK_LINKS: readonly VibrantQuickHubLink[] = [
  { id: "studio", href: "/studio", label: bi("스튜디오 홈", "Studio Home"), shortLabel: bi("스튜디오", "Studio") },
  { id: "compare-studio", href: "/compare/studio", label: bi("도구 비교", "Tool Benchmark"), shortLabel: bi("비교", "Compare") },
  { id: "tech", href: "/tech", label: bi("기술 쇼케이스", "Tech Lab"), shortLabel: bi("테크", "Tech") },
] as const;

export const VIBRANT_PAGE_IDENTITY_CATALOG: Readonly<
  Record<VibrantPageIdentityId, VibrantPageIdentitySpec>
> = {
  discover: {
    id: "discover",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-discover.webp",
    emblemAlt: bi("펼쳐진 웹툰 페이지와 별빛이 어우러진 탐색 엠블럼", "Isometric emblem of open comic pages with golden stars"),
    roleBadge: bi("작품 찾기", "Discover"),
    headline: bi("다음에는 어떤 웹툰을 읽을까요?", "What would you like to read next?"),
    summary: bi("관심 있는 장르를 고르고 연재 요일과 읽을 수 있는 곳을 확인하세요.", "Pick a genre and check when and where to read each series."),
    steps: [
      flowStep(1, "조건 고르기", "Pick filters", "장르·연재 상태·평점", "Genre, status & rating", "/explore"),
      flowStep(2, "인기·요일 비교", "Check rankings", "실시간 순위·요일 신작", "Live charts & schedule", "/ranking"),
      flowStep(3, "서재에 저장", "Save to library", "관심작 기록·이어보기", "Track & resume reads", "/library"),
    ],
    primaryCta: { label: bi("장르·조건 탐색 열기", "Open Filter Explore"), href: "/explore" },
    mood: moodSpec("discover", 236, 56, "스타라이트 블루", "Starlight Blue"),
  },

  studio: {
    id: "studio",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-studio.webp",
    emblemAlt: bi("웹툰 원고와 팔레트·브러시가 놓인 작화 책상 엠블럼", "Isometric drawing desk emblem with webtoon pages and palette"),
    roleBadge: bi("내 작업", "My work"),
    headline: bi("그리던 원고를 이어서 열어 보세요.", "Return to your draft"),
    summary: bi("새 원고를 열거나 마지막으로 그리던 컷에서 계속할 수 있어요.", "Start a new page or continue with the last panel you worked on."),
    steps: [
      flowStep(1, "포맷 선택", "Pick canvas", "세로 웹툰·4컷·콘티", "Scroll, 4-panel, rough", "/studio/new"),
      flowStep(2, "선화·채색", "Ink & color", "펜·말풍선·레이어 작화", "Pens, balloons & layers", "/studio/comic"),
      flowStep(3, "검수·내보내기", "Review & export", "원고 순서와 규격 확인", "Check page order and size", "/studio/publish"),
    ],
    primaryCta: { label: bi("새 원고 바로 열기", "Start New Manuscript"), href: "/studio/new" },
    mood: moodSpec("studio", 42, 268, "아틀리에 앰버", "Atelier Amber"),
  },

  character: {
    id: "character",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-character.webp",
    emblemAlt: bi("캐릭터 흉상과 표정·의상 시트가 놓인 3D 캐릭터 엠블럼", "Isometric character bust emblem with expressions and outfits"),
    roleBadge: bi("3D 캐릭터", "3D characters"),
    headline: bi("같은 인물을 여러 각도에서 그려 보세요.", "Draw a character from different angles"),
    summary: bi("인물의 비율과 표정을 정해 두면 다음 화에서도 참고할 수 있어요.", "Set proportions and expressions to reference in later episodes."),
    steps: [
      flowStep(1, "체형과 얼굴", "Shape figure", "등신대·헤어·표정 프리셋", "Ratio, hair & expressions", "/studio/assets/characters/new"),
      flowStep(2, "포즈 잡기", "Set pose", "관절 핀·시선·손동작", "Joints, gaze & hands", "/studio/poser"),
      flowStep(3, "컷에 배치", "Send to panel", "선화 가이드로 바로 투영", "Project line guide to cut", "/studio/comic"),
    ],
    primaryCta: { label: bi("3D 캐릭터 작업실 열기", "Open 3D Character Studio"), href: "/studio/assets/characters/new" },
    mood: moodSpec("character", 24, 336, "코랄 로즈", "Coral Rose"),
  },

  "bg3d-stage": {
    id: "bg3d-stage",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-bg3d-stage.webp",
    emblemAlt: bi("벚꽃 거리 카페 미니어처 3D 배경 엠블럼", "Isometric miniature cafe street 3D background stage emblem"),
    roleBadge: bi("3D 배경", "3D backgrounds"),
    headline: bi("이 장면은 어디에서 볼까요?", "Frame a scene in 3D"),
    summary: bi("공간에 소품을 놓고 원고에 어울리는 구도로 카메라를 옮겨 보세요.", "Place the props and move the camera until the shot fits your panel."),
    steps: [
      flowStep(1, "공간 조립", "Build set", "건물·소품·가림 벽 정리", "Props & wall visibility", "/studio/bg3d"),
      flowStep(2, "카메라 구도", "Frame shot", "화각·소실점·시간대 조명", "Lens, horizon & daylight", "/studio/3d/dcc/shot"),
      flowStep(3, "선화로 옮기기", "Bake line art", "2D 원고 레이어로 전송", "Send directly to 2D cut", "/studio/comic"),
    ],
    primaryCta: { label: bi("3D 배경 스테이지 열기", "Open 3D Stage"), href: "/studio/bg3d" },
    mood: moodSpec("bg3d-stage", 352, 224, "블로섬 스카이", "Blossom Sky"),
  },

  market: {
    id: "market",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-market.webp",
    emblemAlt: bi("브러시·스크린톤·인증 배지가 담긴 나무 소재 정리함 엠블럼", "Isometric wooden material chest with brushes, tones, and license badges"),
    roleBadge: bi("소재 마켓", "Creator Asset Market"),
    headline: bi("내 그림에 어울리는 브러시와 배경", "Brushes and backgrounds for your work"),
    summary: bi("구입하기 전에 원고와 어울리는지 살펴보고 사용 조건을 확인하세요.", "Check how an asset looks on your page and what its license allows."),
    steps: [
      flowStep(1, "조건 필터", "Filter assets", "상업적 이용 등 사용 조건", "Check usage rights", "/market/browse"),
      flowStep(2, "원고 위 시험", "Test in Fit Lab", "화풍·선 굵기 미리 확인", "Check line weight & fit", "/market/fit"),
      flowStep(3, "소재 보관함", "My assets", "구매한 소재 확인", "Review purchases", "/studio/assets"),
    ],
    primaryCta: { label: bi("전체 소재 카탈로그", "Browse All Assets"), href: "/market/browse" },
    mood: moodSpec("market", 58, 168, "아틀리에 골드", "Atelier Gold"),
  },

  community: {
    id: "community",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-community.webp",
    emblemAlt: bi("만화 두루마리와 하트 말풍선·왕관이 떠 있는 커뮤니티 엠블럼", "Isometric comic scroll surrounded by heart speech bubbles and crowns"),
    roleBadge: bi("커뮤니티", "Community"),
    headline: bi("어떤 장면이 가장 오래 남았나요?", "Which scene stayed with you?"),
    summary: bi("감상을 나누고 새 작품을 소개하거나 함께 그릴 사람을 찾아보세요.", "Discuss a series, introduce a new one or find a collaborator."),
    steps: [
      flowStep(1, "대화방 참여", "Join threads", "작품·작가·팬카페 피드", "Title, author & fan cafes", "/community/cafes"),
      flowStep(2, "신작·예고 홍보", "Promote work", "첫 1화·타임랩스 공유", "Share Ep. 1 & timelapses", "/community/promote/new"),
      flowStep(3, "협업·팀 연결", "Find teammates", "어시스턴트·구인 의뢰", "Recruiting & commissions", "/collaborate"),
    ],
    primaryCta: { label: bi("내 작품 홍보 등록", "Promote Your Story"), href: "/community/promote/new" },
    mood: moodSpec("community", 164, 18, "에메랄드 코랄", "Emerald Coral"),
  },

  production: {
    id: "production",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-production.webp",
    emblemAlt: bi("공정 핀 보드와 달력·시계·진척 그래프가 놓인 제작 허브 엠블럼", "Isometric production pinboard with calendar, clock, and progress bars"),
    roleBadge: bi("연재 관리", "Manage series"),
    headline: bi("이번 화에 어떤 일이 남았나요?", "What is left on this episode?"),
    summary: bi("고칠 컷을 표시하고 다음 화를 누가 언제까지 맡을지 정하세요.", "Mark panels for revision and set assignments and deadlines for the next episode."),
    steps: [
      flowStep(1, "제작 보드", "Assign tasks", "콘티·선화·채색 마감 관리", "Owners & due dates", "/production/projects/sample-project/production"),
      flowStep(2, "수정 요청", "Request edits", "고칠 컷에 의견 남기기", "Mark a panel for revision", "/production/projects/sample-project/episodes/episode-12"),
      flowStep(3, "공개 전 점검", "Release checks", "역할별 확인 후 게시 준비", "Role sign-off to publish", "/production/projects/sample-project/review"),
    ],
    primaryCta: { label: bi("예시 작품 둘러보기", "Explore the sample series"), href: "/production/projects/sample-project/overview" },
    mood: moodSpec("production", 148, 76, "보태니컬 민트", "Botanical Mint"),
  },

  library: {
    id: "library",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-library.webp",
    emblemAlt: bi("단행본과 화분·별 책갈피가 꽂힌 원목 서재 엠블럼", "Isometric wooden bookshelf emblem with comics, plants, and star bookmarks"),
    roleBadge: bi("내 서재", "Library"),
    headline: bi("읽던 곳부터 이어 보세요.", "Pick up where you left off"),
    summary: bi("관심 있는 작품을 담아 두고 읽은 작품에는 별점을 남겨 보세요.", "Save stories for later and rate the ones you have read."),
    steps: [
      flowStep(1, "작품 담기", "Collect series", "보고 싶은·보는 중 분류", "Reading & saved shelves", "/library"),
      flowStep(2, "취향 분석", "Check taste", "선호 장르·별점 분포 확인", "Genre & rating spectrum", "/library?tab=taste"),
      flowStep(3, "맞춤 추천", "Get picks", "기록 기반 다음 작품 연결", "Tailored next reads", "/recommend"),
    ],
    primaryCta: { label: bi("취향 분석 보기", "View Taste Spectrum"), href: "/library?tab=taste" },
    mood: moodSpec("library", 38, 12, "웜 우드 코랄", "Warm Wood Coral"),
  },

  pricing: {
    id: "pricing",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-pricing.webp",
    emblemAlt: bi("황금 왕관과 브러시·보석 리본이 놓인 요금제 엠블럼", "Isometric royal cushion emblem with golden brush crown and gem ribbons"),
    roleBadge: bi("요금제", "Plans & membership"),
    headline: bi("어떤 기능이 포함되나요?", "What is included?"),
    summary: bi("저장 공간과 팀 기능, AI 사용 한도와 별도 비용을 비교하세요.", "Compare storage, team features, AI limits and extra charges."),
    steps: [
      flowStep(1, "작업 형태 선택", "Pick workstyle", "개인 입문·연재·프로·팀", "Solo, serial, pro or team", "/pricing"),
      flowStep(2, "한도 비교", "Compare limits", "저장공간·협업·마켓 권한", "Storage, seats & market", "/membership"),
      flowStep(3, "새 원고", "New page", "원고 크기 선택", "Choose a canvas size", "/studio/new"),
    ],
    primaryCta: { label: bi("멤버십 정책 확인", "Read Membership Policy"), href: "/membership" },
    mood: moodSpec("pricing", 252, 74, "로열 사파이어 골드", "Royal Sapphire Gold"),
  },

  "guide-map": {
    id: "guide-map",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-guide-map.webp",
    emblemAlt: bi("이정표와 황금 나침반이 그려진 전체 메뉴 지도 엠블럼", "Isometric village map emblem with colorful signposts and brass compass"),
    roleBadge: bi("전체 메뉴", "All tools"),
    headline: bi("찾는 도구의 이름을 입력하세요.", "Search for a tool"),
    summary: bi("이름이 떠오르지 않으면 말풍선이나 배경처럼 만들고 싶은 것을 입력해 보세요.", "Try a word like speech bubble or background if you do not know the tool’s name."),
    steps: [
      flowStep(1, "초성·키워드 입력", "Type keyword", "예: ㅁㅍㅅ, 3D, PSD", "e.g. brush, 3D, PSD", "/sitemap"),
      flowStep(2, "영역 좁히기", "Filter domain", "만들기·탐색·협업·성장", "Create, discover, grow", "/sitemap/all"),
      flowStep(3, "즉시 실행", "My work", "내 작업에서 원고 열기", "Open a draft", "/studio"),
    ],
    primaryCta: { label: bi("전체 디렉터리 보기", "Browse Full Directory"), href: "/sitemap/all" },
    mood: moodSpec("guide-map", 142, 46, "컴퍼스 세이지", "Compass Sage"),
  },

  benchmark: {
    id: "benchmark",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-benchmark.webp",
    emblemAlt: bi("황금 천칭과 1·2·3위 시상대·브러시가 놓인 비교 벤치마크 엠블럼", "Isometric podium and golden balance scale emblem with stars and brushes"),
    roleBadge: bi("제작 도구 비교", "Drawing tools"),
    headline: bi("내가 자주 하는 작업부터 비교하세요.", "Compare the tasks you do most"),
    summary: bi("원고 그리기와 3D 배경, 팀 검수에 필요한 기능과 비용을 살펴보세요.", "Check the tools and costs for drawing, 3D backgrounds and team review."),
    steps: [
      flowStep(1, "작업 환경 선택", "Choose a workflow", "입문·개인 연재·팀·모바일", "Solo, serial, team, mobile", "/compare/studio"),
      flowStep(2, "기능 비교", "Compare features", "작화·3D·협업·브라우저 지원", "Draw, 3D, collab & web", "/compare/studio"),
      flowStep(3, "직접 체험", "Test live", "내 기기에서 바로 캔버스 열기", "Try live on your device", "/studio/new"),
    ],
    primaryCta: { label: bi("경쟁 도구 비교 보기", "Open Tool Benchmark"), href: "/compare/studio" },
    mood: moodSpec("benchmark", 34, 198, "트로피 앰버", "Trophy Amber"),
  },

  "tech-lab": {
    id: "tech-lab",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-tech-lab.webp",
    emblemAlt: bi("유리 온실 실험실 안에 기어·설계도·꿀벌이 담긴 기술 연구소 엠블럼", "Isometric glass greenhouse lab emblem with gears, blueprints, and worker bees"),
    roleBadge: bi("기기와 브라우저", "Browser support"),
    headline: bi("이 기기에서 무엇을 쓸 수 있나요?", "What works on this device?"),
    summary: bi("화면을 그리는 방식과 기기 저장소, 브라우저에서 지원하는 기능을 확인하세요.", "Check graphics, local storage and the features supported by your browser."),
    steps: [
      flowStep(1, "저장과 렌더링", "Storage & graphics", "로컬 우선·WebGPU·CRDT", "Local-first, WebGPU, CRDT", "/tech"),
      flowStep(2, "영상 제작", "Video", "콘티를 영상으로 보는 원리", "From boards to video", "/tech"),
      flowStep(3, "내 기기 확인", "Device check", "현재 기기 지원 API 실측", "Detect browser support", "/tech"),
    ],
    primaryCta: { label: bi("기술 쇼케이스 열기", "Open Tech Showcase"), href: "/tech" },
    mood: moodSpec("tech-lab", 204, 84, "프리즘 시안", "Prism Cyan"),
  },
};

export function getVibrantPageIdentity(id: VibrantPageIdentityId): VibrantPageIdentitySpec {
  return VIBRANT_PAGE_IDENTITY_CATALOG[id];
}

export function listVibrantPageIdentities(): readonly VibrantPageIdentitySpec[] {
  return VIBRANT_PAGE_IDENTITY_IDS.map((id) => VIBRANT_PAGE_IDENTITY_CATALOG[id]);
}

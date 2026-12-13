import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import {
  CREATOR_JOURNEY_STAGES,
  accentToneBadgeClasses,
  accentToneChipClasses,
  type CreatorJourneyStage,
  type JourneyStageNumber,
  type PageJourneyAccentTone,
} from "./page-role-journey-shell-lite";

export {
  CREATOR_JOURNEY_STAGES,
  accentToneBadgeClasses,
  accentToneChipClasses,
  type CreatorJourneyStage,
  type JourneyStageNumber,
  type PageJourneyAccentTone,
};

export interface JourneyNextStep {
  readonly href: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly reasonKo: string;
  readonly reasonEn: string;
  readonly accentTone: PageJourneyAccentTone;
}

export interface PageRoleJourneyEntry {
  readonly pathPattern: string;
  readonly exact?: boolean;
  readonly stageNumber: JourneyStageNumber;
  readonly stageBadgeKo: string;
  readonly stageBadgeEn: string;
  readonly pageLabelKo: string;
  readonly pageLabelEn: string;
  readonly roleHeadlineKo: string;
  readonly roleHeadlineEn: string;
  readonly clearDistinctionKo: string;
  readonly clearDistinctionEn: string;
  readonly accentTone: PageJourneyAccentTone;
  readonly recommendedNextSteps: readonly JourneyNextStep[];
}

const nextStep = (
  href: string,
  labelKo: string,
  labelEn: string,
  reasonKo: string,
  reasonEn: string,
  accentTone: PageJourneyAccentTone,
): JourneyNextStep => ({ href, labelKo, labelEn, reasonKo, reasonEn, accentTone });

/** 같은 곳을 여는 링크는 같은 이름과 설명을 쓴다. 다섯 기본 바로가기는 이어서 할 일에 중복하지 않는다. */
const go = {
  materials: nextStep("/research/materials", "소재 검색", "Find assets", "배경과 브러시, 효과음의 출처와 사용 조건을 확인해요.", "Check sources and terms for backgrounds, brushes and sounds.", "market"),
  background: nextStep("/studio/bg3d", "3D 배경", "3D backgrounds", "배경에 인물을 놓고 카메라 구도를 잡아요.", "Frame a character in a 3D scene.", "three-d"),
  series: nextStep("/production", "연재 관리", "Manage series", "회차마다 담당자와 마감, 공개일을 정해요.", "Set assignments, deadlines and release dates by episode.", "collab"),
  market: nextStep("/market", "소재 마켓", "Asset market", "파일 형식과 이용 조건을 비교해요.", "Compare formats and usage terms.", "market"),
  assistant: nextStep("/studio/support", "AI 상담", "AI help", "도구 사용법이나 원고 복구 절차를 물어봐요.", "Ask about a tool or recovery steps.", "support"),
  creatorSupport: nextStep("/creator-support", "창작자 지원 프로그램", "Creator support", "참여 조건과 신청 기간을 확인해요.", "Check eligibility and application dates.", "support"),
  create: nextStep("/create", "새 작품 시작하기", "Start a work", "그림이나 이야기로 시작해요.", "Begin with art or a story.", "creation"),
  discover: nextStep("/discover", "작품 찾기", "Discover works", "제목과 장르로 읽을 웹툰을 찾아요.", "Browse webtoons by title or genre.", "market"),
  newPage: nextStep("/studio/new", "새 원고 설정", "Set up a page", "작품 형식과 원고 크기를 정해요.", "Choose the format and page size.", "three-d"),
  templates: nextStep("/studio/templates", "시작 템플릿", "Templates", "컷 배치가 있는 원고를 골라요.", "Pick an existing panel layout.", "three-d"),
  importWork: nextStep("/studio/import", "파일 가져오기", "Import files", "PSD나 이미지의 호환성을 확인해요.", "Check PSD or image compatibility.", "market"),
  panels: nextStep("/studio/comic", "컷·말풍선", "Panels and balloons", "컷 간격과 대사 위치를 조절해요.", "Adjust panel gaps and dialogue placement.", "creation"),
  assets: nextStep("/studio/assets", "내 소재", "My assets", "작품에 쓰는 소재와 사용 조건을 확인해요.", "Review your materials and their terms.", "three-d"),
  learn: nextStep("/learn", "배우기", "Learn", "세 컷을 나누고 읽는 속도를 비교해요.", "Compare the pace of three panels.", "market"),
  exportWork: nextStep("/studio/publish", "검수·내보내기", "Review & export", "원고 파일을 받거나 회차 게시를 준비해요.", "Download artwork or prepare an episode for publishing.", "creation"),
  cuts: nextStep("/cuts", "컷츠", "Cuts", "짧은 영상으로 장면 전환을 살펴봐요.", "Study transitions in short clips.", "market"),
  newCharacter: nextStep("/studio/assets/characters/new", "캐릭터 만들기", "Create a character", "인물의 생김새와 자세를 정해요.", "Choose a look and a pose.", "three-d"),
  canvas: nextStep("/studio/canvas", "그리기", "Draw", "캔버스에서 장면을 그려요.", "Draw the scene on the canvas.", "creation"),
  character: nextStep("/studio/character", "3D 캐릭터", "3D character", "인물의 표정과 자세를 조절해요.", "Adjust expressions and poses.", "three-d"),
  lab: nextStep("/studio/ai-lab", "AI 창작 실험실", "AI creative lab", "한 컷의 구도와 표현을 비교해요.", "Explore ways to frame a panel.", "three-d"),
  aiSettings: nextStep("/studio/ai-settings", "AI 사용 설정", "AI settings", "도구별 원고 전송과 비용 조건을 확인해요.", "Review data sharing and costs for each tool.", "support"),
  devices: nextStep("/devices", "기기 연결", "Devices", "연결된 기기와 지원 기능을 확인해요.", "Check connected devices and supported features.", "support"),
  connect: nextStep("/integrations", "외부 도구 연결", "Connect tools", "MCP와 CLI 연결 방법을 살펴봐요.", "Read how to connect via MCP or CLI.", "support"),
  readerFeedback: nextStep("/studio/growth", "독자 반응", "Reader insights", "제목과 표지에 따른 반응을 비교해요.", "Compare reader response to different titles and covers.", "creation"),
  showcase: nextStep("/showcase", "창작 갤러리", "Showcase", "완성한 작품과 제작 과정을 살펴봐요.", "Explore finished work and the process behind it.", "collab"),
  insights: nextStep("/insights", "장르 동향", "Genre trends", "기간과 연재처별로 흐름을 비교해요.", "Compare trends by date and platform.", "market"),
  share: nextStep("/studio/share", "공유 관리", "Sharing", "원고를 볼 사람과 링크 만료일을 확인해요.", "Review recipients and link expiration.", "collab"),
  opportunities: nextStep("/opportunities", "공모전·지원사업", "Opportunities", "마감일과 제출할 자료를 확인해요.", "Check deadlines and submission requirements.", "collab"),
  team: nextStep("/team", "팀원·권한 관리", "Manage team", "팀원을 초대하고 접근 범위를 정해요.", "Invite people and set access.", "collab"),
  review: nextStep("/studio/review", "원고 검수", "Review artwork", "원고에 표시한 컷과 수정 의견을 확인해요.", "Read notes on marked panels.", "collab"),
  versions: nextStep("/studio/versions", "변경 기록", "Version history", "저장 시점별로 원고를 비교해요.", "Compare saved versions before restoring.", "support"),
  settings: nextStep("/settings", "환경 설정", "Settings", "테마와 언어, 기기 저장 설정을 살펴봐요.", "Check theme, language and storage.", "support"),
  collaborate: nextStep("/collaborate", "함께할 팀원 찾기", "Find collaborators", "원하는 역할과 작업 조건을 살펴봐요.", "Browse roles and work arrangements.", "collab"),
  space: nextStep("/studio/space", "가상 스튜디오", "Virtual studio", "작업할 공간에서 팀원을 만나요.", "Meet teammates in a shared space.", "collab"),
  community: nextStep("/community", "커뮤니티", "Community", "작가와 독자의 이야기를 살펴봐요.", "Read conversations with artists and readers.", "collab"),
  ranking: nextStep("/ranking", "작품 랭킹", "Rankings", "기간별 순위와 출처를 비교해요.", "Compare rankings and sources by date.", "market"),
  present: nextStep("/studio/present", "발표 준비", "Prepare a pitch", "줄거리와 대표 장면을 골라요.", "Select a synopsis and key scenes.", "creation"),
  filter: nextStep("/explore", "조건으로 찾기", "Filter works", "장르와 연재처를 골라요.", "Choose a genre and platform.", "market"),
  search: nextStep("/search", "작품·작가 검색", "Search works", "제목과 작가, 태그로 검색해요.", "Search by title, author or tag.", "market"),
  library: nextStep("/library", "내 서재", "My library", "담아 둔 작품을 이어 읽어요.", "Continue reading saved works.", "support"),
  motion: nextStep("/studio/motion-webtoon", "모션 웹툰", "Motion webtoon", "카메라의 움직임과 소리로 장면을 연출해요.", "Add camera moves and sound.", "creation"),
  calendar: nextStep("/calendar", "연재 캘린더", "Release calendar", "요일별로 읽을 웹툰을 찾아요.", "Find webtoons to read by day.", "market"),
  notifications: nextStep("/notifications", "알림", "Notifications", "새 회차와 팀의 검수 요청을 확인해요.", "Check releases and team review requests.", "support"),
  reviews: nextStep("/reviews", "작품 감상", "Reader reviews", "같은 장면을 어떻게 읽었는지 비교해요.", "See how other readers interpreted a scene.", "collab"),
  research: nextStep("/research", "자료 찾기", "Research", "다음 장면에 참고할 배경과 색을 찾아요.", "Find settings and colors for reference.", "market"),
  inspiration: nextStep("/now", "오늘의 영감", "Daily inspiration", "오늘의 주제로 한 컷을 구상해요.", "Plan a panel using today’s prompt.", "creation"),
  help: nextStep("/help", "도움말", "Help", "기능 이름이나 오류 문구로 찾아요.", "Search for a feature or error message.", "support"),
  membership: nextStep("/membership", "멤버십", "Membership", "이용 등급과 한도를 확인해요.", "Review the plan and its limits.", "support"),
  support: nextStep("/support", "고객센터", "Support", "원고 복구와 계정, 결제 도움을 찾아요.", "Find help with recovery, accounts or billing.", "support"),
  infrastructure: nextStep("/about/technology/infrastructure", "실행 환경", "Runtime details", "내 기기와 서버의 역할을 살펴봐요.", "See what runs on your device and on a server.", "three-d"),
} as const;

export const CORE_SURFACE_QUICK_LINKS: readonly JourneyNextStep[] = Object.freeze([
  go.materials, go.background, go.series, go.market, go.assistant, go.creatorSupport,
]);

const STAGE_BY_NUMBER: Readonly<Record<JourneyStageNumber, CreatorJourneyStage>> = {
  1: CREATOR_JOURNEY_STAGES[0]!,
  2: CREATOR_JOURNEY_STAGES[1]!,
  3: CREATOR_JOURNEY_STAGES[2]!,
  4: CREATOR_JOURNEY_STAGES[3]!,
  5: CREATOR_JOURNEY_STAGES[4]!,
};

/** 일곱 메뉴 그룹을 작업실의 다섯 영역에 연결한다. */
const GROUP_TO_STAGE_NUMBER: Readonly<Record<string, JourneyStageNumber>> = {
  personal: 1,
  create: 2,
  publish: 2,
  connect: 3,
  discover: 4,
  grow: 4,
  rest: 4,
};

const pageRole = (
  pathPattern: string,
  stageNumber: JourneyStageNumber,
  accentTone: PageJourneyAccentTone,
  labels: readonly [ko: string, en: string],
  headlines: readonly [ko: string, en: string],
  distinctions: readonly [ko: string, en: string],
  recommendedNextSteps: readonly JourneyNextStep[],
  exact?: boolean,
): PageRoleJourneyEntry => {
  const stage = STAGE_BY_NUMBER[stageNumber];
  return {
    pathPattern,
    ...(exact ? { exact: true } : null),
    stageNumber,
    stageBadgeKo: stage.badgeKo,
    stageBadgeEn: stage.badgeEn,
    pageLabelKo: labels[0],
    pageLabelEn: labels[1],
    roleHeadlineKo: headlines[0],
    roleHeadlineEn: headlines[1],
    clearDistinctionKo: distinctions[0],
    clearDistinctionEn: distinctions[1],
    accentTone,
    recommendedNextSteps,
  };
};

/** 화면별로 지금 할 수 있는 일과 그 다음에 찾을 도구를 적는다. */
export const PAGE_ROLE_JOURNEY_ENTRIES: readonly PageRoleJourneyEntry[] = Object.freeze([
  // ── ① 시작·홈 ──
  pageRole("/", 1, "creation", ["사이트 홈", "Site home"],
    ["바로 그리기로 첫 컷을 시작하거나 다른 작가의 웹툰을 읽어 보세요.", "Draw your first panel or read another artist’s webtoon."],
    ["그리던 원고가 있다면 작업 홈에서 이어갈 수 있어요.", "Return to Work home to pick up a draft."],
    [go.create, go.discover, go.learn], true),
  pageRole("/home", 1, "creation", ["작업 홈", "Work home"],
    ["최근 원고를 이어 그리거나 오늘 고칠 컷을 확인하세요.", "Pick up a recent page or find the panel that needs a fix today."],
    ["다른 작품의 마감은 연재 관리에서 확인하세요.", "Check deadlines for your other titles in Manage series."],
    [go.create, go.importWork, go.templates]),
  pageRole("/create", 1, "creation", ["작품 시작하기", "Start a work"],
    ["그림과 이야기 중 먼저 떠오른 쪽에서 시작하세요.", "Start with a drawing or a story, whichever comes first."],
    ["원고가 있다면 파일을 가져와 이어 그릴 수 있어요.", "Import an existing file to keep working on it."],
    [go.newPage, go.templates, go.importWork], true),
  pageRole("/studio/new", 1, "creation", ["새 프로젝트", "New project"],
    ["무엇을 그릴지 고르고 원고 크기를 정하세요.", "Choose what to draw and set the page size."],
    ["세로로 읽을 웹툰이라면 연재처에서 정한 너비를 먼저 확인하세요.", "For a scrolling webtoon, check the platform’s page width first."],
    [go.templates, go.background, go.materials]),
  pageRole("/studio/templates", 1, "creation", ["시작 템플릿", "Templates"],
    ["첫 장면에 어울리는 컷 배치를 골라 보세요.", "Choose a panel layout for your opening scene."],
    ["직접 여백과 크기를 정하려면 새 원고로 시작하세요.", "Start with a blank page to set the size and margins yourself."],
    [go.panels, go.newPage, go.materials]),
  pageRole("/studio/import", 1, "creation", ["파일 가져오기", "Import files"],
    ["그리던 PSD나 이미지를 가져와 이어 그리세요.", "Bring in a PSD or image and continue drawing."],
    ["글꼴이나 레이어 효과가 다르게 보일 수 있어요. 원본은 따로 보관하세요.", "Type and layer effects may look different. Keep the original file."],
    [go.assets, go.versions, go.help]),
  pageRole("/now", 1, "creation", ["오늘의 영감", "Daily inspiration"],
    ["오늘의 주제로 한 컷만 그려 보세요.", "Draw a single panel from today’s prompt."],
    ["한 장면이 더 떠오르면 새 작품에서 이야기로 이어 보세요.", "If another scene comes to mind, start a work and build on it."],
    [go.create, go.discover, go.learn]),

  // ── ② 작품 제작 (스튜디오·3D·AI·포토샵) ──
  pageRole("/studio", 2, "creation", ["내 작업", "My work"],
    ["내 작품에서 그리던 원고를 골라 이어 그리세요.", "Choose a work and reopen the page you were drawing."],
    ["팀과 마감을 나누려면 연재 관리에서 작품을 연결하세요.", "Connect a title in Manage series to share deadlines with your team."],
    [go.create, go.background, go.exportWork], true),
  pageRole("/studio/comic", 2, "creation", ["웹툰 만들기", "Webtoon studio"],
    ["컷을 나누고 말풍선에 대사를 넣어 보세요.", "Arrange the panels and add dialogue to the balloons."],
    ["아래로 읽을 때 말풍선이 대사 순서대로 보이는지 확인하세요.", "Scroll down to check that the balloons read in order."],
    [go.background, go.materials, go.exportWork]),
  pageRole("/studio/motion-webtoon", 2, "creation", ["모션 웹툰", "Motion Webtoon"],
    ["카메라가 움직일 때 대사와 효과음이 맞는지 들어 보세요.", "Play the scene to check dialogue and sound against the camera moves."],
    ["대사가 길다면 다음 컷으로 넘어가는 시간을 늦춰 보세요.", "Give longer lines a little more time before the next cut."],
    [go.panels, go.cuts, go.exportWork]),
  pageRole("/studio/bg3d", 2, "three-d", ["배경 · 3D 스테이지", "Background · 3D stage"],
    ["인물의 눈높이에 맞춰 카메라와 배경을 놓아 보세요.", "Place the camera and background at your character’s eye level."],
    ["빛이 오는 방향을 맞추면 인물과 배경의 그림자가 자연스럽게 이어져요.", "Match the light direction so the shadows on the figure and setting agree."],
    [go.newCharacter, go.panels, go.materials]),
  pageRole("/studio/ai-lab", 2, "three-d", ["AI 창작 실험실", "AI Creative Lab"],
    ["루나와 장면을 구상하고 한 컷에 쓸 표현을 비교해 보세요.", "Plan a scene with Luna and compare ideas for one panel."],
    ["도구를 쓰기 전에 요금과 전송할 자료, 결과물의 사용 조건을 확인하세요.", "Before using a tool, check its cost, what it sends and how you may use the result."],
    [go.canvas, go.background, go.character]),
  pageRole("/studio/generate", 2, "three-d", ["AI 생성 실험실", "AI Generation Lab"],
    ["콘티와 3D, 영상에 쓸 도구의 조건을 비교하세요.", "Compare tools for storyboards, 3D and video."],
    ["구독에 포함된 사용량과 API 요금은 다를 수 있어요.", "Subscription allowances and API charges can differ."],
    [go.lab, go.canvas, go.aiSettings]),
  pageRole("/studio/ai-runtime", 2, "three-d", ["로컬 AI 런타임", "Local AI Runtime"],
    ["이 기기에서 실행할 모델과 그래픽 장치의 연결을 확인하세요.", "Check the model and graphics hardware on this device."],
    ["원고를 넣기 전에 간단한 예시로 먼저 시험하세요.", "Test with a sample before using your artwork."],
    [go.lab, go.devices, go.connect]),
  pageRole("/studio/assets/characters", 2, "three-d", ["3D 캐릭터 작업실", "3D Character Studio"],
    ["자주 그리는 인물의 표정과 포즈를 모아 두세요.", "Keep poses and expressions for recurring characters together."],
    ["다음 화를 그릴 때 같은 인물의 옷과 비율을 다시 확인할 수 있어요.", "Check the same outfit and proportions when drawing the next episode."],
    [go.background, go.assets, go.panels]),
  pageRole("/studio/assets", 2, "three-d", ["소재와 사용 조건", "Materials and usage terms"],
    ["작품에 쓴 배경과 브러시의 출처와 사용 조건을 확인하세요.", "Check the source and terms of the backgrounds and brushes in your work."],
    ["새 소재는 소재 마켓에서 둘러볼 수 있어요.", "Browse the asset market for more materials."],
    [go.materials, go.background, go.exportWork]),
  pageRole("/studio/publish", 2, "creation", ["검수·내보내기", "Review & export"],
    ["원고를 파일로 받거나 툰스튜디오에 올릴 회차를 준비하세요.", "Download your artwork or prepare an episode for ToonStudio."],
    ["파일을 받아도 독자에게 공개되지 않아요. 공개하려면 회차 게시에서 원고와 공개 범위를 확인하세요.", "Downloading leaves the episode private. Review the pages and audience before publishing."],
    [go.review, go.readerFeedback, go.showcase]),
  pageRole("/studio/growth", 2, "creation", ["성장 실험", "Growth lab"],
    ["어느 컷에서 독자가 멈췄는지 살펴보세요.", "Look for panels where readers stopped."],
    ["표지와 제목을 비교할 때는 같은 기간의 기록을 보세요.", "When comparing titles and covers, use the same date range."],
    [go.exportWork, go.insights, go.create]),
  pageRole("/studio/present", 2, "creation", ["발표 준비", "Presentation"],
    ["소개할 작품의 줄거리와 대표 장면을 골라 보세요.", "Pick a synopsis and key scenes for your pitch."],
    ["보여 줄 장면이 정해지면 발표 순서대로 읽어 보세요.", "Read the selected scenes in the order you plan to present them."],
    [go.share, go.opportunities, go.exportWork]),
  pageRole("/studio/jobs", 2, "three-d", ["처리 중 작업", "Processing jobs"],
    ["처리가 끝난 그림과 아직 기다려야 할 작업을 확인하세요.", "See which images are ready and which jobs are still running."],
    ["다시 요청하기 전에 앞선 작업의 결과와 사용량을 확인하세요.", "Check the result and usage before requesting a second run."],
    [go.assets, go.devices, go.help]),
  pageRole("/studio/p/", 2, "creation", ["프로젝트 작업실", "Project workspace"],
    ["이 작품의 회차와 원고를 고르고 검수를 이어가세요.", "Choose an episode and open its pages for review."],
    ["파일을 받으려면 내보내기에서 원고 순서와 크기를 확인하세요.", "Check the page order and size under Export before downloading."],
    [go.review, go.versions, go.exportWork]),

  // ── ③ 분업·협업·커뮤니티 ──
  pageRole("/production", 3, "collab", ["연재 관리", "Manage series"],
    ["이번 화에 남은 일을 나누고 다음 화 마감을 정하세요.", "Divide the remaining work and set the next episode’s deadline."],
    ["마감일은 팀이 작업을 끝낼 날이고, 공개일은 독자가 읽게 될 날이에요.", "A deadline is when the team finishes. The release date is when readers see the episode."],
    [go.team, go.review, go.exportWork]),
  pageRole("/studio/review", 3, "collab", ["검수와 수정", "Review & corrections"],
    ["의견이 달린 컷을 열고 어떤 버전을 고칠지 확인하세요.", "Open a marked panel and check which version needs changes."],
    ["고친 뒤에는 같은 위치에서 수정 요청을 다시 읽어 보세요.", "After editing, return to the marked spot to check the request."],
    [go.versions, go.share, go.exportWork]),
  pageRole("/studio/projects", 3, "collab", ["원고 협업", "Draft collaboration"],
    ["내가 맡은 회차에서 먼저 끝낼 일을 고르세요.", "Choose what to tackle first in your assigned episodes."],
    ["팀 전체의 진행 상황은 연재 관리에서 볼 수 있어요.", "Manage series shows the whole team’s progress."],
    [go.review, go.team, go.notifications]),
  pageRole("/studio/share", 3, "collab", ["공유 관리", "Sharing"],
    ["원고를 볼 사람과 링크가 열리는 기간을 확인하세요.", "Review who can open the artwork and when the link expires."],
    ["공유하기 전에 열람과 검수 중 어떤 권한이 필요한지 확인하세요.", "Check whether the recipient needs to read the pages or review them."],
    [go.review, go.versions, go.settings]),
  pageRole("/studio/space", 3, "collab", ["가상 스튜디오", "Virtual studio"],
    ["가상 스튜디오에서 팀원을 만나 같은 장면을 보며 이야기하세요.", "Meet your team in the virtual studio to discuss a scene."],
    ["회의에서 정한 담당자와 마감은 연재 관리에서 확인하세요.", "Check assignments and deadlines in Manage series after the meeting."],
    [go.team, go.share, go.review]),
  pageRole("/team", 3, "collab", ["팀 · 권한", "Team & roles"],
    ["팀원을 초대하고 맡은 일에 맞는 권한을 정하세요.", "Invite teammates and choose access for each role."],
    ["회차별로 누가 어느 컷을 맡을지는 연재 관리에서 정해요.", "Assign work for each episode in Manage series."],
    [go.collaborate, go.space, go.share]),
  pageRole("/collaborate", 3, "collab", ["구인·의뢰", "Collaborate"],
    ["함께 그릴 동료를 찾거나 맡기고 싶은 일을 소개하세요.", "Find a collaborator or describe a job you need help with."],
    ["작업량과 기한, 보수를 먼저 적어 두면 서로 조건을 비교하기 쉬워요.", "Include scope, deadline and pay so both sides can compare expectations."],
    [go.team, go.opportunities, go.community]),
  pageRole("/community", 3, "collab", ["커뮤니티", "Community"],
    ["작업하다 막힌 곳을 묻거나 인상 깊었던 컷을 이야기해 보세요.", "Ask about a tricky panel or talk about a scene that stayed with you."],
    ["공개 글에 그림을 넣을 때는 공유해도 되는 원고인지 먼저 확인하세요.", "Check permission before adding artwork to a public post."],
    [go.showcase, go.collaborate, go.opportunities]),
  pageRole("/character-chat", 3, "collab", ["캐릭터 토크", "Character Talk"],
    ["마음에 든 인물에게 이야기 속 장면을 물어보세요.", "Ask a character about a scene from their story."],
    ["대화 속 설정은 원작과 다를 수 있어요.", "The conversation may differ from the original story."],
    [go.community, go.discover, go.newCharacter]),
  pageRole("/showcase", 3, "collab", ["창작 갤러리", "Showcase"],
    ["다른 작가의 완성작과 작업 과정을 함께 보세요.", "See finished work alongside the artist’s process."],
    ["한 장면을 어떻게 나누고 어떤 색을 썼는지 살펴보세요.", "Look at how a scene was divided into panels and colored."],
    [go.create, go.materials, go.community]),
  pageRole("/reviews", 3, "collab", ["리뷰", "Reviews"],
    ["기억에 남는 장면과 그 이유를 감상으로 남겨 보세요.", "Describe a scene you remember and why it worked for you."],
    ["아직 읽지 않은 사람을 위해 결말이 나오는 부분을 알려 주세요.", "Warn readers before discussing the ending."],
    [go.discover, go.ranking, go.community]),
  pageRole("/opportunities", 3, "collab", ["창작 기회", "Opportunities"],
    ["지원해 보고 싶은 공모전의 접수 마감과 제출 규격을 확인하세요.", "Check entry deadlines and file requirements for a contest."],
    ["제출하기 전 주최 측 공고에서 최신 조건을 확인하세요.", "Check the organizer’s latest terms before submitting."],
    [go.creatorSupport, go.present, go.exportWork]),

  // ── ④ 탐색·마켓·에셋 ──
  pageRole("/research/materials", 4, "market", ["통합 소재 검색 · 도감", "Unified Asset Search"],
    ["그릴 장면에 어울리는 배경, 브러시, 포즈를 찾아보세요.", "Find backgrounds, brushes and poses for the scene you have in mind."],
    ["원고에 넣기 전에 출처와 상업적 이용 조건을 읽어 보세요.", "Read the source and commercial-use terms before adding an asset."],
    [go.background, go.assets, go.newCharacter]),
  pageRole("/market", 4, "market", ["소재 마켓", "Asset market"],
    ["필요한 소재를 고르고 가격과 사용 조건을 비교하세요.", "Compare asset prices and usage terms."],
    ["사용하는 편집기에서 열 수 있는 파일인지 먼저 확인하세요.", "Check that your editor can open the file before you buy."],
    [go.assets, go.background, go.materials]),
  pageRole("/hub", 4, "market", ["둘러보기", "Explore"],
    ["웹툰을 읽거나 다음 장면에 쓸 소재와 수업을 찾아보세요.", "Read a webtoon or find assets and lessons for the next scene."],
    ["직접 저장한 작품은 내 서재에서 이어 읽을 수 있어요.", "Resume reading saved works in My library."],
    [go.materials, go.discover, go.learn]),
  pageRole("/discover", 4, "market", ["작품 찾기", "Discover works"],
    ["오늘 읽을 웹툰을 제목이나 장르로 찾아보세요.", "Find a webtoon to read by title or genre."],
    ["어떤 장면을 그리고 싶어졌다면 이야기부터 만들기로 시작하세요.", "If a scene gives you an idea, choose Start with a story."],
    [go.filter, go.ranking, go.search]),
  pageRole("/search", 4, "market", ["작품 검색", "Search stories"],
    ["작품 이름이나 작가, 기억나는 단어를 입력하세요.", "Enter a title, an author or a word you remember."],
    ["결과가 많으면 장르와 연재처로 범위를 좁혀 보세요.", "Narrow a long list by genre and platform."],
    [go.filter, go.ranking, go.discover]),
  pageRole("/title", 4, "market", ["작품 상세", "Story details"],
    ["읽고 싶은 회차와 볼 수 있는 연재처를 확인하세요.", "Choose an episode and see where to read it."],
    ["실제 공개 범위와 이용 요금은 각 연재처에서 확인하세요.", "Check availability and pricing on the publishing platform."],
    [go.filter, go.library, go.create]),
  pageRole("/cuts", 4, "market", ["컷츠", "Cuts"],
    ["짧은 영상으로 장면의 흐름과 대사 타이밍을 살펴보세요.", "Watch short clips to see how scenes and dialogue are timed."],
    ["장면이 바뀌는 순간에 소리가 어떻게 이어지는지 들어 보세요.", "Listen to how sound carries across a cut."],
    [go.discover, go.motion, go.ranking]),
  pageRole("/explore", 4, "market", ["조건 탐색", "Explore by filters"],
    ["장르와 태그, 연재처를 조합해 읽을 작품을 좁혀 보세요.", "Filter by genre, tags and platform to narrow the list."],
    ["작품이 보이지 않으면 선택한 조건을 하나씩 풀어 보세요.", "If the list is empty, remove one filter at a time."],
    [go.discover, go.ranking, go.search]),
  pageRole("/ranking", 4, "market", ["랭킹", "Rankings"],
    ["기간을 바꿔 가며 어떤 작품이 순위에 올랐는지 보세요.", "Change the date range to see which works made the list."],
    ["순위를 비교할 때는 집계 기간과 출처가 같은지 확인하세요.", "Compare rankings from the same period and source."],
    [go.filter, go.calendar, go.discover]),
  pageRole("/calendar", 4, "market", ["연재 캘린더", "Release calendar"],
    ["요일을 골라 그날 읽을 수 있는 작품을 찾아보세요.", "Choose a day to find webtoons to read."],
    ["내 작품의 마감일은 연재 관리에서 따로 정해요.", "Set deadlines for your own work in Manage series."],
    [go.library, go.notifications, go.discover]),
  pageRole("/recommend", 4, "market", ["맞춤 추천", "Recommendations"],
    ["즐겨 읽는 장르에서 다음에 볼 작품을 골라 보세요.", "Choose your next read from genres you enjoy."],
    ["마음에 든 작품은 서재에 담아 두세요.", "Save favorites to your library for later."],
    [go.library, go.reviews, go.discover]),
  pageRole("/research", 4, "market", ["리서치 데스크", "Research desk"],
    ["장면에 참고할 사진과 색, 글꼴을 찾아보세요.", "Find photos, colors and type for the scene you are planning."],
    ["구도를 참고할 자료와 원고에 직접 넣을 소재의 사용 조건을 구별하세요.", "Check the usage terms before reproducing reference material in a panel."],
    [go.materials, go.panels, go.learn]),
  pageRole("/learn", 4, "market", ["배우기", "Learn"],
    ["세 컷 사이의 간격을 바꾸며 읽는 속도를 비교해 보세요.", "Change the gaps between three panels and compare the pace."],
    ["마음에 드는 간격을 고르면 그 설정으로 연습을 이어갈 수 있어요.", "Keep practicing with the spacing that feels right."],
    [go.panels, go.background, go.create]),
  pageRole("/insights", 4, "market", ["트렌드", "Trends"],
    ["장르와 연재처에 따라 독자 반응이 어떻게 다른지 살펴보세요.", "Compare reader reactions across genres and platforms."],
    ["연재 기획에 쓰려면 먼저 자료의 출처와 기간을 확인하세요.", "Check the data source and period before using it to plan a series."],
    [go.research, go.create, go.opportunities]),
  pageRole("/about/technology", 4, "three-d", ["제작 기술", "Engineering"],
    ["원고가 어디에 저장되고 3D와 AI 기능이 어떻게 작동하는지 알아보세요.", "Learn where pages are stored and how 3D and AI tools work."],
    ["외부 도구로 보낼 자료가 있다면 연결 조건을 먼저 확인하세요.", "Review the connection terms before sending files to another tool."],
    [go.devices, go.learn, go.connect]),
  pageRole("/play", 4, "market", ["놀이터", "Playground"],
    ["잠깐 쉬면서 짧은 그림 놀이로 다음 컷을 떠올려 보세요.", "Take a sketch break and look for a new panel idea."],
    ["장면을 더 그리고 싶다면 새 원고를 열어 보세요.", "Open a fresh page to develop the scene."],
    [go.inspiration, go.create, go.panels]),
  pageRole("/fortune", 4, "market", ["운세", "Fortune"],
    ["오늘의 운세나 카드 한 장으로 이야기의 실마리를 찾아보세요.", "Use today’s reading or a card as a story prompt."],
    ["결과는 가볍게 즐기는 창작 소재로 활용하세요.", "Treat the reading as a playful writing prompt."],
    [go.discover, go.inspiration, go.create]),

  // ── ⑤ 내 공간·AI 고객센터·설정 ──
  pageRole("/studio/support", 5, "support", ["AI 상담", "AI help"],
    ["어떤 작업에서 문제가 생겼는지 AI 상담에 알려 주세요.", "Tell AI help what you were doing when the problem appeared."],
    ["오류 문구만 적어도 돼요. 비공개 원고와 비밀 키는 보내지 마세요.", "Start with the error message. Keep private artwork and secret keys out of the chat."],
    [go.versions, go.help, go.support]),
  pageRole("/support", 5, "support", ["고객센터", "Support"],
    ["원고 복구, 계정, 결제 중 도움이 필요한 주제를 고르세요.", "Choose help with artwork recovery, your account or billing."],
    ["기능 사용법은 도움말에서 찾고, 문제를 설명하려면 AI 상담을 여세요.", "Look up instructions in Help or describe the issue in AI help."],
    [go.versions, go.help, go.settings]),
  pageRole("/creator-support", 5, "support", ["신인·학생 창작자 지원", "Creator support program"],
    ["작품과 경력에 맞는 창작 지원 프로그램을 찾아보세요.", "Find support programs that fit your work and experience."],
    ["신청 전에 지원 대상과 준비할 자료, 접수 기간을 확인하세요.", "Review eligibility, materials and application dates."],
    [go.help, go.opportunities, go.present]),
  pageRole("/studio/versions", 5, "support", ["변경 기록 · 복구", "Version history"],
    ["저장 시점별로 원고를 비교하고 되돌릴 버전을 찾으세요.", "Compare saved versions and choose a point to restore."],
    ["복원 전에 지금 필요한 원고도 따로 보관하세요.", "Keep a copy of your current work before restoring a version."],
    [go.review, go.share, go.exportWork]),
  pageRole("/studio/ai-settings", 5, "support", ["AI 사용 설정", "AI settings"],
    ["AI 도구가 사용할 수 있는 자료의 범위를 정하세요.", "Choose what material your AI tools can use."],
    ["외부 서비스에 원고를 보내기 전에는 전송 범위와 사용료를 확인하세요.", "Check what will be sent and what it may cost before using an external service."],
    [go.lab, go.settings, go.connect]),
  pageRole("/pricing", 5, "support", ["요금제", "Pricing"],
    ["저장 공간과 협업 기능, 요금제별 한도를 비교하세요.", "Compare storage, collaboration tools and plan limits."],
    ["외부 서비스 구독과 API 사용료는 별도로 확인해야 해요.", "Check external subscriptions and API charges separately."],
    [go.membership, go.create, go.help]),
  pageRole("/help", 5, "support", ["도움말", "Help"],
    ["‘말풍선’처럼 쓰려는 도구나 문제가 생긴 작업을 검색하세요.", "Search for a tool such as a speech balloon or for the task you need help with."],
    ["오류가 보이면 메시지의 핵심 단어로 찾아보세요.", "If you see an error, try a few words from the message."],
    [go.versions, go.support, go.learn]),
  pageRole("/my", 5, "support", ["내 공간", "My space"],
    ["프로필과 활동 기록, 이용 중인 멤버십을 확인하세요.", "Review your profile, activity and membership."],
    ["원고는 내 작업에서, 읽던 웹툰은 내 서재에서 찾을 수 있어요.", "Find your artwork in My work and your reading list in My library."],
    [go.library, go.settings, go.notifications]),
  pageRole("/library", 5, "support", ["내 서재", "My library"],
    ["담아 둔 웹툰을 찾고 읽던 회차부터 다시 보세요.", "Find a saved webtoon and return to the episode you were reading."],
    ["직접 그린 웹툰을 고치려면 내 작업을 여세요.", "To edit a webtoon you drew, open My work."],
    [go.discover, go.calendar, go.ranking]),
  pageRole("/notifications", 5, "support", ["알림 센터", "Notifications"],
    ["팀이 남긴 검수 요청과 새 회차 소식을 확인하세요.", "Check requests for review and news of new episodes."],
    ["수정 요청을 열기 전에 작품과 회차를 확인하세요.", "Check the title and episode before opening a revision request."],
    [go.review, go.team, go.settings]),
  pageRole("/integrations", 5, "support", ["연동 · MCP · CLI", "Integrations · MCP & CLI"],
    ["연결할 도구와 작업에 맞는 사용 방법을 찾아보세요.", "Choose a tool and see how to connect it for your task."],
    ["연결 상태와 실제 무료 사용량은 따로 확인해야 해요.", "Check the connection and remaining free allowance separately."],
    [go.devices, go.lab, go.settings]),
  pageRole("/devices", 5, "support", ["기기·연결 설정", "Devices & companion"],
    ["작업에 쓸 휴대폰과 태블릿, 그래픽 장치의 연결을 확인하세요.", "Check your phone, tablet and graphics hardware."],
    ["기기에 따라 사용할 수 있는 도구가 달라요.", "Available tools vary by device."],
    [go.connect, go.settings, go.infrastructure]),
  pageRole("/watch", 5, "support", ["워치 컴패니언", "Watch companion"],
    ["손목에서 마감 알림을 받을 기기를 확인하세요.", "Check which watch can receive deadline reminders."],
    ["알림을 받으려면 기기 연결과 알림 권한을 확인하세요.", "Check the watch connection and notification permissions."],
    [go.devices, go.notifications, go.settings]),
  pageRole("/guide", 4, "market", ["랭킹 산정 방식", "How ranking works"],
    ["작품 순위에 반영되는 자료와 계산 방법을 확인하세요.", "See which data and calculations determine a ranking."],
    ["순위표를 읽을 때는 집계 기간과 출처를 함께 보세요.", "Read each ranking with its date range and source."],
    [go.ranking, go.discover, go.learn]),
  pageRole("/settings/ai", 5, "support", ["AI 사용 설정", "AI settings"],
    ["연결한 AI 서비스와 원고 보호 설정을 확인하세요.", "Review connected AI services and artwork privacy settings."],
    ["비밀 키는 채팅이나 공개 문서에 붙여 넣지 마세요.", "Keep secret keys out of chats and public documents."],
    [go.lab, go.settings, go.connect]),
  pageRole("/settings", 5, "support", ["환경 설정", "Settings"],
    ["테마와 언어, 단축키를 작업 방식에 맞게 정하세요.", "Adjust the theme, language and shortcuts to suit your workflow."],
    ["이 기기의 저장 데이터를 지우기 전에 중요한 원고를 파일로 받아 두세요.", "Download important artwork before clearing data on this device."],
    [go.aiSettings, go.devices, go.help]),
  pageRole("/sitemap", 5, "support", ["전체 메뉴", "All menu"],
    ["시작할 일에 맞는 메뉴를 찾아 바로 열어 보세요.", "Find and open the tool you need for your task."],
    ["그리던 작품은 내 작업에서, 이번 화 마감은 연재 관리에서 찾을 수 있어요.", "Open My work for artwork or Manage series for deadlines."],
    [go.create, go.discover, go.help]),
]);

const DEFAULT_FALLBACK_ENTRY: PageRoleJourneyEntry = PAGE_ROLE_JOURNEY_ENTRIES[0]!;
const VIRTUAL_PROJECT_SPACE_PATTERN = /^\/studio\/p\/[^/]+\/space(?:\/|$)/u;
const WORK_SUBROUTE_PATTERN = /^\/studio\/(?:work|remix)\/[^/]+\/(review|versions|present|assets)(?:\/|$)/u;

/** 현재 경로에 가장 구체적으로 일치하는 페이지 역할·여정 메타데이터를 반환한다. */
export function resolvePageRoleJourney(pathname: string): PageRoleJourneyEntry {
  const rawPath = canonicalSitePath(pathname);
  const workSubroute = WORK_SUBROUTE_PATTERN.exec(rawPath);
  const path = VIRTUAL_PROJECT_SPACE_PATTERN.test(rawPath)
    ? "/studio/space"
    : workSubroute
      ? `/studio/${workSubroute[1]!}`
      : rawPath;
  let best: PageRoleJourneyEntry | null = null;
  let bestLength = -1;

  for (const candidate of PAGE_ROLE_JOURNEY_ENTRIES) {
    const pattern = candidate.pathPattern === "/"
      ? "/"
      : candidate.pathPattern.endsWith("/")
        ? candidate.pathPattern
        : canonicalSitePath(candidate.pathPattern);

    const matched = candidate.exact
      ? path === pattern
      : pattern.endsWith("/")
        ? path.startsWith(pattern)
        : path === pattern || path.startsWith(`${pattern}/`);

    if (matched && pattern.length > bestLength) {
      best = candidate;
      bestLength = pattern.length;
    }
  }

  return best ?? DEFAULT_FALLBACK_ENTRY;
}

/** 단계 번호(1~5)에 대응하는 정본 여정 메타데이터를 반환한다. */
export function journeyStageForNumber(
  stageNumber: JourneyStageNumber,
): CreatorJourneyStage {
  return STAGE_BY_NUMBER[stageNumber];
}

/** 7대 목적 그룹 ID(`discover`·`create`·`grow`·`publish`·`connect`·`rest`·`personal`)를 5단계 여정에 매핑한다. */
export function journeyStageForNavigationGroupId(
  groupId: string,
): CreatorJourneyStage {
  const stageNumber = GROUP_TO_STAGE_NUMBER[groupId] ?? 1;
  return STAGE_BY_NUMBER[stageNumber];
}

import { buildReturnContextHref } from "@/shared/navigation/return-context";

import { manualArticleHref } from "./studio-manual-search";

/**
 * 사이트 전반과 스튜디오 에디터의 5단계 표준 창작 공정을 하나로 잇는 정본 나침반 데이터.
 * - 에디터나 캔버스 런타임을 import하지 않는 순수 데이터·순수 함수 모듈이다.
 * - 매뉴얼 홈(`/studio/manual`), 개별 매뉴얼 문서(`ManualArticleView`), 에디터 상단 5단계 공정 스위처,
 *   도움말 센터(`/help`, `StudioHelpHubDialog`)가 동일한 단계 순서와 체크리스트를 공유한다.
 */

export type ManualPipelineStageId =
  | "plan"
  | "stage-3d"
  | "draw-color-lettering"
  | "review-collaboration"
  | "publish-discovery";

export interface ManualBilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export interface ManualStageCheckItem {
  readonly id: string;
  readonly label: ManualBilingualCopy;
}

export interface ManualStageShortcut {
  readonly keys: string;
  /** 키 표기에 한글이 섞였을 때의 영어 표기. 없으면 keys를 그대로 쓴다. */
  readonly keysEn?: string;
  readonly label: ManualBilingualCopy;
}

export interface ManualEcosystemBridgeLink {
  readonly id: string;
  readonly href: string;
  readonly label: ManualBilingualCopy;
  readonly detail: ManualBilingualCopy;
}

export interface ManualThreeSubstage {
  readonly order: 1 | 2 | 3 | 4;
  readonly badge: string;
  readonly title: ManualBilingualCopy;
  readonly detail: ManualBilingualCopy;
  readonly articleId: string;
  readonly sectionAnchor?: string;
}

export interface ManualSymptomRoute {
  readonly id: string;
  readonly stageId: ManualPipelineStageId;
  readonly symptom: ManualBilingualCopy;
  readonly diagnosis: ManualBilingualCopy;
  readonly articleId: string;
  readonly sectionAnchor?: string;
  readonly workspacePath: string;
}

export interface ManualPipelineStage {
  readonly id: ManualPipelineStageId;
  readonly stepNumber: "01" | "02" | "03" | "04" | "05";
  readonly shortLabel: ManualBilingualCopy;
  readonly title: ManualBilingualCopy;
  readonly summary: ManualBilingualCopy;
  readonly inputState: ManualBilingualCopy;
  readonly deliverableState: ManualBilingualCopy;
  readonly goal: ManualBilingualCopy;
  readonly blockerTip: ManualBilingualCopy;
  readonly shortcuts: readonly [ManualStageShortcut, ManualStageShortcut, ManualStageShortcut];
  readonly primaryArticleId: string;
  readonly companionArticleIds: readonly string[];
  readonly primaryWorkspacePath: string;
  readonly primaryWorkspaceLabel: ManualBilingualCopy;
  readonly checks: readonly [ManualStageCheckItem, ManualStageCheckItem, ManualStageCheckItem];
  readonly ecosystemLinks: readonly ManualEcosystemBridgeLink[];
}

export const MANUAL_PIPELINE_STORAGE_KEY = "toonstudio-manual-pipeline-checks";
const MANUAL_PIPELINE_SYNC_EVENT = "toonstudio:manual-pipeline-sync";

export const MANUAL_THREE_SUBSTAGES: readonly ManualThreeSubstage[] = Object.freeze([
  {
    order: 1,
    badge: "Build",
    title: { ko: "1 · 공간 조립", en: "1 · Build Set" },
    detail: {
      ko: "줄자 추론과 바닥 접지(Y=0), .skp 단위 검증으로 건물·가구 실제 크기를 맞춰요.",
      en: "Match real-world scale with tape inference, Y=0 floor grounding, and .skp unit checks.",
    },
    articleId: "background-3d",
    sectionAnchor: "inference",
  },
  {
    order: 2,
    badge: "Pose",
    title: { ko: "2 · 캐릭터 포즈", en: "2 · Character Pose" },
    detail: {
      ko: "3D 캐릭터 작업실에서 관절 실루엣과 손·의상·머리카락 겹침을 여러 각도에서 점검해요.",
      en: "Tune joint silhouettes and check hand, outfit, and hair collisions from multiple angles.",
    },
    articleId: "character-3d",
    sectionAnchor: "pose",
  },
  {
    order: 3,
    badge: "Shot",
    title: { ko: "3 · 카메라 컷 고정", en: "3 · Camera Shot" },
    detail: {
      ko: "인물 눈높이와 배경 수평선·원근감을 일치시켜 이번 컷의 카메라 구도를 확정해요.",
      en: "Lock camera framing by aligning character eye level with the background horizon.",
    },
    articleId: "background-3d",
    sectionAnchor: "compose",
  },
  {
    order: 4,
    badge: "Live Ink",
    title: { ko: "4 · 선화 브리지", en: "4 · Live Ink Bridge" },
    detail: {
      ko: "원본 3D 장면을 보존한 채 인물 주선과 어울리는 굵기로 비파괴 배경 선화를 추출해요.",
      en: "Extract non-destructive line art balanced with character ink while preserving the 3D scene.",
    },
    articleId: "background-3d",
    sectionAnchor: "line",
  },
]);

export const MANUAL_SYMPTOM_ROUTES: readonly ManualSymptomRoute[] = Object.freeze([
  {
    id: "fill-leak",
    stageId: "draw-color-lettering",
    symptom: { ko: "밑색이 선 밖으로 새요", en: "Flat color leaks outside lines" },
    diagnosis: {
      ko: "선화 레이어를 참조 기준으로 두고 색 레이어를 따로 선택한 뒤, 작은 영역에서 '틈 닫기' 값을 한 단계씩 올려 보세요. 큰 틈은 보조 선으로 먼저 막는 편이 빠릅니다.",
      en: "Separate line and color layers, set the line layer as reference, and step up Gap Closing on a small region first.",
    },
    articleId: "selection-fill",
    sectionAnchor: "fill",
    workspacePath: "/studio",
  },
  {
    id: "3d-horizon-mismatch",
    stageId: "stage-3d",
    symptom: { ko: "3D 배경과 인물이 따로 놀아요", en: "3D set and character perspective clash" },
    diagnosis: {
      ko: "인물 눈높이(약 160~175cm)와 3D 카메라 수평선을 먼저 맞추고, .skp 모델을 가져왔다면 단위(m/cm) 확인창에서 실제 문·책상 높이와 비교해 배율을 고정하세요.",
      en: "Align the 3D camera horizon with character eye level (160–175cm) and verify .skp import units against doors or desks.",
    },
    articleId: "background-3d",
    sectionAnchor: "compose",
    workspacePath: "/studio/bg3d",
  },
  {
    id: "mobile-text-small",
    stageId: "draw-color-lettering",
    symptom: { ko: "휴대폰에서 대사가 작거나 잘려요", en: "Dialogue looks tiny or clipped on mobile" },
    diagnosis: {
      ko: "글자 크기를 줄이기 전에 말풍선 안쪽 여백과 어절 줄바꿈부터 확보하고, 한 호흡이 긴 대사는 말풍선 두 개로 나눈 뒤 375px 모바일 폭으로 축소해 읽는 순서를 검수하세요.",
      en: "Split long lines across two balloons, keep comfortable inner padding, and review at 375px mobile width.",
    },
    articleId: "lettering",
    sectionAnchor: "readable",
    workspacePath: "/studio/comic",
  },
  {
    id: "multi-tab-lock",
    stageId: "plan",
    symptom: { ko: "다른 탭에서 읽기 전용 잠금이 떠요", en: "Another tab shows a read-only leader lock" },
    diagnosis: {
      ko: "로컬 원고(SQLite WASM + OPFS) 덮어쓰기를 막기 위해 한 번에 한 탭만 편집 리더 권한을 가집니다. 이전에 열어 둔 편집 탭을 닫거나 해당 탭으로 돌아가 이어서 작업하세요.",
      en: "Only one tab holds the OPFS write leader lock to prevent corruption. Close duplicate studio tabs or continue in the active leader tab.",
    },
    articleId: "save-recovery",
    sectionAnchor: "save",
    workspacePath: "/studio",
  },
  {
    id: "wobbly-stroke",
    stageId: "draw-color-lettering",
    symptom: { ko: "선이 떨리거나 필압이 안 먹혀요", en: "Strokes wobble or pressure stays flat" },
    diagnosis: {
      ko: "브러시 크기를 고정한 채 보정(스트림라인) 값을 한 단계씩 올리고, 필압이 계속 일정하면 도움말의 기기·브라우저 진단에서 포인터 입력과 터치 간섭 차단 설정을 점검하세요.",
      en: "Adjust stabilization one step at a time with fixed brush size, and check pointer pressure support in Device Diagnostics.",
    },
    articleId: "brushes",
    sectionAnchor: "basics",
    workspacePath: "/studio/brushes",
  },
  {
    id: "rights-slicer-check",
    stageId: "publish-discovery",
    symptom: { ko: "출고 전 규격 분할·권리를 점검할래요", en: "Check slicing & commercial rights before export" },
    diagnosis: {
      ko: "연재처별 가로 폭·장당 용량에 맞춰 말풍선이 잘리지 않는 안전 분할선을 확인하고, Rights BOM에서 비상업(NC)·출처 미확인 소재가 0건인지 점검한 뒤 출고하세요.",
      en: "Verify smart gutter slicing per platform width and ensure 0 NC or unverified assets remain in Rights BOM.",
    },
    articleId: "export",
    sectionAnchor: "platform-slicer-rights-bom",
    workspacePath: "/studio/publish",
  },
]);

export const MANUAL_PIPELINE_STAGES: readonly ManualPipelineStage[] = Object.freeze([
  {
    id: "plan",
    stepNumber: "01",
    shortLabel: { ko: "1 기획·콘티", en: "1 Plan & Boards" },
    title: { ko: "기획 · 세로 콘티 설계", en: "Planning & Vertical Storyboard" },
    summary: {
      ko: "장르 프리셋이나 탐색 3컷 리믹스로 빈 캔버스 부담 없이 시작하고, 컷 호흡과 대사 자리를 먼저 잡아요.",
      en: "Start fast with genre presets or 3-panel remixes, blocking vertical pacing and dialogue slots first.",
    },
    inputState: { ko: "회차 한 줄 줄거리 · 대사 메모", en: "1-line episode beat & rough dialogue notes" },
    deliverableState: { ko: "컷 간격·말풍선 자리가 잡힌 세로 콘티 원고", en: "Vertical storyboard with panel rhythm & balloon slots" },
    goal: {
      ko: "그림을 그리기 전에 글과 막대 인물 콘티만 읽어도 한 화의 흐름이 이해되는 상태",
      en: "A readable storyboard where episode pacing makes sense before final drawing begins",
    },
    blockerTip: {
      ko: "첫 화면이 막막하면 /create에서 장르 프리셋 4종 중 하나를 고르거나 3컷만 먼저 잡아 보세요.",
      en: "Stuck on a blank page? Pick one of the 4 genre presets on /create and block just 3 panels first.",
    },
    shortcuts: [
      { keys: "Space+드래그", keysEn: "Space+drag", label: { ko: "세로 원고 이동", en: "Pan canvas" } },
      { keys: "Ctrl/⌘+0", label: { ko: "화면 너비에 맞추기", en: "Fit to width" } },
      { keys: "F1", label: { ko: "통합 기능 검색", en: "Command search" } },
    ],
    primaryArticleId: "episode-flow",
    companionArticleIds: ["getting-started", "workspace", "ai-director"],
    primaryWorkspacePath: "/create",
    primaryWorkspaceLabel: { ko: "장르 프리셋·콘티 시작하기", en: "Start with presets & boards" },
    checks: [
      { id: "plan-beat", label: { ko: "이번 화의 시작과 끝 변화를 한두 문장으로 정리했어요", en: "Summarized the episode's opening and ending beat in 1–2 sentences" } },
      { id: "plan-balloon-space", label: { ko: "그림보다 먼저 말풍선이 들어갈 여백과 컷 크기를 나눴어요", en: "Reserved speech balloon breathing room and panel heights before sketching" } },
      { id: "plan-scroll-read", label: { ko: "위에서 아래로 스크롤하며 대사만으로 장면 흐름이 읽히는지 확인했어요", en: "Scrolled top-to-bottom to verify the story reads clearly from roughs alone" } },
    ],
    ecosystemLinks: [
      { id: "discover-bridge", href: "/discover", label: { ko: "작품 탐색 · 레퍼런스 찾기", en: "Discover & references" }, detail: { ko: "장르 흐름 비교 후 창작 아이디어 연결", en: "Compare genre trends and spark ideas" } },
    ],
  },
  {
    id: "stage-3d",
    stepNumber: "02",
    shortLabel: { ko: "2 3D·소재·리서치", en: "2 3D, Assets & Research" },
    title: { ko: "3D 무대 · 소재 · 리서치", en: "3D Stage, Assets & Research" },
    summary: {
      ko: "소재와 참고 자료를 모으고, 어려운 투시와 포즈를 Build → Pose → Shot → Live Ink 순서로 고정해 선화로 넘겨요.",
      en: "Lock tricky perspective and poses via Build → Pose → Shot → Live Ink before inking.",
    },
    inputState: { ko: "콘티 컷 구도 · 필요한 장소·인물 수", en: "Blocked panel framing & required set/cast" },
    deliverableState: { ko: "눈높이가 고정된 비파괴 3D 배경 선화·포즈 가이드 레이어", en: "Locked eye-level 3D line-art & pose guide layers" },
    goal: {
      ko: "인물 눈높이와 3D 배경 수평선이 일치하고 원고 선 굵기에 맞는 가이드·선화가 준비된 상태",
      en: "Matched horizon and character eye-level with clean 3D guide or extracted line layer",
    },
    blockerTip: {
      ko: "가져온 .skp 배경 크기가 이상하면 단위 질문에서 미터/센티미터를 다시 맞춰 인물 키와 비교하세요.",
      en: "If an imported .skp looks tiny or huge, re-select meters/cm in the unit prompt and compare against a character.",
    },
    shortcuts: [
      { keys: "방향키 ←↑→", keysEn: "Arrow keys ←↑→", label: { ko: "추론 축 잠금", en: "Lock inference axis" } },
      { keys: "Shift", label: { ko: "현재 스냅 유지", en: "Hold snap" } },
      { keys: "Alt", label: { ko: "자동 스냅 끄기", en: "Suspend snap" } },
    ],
    primaryArticleId: "background-3d",
    companionArticleIds: ["character-3d", "assets"],
    primaryWorkspacePath: "/studio/bg3d",
    primaryWorkspaceLabel: { ko: "3D 배경 열기", en: "Open 3D backgrounds" },
    checks: [
      { id: "3d-ground-scale", label: { ko: "가구·건물이 바닥에 제대로 닿아 있고 인물과 실제 크기 비율이 맞아요", en: "Props rest cleanly on the floor at accurate human scale" } },
      { id: "3d-pose-silhouette", label: { ko: "캐릭터 포즈의 손·발 접지와 의상·머리카락 겹침을 여러 방향에서 확인했어요", en: "Checked hand/foot contact and outfit/hair overlap from multiple angles" } },
      { id: "3d-live-ink", label: { ko: "추출한 배경 선 굵기가 인물 주선과 자연스럽게 어울리도록 분리 레이어에 뒀어요", en: "Placed extracted 3D lines on a separate layer balanced with character ink" } },
    ],
    ecosystemLinks: [
      { id: "character-studio", href: "/studio/character", label: { ko: "3D 캐릭터 작업실", en: "3D Character Studio" }, detail: { ko: "체형·표정·포즈 프리셋과 VRM 생성", en: "Body, expression, pose & VRM tools" } },
      { id: "market-3d", href: "/market", label: { ko: "소재 마켓 · Rights BOM 확인", en: "Asset Market & Rights BOM" }, detail: { ko: "이용 조건이 명시된 3D·브러시 소재", en: "3D & brush assets with clear licenses" } },
      { id: "research-pinboard", href: "/research", label: { ko: "리서치 고증 · CC0 자료", en: "Research & CC0 archive" }, detail: { ko: "시대·건축·복식 참고 자료 검색", en: "Find era, architecture & costume refs" } },
    ],
  },
  {
    id: "draw-color-lettering",
    stepNumber: "03",
    shortLabel: { ko: "3 작화·채색·식자", en: "3 Draw, Color & Lettering" },
    title: { ko: "작화 · 채색 · 식자", en: "Drawing, Coloring & Lettering" },
    summary: {
      ko: "러프·선화·밑색·명암 레이어를 나누어 작화·채색하고, 말풍선·대사를 넣어 모바일 폭에서 읽히는지 확인해요.",
      en: "Separate rough, ink, flat, and shading layers while keeping local OPFS saves verified.",
    },
    inputState: { ko: "콘티·3D 가이드 레이어 · 확정 캐릭터 팔레트", en: "Storyboard/3D guides & character color palette" },
    deliverableState: { ko: "레이어가 분리되고 식자까지 마친 원고", en: "Layered, lettered manuscript ready for review" },
    goal: {
      ko: "선화 잠금과 레이어 분리가 유지되어 나중에 색이나 표정만 언제든 안전하게 고칠 수 있는 상태",
      en: "Cleanly separated and locked ink/color layers ready for effortless revisions",
    },
    blockerTip: {
      ko: "안 그려지면 레이어 잠금·숨김과 퀵 마스크(Q)를, 색이 일부에만 차거나 새면 남아 있는 픽셀 선택(Ctrl/⌘+D)과 틈 닫기 설정을 확인하세요.",
      en: "Can't draw? Check layer lock/visibility and Quick Mask (Q). Fill stops short or leaks? Check the active pixel selection (Ctrl/⌘+D) and gap closing.",
    },
    shortcuts: [
      { keys: "B / E", label: { ko: "브러시 / 지우개", en: "Brush / Eraser" } },
      { keys: "G", label: { ko: "밑색 채우기", en: "Paint bucket" } },
      { keys: "Ctrl/⌘+D", label: { ko: "선택 영역 해제", en: "Deselect pixels" } },
    ],
    primaryArticleId: "brushes",
    companionArticleIds: ["layers", "selection-fill", "filters", "lettering", "shortcuts"],
    primaryWorkspacePath: "/studio",
    primaryWorkspaceLabel: { ko: "스튜디오 캔버스 열기", en: "Open Studio Canvas" },
    checks: [
      { id: "draw-layer-split", label: { ko: "러프·선화·밑색·명암 레이어를 나누고 완성한 선화 레이어를 잠갔어요", en: "Separated rough, ink, flat, and shade layers and locked finished inks" } },
      { id: "draw-fill-clean", label: { ko: "확대 보기에서 밑색이 선 밖으로 새거나 흰 틈이 남지 않았는지 점검했어요", en: "Verified at 100%+ zoom that flat fills have no leaks or white halos" } },
      { id: "text-mobile-legibility", label: { ko: "휴대폰 크기로 줄여 봤을 때 대사 줄바꿈과 말풍선 여백이 답답하지 않아요", en: "Verified comfortable line breaks and balloon padding at phone scale" } },
    ],
    ecosystemLinks: [
      { id: "devices-remote", href: "/devices", label: { ko: "보조 기기 연결", en: "Companion devices" }, detail: { ko: "발판 페달·게임패드·MIDI 단추로 편집기 조작", en: "Control the editor with a pedal, gamepad or MIDI" } },
      { id: "learn-courses", href: "/learn", label: { ko: "배우기 · 작화 실습 강좌", en: "Learn & guided lessons" }, detail: { ko: "구도·선화·채색 표현 기법 익히기", en: "Practice composition, ink & color" } },
    ],
  },
  {
    id: "review-collaboration",
    stepNumber: "04",
    shortLabel: { ko: "4 검수·연재 협업", en: "4 Review & Collaboration" },
    title: { ko: "검수 · 연재 협업", en: "Review & Serial Collaboration" },
    summary: {
      ko: "검토 요청과 수정 핀을 주고받고, 승인된 버전을 남긴 뒤 출고로 넘겨요.",
      en: "Exchange review requests and fix pins, keep the approved version, then hand off to publishing.",
    },
    inputState: { ko: "식자까지 마친 원고", en: "Lettered manuscript" },
    deliverableState: { ko: "승인된 버전이 보관된 원고", en: "Manuscript with an approved version kept" },
    goal: {
      ko: "누가 무엇을 고쳐야 하는지, 어느 버전이 승인됐는지 한눈에 보이는 상태",
      en: "Clear who fixes what and which version is approved",
    },
    blockerTip: {
      ko: "검토자가 계정 없이 봐야 하면 로그인 없는 외부 검토 링크를 보내세요.",
      en: "Send a no-login external review link when reviewers have no account.",
    },
    shortcuts: [
      { keys: "F1", label: { ko: "검토·승인 검색", en: "Find review tools" } },
      { keys: "Ctrl/⌘+0", label: { ko: "화면 너비에 맞추기", en: "Fit to width" } },
      { keys: "?", label: { ko: "단축키 도움말", en: "Shortcut guide" } },
    ],
    primaryArticleId: "episode-flow",
    companionArticleIds: ["export", "production-tools"],
    primaryWorkspacePath: "/production",
    primaryWorkspaceLabel: { ko: "연재 협업·검수 열기", en: "Open Review & Collaboration" },
    checks: [
      { id: "review-request-sent", label: { ko: "검토 요청을 보내고 담당자가 정해졌어요", en: "Sent the review request with an owner assigned" } },
      { id: "review-pins-resolved", label: { ko: "수정 핀을 모두 확인하고 해결했어요", en: "Checked and resolved every fix pin" } },
      { id: "review-approved-version", label: { ko: "승인된 버전을 따로 보관했어요", en: "Kept the approved version separately" } },
    ],
    ecosystemLinks: [
      { id: "production-collab", href: "/production", label: { ko: "팀 프로덕션 · 분업 보드", en: "Team series management" }, detail: { ko: "초대·역할·일정과 검토 요청 관리", en: "Invites, roles, schedule, and review requests" } },
      { id: "ost-studio", href: "/studio/assets/audio", label: { ko: "애니 OST · 장면 BGM 만들기", en: "OST & Scene BGM Maker" }, detail: { ko: "대사를 방해하지 않는 회차 배경음악 연결", en: "Create or import episode soundtracks" } },
    ],
  },
  {
    id: "publish-discovery",
    stepNumber: "05",
    shortLabel: { ko: "5 출고·독자 발견", en: "5 Publish & Discovery" },
    title: { ko: "출고 · 독자 발견", en: "Publishing & Reader Discovery" },
    summary: {
      ko: "규격 분할과 상업 이용 권리(Rights BOM)를 점검해 출고하고, 독자가 작품을 찾을 수 있게 해요.",
      en: "Verify mobile legibility, smart gutter slicing, and Rights BOM license clearance before export.",
    },
    inputState: { ko: "승인된 원고 · 사용 소재 목록", en: "Approved manuscript & used asset list" },
    deliverableState: { ko: "원본 백업본 + 권리 확인을 마친 연재처 규격 분할 이미지", en: "Archived master project + rights-cleared platform slices" },
    goal: {
      ko: "레이어가 살아 있는 편집 원본과 연재처 규격에 맞춘 출고본이 분리 보관되고 권리 충돌이 0건인 상태",
      en: "Zero license conflicts, verified sliced images, and safely archived editable master files",
    },
    blockerTip: {
      ko: "비상업(NC)이나 출처 미확인 소재가 걸리면 출고 전에 상업 허용 소재로 교체하거나 크레딧 표기를 챙기세요.",
      en: "If Rights BOM flags NC or unverified assets, swap them for commercial-safe assets or add required credits first.",
    },
    shortcuts: [
      { keys: "Ctrl/⌘+0", label: { ko: "화면 너비에 맞추기", en: "Fit to width" } },
      { keys: "F1", label: { ko: "내보내기·검수 검색", en: "Find export tools" } },
      { keys: "?", label: { ko: "단축키 도움말", en: "Shortcut guide" } },
    ],
    primaryArticleId: "export",
    companionArticleIds: ["save-recovery", "production-tools", "troubleshooting"],
    primaryWorkspacePath: "/studio/publish",
    primaryWorkspaceLabel: { ko: "출고 준비 열기", en: "Open Publishing" },
    checks: [
      { id: "export-master-saved", label: { ko: "이미지 내보내기와 별개로 레이어·3D가 살아 있는 편집 원본을 백업했어요", en: "Backed up the editable master project separately from flattened export images" } },
      { id: "export-rights-bom", label: { ko: "사용한 3D·글꼴·소재·음원의 상업 이용 조건(Rights BOM)에 충돌이 없어요", en: "Cleared all 3D, font, asset, and audio licenses in Rights BOM for commercial use" } },
      { id: "export-reopen-check", label: { ko: "내보낸 분할 이미지들을 편집기 밖에서 다시 열어 잘림·순서·오탈자를 최종 확인했어요", en: "Re-opened exported slices outside the editor to confirm order, crops, and typos" } },
    ],
    ecosystemLinks: [
      { id: "publish-package", href: "/publish", label: { ko: "외부 채널 배포 패키지", en: "Channel distribution package" }, detail: { ko: "게시 정보 JSON 및 피드 미리보기 준비", en: "Prepare metadata JSON & feed preview" } },
      { id: "discover-works", href: "/discover", label: { ko: "작품 찾기 · 독자 발견", en: "Discover works" }, detail: { ko: "출고한 작품이 독자에게 닿는 곳", en: "Where published works meet readers" } },
      { id: "cli-integrations", href: "/integrations", label: { ko: "CLI 슬라이서 · 권리 검사 자동화", en: "CLI slicer & rights-check" }, detail: { ko: "터미널 명령으로 다회차 일괄 검증", en: "Batch-verify episodes from terminal" } },
    ],
  },
]);

const ARTICLE_TO_STAGE_MAP: Readonly<Record<string, ManualPipelineStageId>> = Object.freeze({
  "episode-flow": "plan",
  "getting-started": "plan",
  workspace: "plan",
  "ai-director": "plan",
  "character-3d": "stage-3d",
  "background-3d": "stage-3d",
  brushes: "draw-color-lettering",
  "selection-fill": "draw-color-lettering",
  layers: "draw-color-lettering",
  filters: "draw-color-lettering",
  shortcuts: "draw-color-lettering",
  lettering: "draw-color-lettering",
  assets: "stage-3d",
  "music-ost": "review-collaboration",
  "save-recovery": "publish-discovery",
  export: "publish-discovery",
  "production-tools": "publish-discovery",
  troubleshooting: "publish-discovery",
});

export function findManualPipelineStage(stageId: ManualPipelineStageId): ManualPipelineStage {
  return MANUAL_PIPELINE_STAGES.find((stage) => stage.id === stageId) ?? MANUAL_PIPELINE_STAGES[0]!;
}

export function resolveManualStageForArticle(articleId: string | null | undefined): {
  readonly stage: ManualPipelineStage;
  readonly stageIndex: number;
  readonly previousStage?: ManualPipelineStage;
  readonly nextStage?: ManualPipelineStage;
} | null {
  if (!articleId) return null;
  const stageId = ARTICLE_TO_STAGE_MAP[articleId];
  if (!stageId) return null;
  const stageIndex = MANUAL_PIPELINE_STAGES.findIndex((candidate) => candidate.id === stageId);
  if (stageIndex < 0) return null;
  return {
    stage: MANUAL_PIPELINE_STAGES[stageIndex]!,
    stageIndex,
    previousStage: MANUAL_PIPELINE_STAGES[stageIndex - 1],
    nextStage: MANUAL_PIPELINE_STAGES[stageIndex + 1],
  };
}

export function resolveManualPipelineStageByEditorKey(
  editorKey: "story" | "bg3d" | "draw" | "lettering" | "review" | "export",
): ManualPipelineStage {
  switch (editorKey) {
    case "story":
      return findManualPipelineStage("plan");
    case "bg3d":
      return findManualPipelineStage("stage-3d");
    case "draw":
      return findManualPipelineStage("draw-color-lettering");
    case "lettering":
      return findManualPipelineStage("draw-color-lettering");
    case "review":
      return findManualPipelineStage("review-collaboration");
    case "export":
      return findManualPipelineStage("publish-discovery");
  }
}

export function resolveContextualManualHref(
  toolCommandId?: string | null,
  returnPath?: string | null,
): string {
  const normalized = (toolCommandId ?? "").trim().toLowerCase();
  let articleId: string | null = null;
  if (normalized.includes("fill") || normalized.includes("lasso") || normalized.includes("marquee") || normalized.includes("mask")) {
    articleId = "selection-fill";
  } else if (normalized.includes("pen") || normalized.includes("brush") || normalized.includes("eraser") || normalized.includes("smudge") || normalized.includes("wet-mix") || normalized.includes("eyedropper")) {
    articleId = "brushes";
  } else if (normalized.includes("text") || normalized.includes("bubble") || normalized.includes("lettering")) {
    articleId = "lettering";
  } else if (normalized.includes("layer")) {
    articleId = "layers";
  } else if (normalized.includes("dodge") || normalized.includes("liquify") || normalized.includes("filter") || normalized.includes("crop") || normalized.includes("transform")) {
    articleId = "filters";
  } else if (normalized.includes("character") || normalized.includes("poser") || normalized.includes("vrm")) {
    articleId = "character-3d";
  } else if (normalized.includes("bg3d") || normalized.includes("3d") || normalized.includes("scene")) {
    articleId = "background-3d";
  } else if (normalized.includes("export") || normalized.includes("publish")) {
    articleId = "export";
  } else if (normalized.includes("save") || normalized.includes("recovery")) {
    articleId = "save-recovery";
  }

  const baseHref = articleId ? manualArticleHref(articleId) : "/studio/manual";
  if (!returnPath) return baseHref;
  return buildReturnContextHref(baseHref, {
    returnTo: returnPath,
    intent: "manual-deep-link",
  });
}

export function manualPipelineWorkspaceHref(stage: ManualPipelineStage): string {
  return buildReturnContextHref(stage.primaryWorkspacePath, {
    returnTo: manualArticleHref(stage.primaryArticleId),
    intent: "manual-deep-link",
  });
}

export function manualSymptomArticleHref(symptom: ManualSymptomRoute): string {
  const base = manualArticleHref(symptom.articleId);
  return symptom.sectionAnchor ? `${base}#${symptom.sectionAnchor}` : base;
}

export type ManualPipelineCheckState = Readonly<Record<string, boolean>>;

export function loadManualPipelineChecklist(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !== "undefined" ? window.localStorage : null,
): ManualPipelineCheckState {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MANUAL_PIPELINE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const next: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === true) next[key] = true;
    }
    return next;
  } catch {
    return {};
  }
}

export function saveManualPipelineChecklist(
  state: ManualPipelineCheckState,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window !== "undefined" ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(MANUAL_PIPELINE_STORAGE_KEY, JSON.stringify(state));
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(MANUAL_PIPELINE_SYNC_EVENT));
    }
  } catch {
    // 저장소가 비활성화된 환경에서도 체크리스트 UI 자체는 메모리 상태로 계속 동작한다.
  }
}

/** 매뉴얼 탭과 스튜디오 에디터 탭 사이에서 5단계 점검 상태를 실시간 동기화한다. */
export function subscribeManualPipelineChecklist(onSync: (next: ManualPipelineCheckState) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handleStorage = (event: Event) => {
    if ("key" in event && (event as StorageEvent).key && (event as StorageEvent).key !== MANUAL_PIPELINE_STORAGE_KEY) {
      return;
    }
    onSync(loadManualPipelineChecklist());
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(MANUAL_PIPELINE_SYNC_EVENT, handleStorage);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(MANUAL_PIPELINE_SYNC_EVENT, handleStorage);
  };
}

/**
 * 직군별 실전 활용 가이드(5-Role Playbook) 및 완성 1컷 4겹 벗겨보기(X-Ray Peel) 정본 데이터.
 * 편집기·렌더러 모듈을 import하지 않는 순수 데이터 전용 모듈이며,
 * 사용자 노출 문구는 작가·독자 입장의 쉬운 한국어를 우선한다.
 */

export type ManualRoleId =
  | "solo-creator"
  | "storyboard-writer"
  | "ink-color-assistant"
  | "artist-3d-pose"
  | "pd-editor-lead";

export interface ManualRoleStep {
  readonly stepNumber: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
  readonly articleId: string;
}

export interface ManualRolePlaybook {
  readonly id: ManualRoleId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly primaryWorkspaceHref: string;
  readonly primaryWorkspaceKo: string;
  readonly primaryWorkspaceEn: string;
  readonly cliHint?: string;
  readonly steps: readonly [ManualRoleStep, ManualRoleStep, ManualRoleStep, ManualRoleStep];
}

export type XrayLayerId = "bg3d" | "ink" | "color" | "balloon";

export interface ManualXrayLayer {
  readonly id: XrayLayerId;
  readonly order: 1 | 2 | 3 | 4;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly shortKo: string;
  readonly shortEn: string;
  readonly articleId: string;
}

export interface ManualCompanionLink {
  readonly id: "integrations" | "devices" | "watch";
  readonly href: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
}

export const MANUAL_COMPANION_LINKS: readonly ManualCompanionLink[] = Object.freeze([
  {
    id: "integrations",
    href: "/integrations",
    titleKo: "MCP · CLI · 플러그인 연동",
    titleEn: "MCP, CLI & plugins",
    detailKo: "외부 AI 도구·스킬과 터미널 자동화 연결",
    detailEn: "Connect AI agents, skills, and CLI",
  },
  {
    id: "devices",
    href: "/devices",
    titleKo: "내 PC 남는 GPU · 보조 기기 연결",
    titleEn: "PC GPU & companion devices",
    detailKo: "구형 스마트폰 팔레트·발 페달·PC 성능 연결",
    detailEn: "Pair old phone remotes, pedals, and PC GPU",
  },
  {
    id: "watch",
    href: "/watch",
    titleKo: "스마트워치 컴패니언",
    titleEn: "Smartwatch companion",
    detailKo: "손목 크라운으로 브러시·줌 조절과 마감 알림",
    detailEn: "Crown brush/zoom control & deadline buzz",
  },
]);

export const MANUAL_ROLE_PLAYBOOKS: readonly ManualRolePlaybook[] = Object.freeze([
  {
    id: "solo-creator",
    labelKo: "1인 웹툰 작가",
    labelEn: "Solo Webtoon Creator",
    summaryKo: "아이디어부터 3D 배경·선화·연재처 맞춤 분할까지 혼자 끝내는 가장 빠른 순서예요.",
    summaryEn: "End-to-end solo route from idea and 3D set to ink and platform slicing.",
    primaryWorkspaceHref: "/create",
    primaryWorkspaceKo: "장르 프리셋으로 시작",
    primaryWorkspaceEn: "Start with genre preset",
    cliHint: "toonstudio slice ./episodes/ep01 --platform naver --dry-run",
    steps: [
      { stepNumber: "01", labelKo: "장르 프리셋·아이디어", labelEn: "Preset & idea", detailKo: "세로 원고 열고 루나 제안 참고하기", detailEn: "Open vertical canvas & Luna ideas", articleId: "getting-started" },
      { stepNumber: "02", labelKo: "3D 배경 구도 배치", labelEn: "3D set framing", detailKo: "카메라 눈높이 맞추고 배경 선 뽑기", detailEn: "Match horizon & extract lines", articleId: "background-3d" },
      { stepNumber: "03", labelKo: "G펜 선화·채색·식자", labelEn: "Ink, color & text", detailKo: "레이어 나누고 휴대폰 화면 가독성 확인", detailEn: "Split layers & check phone readability", articleId: "brushes" },
      { stepNumber: "04", labelKo: "연재처 분할·출고", labelEn: "Slice & publish", detailKo: "가로 폭·용량·상업 이용 권리 최종 확인", detailEn: "Verify width, size & commercial rights", articleId: "export" },
    ],
  },
  {
    id: "storyboard-writer",
    labelKo: "콘티·스토리 작가",
    labelEn: "Storyboard & Script Writer",
    summaryKo: "컷 호흡과 말풍선 배치를 빠르게 잡고 작화 팀에 초안을 넘기는 순서예요.",
    summaryEn: "Design panel pacing, balloon typography, and hand off clean drafts.",
    primaryWorkspaceHref: "/studio/comic",
    primaryWorkspaceKo: "웹툰 구성 공간 열기",
    primaryWorkspaceEn: "Open webtoon layout",
    steps: [
      { stepNumber: "01", labelKo: "한 화 컷 흐름 설계", labelEn: "Panel pacing", detailKo: "막대 인물과 컷 크기로 시선 흐름 잡기", detailEn: "Block beats and panel rhythm", articleId: "episode-flow" },
      { stepNumber: "02", labelKo: "말풍선·대사 확정", labelEn: "Balloons & type", detailKo: "세로 스크롤 읽기 순서와 여백 점검", detailEn: "Tune reading order & padding", articleId: "lettering" },
      { stepNumber: "03", labelKo: "연출·번역 초안 점검", labelEn: "Direction & script", detailKo: "루나로 장면 호흡과 대사 다듬기", detailEn: "Refine pacing with Luna drafts", articleId: "ai-director" },
      { stepNumber: "04", labelKo: "원본 저장·초안 전달", labelEn: "Save & handoff", detailKo: "인터넷이 끊겨도 내 기기에 안전하게 보관", detailEn: "Keep editable master saved locally", articleId: "save-recovery" },
    ],
  },
  {
    id: "ink-color-assistant",
    labelKo: "선화·채색 어시스턴트",
    labelEn: "Line Art & Color Assistant",
    summaryKo: "3D 배경에서 선만 뽑아 쓰고, 자주 쓰는 색과 소재를 고정해 빠르게 칠하는 순서예요.",
    summaryEn: "Extract 3D line art, pin frequent palettes, and color cleanly on split layers.",
    primaryWorkspaceHref: "/studio/brushes",
    primaryWorkspaceKo: "브러시 작업 공간 열기",
    primaryWorkspaceEn: "Open brush workspace",
    steps: [
      { stepNumber: "01", labelKo: "3D 선화·참조 수신", labelEn: "3D line extract", detailKo: "배경 선 굵기를 인물 주선에 맞추기", detailEn: "Balance BG lines with character ink", articleId: "background-3d" },
      { stepNumber: "02", labelKo: "선화·밑색 레이어 분리", labelEn: "Layer discipline", detailKo: "선화 잠금 후 틈 닫기 채우기 적용", detailEn: "Lock inks & close-gap bucket fill", articleId: "selection-fill" },
      { stepNumber: "03", labelKo: "팔레트·참 바 고정", labelEn: "Pin materials", detailKo: "자주 쓰는 스탬프와 스마트폰·워치 연결", detailEn: "Pin charms & phone/watch remotes", articleId: "assets" },
      { stepNumber: "04", labelKo: "빛 보정·원본 보존", labelEn: "Light & finish", detailKo: "원본을 지키며 약한 필터로 색감 통일", detailEn: "Apply gentle non-destructive FX", articleId: "filters" },
    ],
  },
  {
    id: "artist-3d-pose",
    labelKo: "3D 배경·포즈 아티스트",
    labelEn: "3D Set & Pose Artist",
    summaryKo: "블렌더·3D 생성 도구와 연결해 배경과 캐릭터 포즈 세트를 팀에 공유하는 순서예요.",
    summaryEn: "Bridge Blender and 3D generators, then share clean background & pose sets.",
    primaryWorkspaceHref: "/studio/bg3d",
    primaryWorkspaceKo: "3D 배경 스튜디오 열기",
    primaryWorkspaceEn: "Open 3D Background Studio",
    cliHint: "toonstudio mcp --client cursor --print-config",
    steps: [
      { stepNumber: "01", labelKo: "외부 3D 도구 연결", labelEn: "Connect 3D tools", detailKo: "연동 허브에서 블렌더·3D 도구 설정 복사", detailEn: "Copy Blender & 3D tool bridge config", articleId: "production-tools" },
      { stepNumber: "02", labelKo: "실제 크기·바닥 정렬", labelEn: "Real-world scale", detailKo: "줄자 스냅으로 가구·건물 높이 맞추기", detailEn: "Align furniture & buildings with tape snap", articleId: "background-3d" },
      { stepNumber: "03", labelKo: "캐릭터 포즈·표정 다듬기", labelEn: "Pose & expressions", detailKo: "손·옷 겹침과 헤어 흔들림 미리 확인", detailEn: "Check hand contact, clothes & hair", articleId: "character-3d" },
      { stepNumber: "04", labelKo: "출처 기록·세트 공유", labelEn: "Rights & share", detailKo: "이용 조건을 함께 적어 팀 라이브러리에 공유", detailEn: "Record license terms before sharing", articleId: "assets" },
    ],
  },
  {
    id: "pd-editor-lead",
    labelKo: "PD·편집자·스튜디오 팀장",
    labelEn: "PD, Editor & Studio Lead",
    summaryKo: "원고 검수, 상업 출고 권리 확인, 마감 일정을 한눈에 챙기는 순서예요.",
    summaryEn: "Review episode cuts, verify commercial clearance, and keep deadlines on track.",
    primaryWorkspaceHref: "/studio/publish",
    primaryWorkspaceKo: "발행·검수 화면 열기",
    primaryWorkspaceEn: "Open publishing & review",
    cliHint: "toonstudio rights-check . --json",
    steps: [
      { stepNumber: "01", labelKo: "회차 흐름·컷 검수", labelEn: "Cut review", detailKo: "휴대폰 화면 크기로 오타·잘림 먼저 확인", detailEn: "Check crops and typos at phone size", articleId: "episode-flow" },
      { stepNumber: "02", labelKo: "상업 출고 권리 확인", labelEn: "Commercial check", detailKo: "비상업·출처 미확인 소재 출고 전 차단", detailEn: "Block non-commercial assets pre-publish", articleId: "export" },
      { stepNumber: "03", labelKo: "워치·보조 기기 마감 알림", labelEn: "Deadline pacing", detailKo: "스마트워치 마감 타이머로 진행률 챙기기", detailEn: "Track deadlines with smartwatch timer", articleId: "workspace" },
      { stepNumber: "04", labelKo: "원본 백업·문제 점검", labelEn: "Backup & triage", detailKo: "편집 원본 보관과 환경 진단 자료 확보", detailEn: "Verify master backups & diagnostics", articleId: "troubleshooting" },
    ],
  },
]);

export const MANUAL_XRAY_LAYERS: readonly ManualXrayLayer[] = Object.freeze([
  {
    id: "bg3d",
    order: 1,
    labelKo: "1겹 · 3D 배경",
    labelEn: "Layer 1 · 3D Set",
    shortKo: "카메라 각도와 건물 원근을 3D로 먼저 고정해요.",
    shortEn: "Lock camera angle and building perspective in 3D first.",
    articleId: "background-3d",
  },
  {
    id: "ink",
    order: 2,
    labelKo: "2겹 · G펜 선화",
    labelEn: "Layer 2 · G-Pen Ink",
    shortKo: "배경 구도 위에 인물과 앞쪽 선화를 깔끔히 얹어요.",
    shortEn: "Draw crisp character ink right over the 3D guide.",
    articleId: "brushes",
  },
  {
    id: "color",
    order: 3,
    labelKo: "3겹 · 채색·빛",
    labelEn: "Layer 3 · Color & Light",
    shortKo: "선화와 나눈 레이어에 밑색과 노을 빛을 더해 분위기를 살려요.",
    shortEn: "Add flat colors and sunset light on separate layers.",
    articleId: "layers",
  },
  {
    id: "balloon",
    order: 4,
    labelKo: "4겹 · 말풍선·식자",
    labelEn: "Layer 4 · Balloons",
    shortKo: "휴대폰에서도 한눈에 읽히게 말풍선을 놓아 한 컷을 끝내요.",
    shortEn: "Place speech balloons readable on mobile to finish the panel.",
    articleId: "lettering",
  },
]);

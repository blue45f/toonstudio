import {
  Archive, BarChart3, BookOpen, Brush, Clapperboard, Cpu, FileText, FolderOpen, Images, ListChecks, Monitor, Network,
  Paintbrush, PencilLine, Plug, Settings, SlidersHorizontal, Smartphone, Trash2, UserRound, Watch,
} from "lucide-react";

import type { SiteNavigationItem } from "./site-navigation";

/** 검색 표면이 공유하는 보조 목적지. 원고나 프로젝트를 추정하지 않고 명시된 화면만 연다. */
export interface SiteToolDestination extends SiteNavigationItem {
  readonly groupId: string;
  readonly keywords: readonly string[];
}

function tool(
  groupId: string,
  href: string,
  icon: SiteNavigationItem["icon"],
  ko: string,
  en: string,
  descriptionKo: string,
  descriptionEn: string,
  keywords: readonly string[],
): SiteToolDestination {
  return {
    id: `tool-${href.replace(/\W+/gu, "-")}`, href, icon, groupId, keywords, exact: true,
    label: { ko, en }, description: { ko: descriptionKo, en: descriptionEn },
    kind: groupId === "personal" ? "personal" : groupId === "create" ? "creation" : "reference",
    tier: "directory", audience: href === "/settings/ai" ? "signed-in" : "public",
  };
}

export const SITE_TOOL_DESTINATIONS: readonly SiteToolDestination[] = [
  tool("discover", "/read/spatial", BookOpen, "공간 웹툰 감상", "Read spatial webtoons",
    "장면 사이를 이동하며 웹툰 감상하기", "Read webtoons by moving between scenes",
    ["공간 뷰어", "spatial reader"]),
  tool("create", "/studio/stories", PencilLine, "글쓰기", "Write",
    "이야기와 웹소설 본문 쓰기", "Write stories and web novels",
    ["소설 쓰기", "소설", "웹소설", "원고 쓰기", "집필", "이야기 쓰기", "novel", "writing"]),
  tool("create", "/home?scope=personal&panel=episode-script", FileText, "여러 화 미리 짜기", "Plan several episodes",
    "작품을 고르고 다음 화 초안과 회차별 대본, 목표 컷 수 편집하기", "Choose a work to draft episodes and edit each script and panel target",
    ["내 대본", "다음 화 초안", "다음 화 초안 만들기", "다음 회차 초안", "회차별 대본", "3화 미리 짜기", "5화 미리 짜기",
      "회차별 전개", "목표 컷 수", "컷 수 조절", "draft next episode", "episode scripts", "panel count"]),
  tool("create", "/studio/brushes", Brush, "브러시 고르기", "Choose a brush",
    "획을 비교하고 펜과 붓 선택하기", "Compare strokes and select a pen or brush",
    ["브러시", "브러쉬", "브러쉬 선택", "붓", "펜 선택", "G펜", "brush", "brushes"]),
  tool("create", "/studio/animation", Clapperboard, "애니메이션", "Animation",
    "타임라인에서 프레임을 편집하고 재생하기", "Edit and play frames on the timeline",
    ["애니", "움직이기", "타임라인", "움짤", "키프레임", "timeline", "keyframe"]),
  tool("stage3d", "/studio/character", UserRound, "캐릭터 시트", "Character sheets",
    "인물의 얼굴과 옷차림, 각도를 보며 그리기", "Draw with a model as reference",
    ["캐릭터 보기", "캐릭터 그리기", "인체 자료", "모델 보기", "reference model"]),
  tool("create", "/studio/story-tools", PencilLine, "집필 도구", "Writing tools",
    "줄거리와 대본을 쓰고 장면별로 콘티를 준비하기", "Write a script and plan the storyboard scene by scene",
    ["기획", "콘티", "콘티 쓰기", "글 콘티", "각본", "대사", "storyboard", "screenplay"]),
  tool("create", "/studio/import", FolderOpen, "원고 가져오기", "Import manuscript",
    "PSD와 클립스튜디오 파일을 레이어와 함께 열기", "Open PSD and Clip Studio files with their layers",
    ["파일 열기", "파일 가져오기", "불러오기", "포토샵", "클튜", "psd", "clip", "import"]),
  tool("create", "/studio/assets/brushes/new", Paintbrush, "브러시 만들기", "Make a brush",
    "필압과 질감, 간격을 정하고 시험하기", "Set pressure, texture and spacing, then try a stroke",
    ["브러쉬", "붓", "펜선", "톤 깎기", "brush lab", "wgsl"]),
  tool("grow", "/market/fit", SlidersHorizontal, "원고 위 소재 시험", "Try assets on a page",
    "받기 전에 브러시와 배경을 원고에 얹어 보기", "Try brushes and backgrounds on your page before downloading",
    ["소재 테스트", "호환성", "라이선스", "fit lab"]),
  tool("personal", "/settings/ai", Settings, "내 AI 키 · 클라우드 연동", "AI keys and cloud connection",
    "내 AI 키와 백업 저장소 관리", "Manage your AI keys and backup storage",
    ["API 키", "설정", "클라우드", "백업", "byok"]),
  tool("grow", "/integrations", Plug, "외부 도구 연결", "Connect other tools",
    "AI 도우미(MCP)·명령줄(CLI)·내 PC의 AI(Ollama)와 원고 주고받기", "Work with AI assistants (MCP), the command line (CLI) and on-device AI (Ollama)",
    ["스킬", "skill", "플러그인", "plugin", "로컬", "gpu", "npx", "blender", "tripo", "meshy", "연동"]),
  tool("create", "/devices", Smartphone, "보조 기기 연결", "Companion devices",
    "발판 페달·게임패드·MIDI 단추를 편집기 동작에 잇기", "Connect pedal, gamepad and MIDI buttons to editor actions",
    ["보조기기", "기기 허브", "풋페달", "매크로 패드", "조이콘", "컨트롤러", "왼손", "단축키", "타블렛"]),
  tool("create", "/watch", Watch, "손목 타이머와 메모", "Wrist timer and notes",
    "작은 화면에서 25분 타이머를 쓰고 완성한 컷과 짧은 메모 적기", "Run a 25-minute timer, count finished cuts and jot notes on a tiny screen",
    ["스마트워치", "smartwatch", "애플워치", "갤럭시워치", "wearable"]),
  tool("personal", "/studio?view=archived", Archive, "내 작업 보관함", "Archived work",
    "보관해 둔 작품을 다시 꺼내기", "Restore works you archived", ["archive", "보관"]),
  tool("personal", "/studio?view=trash", Trash2, "내 작업 휴지통", "Work trash",
    "지운 작품을 되살리거나 비우기", "Restore or empty deleted works", ["trash", "delete", "삭제"]),
  tool("create", "/studio/generate", Images, "생성형 제작", "Generative creation",
    "이미지·영상 생성 실험 도구", "Image and video generation tools", ["generate", "ai"]),
  tool("create", "/studio/ai-lab", Cpu, "외부 AI 연결", "External AI runtime",
    "내 PC나 외부 AI 실행기 연결", "Connect a local or external AI runtime", ["AI Runtime", "ai lab", "AI 실험실"]),
  tool("create", "/studio/character-convert", UserRound, "캐릭터 변환", "Character conversion",
    "캐릭터를 2D와 3D 사이로 옮기기", "Move a character between 2D and 3D", ["character", "convert", "2D", "3D"]),
  tool("grow", "/studio/ecosystem", Network, "제작 생태계", "Creator ecosystem",
    "확장 도구(SDK)와 요금·IP 계약 기록", "Extension SDK, billing and IP contract records", ["ecosystem", "sdk", "확장"]),
  tool("grow", "/studio/growth-ip", BarChart3, "작가 성장·IP 확장", "Creator growth & IP",
    "작가 성장과 작품 IP 확장 준비", "Plan creator growth and IP expansion", ["growth", "ip"]),
  tool("personal", "/studio/environment", Monitor, "사용 환경 안내", "Environment guide",
    "지금 쓰는 브라우저에서 되는 기능 확인", "See which features this browser can run", ["environment", "환경", "브라우저"]),
  tool("personal", "/studio/jobs", ListChecks, "처리 중 작업", "Production jobs",
    "오래 걸리는 작업의 진행 상황", "Progress of long-running jobs", ["jobs", "queue", "대기열"]),
  tool("create", "/studio/pdf-workbench", FileText, "PDF 워크벤치", "PDF workbench",
    "PDF 파일을 열어 다루는 작업대", "Open and work with PDF files", ["pdf"]),
];

/** 같은 도착지에 별도 항목을 만들지 않고 사용자가 부르는 작업명만 보탠다. */
const TASK_NAMES: Readonly<Record<string, readonly string[]>> = {
  "/create": ["새 작품", "새 프로젝트", "바로 그리기", "시작하기", "new work"],
  "/home": ["내 홈", "내 작업 홈", "이전 원고", "이어서 작업", "원고 이어하기", "my home", "resume manuscript"],
  "/studio": ["이어하기", "이어서 그리기", "내 프로젝트", "최근 작업", "resume"],
  "/studio/comic": ["말풍선", "말풍선 넣기", "말풍선 추가", "식자", "컷 분할", "드로잉", "펜", "선화", "원근", "자", "벡터", "지우개", "손떨림 보정", "speech bubble", "lettering"],
  "/calendar": ["독자용", "요일별 웹툰", "오늘 읽을 웹툰", "연재표", "new releases"],
  "/publish": ["연재 센터", "게시 정보", "게시 준비 파일", "피드", "json", "metadata"],
  "/studio/growth": ["독자 반응", "조회", "썸네일", "표지 비교", "reader response"],
  "/studio/publish": ["원고 내보내기", "회차 게시", "세로 조각", "세로 분할", "내보내기", "검수하기", "게시", "출고", "다운로드", "png", "psd", "export", "slice"],
  "/production#review-inbox": ["받은 검토", "승인 요청", "승인함", "review inbox", "approvals"],
  "/team/people": ["팀원 관리", "멤버 초대", "팀원 초대하기", "권한 설정", "invite members"],
  "/studio/versions": ["버전", "복원", "되돌리기", "저장 기록", "restore"],
  "/studio/poser": ["자세", "포즈 잡기", "자세 잡기", "pose"],
  "/studio/bg3d": ["배경 그리기", "배경 만들기", "교실", "3D 배경", "선화 추출", "카메라", "소실점", "blender", "glb"],
  "/studio/assets/characters/new": ["셰이퍼", "쉐이퍼", "포즈", "등신대", "얼굴", "체형", "vrm"],
  "/production": ["제작 관리", "회차 마감", "마감", "마감일", "일정", "연재 일정", "작품 운영", "연재 운영", "팀 검수", "수정 요청", "담당자", "다음 화", "계약", "공정", "비축분", "production", "deadline", "release schedule", "team review", "협업", "팀원 초대", "역할", "권한", "공동 작업", "핀", "댓글", "검수", "승인", "수정", "이력", "복원", "invite"],
  "/market": ["소재 마켓", "브러시", "스크린톤", "상업용", "무료", "no-ai"],
  "/my": ["내 공간", "서재", "정산", "알림", "최근 작업"],
  "/settings": ["환경설정", "테마", "단축키", "백업", "언어"],
  "/about/technology": ["기술 문서", "인프라", "서버", "분산", "클라우드플레어", "infrastructure", "벤치마크", "benchmark"],
};

export function siteTaskNames(href: string): readonly string[] {
  return TASK_NAMES[href] ?? [];
}

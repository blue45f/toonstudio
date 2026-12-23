import {
  Accessibility,
  BookMarked,
  BookOpen,
  Briefcase,
  FlaskConical,
  GraduationCap,
  History,
  LibraryBig,
  PenTool,
  Presentation,
  Route,
  School,
  ScrollText,
  Shapes,
  Telescope,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

type LearnNavLabel = ReturnType<typeof defineBilingualText>;

export interface LearnNavItemSpec {
  readonly id: string;
  readonly path: string;
  readonly icon: LucideIcon;
  readonly label: LearnNavLabel;
}

export type LearnNavDomain = "collab" | "draw" | "market";

export interface LearnNavGroupSpec {
  readonly id: string;
  readonly domain: LearnNavDomain;
  readonly label: LearnNavLabel;
  readonly items: readonly LearnNavItemSpec[];
}

/**
 * 학습 섹션 목적지 — 단일 지도(SITE_NAVIGATION_GROUPS)의 "배우기" 구간 아래 목적지들이다.
 * 이름은 다른 표면이 이미 쓰는 정본과 맞춘다: 클래스룸(사이트 헤더), 교육 안내·Studio 실습 과정
 * (사이트 디렉터리), 리서치 데스크(사이트 헤더). 목적지는 기존 학습 내비가 보존하던
 * 13곳에 제작 레시피를 더한 14곳이다 — 레시피는 /learn 아래에 살면서도 LearnPage 밖
 * 라우트로 렌더링돼 학습 영역에서 유일하게 섹션 내비가 없는 화면이었다(웨이브 5 재채점
 * §7-2). 2026-10-07 셸 편입과 함께 목적지로 등록해 발견 동선과 현재 위치 표시를 맞춘다.
 * 계약서 검토 체크리스트(/learn/contract-checklist)와 2026-10-16의 "접근성 있는 웹툰 만들기"
 * (/learn/accessibility)가 더해져 16곳이다. 접근성 화면은 자체 히어로를 갖되 학습 진행과 무관해
 * REFERENCE_PATHS(진행 스트립 대상)에는 넣지 않는다.
 */
export const LEARN_NAV_GROUPS: readonly LearnNavGroupSpec[] = [
  {
    id: "learn",
    domain: "collab",
    label: defineBilingualText("learnPageNavGroup", "learn", "배우기", "Learn"),
    items: [
      { id: "home", path: "/learn", icon: BookOpen, label: defineBilingualText("learnPageNav", "home", "학습 홈", "Learn home") },
      { id: "resources", path: "/learn/resources", icon: LibraryBig, label: defineBilingualText("learnPageNav", "resources", "강좌·자료", "Courses & resources") },
      { id: "classroom", path: "/learn/classroom", icon: GraduationCap, label: defineBilingualText("learnPageNav", "classroom", "클래스룸(교육기관)", "Classroom (for schools)") },
      { id: "classes", path: "/learn/classes", icon: Presentation, label: defineBilingualText("learnPageNav", "classes", "클래스(수강)", "Classes (enroll)") },
      { id: "paths", path: "/learn#learning-paths", icon: Route, label: defineBilingualText("learnPageNav", "paths", "학습 경로", "Learning paths") },
    ],
  },
  {
    id: "practice",
    domain: "draw",
    label: defineBilingualText("learnPageNavGroup", "practice", "실습·참고", "Practice & references"),
    items: [
      { id: "direction", path: "/learn/direction", icon: Presentation, label: defineBilingualText("learnPageNav", "direction", "연출 실습", "Direction practice") },
      { id: "trace", path: "/learn/trace", icon: PenTool, label: defineBilingualText("learnPageNav", "trace", "따라 그리기", "Trace practice") },
      { id: "recipes", path: "/learn/recipes", icon: FlaskConical, label: defineBilingualText("learnPageNav", "recipes", "제작 레시피", "Recipes") },
      { id: "studio", path: "/learn/studio", icon: Shapes, label: defineBilingualText("learnPageNav", "studio", "Studio 실습 과정", "Studio practice") },
      { id: "glossary", path: "/learn/glossary", icon: BookMarked, label: defineBilingualText("learnPageNav", "glossary", "용어 사전", "Glossary") },
      { id: "process", path: "/learn/process", icon: Workflow, label: defineBilingualText("learnPageNav", "process", "웹툰 제작 과정", "Webtoon production process") },
      { id: "careers", path: "/learn/careers", icon: Briefcase, label: defineBilingualText("learnPageNav", "careers", "진로·직무 안내", "Careers & roles") },
      { id: "contract", path: "/learn/contract-checklist", icon: ScrollText, label: defineBilingualText("learnPageNav", "contract", "계약서 검토", "Contract checklist") },
      { id: "education", path: "/learn/education", icon: School, label: defineBilingualText("learnPageNav", "education", "교육 안내", "Education") },
      { id: "accessibility", path: "/learn/accessibility", icon: Accessibility, label: defineBilingualText("learnPageNav", "accessibility", "접근성 있는 웹툰 만들기", "Accessible webtoons") },
    ],
  },
  {
    id: "personal",
    domain: "market",
    label: defineBilingualText("learnPageNavGroup", "personal", "내 학습", "My learning"),
    items: [
      { id: "records", path: "/learn/records", icon: History, label: defineBilingualText("learnPageNav", "records", "내 학습 기록", "My records") },
      // 배운 뒤 장면에 필요한 자료를 찾는 다음 단계 — 학습 → 리서치 → 제작 동선의 가운데 고리.
      { id: "research", path: "/research", icon: Telescope, label: defineBilingualText("learnPageNav", "research", "리서치 데스크", "Research desk") },
    ],
  },
];

export const LEARN_PROGRESS_LABELS = {
  label: defineBilingualText("learnProgressStrip", "label", "내 학습 진행", "My learning progress"),
  done: defineBilingualText("learnProgressStrip", "done", "레슨 완료", "lessons completed"),
  records: defineBilingualText("learnProgressStrip", "records", "내 학습 기록", "My records"),
} as const;

/**
 * 목적지 하나만 현재로 표시한다. 학습 홈은 정확히 일치할 때와 강좌 한 편에서,
 * 학습 경로는 경로 상세(/learn/paths/*)와 홈의 앵커(#learning-paths)에서 현재다.
 */
export function isCurrentLearnNav(path: string, pathname: string, hash: string): boolean {
  const here = trimTrailingSlashes(pathname) || "/";
  if (path === "/learn#learning-paths") return here.startsWith("/learn/paths/") || (here === "/learn" && hash === "#learning-paths");
  if (path === "/learn") return (here === "/learn" && hash !== "#learning-paths") || here.startsWith("/learn/lessons/");
  return here === path || here.startsWith(`${path}/`);
}

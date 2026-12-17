import {
  BookOpen,
  Database,
  FileWarning,
  Layers,
  Map as MapIcon,
  ShieldCheck,
  Store,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import type { HelpSearchFields } from "../help-search";

type Bilingual = readonly [ko: string, en: string];

export interface HelpTopic {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly href: string;
  readonly title: Bilingual;
  readonly description: Bilingual;
  readonly keywords: Bilingual;
}

export const TOPICS: readonly HelpTopic[] = [
  {
    id: "start",
    icon: BookOpen,
    href: "/studio/new",
    title: ["처음 시작하기", "Getting started"],
    description: ["무엇을 만들지 고르고 첫 작업을 바로 시작해요.", "Choose what to make and begin your first task quickly."],
    keywords: ["시작 만들기 프로젝트 새 작품", "start create project new work"],
  },
  {
    id: "studio",
    icon: Layers,
    href: "/studio/manual",
    title: ["Studio 사용법", "Using Studio"],
    description: ["캔버스, 레이어, 브러시, 말풍선, 3D, 내보내기를 찾아봐요.", "Learn canvas, layers, brushes, balloons, 3D and export."],
    keywords: ["스튜디오 캔버스 레이어 브러시 말풍선 3d 내보내기", "studio canvas layers brushes balloons 3d export"],
  },
  {
    id: "projects",
    icon: FileWarning,
    href: "/studio",
    title: ["프로젝트, 저장, 복구", "Projects, save & recovery"],
    description: ["최근 프로젝트, 로컬 초안, 버전, 백업과 복구 경로를 확인해요.", "Find recent projects, local drafts, versions, backup and recovery."],
    keywords: ["프로젝트 저장 동기화 복구 백업 오프라인", "project save sync recovery backup offline"],
  },
  {
    id: "market",
    icon: Store,
    href: "/market",
    title: ["소재와 사용권", "Assets & licenses"],
    description: ["소재의 호환성, 라이선스, 설치와 배포 방법을 확인해요.", "Understand compatibility, licenses, installation and distribution."],
    keywords: ["에셋 마켓 라이선스 사용권 설치 배포", "assets market license install publish"],
  },
  {
    id: "account",
    icon: UserRound,
    href: "/settings",
    title: ["계정과 내 데이터", "Account & data"],
    description: ["언어, 기록, 서재 데이터, 가져오기와 내보내기, 계정 설정을 관리해요.", "Manage language, history, library data, import/export and account."],
    keywords: ["계정 설정 데이터 서재 가져오기 내보내기 로그인", "account settings data library import export sign in"],
  },
  {
    id: "data",
    icon: Database,
    href: "/about/data",
    title: ["작품 데이터와 출처", "Story data & sources"],
    description: ["랭킹과 통계, 추정값이 어디에서 왔는지 확인해요.", "See where rankings, statistics and estimates come from."],
    keywords: ["데이터 출처 랭킹 통계 추정값", "data sources ranking stats estimated"],
  },
  {
    id: "rights",
    icon: ShieldCheck,
    href: "/copyright",
    title: ["저작권과 신고", "Copyright & reporting"],
    description: ["콘텐츠 권리, 공개 데이터 정책, 신고와 문의 경로를 확인해요.", "Review content rights, public-data policy, reports and contacts."],
    keywords: ["저작권 권리 신고 정책 개인정보", "copyright rights report policy privacy"],
  },
  {
    id: "sitemap",
    icon: MapIcon,
    href: "/sitemap",
    title: ["전체 기능 찾기", "Find every feature"],
    description: ["메뉴에서 못 찾은 화면을 목적별 사이트맵에서 찾아요.", "Find any screen in the purpose-based site directory."],
    keywords: ["사이트맵 메뉴 전체 기능 페이지 찾기", "sitemap menu all features pages find"],
  },
];

export interface HelpQuestion {
  readonly question: Bilingual;
  readonly answer: Bilingual;
  readonly href: string;
  readonly link: Bilingual;
  readonly keywords: Bilingual;
}

export const QUESTIONS: readonly HelpQuestion[] = [
  {
    question: ["웹툰 작업은 어디서 시작하나요?", "Where do I start a webtoon?"],
    answer: [
      "새로 만들기에서 만들고 싶은 작업을 고르세요. 도구가 낯설다면 Studio 사용법에서 캔버스, 레이어, 브러시, 말풍선 순서로 살펴볼 수 있어요.",
      "Choose what to make from Create. If the tools are new to you, the Studio manual walks through the canvas, layers, brushes and speech balloons.",
    ],
    href: "/studio/new",
    link: ["첫 작업 시작", "Start your first work"],
    keywords: ["시작 새 작품 만들기 처음", "start new work create first"],
  },
  {
    question: ["로컬 저장과 백업은 어떻게 다른가요?", "How does local saving differ from a backup?"],
    answer: [
      "로컬 작업은 지금 쓰는 기기와 브라우저에 저장돼요. 브라우저 데이터를 지우거나 기기를 바꾸기 전에 중요한 작업은 파일로 내보내 보관하세요. 로컬 복구가 클라우드 백업을 대신하지는 않아요.",
      "Local work is stored in your current browser and device. Export important work before clearing browser data or moving to another device. Local recovery does not replace a cloud backup.",
    ],
    href: "/studio/manual",
    link: ["저장·내보내기 안내", "Saving and export guide"],
    keywords: ["저장 백업 복구 내보내기 오프라인 사라짐", "save backup recovery export offline lost"],
  },
  {
    question: ["마켓 리소스를 작품에 사용해도 되나요?", "Can I use marketplace resources in my work?"],
    answer: [
      "소재마다 라이선스와 출처, 상업 이용과 수정, 재배포 조건을 먼저 확인하세요. 같은 마켓 안에서도 사용 조건은 소재마다 다를 수 있어요.",
      "Check each resource's license, source and terms for commercial use, modification and redistribution. Conditions can differ between resources.",
    ],
    href: "/market",
    link: ["리소스와 사용 조건 확인", "Explore resources and terms"],
    keywords: ["에셋 마켓 라이선스 사용권 상업 이용", "assets market license commercial use"],
  },
  {
    question: ["요금은 언제부터 받나요?", "When does pricing start?"],
    answer: [
      "베타 기간에는 결제를 받지 않아요. 정식 요금은 사업계획서 기준으로 2027년 6월부터 과금을 시작할 예정이에요. 개인 월 9,900원, 팀 5석 29,000원, 팀 15석 79,000원, 제작사 990,000원이며 모두 부가세 별도예요.",
      "We don't take payments during the beta. Regular billing is planned from June 2027 per the business plan: Personal KRW 9,900/mo, Team 5 seats KRW 29,000, Team 15 seats KRW 79,000, Studio KRW 990,000, all excluding VAT.",
    ],
    href: "/pricing",
    link: ["정식 요금 확인", "See regular pricing"],
    keywords: ["요금 가격 결제 과금 크레딧 멤버십 무료 베타", "pricing price billing credits membership free beta"],
  },
  {
    question: ["로그인이 안 되면 어떻게 하나요?", "What if I can't sign in?"],
    answer: [
      "로그인하지 않아도 작품 탐색과 이 기기에서의 로컬 편집은 바로 쓸 수 있어요. 로그인 창에서 연결 오류가 나면 서비스 상태를 먼저 확인하고, 계속되면 이용 문의로 알려 주세요.",
      "Browsing and local editing on this device work without signing in. If the sign-in window shows a connection error, check the service status first and contact support if it continues.",
    ],
    href: "/status",
    link: ["서비스 상태 확인", "Check service status"],
    keywords: ["로그인 계정 가입 비밀번호 인증", "sign in login account signup password"],
  },
];

export const topicFields = (topic: HelpTopic): HelpSearchFields => ({
  primary: topic.title,
  secondary: [...topic.description, ...topic.keywords],
});

export const questionFields = (entry: HelpQuestion): HelpSearchFields => ({
  primary: entry.question,
  secondary: [...entry.answer, ...entry.keywords],
});

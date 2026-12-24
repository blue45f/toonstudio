/**
 * 식자·말풍선·SFX·다국어 현지화 서비스 8종(외부 7종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 문서·기능 확인 기준의 상대 평가 지수(0~5)이며, CSP·Photoshop·InDesign 등 전문 툴의 고유 강점을 그대로 반영한다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const LETTERING_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "clip-studio-lettering",
    name: "Clip Studio Paint",
    shortName: "CSP",
    categoryId: "comic-specialist",
    roleBadge: { ko: "만화 말풍선·스토리 에디터 표준", en: "Comic Balloon & Story Editor Standard" },
    summary: {
      ko: "벡터 말풍선·자동 꼬리 결합·다페이지 스토리 에디터(EX)·일본어/한국어 세로쓰기와 루비를 갖춘 만화 식자 표준 앱입니다.",
      en: "Industry-standard comic lettering suite with vector balloons, tail merging, EX multi-page story editor, vertical text and ruby.",
    },
    strengths: {
      ko: "말풍선 자동 결합, EX 스토리 에디터 대사 일괄 편집, 방대한 만화 식자 에셋과 세로쓰기·루비 완성도가 매우 높습니다.",
      en: "Best-in-class balloon merging, EX batch dialogue editing, vertical/ruby typography and deep comic asset support.",
    },
    limits: {
      ko: "다국어 현지화 시 언어별 말풍선 자동 리플로·오버플로 QA 게이트나 폰트 상업 라이선스 BOM 자동 차단은 별도 공정이 필요합니다.",
      en: "Multilingual auto-reflow, overflow QA gates and automated font license BOM checks require external workflows.",
    },
    bestPairing: {
      ko: "한·일 만화 및 웹툰 본편 식자와 대사 수정의 주력 데스크톱/아이패드 워크벤치",
      en: "Primary desktop/iPad lettering workbench for Korean and Japanese comics",
    },
    pricing: { ko: "영구 라이선스(PC) 또는 월/연간 플랜", en: "Perpetual PC or monthly/annual plans" },
    platform: { ko: "Windows · macOS · iPad · Android", en: "Windows · macOS · iPad · Android" },
    officialUrl: "https://www.clipstudio.net",
    scores: {
      "balloon-vector": 5, "korean-cjk-typeset": 5, "sfx-distortion": 4, "story-batch-editor": 5,
      "multilingual-reflow": 2, "font-license-safety": 2, "mobile-legibility": 3, "non-destructive-flow": 4,
    },
  },
  {
    id: "photoshop-type",
    name: "Adobe Photoshop",
    shortName: "Photoshop",
    categoryId: "pro-design",
    roleBadge: { ko: "효과음(SFX)·레이어 스타일 표준", en: "SFX & Layer-Style Standard" },
    summary: {
      ko: "정교한 커닝·OpenType 제어, 비파괴 레이어 스타일·워프·스마트 오브젝트로 대형 스튜디오 식자와 화려한 SFX의 기준 도구입니다.",
      en: "Studio standard for expressive SFX typography, non-destructive layer styles, envelope warps and OpenType precision.",
    },
    strengths: {
      ko: "외곽선·그라데이션·드롭섀도·메시 워프를 조합한 타이틀 로고·효과음(SFX) 표현력과 출판사 PSD 호환성이 독자적입니다.",
      en: "Unrivaled multi-stroke SFX styling, mesh warp controls and universal publisher PSD interchange.",
    },
    limits: {
      ko: "전용 말풍선 꼬리 벡터 도구, 회차 전체 대사 일괄 편집기, 다국어 말풍선 자동 리플로는 기본 내장돼 있지 않습니다.",
      en: "No dedicated balloon-tail vector tool, batch episode script editor or automated multilingual bubble reflow.",
    },
    bestPairing: {
      ko: "타이틀 로고·강렬한 액션 효과음(SFX)·최종 출판사 납품 PSD 식자 마감",
      en: "Title logos, heavy action SFX lettering and publisher-ready PSD finishing",
    },
    pricing: { ko: "Creative Cloud 월 구독", en: "Adobe Creative Cloud subscription" },
    platform: { ko: "Windows · macOS · iPad", en: "Windows · macOS · iPad" },
    officialUrl: "https://www.adobe.com/products/photoshop.html",
    scores: {
      "balloon-vector": 2, "korean-cjk-typeset": 4, "sfx-distortion": 5, "story-batch-editor": 2,
      "multilingual-reflow": 2, "font-license-safety": 3, "mobile-legibility": 3, "non-destructive-flow": 4,
    },
  },
  {
    id: "indesign-typeset",
    name: "Adobe InDesign",
    shortName: "InDesign",
    categoryId: "pro-design",
    roleBadge: { ko: "출판 조판·금칙·스타일 시트 표준", en: "Print Typesetting & Kinsoku Standard" },
    summary: {
      ko: "단락·문자 스타일 시트, 정교한 한중일 금칙처리(Kinsoku)·합성 글꼴, 다국어 레이어 판본 관리의 출판 업계 표준 도구입니다.",
      en: "Publishing benchmark for paragraph/character style sheets, CJK Kinsoku line-break rules, composite fonts and print editions.",
    },
    strengths: {
      ko: "단행본·해외 번역판 수백 페이지의 폰트·행간·금칙 규칙을 스타일 시트 한 번으로 통제하고 프리플라이트 검사까지 제공합니다.",
      en: "Controls hundreds of translated print pages via strict style sheets, CJK Kinsoku rules and built-in preflight.",
    },
    limits: {
      ko: "세로 스크롤 웹툰 드로잉·손글씨 SFX나 실시간 말풍선 모양 생성 같은 작화 연계 작업에는 맞지 않습니다.",
      en: "Built for print layouts rather than live webtoon drawing, hand-lettered SFX or parametric balloons.",
    },
    bestPairing: {
      ko: "단행본 출간·글로벌 번역 단행본 조판과 대량 텍스트 스타일 통제",
      en: "Collected print volumes and multi-language paperback typesetting",
    },
    pricing: { ko: "Creative Cloud 월 구독", en: "Adobe Creative Cloud subscription" },
    platform: { ko: "Windows · macOS", en: "Windows · macOS" },
    officialUrl: "https://www.adobe.com/products/indesign.html",
    scores: {
      "balloon-vector": 1, "korean-cjk-typeset": 5, "sfx-distortion": 2, "story-batch-editor": 4,
      "multilingual-reflow": 4, "font-license-safety": 4, "mobile-legibility": 3, "non-destructive-flow": 3,
    },
  },
  {
    id: "canva-layout",
    name: "Canva",
    shortName: "Canva",
    categoryId: "lightweight-web",
    roleBadge: { ko: "빠른 템플릿·다국어 카드 레이아웃", en: "Fast Templates & Quick Translate" },
    summary: {
      ko: "브라우저에서 풍부한 폰트·텍스트 효과·자동 번역 기능으로 썸네일·프로모션·가벼운 카드형 컷툰을 빠르게 조판하는 도구입니다.",
      en: "Accessible browser design platform offering curated fonts, quick text effects and one-click translation for promos and short strips.",
    },
    strengths: {
      ko: "설치 없이 누구나 즉시 폰트 조합과 간단한 다국어 변환, 홍보 배너·표지 타이포그래피를 빠르게 만들 수 있습니다.",
      en: "Instant browser access, fast typography templates and quick translation for thumbnails and promo cards.",
    },
    limits: {
      ko: "만화 말풍선 불리언 합치기, 한중일 금칙/세로쓰기, 원고 레이어 보존 PSD 왕복은 전문 식자 기준에 못 미칩니다.",
      en: "Lacks comic balloon boolean tools, CJK vertical/Kinsoku rules and layered webtoon PSD round-trips.",
    },
    bestPairing: {
      ko: "연재 썸네일·공지 배너·SNS 홍보 카드의 빠른 타이포그래피 제작",
      en: "Episode thumbnails, announcement banners and social promo cards",
    },
    pricing: { ko: "무료 + Pro/Teams 구독", en: "Free + Pro/Teams subscription" },
    platform: { ko: "웹 · 데스크톱 · 모바일", en: "Web · Desktop · Mobile" },
    officialUrl: "https://www.canva.com",
    scores: {
      "balloon-vector": 2, "korean-cjk-typeset": 2, "sfx-distortion": 2, "story-batch-editor": 2,
      "multilingual-reflow": 3, "font-license-safety": 3, "mobile-legibility": 3, "non-destructive-flow": 2,
    },
  },
  {
    id: "affinity-designer",
    name: "Affinity Designer",
    shortName: "Affinity",
    categoryId: "pro-design",
    roleBadge: { ko: "정밀 벡터 패스 텍스트·영구 라이선스", en: "Precision Vector Type & Warp" },
    summary: {
      ko: "구독 부담 없이 벡터 곡선 텍스트, 비파괴 벡터 워프, 아트워크와 타이포그래피 결합을 부드럽게 처리하는 벡터 디자인 앱입니다.",
      en: "Subscription-free vector studio featuring crisp path text, live vector warps and responsive artboard typography.",
    },
    strengths: {
      ko: "벡터 패스 위 텍스트, 비파괴 워프 그룹으로 SFX 로고·말풍선 외곽선을 선명하게 편집하며 비용 구조가 가볍습니다.",
      en: "Sharp vector path typography, live warp groups for SFX and predictable non-subscription ownership.",
    },
    limits: {
      ko: "한국어·일본어 세로쓰기(Tategaki)와 만화 전용 말풍선·대사 일괄 편집·현지화 QA 기능은 제한적입니다.",
      en: "Limited native vertical CJK typesetting, no comic story editor and no multilingual balloon QA.",
    },
    bestPairing: {
      ko: "영문·벡터 로고·선명한 SFX 그래픽과 인쇄용 벡터 타이포그래피",
      en: "Crisp vector SFX logos, badges and Latin-script comic lettering",
    },
    pricing: { ko: "1회 구매 / 유니버설 라이선스", en: "One-time purchase / Universal license" },
    platform: { ko: "Windows · macOS · iPad", en: "Windows · macOS · iPad" },
    officialUrl: "https://affinity.serif.com/designer/",
    scores: {
      "balloon-vector": 3, "korean-cjk-typeset": 2, "sfx-distortion": 4, "story-batch-editor": 2,
      "multilingual-reflow": 1, "font-license-safety": 2, "mobile-legibility": 2, "non-destructive-flow": 4,
    },
  },
  {
    id: "medibang-paint",
    name: "MediBang Paint",
    shortName: "MediBang",
    categoryId: "comic-specialist",
    roleBadge: { ko: "무료 만화 클라우드 폰트·입문 식자", en: "Free Cloud Comic Fonts" },
    summary: {
      ko: "입문·인디 만화가를 위해 무료 클라우드 만화 폰트, 기본 컷 분할, 간단한 말풍선과 세로쓰기를 제공하는 경량 페인팅 앱입니다.",
      en: "Accessible manga drawing app providing bundled cloud comic fonts, basic frame splits and simple vertical lettering.",
    },
    strengths: {
      ko: "초기 비용 부담 없이 만화용 클라우드 폰트와 기본 세로쓰기·컷 분할을 여러 기기에서 바로 쓸 수 있습니다.",
      en: "Low-barrier access to cloud manga fonts and cross-device basic lettering.",
    },
    limits: {
      ko: "고급 SFX 왜곡, 대사 일괄 검색·교정, 다국어 오버플로 자동 검수나 상업 폰트 권리 BOM 기능은 부족합니다.",
      en: "Lacks advanced SFX warping, batch script proofing, multilingual overflow checks and rights BOM.",
    },
    bestPairing: {
      ko: "만화·웹툰 입문자와 학생 창작자의 초기 식자 연습 및 단편 제작",
      en: "Student and beginner comic creators building early short-form episodes",
    },
    pricing: { ko: "무료(광고) + 구독 옵션", en: "Free (ad-supported) + subscription tiers" },
    platform: { ko: "Windows · macOS · iPad · Android", en: "Windows · macOS · iPad · Android" },
    officialUrl: "https://medibangpaint.com",
    scores: {
      "balloon-vector": 3, "korean-cjk-typeset": 3, "sfx-distortion": 2, "story-batch-editor": 2,
      "multilingual-reflow": 1, "font-license-safety": 2, "mobile-legibility": 2, "non-destructive-flow": 3,
    },
  },
  {
    id: "procreate-text",
    name: "Procreate",
    shortName: "Procreate",
    categoryId: "mobile-draw",
    roleBadge: { ko: "아이패드 손글씨 SFX·직관 브러시", en: "iPad Hand-Drawn SFX & Type" },
    summary: {
      ko: "아이패드에서 애플 펜슬로 직접 그리는 손글씨 효과음(SFX)과 기본 텍스트·폰트 불러오기를 지원하는 모바일 드로잉 앱입니다.",
      en: "iPad painting standard prized for hand-lettered Apple Pencil SFX with lightweight editable text layers.",
    },
    strengths: {
      ko: "손글씨 효과음(SFX)을 브러시로 즉각 그리거나 리퀴파이·워프로 변형하는 손맛과 직관성이 뛰어납니다.",
      en: "Effortless Apple Pencil hand-lettered SFX and fast touch-driven warp gestures.",
    },
    limits: {
      ko: "벡터 말풍선 꼬리, 대사 일괄 스토리 에디터, 세로쓰기/금칙처리, 다국어 현지화 관리는 기본 지원하지 않습니다.",
      en: "No vector balloon tails, batch script editor, CJK vertical/Kinsoku rules or localization tools.",
    },
    bestPairing: {
      ko: "아이패드 손글씨 SFX 제작 후 본편 식자는 CSP·ToonStudio에서 마무리",
      en: "Hand-lettered SFX sketches finished in dedicated webtoon lettering tools",
    },
    pricing: { ko: "iPad 1회 구매", en: "One-time iPad purchase" },
    platform: { ko: "iPadOS 전용", en: "iPadOS only" },
    officialUrl: "https://procreate.com",
    scores: {
      "balloon-vector": 1, "korean-cjk-typeset": 1, "sfx-distortion": 4, "story-batch-editor": 1,
      "multilingual-reflow": 0, "font-license-safety": 1, "mobile-legibility": 2, "non-destructive-flow": 2,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "한글 불리언 말풍선·금칙·다국어 리플로", en: "Boolean Balloons, Kinsoku & L10n Reflow" },
    summary: {
      ko: "감정형 파라미터 말풍선, 한글 불리언 합치기·금칙처리(Kinsoku)·루비, 곡선을 따라 흐르는 효과음 글자, 다국어 리플로·오버플로 게이트와 대비 점검을 통합합니다.",
      en: "Unifies parametric emotion balloons, boolean bubble merging, CJK Kinsoku/ruby, SFX text on a curve, multilingual reflow gates and contrast checks.",
    },
    strengths: {
      ko: "말풍선 대사 일괄 편집, 한·영·일 번역 오버플로 자동 탐지, 모바일 대비 가독성 점검과 폰트 권리 메타 연동을 한 캔버스에서 처리합니다.",
      en: "Combines batch dialogue editing, automated multi-language overflow detection, mobile contrast checks and font rights metadata.",
    },
    limits: {
      ko: "Photoshop의 수십 종 복합 레이어 스타일 효과음이나 InDesign의 대형 인쇄 단행본 전체 조판 엔진을 대체하지는 않습니다.",
      en: "Does not replace Photoshop's full multi-effect SFX stack or InDesign's dedicated print-book pagination engine.",
    },
    bestPairing: {
      ko: "글로벌 동시 연재를 염두에 둔 한국 웹툰 팀의 원고 식자·다국어 검수 워크벤치",
      en: "Global-ready webtoon teams managing Korean lettering and multilingual localization together",
    },
    pricing: { ko: "게스트 즉시 체험 · 팀 협업 플랜", en: "Instant guest entry · team plans" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "balloon-vector": 5, "korean-cjk-typeset": 4, "sfx-distortion": 3, "story-batch-editor": 5,
      "multilingual-reflow": 5, "font-license-safety": 5, "mobile-legibility": 5, "non-destructive-flow": 5,
    },
  },
];

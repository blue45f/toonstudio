/**
 * 식자·말풍선·SFX·다국어 현지화 8종 상호 비교 벤치마크 데이터 (`/about/technology/lettering-benchmarks`).
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";
import { LETTERING_BENCHMARK_SERVICES } from "./lettering-benchmark-services-data";

export const LETTERING_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "lettering-benchmarks",
  path: "/about/technology/lettering-benchmarks",
  routeSlug: "lettering-benchmarks",
  testIdPrefix: "lettering-peer",
  eyebrow: {
    ko: "LETTERING, BALLOONS, SFX & LOCALIZATION · PEER-TO-PEER",
    en: "LETTERING, BALLOONS, SFX & LOCALIZATION · PEER-TO-PEER",
  },
  title: {
    ko: "식자 · 말풍선 · SFX · 다국어 현지화 도구 8종 상호 비교",
    en: "8 Lettering, Balloon, SFX & Localization Tools Peer Benchmark",
  },
  subtitle: {
    ko: "Clip Studio Paint, Adobe Photoshop, Adobe InDesign, Canva, Affinity Designer, MediBang Paint, Procreate를 8개 웹툰 식자·현지화 축으로 직접 대조합니다.",
    en: "Contrast Clip Studio Paint, Adobe Photoshop, Adobe InDesign, Canva, Affinity Designer, MediBang Paint and Procreate across 8 lettering and localization axes.",
  },
  honestyBannerTitle: {
    ko: "공식 문서·기능 확인 기준 상대 평가(0~5) · 전문 조판·SFX 툴 우위 명시",
    en: "Public-Spec Relative Rubric (0–5) · Candid Credit to Specialist Type & Print Suites",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 웹툰 말풍선 식자·효과음·다국어 번역 배포 관점에서 공식 문서와 기능을 정리한 상대 평가입니다. 만화 원고 식자 표준(CSP EX), 복합 효과음 스타일(Photoshop), 단행본 인쇄 조판·금칙 엔진(InDesign)이 앞서는 영역을 그대로 인정합니다.",
    en: "Scores (0–5) reflect public specs for webtoon lettering, SFX and multilingual delivery, crediting CSP EX for comic balloons, Photoshop for complex SFX styles and InDesign for print pagination.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 폰트 번들과 상업 이용 범위는 각 소프트웨어·폰트 제작사 최신 라이선스 약관 기준입니다.",
    en: "Snapshot 2026-12-01 · Bundled font commercial rights follow each vendor's published license terms.",
  },
  categories: [
    { id: "comic-specialist", label: { ko: "만화 전용 식자", en: "Comic Specialist" } },
    { id: "pro-design", label: { ko: "전문 디자인·조판", en: "Pro Design & Print" } },
    { id: "lightweight-web", label: { ko: "웹 템플릿 레이아웃", en: "Web Layout" } },
    { id: "mobile-draw", label: { ko: "모바일 손글씨", en: "Mobile Hand-Type" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "balloon-vector",
      label: { ko: "벡터 말풍선·꼬리·합치기", en: "Vector Balloons, Tails & Merge" },
      shortLabel: { ko: "벡터 말풍선", en: "Vector Balloons" },
      description: { ko: "말풍선 자동 결합, 감정형 외곽선, 꼬리 방향·곡률 비파괴 편집", en: "Parametric shapes, boolean merging and editable curved tails" },
    },
    {
      id: "korean-cjk-typeset",
      label: { ko: "한글·세로쓰기·금칙·루비", en: "Korean / CJK, Kinsoku & Ruby" },
      shortLabel: { ko: "한글·금칙·루비", en: "CJK & Kinsoku" },
      description: { ko: "어절 줄바꿈, 행두/행말 금칙처리, 세로쓰기(Tategaki), 후리가나 지원", en: "Korean phrase wrap, Kinsoku line-break rules, vertical text and ruby" },
    },
    {
      id: "sfx-distortion",
      label: { ko: "효과음(SFX)·패스·엔벨로프 변형", en: "SFX Styling & Envelope Warp" },
      shortLabel: { ko: "SFX·엔벨로프 변형", en: "SFX & Warp" },
      description: { ko: "곡선 패스 텍스트, 엔벨로프 왜곡, 다중 외곽선·질감 효과음 표현", en: "Text on path, envelope distortion and layered SFX graphics" },
    },
    {
      id: "story-batch-editor",
      label: { ko: "대사 일괄 편집·찾기바꾸기", en: "Batch Dialogue & Script Editor" },
      shortLabel: { ko: "대사 일괄 편집", en: "Batch Script Edit" },
      description: { ko: "회차 전체 말풍선 텍스트 일괄 수정, 맞춤법·용어집 통일 검수", en: "Episode-wide text editing, find-replace, spellcheck and glossary" },
    },
    {
      id: "multilingual-reflow",
      label: { ko: "다국어 현지화·오버플로 검수", en: "Multilingual Reflow & QA Gate" },
      shortLabel: { ko: "다국어 리플로", en: "L10n Reflow" },
      description: { ko: "한→영·일 번역 시 글자 수 팽창 자동 재배치와 말풍선 넘침 차단", en: "Auto-fitting translated text expansion and blocking bubble overflow" },
    },
    {
      id: "font-license-safety",
      label: { ko: "상업 폰트 권리·출고 검수", en: "Font License & Rights Safety" },
      shortLabel: { ko: "폰트 권리 안전", en: "Font Rights" },
      description: { ko: "사용 폰트의 상업 연재·임베딩 허용 여부 사전 검증", en: "Pre-export verification of commercial font usage and embedding rights" },
    },
    {
      id: "mobile-legibility",
      label: { ko: "모바일 가독성·대비 점검", en: "Mobile Legibility & Contrast" },
      shortLabel: { ko: "모바일 가독성", en: "Legibility QA" },
      description: { ko: "스마트폰 화면 축소 시 최소 폰트 크기와 배경 명도 대비 진단", en: "Smartphone legibility thresholds and text-to-background contrast QA" },
    },
    {
      id: "non-destructive-flow",
      label: { ko: "비파괴 수정·캔버스 통합", en: "Non-Destructive Canvas Flow" },
      shortLabel: { ko: "비파괴·캔버스 통합", en: "Non-Destructive" },
      description: { ko: "작화·번역 수정 시 래스터화 없이 텍스트와 말풍선을 함께 재편집", en: "Keeping text, tails and bubbles live-editable atop artwork layers" },
    },
  ],
  services: LETTERING_BENCHMARK_SERVICES,
  presets: [
    {
      id: "lettering-core-four",
      label: { ko: "전문 식자·조판 핵심 4종", en: "Core Lettering & Type 4" },
      description: { ko: "CSP · Photoshop · InDesign · Affinity", en: "CSP · Photoshop · InDesign · Affinity" },
      serviceIds: ["clip-studio-lettering", "photoshop-type", "indesign-typeset", "affinity-designer"],
    },
    {
      id: "webtoon-speed-trio",
      label: { ko: "웹툰·모바일 식자 3종", en: "Webtoon & Mobile Type 3" },
      description: { ko: "CSP · MediBang · Procreate", en: "CSP · MediBang · Procreate" },
      serviceIds: ["clip-studio-lettering", "medibang-paint", "procreate-text"],
    },
    {
      id: "localization-vs-self",
      label: { ko: "다국어 현지화·조판 + 자체 비교", en: "Localization + Optional Self" },
      description: { ko: "CSP · Canva · InDesign · ToonStudio", en: "CSP · Canva · InDesign · ToonStudio" },
      serviceIds: ["clip-studio-lettering", "canva-layout", "indesign-typeset", "toonstudio"],
    },
    {
      id: "sfx-typeset-vs-self",
      label: { ko: "효과음(SFX)·식자 + 자체 비교", en: "SFX & Lettering + Self" },
      description: { ko: "Photoshop · CSP · ToonStudio", en: "Photoshop · CSP · ToonStudio" },
      serviceIds: ["photoshop-type", "clip-studio-lettering", "toonstudio"],
    },
  ],
  defaultPresetId: "lettering-core-four",
  selfPositionHeading: {
    ko: "식자·현지화 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Lettering & Localization",
  },
  selfPositionIntro: {
    ko: "한국어 말풍선 조판의 손작업을 줄이고, 번역본을 만들 때마다 말풍선이 넘치거나 깨지는 재작업을 막는 데 집중했습니다.",
    en: "Focused on cutting repetitive Korean typesetting work and preventing bubble overflow during global translation passes.",
  },
  selfPositionPoints: [
    {
      id: "lettering-current-cjk",
      maturity: "current",
      title: { ko: "한글 불리언 말풍선 · 금칙처리(Kinsoku) · 세로쓰기 · 루비", en: "Korean Boolean Balloons, Kinsoku, Vertical Text & Ruby" },
      detail: {
        ko: "말풍선 합치기·꼬리 제어, 어절·금칙 줄바꿈, 세로쓰기, 루비 표기와 엔벨로프 SFX 왜곡 엔진이 스튜디오에 구현돼 있습니다.",
        en: "Ships live boolean balloon merging, Kinsoku line-breaking, vertical layout, ruby annotations and envelope SFX warp.",
      },
    },
    {
      id: "lettering-current-l10n",
      maturity: "current",
      title: { ko: "다국어 리플로 솔버 · 오버플로 게이트 · 모바일 대비 점검", en: "Multilingual Reflow Solver, Overflow Gate & Contrast QA" },
      detail: {
        ko: "언어별 텍스트 길이를 자동 재배치하고 넘침·가독성 대비 미달 말풍선을 출고 전에 잡아내는 검증 모듈을 제공합니다.",
        en: "Reflows translated strings automatically and flags bubble overflows or low-contrast mobile lettering prior to delivery.",
      },
    },
    {
      id: "lettering-target-fx",
      maturity: "target",
      title: { ko: "Photoshop급 다중 베벨·텍스처 복합 SFX 프리셋 팩 확장", en: "Expanded Multi-Layer Textured SFX Style Presets" },
      detail: {
        ko: "액션·판타지 장르용 다중 외곽선·금속/거친 붓질 텍스처가 결합된 비파괴 효과음 프리셋 라이브러리를 넓힙니다.",
        en: "Growing a richer library of non-destructive multi-stroke and textured SFX presets for action and fantasy series.",
      },
    },
    {
      id: "lettering-target-print",
      maturity: "target",
      title: { ko: "단행본 CMYK 인쇄용 멀티페이지 마스터 스타일 시트 고도화", en: "Multi-Page Print Volume Master Style Sheets" },
      detail: {
        ko: "세로 웹툰 원고를 인쇄 단행본으로 재조판할 때 일괄 마진·재단선·폰트 크기를 적용하는 출판 스타일 시트를 강화합니다.",
        en: "Adding InDesign-inspired master text styles for reformatting vertical webtoons into print editions.",
      },
    },
  ],
  insightsHeading: {
    ko: "식자·현지화 서비스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Lettering & Localization Peers",
  },
  insights: [
    {
      id: "insight-boolean-kinsoku",
      sourceService: "Clip Studio Paint · Adobe InDesign",
      title: { ko: "불리언 말풍선 합치기와 한중일 금칙처리(Kinsoku) 결합", en: "Pairing Boolean Balloon Merging With CJK Kinsoku Rules" },
      takeaway: {
        ko: "만화 말풍선 결합 편의성과 출판 조판의 금칙 줄바꿈 규칙을 한 엔진에 담아 컷별 수동 엔터 작업을 줄였습니다.",
        en: "Combined comic balloon boolean unions with CJK Kinsoku line-break rules to eliminate tedious manual line breaks.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/lettering/studio-korean-bubble-boolean-typesetting.ts",
        "apps/web/src/domains/creator/lettering/studio-kinsoku-line-break.ts",
      ],
    },
    {
      id: "insight-l10n-reflow",
      sourceService: "Adobe InDesign · Canva",
      title: { ko: "다국어 자동 리플로 솔버와 오버플로 차단 게이트", en: "Multilingual Reflow Solver & Overflow QA Gate" },
      takeaway: {
        ko: "영어·일본어 번역으로 문장이 길어져도 말풍선 안쪽 여백을 계산해 자동 재배치하고 넘침 오류를 사전 경고합니다.",
        en: "Automatically reflows expanded translations inside bubble safe areas and blocks undetected text clipping.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/lettering/multilingual-bubble-reflow-solver.ts",
        "apps/web/src/domains/creator/lettering/studio-localization-overflow-gate.ts",
      ],
    },
    {
      id: "insight-sfx-legibility",
      sourceService: "Adobe Photoshop · Procreate",
      title: { ko: "엔벨로프 SFX 왜곡과 모바일 가독성 대비 진단", en: "Envelope SFX Distortion & Mobile Legibility Diagnostics" },
      takeaway: {
        ko: "비파괴 엔벨로프 텍스트 왜곡으로 효과음을 편집하고, 배경 위 대사의 모바일 명도 대비를 자동 점검합니다.",
        en: "Provides non-destructive envelope distortion for SFX alongside automated mobile contrast verification.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/lettering/studio-envelope-distort.ts",
        "apps/web/src/domains/creator/lettering/studio-bubble-legibility-contrast.ts",
      ],
    },
  ],
};

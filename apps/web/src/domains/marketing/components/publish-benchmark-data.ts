/**
 * 출판 프리플라이트·자동 슬라이싱·Rights BOM 저작권 검수 7종 상호 비교 벤치마크 데이터 (`/about/technology/publish-benchmarks`).
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";
import { PUBLISH_BENCHMARK_SERVICES } from "./publish-benchmark-services-data";

export const PUBLISH_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "publish-benchmarks",
  path: "/about/technology/publish-benchmarks",
  routeSlug: "publish-benchmarks",
  testIdPrefix: "publish-peer",
  eyebrow: {
    ko: "PUBLISHING PREFLIGHT, AUTO-SLICE & RIGHTS BOM · PEER-TO-PEER",
    en: "PUBLISHING PREFLIGHT, AUTO-SLICE & RIGHTS BOM · PEER-TO-PEER",
  },
  title: {
    ko: "출판 프리플라이트 · 자동 슬라이싱 · Rights BOM 저작권 검수 7종 비교",
    en: "7 Publishing Preflight, Auto-Slicing & Rights BOM Tools Benchmark",
  },
  subtitle: {
    ko: "Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, Naver/Kakao/Webtoon Canvas 업로드, C2PA Content Credentials, Notion QA를 8개 출고·권리 축으로 비교합니다.",
    en: "Compare Croppy/Slicer, CSP Webtoon Export, Photoshop Slice, Platform Uploaders, C2PA Content Credentials and Notion QA across 8 delivery and rights axes.",
  },
  honestyBannerTitle: {
    ko: "공식 문서·기능 확인 기준 상대 평가(0~5) · 전문 색관리·개방 출처 표준 우위 인정",
    en: "Public-Spec Relative Rubric (0–5) · Credit to Press Color & Open Provenance Standards",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 웹툰 원고 마감·분할·저작권 영수증 출고 관점의 공개 기능 상대 평가입니다. 인쇄 CMYK·ICC 색 관리(Photoshop), 암호화 출처 서명 개방 표준(C2PA), 플랫폼 최종 게시 권위(Naver/Kakao/Webtoon Canvas)의 고유 역할을 분명히 구분합니다.",
    en: "Scores (0–5) reflect verified public specs for webtoon preflight and rights compliance while acknowledging Photoshop's color-managed print pipeline, C2PA's open cryptographic provenance standard and official platform consoles.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 연재 플랫폼 가로폭·용량 상한은 각 플랫폼 작가 가이드 개정에 따라 바뀔 수 있습니다.",
    en: "Snapshot 2026-12-01 · Platform pixel and file-size ceilings follow each publisher's latest creator guidelines.",
  },
  categories: [
    { id: "slicing-util", label: { ko: "슬라이싱 유틸", en: "Slicing Utility" } },
    { id: "editor-export", label: { ko: "편집기 내보내기", en: "Editor Export" } },
    { id: "platform-console", label: { ko: "연재 플랫폼 콘솔", en: "Platform Console" } },
    { id: "rights-provenance", label: { ko: "권리·출처·QA", en: "Rights & QA" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "safe-slicing",
      label: { ko: "말풍선 회피 안전 슬라이싱", en: "Bubble-Safe Auto-Slicing" },
      shortLabel: { ko: "안전 슬라이싱", en: "Safe Slicing" },
      description: { ko: "대사·핵심 얼굴이 경계에서 잘리지 않도록 여백을 찾아 세로 분할", en: "Splitting tall episodes along quiet gutters without bisecting balloons" },
    },
    {
      id: "platform-spec-check",
      label: { ko: "플랫폼 규격 자동 검수", en: "Platform Spec Preflight" },
      shortLabel: { ko: "플랫폼 규격 검수", en: "Spec Preflight" },
      description: { ko: "네이버·카카오·글로벌 캔버스별 가로폭·최대 높이·용량 자동 검증", en: "Automated checks for width, max chunk height and file weight per channel" },
    },
    {
      id: "rights-bom-gate",
      label: { ko: "Rights BOM·라이선스 출고 차단", en: "Fail-Closed Rights BOM Gate" },
      shortLabel: { ko: "Rights BOM 차단", en: "Rights BOM" },
      description: { ko: "상업 불가·출처 미확인 브러시·3D·폰트가 섞이면 출고 전 경고·차단", en: "Blocking delivery when non-commercial or unverified assets appear" },
    },
    {
      id: "provenance-audit",
      label: { ko: "AI·소재 출처 영수증 증빙", en: "Asset & AI Provenance Receipt" },
      shortLabel: { ko: "출처 영수증", en: "Provenance" },
      description: { ko: "출판사·파트너 제출용 소재 목록과 AI 보조 사용 이력 기록", en: "Auditable manifest of third-party assets and AI assist disclosures" },
    },
    {
      id: "color-print-export",
      label: { ko: "색상 프로파일·인쇄/PDF 출력", en: "Color Profile & Print/PDF" },
      shortLabel: { ko: "색상·인쇄/PDF", en: "Color & PDF" },
      description: { ko: "sRGB 웹 출력부터 단행본 CMYK·PDF 조판 호환성", en: "Color accuracy across sRGB web delivery and print/PDF editions" },
    },
    {
      id: "multi-channel-pack",
      label: { ko: "납품·연재 일정·다채널 패키지", en: "Delivery, Release Schedule & Packs" },
      shortLabel: { ko: "납품·연재 일정", en: "Delivery & Serial" },
      description: { ko: "국내·글로벌 다채널 규격 번들, 연재 캘린더와 회차 이슈 추적 연계", en: "Bundling multi-channel specs with release calendars and issue sign-off" },
    },
    {
      id: "thumbnail-metadata",
      label: { ko: "썸네일·대체텍스트·메타데이터", en: "Thumbnails, Alt-Text & Metadata" },
      shortLabel: { ko: "썸네일·메타", en: "Thumbs & Meta" },
      description: { ko: "회차 대표 썸네일 크롭, 접근성 대체텍스트, 화수 메타 동시 준비", en: "Generating episode thumbnails, alt-text accessibility and release metadata" },
    },
    {
      id: "zero-roundtrip",
      label: { ko: "편집→출고 무왕복 자동화", en: "Zero-Roundtrip In-Editor Flow" },
      shortLabel: { ko: "무왕복 출고", en: "Zero Roundtrip" },
      description: { ko: "오류 발견 시 외부 앱을 오가지 않고 캔버스에서 즉시 고쳐 재출고", en: "Fixing flagged issues directly on canvas without file round-trips" },
    },
  ],
  services: PUBLISH_BENCHMARK_SERVICES,
  presets: [
    {
      id: "publish-core-four",
      label: { ko: "슬라이싱·출고·출처 핵심 4종", en: "Core Slice, Export & Rights 4" },
      description: { ko: "Croppy · CSP Export · Photoshop · C2PA", en: "Croppy · CSP Export · Photoshop · C2PA" },
      serviceIds: ["croppy-slicer", "csp-webtoon-preview", "photoshop-slice", "c2pa-credentials"],
    },
    {
      id: "platform-delivery-trio",
      label: { ko: "현업 업로드·수기 QA 조합", en: "Typical Upload & Manual QA 3" },
      description: { ko: "Croppy · Platform Upload · Notion QA", en: "Croppy · Platform Upload · Notion QA" },
      serviceIds: ["croppy-slicer", "platform-uploaders", "notion-qa-sheet"],
    },
    {
      id: "rights-preflight-vs-self",
      label: { ko: "권리·프리플라이트 + 자체 비교", en: "Rights & Preflight + Self" },
      description: { ko: "C2PA · Notion QA · CSP Export · ToonStudio", en: "C2PA · Notion QA · CSP Export · ToonStudio" },
      serviceIds: ["c2pa-credentials", "notion-qa-sheet", "csp-webtoon-preview", "toonstudio"],
    },
    {
      id: "slicing-color-vs-self",
      label: { ko: "슬라이싱·색관리 + 자체 비교", en: "Slicing & Color + Self" },
      description: { ko: "Photoshop · CSP Export · Croppy · ToonStudio", en: "Photoshop · CSP Export · Croppy · ToonStudio" },
      serviceIds: ["photoshop-slice", "csp-webtoon-preview", "croppy-slicer", "toonstudio"],
    },
  ],
  defaultPresetId: "publish-core-four",
  selfPositionHeading: {
    ko: "출판·권리 검수 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Publishing & Rights QA",
  },
  selfPositionIntro: {
    ko: "마감 직전 말풍선 절단 사고와 상업 라이선스 분쟁 위험을 자동 사전 검수로 줄이기 위해 Delivery Pack과 Rights BOM 게이트를 구현했습니다.",
    en: "Built Delivery Pack and fail-closed Rights BOM validation to prevent last-minute slice breaks and unverified asset disputes.",
  },
  selfPositionPoints: [
    {
      id: "publish-current-slice",
      maturity: "current",
      title: { ko: "안전 슬라이스 플래너 · 플랫폼 규격 검증 · 썸네일 생성", en: "Safe Slice Planner, Platform Spec Validator & Thumbnails" },
      detail: {
        ko: "여백과 말풍선을 고려한 안전 분할 계획기, 주요 플랫폼 규격 검증기, 썸네일 생성과 납품 번들러가 구현돼 있습니다.",
        en: "Ships safe-gutter slice planning, multi-platform spec validation, thumbnail framing and delivery pack bundling.",
      },
    },
    {
      id: "publish-current-bom",
      maturity: "current",
      title: { ko: "출고 전 Fail-Closed Rights BOM · AI 사용 메타 영수증", en: "Fail-Closed Rights BOM & AI Usage Disclosure Receipts" },
      detail: {
        ko: "원고에 포함된 3D·브러시·폰트·AI 보조 이력을 자동 집계해 상업 이용 불가 항목이 있으면 출고 전에 차단합니다.",
        en: "Aggregates 3D, brush, font and AI assist receipts and blocks export if commercial rights are incomplete.",
      },
    },
    {
      id: "publish-target-c2pa",
      maturity: "target",
      title: { ko: "C2PA 2.x 호환 암호화 매니페스트 서명 내보내기 연동", en: "C2PA-Compatible Cryptographic Manifest Signing" },
      detail: {
        ko: "Rights BOM JSON 영수증을 표준 C2PA 콘텐츠 크리덴셜 메타데이터로 이중 서명해 외부 플랫폼 검증과 연계할 계획입니다.",
        en: "Adding standards-based C2PA manifest signing alongside Rights BOM receipts for external publisher verification.",
      },
    },
    {
      id: "publish-target-cmyk",
      maturity: "target",
      title: { ko: "출판 단행본용 ICC CMYK 프로파일·재단선 PDF 워크벤치 고도화", en: "Print-Ready ICC CMYK Profile & Bleed PDF Workbench" },
      detail: {
        ko: "웹 연재본을 인쇄 단행본으로 바로 전환할 수 있도록 정밀 ICC 프로파일 변환과 인쇄소별 PDF/X 프리셋을 확장합니다.",
        en: "Expanding press-ready ICC CMYK profiles and PDF/X bleed templates for collected print volumes.",
      },
    },
  ],
  insightsHeading: {
    ko: "출판·권리 검수 도구 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Publishing & Rights Peers",
  },
  insights: [
    {
      id: "insight-safe-slicing",
      sourceService: "Croppy / Slicer · CSP Webtoon Export",
      title: { ko: "말풍선·컷 경계를 보호하는 안전 슬라이스 플래너", en: "Gutter-Aware Safe Slice Planning & Auto-Slicer" },
      takeaway: {
        ko: "고정 픽셀 등분할 대신 컷 여백과 말풍선 경계를 계산해 잘림 없는 분할선을 자동 산출합니다.",
        en: "Computes safe horizontal cut lines avoiding dialogue balloons rather than slicing at rigid pixel intervals.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/publishing/delivery-archive/safe-slice-planner.ts",
        "apps/web/src/domains/creator/publishing/quick-publish/auto-slicer.ts",
      ],
    },
    {
      id: "insight-platform-specs",
      sourceService: "Naver / Kakao / Webtoon Canvas",
      title: { ko: "업로드 전 다채널 규격 검증기와 납품 번들러", en: "Pre-Upload Multi-Platform Spec Validator & Bundler" },
      takeaway: {
        ko: "플랫폼 콘솔 업로드 시점의 반려를 막기 위해 가로폭·용량·파일명 규격을 편집기 안에서 사전 검증하고 일괄 묶습니다.",
        en: "Validates dimensions, file weight and channel rules inside the editor before packaging deliverables.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/publishing/delivery-archive/platform-delivery-specs.ts",
        "apps/web/src/domains/creator/publishing/quick-publish/spec-validator.ts",
        "apps/web/src/domains/creator/publishing/delivery-archive/delivery-pack-bundler.ts",
        "apps/web/src/domains/creator/publishing/quick-publish/PublishScheduleCalendar.tsx",
      ],
    },
    {
      id: "insight-rights-bom",
      sourceService: "C2PA Content Credentials · Notion QA",
      title: { ko: "수기 엑셀 대장을 대체하는 자동 Rights BOM 출고 게이트", en: "Automated Fail-Closed Rights BOM Export Gate" },
      takeaway: {
        ko: "사람이 놓치기 쉬운 소재·폰트·AI 사용 기록을 프로젝트에서 자동 수집해 출고 단계에서 누락을 차단합니다.",
        en: "Replaces manual spreadsheets by automatically auditing asset licenses and AI metadata prior to export.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/publishing/delivery-archive/rights-bom-validator.ts",
        "apps/web/src/domains/creator/publishing/quick-publish/studio-publish-package-ai-usage-meta.ts",
      ],
    },
  ],
};

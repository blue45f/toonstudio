/**
 * 출판 프리플라이트·자동 슬라이싱·Rights BOM 저작권 검수 도구 7종(외부 6종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 문서·기능 확인 기준의 상대 평가 지수(0~5)이며, 각 전문 도구의 실무 강점을 투명하게 기록한다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const PUBLISH_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "croppy-slicer",
    name: "Croppy / Webtoon Slicer",
    shortName: "Croppy",
    categoryId: "slicing-util",
    roleBadge: { ko: "무료 세로 원고 자동 분할 유틸", en: "Free Vertical Strip Slicer" },
    summary: {
      ko: "완성된 긴 세로 PNG/JPG 원고를 Webtoon Canvas·Tapas 규격(800×1280 등)에 맞춰 빠르게 분할·리사이즈하는 웹 유틸리티입니다.",
      en: "Lightweight web slicing utilities that resize and split tall episode images into Webtoon Canvas or Tapas chunks.",
    },
    strengths: {
      ko: "설치 없이 무료로 대용량 세로 원고를 플랫폼 규격 높이로 쪼개 ZIP으로 내려받는 속도와 간편함이 뛰어납니다.",
      en: "Zero-install free utility with instant platform-preset slicing into downloadable ZIP archives.",
    },
    limits: {
      ko: "말풍선·대사 경계를 피하는 지능형 절단, 소재·폰트 라이선스(Rights BOM) 검수, 원본 레이어 수정은 지원하지 않습니다.",
      en: "No bubble-aware safe cut avoidance, no Rights BOM license audit and no inline edit round-trip.",
    },
    bestPairing: {
      ko: "외부 드로잉 앱에서 내보낸 단발성 PNG 원고를 빠르게 분할할 때 보조 유틸로 사용",
      en: "Quick post-export slicing helper for flat PNG strips rendered elsewhere",
    },
    pricing: { ko: "무료 (웹 유틸리티)", en: "Free web utility" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://knicknic.github.io/croppy/",
    scores: {
      "safe-slicing": 3, "platform-spec-check": 3, "rights-bom-gate": 0, "provenance-audit": 0,
      "color-print-export": 1, "multi-channel-pack": 2, "thumbnail-metadata": 1, "zero-roundtrip": 1,
    },
  },
  {
    id: "csp-webtoon-preview",
    name: "Clip Studio Paint Webtoon Export",
    shortName: "CSP Export",
    categoryId: "editor-export",
    roleBadge: { ko: "편집기 내 세로 분할·모바일 미리보기", en: "In-Editor Slice & Phone Preview" },
    summary: {
      ko: "캔버스 안에서 스마트폰 화면 비율 미리보기 영역을 확인하고, 웹툰 전용 세로 분할 내보내기(Export Webtoon)를 바로 실행합니다.",
      en: "Built-in webtoon export and on-canvas smartphone viewport preview inside Clip Studio Paint.",
    },
    strengths: {
      ko: "작화 도중 모바일 컷 호흡을 확인하고 별도 유틸리티 없이 세로 분할 PNG·JPG와 인쇄용 CMYK PDF를 바로 출력합니다.",
      en: "Checks phone scroll framing directly on canvas and exports sliced strips or CMYK print files without extra apps.",
    },
    limits: {
      ko: "3D·브러시·폰트·AI 사용 내역을 출고 전 차단 검증하는 Rights BOM이나 플랫폼별 동시 멀티채널 패키징은 미지원입니다.",
      en: "No fail-closed Rights BOM license audit for 3D/font/AI assets and no multi-platform delivery bundler.",
    },
    bestPairing: {
      ko: "CSP 본편 작화 직후 1차 스마트폰 미리보기와 기본 세로 분할·단행본 출력",
      en: "Immediate phone framing preview and single-target export directly from CSP",
    },
    pricing: { ko: "CSP 라이선스 포함", en: "Included with CSP license" },
    platform: { ko: "Windows · macOS · iPad · Android", en: "Windows · macOS · iPad · Android" },
    officialUrl: "https://www.clipstudio.net",
    scores: {
      "safe-slicing": 4, "platform-spec-check": 4, "rights-bom-gate": 0, "provenance-audit": 1,
      "color-print-export": 4, "multi-channel-pack": 3, "thumbnail-metadata": 2, "zero-roundtrip": 4,
    },
  },
  {
    id: "photoshop-slice",
    name: "Adobe Photoshop Slice & Actions",
    shortName: "Photoshop",
    categoryId: "editor-export",
    roleBadge: { ko: "색상 프로파일·배치 액션 출고 표준", en: "Color Profile & Batch Action Standard" },
    summary: {
      ko: "ICC 색상 프로파일 변환, 고정밀 리샘플링, Slice 도구와 Batch Actions로 대형 출판사 납품 규격을 정밀 통제하는 도구입니다.",
      en: "Color-managed export powerhouse using ICC profiles, precision resampling, Slice guides and automated Batch Actions.",
    },
    strengths: {
      ko: "sRGB/Display-P3/CMYK 색상 프로파일 관리, 샤프닝·압축 품질 제어, 반복 납품 스크립트(Action) 정밀도가 업계 기준입니다.",
      en: "Industry benchmark for ICC color accuracy, crisp downsampling and scripted batch studio delivery.",
    },
    limits: {
      ko: "웹툰 말풍선 회피 안전 절단, 네이버/카카오/글로벌 동시 규격 자동 검사, 소재 저작권 BOM 검증은 수동 관리가 필요합니다.",
      en: "Requires manual scripts for webtoon bubble-safe slicing, platform spec validation and asset rights tracking.",
    },
    bestPairing: {
      ko: "인쇄 단행본 CMYK 분판, 고품질 표지 마감 및 출판사 정밀 색 보정 납품",
      en: "Print CMYK separation, cover mastering and color-critical publisher deliverables",
    },
    pricing: { ko: "Creative Cloud 월 구독", en: "Adobe Creative Cloud subscription" },
    platform: { ko: "Windows · macOS", en: "Windows · macOS" },
    officialUrl: "https://www.adobe.com/products/photoshop.html",
    scores: {
      "safe-slicing": 3, "platform-spec-check": 2, "rights-bom-gate": 0, "provenance-audit": 3,
      "color-print-export": 5, "multi-channel-pack": 3, "thumbnail-metadata": 3, "zero-roundtrip": 3,
    },
  },
  {
    id: "platform-uploaders",
    name: "Naver / Kakao / Webtoon Canvas 업로드",
    nameEn: "Naver / Kakao / Webtoon Canvas Uploaders",
    shortName: "Platform Upload",
    categoryId: "platform-console",
    roleBadge: { ko: "연재 플랫폼 공식 업로드·규격 검사", en: "Official Serial Platform Consoles" },
    summary: {
      ko: "각 연재 플랫폼 작가 콘솔에서 최종 원고 이미지 해상도·용량 제한을 검사하고 예약 발행·썸네일 등록을 수행하는 단계입니다.",
      en: "Official creator publishing consoles validating image width, file size limits, thumbnails and release schedules.",
    },
    strengths: {
      ko: "실제 독자 서비스 규격의 최종 권위이며 자동 리사이즈(일부 플랫폼)·예약 공개·회차 공지 설정을 직접 처리합니다.",
      en: "Authoritative final validation for each platform's live upload limits, thumbnails and scheduled release.",
    },
    limits: {
      ko: "플랫폼마다 규격이 달라 다채널 동시 출고 시 반복 작업이 크고, 업로드 직전 오류를 발견하면 다시 편집기로 돌아가야 합니다.",
      en: "Each portal has distinct specs, lacks cross-channel Rights BOM checks and catches errors only at upload time.",
    },
    bestPairing: {
      ko: "프리플라이트 검증과 패키지 생성을 마친 최종 산출물의 예약 발행 단계",
      en: "Final scheduled publishing step after preflight QA and multi-channel packaging",
    },
    pricing: { ko: "플랫폼 작가 계정 무료", en: "Free for platform creators" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://www.webtoons.com/en/creators",
    scores: {
      "safe-slicing": 2, "platform-spec-check": 5, "rights-bom-gate": 1, "provenance-audit": 1,
      "color-print-export": 1, "multi-channel-pack": 1, "thumbnail-metadata": 4, "zero-roundtrip": 1,
    },
  },
  {
    id: "c2pa-credentials",
    name: "C2PA Content Credentials",
    shortName: "C2PA",
    categoryId: "rights-provenance",
    roleBadge: { ko: "암호화 서명 콘텐츠 출처 표준", en: "Cryptographic Provenance Standard" },
    summary: {
      ko: "이미지·영상 파일에 작성 도구, 편집 이력, 생성형 AI 사용 여부를 변조 탐지 가능한 암호화 매니페스트로 기록하는 개방 표준입니다.",
      en: "Open technical standard embedding tamper-evident cryptographic provenance and AI disclosure manifests inside media files.",
    },
    strengths: {
      ko: "글로벌 미디어·소프트웨어 연합이 채택한 개방 표준으로 콘텐츠 생성·편집 출처의 기술적 검증 신뢰도가 매우 높습니다.",
      en: "Open coalition-backed cryptographic standard trusted across publishers for verifiable provenance assertions.",
    },
    limits: {
      ko: "출처 기록 표준 자체이므로 웹툰 자동 슬라이싱, 3D/폰트 상업 계약 조건 판정, 플랫폼 규격 검수는 별도 도구가 구현해야 합니다.",
      en: "Provenance specification only; does not slice webtoons, validate platform specs or enforce 3D/font license contracts.",
    },
    bestPairing: {
      ko: "출판사·글로벌 유통 시 AI 사용 여부 및 원본 저작 이력 증빙 레이어",
      en: "Tamper-evident provenance layer paired with studio delivery pipelines",
    },
    pricing: { ko: "오픈 표준 · SDK 무료", en: "Open specification · free SDKs" },
    platform: { ko: "CLI · SDK · 지원 앱 통합", en: "CLI · SDK · Supported apps" },
    officialUrl: "https://contentcredentials.org",
    scores: {
      "safe-slicing": 0, "platform-spec-check": 0, "rights-bom-gate": 3, "provenance-audit": 5,
      "color-print-export": 0, "multi-channel-pack": 1, "thumbnail-metadata": 2, "zero-roundtrip": 2,
    },
  },
  {
    id: "notion-qa-sheet",
    name: "Notion / Spreadsheet QA",
    shortName: "Notion QA",
    categoryId: "rights-provenance",
    roleBadge: { ko: "수기 마감 체크리스트·권리 대장", en: "Manual QA Checklist & Ledger" },
    summary: {
      ko: "PD와 어시스턴트가 회차 마감 전 사용 소재 영수증, 폰트 라이선스, 오탈자·규격 점검 여부를 수동으로 기록하는 문서 표입니다.",
      en: "Team checklists and spreadsheets where producers manually log asset receipts, font licenses and episode sign-off.",
    },
    strengths: {
      ko: "스튜디오별 계약 조건과 예외 승인 사유를 자유로운 텍스트와 체크박스로 빠르게 커스터마이즈할 수 있습니다.",
      en: "Infinitely flexible for studio-specific sign-off notes, contract caveats and team checklists.",
    },
    limits: {
      ko: "실제 원고 파일과 자동 연동되지 않아 누락된 소재나 금지 라이선스를 출고 단계에서 기계적으로 차단할 수 없습니다.",
      en: "Disconnected from actual manuscript assets, so missing licenses or spec violations slip through manually.",
    },
    bestPairing: {
      ko: "계약 특이사항과 PD 최종 코멘트를 남기는 보조 운영 문서",
      en: "Supplemental editorial sign-off log alongside automated preflight checks",
    },
    pricing: { ko: "무료 + 팀 구독", en: "Free + team plans" },
    platform: { ko: "웹 · 데스크톱 · 모바일", en: "Web · Desktop · Mobile" },
    officialUrl: "https://www.notion.so",
    scores: {
      "safe-slicing": 0, "platform-spec-check": 1, "rights-bom-gate": 2, "provenance-audit": 2,
      "color-print-export": 0, "multi-channel-pack": 1, "thumbnail-metadata": 2, "zero-roundtrip": 1,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "말풍선을 피하는 분할 + 소재 사용권 표", en: "Balloon-Aware Slicing + License Table" },
    summary: {
      ko: "말풍선과 컷을 피해 자를 자리 제안, 연재처 규격 확인, 원고에 놓은 그림의 사용권 표를 편집기 안에 두었습니다.",
      en: "Keeps suggested cuts that avoid balloons and panels, platform spec checks and a license table for placed images inside the editor.",
    },
    strengths: {
      ko: "파일을 옮기지 않고 편집기 안에서 규격을 확인하고 나눠 저장해 마감 직전 재작업을 줄입니다.",
      en: "Checks specs and saves slices inside the editor without moving files, which cuts last-minute rework.",
    },
    limits: {
      ko: "연재처는 한 번에 한 곳씩 저장하고, 소재 사용권이 빠져도 내보내기를 막지 않습니다. C2PA 하드웨어 키 서명 생태계나 Photoshop의 인쇄소별 CMYK 분판을 대체하지는 않습니다.",
      en: "Saves for one platform at a time, and missing licenses do not block export. Does not replace external C2PA hardware-signed PKI ecosystems or press-specific CMYK separation labs.",
    },
    bestPairing: {
      ko: "원고를 편집기에서 바로 나눠 저장하고 쓴 소재의 사용권을 확인하려는 연재 작가와 팀",
      en: "Serial creators and teams that want to slice in the editor and review the licenses of the assets they used",
    },
    pricing: { ko: "게스트 즉시 체험 · 팀 협업 플랜", en: "Instant guest entry · team plans" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "safe-slicing": 5, "platform-spec-check": 5, "rights-bom-gate": 3, "provenance-audit": 4,
      "color-print-export": 3, "multi-channel-pack": 3, "thumbnail-metadata": 5, "zero-roundtrip": 5,
    },
  },
];

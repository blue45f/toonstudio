/**
 * 소재·에셋 마켓플레이스 8종 상호 비교 벤치마크 데이터 (`/about/technology/market-benchmarks`).
 *
 * - 기본 프리셋은 실제 웹툰·3D 소재 마켓 4종(ACON3D vs Clip Studio ASSETS vs Snaptoon Warehouse vs VRoid Hub)을 대조한다.
 * - ToonStudio는 선택 가능한 자체 포지션 피어로 분리한다.
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";

export const MARKET_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "market-benchmarks",
  path: "/about/technology/market-benchmarks",
  routeSlug: "market-benchmarks",
  testIdPrefix: "market-peer",
  eyebrow: {
    ko: "ASSET & MATERIAL MARKETPLACES · PEER-TO-PEER",
    en: "ASSET & MATERIAL MARKETPLACES · PEER-TO-PEER",
  },
  title: {
    ko: "웹툰·3D 소재 마켓플레이스 8종 상호 비교",
    en: "8 Webtoon & 3D Asset Marketplaces Peer-to-Peer Benchmark",
  },
  subtitle: {
    ko: "ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab, Poly Haven을 웹툰 배경 깊이·라이선스 명료성·원클릭 삽입 8대 축으로 직접 비교합니다.",
    en: "Compare ACON3D, Clip Studio ASSETS, Snaptoon Warehouse, VRoid Hub, Booth, Fab and Poly Haven across 8 catalog, licensing and workflow axes.",
  },
  honestyBannerTitle: {
    ko: "공개 스펙 편집 지수 · 생태계 누적 규모와 권리 투명성 경계",
    en: "Public-Spec Rubric · Catalog Maturity vs Licensing Clarity",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 웹툰 창작자의 탐색·라이선스 확인·실제 캔버스 삽입 관점의 편집 지수입니다. ACON3D의 한국 배경 카탈로그, Clip Studio ASSETS의 브러시 생태계, Poly Haven의 완전 CC0 PBR처럼 각 마켓이 쌓아온 강점을 그대로 반영합니다.",
    en: "Scores (0–5) reflect discovery, licensing clarity and studio insertion for webtoon creators while honestly crediting ACON3D's background catalog, CSP ASSETS' brush depth and Poly Haven's CC0 library.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 상업 라이선스·팀 시트 규정과 수수료는 각 마켓 최신 약관을 확인하세요.",
    en: "Snapshot 2026-12-01 · Verify commercial seat licenses and payout fees in each marketplace's current terms.",
  },
  categories: [
    { id: "webtoon-market", label: { ko: "웹툰 특화 마켓", en: "Webtoon Markets" } },
    { id: "character-indie", label: { ko: "캐릭터·인디 마켓", en: "Character & Indie" } },
    { id: "global-3d", label: { ko: "글로벌 3D · CC0", en: "Global 3D & CC0" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    { id: "webtoon-bg-depth", label: { ko: "웹툰 배경·소품 카탈로그 깊이", en: "Webtoon Background & Prop Depth" }, shortLabel: { ko: "웹툰 배경 깊이", en: "Webtoon Props" }, description: { ko: "로판·현대·사극·학원 등 연재 장르 맞춤 3D 배경 풍부도", en: "Depth of romance-fantasy, modern, historical and school backgrounds" } },
    { id: "brush-2d-ecosystem", label: { ko: "브러시·2D 소재 생태계", en: "Brush & 2D Material Ecosystem" }, shortLabel: { ko: "브러시·2D 생태계", en: "2D Materials" }, description: { ko: "펜·스크린톤·효과 패턴·말풍선 등 2D 창작 소재 규모", en: "Volume of pens, screentones, pattern brushes and overlays" } },
    { id: "vrm-character-fit", label: { ko: "3D 캐릭터·VRM 호환성", en: "3D Character & VRM Compatibility" }, shortLabel: { ko: "캐릭터·VRM 호환", en: "VRM Support" }, description: { ko: "휴머노이드 VRM 아바타·의상·헤어·포즈 에셋 호환성", en: "Availability of VRM avatars, outfits, hair and pose assets" } },
    { id: "license-clarity", label: { ko: "상업·팀 라이선스 명료성", en: "Commercial & Team License Clarity" }, shortLabel: { ko: "라이선스 명료성", en: "License Clarity" }, description: { ko: "1인·어시스턴트·스튜디오 공유 가능 범위와 증빙 확인 편의성", en: "Clear solo vs studio seat terms and verifiable receipts" } },
    { id: "cc0-free-access", label: { ko: "CC0·무료 에셋 접근성", en: "CC0 & Free Asset Access" }, shortLabel: { ko: "CC0·무료 접근성", en: "Free & CC0" }, description: { ko: "저작권 걱정 없는 무료·CC0 소재 비중과 진입 비용", en: "Share of zero-cost or CC0 assets ready for immediate use" } },
    { id: "web-preview-format", label: { ko: "웹 미리보기·오픈 포맷", en: "Web Preview & Open Formats" }, shortLabel: { ko: "웹 프리뷰·포맷", en: "Web & Formats" }, description: { ko: "다운로드 전 브라우저 3D 확인 및 GLB·VRM 표준 지원", en: "In-browser 3D inspection and standard GLB/VRM delivery" } },
    { id: "oneclick-canvas-insert", label: { ko: "원클릭 캔버스·장면 삽입", en: "One-Click Studio Insertion" }, shortLabel: { ko: "원클릭 장면 삽입", en: "One-Click Insert" }, description: { ko: "검색→구매/선택→편집기 캔버스 배치까지 단계 축소", en: "Minimal steps from asset search directly into an active scene" } },
    { id: "transparent-ranking", label: { ko: "랭킹 투명성·판매자 접근", en: "Ranking Clarity & Seller Access" }, shortLabel: { ko: "랭킹·판매 투명성", en: "Market Fairness" }, description: { ko: "광고 슬롯과 자연 랭킹 분리, 개인 창작자 입점 장벽", en: "Separation of sponsored slots from organic ranks and seller onboarding" } },
  ],
  services: [
    {
      id: "acon3d",
      name: "ACON3D",
      shortName: "ACON3D",
      categoryId: "webtoon-market",
      roleBadge: { ko: "국내 웹툰 3D 배경 최대 마켓", en: "Largest Webtoon 3D Market" },
      summary: {
        ko: "로판 성, 한국 현대 거리, 사극 건물 등 국내 웹툰 연재용 3D 배경과 소품이 가장 방대하게 모인 마켓입니다.",
        en: "Premier marketplace for Korean webtoon 3D backgrounds spanning modern streets, palaces and romance-fantasy.",
      },
      strengths: {
        ko: "장르별 웹툰 배경 깊이가 압권이며(대체 불가 수준), SKP·ABLER·CSP 포맷 지원과 팀 라이선스 체계가 명확합니다.",
        en: "Deepest genre-tuned webtoon background catalog with SKP/ABLER/CSP formats and clear studio licenses.",
      },
      limits: {
        ko: "브라우저에서 원클릭으로 바로 편집기 캔버스에 넣거나 무료 CC0로 시작하기에는 구매·변환 단계가 필요합니다.",
        en: "Paid per-pack pricing and external download/import steps before entering a web canvas.",
      },
      bestPairing: {
        ko: "주간 연재 핵심 배경 팩 구매 후 ABLER·SketchUp 또는 ToonStudio SKP 변환기로 로드",
        en: "Core serialized background packs imported via ABLER, SketchUp or ToonStudio SKP intake",
      },
      pricing: { ko: "에셋 건별 구매 (개인·기업 구분)", en: "Per-asset purchase (solo / studio)" },
      platform: { ko: "웹 스토어 (SKP · CLIP · ABLER)", en: "Web store (SKP · CLIP · ABLER)" },
      officialUrl: "https://www.acon3d.com",
      scores: {
        "webtoon-bg-depth": 5, "brush-2d-ecosystem": 2, "vrm-character-fit": 2, "license-clarity": 5,
        "cc0-free-access": 1, "web-preview-format": 3, "oneclick-canvas-insert": 3, "transparent-ranking": 4,
      },
    },
    {
      id: "csp-assets",
      name: "Clip Studio ASSETS",
      shortName: "CSP ASSETS",
      categoryId: "webtoon-market",
      roleBadge: { ko: "브러시·2D 소재 글로벌 최대", en: "Largest 2D Brush Marketplace" },
      summary: {
        ko: "전 세계 창작자가 올린 수십만 개의 브러시·패턴·포즈·3D 소품을 Clip Studio에 즉시 다운로드하는 공식 마켓입니다.",
        en: "Massive official library of creator-made brushes, tones, poses and 3D props integrated with Clip Studio.",
      },
      strengths: {
        ko: "2D 브러시·효과음·패턴 소재 규모와 무료/CLIPPY 접근성, CSP 앱 내 원클릭 소재함 동기화가 뛰어납니다.",
        en: "Unrivaled 2D brush and material volume with seamless one-click sync into Clip Studio Paint.",
      },
      limits: {
        ko: "대부분의 소재가 `.sut`/`.clip` 독점 포맷에 묶여 타 웹·3D 엔진으로 자유롭게 옮기기 어렵습니다.",
        en: "Assets are largely tied to proprietary `.sut`/`.clip` formats outside the CSP ecosystem.",
      },
      bestPairing: {
        ko: "Clip Studio Paint 주력 작가의 브러시·패턴·포즈 공급원",
        en: "Primary brush, tone and pose library for Clip Studio Paint users",
      },
      pricing: { ko: "무료 + CLIPPY / GOLD", en: "Free + CLIPPY / GOLD" },
      platform: { ko: "웹 · Clip Studio 앱 내장", en: "Web · Clip Studio integrated" },
      officialUrl: "https://assets.clip-studio.com",
      scores: {
        "webtoon-bg-depth": 3, "brush-2d-ecosystem": 5, "vrm-character-fit": 2, "license-clarity": 4,
        "cc0-free-access": 4, "web-preview-format": 2, "oneclick-canvas-insert": 5, "transparent-ranking": 4,
      },
    },
    {
      id: "snaptoon-warehouse",
      name: "Snaptoon Warehouse",
      shortName: "Snaptoon",
      categoryId: "webtoon-market",
      roleBadge: { ko: "스냅툰 전용 3D 배경 스토어", en: "Snaptoon 3D Background Store" },
      summary: {
        ko: "스냅툰 렌더링 엔진에 맞춘 조명·은선 프리셋 포함 웹툰 배경 팩을 제공하는 국내 특화 마켓입니다.",
        en: "Korean webtoon background store offering scenes pre-lit for the Snaptoon rendering engine.",
      },
      strengths: {
        ko: "스냅툰 환경에서 바로 은선·시간대 조명을 뽑을 수 있게 세팅된 한국형 웹툰 배경이 강점입니다.",
        en: "Pre-tuned lighting and hidden-line presets tailored for rapid Snaptoon background exports.",
      },
      limits: {
        ko: "전용 뷰어 의존도가 높아 범용 GLB·VRM 워크플로나 2D 브러시 탐색 용도에는 제약이 있습니다.",
        en: "Tightly coupled to the Snaptoon viewer with narrow open-format or 2D material breadth.",
      },
      bestPairing: {
        ko: "스냅툰으로 배경 이미지 출력 후 드로잉 편집기에서 컷 합성",
        en: "Pre-lit background exports composited inside a 2D drawing editor",
      },
      pricing: { ko: "에셋 건별 구매", en: "Per-asset purchase" },
      platform: { ko: "웹 스토어 + Windows 스냅툰", en: "Web store + Windows viewer" },
      officialUrl: "https://snaptoon.co.kr",
      scores: {
        "webtoon-bg-depth": 4, "brush-2d-ecosystem": 1, "vrm-character-fit": 1, "license-clarity": 4,
        "cc0-free-access": 1, "web-preview-format": 2, "oneclick-canvas-insert": 3, "transparent-ranking": 3,
      },
    },
    {
      id: "vroid-hub",
      name: "VRoid Hub",
      shortName: "VRoid Hub",
      categoryId: "character-indie",
      roleBadge: { ko: "VRM 아바타 공유·연동 허브", en: "VRM Avatar Sharing Hub" },
      summary: {
        ko: "표준 VRM 캐릭터 모델을 브라우저 3D로 감상하고 이용 조건(상업·폭력·개조 허용)을 메타데이터로 관리하는 허브입니다.",
        en: "Platform for hosting, previewing and licensing standard VRM avatars with structured usage permissions.",
      },
      strengths: {
        ko: "VRM 포맷 표준화, 웹 3D 프리뷰, 캐릭터별 이용 조건 표시가 깔끔하고 연동 생태계가 넓습니다.",
        en: "Clean VRM standardization, browser 3D inspection and explicit per-avatar permission tags.",
      },
      limits: {
        ko: "웹툰 배경·소품·2D 브러시 마켓이 아니며 상업 연재 허용 여부를 모델마다 개별 확인해야 합니다.",
        en: "Focused on avatars rather than backgrounds or brushes; commercial usage varies per creator.",
      },
      bestPairing: {
        ko: "VRoid Studio에서 제작한 VRM 캐릭터 관리 및 호환 앱 연동",
        en: "Managing custom VRM characters created in VRoid Studio across compatible apps",
      },
      pricing: { ko: "무료 (일부 외부 Booth 연계)", en: "Free (linked with Booth)" },
      platform: { ko: "웹 브라우저 · VRM API", en: "Web browser · VRM API" },
      officialUrl: "https://hub.vroid.com",
      scores: {
        "webtoon-bg-depth": 1, "brush-2d-ecosystem": 1, "vrm-character-fit": 5, "license-clarity": 4,
        "cc0-free-access": 4, "web-preview-format": 5, "oneclick-canvas-insert": 3, "transparent-ranking": 4,
      },
    },
    {
      id: "booth",
      name: "Booth",
      shortName: "Booth",
      categoryId: "character-indie",
      roleBadge: { ko: "인디 VRM 의상·브러시 마켓", en: "Indie VRM & Creator Store" },
      summary: {
        ko: "pixiv 기반 인디 창작자 마켓으로 VRM 의상·헤어·텍스처·브러시·3D 소품이 활발히 거래됩니다.",
        en: "pixiv-backed indie store rich in VRM outfits, hairstyles, shaders, brushes and creative assets.",
      },
      strengths: {
        ko: "개인 판매자 입점 장벽이 낮고 VRM 의상·서브컬처 스타일 소품 다양성이 매우 높습니다.",
        en: "Low seller friction and deep indie catalog of VRM apparel, hair and stylized props.",
      },
      limits: {
        ko: "판매자마다 약관 문구와 파일 포맷이 제각각이어서 상업 팀 라이선스 검수에 시간이 듭니다.",
        en: "Per-seller terms and file structures vary widely, requiring manual commercial license review.",
      },
      bestPairing: {
        ko: "VRoid 캐릭터 의상·헤어 파츠 보강용 인디 스토어",
        en: "Sourcing indie outfits and hair parts for VRoid-based characters",
      },
      pricing: { ko: "무료~건별 구매", en: "Free to per-item purchase" },
      platform: { ko: "웹 스토어 (ZIP 다운로드)", en: "Web store (ZIP downloads)" },
      officialUrl: "https://booth.pm",
      scores: {
        "webtoon-bg-depth": 3, "brush-2d-ecosystem": 4, "vrm-character-fit": 5, "license-clarity": 2,
        "cc0-free-access": 3, "web-preview-format": 2, "oneclick-canvas-insert": 1, "transparent-ranking": 4,
      },
    },
    {
      id: "fab",
      name: "Fab",
      shortName: "Fab",
      categoryId: "global-3d",
      roleBadge: { ko: "글로벌 3D 통합 마켓(Epic)", en: "Global Unified 3D Market" },
      summary: {
        ko: "Sketchfab·Unreal Marketplace·Quixel을 통합한 Epic의 글로벌 3D·PBR 에셋 마켓플레이스입니다.",
        en: "Epic's unified global 3D and PBR asset marketplace merging Sketchfab, Unreal and Quixel.",
      },
      strengths: {
        ko: "실사 3D 프롭·환경·PBR 스캔 자산 규모와 웹 3D 미리보기, 표준 라이선스 티어가 체계적입니다.",
        en: "Huge photorealistic 3D and PBR library with web 3D previews and standardized license tiers.",
      },
      limits: {
        ko: "게임·실사 렌더링 비중이 커서 한국 웹툰 툰 셰이딩·은선 스타일에 맞추려면 재질 조정이 필요합니다.",
        en: "Skewed toward game/photoreal assets; webtoon cel shading requires material re-tuning.",
      },
      bestPairing: {
        ko: "SF·판타지 고디테일 3D 소품을 GLB로 받아 툰 재질로 리매핑",
        en: "High-detail GLB props remapped to toon shaders inside 3D staging tools",
      },
      pricing: { ko: "무료 + 개인/프로 라이선스", en: "Free + Personal / Pro tiers" },
      platform: { ko: "웹 스토어 (GLB · FBX · USD)", en: "Web store (GLB · FBX · USD)" },
      officialUrl: "https://www.fab.com",
      scores: {
        "webtoon-bg-depth": 3, "brush-2d-ecosystem": 1, "vrm-character-fit": 2, "license-clarity": 4,
        "cc0-free-access": 3, "web-preview-format": 5, "oneclick-canvas-insert": 2, "transparent-ranking": 4,
      },
    },
    {
      id: "poly-haven",
      name: "Poly Haven",
      shortName: "Poly Haven",
      categoryId: "global-3d",
      roleBadge: { ko: "100% CC0 HDRI·텍스처·3D", en: "100% CC0 HDRI, PBR & 3D" },
      summary: {
        ko: "모든 HDRI 조명, PBR 텍스처, 3D 모델을 퍼블릭 도메인(CC0)으로 무료 공개하는 개방형 아카이브입니다.",
        en: "Open public archive releasing all HDRIs, PBR textures and 3D models under pure CC0 public domain.",
      },
      strengths: {
        ko: "상업·팀·재배포 제약이 전혀 없는 100% CC0 라이선스와 깔끔한 API·GLTF 포맷 품질이 강점입니다.",
        en: "Frictionless 100% CC0 licensing with clean GLTF geometry and high-dynamic-range lighting maps.",
      },
      limits: {
        ko: "한국 웹툰 장르 배경이나 2D 브러시·VRM 캐릭터 카테고리는 다루지 않습니다.",
        en: "Does not cover Korean webtoon genre backgrounds, 2D brushes or VRM characters.",
      },
      bestPairing: {
        ko: "저작권 걱정 없는 조명 HDRI·바닥/벽 PBR 텍스처 기본 재료실",
        en: "Risk-free base library for HDRI environment lighting and surface textures",
      },
      pricing: { ko: "100% 무료 (CC0)", en: "100% Free (CC0)" },
      platform: { ko: "웹 · 오픈 API · Blender 애드온", en: "Web · Open API · Blender add-on" },
      officialUrl: "https://polyhaven.com",
      scores: {
        "webtoon-bg-depth": 2, "brush-2d-ecosystem": 1, "vrm-character-fit": 0, "license-clarity": 5,
        "cc0-free-access": 5, "web-preview-format": 5, "oneclick-canvas-insert": 3, "transparent-ranking": 5,
      },
    },
    {
      id: "toonstudio",
      name: "ToonStudio (자체 포지션)",
      nameEn: "ToonStudio (Self-Position)",
      shortName: "ToonStudio",
      categoryId: "self",
      isSelfPosition: true,
      roleBadge: { ko: "CC0 통합 + 라이선스 풀 + 원클릭 삽입", en: "CC0 + License Pool + One-Click Insert" },
      summary: {
        ko: "Poly Haven 등 CC0 재료실과 커뮤니티 마켓을 스튜디오에 직결하고, 팀 라이선스 풀·권리 영수증·자연 랭킹/스폰서 분리를 강제합니다.",
        en: "Connects curated CC0 archives and community assets straight into the canvas with team license pools, rights receipts and separated organic rankings.",
      },
      strengths: {
        ko: "장면 원클릭 삽입, 자동 Rights BOM 영수증 연동, 투명 랭킹과 광고 슬롯의 구조적 분리가 강점입니다.",
        en: "One-click scene placement, automatic Rights BOM receipts and strict organic vs sponsored separation.",
      },
      limits: {
        ko: "ACON3D·Clip Studio ASSETS가 수년간 축적한 수십만 건의 유료 카탈로그 규모에는 아직 미치지 못합니다.",
        en: "Early catalog volume does not yet match the years-deep paid catalogs of ACON3D or CSP ASSETS.",
      },
      bestPairing: {
        ko: "CC0·기본 소재 즉시 배치 + 보유한 ACON3D/SKP/GLB/VRM 개인 에셋 가져오기 병행",
        en: "Instant CC0 & native assets combined with bringing your own ACON3D/SKP/GLB/VRM packs",
      },
      pricing: { ko: "CC0 무료 + 마켓 투명 정산", en: "Free CC0 + transparent marketplace" },
      platform: { ko: "웹 브라우저 · 스튜디오 내장", en: "Web browser · Studio integrated" },
      officialUrl: "https://www.toonstudio.cloud",
      scores: {
        "webtoon-bg-depth": 3, "brush-2d-ecosystem": 3, "vrm-character-fit": 4, "license-clarity": 5,
        "cc0-free-access": 5, "web-preview-format": 5, "oneclick-canvas-insert": 5, "transparent-ranking": 5,
      },
    },
  ],
  presets: [
    {
      id: "market-webtoon-four",
      label: { ko: "웹툰·캐릭터 마켓 핵심 4종", en: "Webtoon & Character Core 4" },
      description: { ko: "ACON3D · CSP ASSETS · Snaptoon · VRoid Hub", en: "ACON3D · CSP ASSETS · Snaptoon · VRoid Hub" },
      serviceIds: ["acon3d", "csp-assets", "snaptoon-warehouse", "vroid-hub"],
    },
    {
      id: "indie-and-cc0",
      label: { ko: "인디·VRM & CC0 3종", en: "Indie VRM & CC0 3" },
      description: { ko: "Booth · VRoid Hub · Poly Haven", en: "Booth · VRoid Hub · Poly Haven" },
      serviceIds: ["booth", "vroid-hub", "poly-haven"],
    },
    {
      id: "global-3d-trio",
      label: { ko: "글로벌 3D 배경·PBR 3종", en: "Global 3D & PBR 3" },
      description: { ko: "Fab · ACON3D · Poly Haven", en: "Fab · ACON3D · Poly Haven" },
      serviceIds: ["fab", "acon3d", "poly-haven"],
    },
    {
      id: "market-vs-self",
      label: { ko: "대표 마켓 + 자체 비교", en: "Top Markets + Optional Self" },
      description: { ko: "ACON3D · CSP ASSETS · ToonStudio", en: "ACON3D · CSP ASSETS · ToonStudio" },
      serviceIds: ["acon3d", "csp-assets", "toonstudio"],
    },
  ],
  defaultPresetId: "market-webtoon-four",
  selfPositionHeading: {
    ko: "소재 마켓 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Asset Markets",
  },
  selfPositionIntro: {
    ko: "기존 마켓의 에셋 규모를 과장하지 않고, 권리 영수증 자동화와 오픈 포맷 원클릭 삽입 구조부터 구축했습니다.",
    en: "Rather than overstating catalog size, ToonStudio prioritizes rights receipt automation and open-format direct insertion.",
  },
  selfPositionPoints: [
    {
      id: "market-current-cc0",
      maturity: "current",
      title: { ko: "CC0 에셋 모델 · 스튜디오 라이선스 풀 · 영수증 매니페스트", en: "CC0 Catalog Model, Team License Pool & Rights Manifest" },
      detail: {
        ko: "CC0 카탈로그 탐색, 팀 공용 라이선스 풀 모델, 가져오기 시점 권리 영수증 기록이 코드로 동작합니다.",
        en: "CC0 asset cataloging, team license pool tracking and import-time rights receipts are implemented in code.",
      },
    },
    {
      id: "market-current-open",
      maturity: "current",
      title: { ko: "외부 구매 SKP · GLB · VRM 개인 에셋 공존 지원", en: "Bring-Your-Own SKP, GLB & VRM Asset Coexistence" },
      detail: {
        ko: "작가가 ACON3D·Booth·Poly Haven에서 확보한 에셋을 가져와도 권리 메타데이터와 함께 장면에서 재사용할 수 있습니다.",
        en: "Creators can import existing assets from ACON3D, Booth or Poly Haven with tracked rights metadata.",
      },
    },
    {
      id: "market-target-sellers",
      maturity: "target",
      title: { ko: "독립 3D·브러시 판매자 상용 정산 생태계 확장", en: "Expanded Independent Creator Payout Ecosystem" },
      detail: {
        ko: "투명 랭킹과 광고 슬롯 분리 원칙을 유지하며 한국 웹툰 배경·브러시 입점 판매자 카탈로그를 단계적으로 늘립니다.",
        en: "Growing independent webtoon background and brush seller supply while keeping organic rankings strictly separated from ads.",
      },
    },
    {
      id: "market-target-fit",
      maturity: "target",
      title: { ko: "3D 장면 핏 랩(사전 호환·VRAM 예산) 자동 검수 고도화", en: "Automated Pre-Purchase Fit & VRAM Budget Checks" },
      detail: {
        ko: "구매·삽입 전 메시 토폴로지, KTX2 VRAM 예산, 툰 선화 적합도를 자동 리포트로 제공하는 기능을 고도화합니다.",
        en: "Surfacing automated mesh quality, KTX2 VRAM footprint and lineart readiness reports prior to insertion.",
      },
    },
  ],
  insightsHeading: {
    ko: "소재 마켓 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Marketplace Peers",
  },
  insights: [
    {
      id: "insight-license-pool",
      sourceService: "ACON3D · Poly Haven",
      title: { ko: "팀 라이선스 풀과 CC0 권리 매니페스트 표준화", en: "Team License Pools & Unified CC0 Rights Manifests" },
      takeaway: {
        ko: "개인·팀 라이선스 혼선을 줄이기 위해 스튜디오 라이선스 풀과 가져오기 시점 권리 영수증을 하나의 매니페스트로 묶었습니다.",
        en: "Combined studio license pools with import-time rights receipts so teams never lose track of commercial permissions.",
      },
      evidencePaths: [
        "apps/web/src/domains/market/models/market-studio-license-pool.ts",
        "apps/web/src/domains/creator/assets/asset-rights-manifest.ts",
      ],
    },
    {
      id: "insight-direct-insert",
      sourceService: "Clip Studio ASSETS · VRoid Hub",
      title: { ko: "마켓 검색에서 3D/2D 캔버스로 직결되는 커뮤니티·VRM 라이브러리", en: "Direct Market-to-Canvas Insertion for Brushes & VRM" },
      takeaway: {
        ko: "ZIP 압축 해제와 수동 폴더 이동을 없애고, 브라우저 스튜디오 안에서 CC0·커뮤니티 소재와 VRM을 즉시 불러옵니다.",
        en: "Removes manual ZIP juggling by loading community assets, CC0 items and VRM rigs straight into the workspace.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/workspace/community-marketplace.ts",
        "apps/web/src/domains/creator/assets/marketplace-cc0-model.ts",
        "apps/web/src/domains/creator/vrm/vrm-library.ts",
      ],
    },
    {
      id: "insight-import-receipt",
      sourceService: "Fab · Booth",
      title: { ko: "외부 3D 에셋 가져오기 시 권리 영수증 자동 부착", en: "Automatic Provenance Receipts on External 3D Import" },
      takeaway: {
        ko: "외부 스토어에서 가져온 배경·소품에도 출처와 상업 이용 조건을 기록해 연재 마감 전 권리 누락을 차단합니다.",
        en: "Records source store and commercial usage metadata when importing external 3D models before episode delivery.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/bg3d/studio-bg3d-import-rights-receipt.ts",
      ],
    },
  ],
};

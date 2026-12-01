/**
 * AI 보조·생성 서비스 9종 개별 프로필 데이터 (`ai-benchmark-data.ts`에서 조합).
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const AI_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "tooning-plus-ai",
    name: "Tooning Plus AI",
    shortName: "Tooning AI",
    categoryId: "webtoon-ai",
    roleBadge: { ko: "웹툰 3D·AI 통합 보조", en: "Webtoon 3D + AI Assist" },
    summary: {
      ko: "3D 포즈·배경 씬 위에서 AI 리터칭과 컷 보조를 결합한 국내 웹툰 특화 서비스입니다.",
      en: "Korean webtoon platform pairing 3D pose/background staging with AI rendering assistance.",
    },
    strengths: {
      ko: "한국어 웹툰 문법과 3D 포즈·배경 조합 흐름이 자연스럽고 초심자 진입 장벽이 낮습니다.",
      en: "Strong Korean webtoon workflow combining 3D staging with quick cut rendering.",
    },
    limits: {
      ko: "클라우드 크레딧 소진 구조이며, 오픈 포맷 레이어 단위 커스텀 노드 제어는 제한적입니다.",
      en: "Metered cloud credit model with limited low-level node or open-layer customization.",
    },
    bestPairing: {
      ko: "초기 콘티·배경 구도를 빠르게 잡은 뒤 Clip Studio Paint에서 선화·식자 마감",
      en: "Rapid cut staging paired with Clip Studio Paint for final ink and lettering",
    },
    pricing: { ko: "구독 + 크레딧", en: "Subscription + credits" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://tooning.io",
    scores: {
      "webtoon-consistency": 4, "pose-style-control": 4, "rights-provenance": 3, "local-zero-cost": 0,
      "layer-interop": 3, "scene3d-link": 4, "cost-predictability": 2, "korean-webtoon-fit": 5,
    },
  },
  {
    id: "gentoon",
    name: "Gentoon",
    shortName: "Gentoon",
    categoryId: "webtoon-ai",
    roleBadge: { ko: "웹툰 컷·작화 생성", en: "Webtoon Panel Generator" },
    summary: {
      ko: "캐릭터 시트 등록을 바탕으로 연속 웹툰 컷과 배경 톤을 생성하는 특화 플랫폼입니다.",
      en: "Specialized webtoon generation tool centered on character-sheet driven panel consistency.",
    },
    strengths: {
      ko: "등록 캐릭터 기반 표정·구도 변형 속도가 빠르고 한국 웹툰 화풍 튜닝이 반영돼 있습니다.",
      en: "Fast panel iteration from registered character sheets tuned for Korean webtoon aesthetics.",
    },
    limits: {
      ko: "외부 편집기 레이어 왕복과 세밀한 수동 선화 수정은 별도 후작업이 필요합니다.",
      en: "Requires external editor cleanup for precise hand-drawn linework and separated layers.",
    },
    bestPairing: {
      ko: "시안·파일럿 컷 제작 후 수작업 편집기에서 대사·표정 디테일 보강",
      en: "Pilot episodes and visual drafts polished afterward in a raster editor",
    },
    pricing: { ko: "구독 + 생성 크레딧", en: "Subscription + credits" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://gentoon.ai",
    scores: {
      "webtoon-consistency": 4, "pose-style-control": 3, "rights-provenance": 3, "local-zero-cost": 0,
      "layer-interop": 2, "scene3d-link": 2, "cost-predictability": 2, "korean-webtoon-fit": 5,
    },
  },
  {
    id: "plotr-ai",
    name: "Plotr AI",
    shortName: "Plotr AI",
    categoryId: "webtoon-ai",
    roleBadge: { ko: "스토리·콘티 기획 보조", en: "Story & Beat Planning AI" },
    summary: {
      ko: "웹툰·웹소설 시놉시스, 회차 비트, 캐릭터 설정집을 구조화해 주는 기획 특화 도구입니다.",
      en: "Story planning workspace helping structure episode beats, lorebooks and webtoon scripts.",
    },
    strengths: {
      ko: "회차 플롯 정리·설정 일관성 점검·한국어 대사 초안 정리에서 실무 체감이 높습니다.",
      en: "Effective for episode beat outlines, setting continuity checks and Korean dialogue drafts.",
    },
    limits: {
      ko: "이미지 픽셀 생성·채색·3D 포즈 렌더링 기능은 담당하지 않습니다.",
      en: "Does not provide raster painting, auto-coloring or 3D scene rendering.",
    },
    bestPairing: {
      ko: "회차 대본·콘티 구조화 후 ToonStudio 또는 드로잉 툴에서 작화 진행",
      en: "Script and beat structuring before moving to drawing and 3D layout tools",
    },
    pricing: { ko: "프리미엄·구독", en: "Freemium / subscription" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://plotr.kr",
    scores: {
      "webtoon-consistency": 3, "pose-style-control": 1, "rights-provenance": 4, "local-zero-cost": 0,
      "layer-interop": 1, "scene3d-link": 1, "cost-predictability": 4, "korean-webtoon-fit": 5,
    },
  },
  {
    id: "clip-studio-ai",
    name: "Clip Studio AI Assist",
    shortName: "CSP Assist",
    categoryId: "creative-assist",
    roleBadge: { ko: "비생성형 작화 보조", en: "Non-Generative Assist" },
    summary: {
      ko: "자동 채색 힌트, 포즈 스캐너, 원근·음영 보조 등 작가 선화를 존중하는 보조 기능군입니다.",
      en: "Creator-first assistance suite offering colorize hints, pose scanner and shading assist.",
    },
    strengths: {
      ko: "생성 이미지 저작권 논란을 피하면서 기존 레이어·선화 파이프라인 안에 자연스럽게 녹아듭니다.",
      en: "Integrates directly inside raster/vector layers while avoiding generative IP risk.",
    },
    limits: {
      ko: "일부 자동 채색 기능은 클라우드 호출이 필요하며 생성형 배경 확장 범위는 좁습니다.",
      en: "Cloud round-trip needed for auto-colorize; intentionally avoids broad generative fill.",
    },
    bestPairing: {
      ko: "본편 선화·밑색·음영 보조의 표준 작업 환경으로 단독 또는 3D 도구와 병행",
      en: "Primary lineart and flatting workbench paired with dedicated 3D asset tools",
    },
    pricing: { ko: "일시불 또는 월 구독", en: "Perpetual or subscription" },
    platform: { ko: "Win / macOS / iPad / Android", en: "Win / macOS / iPad / Android" },
    officialUrl: "https://www.clipstudio.net",
    scores: {
      "webtoon-consistency": 3, "pose-style-control": 4, "rights-provenance": 5, "local-zero-cost": 3,
      "layer-interop": 5, "scene3d-link": 4, "cost-predictability": 5, "korean-webtoon-fit": 4,
    },
  },
  {
    id: "adobe-firefly",
    name: "Adobe Firefly",
    shortName: "Firefly",
    categoryId: "creative-assist",
    roleBadge: { ko: "상업 안전 생성 채우기", en: "Commercial-Safe Gen Fill" },
    summary: {
      ko: "라이선스 확보 데이터 기반 학습과 Content Credentials를 앞세운 Photoshop 통합 생성 엔진입니다.",
      en: "Licensed-dataset generative fill and expansion tightly embedded in Adobe Photoshop.",
    },
    strengths: {
      ko: "배경 확장·불필요 오브젝트 제거와 PSD 비파괴 레이어 연동, Content Credentials 기록이 탄탄합니다.",
      en: "Clean PSD layer masks, generative expand/remove and built-in Content Credentials metadata.",
    },
    limits: {
      ko: "웹툰 특화 연속 캐릭터 일관성과 한국식 세로 컷 문법 지원은 약하며 구독 비용이 높습니다.",
      en: "Weak serial webtoon character continuity and higher ongoing subscription cost.",
    },
    bestPairing: {
      ko: "표지·배경 보정 및 마감 단계에서 PSD 리터칭과 결합",
      en: "Cover art expansion and final PSD retouching pass",
    },
    pricing: { ko: "Creative Cloud 구독 + 크레딧", en: "Creative Cloud + credits" },
    platform: { ko: "데스크톱(Photoshop) · 웹", en: "Desktop (Photoshop) · Web" },
    officialUrl: "https://www.adobe.com/products/firefly.html",
    scores: {
      "webtoon-consistency": 2, "pose-style-control": 3, "rights-provenance": 5, "local-zero-cost": 0,
      "layer-interop": 5, "scene3d-link": 2, "cost-predictability": 3, "korean-webtoon-fit": 2,
    },
  },
  {
    id: "midjourney-niji",
    name: "Midjourney / Niji",
    shortName: "Midjourney",
    categoryId: "general-gen",
    roleBadge: { ko: "고품질 화풍 탐색", en: "Stylized Concept Art" },
    summary: {
      ko: "애니메이션·일러스트 특화 Niji 모델을 포함한 대표적 클라우드 이미지 생성 서비스입니다.",
      en: "Leading cloud image synthesis suite including the anime-tuned Niji model line.",
    },
    strengths: {
      ko: "컨셉 아트·조명 무드보드·컬러 스크립트 탐색에서 미적 완성도가 높습니다.",
      en: "High aesthetic polish for concept art, moodboards and lighting exploration.",
    },
    limits: {
      ko: "레이어 분리·정확한 포즈 고정·상업 연재 저작권 방어 측면에서는 직접 사용 위험이 큽니다.",
      en: "No layered output, loose anatomical pose control and strict commercial platform caveats.",
    },
    bestPairing: {
      ko: "초기 세계관 컬러 무드 참고용으로만 제한 사용하고 최종 원고는 직접 작화",
      en: "Early color-mood exploration only; hand-authored art for final publication",
    },
    pricing: { ko: "월 구독", en: "Monthly subscription" },
    platform: { ko: "웹 · Discord", en: "Web · Discord" },
    officialUrl: "https://www.midjourney.com",
    scores: {
      "webtoon-consistency": 3, "pose-style-control": 2, "rights-provenance": 1, "local-zero-cost": 0,
      "layer-interop": 1, "scene3d-link": 1, "cost-predictability": 3, "korean-webtoon-fit": 2,
    },
  },
  {
    id: "comfyui-controlnet",
    name: "ComfyUI / ControlNet",
    shortName: "ComfyUI",
    categoryId: "general-gen",
    roleBadge: { ko: "로컬 노드 제어 파이프라인", en: "Local Node Workflow" },
    summary: {
      ko: "오픈소스 노드 그래프로 깊이·선화·포즈 조건과 LoRA를 로컬 GPU에서 직접 조립하는 엔진입니다.",
      en: "Open-source node graph engine running depth, lineart, pose ControlNets and LoRAs locally.",
    },
    strengths: {
      ko: "파라미터·포즈 제어 정밀도가 가장 높고 로컬 실행 시 생성 단가가 0원입니다.",
      en: "Unmatched conditioning control with zero per-image API fee on local GPUs.",
    },
    limits: {
      ko: "고성능 VRAM GPU와 환경 구축 난이도가 높고, 학습 체크포인트 권리 검증을 직접 챙겨야 합니다.",
      en: "Requires dedicated VRAM hardware, technical setup and manual model license auditing.",
    },
    bestPairing: {
      ko: "기술 아티스트가 보유한 로컬 워크스테이션에서 3D 깊이 맵 기반 스타일 실험",
      en: "Technical artists experimenting with 3D depth-pass conditioning on local GPUs",
    },
    pricing: { ko: "오픈소스 무료 (로컬 GPU 필요)", en: "Free OSS (local GPU required)" },
    platform: { ko: "Win / macOS / Linux 로컬", en: "Local Win / macOS / Linux" },
    officialUrl: "https://www.comfy.org",
    scores: {
      "webtoon-consistency": 4, "pose-style-control": 5, "rights-provenance": 2, "local-zero-cost": 5,
      "layer-interop": 3, "scene3d-link": 4, "cost-predictability": 5, "korean-webtoon-fit": 3,
    },
  },
  {
    id: "tripo-meshy",
    name: "Tripo / Meshy (내부 3D 에셋 공장)",
    nameEn: "Tripo / Meshy (Internal 3D Factory)",
    shortName: "Tripo/Meshy",
    categoryId: "factory-3d",
    roleBadge: { ko: "오프라인 3D 에셋 공장 엔진", en: "Offline 3D Asset Factory" },
    summary: {
      ko: "텍스트·이미지로 3D 소품 메시를 뽑는 생성형 3D 엔진입니다. ToonStudio에서는 오프라인 내부 에셋 공장 배치·검증 용도로만 분리 운영합니다.",
      en: "Generative 3D mesh engines. In ToonStudio they operate strictly as offline internal 3D asset factory tools — never exposed as per-click billed runtime features.",
    },
    strengths: {
      ko: "단일 소품·가구 초안 메시를 빠르게 만들고 Blender·glbforge 검수로 웹툰 배경 소품을 확충하기 좋습니다.",
      en: "Rapid prop draft meshing that feeds Blender cleanup and glbforge validation pipelines.",
    },
    limits: {
      ko: "2D 웹툰 컷 채색이나 스토리 보조 도구가 아니며, 생성 직후 토폴로지·UV·권리 검수 없이 바로 쓰기 어렵습니다.",
      en: "Not a 2D panel tool; raw meshes require manifold topology, UV and provenance verification.",
    },
    bestPairing: {
      ko: "오프라인 배치로 소품 생성 → Blender 정돈·glbforge 게이트 통과 후 정적 카탈로그 배포",
      en: "Offline batch prop creation → Blender cleanup & glbforge audit → static catalog",
    },
    pricing: { ko: "외부 크레딧 (내부 배치 전용)", en: "External credits (internal batch only)" },
    platform: { ko: "클라우드 API / MCP / CLI", en: "Cloud API / MCP / CLI" },
    officialUrl: "https://www.tripo3d.ai",
    scores: {
      "webtoon-consistency": 1, "pose-style-control": 2, "rights-provenance": 3, "local-zero-cost": 0,
      "layer-interop": 1, "scene3d-link": 5, "cost-predictability": 2, "korean-webtoon-fit": 1,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "₩0 로컬 결정적 보조 + Rights BOM", en: "Zero-Fee Local Assist + Rights BOM" },
    summary: {
      ko: "생성형 모델 강제 대신 ₩0 로컬 결정적 알고리즘(Watershed 밑색·PatchMatch·시선 검사·광원 동기화)과 출력 전 Rights BOM 차단을 중심에 둡니다.",
      en: "Prioritizes zero-fee local deterministic algorithms (Watershed flatting, PatchMatch, eyeflow checks, 3D light sync) and fail-closed Rights BOM checks before export.",
    },
    strengths: {
      ko: "과금 없는 결정적 보조, 3D-2D 광원 연동, 내보내기 전 권리 영수증 검증이 한 작업 공간에 통합돼 있습니다.",
      en: "Zero-fee deterministic tools, 3D-to-2D light sync and export rights receipts unified in-browser.",
    },
    limits: {
      ko: "대형 클라우드 확산 모델처럼 한 줄 프롬프트로 완성 일러스트를 생성하는 기능은 의도적으로 제공하지 않습니다.",
      en: "Intentionally does not replace hand-drawn art with one-prompt cloud diffusion generation.",
    },
    bestPairing: {
      ko: "단독 로컬 보조 워크벤치로 쓰거나 사용자가 직접 연결한 개인 로컬 런타임(BYO)과 병행",
      en: "Standalone zero-fee local assist or paired with user-owned BYO local runtimes",
    },
    pricing: { ko: "로컬 결정적 보조 ₩0 (브라우저 실행)", en: "Zero fee local assist in browser" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "webtoon-consistency": 3, "pose-style-control": 4, "rights-provenance": 5, "local-zero-cost": 5,
      "layer-interop": 5, "scene3d-link": 5, "cost-predictability": 5, "korean-webtoon-fit": 5,
    },
  },
];

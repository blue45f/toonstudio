/**
 * 성능·오프라인·멀티기기·로컬 GPU(WASM64·WebGPU·Ollama) 런타임 8종(외부 7종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 문서·아키텍처 스펙 기준 상대 평가(0~5)이며 미실측 FPS나 벤치마크 배수를 조작하지 않는다.
 * - 네이티브 C++/Metal 앱(Procreate, Blender, CSP, Krita)의 단일 기기 절대 성능·메모리 우위를 정직하게 기록한다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const RUNTIME_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "csp-native",
    name: "Clip Studio Paint Desktop / iPad",
    shortName: "CSP Native",
    categoryId: "native-2d",
    roleBadge: { ko: "네이티브 2D 대용량 원고 표준", en: "Native 2D Production Standard" },
    summary: {
      ko: "네이티브 C++ 멀티스레드 엔진과 OS 로컬 파일 시스템 위에서 수백 개 레이어·고해상도 세로 웹툰 원고를 안정적으로 다루는 표준 앱입니다.",
      en: "Native multi-threaded 2D engine handling tall high-DPI webtoon canvases and hundreds of layers across desktop and iPad.",
    },
    strengths: {
      ko: "대용량 로컬 RAM 활용, 타블렛·컴패니언 모드(스마트폰 리모컨), 성숙한 오프라인 파일 안정성과 크로스OS 보급력이 강합니다.",
      en: "High native RAM headroom, smartphone Companion Mode, proven offline durability and broad OS coverage.",
    },
    limits: {
      ko: "기기별 네이티브 설치·라이선스 인증이 필요하며 브라우저 즉시 실행이나 로컬 Ollama·MCP 자동화 허브 연동은 내장하지 않습니다.",
      en: "Requires native installs and per-device license activations; no zero-install browser entry or built-in local AI bridge.",
    },
    bestPairing: {
      ko: "고사양 PC·액정타블렛 환경의 장기 주간 연재 주력 네이티브 작화 엔진",
      en: "Primary native desktop/pen-display engine for heavy weekly serialization",
    },
    pricing: { ko: "PC 영구판 또는 기기 수 기반 월 구독", en: "Perpetual PC or device-count subscription" },
    platform: { ko: "Windows · macOS · iPad · Android", en: "Windows · macOS · iPad · Android" },
    officialUrl: "https://www.clipstudio.net",
    scores: {
      "zero-install-web": 0, "offline-durability": 5, "large-canvas-memory": 5, "gpu-render-ceiling": 4,
      "multi-device-handoff": 4, "local-gpu-ai": 1, "cross-os-parity": 4, "hardware-input-bus": 4,
    },
  },
  {
    id: "procreate-metal",
    name: "Procreate",
    shortName: "Procreate",
    categoryId: "native-mobile",
    roleBadge: { ko: "Apple Silicon Metal 120Hz 표준", en: "Apple Silicon Metal 120Hz Standard" },
    summary: {
      ko: "Apple Silicon과 Metal 그래픽 파이프라인에 깊게 밀착해 iPad 120Hz ProMotion 환경에서 탁월한 필압 반응성과 휴대성을 제공합니다.",
      en: "Deeply tuned to Apple Silicon and Metal for ultra-responsive 120Hz Apple Pencil painting on iPad.",
    },
    strengths: {
      ko: "아이패드 단독 환경에서 즉각적인 브러시 반응, 배터리 효율, 직관적 제스처와 완전 오프라인 로컬 저장 안정성이 업계 기준입니다.",
      en: "Benchmark low-latency Apple Pencil feel, battery efficiency and effortless offline touch gestures on iPad.",
    },
    limits: {
      ko: "iPadOS 전용으로 Windows/macOS/Linux에서 실행할 수 없고, iPad RAM 제약에 따라 대형 세로 웹툰 캔버스 레이어 수가 엄격히 제한됩니다.",
      en: "Locked to iPadOS with strict RAM-bound layer caps on tall webtoon canvases and no desktop or local GPU bridge.",
    },
    bestPairing: {
      ko: "이동 중 콘티·러프 스케치·일러스트 채색 후 PC 웹툰 편집기로 넘기는 모바일 보조기",
      en: "Portable iPad roughs, sketches and illustrations paired with desktop assembly",
    },
    pricing: { ko: "iPad 1회 구매", en: "One-time iPad purchase" },
    platform: { ko: "iPadOS 전용", en: "iPadOS only" },
    officialUrl: "https://procreate.com",
    scores: {
      "zero-install-web": 0, "offline-durability": 5, "large-canvas-memory": 3, "gpu-render-ceiling": 5,
      "multi-device-handoff": 2, "local-gpu-ai": 0, "cross-os-parity": 1, "hardware-input-bus": 3,
    },
  },
  {
    id: "photopea-web",
    name: "Photopea",
    shortName: "Photopea",
    categoryId: "web-runtime",
    roleBadge: { ko: "무설치 브라우저 PSD 로컬 처리", en: "Zero-Install Browser PSD Engine" },
    summary: {
      ko: "서버 업로드 없이 브라우저 메모리 안에서 PSD·AI·XD·Sketch 파일을 직접 열고 편집하는 무설치 웹 래스터·벡터 편집기입니다.",
      en: "Zero-install browser editor opening and editing PSD, AI and Sketch files directly in local browser memory.",
    },
    strengths: {
      ko: "어떤 OS의 브라우저에서도 1초 안에 PSD를 열어 확인·보정할 수 있고, 파일을 외부 서버로 보내지 않고 로컬 처리합니다.",
      en: "Instant cross-OS browser launch for PSD inspection and edits without server-side file uploads.",
    },
    limits: {
      ko: "32비트 브라우저 메모리 한계로 초대형 다중 레이어 웹툰이나 3D 배경 씬, OPFS WAL 저널 복구·로컬 GPU 추론 연동은 제한적입니다.",
      en: "Constrained by standard browser memory on massive multi-layer strips; no 3D stage, OPFS journal or local AI bridge.",
    },
    bestPairing: {
      ko: "외부 PC·공용 환경에서 급하게 PSD 레이어 확인 및 빠른 색보정 수행",
      en: "Quick cross-platform PSD checks and emergency edits from any browser",
    },
    pricing: { ko: "무료(광고) + 프리미엄 구독", en: "Free (ad-supported) + Premium" },
    platform: { ko: "웹 브라우저 · PWA", en: "Web browser · PWA" },
    officialUrl: "https://www.photopea.com",
    scores: {
      "zero-install-web": 5, "offline-durability": 3, "large-canvas-memory": 3, "gpu-render-ceiling": 3,
      "multi-device-handoff": 2, "local-gpu-ai": 1, "cross-os-parity": 5, "hardware-input-bus": 1,
    },
  },
  {
    id: "figma-webgpu",
    name: "Figma",
    shortName: "Figma",
    categoryId: "web-runtime",
    roleBadge: { ko: "WASM·WebGL 멀티플레이어 캔버스", en: "WASM / WebGL Multiplayer Canvas" },
    summary: {
      ko: "C++→WebAssembly 코어와 커스텀 WebGL/WebGPU 타일 렌더러로 웹 앱이 네이티브급 60fps 패닝·줌을 낼 수 있음을 증명한 플랫폼입니다.",
      en: "Proven C++-to-WebAssembly and custom WebGL/WebGPU renderer demonstrating native-grade smooth panning in the browser.",
    },
    strengths: {
      ko: "OS를 가리지 않는 동일한 브라우저 실행, 수천 개 벡터 노드 패닝 성능, 즉시 링크 협업이 매우 안정적입니다.",
      en: "Consistent cross-OS performance, silky infinite-canvas navigation and instant link-based collaboration.",
    },
    limits: {
      ko: "클라우드 문서 중심이라 완전 오프라인 로컬 권위(OPFS/SQLite)나 대용량 래스터 필압·로컬 Ollama GPU 파이프라인은 용도 밖입니다.",
      en: "Cloud-hosted document authority with limited full-offline creation and no raster pressure painting or local GPU AI.",
    },
    bestPairing: {
      ko: "UI 설계, 기획 보드, 다인 실시간 레이아웃 리뷰",
      en: "UI systems, layout boards and multiplayer design reviews",
    },
    pricing: { ko: "무료 + 좌석 월 구독", en: "Free + per-seat monthly" },
    platform: { ko: "웹 · 데스크톱 래퍼", en: "Web · Desktop wrapper" },
    officialUrl: "https://www.figma.com",
    scores: {
      "zero-install-web": 5, "offline-durability": 2, "large-canvas-memory": 3, "gpu-render-ceiling": 4,
      "multi-device-handoff": 4, "local-gpu-ai": 0, "cross-os-parity": 5, "hardware-input-bus": 1,
    },
  },
  {
    id: "blender-native",
    name: "Blender",
    shortName: "Blender",
    categoryId: "native-3d",
    roleBadge: { ko: "네이티브 CUDA·Metal·Vulkan 3D 표준", en: "Native CUDA / Metal / Vulkan 3D Standard" },
    summary: {
      ko: "데스크톱 GPU(CUDA/OptiX/Metal/HIP)와 대용량 시스템 메모리를 직접 제어해 수백만 폴리곤 3D 씬과 Grease Pencil을 렌더하는 오픈소스 DCC입니다.",
      en: "Open-source native DCC harnessing CUDA, OptiX, Metal and full workstation RAM for multi-million polygon 3D and Grease Pencil.",
    },
    strengths: {
      ko: "브라우저 샌드박스 제약을 받지 않는 폭넓은 네이티브 GPU 연산·메모리 상한과 Python/CLI 자동화 확장성이 업계 기준입니다.",
      en: "Unrestricted native workstation GPU/RAM ceiling, full Cycles/EEVEE rendering and deep Python/CLI extensibility.",
    },
    limits: {
      ko: "무설치 웹·모바일/iPad 실행이 불가능하며 일반 웹툰 작가가 매일 가볍게 열기에는 설치·학습 장벽이 높습니다.",
      en: "Desktop-only heavy install with no browser or iPad runtime and a steeper learning curve for daily 2D episodes.",
    },
    bestPairing: {
      ko: "무거운 3D 배경 마스터링, 고품질 GLB/KTX2 베이킹 및 오프라인 3D 에셋 공장",
      en: "Heavy 3D environment mastering, GLB/KTX2 baking and offline asset factory runs",
    },
    pricing: { ko: "무료 오픈소스 (GPL)", en: "Free & Open Source (GPL)" },
    platform: { ko: "Windows · macOS · Linux", en: "Windows · macOS · Linux" },
    officialUrl: "https://www.blender.org",
    scores: {
      "zero-install-web": 0, "offline-durability": 5, "large-canvas-memory": 5, "gpu-render-ceiling": 5,
      "multi-device-handoff": 1, "local-gpu-ai": 4, "cross-os-parity": 4, "hardware-input-bus": 3,
    },
  },
  {
    id: "krita-native",
    name: "Krita",
    shortName: "Krita",
    categoryId: "native-2d",
    roleBadge: { ko: "오픈소스 C++ 타일·로컬 AI 생태계", en: "Open-Source C++ Tile & Local AI" },
    summary: {
      ko: "C++/Qt 기반 16·32비트 색 공간 타일 엔진과 커뮤니티 로컬 ComfyUI/AI Diffusion 플러그인을 갖춘 오픈소스 페인팅 스튜디오입니다.",
      en: "Open-source C++ painting studio with 16/32-bit tile engines and a strong local ComfyUI/GPU diffusion plugin community.",
    },
    strengths: {
      ko: "완전 무료·오프라인 로컬 저장, 고비트 심도 페인팅, 그리고 개인 GPU에서 ComfyUI 로컬 추론을 연동하는 생태계가 활발합니다.",
      en: "Free offline workstation power, high bit-depth painting and thriving local GPU ComfyUI plugin workflows.",
    },
    limits: {
      ko: "무설치 브라우저·iPadOS 실행을 지원하지 않으며 보조 기기(스마트워치·QR 팔레트) 통합 허브는 별도 구성이 필요합니다.",
      en: "No zero-install browser or iPadOS release, and companion-device handoff requires external tools.",
    },
    bestPairing: {
      ko: "개인 고사양 PC에서 무료 로컬 GPU 페인팅·로컬 AI 실험을 병행하는 작가",
      en: "Desktop creators running free local GPU painting alongside ComfyUI plugins",
    },
    pricing: { ko: "무료 오픈소스 (GPL)", en: "Free & Open Source (GPL)" },
    platform: { ko: "Windows · macOS · Linux · Android", en: "Windows · macOS · Linux · Android" },
    officialUrl: "https://krita.org",
    scores: {
      "zero-install-web": 0, "offline-durability": 5, "large-canvas-memory": 5, "gpu-render-ceiling": 4,
      "multi-device-handoff": 1, "local-gpu-ai": 5, "cross-os-parity": 3, "hardware-input-bus": 3,
    },
  },
  {
    id: "ibispaint-mobile",
    name: "ibisPaint",
    shortName: "ibisPaint",
    categoryId: "native-mobile",
    roleBadge: { ko: "모바일 경량 GPU·저사양 호환", en: "Lightweight Mobile GPU Standard" },
    summary: {
      ko: "보급형 스마트폰부터 태블릿·PC까지 폭넓은 기기에서 가볍게 구동되는 GPU 가속 모바일 드로잉 앱입니다.",
      en: "Broad-compatibility GPU-accelerated drawing app running smoothly even on entry-level phones and tablets.",
    },
    strengths: {
      ko: "저사양 안드로이드·iOS 기기에서도 가볍게 열리고 클라우드 동기화로 폰↔태블릿 이동 작업 진입 장벽이 낮습니다.",
      en: "Runs smoothly on modest phones/tablets with easy mobile-first sync and huge casual creator reach.",
    },
    limits: {
      ko: "대형 전문 연재 원고 메모리 상한, WASM64/로컬 Ollama GPU 연동, MIDI·풋페달·E-Ink 같은 프로 입력 장치 버스는 제한적입니다.",
      en: "Not built for workstation-scale memory ceilings, local Ollama GPU bridges or pro MIDI/pedal hardware buses.",
    },
    bestPairing: {
      ko: "스마트폰·보급형 태블릿 기반 입문 웹툰 및 이동 중 아이디어 스케치",
      en: "Phone/entry-tablet webtoon starters and quick on-the-go sketching",
    },
    pricing: { ko: "무료(광고) + Prime 월 구독", en: "Free (ad-supported) + Prime plan" },
    platform: { ko: "iOS · Android · Windows", en: "iOS · Android · Windows" },
    officialUrl: "https://ibispaint.com",
    scores: {
      "zero-install-web": 0, "offline-durability": 4, "large-canvas-memory": 2, "gpu-render-ceiling": 3,
      "multi-device-handoff": 3, "local-gpu-ai": 0, "cross-os-parity": 3, "hardware-input-bus": 2,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "WASM64 · WebGPU · OPFS/SQLite · 로컬 GPU 허브", en: "WASM64 · WebGPU · OPFS/SQLite · Local GPU" },
    summary: {
      ko: "무설치 브라우저/PWA 위에서 WebGPU 제로카피 타일 링, WASM64 어댑터, SQLite WASM+OPFS 자가치유 저장, 멀티기기·하드웨어 입력 버스와 개인 Ollama 로컬 GPU 연결을 통합합니다.",
      en: "Pairs zero-install browser/PWA access with WebGPU tile rings, WASM64 adapters, SQLite/OPFS self-healing storage, companion devices and opt-in local Ollama GPU bridges.",
    },
    strengths: {
      ko: "OS 제약 없이 즉시 실행되면서도 오프라인 SQLite/OPFS 원본을 지키고, 태블릿·워치·MIDI/풋페달·개인 로컬 GPU까지 하나의 런타임 허브로 묶습니다.",
      en: "Combines zero-install cross-OS parity with crash-safe local OPFS/SQLite storage, companion hardware inputs and personal GPU bridges.",
    },
    limits: {
      ko: "브라우저 샌드박스 제약상 Procreate의 iPad Metal 120Hz 단독 최적화나 Blender의 수십 GB 네이티브 CUDA/RAM 상한을 넘어서지는 못합니다.",
      en: "Subject to browser sandbox limits; cannot beat Procreate's native Metal latency or Blender's workstation CUDA/RAM ceiling.",
    },
    bestPairing: {
      ko: "Windows·macOS·iPad·보조 기기를 오가며 무설치 오프라인 안전성과 로컬 GPU 연동을 함께 원하는 창작자",
      en: "Creators moving across OSes and companion devices who want zero-install offline safety plus local GPU hooks",
    },
    pricing: { ko: "게스트 즉시 체험 · 로컬 GPU ₩0 연결", en: "Instant guest entry · ₩0 local GPU link" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "zero-install-web": 5, "offline-durability": 5, "large-canvas-memory": 4, "gpu-render-ceiling": 4,
      "multi-device-handoff": 5, "local-gpu-ai": 5, "cross-os-parity": 5, "hardware-input-bus": 5,
    },
  },
];

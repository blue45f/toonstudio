/**
 * 성능·오프라인·멀티기기·로컬 GPU(WASM64·WebGPU·Ollama) 런타임 8종 상호 비교 데이터 (`/about/technology/runtime-benchmarks`).
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";
import { RUNTIME_BENCHMARK_SERVICES } from "./runtime-benchmark-services-data";

export const RUNTIME_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "runtime-benchmarks",
  path: "/about/technology/runtime-benchmarks",
  routeSlug: "runtime-benchmarks",
  testIdPrefix: "runtime-peer",
  eyebrow: {
    ko: "PERFORMANCE, OFFLINE, MULTI-DEVICE & LOCAL GPU · PEER-TO-PEER",
    en: "PERFORMANCE, OFFLINE, MULTI-DEVICE & LOCAL GPU · PEER-TO-PEER",
  },
  title: {
    ko: "성능 · 오프라인 · 멀티기기 · 로컬 GPU 런타임 8종 상호 비교",
    en: "8 Runtime Performance, Offline, Multi-Device & Local GPU Benchmarks",
  },
  subtitle: {
    ko: "Clip Studio Paint, Procreate, Photopea, Figma, Blender, Krita, ibisPaint를 무설치·오프라인 복구·WASM64/WebGPU·멀티기기·로컬 GPU 8대 축으로 대조합니다.",
    en: "Compare Clip Studio Paint, Procreate, Photopea, Figma, Blender, Krita and ibisPaint across 8 runtime, offline durability, multi-device and local GPU axes.",
  },
  honestyBannerTitle: {
    ko: "아키텍처 스펙 기반 상대 평가(0~5) · 네이티브 C++/Metal/CUDA 절대 성능 우위 인정",
    en: "Architecture-Spec Relative Rubric (0–5) · Candid Credit to Native C++ / Metal / CUDA Headroom",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 공개 아키텍처와 기능 지원 범위 기준 상대 평가이며 미실측 FPS·레이턴시 숫자를 꾸며내지 않습니다. 단일 기기 네이티브 GPU 상한(Blender CUDA/OptiX, Procreate Metal 120Hz)과 대형 RAM 활용(CSP·Krita)에서 네이티브 앱이 앞서는 물리적 경계를 분명히 밝힙니다.",
    en: "Scores (0–5) summarize architectural capabilities without fabricating FPS or latency telemetry. Native apps retain real hardware headroom advantages in workstation CUDA/RAM (Blender, CSP, Krita) and iPad Metal latency (Procreate).",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 브라우저 WebGPU·WASM64 Memory64 지원 여부는 Chrome/Edge/Safari 버전과 GPU 드라이버에 따라 달라집니다.",
    en: "Snapshot 2026-12-01 · Browser WebGPU and WASM64 Memory64 availability varies by browser engine and GPU driver.",
  },
  categories: [
    { id: "native-2d", label: { ko: "네이티브 2D", en: "Native 2D" } },
    { id: "native-mobile", label: { ko: "모바일 네이티브", en: "Native Mobile" } },
    { id: "web-runtime", label: { ko: "웹 런타임", en: "Web Runtime" } },
    { id: "native-3d", label: { ko: "네이티브 3D", en: "Native 3D" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "zero-install-web",
      label: { ko: "무설치 웹·PWA 즉시 진입", en: "Zero-Install Web & PWA" },
      shortLabel: { ko: "무설치 웹·PWA", en: "Zero-Install Web" },
      description: { ko: "설치 파일·드라이버 없이 브라우저 링크로 3초 안에 작업실 진입", en: "Launching straight in the browser or PWA without desktop installers" },
    },
    {
      id: "offline-durability",
      label: { ko: "오프라인 보존·충돌 복구", en: "Offline Durability & Recovery" },
      shortLabel: { ko: "오프라인 보존", en: "Offline Safety" },
      description: { ko: "비행기 모드·강제 종료 후에도 로컬 원본(OPFS/SQLite/파일) 무손실 복구", en: "Surviving offline work and abrupt crashes via local authoritative storage" },
    },
    {
      id: "large-canvas-memory",
      label: { ko: "대용량 캔버스·WASM64 메모리", en: "Large Canvas & WASM64 Memory" },
      shortLabel: { ko: "대용량 메모리", en: "Large Canvas Mem" },
      description: { ko: "수만 px 세로 원고·다중 레이어·대형 3D 에셋 적재 내성", en: "Headroom for very tall webtoon strips, deep layer stacks and large 3D scenes" },
    },
    {
      id: "gpu-render-ceiling",
      label: { ko: "GPU 렌더·필압 저지연 상한", en: "GPU Render & Stylus Latency" },
      shortLabel: { ko: "GPU·필압 상한", en: "GPU Ceiling" },
      description: { ko: "Metal/CUDA/WebGPU 파이프라인 기반 브러시·3D·필터 연산 상한", en: "Peak brush, filter and 3D viewport responsiveness on device GPUs" },
    },
    {
      id: "multi-device-handoff",
      label: { ko: "멀티기기·보조 화면 연동", en: "Multi-Device & Companion Sync" },
      shortLabel: { ko: "멀티기기 연동", en: "Multi-Device" },
      description: { ko: "PC·태블릿·스마트폰 QR 팔레트·스마트워치 간 실시간 보조 연동", en: "Seamless companion linking across desktop, tablet, phone palettes and watches" },
    },
    {
      id: "local-gpu-ai",
      label: { ko: "로컬 GPU·Ollama·ONNX 연결", en: "Local GPU, Ollama & ONNX Bridge" },
      shortLabel: { ko: "로컬 GPU·AI", en: "Local GPU AI" },
      description: { ko: "클라우드 과금 없이 내 PC 유휴 GPU(Ollama/ONNX/Comfy)를 작업실에 연결", en: "Connecting personal workstation GPUs (Ollama/ONNX/Comfy) at zero API cost" },
    },
    {
      id: "cross-os-parity",
      label: { ko: "Windows·macOS·iPad·Linux 동등성", en: "Cross-OS Feature Parity" },
      shortLabel: { ko: "크로스OS 동등성", en: "Cross-OS Parity" },
      description: { ko: "운영체제를 바꿔도 동일한 단축키·파일·기능으로 이어 작업", en: "Consistent workspace and file fidelity across Windows, macOS, Linux and tablets" },
    },
    {
      id: "hardware-input-bus",
      label: { ko: "MIDI·풋페달·워치·입력 장치 버스", en: "MIDI, Foot Pedal & Peripheral Bus" },
      shortLabel: { ko: "하드웨어 입력 버스", en: "Peripheral Bus" },
      description: { ko: "MIDI 다이얼, 풋 페달, 게임패드, 워치 크라운 등 보조 입력기 통합", en: "Native mapping for MIDI dials, foot pedals, watch crowns and pen shortcuts" },
    },
  ],
  services: RUNTIME_BENCHMARK_SERVICES,
  presets: [
    {
      id: "runtime-core-four",
      label: { ko: "네이티브 vs 웹 런타임 핵심 4종", en: "Native vs Web Runtime 4" },
      description: { ko: "CSP · Procreate · Photopea · Blender", en: "CSP · Procreate · Photopea · Blender" },
      serviceIds: ["csp-native", "procreate-metal", "photopea-web", "blender-native"],
    },
    {
      id: "browser-native-mix",
      label: { ko: "웹·오픈소스·모바일 4종 비교", en: "Web, Open-Source & Mobile 4" },
      description: { ko: "Photopea · Figma · Krita · ibisPaint", en: "Photopea · Figma · Krita · ibisPaint" },
      serviceIds: ["photopea-web", "figma-webgpu", "krita-native", "ibispaint-mobile"],
    },
    {
      id: "web-runtime-vs-self",
      label: { ko: "웹 엔진·네이티브 + 자체 비교", en: "Web & Native + Optional Self" },
      description: { ko: "Photopea · Figma · CSP · ToonStudio", en: "Photopea · Figma · CSP · ToonStudio" },
      serviceIds: ["photopea-web", "figma-webgpu", "csp-native", "toonstudio"],
    },
    {
      id: "mobile-companion-vs-self",
      label: { ko: "모바일·로컬 GPU + 자체 비교", en: "Mobile & Local GPU + Self" },
      description: { ko: "Procreate · Krita · ibisPaint · ToonStudio", en: "Procreate · Krita · ibisPaint · ToonStudio" },
      serviceIds: ["procreate-metal", "krita-native", "ibispaint-mobile", "toonstudio"],
    },
  ],
  defaultPresetId: "runtime-core-four",
  selfPositionHeading: {
    ko: "런타임·성능 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Runtime & Hardware",
  },
  selfPositionIntro: {
    ko: "웹 브라우저의 즉시 접근성을 유지하면서 네이티브 앱 수준의 오프라인 원본 보존과 보조 기기·로컬 GPU 확장을 결합했습니다.",
    en: "Balances browser zero-install accessibility with crash-safe local storage, companion peripherals and personal GPU offload.",
  },
  selfPositionPoints: [
    {
      id: "runtime-current-storage",
      maturity: "current",
      title: { ko: "SQLite WASM + OPFS 자가치유 저장 · WebGPU 타일 링 · WASM64 어댑터", en: "SQLite WASM + OPFS Self-Heal, WebGPU Tile Ring & WASM64" },
      detail: {
        ko: "OPFS 자가치유·WAL 스크러빙, SQLite 자동저장 스토어, WebGPU 제로카피 타일 링과 WASM64 Memory64 ABI 어댑터가 구현돼 있습니다.",
        en: "Ships OPFS self-healing storage, SQLite autosave durability, WebGPU tile rings and WASM64 Memory64 ABI adapters.",
      },
    },
    {
      id: "runtime-current-devices",
      maturity: "current",
      title: { ko: "멀티기기 에코시스템 허브 · 하드웨어 입력 버스 · 개인 Ollama 런타임", en: "Multi-Device Hub, Hardware Input Bus & Local Ollama Runtime" },
      detail: {
        ko: "태블릿·스마트워치 컴패니언, MIDI/풋페달 명령 버스, 내 PC 유휴 GPU(Ollama) 연결 설정을 제공합니다.",
        en: "Provides companion tablet/watch views, a unified hardware command bus and opt-in personal Ollama GPU runtime links.",
      },
    },
    {
      id: "runtime-target-desktop",
      maturity: "target",
      title: { ko: "네이티브 셸(Tauri/Electron) 대용량 파일 직접 스트리밍 가속", en: "Native Shell Direct-Disk Streaming for Giant Projects" },
      detail: {
        ko: "브라우저 OPFS 할당량 한계를 넘는 4GB+ 초대형 에피소드 아카이브를 위해 데스크톱 셸 로컬 디스크 직결 경로를 확장합니다.",
        en: "Extending native desktop shell streaming for 4GB+ archives that exceed standard browser storage quotas.",
      },
    },
    {
      id: "runtime-target-telemetry",
      maturity: "target",
      title: { ko: "기기별 실측 프레임·메모리 공개 회귀 벤치마크 자동화", en: "Public Hardware-Matrix Frame & Memory Regression Suite" },
      detail: {
        ko: "Windows·macOS·iPad 실기기 매트릭스에서 WebGPU 타일 합성 p95 지연을 자동 측정해 공개 리포트로 연결할 계획입니다.",
        en: "Building automated real-device p95 frame and memory regression telemetry across Windows, macOS and iPad.",
      },
    },
  ],
  insightsHeading: {
    ko: "런타임·하드웨어 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Runtime & Hardware Peers",
  },
  insights: [
    {
      id: "insight-wasm64-webgpu",
      sourceService: "Figma · Photopea",
      title: { ko: "WASM64 Memory64 어댑터와 WebGPU 제로카피 타일 링", en: "WASM64 Memory64 Adapter & WebGPU Zero-Copy Tile Ring" },
      takeaway: {
        ko: "브라우저 32비트 메모리 병목과 캔버스 복사 오버헤드를 줄이기 위해 WASM64 ABI 어댑터와 WebGPU 타일 링 버퍼를 설계했습니다.",
        en: "Designed a WASM64 Memory64 ABI adapter and WebGPU zero-copy tile ring to ease browser memory and copy bottlenecks.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/wasm64/runtime-bridge/wasm64-memory64-abi-adapter.ts",
        "apps/web/src/domains/creator/render/adaptive-lod-ringbuffer/zero-copy-tile-ring.ts",
      ],
    },
    {
      id: "insight-opfs-sqlite",
      sourceService: "Clip Studio Paint · Krita",
      title: { ko: "네이티브급 로컬 보존을 겨냥한 SQLite WASM + OPFS 자가치유 엔진", en: "SQLite WASM + OPFS Self-Healing Local Authority" },
      takeaway: {
        ko: "브라우저 탭 강제 종료나 오프라인 작업에서도 작업 이력이 깨지지 않도록 SQLite 자동저장과 OPFS 자가치유 복구 엔진을 결합했습니다.",
        en: "Pairs SQLite autosave stores with an OPFS self-healing engine so offline crashes never corrupt local manuscripts.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/storage/autosave-sqlite-store.ts",
        "apps/web/src/domains/creator/storage/studio-opfs-self-heal-engine.ts",
      ],
    },
    {
      id: "insight-devices-bus",
      sourceService: "Clip Studio Paint Companion · Procreate",
      title: { ko: "멀티기기 에코시스템 허브와 범용 하드웨어 명령 버스", en: "Multi-Device Ecosystem Hub & Hardware Command Bus" },
      takeaway: {
        ko: "스마트폰·태블릿·워치 보조 화면과 MIDI 다이얼·풋 페달 입력을 표준 명령 버스로 통합해 한 손 조작 피로를 줄였습니다.",
        en: "Unifies companion screens, watch dials, MIDI controllers and foot pedals through one Studio hardware command bus.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/multi-device-ecosystem/StudioMultiDeviceEcosystemHub.tsx",
        "apps/web/src/domains/creator/hardware-command-bus/studio-hardware-command-bus.ts",
      ],
    },
  ],
};

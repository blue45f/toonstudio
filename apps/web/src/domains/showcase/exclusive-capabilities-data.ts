/**
 * 경쟁사에는 없는 ToonStudio 독자 기술·신기능 정본 데이터 (`/about/technology/exclusive-capabilities`).
 *
 * 작성 원칙:
 * - 실제 저장소에 구현된 코드 경로(`evidencePaths`)만 근거로 연결한다.
 * - 현재 구현(current), 전환·확장 중(in-progress), 향후 목표(target)를 단일 상태 소스로 일관 관리하고
 *   현재 브라우저/환경 한계도 정직하게 함께 적는다.
 */

import type { BilingualText } from "./competitor-benchmark-data";
import type { ToonStudioDeliveryStatus } from "./ecosystem-benchmark-data";

export type ExclusiveCapabilityDomainId =
  | "all"
  | "engine-paint"
  | "spatial-3d"
  | "pipeline-rights"
  | "collab-p2p";

export interface ExclusiveCapabilityItem {
  readonly id: string;
  readonly domainId: Exclude<ExclusiveCapabilityDomainId, "all">;
  readonly status: ToonStudioDeliveryStatus;
  readonly badge: BilingualText;
  /** 목록 줄에 보이는 짧은 이름. */
  readonly name: BilingualText;
  readonly title: BilingualText;
  readonly whyUnique: BilingualText;
  readonly legacyFragmentation: BilingualText;
  readonly technicalCore: BilingualText;
  readonly honestLimit: BilingualText;
  readonly evidencePaths: readonly string[];
  readonly relatedRoute: string;
  readonly relatedRouteLabel: BilingualText;
}

export interface ExclusiveDomainTab {
  readonly id: ExclusiveCapabilityDomainId;
  readonly label: BilingualText;
}

export interface ExclusiveArchitectureLayer {
  readonly id: string;
  /** 그림 안에 적는 짧은 이름. */
  readonly name: BilingualText;
  readonly title: BilingualText;
  readonly detail: BilingualText;
  readonly status: ToonStudioDeliveryStatus;
}

const bi = (ko: string, en: string): BilingualText => ({ ko, en });

export const EXCLUSIVE_DOMAIN_TABS: readonly ExclusiveDomainTab[] = [
  { id: "all", label: bi("전체 독자 기술", "All Exclusive Capabilities") },
  { id: "engine-paint", label: bi("분광 엔진·로컬 정본", "Spectral Engine & OPFS") },
  { id: "spatial-3d", label: bi("웹 3D·OpenSKP·CAD", "Web 3D, OpenSKP & CAD") },
  { id: "pipeline-rights", label: bi("웹툰 공정·Rights BOM", "Pipeline & Rights BOM") },
  { id: "collab-p2p", label: bi("가상 스튜디오·P2P·기기", "Virtual Studio, P2P & Devices") },
];

export const EXCLUSIVE_ARCHITECTURE_LAYERS: readonly ExclusiveArchitectureLayer[] = [
  {
    id: "layer-authority",
    name: bi("저장 · 색", "Files · paint"),
    title: bi("1층 · 로컬 OPFS SQLite 정본 + WebGPU KM7 분광", "Layer 1 · Local OPFS SQLite + WebGPU KM7 Spectral"),
    detail: bi("설치 0초 · 오프라인 크래시 복구 · 7밴드 안료 혼색", "Zero-install · offline crash recovery · 7-band pigment"),
    status: "current",
  },
  {
    id: "layer-3d-cad",
    name: bi("3D · 선화", "3D · line art"),
    title: bi("2층 · OpenSKP .skp 변환 + HLR 벡터 선화 + 다이렉트 CAD", "Layer 2 · OpenSKP .skp + HLR Vector Lineart + Direct CAD"),
    detail: bi("256 MiB 가드 · VRM 포즈 · 3D↔2D 컷 직결", "256 MiB guard · VRM posing · direct 3D-to-2D cut"),
    status: "current",
  },
  {
    id: "layer-rights-qa",
    name: bi("권리 · 기기", "Rights · devices"),
    title: bi("3층 · 비학습 로컬 보조 + Rights BOM + /devices 보조기기 버스", "Layer 3 · Zero-Training Assist + Rights BOM + /devices Bus"),
    detail: bi("Watershed · PatchMatch · 출고 전 라이선스 감사 · WebHID/QR", "Watershed · PatchMatch · pre-export license audit · WebHID/QR"),
    status: "current",
  },
  {
    id: "layer-office-crdt",
    name: bi("가상 작업실", "Virtual studio"),
    title: bi("4층 · 원고 직결 2D 가상 스튜디오 + 역할별 레이어 CRDT", "Layer 4 · Canvas-Linked 2D Virtual Studio + Role-Seat CRDT"),
    detail: bi("공간 캠퍼스·원고 핀 구현 · 대규모 팀 상주 실증 확장 중", "Spatial campus & pins live · scaling large-team validation"),
    status: "in-progress",
  },
  {
    id: "layer-p2p-gpu-cap",
    name: bi("내 GPU", "Home GPU"),
    title: bi("5층 · E2EE P2P 개인 GPU 오프로드 + 월 기본 크레딧 안전핀", "Layer 5 · E2EE P2P Home GPU Offload + Monthly Credit Cap"),
    detail: bi("WebRTC STUN · MLS/SFrame E2EE · 64 KB FastCDC 타일 · 초과 청구 차단", "WebRTC STUN · MLS/SFrame E2EE · 64 KB FastCDC tiles · overage cap"),
    status: "target",
  },
];

export const EXCLUSIVE_CAPABILITY_ITEMS: readonly ExclusiveCapabilityItem[] = [
  {
    id: "km7-spectral-opfs-authority",
    domainId: "engine-paint",
    status: "current",
    badge: bi("7-Band KM + OPFS SQLite", "7-Band KM + OPFS SQLite"),
    name: bi("물감처럼 섞이는 색과 내 기기 저장", "Paint-like mixing, saved on device"),
    title: bi("브라우저 네이티브 7밴드 분광 혼색 + 로컬 OPFS SQLite 정본", "Browser-Native 7-Band Spectral Mixing + Local OPFS SQLite Authority"),
    whyUnique: bi(
      "설치 없는 웹 브라우저 안에서 자체 7밴드 Kubelka-Munk 분광 혼색(비상업 mixbox 의존성 0건)과 크래시 내성 OPFS SQLite 로컬 정본을 동시에 결합한 웹툰 작업대는 경쟁 도구에 없습니다.",
      "No competing tool combines a zero-install 7-band Kubelka-Munk spectral mixer (zero non-commercial mixbox deps) with a crash-resilient local OPFS SQLite authority in one tab.",
    ),
    legacyFragmentation: bi(
      "기존에는 물리 혼색은 Rebelle 같은 설치형 회화 앱, 원고 저장과 동기화는 별도 클라우드 드라이브로 갈라져 작업 유실과 버전 충돌이 잦습니다.",
      "Traditionally, pigment mixing lives in desktop painting apps while drafts sync over generic cloud folders prone to version conflicts.",
    ),
    technicalCore: bi(
      "WebGPU 7밴드 분광 셰이더 + WASM 브러시 커널 + CPU 폴백과 OPFS 저널링으로 네트워크가 끊겨도 로컬 원고를 즉시 복구합니다.",
      "WebGPU 7-band spectral shaders, WASM brush kernels with CPU fallback and OPFS journaling preserve drafts even offline.",
    ),
    honestLimit: bi(
      "실시간 중력 수채 번짐과 두꺼운 물리 임파스토 깊이는 Rebelle 7 수준까지 확장 중이며, 기기별 지속 120Hz 프레임 보장은 별도 실측 과제입니다.",
      "Gravity watercolor diffusion and deep impasto remain expanding toward Rebelle 7; sustained 120 Hz across all devices is not claimed here.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
      "apps/web/src/domains/creator/studio-opfs-filesystem.ts",
    ],
    relatedRoute: "/about/technology/benchmarks",
    relatedRouteLabel: bi("세부 벤치마크 확인", "Inspect Benchmarks"),
  },
  {
    id: "openskp-hlr-direct-cad-bridge",
    domainId: "spatial-3d",
    status: "current",
    badge: bi("OpenSKP + HLR + CAD", "OpenSKP + HLR + CAD"),
    name: bi("SKP 바로 열기와 벡터 선화", "Open SKP, get vector lines"),
    title: bi("`.skp` 브라우저 직접 변환 + HLR 벡터 선화 + 다이렉트 CAD 브리지", "In-Browser `.skp` Conversion + HLR Vector Lineart + Direct CAD Bridge"),
    whyUnique: bi(
      "한국 웹툰 표준 `.skp` 배경 파일을 별도 SketchUp 설치 없이 브라우저에서 바로 열어 HLR 벡터 선화를 뽑고, 소품 모서리를 CAD 제스처로 즉시 수정해 2D 컷에 삽입하는 단일 흐름은 독자적입니다.",
      "Opening Korean webtoon `.skp` scenes straight in the browser, extracting HLR vector lineart and tweaking props with direct CAD gestures into 2D panels is unique to ToonStudio.",
    ),
    legacyFragmentation: bi(
      "기존에는 SketchUp·Blender·Shapr3D에서 앵글마다 PNG를 렌더링해 2D 앱으로 옮기고, 카메라 각도가 바뀌면 처음부터 다시 렌더링해야 합니다.",
      "Legacy pipelines export PNG snapshots per angle from SketchUp, Blender or Shapr3D and re-render whenever framing shifts.",
    ),
    technicalCore: bi(
      "OpenSKP 브라우저 변환기, HLR 은선 제거 벡터 추출, VRM 포즈와 다이렉트 CAD 제스처를 동일 씬 그래프에서 연결합니다.",
      "Unites the OpenSKP browser converter, HLR hidden-line vector extractor, VRM posing and direct CAD gestures on one scene graph.",
    ),
    honestLimit: bi(
      "브라우저 메모리 안정성을 위해 `.skp` 256 MiB 가드를 적용하며, 초대형 건축 원본 편집은 SketchUp·Blender와 GLB/SKP 공존을 권장합니다.",
      "Applies a 256 MiB browser guard on `.skp` intake; massive architectural source models still pair best with SketchUp or Blender.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
      "apps/web/src/domains/creator/scene-3d/vector-lineart/studio-3d-vector-lineart-hlr.ts",
      "apps/web/src/domains/creator/hybrid-dcc/studio-hybrid-cad-direct-gestures.ts",
    ],
    relatedRoute: "/about/technology/benchmarks",
    relatedRouteLabel: bi("3D·CAD 벤치마크 보기", "View 3D & CAD Benchmarks"),
  },
  {
    id: "fail-closed-rights-bom-delivery",
    domainId: "pipeline-rights",
    status: "current",
    badge: bi("Fail-Closed Rights BOM", "Fail-Closed Rights BOM"),
    name: bi("내보내기 전 권리 검사", "Rights check before export"),
    title: bi("출고 직전 Fail-Closed 상업 권리 감사 (`Rights BOM`) + 다국어 식자 출고", "Fail-Closed Pre-Export Commercial Rights BOM + Multilingual Slicing"),
    whyUnique: bi(
      "원고 컷에 실제 투입된 3D 모델·브러시·폰트·배경의 상업 라이선스 출처를 자동 집계해 충돌 시 출고 전 경고·차단하고, 다국어 말풍선과 플랫폼 세로 슬라이스를 한 번에 묶습니다.",
      "Automatically audits commercial licenses for every 3D asset, brush and font inside an episode before export, then bundles multilingual balloons and platform vertical slices together.",
    ),
    legacyFragmentation: bi(
      "기존에는 작가와 어시스턴트가 구매 영수증을 엑셀·폴더에 수동 정리해 마감 직전 폰트·배경 라이선스 누락 사고가 반복됩니다.",
      "Teams normally track asset receipts manually in spreadsheets, risking last-minute commercial license violations.",
    ),
    technicalCore: bi(
      "소재 메타데이터 기반 Rights BOM 검증기, CC0/상업 출처 프리플라이트, 다국어 레이아웃·플랫폼 규격 게이트를 출고 번들러에 결합했습니다.",
      "Combines the Rights BOM validator, CC0/commercial provenance preflight and multilingual layout gates inside the delivery bundler.",
    ),
    honestLimit: bi(
      "외부에서 출처 메타데이터 없이 단순 PNG로 붙여넣은 이미지는 작가 확인 입력이 필요하며, 인쇄 단행본 CMYK 최종 교정은 Photoshop 공존을 권장합니다.",
      "Flattened external PNGs without metadata require creator attestation, and final CMYK print proofing still pairs well with Photoshop.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/publishing/delivery-archive/rights-bom-validator.ts",
      "apps/web/src/domains/creator/publishing/platform-preflight/rights-bom-cc0-preflight.ts",
      "apps/web/src/domains/creator/auto-qa-layout-spec/i18n-lettering-and-platform-gate.ts",
    ],
    relatedRoute: "/about/technology/guides",
    relatedRouteLabel: bi("출고·적용 가이드", "Delivery & Guides"),
  },
  {
    id: "zero-training-deterministic-assist",
    domainId: "pipeline-rights",
    status: "current",
    badge: bi("비학습 로컬 결정적 보조", "Zero-Training Local Assist"),
    name: bi("내 기기에서 도는 밑색 보조", "On-device flatting assist"),
    title: bi("학습 배제 ₩0 로컬 결정적 보조 (Watershed 밑색 · PatchMatch · 10단계 핸드오프)", "Zero-Training Local Deterministic Assist (Watershed, PatchMatch & 10-Stage Handoff)"),
    whyUnique: bi(
      "작가 원고를 외부 AI 서버로 보내 학습시키지 않고, 브라우저 로컬 결정적 알고리즘으로 밑색 채우기·배경 정리·대사 배치·한국 웹툰 10단계 공정 핸드오프를 처리합니다.",
      "Runs deterministic flatting, PatchMatch cleanup, dialogue batching and Korean 10-stage handoffs locally in the browser without sending artwork to generative training servers.",
    ),
    legacyFragmentation: bi(
      "생성형 AI SaaS는 저작권 소명과 매월 크레딧 과금이 뒤따르고, 전통 작화 앱은 기획·대본·분업 핸드오프 자동화가 빠져 있습니다.",
      "Generative SaaS tools add credit bills and copyright uncertainty, while traditional drawing apps omit script and handoff automation.",
    ),
    technicalCore: bi(
      "Watershed 선화 밑색 엔진, 로컬 PatchMatch 인페인팅 워커, 온디바이스 0-토큰 라우터, 스토리바이블·10단계 핸드오프 모델을 통합했습니다.",
      "Integrates browser Watershed flatting, local PatchMatch inpainting, on-device zero-token routing and the 10-stage handoff engine.",
    ),
    honestLimit: bi(
      "프롬프트로 완전히 새로운 배경 일러스트를 생성하는 생성형 AI 역할은 의도적으로 대체하지 않으며, 외부 클라우드 AI는 사용자가 원할 때만 선택형 BYOK로 분리합니다.",
      "Intentionally does not replace prompt-based generative image synthesis; external cloud AI remains strictly optional BYOK.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/raster-imaging/studio-watershed-lineart-colorizer.ts",
      "apps/web/src/domains/creator/raster-imaging/studio-patchmatch-inpaint-and-freqsep.ts",
      "apps/web/src/domains/creator/free-ai-edge-optimizer/ondevice-zero-token-router.ts",
      "apps/web/src/domains/creator/pipeline-governance/korean-10stage-cut-handoff.ts",
    ],
    relatedRoute: "/about/technology/guides",
    relatedRouteLabel: bi("엔지니어링 가이드", "Engineering Guides"),
  },
  {
    id: "peripheral-command-bus",
    domainId: "collab-p2p",
    status: "current",
    badge: bi("/devices 보조기기 버스", "/devices Peripheral Bus"),
    name: bi("다이얼·MIDI·페달·QR 리모컨", "Dials, MIDI, pedals, QR remote"),
    title: bi("웹 보조기기 통합 커맨드 버스 (WebHID 다이얼 · MIDI · 풋 페달 · QR 리모컨)", "Web Peripheral Command Bus (WebHID Dials, MIDI, Foot Pedals & QR Remote)"),
    whyUnique: bi(
      "별도 드라이버 설치 없이 브라우저 `/devices` 허브 한 곳에서 왼손 다이얼·MIDI 노브·풋 페달·스마트폰 QR 리모컨을 감지하고 캔버스 단축키 버스에 즉시 바인딩합니다.",
      "Detects left-hand WebHID dials, MIDI knobs, foot pedals and QR phone remotes in one `/devices` browser hub and maps them straight onto the canvas command bus without native drivers.",
    ),
    legacyFragmentation: bi(
      "기존에는 장치 제조사별 OS 드라이버와 매핑 유틸리티를 PC마다 따로 설치하고 앱 전환 시 프로필이 자주 꼬입니다.",
      "Creators normally install vendor-specific desktop drivers per machine and juggle brittle app-switching shortcut profiles.",
    ),
    technicalCore: bi(
      "패시브 브라우저 하드웨어 프로브, 통합 하드웨어 커맨드 버스, WebHID 왼손 다이얼 파서와 스마트폰 QR 페어링을 구현했습니다.",
      "Implements passive browser hardware probing, a unified hardware command bus, WebHID left-hand device handlers and QR phone pairing.",
    ),
    honestLimit: bi(
      "WebHID/WebMIDI는 Chromium 계열 브라우저에서 우선 동작하며, Safari·iPadOS 환경에서는 포인터 입력과 스마트폰 QR 리모컨 중심으로 안내합니다.",
      "WebHID and WebMIDI target Chromium browsers first; Safari and iPadOS guide creators through pointer input and QR phone remotes.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/multi-device-peripherals/StudioMultiDeviceGuidePage.tsx",
      "apps/web/src/domains/creator/drawing/studio-webhid-left-hand-device.ts",
    ],
    relatedRoute: "/devices",
    relatedRouteLabel: bi("보조 기기 허브 열기", "Open Devices Hub"),
  },
  {
    id: "canvas-linked-virtual-studio-pins",
    domainId: "collab-p2p",
    status: "in-progress",
    badge: bi("2D 캠퍼스 + 원고 핀 CRDT", "2D Campus + Canvas Pins"),
    name: bi("원고와 이어진 가상 작업실", "Virtual studio tied to your pages"),
    title: bi("원고 좌표 직결 2D 가상 스튜디오 + 역할별 레이어 좌석 CRDT 협업", "Canvas-Linked 2D Virtual Studio + Role-Seat Layer CRDT Collaboration"),
    whyUnique: bi(
      "Gather·ZEP 같은 2D 가상 오피스 공간과 CRECO형 좌표 핀 검수, Yjs 오프라인 CRDT 원고 편집을 하나의 브라우저 세션으로 묶어 회의실에서 곧바로 레이어를 수정합니다.",
      "Unites Gather/ZEP-style 2D virtual studio presence, CRECO-style spatial review pins and Yjs offline CRDT editing so revisions happen live on the canvas.",
    ),
    legacyFragmentation: bi(
      "기존 팀은 Gather에서 음성 회의를 열고, CRECO나 메신저 캡처로 빨간 펜 피드백을 남긴 뒤, CSP 파일 잠금 체크아웃으로 순차 수정합니다.",
      "Existing teams juggle voice calls in Gather, red-pen screenshots in chat or review apps, and sequential file check-outs in desktop tools.",
    ),
    technicalCore: bi(
      "SpatialCampusFrame 2D 공간, StudioPinnedReviewPanel 좌표 핀, StudioLiveLayerSeatDivisionBench 직군 좌석 권한과 Yjs 오프라인 컴팩션을 연결합니다.",
      "Connects SpatialCampusFrame, StudioPinnedReviewPanel coordinates, role-seat layer benches and Yjs offline compaction.",
    ),
    honestLimit: bi(
      "20인 이상 대규모 스튜디오의 장시간 동시 화상·드로잉 실증은 현재 확대 중이며, 수백~수천 명 행사장 규모 운영은 ZEP·Gather가 여전히 앞섭니다.",
      "Long-duration 20+ artist stress testing is still expanding; large-scale events for hundreds to thousands remain Gather/ZEP territory.",
    ),
    evidencePaths: [
      "apps/web/src/app/spatial-campus/SpatialCampusFrame.tsx",
      "apps/web/src/domains/creator/virtual-space/StudioPinnedReviewPanel.tsx",
      "apps/web/src/domains/creator/live/StudioLiveLayerSeatDivisionBench.tsx",
      "apps/web/src/domains/creator/live/StudioLiveCollaborationProvider.tsx",
    ],
    relatedRoute: "/about/technology/benchmarks",
    relatedRouteLabel: bi("협업·가상 오피스 비교", "Collab & Office Compare"),
  },
  {
    id: "e2ee-home-gpu-credit-cap",
    domainId: "collab-p2p",
    status: "target",
    badge: bi("E2EE 홈 GPU + 안전핀", "E2EE Home GPU + Cap"),
    name: bi("내 GPU 나눠 쓰기", "Share your home GPU"),
    title: bi("E2EE P2P 개인 GPU 오프로드 + 월 기본 크레딧 안전핀 (향후 목표)", "E2EE P2P Personal GPU Offload + Monthly Base-Credit Safety Cap (Target)"),
    whyUnique: bi(
      "미공개 NDA 원고를 제3자 렌더 팜에 올리지 않고, 본인 소유 데스크톱 GPU로 WebRTC STUN + MLS/SFrame E2EE·64 KB FastCDC 타일 패스를 직접 주고받으며 클라우드 초과 청구를 차단하는 목표 설계입니다.",
      "Target architecture that keeps NDA episodes off third-party farms by routing 64 KB FastCDC tile passes over WebRTC STUN + MLS/SFrame E2EE to owned desktop GPUs, backed by a monthly credit safety cap.",
    ),
    legacyFragmentation: bi(
      "기존 원격 스트림(Moonlight·Parsec)은 전체 화면 픽셀 영상만 전송하고, 중앙 클라우드 GPU 팜은 원고 업로드 노출과 마감 주간 종량 과금 급증 위험이 큽니다.",
      "Remote desktop streams send raw pixel video only, while central cloud GPU farms expose source files and spike metered bills before deadlines.",
    ),
    technicalCore: bi(
      "현재 구현된 OPFS 로컬 정본과 `/devices` 기기 페어링 토대 위에 WebRTC STUN 직접 연결, MLS/SFrame 종단간 암호화, FastCDC 차분 타일 전송과 월 기본 크레딧 상한을 단계적으로 구축할 계획입니다.",
      "Builds atop the live OPFS local authority and `/devices` pairing layer to roll out WebRTC STUN, MLS/SFrame E2EE, FastCDC diff tiles and a monthly base-credit ceiling.",
    ),
    honestLimit: bi(
      "이 항목은 현재 로드맵(향후 목표) 단계이며, 실제 브라우저-데스크톱 간 P2P 홈 GPU 분산 렌더와 정식 크레딧 안전핀 정산은 아직 운영 배포되지 않았습니다.",
      "This item is currently on the Target roadmap; live browser-to-desktop P2P home GPU rendering and production credit-cap billing are not yet shipped.",
    ),
    evidencePaths: [
      "apps/web/src/domains/creator/studio-opfs-filesystem.ts",
      "apps/web/src/domains/creator/multi-device-peripherals/StudioMultiDeviceGuidePage.tsx",
    ],
    relatedRoute: "/about/technology/infrastructure",
    relatedRouteLabel: bi("인프라·비용 설계 보기", "View Infrastructure Design"),
  },
];

export function filterExclusiveCapabilities(
  domainId: ExclusiveCapabilityDomainId,
  statusFilter: "all" | ToonStudioDeliveryStatus,
): readonly ExclusiveCapabilityItem[] {
  return EXCLUSIVE_CAPABILITY_ITEMS.filter((item) => {
    if (domainId !== "all" && item.domainId !== domainId) return false;
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    return true;
  });
}

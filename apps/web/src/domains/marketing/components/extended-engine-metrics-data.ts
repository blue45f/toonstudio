/**
 * 확장 엔진 및 인프라 6대 기술 지표 데이터.
 *
 * - 미실측 성능 수치를 지어내지 않으며, 항목마다
 *   `실측(Measured)` · `아키텍처 검증(Contract)` · `목표(Target)` 경계를 명시한다.
 * - 모든 evidencePaths 는 실제 저장소에 존재하는 파일만 참조하며 단위 테스트로 존재 여부를 검증한다.
 */

import type {
  DomainBilingualText,
  ExtendedEngineMetricItem,
  ExtendedMetricStatus,
} from "./domain-peer-benchmark-types";

export const EXTENDED_METRIC_STATUS_META: Readonly<
  Record<
    ExtendedMetricStatus,
    {
      readonly label: DomainBilingualText;
      readonly badgeClass: string;
    }
  >
> = {
  measured: {
    label: { ko: "실측 (Measured)", en: "Measured" },
    badgeClass: "dpb-badge dpb-badge-forest",
  },
  contract: {
    label: { ko: "아키텍처 검증 (Contract)", en: "Architecture Contract" },
    badgeClass: "dpb-badge dpb-badge-slate",
  },
  target: {
    label: { ko: "목표 (Target)", en: "Target" },
    badgeClass: "dpb-badge dpb-badge-amber",
  },
};

export const EXTENDED_ENGINE_METRICS: readonly ExtendedEngineMetricItem[] = [
  {
    id: "layer-tile-cache",
    order: 1,
    title: {
      ko: "레이어 관리 효율 (대규모 레이어 스택·타일 캐시)",
      en: "Layer Stack & Tile Cache Efficiency",
    },
    category: { ko: "2D 캔버스 메모리", en: "2D Canvas Memory" },
    status: "contract",
    secondaryStatus: "target",
    headlineMetric: {
      ko: "가상 타일 스왑 + 해시 DAG 타임라인",
      en: "Virtual tile swap + hash-DAG timeline",
    },
    detail: {
      ko: "세로 장편 원고의 다중 레이어를 고정 타일 청크로 분할해 비가시 영역을 OPFS 스왑 풀로 내리고, 변경된 타일만 해시 DAG 노드로 갱신해 재합성 범위를 줄입니다.",
      en: "Splits tall vertical-scroll canvases into fixed tile chunks so off-screen regions swap into OPFS while a hash-DAG timeline recomposites only dirty tiles.",
    },
    honestyNote: {
      ko: "타일 코덱·스왑 엔진과 해시 DAG 계약은 코드와 단위 테스트로 검증했으나, 200+ 레이어 실기기 프레임 p95는 기기별 실측이 추가로 필요합니다.",
      en: "Tile codec, swap engine and hash-DAG contracts are verified in code and unit tests; 200+ layer p95 timings across real GPUs remain a target benchmark.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/giga-canvas-virtual-swap/giga-canvas-swap-engine.ts",
      "apps/web/src/domains/creator/giga-canvas-virtual-swap/giga-canvas-tile-codec.ts",
      "apps/web/src/domains/creator/studio-dag-timeline-and-cut-patch/hash-dag-layer-timeline-and-otio.ts",
    ],
  },
  {
    id: "postprocess-filter-compute",
    order: 2,
    title: {
      ko: "후처리 필터 연산 (WASM64/GPU 가속 파이프라인)",
      en: "Post-Process Filter Compute (WASM64 / GPU)",
    },
    category: { ko: "이미지·안료 연산", en: "Imaging & Pigment" },
    status: "contract",
    headlineMetric: {
      ko: "Float32 분리형 주파수·7밴드 KM 분광·로컬 인페인팅",
      en: "Float32 frequency separation, 7-band KM spectral & local inpaint",
    },
    detail: {
      ko: "블러·주파수 분리·PatchMatch 인페인팅·7밴드 Kubelka-Munk 분광 필터를 서버 업로드 없이 브라우저 WASM/WebGPU 경로에서 비파괴 스택으로 처리합니다.",
      en: "Runs blur, separable frequency separation, PatchMatch inpainting and 7-band Kubelka-Munk spectral filters non-destructively in local browser WASM/WebGPU paths without server uploads.",
    },
    honestyNote: {
      ko: "커널 정확도와 필터 스택 계약은 회귀 테스트로 검증했습니다. 대형 8K 캔버스에서의 실시간 미리보기 프레임 시간은 GPU 어댑터별로 편차가 큽니다.",
      en: "Kernel accuracy and smart-stack contracts are regression-tested; live 8K preview frame time varies by actual GPU adapter and is not claimed as fixed FPS.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/filter/gallery/studio-filter-gallery-engine.ts",
      "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
      "apps/web/src/domains/creator/imaging-pro/studio-separable-frequency-separation.ts",
    ],
  },
  {
    id: "multi-device-crdt-sync",
    order: 3,
    title: {
      ko: "멀티 디바이스 클라우드 동기화 (Yjs CRDT + OPFS 로컬 권위)",
      en: "Multi-Device Sync (Yjs CRDT + OPFS Local Authority)",
    },
    category: { ko: "협업·내구성", en: "Sync & Durability" },
    status: "contract",
    headlineMetric: {
      ko: "OPFS + SQLite WASM 로컬 원본 우선, Yjs 증분 동기화",
      en: "OPFS + SQLite WASM local authority with Yjs delta sync",
    },
    detail: {
      ko: "네트워크가 끊겨도 작업 원본은 브라우저 OPFS와 SQLite WASM 저널에 안전하게 남고, 재연결 시 Yjs 바이너리 CRDT 증분만 병합해 태블릿·데스크톱 간 충돌을 줄입니다.",
      en: "Keeps authoritative drafts in browser OPFS and SQLite WASM journals offline, then merges binary Yjs CRDT deltas upon reconnect to reduce tablet-desktop conflicts.",
    },
    honestyNote: {
      ko: "오프라인 복구 볼트와 바이너리 와이어 프로토콜은 계약 테스트로 검증했으며, 장시간 동시 10인+ 스트레스 지연 수치는 운영 실측 전이므로 목표 범위로 둡니다.",
      en: "Recovery vault and binary wire codecs are contract-tested; long-running 10+ concurrent editor latency remains outside measured production claims.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/live/studio-crdt-document.ts",
      "apps/web/src/domains/creator/studio-opfs-filesystem.ts",
      "apps/web/src/domains/creator/studio-workspace-sqlite-runtime.ts",
    ],
  },
  {
    id: "file-format-interchange",
    order: 4,
    title: {
      ko: "파일 포맷 호환성 (.psd / .clip / .skp / .glb / .vrm / .vrma / .otio)",
      en: "File Format Interchange (.psd / .clip / .skp / .glb / .vrm / .vrma / .otio)",
    },
    category: { ko: "포맷 상호운용", en: "Format Interop" },
    status: "contract",
    headlineMetric: {
      ko: "7대 제작 포맷 왕복·변환 경계 명시",
      en: "7 production formats with explicit import/export bounds",
    },
    detail: {
      ko: "`.psd` 레이어·보정 가져오기/내보내기, `.clip` 호환 진단, `.skp` 브라우저 변환(256 MiB 가드), `.glb`/`.vrm`/`.vrma` 3D·모션 로드, `.otio` 컷 타임라인 브리지를 지원합니다.",
      en: "Supports `.psd` layered/adjustment interchange, `.clip` capability diagnostics, `.skp` browser conversion (256 MiB guard), `.glb`/`.vrm`/`.vrma` scene/motion loading and `.otio` cut timelines.",
    },
    honestyNote: {
      ko: "포맷별 지원 범위가 동일하지 않습니다. `.clip` 독점 브러시 팁 전체와 고급 `.psd` 스마트 오브젝트 일부는 읽기/진단 또는 래스터화 경계를 명확히 안내합니다.",
      en: "Parity varies by format: proprietary `.clip` brush internals and select `.psd` smart-object effects surface explicit capability boundaries rather than silent loss.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/studio-psd-adjustment-import.ts",
      "apps/web/src/domains/creator/studio-interchange-capability-clip.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
      "apps/web/src/domains/creator/vrm/studio-vrm-export-glb-container.ts",
      "apps/web/src/domains/creator/virtual-space/three/studio-virtual-space-three-vrma-emotes.ts",
      "apps/web/src/domains/creator/studio-dag-timeline-and-cut-patch/otio-vertical-cut-bridge.ts",
    ],
  },
  {
    id: "gpu-vram-ktx2-budget",
    order: 5,
    title: {
      ko: "GPU VRAM 효율 (정적 3D 1,819개 실측 기준 KTX2 전환)",
      en: "GPU VRAM Efficiency (1,819 Static 3D Assets → KTX2)",
    },
    category: { ko: "3D 텍스처 메모리", en: "3D Texture VRAM" },
    status: "measured",
    secondaryStatus: "target",
    headlineMetric: {
      ko: "21.66 GiB → 5.41 GiB (16.24 GiB 절감 추정)",
      en: "21.66 GiB → 5.41 GiB (est. 16.24 GiB saved)",
    },
    detail: {
      ko: "정적 3D 에셋 1,819개 인벤토리 실측 기준 비압축 RGBA GPU 업로드 총량 21.66 GiB를 KTX2(BasisU/UASTC·ETC1S) 압축 텍스처 파이프라인으로 전환할 때 5.41 GiB 수준(약 16.24 GiB 절감)으로 낮추는 예산 설계입니다.",
      en: "Based on our measured 1,819 static 3D asset inventory totaling 21.66 GiB uncompressed GPU texture upload, migrating textures to KTX2 (BasisU/UASTC/ETC1S) targets ~5.41 GiB (~16.24 GiB estimated savings).",
    },
    honestyNote: {
      ko: "1,819개 에셋과 21.66 GiB 기준선은 정적 인벤토리 실측값이며, 5.41 GiB / 16.24 GiB 절감치는 KTX2 전량 트랜스코딩 완료 시점의 목표 추정치입니다.",
      en: "The 1,819-asset inventory and 21.66 GiB baseline are measured static counts; the 5.41 GiB post-KTX2 footprint and 16.24 GiB reduction are target estimates pending full batch transcoding.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-ktx2-renderer-runtime.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-ktx2-transcoder-runtime.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-ktx2-validation.ts",
    ],
  },
  {
    id: "shader-compile-drawcall-budget",
    order: 6,
    title: {
      ko: "셰이더 컴파일 및 메모리 예산 (Meshopt/KTX2 + <= 8 draw call 목표)",
      en: "Shader Compile & Memory Budget (Meshopt/KTX2 + <= 8 Draw Calls)",
    },
    category: { ko: "렌더 파이프라인", en: "Render Pipeline" },
    status: "contract",
    secondaryStatus: "target",
    headlineMetric: {
      ko: "Meshopt/KTX2 코덱 계약 · 소품당 <= 8 draw call 목표",
      en: "Meshopt/KTX2 codec contract · <= 8 draw calls per asset target",
    },
    detail: {
      ko: "GLB 로드 경로에 Meshopt 지오메트리 디코더와 KTX2 트랜스코더를 통합하고, 재질 배칭·인스턴싱으로 개별 소품 draw call을 8개 이하로 억제해 셰이더 변형과 메모리 급증을 줄입니다.",
      en: "Integrates Meshopt geometry decoding and KTX2 transcoding in the GLB loader while batching materials and instancing props toward an <= 8 draw-call target per asset.",
    },
    honestyNote: {
      ko: "Meshopt·KTX2 디코더 연동과 품질 가드는 현재 계약으로 동작하며, `<= 8` draw call과 60fps 편집은 누적 장면·실기기 검증이 진행 중인 목표 기준입니다.",
      en: "Meshopt/KTX2 decoder integration is live as a contract; `<= 8` draw calls and 60fps editing across stacked multi-asset scenes remain active targets verified per hardware profile.",
    },
    evidencePaths: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-meshopt.ts",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-gltf-loader.ts",
      "docs/features/3d-web-performance-policy.md",
    ],
  },
];

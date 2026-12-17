import { ArrowRight, Cpu, Layers, Presentation, ShieldCheck, Zap } from "lucide-react";
import { useState, type ReactElement } from "react";

import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";

type EvidenceTabId = "hardware" | "lifecycle";

interface MeasuredKernelRow {
  readonly id: string;
  readonly layerKo: string;
  readonly layerEn: string;
  readonly workloadKo: string;
  readonly workloadEn: string;
  readonly measured: string;
  readonly measuredEn?: string;
  readonly speedup: string;
  readonly speedupEn: string;
  readonly evidencePath: string;
}

interface HeterogeneousTargetRow {
  readonly id: string;
  readonly tier: "current" | "roadmap";
  readonly platformKo: string;
  readonly platformEn: string;
  readonly techStack: string;
  readonly roleKo: string;
  readonly roleEn: string;
}

interface LifecycleStageRow {
  readonly stage: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly levelKo: string;
  readonly levelEn: string;
  readonly highlightKo: string;
  readonly highlightEn: string;
  readonly nextStepKo: string;
  readonly nextStepEn: string;
}

const MEASURED_KERNELS: readonly MeasuredKernelRow[] = [
  {
    id: "wasm32-simd",
    layerKo: "브라우저 WASM32 SIMD128 (0-diff f32)",
    layerEn: "Browser WASM32 SIMD128 (0-diff f32)",
    workloadKo: "256×256 타일 Normal·Multiply·XOR 델타",
    workloadEn: "256×256 tile Normal/Multiply/XOR delta",
    measured: "241.5 MPix/s · XOR 14.95 GB/s",
    speedup: "JS 대비 25.9×~27.5×",
    speedupEn: "25.9×–27.5× vs JS",
    evidencePath: "crates/studio-wasm64-drawing-core/src/tile_compositor_kernel/simd.rs",
  },
  {
    id: "wasm64-fixed",
    layerKo: "브라우저 WASM64 고정소수점 SIMD128",
    layerEn: "Browser WASM64 Fixed-Point SIMD128",
    workloadKo: "프리멀티플라이드 RGBA8 · Catmull-Rom 4,081점",
    workloadEn: "Premultiplied RGBA8 & 4,081-pt Catmull-Rom",
    measured: "543.8 MPix/s · 1.29 ns/pt",
    speedup: "JS 대비 49.6×~63.6×",
    speedupEn: "49.6×–63.6× vs JS",
    evidencePath: "crates/studio-wasm64-fast-kernels/src/simd_compositor.rs",
  },
  {
    id: "native-neon",
    layerKo: "로컬 컴패니언 네이티브 Rust NEON",
    layerEn: "Local Companion Native Rust NEON",
    workloadKo: "256×256 타일 합성 · XOR 델타 (Apple M2 Max)",
    workloadEn: "256×256 compositing & XOR delta (M2 Max)",
    measured: "1,334.9 MPix/s · XOR 32.62 GB/s",
    speedup: "스칼라 대비 6.47×~11.12×",
    speedupEn: "6.47×–11.12× vs scalar",
    evidencePath: "crates/studio-native-gpu-npu-bridge/src/simd_compositor.rs",
  },
  {
    id: "js-zero-gc",
    layerKo: "웹 JS/TS 브러시·곡선 Zero-GC 핫패스",
    layerEn: "Web JS/TS Brush & Curve Zero-GC Hot Path",
    workloadKo: "200점 스탬프 스트로크 · 512점 스무딩",
    workloadEn: "200-pt stamp stroke & 512-pt smoothing",
    measured: "63.4 µs/stroke · 힙 할당 -46.5%",
    measuredEn: "63.4 µs/stroke · heap allocation -46.5%",
    speedup: "기존 대비 2.04×~2.98×",
    speedupEn: "2.04×–2.98× vs before",
    evidencePath: "apps/web/src/domains/creator/brush/studio-brush-stamp-engine.ts",
  },
];

const HETEROGENEOUS_MATRIX: readonly HeterogeneousTargetRow[] = [
  {
    id: "webgpu-std",
    tier: "current",
    platformKo: "브라우저 표준 WebGPU · WASM64 · OPFS",
    platformEn: "Browser WebGPU · WASM64 · OPFS",
    techStack: "shader-f16 · Subgroups · OffscreenCanvas · SyncAccessHandle",
    roleKo: "설치 0으로 2D 드로잉·5패스 툰 셰이더·가상 타일 페이징 및 기기별 적응형 가드 실행",
    roleEn: "Zero-install 2D drawing, 5-pass toon shading, tile paging, and adaptive device guard.",
  },
  {
    id: "companion-isa",
    tier: "current",
    platformKo: "로컬 컴패니언 CLI · CPU ISA · 루프백 브리지",
    platformEn: "Local Companion CLI · CPU ISA · Loopback Bridge",
    techStack: "AVX-512BW / AVX2 / NEON-I8MM · Ollama · stream-pack",
    roleKo: "6대 벤더 협상·실시간 ISA 탐지·초대형 .skp/.psd 분할 스트리밍·로컬 무료 AI 연결",
    roleEn: "Runtime ISA detection, 6-vendor negotiation, large .skp/.psd chunking, and local Ollama.",
  },
  {
    id: "nvidia-dx12",
    tier: "roadmap",
    platformKo: "NVIDIA RTX · Direct3D 12 Ultimate (컴패니언 확장)",
    platformEn: "NVIDIA RTX · Direct3D 12 Ultimate (Companion Target)",
    techStack: "CUDA · TensorRT FP8 · DLSS RR/DLAA · Reflex 2 · DirectStorage",
    roleKo: "실시간 레이트레이싱 3D 광원 디노이징, 4K~8K 선화 업스케일, NVMe→GPU 직송 로드",
    roleEn: "Real-time RT 3D lighting denoising, 4K–8K lineart upscale, and NVMe-to-GPU streaming.",
  },
  {
    id: "apple-amd-intel-vulkan",
    tier: "roadmap",
    platformKo: "Apple Silicon · AMD · Intel · Vulkan 1.4 · 모바일 NPU",
    platformEn: "Apple Silicon · AMD · Intel · Vulkan 1.4 · Mobile NPU",
    techStack: "Metal 3/UMA/ANE · ROCm/FSR 4/XDNA2 · SYCL/XeSS 2 · SVE2/SME2",
    roleKo: "1-Shader(WGSL) 4-Backend 통합과 NPU 전용 웹캠 VRM 포즈·밑색 오프로드 확장",
    roleEn: "Single-WGSL 4-backend compilation plus low-power NPU webcam pose and flatting offload.",
  },
];

const LIFECYCLE_STAGES: readonly LifecycleStageRow[] = [
  {
    stage: "01–02",
    nameKo: "기획 · 대본 · 콘티",
    nameEn: "Planning · Script · Storyboard",
    levelKo: "높음 → 매우 높음",
    levelEn: "High → Very High",
    highlightKo: "작가실 7단계·1클릭 컷/대사/3D 구도 오토파일럿·세계관 3D 패널 실연결",
    highlightEn: "7-stage writer room, 1-click episode autopilot, and mounted worldview 3D panel.",
    nextStepKo: "60컷 초저지연 롱스트립 콘티 보드 & 설정 충돌 자동 감지기",
    nextStepEn: "60-cut long-strip board and automated continuity conflict detector.",
  },
  {
    stage: "03",
    nameKo: "3D 배경 · 인체 포즈",
    nameEn: "3D Sets · Character Pose",
    levelKo: "매우 높음 (선도 근접)",
    levelEn: "Very High (Near Lead)",
    highlightKo: "수밀 히어로 7종(100/100)·14종 연출 카메라·5패스 툰 셰이더·stream-pack CLI",
    highlightEn: "7 watertight heroes (100/100), 14 cameras, 5-pass toon stack, and stream-pack CLI.",
    nextStepKo: "로컬 컴패니언 초대형 .skp 스트리밍 & KTX2 VRAM 4~6× 절감",
    nextStepEn: "Companion large-.skp streaming and KTX2 GPU-compressed textures.",
  },
  {
    stage: "04–05",
    nameKo: "선화 · 밑색 · 후보정",
    nameEn: "Lineart · Flatting · Lighting",
    levelKo: "중상 → 높음 상승",
    levelEn: "Mid-High → Rising",
    highlightKo: "WASM64 SIMD(543 MPix/s)·네이티브 NEON(1.33 GPix/s)·3존 클리핑·지우개 배경 보존",
    highlightEn: "WASM64 SIMD (543 MPix/s), native NEON (1.33 GPix/s), 3-zone clipping, cream-safe eraser.",
    nextStepKo: "GPU Jump-Flooding 1ms 틈새 닫기 밑색 & 벡터 교차점 지우개",
    nextStepEn: "1ms GPU jump-flooding gap-closing flatting and vector intersection eraser.",
  },
  {
    stage: "06–07",
    nameKo: "식자 · 현지화 · 글로벌 소싱",
    nameEn: "Lettering · L10n · Global Plaza",
    levelKo: "매우 높음 → 선도 우위",
    levelEn: "Very High → Leading",
    highlightKo: "MMORPG 글로벌 소싱 광장(시차 1~2h·8개 언어)·UTF-8 BOM CSV 양방향 Diff·표준 PSD 8폴더 검수",
    highlightEn: "MMORPG global sourcing plaza (8 languages), bidirectional CSV diff, and 8-folder PSD validator.",
    nextStepKo: "FileSystemObserver 로컬 .psd 자동 핫리로드 & 다국어 말풍선 리플로우",
    nextStepEn: "Local .psd folder hot-reload and multilingual balloon auto-reflow.",
  },
  {
    stage: "08–10",
    nameKo: "저작권 · 슬라이싱 · 연재 운영",
    nameEn: "Rights BOM · Delivery · Ops",
    levelKo: "선도 우위",
    levelEn: "Market Leading",
    highlightKo: "출고 전 Rights BOM 게이트·14일 연재 병목 경보·SHA-256 납품 영수증·월 크레딧 원장",
    highlightEn: "Pre-export Rights BOM gate, 14-day bottleneck planner, SHA-256 receipts, and credit ledger.",
    nextStepKo: "C2PA v2.1 공개 신뢰 체인 서명 & 병목→광장 긴급 대타 자동 연동",
    nextStepEn: "C2PA v2.1 public trust signing and bottleneck-to-plaza sub-party trigger.",
  },
  {
    stage: "11–12",
    nameKo: "숏폼·팬덤 분석 · 단행본·2차 IP 확장",
    nameEn: "Shorts · Fandom · Print & IP Extension",
    levelKo: "높음 → 선도 확장",
    levelEn: "High → Expanding Lead",
    highlightKo: "Remotion 9:16 숏폼·페이지 가이드·IP 딜룸 정산 시뮬레이터·단행본/PDF 내보내기 연결",
    highlightEn: "Remotion 9:16 promo clips, IP dealroom ledger simulator, and print/PDF export tools.",
    nextStepKo: "독자 스크롤 이탈 분석 피드백 루프 · Typst B6 단행본 자동 조판 · OPDS/ActivityPub 직접 유통",
    nextStepEn: "Scroll drop-off analytics loop, Typst B6 print layout, and OPDS/ActivityPub direct feed.",
  },
];

export interface HardwareAccelerationEvidenceSectionProps {
  readonly className?: string;
}

/**
 * IR·기술 실사 대응용 하드웨어 가속 실측치 및 웹툰 10단계 공정 정합성 근거 섹션.
 * 현재 실측(Current Measured)과 컴패니언 네이티브 확장 목표(Target)를 엄격히 분리해 표기한다.
 */
export function HardwareAccelerationEvidenceSection({
  className = "",
}: HardwareAccelerationEvidenceSectionProps): ReactElement {
  const lang = useI18n((state) => state.lang);
  const isEn = lang === "en";
  const [activeTab, setActiveTab] = useState<EvidenceTabId>("hardware");

  return (
    <section
      data-testid="hardware-acceleration-evidence-section"
      aria-labelledby="hardware-acceleration-evidence-title"
      className={`rounded-[2rem] border border-line/75 bg-panel/75 p-5 text-fg shadow-sm [word-break:keep-all] sm:p-7 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
            <Cpu className="size-4 shrink-0" aria-hidden="true" />
            {isEn
              ? "IR & TECHNICAL DUE-DILIGENCE EVIDENCE"
              : "IR · 기술 실사 대응 하드웨어 가속 & 10단계 공정 근거"}
          </p>
          <h2
            id="hardware-acceleration-evidence-title"
            className="mt-2 font-display text-2xl font-bold tracking-tight text-fg [text-wrap:balance] sm:text-3xl"
          >
            {isEn
              ? "Measured SIMD/WASM64 throughput, heterogeneous GPU/NPU roadmap & 10-stage workflow parity"
              : "실측 WASM64·SIMD 성능, GPU·NPU 아키텍처 및 웹툰 10단계 공정 정합성"}
          </h2>
          <p className="mt-2 text-sm leading-7 text-fg-2">
            {isEn
              ? "Current browser/native benchmarks are strictly separated from companion native-SDK targets (CUDA/DLSS/ROCm/MetalFX/DirectStorage) so investors and studio TDs can verify every claim."
              : "현재 저장소에서 실측 검증된 수치(Current)와 로컬 컴패니언 네이티브 확장 대상(CUDA·DLSS·ROCm·MetalFX·DirectStorage, Target)을 명확히 분리해 기록했습니다."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/about/technology/deck/ppt"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-bold text-on-accent transition-opacity duration-150 hover:opacity-90"
          >
            <Presentation className="size-4 shrink-0" aria-hidden="true" />
            <span>{isEn ? "Open 10-slide PPT deck" : "10슬라이드 PPT 발표 모드"}</span>
          </Link>
          <Link
            href="/about/technology/benchmarks"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-fg"
          >
            <span>{isEn ? "20 benchmark pages" : "20개 벤치마크 허브"}</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={isEn ? "Evidence views" : "기술 실사 근거 보기 전환"}
        className="mt-5 flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "hardware"}
          onClick={() => setActiveTab("hardware")}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === "hardware"
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-card text-fg-2 hover:text-fg"
          }`}
        >
          <Zap className="size-4 shrink-0" aria-hidden="true" />
          <span>{isEn ? "Hardware & SIMD Benchmarks" : "하드웨어 가속 실측 · GPU/NPU 아키텍처"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "lifecycle"}
          onClick={() => setActiveTab("lifecycle")}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === "lifecycle"
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-card text-fg-2 hover:text-fg"
          }`}
        >
          <Layers className="size-4 shrink-0" aria-hidden="true" />
          <span>{isEn ? "10-Stage Webtoon Parity" : "웹툰 10단계 실무 공정 정합성"}</span>
        </button>
      </div>

      {activeTab === "hardware" ? (
        <div className="mt-5 space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            {MEASURED_KERNELS.map((item) => (
              <article
                key={item.id}
                className="flex flex-col justify-between gap-2 rounded-2xl border border-line/75 bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-fg">
                    {isEn ? item.layerEn : item.layerKo}
                  </h3>
                  <span className="rounded-md border border-good/35 bg-good/10 px-2 py-0.5 text-xs font-bold text-good">
                    {isEn ? "Current · Measured" : "현재 실측"}
                  </span>
                </div>
                <p className="text-xs text-fg-2">{isEn ? item.workloadEn : item.workloadKo}</p>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line/60 pt-2">
                  <span className="font-display text-sm font-bold tabular-nums text-accent">
                    {isEn ? (item.measuredEn ?? item.measured) : item.measured}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-fg">
                    {isEn ? item.speedupEn : item.speedup}
                  </span>
                </div>
                <details className="border-t border-line/40 pt-1.5">
                  <summary className="cursor-pointer text-xs font-medium text-fg-3 hover:text-fg">
                    {isEn ? "Technical citation (source path)" : "기술 근거 보기 (구현 파일)"}
                  </summary>
                  <p className="mt-1 truncate font-mono text-xs text-fg-3">{item.evidencePath}</p>
                </details>
              </article>
            ))}
          </div>

          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 근거표의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
          <div tabIndex={0} role="region" aria-label={isEn ? "Hardware acceleration evidence table" : "하드웨어 가속 근거표"} className="overflow-x-auto rounded-2xl border border-line/75 bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-panel/70 text-xs font-bold text-fg-2">
                  <th className="px-4 py-2.5">{isEn ? "Status" : "구분"}</th>
                  <th className="px-4 py-2.5">{isEn ? "Execution Tier" : "실행 계층 · 플랫폼"}</th>
                  <th className="px-4 py-2.5">{isEn ? "Hardware / API Stack" : "핵심 명령어·API 스택"}</th>
                  <th className="px-4 py-2.5">{isEn ? "Webtoon Workload Role" : "웹툰 제작 역할"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {HETEROGENEOUS_MATRIX.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-bold ${
                          row.tier === "current"
                            ? "border-good/35 bg-good/10 text-good"
                            : "border-line bg-panel text-fg-2"
                        }`}
                      >
                        {row.tier === "current"
                          ? isEn
                            ? "Current"
                            : "현재 구현"
                          : isEn
                            ? "Companion Roadmap"
                            : "컴패니언 확장"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-fg">
                      {isEn ? row.platformEn : row.platformKo}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fg-2">{row.techStack}</td>
                    <td className="px-4 py-3 leading-5 text-fg-2">
                      {isEn ? row.roleEn : row.roleKo}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 근거표의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
        <div tabIndex={0} role="region" aria-label={isEn ? "Hardware acceleration evidence table" : "하드웨어 가속 근거표"} className="mt-5 overflow-x-auto rounded-2xl border border-line/75 bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <table className="w-full min-w-[660px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-panel/70 text-xs font-bold text-fg-2">
                <th className="px-4 py-2.5">{isEn ? "Stage" : "단계"}</th>
                <th className="px-4 py-2.5">{isEn ? "Webtoon Process" : "실제 웹툰 공정"}</th>
                <th className="px-4 py-2.5">{isEn ? "Parity Tier" : "정합성 등급"}</th>
                <th className="px-4 py-2.5">{isEn ? "Implemented Evidence" : "현재 구현 근거"}</th>
                <th className="px-4 py-2.5">{isEn ? "Next Leadership Milestone" : "선도 우위 고도화 목표"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {LIFECYCLE_STAGES.map((row) => (
                <tr key={row.stage}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono font-bold tabular-nums text-accent">
                    {row.stage}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold text-fg">
                    {isEn ? row.nameEn : row.nameKo}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
                      <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
                      {isEn ? row.levelEn : row.levelKo}
                    </span>
                  </td>
                  <td className="px-4 py-3 leading-5 text-fg-2">
                    {isEn ? row.highlightEn : row.highlightKo}
                  </td>
                  <td className="px-4 py-3 leading-5 text-fg-3">
                    {isEn ? row.nextStepEn : row.nextStepKo}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

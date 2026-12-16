/**
 * [자료 안내] 기술 PPT 덱 10장의 영상판이다. 슬라이드 제목·순서의 단일 출처는 legal/technology/tech-presentation-deck-data.ts이며, 이 파일에 제목을 복제하지 않는다. 발표 대표본은 /about/technology/deck/ppt.
 */

import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export type TechDeckClipVisualKind =
  | "architecture-layers"
  | "workflow-8-stage"
  | "canvas-xray-stack"
  | "five-pass-npr"
  | "local-first-storage"
  | "spatial-plaza-rings"
  | "buffer-curve-14d"
  | "hybrid-ai-routing"
  | "compliance-shield-matrix"
  | "five-device-ecosystem";

export interface TechDeckClipMetric {
  readonly value: string;
  readonly label: string;
  readonly status: "current" | "target";
}

export interface TechDeckClipSlide {
  readonly id: string;
  readonly slideNumber: number;
  readonly kicker: string;
  readonly title: string;
  readonly subtitle: string;
  readonly visualKind: TechDeckClipVisualKind;
  readonly nodes: readonly [string, string, string, string];
  readonly metrics: readonly [TechDeckClipMetric, TechDeckClipMetric, TechDeckClipMetric];
  readonly takeaway: string;
  readonly route: string;
}

export type TechDeckPresentationClipProps = {
  readonly reducedMotion?: boolean;
  readonly showPresenterFooter?: boolean;
};

export const TECH_DECK_CLIP_WIDTH = 1920;
export const TECH_DECK_CLIP_HEIGHT = 1080;
export const TECH_DECK_CLIP_FPS = 30;
export const TECH_DECK_SLIDE_DURATION_FRAMES = 180;

/** Calm Atelier 1920×1080 프레젠테이션 팔레트 (네온·보라 배제, 프로젝터/인쇄 고대비). */
const ATELIER = {
  paper: "#FAF8F3",
  linen: "#F3F0E8",
  card: "#FFFFFF",
  forest: "#1F4435",
  forestSoft: "rgba(31, 68, 53, 0.10)",
  forestMid: "rgba(31, 68, 53, 0.24)",
  sage: "#2E6F52",
  ochre: "#9A6700",
  ochreSoft: "rgba(154, 103, 0, 0.12)",
  slate: "#2D5A7B",
  ink: "#1B2621",
  ink2: "#43524A",
  ink3: "#5D6D65",
  border: "rgba(34, 62, 48, 0.14)",
  grid: "rgba(34, 62, 48, 0.05)",
} as const;

export const TECH_DECK_CLIP_SLIDES: readonly TechDeckClipSlide[] = [
  {
    id: "unified-architecture",
    slideNumber: 1,
    kicker: "01 · UNIFIED ARCHITECTURE",
    title: "ToonStudio v2 통합 스튜디오 아키텍처",
    subtitle: "원본은 로컬 기기에, 협업은 엣지에, 원장은 서울 API에 두는 4계층 단일 권위 구조",
    visualKind: "architecture-layers",
    nodes: ["로컬 엔진 · OPFS", "3D · AI 브리지", "Cloudflare 실시간", "서울 onpod 원장 API"],
    metrics: [
      { value: "4계층", label: "단일 권위 분리", status: "current" },
      { value: "≥ 82%", label: "캔버스 뷰포트 비중", status: "current" },
      { value: "0초 대기", label: "게스트 즉시 진입", status: "current" },
    ],
    takeaway: "작업 종류마다 단일 권위를 두어 API 휴면이나 네트워크 단절에도 원고 원본을 잃지 않습니다.",
    route: "/about/technology/architecture",
  },
  {
    id: "role-workflow-pipeline",
    slideNumber: 2,
    kicker: "02 · PRODUCTION PIPELINE",
    title: "직군별 8단계 웹툰 제작 파이프라인",
    subtitle: "기획·대본·콘티·작화·3D·협업 광장·검수·식자·납품을 하나의 프로젝트에서 연결",
    visualKind: "workflow-8-stage",
    nodes: ["01–02 기획 · 대본", "03–04 콘티 · 작화/3D", "05–06 협업 · Rights BOM", "07–08 식자 · 납품 운영"],
    metrics: [
      { value: "8단계", label: "연속 제작 공정", status: "current" },
      { value: "6직군", label: "1인 작가~PD 뷰", status: "current" },
      { value: "단일 원고", label: "파일 재전송 제거", status: "current" },
    ],
    takeaway: "대본 수정과 컷 검수 핀이 같은 작품 트리에 묶여 직군 간 인수인계 누락을 줄입니다.",
    route: "/about/workflow",
  },
  {
    id: "canvas-wasm-webgpu",
    slideNumber: 3,
    kicker: "03 · 2D DRAWING ENGINE",
    title: "2D 브러시 · WASM64 SIMD · WebGPU/Skia 캔버스",
    subtitle: "포인터 입력 예측부터 Rust/WASM 타일 합성·GPU 출력까지 4단 고속 드로잉 파이프라인",
    visualKind: "canvas-xray-stack",
    nodes: ["L1 포인터 예측·필압", "L2 Rust/WASM64 커널", "L3 Dirty-Tile 캐시", "L4 WebGPU · Canvas2D"],
    metrics: [
      { value: "4-Tier", label: "입력→커널→타일→GPU", status: "current" },
      { value: "WASM64", label: "SIMD 대용량 가속 확장", status: "target" },
      { value: "WebGPU", label: "Canvas2D 자동 폴백", status: "current" },
    ],
    takeaway: "변경된 타일만 부분 합성하고 WebGPU 미지원 기기에서도 Canvas2D로 끊김 없이 이어집니다.",
    route: "/about/technology/benchmarks/brushes",
  },
  {
    id: "threed-npr-shader",
    slideNumber: 4,
    kicker: "04 · 3D & TOON SHADING",
    title: "3D 배경 · VRM 포즈 · 수밀(Manifold 0) & 5패스 툰 셰이더",
    subtitle: "glbforge 수밀 검증을 통과한 한국 웹툰 히어로 에셋 7종과 5패스 NPR 선화 추출",
    visualKind: "five-pass-npr",
    nodes: ["Manifold 0 히어로 7종", "VRM 포저 · 14 카메라", "Base · Cel · Rim · Spec", "Contour Ink 2D 출력"],
    metrics: [
      { value: "Manifold 0", label: "비다양체 결함 0 검증", status: "current" },
      { value: "5-Pass NPR", label: "선화·셀 음영 분리", status: "current" },
      { value: "14 프리셋", label: "연출 카메라 · 256MiB 가드", status: "current" },
    ],
    takeaway: "수밀 검증된 3D 배경을 5패스 툰 셰이더로 통과시켜 2D 컷에 자연스럽게 합칩니다.",
    route: "/studio/bg3d",
  },
  {
    id: "local-first-opfs",
    slideNumber: 5,
    kicker: "05 · LOCAL-FIRST AUTHORITY",
    title: "로컬 우선 저장(SQLite WASM + OPFS) & 오프라인 1,065+ 도구",
    subtitle: "기기 저장소에 먼저 확정 기록하고, 온라인 복귀 시 변경 청크만 증분 동기화",
    visualKind: "local-first-storage",
    nodes: ["SQLite WASM 메타", "OPFS 레이어 타일 금고", "오프라인 1,065+ 도구", "선택적 R2 증분 동기화"],
    metrics: [
      { value: "OPFS + SQLite", label: "로컬 원본 정본", status: "current" },
      { value: "1,065+ 도구", label: "창작·리서치 카탈로그", status: "current" },
      { value: "0 유실 설계", label: "스냅샷 · 휴지통 복구", status: "current" },
    ],
    takeaway: "비행기 모드나 API 점검 중에도 원고 편집과 로컬 내보내기가 중단되지 않습니다.",
    route: "/about/technology/infrastructure",
  },
  {
    id: "global-sourcing-plaza",
    slideNumber: 6,
    kicker: "06 · GLOBAL COLLABORATION",
    title: "글로벌 MMORPG 인력 소싱 광장 & 원격 어시스턴트 브리지",
    subtitle: "가상 작업실 광장·최소권한 팀 합류(현재)에서 글로벌 원격 어시스턴트 브리지(목표)로 확장",
    visualKind: "spatial-plaza-rings",
    nodes: ["가상 스튜디오 광장", "구인 · 포트폴리오 탐색", "회차·레이어 최소권한", "목표: 글로벌 정산 브리지"],
    metrics: [
      { value: "공간 광장", label: "아바타 협업 무대", status: "current" },
      { value: "역할 권한", label: "담당 범위 격리 초대", status: "current" },
      { value: "글로벌 브리지", label: "동남아·해외 어시 연계", status: "target" },
    ],
    takeaway: "외부 어시스턴트에게 담당 회차·레이어만 열어 보안을 지키면서 팀을 빠르게 꾸립니다.",
    route: "/collaborate",
  },
  {
    id: "bottleneck-sha256-ops",
    slideNumber: 7,
    kicker: "07 · SERIALIZATION OPS",
    title: "연재 병목 예측(14일 버퍼) · 마일스톤 · SHA-256 납품 검증",
    subtitle: "마감 14일 전 지체 구간을 조기 포착하고 최종 납품 패키지를 SHA-256으로 검증",
    visualKind: "buffer-curve-14d",
    nodes: ["8단계 마일스톤 집계", "D-14 병목 조기 경보", "원고 좌표 고정 검수 핀", "SHA-256 납품 해시 봉인"],
    metrics: [
      { value: "14일 버퍼", label: "조기 경보 기준선", status: "current" },
      { value: "SHA-256", label: "납품 파일 무결성", status: "current" },
      { value: "속도 예측", label: "팀 누적 속도 자동 학습", status: "target" },
    ],
    takeaway: "마감 직전 휴재 위기를 2주 전에 감지하고 객관적인 SHA-256 지문으로 납품을 마감합니다.",
    route: "/production/projects",
  },
  {
    id: "hybrid-ai-ollama-gpu",
    slideNumber: 8,
    kicker: "08 · ZERO-COST AI ROUTING",
    title: "하이브리드 AI 라우팅 · 집 PC 유휴 GPU · 로컬 Ollama 0원 오프로드",
    subtitle: "WebGPU와 로컬 PC Ollama를 우선 사용해 원고 외부 전송 0바이트·추론 비용 ₩0 구현",
    visualKind: "hybrid-ai-routing",
    nodes: ["1순위 브라우저 WebGPU", "2순위 집 PC Ollama ₩0", "3순위 BYOK · 무료 티어", "4순위 크레딧 · 5% 가드"],
    metrics: [
      { value: "₩0 로컬", label: "WebGPU · Ollama 우선", status: "current" },
      { value: "0 Byte", label: "로컬 실행 외부 전송", status: "current" },
      { value: "5% 가드", label: "공용 GPU 독점 방지", status: "current" },
    ],
    takeaway: "미공개 시놉시스와 대사는 내 PC 안에서만 처리하고 공용 GPU는 공정 상한으로 보호합니다.",
    route: "/integrations",
  },
  {
    id: "rights-bom-compliance",
    slideNumber: 9,
    kicker: "09 · TRUST & COMPLIANCE",
    title: "Rights BOM 저작권 사전 검수 · PIPA · AI 기본법 안전망",
    subtitle: "출하 전 폰트·3D·소재·AI 생성물 권리를 자동 대조해 상업 연재 리스크를 선제 차단",
    visualKind: "compliance-shield-matrix",
    nodes: ["폰트 · 3D Rights BOM", "PIPA 최소 수집 · 로컬", "AI 기본법 투명 표기", "사람 최종 승인 게이트"],
    metrics: [
      { value: "Rights BOM", label: "출하 전 라이선스 대조", status: "current" },
      { value: "PIPA 준수", label: "기기 원본 · 토큰 격리", status: "current" },
      { value: "AI 기본법", label: "보조 이력 · 사람 승인", status: "current" },
    ],
    takeaway: "상업 라이선스 누락을 내보내기 직전 화면에서 먼저 막고 감사 가능한 명세를 남깁니다.",
    route: "/about/technology/licenses",
  },
  {
    id: "multidevice-open-ecosystem",
    slideNumber: 10,
    kicker: "10 · CONTINUITY & OPEN ECOSYSTEM",
    title: "멀티디바이스 연속성 & 개방형 생태계(MCP · CLI · 스킬)",
    subtitle: "PC·태블릿·폰·워치·E-Ink 5기기 스펙트럼과 STDIO MCP · CLI · 표준 파일 왕복",
    visualKind: "five-device-ecosystem",
    nodes: ["PC · 태블릿 작화", "폰 · 워치 컴패니언", "목표: E-Ink 대본 검토", "MCP · CLI · PSD/GLB/VRM"],
    metrics: [
      { value: "5 디바이스", label: "연속 작업 스펙트럼", status: "current" },
      { value: "MCP · CLI", label: "에이전트 스킬 개방", status: "current" },
      { value: "표준 왕복", label: "PSD · CLIP · GLB · VRM", status: "current" },
    ],
    takeaway: "폐쇄형 포맷에 가두지 않고 모든 기기와 AI 에이전트, 기존 스튜디오 자산을 하나로 잇습니다.",
    route: "/integrations",
  },
];

export const TECH_DECK_TOTAL_FRAMES =
  TECH_DECK_CLIP_SLIDES.length * TECH_DECK_SLIDE_DURATION_FRAMES;

export function slideIndexForDeckFrame(frame: number): number {
  const clamped = Math.max(0, Math.min(TECH_DECK_TOTAL_FRAMES - 1, Math.floor(frame)));
  return Math.min(
    TECH_DECK_CLIP_SLIDES.length - 1,
    Math.floor(clamped / TECH_DECK_SLIDE_DURATION_FRAMES),
  );
}

export function frameForDeckSlideIndex(slideIndex: number): number {
  const clamped = Math.max(0, Math.min(TECH_DECK_CLIP_SLIDES.length - 1, Math.floor(slideIndex)));
  return clamped * TECH_DECK_SLIDE_DURATION_FRAMES;
}

export type TechDeckPresentationFrameViewProps = TechDeckPresentationClipProps & {
  readonly frame: number;
  readonly fps: number;
};

/** 프레임 번호만으로 1920×1080 Calm Atelier PPT 슬라이드를 결정론적으로 렌더한다. */
export function TechDeckPresentationFrameView({
  frame,
  fps,
  reducedMotion = false,
  showPresenterFooter = true,
}: TechDeckPresentationFrameViewProps) {
  const safeFps = fps > 0 ? fps : TECH_DECK_CLIP_FPS;
  const slideIndex = slideIndexForDeckFrame(frame);
  const slide = TECH_DECK_CLIP_SLIDES[slideIndex] ?? TECH_DECK_CLIP_SLIDES[0];
  const localFrame = Math.max(0, frame - slideIndex * TECH_DECK_SLIDE_DURATION_FRAMES);
  const slideProgress = Math.min(1, localFrame / TECH_DECK_SLIDE_DURATION_FRAMES);

  const entranceOpacity = reducedMotion
    ? 1
    : interpolate(localFrame, [0, 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const entranceY = reducedMotion
    ? 0
    : interpolate(localFrame, [0, 16], [18, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cardSpring = reducedMotion
    ? 1
    : spring({
        frame: Math.max(0, localFrame - 6),
        fps: safeFps,
        config: { damping: 20, stiffness: 150, mass: 0.8 },
      });

  const activeNodeIdx = Math.min(
    slide.nodes.length - 1,
    Math.floor((localFrame / TECH_DECK_SLIDE_DURATION_FRAMES) * slide.nodes.length),
  );

  return (
    <div
      data-tech-deck-clip-frame={frame}
      data-tech-deck-slide-id={slide.id}
      data-tech-deck-slide-number={slide.slideNumber}
      style={{
        position: "relative",
        width: TECH_DECK_CLIP_WIDTH,
        height: TECH_DECK_CLIP_HEIGHT,
        backgroundColor: ATELIER.paper,
        backgroundImage: `linear-gradient(to right, ${ATELIER.grid} 1px, transparent 1px), linear-gradient(to bottom, ${ATELIER.grid} 1px, transparent 1px)`,
        backgroundSize: "48px 48px",
        color: ATELIER.ink,
        fontFamily:
          '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
        boxSizing: "border-box",
        padding: "56px 72px 48px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        overflow: "hidden",
      }}
    >
      {/* 상단 슬라이드 헤더 */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `1.5px solid ${ATELIER.border}`,
          paddingBottom: 22,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: 999,
              backgroundColor: ATELIER.forestSoft,
              border: `1.5px solid ${ATELIER.forestMid}`,
              color: ATELIER.forest,
              fontSize: 19,
              fontWeight: 800,
              letterSpacing: "0.08em",
            }}
          >
            {slide.kicker}
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, color: ATELIER.ink3 }}>
            TOONSTUDIO ARCHITECTURE DECK · CALM ATELIER
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span
            style={{
              padding: "8px 16px",
              borderRadius: 12,
              backgroundColor: ATELIER.linen,
              border: `1px solid ${ATELIER.border}`,
              fontSize: 18,
              fontWeight: 700,
              color: ATELIER.ink2,
            }}
          >
            {slide.route}
          </span>
          <span style={{ fontSize: 28, fontWeight: 900, color: ATELIER.forest }}>
            {String(slide.slideNumber).padStart(2, "0")} / {String(TECH_DECK_CLIP_SLIDES.length).padStart(2, "0")}
          </span>
        </div>
      </div>

      {/* 본문 2단 레이아웃 */}
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1.08fr 0.92fr",
          gap: 44,
          alignItems: "center",
          padding: "32px 0",
          opacity: entranceOpacity,
          transform: `translateY(${entranceY}px)`,
        }}
      >
        {/* 좌측: 구조 노드 시각 패널 */}
        <div
          style={{
            height: 620,
            borderRadius: 28,
            backgroundColor: ATELIER.card,
            border: `2px solid ${ATELIER.border}`,
            boxShadow: "0 20px 52px rgba(27, 38, 33, 0.08)",
            padding: 36,
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            transform: `scale(${(0.96 + 0.04 * cardSpring).toFixed(4)})`,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: ATELIER.forest, letterSpacing: "0.06em" }}>
              ARCHITECTURE DIAGRAM · {slide.visualKind.toUpperCase()}
            </span>
            <span
              style={{
                padding: "5px 14px",
                borderRadius: 999,
                backgroundColor: ATELIER.linen,
                fontSize: 15,
                fontWeight: 700,
                color: ATELIER.ink2,
              }}
            >
              SLIDE {slide.slideNumber}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
            {slide.nodes.map((node, idx) => {
              const isHighlighted = idx === activeNodeIdx;
              return (
                <div
                  key={node}
                  style={{
                    borderRadius: 20,
                    padding: "28px 24px",
                    backgroundColor: isHighlighted ? ATELIER.forest : ATELIER.linen,
                    color: isHighlighted ? ATELIER.paper : ATELIER.ink,
                    border: `2px solid ${isHighlighted ? ATELIER.forest : ATELIER.border}`,
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  <span
                    style={{
                      fontSize: 15,
                      fontWeight: 800,
                      letterSpacing: "0.08em",
                      color: isHighlighted ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
                    }}
                  >
                    NODE 0{idx + 1}
                  </span>
                  <span
                    style={{
                      fontSize: 25,
                      fontWeight: 800,
                      lineHeight: 1.3,
                      wordBreak: "keep-all",
                    }}
                  >
                    {node}
                  </span>
                </div>
              );
            })}
          </div>

          <div
            style={{
              borderRadius: 18,
              backgroundColor: ATELIER.linen,
              border: `1px solid ${ATELIER.border}`,
              padding: "18px 24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 700, color: ATELIER.ink2, wordBreak: "keep-all" }}>
              {slide.takeaway}
            </span>
          </div>
        </div>

        {/* 우측: 제목 · 핵심 지표 3종 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: 52,
                fontWeight: 900,
                lineHeight: 1.2,
                letterSpacing: "-0.025em",
                wordBreak: "keep-all",
                color: ATELIER.ink,
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: "20px 0 0",
                fontSize: 24,
                fontWeight: 500,
                lineHeight: 1.55,
                wordBreak: "keep-all",
                color: ATELIER.ink2,
              }}
            >
              {slide.subtitle}
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {slide.metrics.map((metric) => {
              const isTarget = metric.status === "target";
              return (
                <div
                  key={metric.label}
                  style={{
                    borderRadius: 20,
                    backgroundColor: ATELIER.card,
                    border: `1.5px solid ${ATELIER.border}`,
                    padding: "20px 24px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 18,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 900, color: ATELIER.forest, fontVariantNumeric: "tabular-nums" }}>
                      {metric.value}
                    </div>
                    <div style={{ marginTop: 4, fontSize: 19, fontWeight: 700, color: ATELIER.ink2 }}>
                      {metric.label}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: "7px 14px",
                      borderRadius: 999,
                      fontSize: 15,
                      fontWeight: 800,
                      backgroundColor: isTarget ? ATELIER.ochreSoft : ATELIER.forestSoft,
                      color: isTarget ? ATELIER.ochre : ATELIER.forest,
                    }}
                  >
                    {isTarget ? "향후 목표" : "현재 구현"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 발표자 진행 바 */}
      {showPresenterFooter ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            {TECH_DECK_CLIP_SLIDES.map((item, idx) => {
              const isPast = idx < slideIndex;
              const isCurrent = idx === slideIndex;
              return (
                <div
                  key={item.id}
                  style={{
                    flex: 1,
                    height: 8,
                    borderRadius: 999,
                    backgroundColor: "rgba(34, 62, 48, 0.14)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: isPast ? "100%" : isCurrent ? `${Math.round(slideProgress * 100)}%` : "0%",
                      height: "100%",
                      backgroundColor: ATELIER.forest,
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 16,
              fontWeight: 700,
              color: ATELIER.ink3,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <span>현재 구현(Current)과 향후 목표(Target)를 정직하게 구분해 기록한 기술 발표 덱</span>
            <span>ToonStudio · Remotion 1920×1080 · {safeFps}fps</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 1920×1080 30fps 10슬라이드 기술 아키텍처 Remotion 컴포지션. */
export function TechDeckPresentationClip({
  reducedMotion = false,
  showPresenterFooter = true,
}: TechDeckPresentationClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      <TechDeckPresentationFrameView
        frame={frame}
        fps={fps}
        reducedMotion={reducedMotion}
        showPresenterFooter={showPresenterFooter}
      />
    </AbsoluteFill>
  );
}

/**
 * [자료 안내] 부록 클립(미연결)이다. 기술 발표 대표본은 엔지니어링 세미나 덱 28장(/about/technology/deck)이며, 이 클립은 그 부록 챕터 후보로 유지한다. 웹 앱 사용처가 생기기 전까지 발표 순서에 넣지 않는다.
 */

import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

import type {
  TechDeepDiveMetric,
  TechDeepDiveSlide,
  TechDeepDiveVisual,
} from "./TechCodeDeepDiveClip";

/**
 * 시스템 심화 덱 (TechCodeDeepDiveClip의 후속).
 * 렌더러 원장·포맷 등급·저장 복구·협업 동기화·배포 인프라·검증 게이트를 다룬다.
 * 슬라이드마다 근거 파일·문서(source)를 함께 싣는다.
 */

export type TechSystemsDeepDiveClipProps = {
  readonly reducedMotion?: boolean;
  readonly showPresenterFooter?: boolean;
};

export const TECH_SYSTEMS_DEEP_DIVE_CLIP_WIDTH = 1920;
export const TECH_SYSTEMS_DEEP_DIVE_CLIP_HEIGHT = 1080;
export const TECH_SYSTEMS_DEEP_DIVE_CLIP_FPS = 30;
export const TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES = 180;

/** Calm Atelier 1920×1080 프레젠테이션 팔레트 (TechDeck과 동일). */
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

export const TECH_SYSTEMS_DEEP_DIVE_SLIDES: readonly TechDeepDiveSlide[] = [
  {
    id: "renderer-roles",
    slideNumber: 1,
    kicker: "01 · RENDERER ROLES",
    title: "렌더러 역할 원장 — 엔진 20개를 한 장에",
    subtitle: "어떤 엔진이 무엇을 맡는지: 원장이 정하고, 자동 폴백은 하지 않는다",
    visual: {
      kind: "node-grid",
      nodes: ["Vello · 문서 엔진 승격", "Konva · 2D 문서 입력 권위", "Hokusai WASM · 자연매체", "Skia · CanvasKit · ThorVG"],
    },
    metrics: [
      { value: "20개 엔진", label: "원장에 등록된 렌더러", status: "current" },
      { value: "폴백 금지", label: "자동 엔진 폴백 금지 (ADR-0018)", status: "current" },
      { value: "1개 원장", label: "renderer-roles.ts가 단일 권위", status: "current" },
    ],
    takeaway: "엔진이 실패하면 조용히 다른 엔진으로 바꾸지 않고, 실패를 그대로 보여 줍니다.",
    route: "/studio",
    source: "packages/studio-engine-registry/src/renderer-roles.ts · docs/adr/0018-no-automatic-engine-fallback-vello-primary.md",
  },
  {
    id: "format-grades",
    slideNumber: 2,
    kicker: "02 · FORMAT GRADES",
    title: "포맷 호환성 — 등급으로 읽는다",
    subtitle: "N·A·B·C·D·P·X 7등급: 무엇을 잃고 무엇을 지키는지 먼저 말한다",
    visual: {
      kind: "node-grid",
      nodes: ["glTF · GLB — A 직접 지원", "VRM 1.0 — A", "STEP · IGES — B 부분", "SKP — B Worker 변환"],
    },
    metrics: [
      { value: "7개 등급", label: "Native부터 미지원까지", status: "current" },
      { value: ".toon3d", label: "ZIP64 authoring 패키지", status: "current" },
      { value: "Rights BOM", label: "출처·라이선스 추적", status: "current" },
    ],
    takeaway: "가져오기 전에 등급을 보고, 잃는 것이 무엇인지 먼저 확인합니다.",
    route: "/studio/bg3d",
    source: "STUDIO_3D_DCC_MANUAL.md §7·§13",
  },
  {
    id: "save-recovery",
    slideNumber: 3,
    kicker: "03 · SAVE & RECOVERY",
    title: "저장·복구 — 7단계 우선순위로 거짓 안심을 막는다",
    subtitle: "readonly부터 saved까지: 가장 위험하고 행동이 필요한 상태가 이긴다",
    visual: {
      kind: "pipeline-flow",
      steps: ["SQLite WASM + OPFS", "스냅샷 · 체크포인트", "휴지통 복구", "3-Way 병합", "출고 프리플라이트"],
    },
    metrics: [
      { value: "7단계 우선순위", label: "readonly > failed > offline > … > saved", status: "current" },
      { value: "3-Way 병합", label: "충돌 경로를 명시해 합친다", status: "current" },
      { value: "3초 진입", label: "캔버스 진입 목표 (제품 원칙)", status: "target" },
    ],
    takeaway: "저장 상태를 낙관적으로 꾸미지 않고, 위험한 상태일수록 먼저 알립니다.",
    route: "/studio",
    source: "apps/web/src/domains/creator/project/workspace-three-way-merge.ts · studio-save-recovery-ux.ts · PRODUCT.md",
  },
  {
    id: "collab-sync",
    slideNumber: 4,
    kicker: "04 · COLLAB & SYNC",
    title: "협업·동기화 — 로컬 폴더와 클라우드를 양방향으로",
    subtitle: "충돌은 조용히 덮지 않고 명시적으로 검토해 해결한다",
    visual: {
      kind: "node-grid",
      nodes: ["6패스 CRDT 번들", "desktop-sync 양방향", "충돌 명시적 검토", "Socket.IO 실시간"],
    },
    metrics: [
      { value: "6패스", label: "CRDT·에셋 저장 계약 (migration 0121)", status: "current" },
      { value: "3개 클라우드", label: "Drive·Dropbox·OneDrive", status: "current" },
      { value: "양방향", label: "로컬 폴더 ↔ 클라우드", status: "current" },
    ],
    takeaway: "동기화는 덮어쓰기가 아니라 비교·분류·검토의 순서로 진행합니다.",
    route: "/production",
    source: "ARCHITECTURE.md §3.3·§3.5 (migration 0121)",
  },
  {
    id: "deploy-infra",
    slideNumber: 5,
    kicker: "05 · DEPLOY & INFRA",
    title: "배포·인프라 — 정적 웹과 서울 API",
    subtitle: "Cloudflare가 웹을, 서울 onpod가 API·DB 원장을 맡는다",
    visual: {
      kind: "layer-stack",
      layers: [
        "Cloudflare Static Assets — www.toonstudio.cloud",
        "apex 리다이렉트 Worker",
        "onpod 서울 API · DB — toonstudio-api",
        "R2 대형 에셋 — bundle-v2 sha256 키",
        "GHCR 컨테이너 이미지 — Core API",
      ],
    },
    metrics: [
      { value: "서울 원장", label: "toonstudio-api.onpod.ai", status: "current" },
      { value: "R2 sha256 키", label: "내용 주소 immutable 캐시", status: "current" },
      { value: "스모크 필수", label: "배포 후 스모크·롤백 안내", status: "current" },
    ],
    takeaway: "배포 단위마다 승인 범위가 정해져 있고, 범위 밖 변경은 별도 승인이 필요합니다.",
    route: "/about/technology/infrastructure",
    source: "ARCHITECTURE.md §8 · AGENTS.md §8 · deploy/DEPLOY_MANIFEST.json",
  },
  {
    id: "verify-gates",
    slideNumber: 6,
    kicker: "06 · VERIFY GATES",
    title: "검증 게이트 — CI core 7개 검사가 모두 통과해야",
    subtitle: "하네스·커밋 훅·푸시 훅·PR 게이트, 네 겹으로 같은 기준을 검사한다",
    visual: {
      kind: "pipeline-flow",
      steps: ["lint", "types", "regression", "performance", "accessibility", "build", "database"],
    },
    metrics: [
      { value: "7개 필수 검사", label: "CI core 전부 성공해야 통과", status: "current" },
      { value: "4계층 게이트", label: "하네스·커밋 훅·푸시 훅·PR 게이트", status: "current" },
      { value: "사람 최종 승인", label: "운영 배포는 별도 승인", status: "current" },
    ],
    takeaway: "AI가 만들었든 사람이 만들었든 같은 게이트를 통과하고, 배포는 사람이 엽니다.",
    route: "/about/technology",
    source: "AGENTS.md §5 · apps/web/src/domains/legal/technology/engineering-atlas-ai-dev-cards.ts",
  },
];

export const TECH_SYSTEMS_DEEP_DIVE_TOTAL_FRAMES =
  TECH_SYSTEMS_DEEP_DIVE_SLIDES.length * TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES;

export function slideIndexForSystemsDeepDiveFrame(frame: number): number {
  const clamped = Math.max(0, Math.min(TECH_SYSTEMS_DEEP_DIVE_TOTAL_FRAMES - 1, Math.floor(frame)));
  return Math.min(
    TECH_SYSTEMS_DEEP_DIVE_SLIDES.length - 1,
    Math.floor(clamped / TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES),
  );
}

export function frameForSystemsDeepDiveSlideIndex(slideIndex: number): number {
  const clamped = Math.max(0, Math.min(TECH_SYSTEMS_DEEP_DIVE_SLIDES.length - 1, Math.floor(slideIndex)));
  return clamped * TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES;
}

export type TechSystemsDeepDiveFrameViewProps = TechSystemsDeepDiveClipProps & {
  readonly frame: number;
  readonly fps: number;
};

function visualItemCount(visual: TechDeepDiveVisual): number {
  if (visual.kind === "pipeline-flow") return visual.steps.length;
  if (visual.kind === "layer-stack") return visual.layers.length;
  if (visual.kind === "compare-table") return visual.rows.length;
  return visual.nodes.length;
}

function SystemsDeepDiveVisual({
  visual,
  activeIndex,
}: {
  readonly visual: TechDeepDiveVisual;
  readonly activeIndex: number;
}) {
  if (visual.kind === "pipeline-flow") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, justifyContent: "center" }}>
        {visual.steps.map((step, idx) => {
          const isActive = idx === activeIndex;
          const isPast = idx < activeIndex;
          return (
            <div key={step} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div
                style={{
                  width: "100%",
                  borderRadius: 16,
                  padding: "13px 20px",
                  backgroundColor: isActive ? ATELIER.forest : isPast ? ATELIER.forestSoft : ATELIER.linen,
                  color: isActive ? ATELIER.paper : ATELIER.ink,
                  border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  boxSizing: "border-box",
                }}
              >
                <span
                  style={{
                    fontSize: 17,
                    fontWeight: 900,
                    fontVariantNumeric: "tabular-nums",
                    color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
                  }}
                >
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.3, wordBreak: "keep-all" }}>
                  {step}
                </span>
              </div>
              {idx < visual.steps.length - 1 ? (
                <span style={{ fontSize: 18, fontWeight: 900, color: ATELIER.forest, lineHeight: 1.1 }}>↓</span>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }
  if (visual.kind === "layer-stack") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, flex: 1, justifyContent: "center" }}>
        {visual.layers.map((layer, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={layer}
              style={{
                borderRadius: 18,
                padding: "24px 26px",
                backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
                color: isActive ? ATELIER.paper : ATELIER.ink,
                border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                display: "flex",
                alignItems: "center",
                gap: 16,
                boxSizing: "border-box",
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
                }}
              >
                L{idx + 1}
              </span>
              <span style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.35, wordBreak: "keep-all" }}>
                {layer}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  if (visual.kind === "compare-table") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, justifyContent: "center" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.05fr 1fr 1fr",
            gap: 12,
            padding: "0 18px",
            fontSize: 16,
            fontWeight: 800,
            color: ATELIER.ink3,
            letterSpacing: "0.04em",
          }}
        >
          <span>항목</span>
          <span>과거 스냅샷</span>
          <span>현재 HEAD</span>
        </div>
        {visual.rows.map((row, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={row.label}
              style={{
                display: "grid",
                gridTemplateColumns: "1.05fr 1fr 1fr",
                gap: 12,
                borderRadius: 16,
                padding: "18px",
                backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
                color: isActive ? ATELIER.paper : ATELIER.ink,
                border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                alignItems: "center",
                boxSizing: "border-box",
              }}
            >
              <span style={{ fontSize: 21, fontWeight: 800, wordBreak: "keep-all" }}>{row.label}</span>
              <span
                style={{
                  fontSize: 19,
                  fontWeight: 700,
                  color: isActive ? "rgba(250, 248, 243, 0.82)" : ATELIER.ink2,
                  wordBreak: "keep-all",
                }}
              >
                {row.snapshot}
              </span>
              <span style={{ fontSize: 19, fontWeight: 800, wordBreak: "keep-all" }}>
                {row.current}
                {row.note === "note" ? " ⚠" : ""}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22, flex: 1, alignContent: "center" }}>
      {visual.nodes.map((node, idx) => {
        const isActive = idx === activeIndex;
        return (
          <div
            key={node}
            style={{
              borderRadius: 20,
              padding: "28px 24px",
              backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
              color: isActive ? ATELIER.paper : ATELIER.ink,
              border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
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
                color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
              }}
            >
              NODE 0{idx + 1}
            </span>
            <span style={{ fontSize: 25, fontWeight: 800, lineHeight: 1.3, wordBreak: "keep-all" }}>
              {node}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 프레임 번호만으로 1920×1080 Calm Atelier PPT 슬라이드를 결정론적으로 렌더한다. */
export function TechSystemsDeepDiveFrameView({
  frame,
  fps,
  reducedMotion = false,
  showPresenterFooter = true,
}: TechSystemsDeepDiveFrameViewProps) {
  const safeFps = fps > 0 ? fps : TECH_SYSTEMS_DEEP_DIVE_CLIP_FPS;
  const slideIndex = slideIndexForSystemsDeepDiveFrame(frame);
  const slide = TECH_SYSTEMS_DEEP_DIVE_SLIDES[slideIndex] ?? TECH_SYSTEMS_DEEP_DIVE_SLIDES[0];
  const localFrame = Math.max(0, frame - slideIndex * TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES);
  const slideProgress = Math.min(1, localFrame / TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES);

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

  const itemCount = visualItemCount(slide.visual);
  const activeItemIdx = Math.min(
    itemCount - 1,
    Math.floor((localFrame / TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES) * itemCount),
  );

  return (
    <div
      data-tech-systems-deep-dive-frame={frame}
      data-tech-systems-deep-dive-slide-id={slide.id}
      data-tech-systems-deep-dive-slide-number={slide.slideNumber}
      style={{
        position: "relative",
        width: TECH_SYSTEMS_DEEP_DIVE_CLIP_WIDTH,
        height: TECH_SYSTEMS_DEEP_DIVE_CLIP_HEIGHT,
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
            TOONSTUDIO SYSTEMS DEEP DIVE · CALM ATELIER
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
            {String(slide.slideNumber).padStart(2, "0")} / {String(TECH_SYSTEMS_DEEP_DIVE_SLIDES.length).padStart(2, "0")}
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
        {/* 좌측: 구조 시각 패널 */}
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
              TECH DIAGRAM · {slide.visual.kind.toUpperCase().replace("-", " ")}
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

          <SystemsDeepDiveVisual visual={slide.visual} activeIndex={activeItemIdx} />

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
            {slide.metrics.map((metric: TechDeepDiveMetric) => {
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

      {/* 하단 발표자 진행 바 + 근거 */}
      {showPresenterFooter ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            {TECH_SYSTEMS_DEEP_DIVE_SLIDES.map((item, idx) => {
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
              gap: 24,
            }}
          >
            <span style={{ wordBreak: "keep-all" }}>근거: {slide.source}</span>
            <span style={{ whiteSpace: "nowrap" }}>ToonStudio · Remotion 1920×1080 · {safeFps}fps</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 1920×1080 30fps 6슬라이드 시스템 심화 Remotion 컴포지션. */
export function TechSystemsDeepDiveClip({
  reducedMotion = false,
  showPresenterFooter = true,
}: TechSystemsDeepDiveClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      <TechSystemsDeepDiveFrameView
        frame={frame}
        fps={fps}
        reducedMotion={reducedMotion}
        showPresenterFooter={showPresenterFooter}
      />
    </AbsoluteFill>
  );
}

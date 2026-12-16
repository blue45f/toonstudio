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
 * 스튜디오 제작 심화 덱 (TechCodeDeepDiveClip·TechSystemsDeepDiveClip의 후속).
 * 2D 브러시 엔진·캐릭터 셰이퍼·기하 커널·.toon3d 패키지·Live Ink·Shot Override를 다룬다.
 * 슬라이드마다 근거 파일·문서(source)를 함께 싣는다.
 */

export type TechStudioDeepDiveClipProps = {
  readonly reducedMotion?: boolean;
  readonly showPresenterFooter?: boolean;
};

export const TECH_STUDIO_DEEP_DIVE_CLIP_WIDTH = 1920;
export const TECH_STUDIO_DEEP_DIVE_CLIP_HEIGHT = 1080;
export const TECH_STUDIO_DEEP_DIVE_CLIP_FPS = 30;
export const TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES = 180;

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

export const TECH_STUDIO_DEEP_DIVE_SLIDES: readonly TechDeepDiveSlide[] = [
  {
    id: "brush-engine",
    slideNumber: 1,
    kicker: "01 · BRUSH ENGINE",
    title: "2D 브러시 엔진 — 커널과 타일",
    subtitle: "포인터 예측부터 Rust 커널·타일 합성·GPU 출력까지 4단으로 나눈다",
    visual: {
      kind: "pipeline-flow",
      steps: ["포인터 예측 · 필압", "Rust/WASM 커널", "Dirty-Tile 부분 합성", "WebGPU · Canvas2D 출력"],
    },
    metrics: [
      { value: "4-Tier", label: "입력 → 커널 → 타일 → GPU", status: "current" },
      { value: "WASM64", label: "SIMD 대용량 가속 확장", status: "target" },
      { value: "Hokusai", label: "Rust 자연매체 브러시 (WASM)", status: "current" },
    ],
    takeaway: "바뀐 타일만 다시 그리고, 브러시 커널은 네이티브에 가까운 속도로 돌립니다.",
    route: "/studio",
    source: "packages/studio-engine-registry/src/renderer-roles.ts · packages/studio-hokusai-wasm",
  },
  {
    id: "character-shaper-vrm",
    slideNumber: 2,
    kicker: "02 · CHARACTER SHAPER",
    title: "캐릭터 셰이퍼 — 조형부터 VRM까지",
    subtitle: "체형·표정·헤어 흔들림을 다듬고 휴머노이드 VRM 1.0으로 내보낸다",
    visual: {
      kind: "pipeline-flow",
      steps: ["조형 · 체형 슬라이더", "표정 커스텀", "헤어 흔들림 · Spring Bone", "VRM 1.0 생성", "VRM 0.0 호환 내보내기"],
    },
    metrics: [
      { value: "12개", label: "커스텀 표정 최대", status: "current" },
      { value: "VRM 1.0", label: "휴머노이드·표정·MToon·Spring Bone", status: "current" },
      { value: "468개", label: "MediaPipe Face 랜드마크 → 표정", status: "current" },
    ],
    takeaway: "포저에서 만든 캐릭터를 그대로 VRM으로 꺼내 다른 앱에서도 쓸 수 있습니다.",
    route: "/studio/character",
    source: "STUDIO_3D_DCC_MANUAL.md §6 · apps/web/src/domains/creator/character-platform/sculpt-workspace/",
  },
  {
    id: "geometry-kernels",
    slideNumber: 3,
    kicker: "03 · GEOMETRY KERNELS",
    title: "기하 커널 — 런타임은 3종만 강제한다",
    subtitle: "문서의 7종 분류와 코드의 3종 커널은 다르다: 발표할 때는 런타임을 말한다",
    visual: {
      kind: "node-grid",
      nodes: ["런타임 커널 3종", "Modifier DAG 10종", "추론 스냅 7종 포인트", "SKP Worker 변환"],
    },
    metrics: [
      { value: "3종 커널", label: "half-edge · manifold-solid · render-cache", status: "current" },
      { value: "10종 Modifier", label: "Mirror·Array·Boolean·Bevel …", status: "current" },
      { value: "B-Rep · STEP", label: "텍스트 어댑터 경량 가져오기", status: "current" },
    ],
    takeaway: "수밀 불리언은 manifold-solid 커널이 맡고, 원본은 비파괴로 남깁니다.",
    route: "/studio/bg3d",
    source: "STUDIO_3D_DCC_MANUAL.md §2·§5·§10",
  },
  {
    id: "toon3d-package",
    slideNumber: 4,
    kicker: "04 · TOON3D PACKAGE",
    title: ".toon3d — authoring 패키지의 속살",
    subtitle: "glTF는 주고받는 형식, .toon3d는 작업하는 형식: 계층마다 책임이 나뉜다",
    visual: {
      kind: "layer-stack",
      layers: [
        "manifest.json · 버전·단위·축·의존성",
        "document/document.fb · 씬·레이어·샷 그래프",
        "journal/commands-*.bin · 이벤트 소싱",
        "geometry/ · half-edge·B-Rep·복셀·캐시",
        "rights/rights-bom.json · 출처·라이선스",
      ],
    },
    metrics: [
      { value: "ZIP64", label: "authoring 패키지", status: "current" },
      { value: "glTF는 interchange", label: ".toon3d는 authoring", status: "current" },
      { value: "체크포인트", label: "스키마 마이그레이션은 새 체크포인트", status: "current" },
    ],
    takeaway: "원본 파일은 해시와 URI로 남기고, 파생 캐시는 지워도 다시 만들 수 있습니다.",
    route: "/studio",
    source: "STUDIO_3D_DCC_MANUAL.md §13",
  },
  {
    id: "live-ink-bridge",
    slideNumber: 5,
    kicker: "05 · LIVE INK BRIDGE",
    title: "Live Ink Bridge — 3D를 고쳐도 2D 선을 지킨다",
    subtitle: "선화와 3D의 출처를 연결하고, 신뢰도가 떨어지면 사람에게 물어본다",
    visual: {
      kind: "pipeline-flow",
      steps: ["선화 추출 · follow-3d 연결", "작가 보정 authoredDelta", "3D 변경", "신뢰도 재평가 (0.0–1.0)", "0.5 미만 수동 확인"],
    },
    metrics: [
      { value: "3개 정책", label: "follow-3d · screen-space · freeze", status: "current" },
      { value: "0.5", label: "신뢰도 임계값", status: "current" },
      { value: "4단계 재매칭", label: "ID → 출처 → 기하 → 최근접", status: "current" },
    ],
    takeaway: "3D 수정 뒤 작가의 손보정이 사라지지 않는 것이 이 기능의 존재 이유입니다.",
    route: "/studio/bg3d",
    source: "STUDIO_3D_DCC_MANUAL.md §11",
  },
  {
    id: "shot-override",
    slideNumber: 6,
    kicker: "06 · SHOT OVERRIDE",
    title: "Shot Override — 한 세트장, 수십 개 컷",
    subtitle: "카메라·가시성·포즈·표정·재질·톤을 컷마다 따로 저장하고 일괄 렌더한다",
    visual: {
      kind: "node-grid",
      nodes: ["카메라 · 렌즈", "가시성 · 트랜스폼", "포즈 · 표정", "재질·조명 · 톤"],
    },
    metrics: [
      { value: "7개 항목", label: "컷별 오버라이드", status: "current" },
      { value: "4종 렌즈", label: "18mm·35mm·85mm·버즈아이", status: "current" },
      { value: "일괄 렌더", label: "전체 Shot 선화·톤 출력", status: "current" },
    ],
    takeaway: "세트장은 하나만 짓고, 컷마다 구도와 분위기를 따로 저장해 연재 속도를 냅니다.",
    route: "/studio/bg3d",
    source: "STUDIO_3D_DCC_MANUAL.md §4",
  },
];

export const TECH_STUDIO_DEEP_DIVE_TOTAL_FRAMES =
  TECH_STUDIO_DEEP_DIVE_SLIDES.length * TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES;

export function slideIndexForStudioDeepDiveFrame(frame: number): number {
  const clamped = Math.max(0, Math.min(TECH_STUDIO_DEEP_DIVE_TOTAL_FRAMES - 1, Math.floor(frame)));
  return Math.min(
    TECH_STUDIO_DEEP_DIVE_SLIDES.length - 1,
    Math.floor(clamped / TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES),
  );
}

export function frameForStudioDeepDiveSlideIndex(slideIndex: number): number {
  const clamped = Math.max(0, Math.min(TECH_STUDIO_DEEP_DIVE_SLIDES.length - 1, Math.floor(slideIndex)));
  return clamped * TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES;
}

export type TechStudioDeepDiveFrameViewProps = TechStudioDeepDiveClipProps & {
  readonly frame: number;
  readonly fps: number;
};

function visualItemCount(visual: TechDeepDiveVisual): number {
  if (visual.kind === "pipeline-flow") return visual.steps.length;
  if (visual.kind === "layer-stack") return visual.layers.length;
  if (visual.kind === "compare-table") return visual.rows.length;
  return visual.nodes.length;
}

function StudioDeepDiveVisual({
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
export function TechStudioDeepDiveFrameView({
  frame,
  fps,
  reducedMotion = false,
  showPresenterFooter = true,
}: TechStudioDeepDiveFrameViewProps) {
  const safeFps = fps > 0 ? fps : TECH_STUDIO_DEEP_DIVE_CLIP_FPS;
  const slideIndex = slideIndexForStudioDeepDiveFrame(frame);
  const slide = TECH_STUDIO_DEEP_DIVE_SLIDES[slideIndex] ?? TECH_STUDIO_DEEP_DIVE_SLIDES[0];
  const localFrame = Math.max(0, frame - slideIndex * TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES);
  const slideProgress = Math.min(1, localFrame / TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES);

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
    Math.floor((localFrame / TECH_STUDIO_DEEP_DIVE_SLIDE_DURATION_FRAMES) * itemCount),
  );

  return (
    <div
      data-tech-studio-deep-dive-frame={frame}
      data-tech-studio-deep-dive-slide-id={slide.id}
      data-tech-studio-deep-dive-slide-number={slide.slideNumber}
      style={{
        position: "relative",
        width: TECH_STUDIO_DEEP_DIVE_CLIP_WIDTH,
        height: TECH_STUDIO_DEEP_DIVE_CLIP_HEIGHT,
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
            TOONSTUDIO STUDIO DEEP DIVE · CALM ATELIER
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
            {String(slide.slideNumber).padStart(2, "0")} / {String(TECH_STUDIO_DEEP_DIVE_SLIDES.length).padStart(2, "0")}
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

          <StudioDeepDiveVisual visual={slide.visual} activeIndex={activeItemIdx} />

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
            {TECH_STUDIO_DEEP_DIVE_SLIDES.map((item, idx) => {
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

/** 1920×1080 30fps 6슬라이드 스튜디오 제작 심화 Remotion 컴포지션. */
export function TechStudioDeepDiveClip({
  reducedMotion = false,
  showPresenterFooter = true,
}: TechStudioDeepDiveClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      <TechStudioDeepDiveFrameView
        frame={frame}
        fps={fps}
        reducedMotion={reducedMotion}
        showPresenterFooter={showPresenterFooter}
      />
    </AbsoluteFill>
  );
}

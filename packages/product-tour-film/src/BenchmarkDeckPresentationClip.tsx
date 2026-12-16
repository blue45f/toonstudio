/**
 * [자료 안내] 벤치마크 근거 부록 덱(9슬라이드)이다. 현재 라우트 미연결 상태이며, 연결 전까지 발표 순서에 넣지 않는다. 수치 단일 출처는 스코어카드 함수이고, 근거 탐색은 /about/technology/benchmarks 허브를 쓴다. 게이트 표·경쟁사 표 넘침 확인 전 크게 띄우지 않는다.
 */

import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

import {
  BENCHMARK_DECK_CLIP_FPS,
  BENCHMARK_DECK_CLIP_HEIGHT,
  BENCHMARK_DECK_CLIP_SLIDES,
  BENCHMARK_DECK_CLIP_WIDTH,
  BENCHMARK_DECK_SLIDE_DURATION_FRAMES,
  BENCHMARK_DECK_TABLE_LAYOUT,
  slideIndexForBenchmarkDeckFrame,
  type BenchmarkDeckSlide,
} from "./benchmark-presentation-slides";

export type BenchmarkDeckPresentationClipProps = {
  readonly reducedMotion?: boolean;
  readonly showPresenterFooter?: boolean;
};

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

function MetricBadge({ status }: { readonly status: "current" | "target" | "gate" }) {
  const isTarget = status === "target";
  const isGate = status === "gate";
  return (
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
      {isTarget ? "향후 목표" : isGate ? "게이트 기준" : "현재 구현"}
    </span>
  );
}

function BarRows({ slide, progress }: { readonly slide: BenchmarkDeckSlide; readonly progress: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
      {slide.bars.map((bar, idx) => {
        const visible = progress > idx / Math.max(1, slide.bars.length);
        return (
          <div
            key={bar.label}
            data-benchmark-bar={bar.label}
            style={{
              display: "grid",
              gridTemplateColumns: "300px 1fr 92px",
              alignItems: "center",
              gap: 16,
              opacity: visible ? 1 : 0.25,
            }}
          >
            <span style={{ fontSize: 20, fontWeight: 700, color: ATELIER.ink2, wordBreak: "keep-all" }}>
              {bar.label}
            </span>
            <span
              style={{
                height: 22,
                borderRadius: 999,
                backgroundColor: ATELIER.linen,
                border: `1px solid ${ATELIER.border}`,
                overflow: "hidden",
                display: "block",
              }}
            >
              <span
                style={{
                  display: "block",
                  height: "100%",
                  width: `${Math.round(bar.fraction * 100)}%`,
                  backgroundColor: ATELIER.forest,
                  borderRadius: 999,
                }}
              />
            </span>
            <span
              style={{
                fontSize: 22,
                fontWeight: 900,
                color: ATELIER.forest,
                textAlign: "right",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {bar.valueLabel}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function TableRows({ slide }: { readonly slide: BenchmarkDeckSlide }) {
  const isGate = slide.visualKind === "gate-table";
  const badgeHead = isGate ? "구분" : "우위";
  const ratios =
    slide.visualKind === "gate-table" ||
    slide.visualKind === "metric-table" ||
    slide.visualKind === "competitor-table"
      ? BENCHMARK_DECK_TABLE_LAYOUT.columnRatios[slide.visualKind]
      : BENCHMARK_DECK_TABLE_LAYOUT.columnRatios["metric-table"];
  // 행이 많은 표(경쟁사 10행·게이트 9행)는 카드 높이 620px 안에 들어가도록 촘촘하게 그린다.
  const dense = slide.tableRows.length >= BENCHMARK_DECK_TABLE_LAYOUT.denseRowThreshold;
  const padY = dense
    ? BENCHMARK_DECK_TABLE_LAYOUT.denseRowPaddingYPx
    : BENCHMARK_DECK_TABLE_LAYOUT.rowPaddingYPx;
  const fontSize = dense ? 16 : 17;
  const headStyle = {
    fontSize: 15,
    fontWeight: 800,
    letterSpacing: "0.04em",
    padding: "0 12px 10px",
    borderBottom: `2px solid ${ATELIER.border}`,
    whiteSpace: "nowrap",
  } as const;
  return (
    <table
      style={{
        width: "100%",
        borderCollapse: "collapse",
        tableLayout: "fixed",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <colgroup>
        {ratios.map((ratio, idx) => (
          <col key={idx} style={{ width: `${ratio * 100}%` }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th style={{ ...headStyle, textAlign: "left", color: ATELIER.ink3, paddingLeft: 0 }}>
            {slide.tableHead[0]}
          </th>
          <th
            style={{
              ...headStyle,
              // 게이트 기준 열은 긴 문장이 줄바꿈되는 열이라 왼쪽 정렬로 맞춘다.
              textAlign: isGate ? "left" : "right",
              color: ATELIER.ink3,
            }}
          >
            {slide.tableHead[1]}
          </th>
          <th style={{ ...headStyle, textAlign: "right", color: ATELIER.ink3, paddingRight: 0 }}>
            {slide.tableHead[2]}
          </th>
          <th style={{ ...headStyle, textAlign: "right", color: ATELIER.forest, paddingRight: 0 }}>
            {badgeHead}
          </th>
        </tr>
      </thead>
      <tbody>
        {slide.tableRows.map((row) => (
          <tr key={row.label} data-benchmark-table-row={row.label}>
            <td
              style={{
                fontSize,
                fontWeight: 700,
                lineHeight: 1.35,
                color: ATELIER.ink,
                padding: `${padY}px 12px ${padY}px 0`,
                borderBottom: `1px solid ${ATELIER.border}`,
                wordBreak: "keep-all",
              }}
            >
              {row.label}
            </td>
            <td
              style={{
                fontSize,
                fontWeight: 600,
                lineHeight: 1.35,
                color: ATELIER.ink2,
                textAlign: isGate ? "left" : "right",
                padding: `${padY}px 12px`,
                borderBottom: `1px solid ${ATELIER.border}`,
                // 게이트 기준 문장("불일치 ≤ 0.5% · 차이 ≤ 0.005 · 평균 ≤ 0.0005")은
                // 열 폭보다 길어 nowrap이면 잘린다. 어절 단위 줄바꿈을 허용한다.
                whiteSpace: isGate ? "normal" : "nowrap",
                wordBreak: "keep-all",
              }}
            >
              {row.base}
            </td>
            <td
              style={{
                fontSize,
                fontWeight: 700,
                lineHeight: 1.35,
                color: ATELIER.ink,
                textAlign: "right",
                padding: `${padY}px 0 ${padY}px 12px`,
                borderBottom: `1px solid ${ATELIER.border}`,
                whiteSpace: "nowrap",
              }}
            >
              {row.value}
            </td>
            <td
              style={{
                fontSize: dense ? 17 : 18,
                fontWeight: 900,
                lineHeight: 1.35,
                color: ATELIER.forest,
                textAlign: "right",
                padding: `${padY}px 0 ${padY}px 12px`,
                borderBottom: `1px solid ${ATELIER.border}`,
                whiteSpace: "nowrap",
              }}
            >
              {row.badge}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NodeGrid({ slide, activeNodeIdx }: { readonly slide: BenchmarkDeckSlide; readonly activeNodeIdx: number }) {
  return (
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
  );
}

export type BenchmarkDeckPresentationFrameViewProps =
  BenchmarkDeckPresentationClipProps & {
    readonly frame: number;
    readonly fps: number;
  };

/** 프레임 번호만으로 1920×1080 Calm Atelier 벤치마크 슬라이드를 결정론적으로 렌더한다. */
export function BenchmarkDeckPresentationFrameView({
  frame,
  fps,
  reducedMotion = false,
  showPresenterFooter = true,
}: BenchmarkDeckPresentationFrameViewProps) {
  const safeFps = fps > 0 ? fps : BENCHMARK_DECK_CLIP_FPS;
  const slideIndex = slideIndexForBenchmarkDeckFrame(frame);
  const slide = BENCHMARK_DECK_CLIP_SLIDES[slideIndex] ?? BENCHMARK_DECK_CLIP_SLIDES[0]!;
  const localFrame = Math.max(0, frame - slideIndex * BENCHMARK_DECK_SLIDE_DURATION_FRAMES);
  const slideProgress = Math.min(1, localFrame / BENCHMARK_DECK_SLIDE_DURATION_FRAMES);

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
    Math.floor((localFrame / BENCHMARK_DECK_SLIDE_DURATION_FRAMES) * slide.nodes.length),
  );
  const isTable = slide.visualKind === "metric-table" || slide.visualKind === "competitor-table" || slide.visualKind === "gate-table";
  const isBars = slide.visualKind === "weight-bars" || slide.visualKind === "score-bars" || slide.visualKind === "ratio-bars";
  const visualLabel = isTable
    ? `TABLE · ${slide.tableHead.join(" / ")}`
    : isBars
      ? "BAR CHART"
      : "DIAGRAM";

  return (
    <div
      data-benchmark-deck-clip-frame={frame}
      data-benchmark-deck-slide-id={slide.id}
      data-benchmark-deck-slide-number={slide.slideNumber}
      style={{
        position: "relative",
        width: BENCHMARK_DECK_CLIP_WIDTH,
        height: BENCHMARK_DECK_CLIP_HEIGHT,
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
            TOONSTUDIO BENCHMARK DECK · CALM ATELIER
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
            {String(slide.slideNumber).padStart(2, "0")} / {String(BENCHMARK_DECK_CLIP_SLIDES.length).padStart(2, "0")}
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
        {/* 좌측: 표·막대 차트·도식 시각 패널 */}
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
            overflow: "hidden",
            transform: `scale(${(0.96 + 0.04 * cardSpring).toFixed(4)})`,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: ATELIER.forest, letterSpacing: "0.06em" }}>
              {visualLabel}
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

          {isTable ? (
            <TableRows slide={slide} />
          ) : isBars ? (
            <BarRows slide={slide} progress={slideProgress} />
          ) : (
            <NodeGrid slide={slide} activeNodeIdx={activeNodeIdx} />
          )}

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

        {/* 우측: 제목 · 핵심 지표 3종 · 출처 */}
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
            {slide.metrics.map((metric) => (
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
                <MetricBadge status={metric.status} />
              </div>
            ))}
          </div>

          <p
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 600,
              lineHeight: 1.5,
              wordBreak: "keep-all",
              color: ATELIER.ink3,
            }}
          >
            출처: {slide.source}
          </p>
        </div>
      </div>

      {/* 하단 발표자 진행 바 */}
      {showPresenterFooter ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            {BENCHMARK_DECK_CLIP_SLIDES.map((item, idx) => {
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
            <span>현재 구현(Current)·게이트 기준·향후 목표(Target)를 구분해 기록한 벤치마크 발표 덱</span>
            <span>ToonStudio · Remotion 1920×1080 · {safeFps}fps</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 1920×1080 30fps 9슬라이드 벤치마크 Remotion 컴포지션. */
export function BenchmarkDeckPresentationClip({
  reducedMotion = false,
  showPresenterFooter = true,
}: BenchmarkDeckPresentationClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      <BenchmarkDeckPresentationFrameView
        frame={frame}
        fps={fps}
        reducedMotion={reducedMotion}
        showPresenterFooter={showPresenterFooter}
      />
    </AbsoluteFill>
  );
}

export {
  BENCHMARK_DECK_CLIP_FPS,
  BENCHMARK_DECK_CLIP_HEIGHT,
  BENCHMARK_DECK_CLIP_SLIDES,
  BENCHMARK_DECK_CLIP_WIDTH,
  BENCHMARK_DECK_SLIDE_DURATION_FRAMES,
  BENCHMARK_DECK_TABLE_LAYOUT,
  BENCHMARK_DECK_TOTAL_FRAMES,
  frameForBenchmarkDeckSlideIndex,
  slideIndexForBenchmarkDeckFrame,
  type BenchmarkDeckBar,
  type BenchmarkDeckMetric,
  type BenchmarkDeckSlide,
  type BenchmarkDeckTableRow,
  type BenchmarkDeckVisualKind,
} from "./benchmark-presentation-slides";

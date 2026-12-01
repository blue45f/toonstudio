/**
 * 탈-DOM WebGPU 인스턴싱 씬 그래프 · 스마트 자석 스냅 · 매직 리사이즈 ·
 * 한국어 말풍선 식자 엔진의 Calm Atelier 인터랙티브 프리뷰 패널.
 *
 * - 원시 색상과 전체 속성 일괄 전환, 브라우저 저장소를 일절 사용하지 않는다.
 * - 핵심 조작 5~9개만 첫 화면에 드러내고 WGSL·WASM64 메모리 규격은 `<details>`로 접어 둔다.
 */

import { Cpu, Layers, LayoutTemplate, Magnet, Palette } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  MAGIC_RESIZE_FORMATS,
  MAGIC_RESIZE_FORMAT_ORDER,
  applyMagicResizeToSceneGraph,
  extractSnapNeighborsFromScene,
  solveSmartMagneticGuides,
  wrapKoreanTextInBalloonShape,
  type MagicResizeFormatId,
} from "./smart-guides-and-magic-resize";
import {
  NODE_FLAG_SELECTED,
  SCENE_NODE_CODE_TO_KIND,
  type BalloonShapeKind,
} from "./soa-scene-graph-and-hit-test";
import {
  GPU_INSTANCE_BYTE_STRIDE,
  GPU_INSTANCE_LAYOUT_CONTRACT,
  MOOD_PALETTE_ORDER,
  MOOD_PALETTE_PRESETS,
  WEBGPU_INSTANCED_SDF_WGSL,
  WEBTOON_PROMO_TEMPLATES,
  applyMoodPaletteRecolor,
  createAdaptiveLodGovernorState,
  evaluateAdaptiveLodGovernor,
  formatOklchCss,
  instantiateWebtoonPromoTemplate,
  packSceneToGpuInstanceBuffer,
  type MoodPaletteId,
  type WebtoonPromoTemplateId,
} from "./webgpu-instanced-sdf-renderer";

export interface StudioGpuLayoutScenePanelProps {
  readonly initialTemplateId?: WebtoonPromoTemplateId;
  readonly initialFormatId?: MagicResizeFormatId;
  readonly initialMoodId?: MoodPaletteId;
  readonly className?: string;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 [word-break:keep-all] ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border border-accent bg-accent text-on-accent`;

const BALLOON_SHAPE_OPTIONS: readonly { readonly id: BalloonShapeKind; readonly labelKo: string }[] = [
  { id: "ellipse", labelKo: "타원" },
  { id: "rounded-rect", labelKo: "둥근 사각" },
  { id: "burst", labelKo: "폭발형" },
];

/** 탈-DOM WebGPU 인스턴싱 레이아웃 · 매직 리사이즈 · 한글 식자 프리뷰 패널. */
export function StudioGpuLayoutScenePanel(props: StudioGpuLayoutScenePanelProps): ReactElement {
  const headingId = useId();
  const templateSelectId = useId();

  const [templateId, setTemplateId] = useState<WebtoonPromoTemplateId>(
    props.initialTemplateId ?? "serial-notice",
  );
  const [formatId, setFormatId] = useState<MagicResizeFormatId>(
    props.initialFormatId ?? "insta-4x5",
  );
  const [moodId, setMoodId] = useState<MoodPaletteId>(props.initialMoodId ?? "daylight");
  const [balloonShape, setBalloonShape] = useState<BalloonShapeKind>("ellipse");
  const [snapDragSimActive, setSnapDragSimActive] = useState<boolean>(false);

  const computed = useMemo(() => {
    const inst = instantiateWebtoonPromoTemplate(templateId, undefined, moodId);
    const sourceSize = { width: inst.canvasWidth, height: inst.canvasHeight };
    const reflow = applyMagicResizeToSceneGraph(inst.graph, sourceSize, formatId);
    applyMoodPaletteRecolor(inst.graph, moodId);

    const spec = MAGIC_RESIZE_FORMATS[formatId];
    const heroIdx = inst.heroNodeIndex;
    const baseHeroX = inst.graph.x[heroIdx] ?? spec.safeMarginPx;
    const baseHeroY = inst.graph.y[heroIdx] ?? spec.safeMarginPx;
    const heroW = inst.graph.width[heroIdx] ?? 240;
    const heroH = inst.graph.height[heroIdx] ?? 180;

    // 스마트 자석 스냅 미리보기: 히어로 노드를 중심선 부근 4px 오프셋으로 끌어당겨 스냅·등간격 검증
    const proposedHero = snapDragSimActive
      ? { x: (spec.width - heroW) * 0.5 + 4, y: baseHeroY + 3, width: heroW, height: heroH }
      : { x: baseHeroX, y: baseHeroY, width: heroW, height: heroH };
    const neighbors = extractSnapNeighborsFromScene(inst.graph, new Set([heroIdx]));
    const snapResult = solveSmartMagneticGuides(proposedHero, neighbors, {
      width: spec.width,
      height: spec.height,
      marginPx: spec.safeMarginPx,
      gutterPx: spec.gutterPx,
    });

    if (snapDragSimActive) {
      inst.graph.x[heroIdx] = snapResult.snappedX;
      inst.graph.y[heroIdx] = snapResult.snappedY;
    }

    // 120Hz 어댑티브 LOD 평가(드래그 시뮬레이션 중 10.4ms 프레임으로 interactive-fast 전환, 정지 시 50ms 이내 복구)
    const initialLod = createAdaptiveLodGovernorState(120);
    const lodDecision = snapDragSimActive
      ? evaluateAdaptiveLodGovernor(initialLod, {
          frameTimeMs: 10.4,
          isInteracting: true,
          msSincePointerSettle: 0,
          nowMs: 100,
        })
      : evaluateAdaptiveLodGovernor(initialLod, {
          frameTimeMs: 5.2,
          isInteracting: false,
          msSincePointerSettle: 50,
          nowMs: 150,
        });

    const bIdx = inst.primaryBalloonIndex;
    const bMeta = inst.graph.getMetadata(bIdx);
    if (bMeta) {
      inst.graph.setMetadata(bIdx, { ...bMeta, balloonShape });
    }
    const gpuPack = packSceneToGpuInstanceBuffer(
      inst.graph,
      { x: 0, y: 0, width: spec.width, height: spec.height, paddingPx: 16 },
      { lodWeight: lodDecision.lodWeight },
    );

    const balloonWrap = wrapKoreanTextInBalloonShape(
      bMeta?.textContent ?? inst.template.primaryDialogueKo,
      {
        shape: balloonShape,
        width: inst.graph.width[bIdx] ?? 320,
        height: inst.graph.height[bIdx] ?? 150,
        fontSizePx: bMeta?.fontSizePx ?? 18,
      },
    );

    const previewNodes = Array.from(gpuPack.sortedNodeIndices, (idx) => {
      const kind = SCENE_NODE_CODE_TO_KIND[inst.graph.kind[idx] ?? 0] ?? "panel";
      const meta = inst.graph.getMetadata(idx);
      const isSelected = ((inst.graph.flags[idx] ?? 0) & NODE_FLAG_SELECTED) !== 0;
      const fillCss = formatOklchCss(
        inst.graph.colorL[idx] ?? 0.9,
        inst.graph.colorC[idx] ?? 0.02,
        inst.graph.colorH[idx] ?? 80,
        inst.graph.opacity[idx] ?? 1,
      );
      const textToneCss =
        (inst.graph.colorL[idx] ?? 0.9) > 0.58
          ? formatOklchCss(0.2, 0.015, 70)
          : formatOklchCss(0.96, 0.01, 85);
      return {
        nodeIndex: idx,
        kind,
        label: meta?.label ?? kind,
        textContent: meta?.textContent ?? "",
        xPct: ((inst.graph.x[idx] ?? 0) / spec.width) * 100,
        yPct: ((inst.graph.y[idx] ?? 0) / spec.height) * 100,
        wPct: ((inst.graph.width[idx] ?? 1) / spec.width) * 100,
        hPct: ((inst.graph.height[idx] ?? 1) / spec.height) * 100,
        fillCss,
        textToneCss,
        isSelected,
        isPrimaryBalloon: idx === bIdx,
      };
    });

    return {
      spec,
      template: inst.template,
      reflow,
      snapResult,
      lodDecision,
      gpuPack,
      balloonWrap,
      previewNodes,
      layoutContract: inst.graph.layout,
      canvasBgCss: formatOklchCss(
        MOOD_PALETTE_PRESETS[moodId].canvas.l,
        MOOD_PALETTE_PRESETS[moodId].canvas.c,
        MOOD_PALETTE_PRESETS[moodId].canvas.h,
      ),
      guideCss: formatOklchCss(0.62, 0.2, 36),
    };
  }, [templateId, formatId, moodId, balloonShape, snapDragSimActive]);

  const wgslLineCount = WEBGPU_INSTANCED_SDF_WGSL.trim().split("\n").length;

  return (
    <section
      aria-labelledby={headingId}
      data-native-gpu-canva-panel="true"
      className={`rounded-2xl border border-line bg-panel p-4 text-fg ${props.className ?? ""}`}
    >
      {/* 헤더 */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">
            Zero-DOM WebGPU · WASM64 SoA
          </p>
          <h2 id={headingId} className="text-base font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            웹툰 레이아웃 · 매직 리사이즈 · 한글 식자 엔진
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            단일 드로우콜 WebGPU 인스턴싱과 어절 유지·금칙 식자를 서버 비용 ₩0으로 기기 안에서 즉시 계산합니다.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-good tabular-nums">
          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Draw Call {computed.gpuPack.drawCalls}회</span>
        </div>
      </header>

      {/* 핵심 조작 1: 4대 포맷 매직 리사이즈 */}
      <div className="mt-4 space-y-3 border-t border-line/60 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            포맷 즉시 전환 (매직 리사이즈)
          </span>
          <span className="text-xs text-fg-3 tabular-nums">
            {computed.spec.width} × {computed.spec.height}px
          </span>
        </div>
        <div role="group" aria-label="출력 포맷 선택" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MAGIC_RESIZE_FORMAT_ORDER.map((id) => {
            const spec = MAGIC_RESIZE_FORMATS[id];
            const active = formatId === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setFormatId(id)}
                className={active ? BTN_ACTIVE : BTN_IDLE}
              >
                <span>{spec.labelKo}</span>
              </button>
            );
          })}
        </div>

        {/* 핵심 조작 2: 무드 리컬러 + 템플릿 선택 */}
        <div className="grid gap-3 pt-1 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <Palette className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              OKLCH 무드 리컬러
            </span>
            <div role="group" aria-label="무드 팔레트 선택" className="grid grid-cols-4 gap-1.5">
              {MOOD_PALETTE_ORDER.map((id) => {
                const preset = MOOD_PALETTE_PRESETS[id];
                const active = moodId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMoodId(id)}
                    className={active ? BTN_ACTIVE : BTN_IDLE}
                  >
                    {preset.labelKo}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={templateSelectId} className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <LayoutTemplate className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              웹툰 공지·홍보 템플릿
            </label>
            <select
              id={templateSelectId}
              value={templateId}
              onChange={(event) => {
                const nextId = event.target.value as WebtoonPromoTemplateId;
                setTemplateId(nextId);
                const found = WEBTOON_PROMO_TEMPLATES.find((t) => t.id === nextId);
                if (found) setBalloonShape(found.balloonShape);
              }}
              className={`min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg ${FOCUS_RING}`}
            >
              {WEBTOON_PROMO_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.labelKo} — {tpl.summaryKo}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 핵심 조작 3: 말풍선 모양 & 스마트 스냅/120Hz 드래그 시뮬레이션 */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div role="group" aria-label="말풍선 형태 선택" className="flex flex-wrap gap-1.5">
            {BALLOON_SHAPE_OPTIONS.map((opt) => {
              const active = balloonShape === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBalloonShape(opt.id)}
                  className={active ? BTN_ACTIVE : BTN_IDLE}
                >
                  {opt.labelKo}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-pressed={snapDragSimActive}
            onClick={() => setSnapDragSimActive((prev) => !prev)}
            className={snapDragSimActive ? BTN_ACTIVE : BTN_IDLE}
          >
            <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{snapDragSimActive ? "자석 스냅 · 120Hz 드래그 활성" : "자석 스냅 · 120Hz 드래그 확인"}</span>
          </button>
        </div>
      </div>

      {/* 실시간 레이아웃·한글 식자·GPU 메트릭 프리뷰 */}
      <div className="mt-4 grid gap-4 border-t border-line/60 pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* 축소 캔버스 프리뷰 */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-canvas p-3">
          <div
            data-testid="gpu-scene-stage"
            className="relative w-full max-w-[240px] overflow-hidden rounded-lg border border-line-strong"
            style={{
              aspectRatio: `${computed.spec.width} / ${computed.spec.height}`,
              backgroundColor: computed.canvasBgCss,
            }}
          >
            {computed.previewNodes.map((node) => (
              <div
                key={node.nodeIndex}
                data-node-kind={node.kind}
                className="absolute overflow-hidden px-1.5 py-1 text-[10px] leading-tight [word-break:keep-all]"
                style={{
                  left: `${node.xPct}%`,
                  top: `${node.yPct}%`,
                  width: `${node.wPct}%`,
                  height: `${node.hPct}%`,
                  backgroundColor: node.fillCss,
                  color: node.textToneCss,
                  borderRadius: node.kind === "speech-balloon" && balloonShape === "ellipse" ? "9999px" : "8px",
                  outline: node.isSelected ? `2px solid ${computed.guideCss}` : undefined,
                }}
              >
                {node.isPrimaryBalloon ? (
                  <div className="flex h-full flex-col items-center justify-center text-center font-medium">
                    {computed.balloonWrap.lines.map((line) => (
                      <span key={line.lineIndex} className="block">
                        {line.text}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="font-semibold">{node.label}</span>
                )}
              </div>
            ))}

            {/* 자석 스냅 가이드라인 오버레이 */}
            {snapDragSimActive
              ? computed.snapResult.guides.map((guide, index) => (
                  <div
                    key={`${guide.axis}-${guide.kind}-${index}`}
                    data-snap-guide={guide.kind}
                    className="pointer-events-none absolute"
                    style={
                      guide.axis === "x"
                        ? {
                            left: `${(guide.position / computed.spec.width) * 100}%`,
                            top: 0,
                            bottom: 0,
                            width: "2px",
                            backgroundColor: computed.guideCss,
                          }
                        : {
                            top: `${(guide.position / computed.spec.height) * 100}%`,
                            left: 0,
                            right: 0,
                            height: "2px",
                            backgroundColor: computed.guideCss,
                          }
                    }
                  />
                ))
              : null}
          </div>
          <p className="mt-2 text-[11px] text-fg-3 tabular-nums [word-break:keep-all]">
            이탈 컷 {computed.reflow.diagnostics.clippedNodeCount}건 · 말풍선 겹침 {computed.reflow.diagnostics.remainingBalloonOverlaps}건 · 최소 글꼴 {computed.reflow.diagnostics.minFontSizePx}px
          </p>
        </div>

        {/* GPU 인스턴스 버퍼 지표 + 한글 식자 분석 */}
        <div className="flex flex-col justify-between gap-3">
          <dl className="grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div className="rounded-lg bg-card px-3 py-2">
              <dt className="text-[11px] text-fg-3">가시 인스턴스</dt>
              <dd data-testid="metric-visible-instances" className="mt-0.5 text-sm font-bold text-fg">
                {computed.gpuPack.visibleCount}개
              </dd>
            </div>
            <div className="rounded-lg bg-card px-3 py-2">
              <dt className="text-[11px] text-fg-3">GPU 패킹 용량</dt>
              <dd data-testid="metric-bytes-packed" className="mt-0.5 text-sm font-bold text-fg">
                {computed.gpuPack.bytesPacked}B
              </dd>
            </div>
            <div className="rounded-lg bg-card px-3 py-2">
              <dt className="text-[11px] text-fg-3">120Hz LOD 상태</dt>
              <dd data-testid="metric-lod-tier" className="mt-0.5 text-sm font-bold text-cool">
                {computed.lodDecision.lodTier}
              </dd>
            </div>
            <div className="rounded-lg bg-card px-3 py-2">
              <dt className="text-[11px] text-fg-3">단일 드로우콜</dt>
              <dd data-testid="metric-draw-calls" className="mt-0.5 text-sm font-bold text-good">
                {computed.gpuPack.drawCalls} ({GPU_INSTANCE_BYTE_STRIDE}B/노드)
              </dd>
            </div>
          </dl>

          <div className="space-y-1.5 rounded-lg bg-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-fg [word-break:keep-all]">
                한글 keep-all · 행두 금칙 줄바꿈 ({balloonShape})
              </span>
              <span className="text-[11px] font-semibold text-good tabular-nums">
                금칙 위반 {computed.balloonWrap.forbiddenStartViolations}건
              </span>
            </div>
            <ul className="space-y-1 text-fg-2">
              {computed.balloonWrap.lines.map((line) => (
                <li key={line.lineIndex} className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="[word-break:keep-all]">{line.text}</span>
                  <span className="shrink-0 text-[11px] text-fg-3">현폭 {Math.round(line.chordWidthPx)}px</span>
                </li>
              ))}
            </ul>
            {computed.balloonWrap.overflowed ? (
              <p className="text-[11px] font-semibold text-warn [word-break:keep-all]">
                넘침 감지: {computed.balloonWrap.overflowText} (권장 축소 {Math.round(computed.balloonWrap.recommendedScaleFactor * 100)}%)
              </p>
            ) : (
              <p className="text-[11px] text-fg-3 tabular-nums [word-break:keep-all]">
                여유 수납 완료 · 평균 폭 활용률 {Math.round(computed.balloonWrap.utilizationRatio * 100)}%
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 점진적 공개: WGSL 셰이더 규격 & WASM64/wgpu 공유 메모리 레이아웃 */}
      <details className="mt-4 border-t border-line/60 pt-3">
        <summary className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all] ${FOCUS_RING}`}>
          <span>엔진 규격 · WGSL 셰이더 ({wgslLineCount}줄) · WASM64/wgpu 공유 메모리 레이아웃</span>
        </summary>
        <div className="mt-2 space-y-2 rounded-lg bg-card p-3 text-xs text-fg-2">
          <p className="tabular-nums [word-break:keep-all]">
            WGSL 진입점: {GPU_INSTANCE_LAYOUT_CONTRACT.vertexEntryPoint} / {GPU_INSTANCE_LAYOUT_CONTRACT.fragmentEntryPoint} ·
            호출 규약: {GPU_INSTANCE_LAYOUT_CONTRACT.drawCallFormula} ·
            인스턴스 스트라이드: {GPU_INSTANCE_LAYOUT_CONTRACT.strideBytes}B ({GPU_INSTANCE_LAYOUT_CONTRACT.floatsPerInstance} floats)
          </p>
          <p className="tabular-nums [word-break:keep-all]">
            컬럼형 SoA 버퍼: {computed.layoutContract.totalBytes.toLocaleString("en-US")}B ({computed.layoutContract.capacity}노드 × 논리 {computed.layoutContract.bytesPerNodeLogical}B · {computed.layoutContract.columnarFloat32Lanes}×f32 + {computed.layoutContract.columnarUint32Lanes}×u32 열 배치, GPU 제출 시 64B 인터리브 패킹)
          </p>
          <pre className="max-h-40 overflow-auto overscroll-contain rounded-lg border border-line bg-canvas p-2.5 text-[11px] leading-relaxed text-fg-2">
            <code>{GPU_INSTANCE_LAYOUT_CONTRACT.fields.join("\n")}</code>
          </pre>
        </div>
      </details>
    </section>
  );
}

import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import {
  BENCHMARK_STATUS_COVERAGE_SCORE, BENCHMARK_STATUS_META, BENCHMARK_TOOLS, STUDIO_BENCHMARK_DATE,
  type BenchmarkAxis, type BenchmarkAxisId, type BenchmarkToolId, type BilingualText,
} from "./competitor-benchmark-data";

import { BenchmarkCodeEvidence } from "./BenchmarkCodeEvidence";

import { cn } from "@/shared/lib/utils";

/** 점 안의 글자. 색이 아닌 글자로도 도구를 가린다. */
const TOOL_MARK: Readonly<Record<BenchmarkToolId, string>> = {
  toonstudio: "T", csp: "C", procreate: "P", photoshop: "Ps", rebelle7: "R", blender: "B", ibispaint: "i",
};

const ROW_H = 48;
const PAD_X = 14;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

function scoreOf(axis: BenchmarkAxis, toolId: BenchmarkToolId): number {
  return BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells[toolId].status];
}

/** ToonStudio보다 높은 점수의 도구가 하나라도 있으면 그 축에서 뒤처진다. 숨기지 않고 표시한다. */
function isToonStudioBehind(axis: BenchmarkAxis): boolean {
  const own = scoreOf(axis, "toonstudio");
  return BENCHMARK_TOOLS.some((tool) => tool.id !== "toonstudio" && scoreOf(axis, tool.id) > own);
}

/** 같은 점수의 점은 줄 위아래로 번갈아 두고, 끝에 붙은 묶음은 안쪽으로 한 칸씩 물린다. */
function stackedDots(axis: BenchmarkAxis, width: number) {
  const seen = new Map<number, number>();
  return BENCHMARK_TOOLS.map((tool) => {
    const score = scoreOf(axis, tool.id);
    const index = seen.get(score) ?? 0;
    seen.set(score, index + 1);
    const inward = score >= 50 ? -1 : 1;
    const dx = index * (width >= 600 ? 14 : 10) * inward;
    const dy = index === 0 ? 0 : (index % 2 === 1 ? -1 : 1) * 9;
    return { tool, score, x: PAD_X + (score / 100) * (width - PAD_X * 2) + dx, y: ROW_H / 2 + dy };
  });
}

export interface BenchmarkDotPlotProps {
  readonly axes: readonly BenchmarkAxis[];
  readonly activeAxisId: BenchmarkAxisId;
  readonly activeToolId: BenchmarkToolId;
  readonly onSelect: (axisId: BenchmarkAxisId, toolId: BenchmarkToolId) => void;
  readonly locale: "ko" | "en";
}

/**
 * 축마다 한 줄, 도구마다 점 하나. 점의 가로 위치는 공개 스펙 지원 정도(없음 → 지원).
 * 점을 누르면 그 도구의 근거 주소와 기준일이 아래에 열린다.
 */
export function BenchmarkDotPlot({ axes, activeAxisId, activeToolId, onSelect, locale }: BenchmarkDotPlotProps) {
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const toolRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  // 그림이 늘어나 점이 찌그러지지 않게 실제 폭으로 좌표를 잡는다.
  const [width, setWidth] = useState(300);
  useEffect(() => {
    const track = rowsRef.current?.querySelector<SVGSVGElement>(".bench-plot__track");
    if (!track || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);
  const activeAxis = axes.find((axis) => axis.id === activeAxisId) ?? axes[0];
  const ko = locale === "ko";

  const moveRow = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : -2;
    if (next === -2) return;
    event.preventDefault();
    const target = axes[(next + axes.length) % axes.length];
    if (!target) return;
    onSelect(target.id, activeToolId);
    rowRefs.current[(next + axes.length) % axes.length]?.focus();
  };
  const moveTool = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? index + 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? index - 1 : -2;
    if (next === -2 || !activeAxis) return;
    event.preventDefault();
    const wrapped = (next + BENCHMARK_TOOLS.length) % BENCHMARK_TOOLS.length;
    const tool = BENCHMARK_TOOLS[wrapped];
    if (!tool) return;
    onSelect(activeAxis.id, tool.id);
    toolRefs.current[wrapped]?.focus();
  };

  if (!activeAxis) return null;
  const dotRadius = width >= 600 ? 10 : 7.5;
  const activeCell = activeAxis.cells[activeToolId];
  const activeTool = BENCHMARK_TOOLS.find((tool) => tool.id === activeToolId) ?? BENCHMARK_TOOLS[0]!;
  const docUrl = activeToolId === "toonstudio" ? null : activeAxis.documentation?.[activeToolId] ?? null;

  return (
    <section className="bench-plot" data-testid="benchmark-dot-plot" aria-label={ko ? "축별 도구 위치" : "Tools on each axis"}>
      <div className="bench-plot__scale" aria-hidden="true">
        <span>{ko ? "없음" : "None"}</span>
        <span>{ko ? "지원" : "Built in"}</span>
      </div>
      <div role="tablist" aria-orientation="vertical" aria-label={ko ? "비교 축" : "Comparison axes"} className="bench-plot__rows" ref={rowsRef}>
        {axes.map((axis, index) => {
          const selected = axis.id === activeAxis.id;
          const behind = isToonStudioBehind(axis);
          return (
            <div key={axis.id} className="bench-plot__row" data-selected={selected} data-behind={behind} data-testid={`benchmark-dot-row-${axis.id}`}>
              <button
                ref={(node) => { rowRefs.current[index] = node; }}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-testid={`benchmark-dot-axis-${axis.id}`}
                className="bench-plot__axis"
                onClick={() => onSelect(axis.id, activeToolId)}
                onKeyDown={(event) => moveRow(event, index)}
              >
                <span>{pick(axis.shortLabel, locale)}</span>
                {behind ? <span className="bench-plot__behind">{ko ? "뒤처짐" : "Behind"}</span> : null}
              </button>
              <svg viewBox={`0 0 ${width} ${ROW_H}`} className="bench-plot__track" aria-hidden="true">
                <line x1={PAD_X} x2={width - PAD_X} y1={ROW_H / 2} y2={ROW_H / 2} className="bench-plot__line" />
                {stackedDots(axis, width).map(({ tool, x, y }) => {
                  const own = tool.id === "toonstudio";
                  const picked = selected && tool.id === activeToolId;
                  return (
                    // 키보드는 왼쪽 축 단추와 아래 도구 단추로 같은 선택을 한다. 점은 마우스·손가락 지름길이다.
                    <g
                      key={tool.id}
                      className={cn("bench-plot__dot", own && "bench-plot__dot--own", picked && "bench-plot__dot--picked")}
                      data-tool={tool.id}
                      transform={`translate(${x} ${y})`}
                      onClick={() => onSelect(axis.id, tool.id)}
                    >
                      <circle r={(own ? 1.2 : 1) * dotRadius} />
                      <text dy="0.35em" textAnchor="middle" fontSize={dotRadius}>{TOOL_MARK[tool.id]}</text>
                    </g>
                  );
                })}
              </svg>
            </div>
          );
        })}
      </div>

      <div className="bench-plot__legend" role="group" aria-label={ko ? "도구" : "Tools"}>
        {BENCHMARK_TOOLS.map((tool, index) => (
          <button
            key={tool.id}
            ref={(node) => { toolRefs.current[index] = node; }}
            type="button"
            aria-pressed={tool.id === activeToolId}
            data-testid={`benchmark-dot-tool-${tool.id}`}
            className={cn("bench-plot__tool", tool.id === "toonstudio" && "bench-plot__tool--own")}
            onClick={() => onSelect(activeAxis.id, tool.id)}
            onKeyDown={(event) => moveTool(event, index)}
          >
            <span className="bench-plot__mark" aria-hidden="true">{TOOL_MARK[tool.id]}</span>
            {tool.shortName}
          </button>
        ))}
      </div>

      <div className="bench-plot__detail" data-testid="benchmark-dot-detail" aria-live="polite">
        <p className="bench-plot__detail-head">
          <strong>{activeTool.shortName}</strong>
          <span>{pick(activeAxis.shortLabel, locale)}</span>
          <span className={cn("ts-status-pill", BENCHMARK_STATUS_META[activeCell.status].toneClass)}>{pick(BENCHMARK_STATUS_META[activeCell.status].label, locale)}</span>
        </p>
        <p className="bench-plot__note">{pick(activeCell.note, locale)}</p>
        <p className="bench-plot__source">
          {docUrl ? (
            <a href={docUrl} target="_blank" rel="noreferrer noopener" data-testid="benchmark-dot-source">
              {new URL(docUrl).hostname}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          ) : activeToolId === "toonstudio" ? (
            <span>{ko ? "코드에서 확인" : "Checked in code"}</span>
          ) : (
            <span data-testid="benchmark-dot-source">{ko ? "공개 스펙 문서" : "Public spec docs"}</span>
          )}
          <time dateTime={STUDIO_BENCHMARK_DATE}>{ko ? `기준일 ${STUDIO_BENCHMARK_DATE}` : `As of ${STUDIO_BENCHMARK_DATE}`}</time>
        </p>
        {activeToolId === "toonstudio" ? <BenchmarkCodeEvidence key={activeAxis.id} paths={activeAxis.evidencePaths} locale={locale} testId="benchmark-dot-source" /> : null}
      </div>
    </section>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

import { PrintDefs } from "../core/PrintDefs";
import { PrintStage } from "../core/PrintStage";
import { PrintStamp } from "../core/PrintStamp";
import { StatusMark } from "../core/StatusMark";
import { printSlotStyle } from "../core/print-motion-schedule";
import { printArrow } from "../core/print-tone";
import type { Bi, PlateId, StampKind } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";
import { layoutFlow } from "./flow-layout";
import type { FlowNode } from "./sequence-types";
import "./storyboard-flow.css";

export interface StoryboardFlowProps {
  readonly nodes: readonly FlowNode[];
  readonly plate: PlateId;
  /** 정직 표시 도장(예: 견본). */
  readonly stamp?: StampKind;
  /** 가로 배치에서 레인(줄) 이름. 노드의 lane 번호와 짝. */
  readonly lanes?: readonly Bi[];
  /** 그림 이름(읽기 도구). */
  readonly label: Bi;
  /** 그림 아래 한 줄(예: 꼬리표가 무엇인지). */
  readonly caption?: Bi;
  readonly className?: string;
}

const DEPS_WORD: Bi = { ko: "선행", en: "After" };
const DUE_WORD: Bi = { ko: "마감", en: "Due" };
const MOVING_MARKS = new Set(["half", "alert"]);

function pathOf(points: readonly (readonly [number, number])[]): string {
  return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`).join("");
}

/**
 * 의존이 있는 흐름 — 원고 칸 노드 + 직교 먹 화살표. 최장 경로로 층을 나누고 좁으면 세로로 바꾼다.
 * 막힌 노드에서 나가는 길은 점선. 마감은 노드 위 꼬리표로만 — 시작일이 없으니 기간 막대는 그리지 않는다.
 */
export function StoryboardFlow({ nodes, plate, stamp, lanes, label, caption, className }: StoryboardFlowProps) {
  const { text } = usePrintCopy();
  const defsId = `sf${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  useEffect(() => {
    const node = boxRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const laneLeft = lanes && lanes.length > 0 ? 88 : 0;
  const layout = useMemo(() => layoutFlow(nodes, { width: Math.max(200, width - laneLeft) }), [laneLeft, nodes, width]);
  const showLanes = laneLeft > 0 && layout.orientation === "horizontal";
  const offset = showLanes ? laneLeft : 0;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const placed = [...layout.nodes].sort((a, b) => a.rank - b.rank || a.order - b.order);

  return (
    <PrintStage as="figure" reveal="view" plate={plate} hideReplay className={cn("sf", className)} aria-label={text(label)}>
      <div className="sf-sheet">
        {stamp ? <PrintStamp kind={stamp} size="sm" className="sf-stamp" /> : null}
        <div ref={boxRef} className="sf-box">
          <div className="sf-canvas" data-orientation={layout.orientation} style={{ width: layout.width + offset, height: layout.height }}>
            <svg className="sf-edges" width={layout.width + offset} height={layout.height} aria-hidden="true" focusable="false">
              <PrintDefs id={defsId} plate={plate} sketch={false} />
              <g transform={`translate(${offset} 0)`}>
                {layout.edges.map((edge) => {
                  const source = layout.nodes.find((node) => node.id === edge.from);
                  const blocked = byId.get(edge.from)?.status.mark === "blocked";
                  const slot = printSlotStyle({ at: Math.min(400, 250 + (source?.rank ?? 0) * 40), dur: 300 });
                  return (
                    <path
                      key={`${edge.from}-${edge.to}`}
                      d={pathOf(edge.points)}
                      className={blocked ? "sf-edge pm-place" : "sf-edge pm-draw"}
                      data-blocked={blocked ? "true" : undefined}
                      pathLength={blocked ? undefined : 1}
                      markerEnd={printArrow(defsId)}
                      style={slot as CSSProperties}
                    />
                  );
                })}
              </g>
            </svg>
            {showLanes ? lanes?.map((lane, index) => {
              const row = layout.nodes.find((node) => byId.get(node.id)?.lane === index);
              return row ? <span key={lane.ko} className="sf-lane" style={{ top: row.y + row.h / 2 }}>{text(lane)}</span> : null;
            }) : null}
            <ol className="sf-nodes">
              {placed.map((place) => {
                const node = byId.get(place.id);
                if (!node) return null;
                const deps = node.deps.map((dep) => byId.get(dep)).filter((dep): dep is FlowNode => Boolean(dep));
                return (
                  <li
                    key={node.id}
                    className="sf-node pm-set"
                    data-mark={node.status.mark}
                    data-moving={MOVING_MARKS.has(node.status.mark) ? "true" : undefined}
                    style={{ left: place.x + offset, top: place.y, width: place.w, height: place.h, ...printSlotStyle({ at: Math.min(400, place.rank * 70), dur: 220 }) } as CSSProperties}
                  >
                    {node.tag ? <span className="sf-tag"><span className="sf-sr">{text(DUE_WORD)} </span>{text(node.tag)}</span> : null}
                    <span className="sf-label">{text(node.label)}</span>
                    <StatusMark kind={node.status.mark} size={16} label={node.status.label} className="sf-status" />
                    {deps.length > 0 ? <span className="sf-sr">{text(DEPS_WORD)}: {deps.map((dep) => text(dep.label)).join(", ")}</span> : null}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        {caption ? <figcaption className="sf-caption">{text(caption)}</figcaption> : null}
      </div>
    </PrintStage>
  );
}

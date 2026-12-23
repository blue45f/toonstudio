import type { CSSProperties } from "react";

import { INFRA_MAP_COLUMNS, infraMapRoute } from "./studio-infra-map";
import type { InfraMapPoint, InfraMapView } from "./studio-infra-map";
import { INFRA_ARCHITECTURE_DIAGRAMS } from "./studio-infra-architecture-diagrams";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioInfraMapProps {
  readonly view: InfraMapView;
  readonly selectedId: string;
  readonly onSelect: (nodeId: string, trigger: HTMLButtonElement) => void;
}

const percentX = (col: number) => ((col + 0.5) / INFRA_MAP_COLUMNS) * 100;

/** 그림 구성도: 칸은 단추, 선은 연결, 점은 자료가 흐르는 쪽. 점은 고른 칸에 닿은 선에서만 세 번 흐르고 멈춘다. */
export function StudioInfraMap({ view, selectedId, onSelect }: StudioInfraMapProps) {
  const bt = useBilingual("StudioInfraMap");
  const diagram = INFRA_ARCHITECTURE_DIAGRAMS.find((item) => item.id === view.id);
  if (!diagram) return null;

  const percentY = (row: number) => ((row + 0.5) / view.rows) * 100;
  const links = diagram.edges.map((edge) => ({
    edge,
    route: infraMapRoute(view, edge),
    live: edge.fromId === selectedId || edge.toId === selectedId,
  })).filter(({ route }) => route.length > 1);

  const flowStyle = (route: readonly InfraMapPoint[]): CSSProperties => {
    const from = route[0]!;
    const to = route[route.length - 1]!;
    const middle = route.length > 2 ? route[1]! : { col: (from.col + to.col) / 2, row: (from.row + to.row) / 2 };
    const at = (point: InfraMapPoint) => `${percentX(point.col)}%, ${percentY(point.row)}%`;
    return { "--flow-from": at(from), "--flow-middle": at(middle), "--flow-to": at(to) } as CSSProperties;
  };

  const headStyle = (route: readonly InfraMapPoint[]): CSSProperties => {
    const to = route[route.length - 1]!;
    const before = route[route.length - 2]!;
    const stepCol = Math.sign(to.col - before.col);
    const stepRow = Math.sign(to.row - before.row);
    return {
      insetInlineStart: `${percentX(to.col - stepCol / 2)}%`,
      insetBlockStart: `${percentY(to.row - stepRow / 2)}%`,
      rotate: `${Math.atan2(stepRow, stepCol)}rad`,
    };
  };

  return (
    <div
      role="group"
      aria-label={bt("구성도", "Service map")}
      className="infra-map"
      style={{ "--map-rows": view.rows } as CSSProperties}
      data-testid="infra-map"
    >
      <svg className="infra-map__lines" viewBox={`0 0 100 100`} preserveAspectRatio="none" aria-hidden="true">
        {links.map(({ edge, route, live }) => (
          <polyline
            key={edge.id}
            data-map-edge={edge.id}
            data-live={live}
            data-accent={edge.accent ?? "muted"}
            points={route.map((point) => `${percentX(point.col)},${percentY(point.row)}`).join(" ")}
            strokeDasharray={edge.dashed ? "5 5" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {links.map(({ edge, route, live }) => (
        <span key={edge.id} aria-hidden="true" className="infra-map__head" data-live={live} data-accent={edge.accent ?? "muted"} style={headStyle(route)} />
      ))}
      {links.filter(({ live }) => live).map(({ edge, route }) => (
        <span key={`${selectedId}-${edge.id}`} aria-hidden="true" className="infra-map__flow" data-accent={edge.accent ?? "muted"} style={flowStyle(route)} />
      ))}
      {view.nodes.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className="infra-map__node"
            data-map-node={item.id}
            data-kind={diagram.nodes.find((source) => source.id === item.id)?.badgeKind}
            aria-pressed={item.id === selectedId}
            style={{ gridColumn: item.col + 1, gridRow: item.row + 1 }}
            onClick={(event) => onSelect(item.id, event.currentTarget)}
          >
            <Icon size={24} aria-hidden="true" />
            <span>{bt(item.name.ko, item.name.en)}</span>
          </button>
        );
      })}
    </div>
  );
}

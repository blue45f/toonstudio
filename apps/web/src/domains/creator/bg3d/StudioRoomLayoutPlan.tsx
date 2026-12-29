import { useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Studio3DObjectInstance } from "../workspace/multi-object-layout";
import { studioRoomObjectFootprint, studioRoomObjectHeading } from "../workspace/studio-room-object-spacing";

const WIDTH = 280, HEIGHT = 208, INSET = 24;

function project(objects: readonly Studio3DObjectInstance[], selectedId: string | null) {
  // 원점도 함께 담아 소품이 하나일 때도 이동 방향이 보이게 한다.
  let left = 0, right = 0, back = 0, front = 0;
  const items = objects.flatMap((item, index) => {
    const base = item.visible && studioRoomObjectFootprint(item);
    if (!base) return [];
    const rx = base.radius({ x: 1, z: 0 }), rz = base.radius({ x: 0, z: 1 });
    left = Math.min(left, base.x - rx);
    right = Math.max(right, base.x + rx);
    back = Math.min(back, base.z - rz);
    front = Math.max(front, base.z + rz);
    return [{ id: item.id, number: index + 1, selected: item.id === selectedId,
      base, heading: studioRoomObjectHeading(item) }];
  });
  if (!items.length) return null;

  const unit = Math.min((WIDTH - 2 * INSET) / Math.max(1, right - left), (HEIGHT - 2 * INSET) / Math.max(1, front - back));
  const x0 = (WIDTH - (left + right) * unit) / 2, z0 = (HEIGHT - (back + front) * unit) / 2;
  const step = [0.1, 0.25, 0.5, 1, 2, 5].find(metres => metres * unit >= 19) ?? 10;
  // 정면 표시를 가리지 않도록 작은 소품의 번호는 뒤쪽에 둔다. 번호가 겹치면 선택한 소품과 상판 위 소품을 우선한다.
  const reserved: { x: number; z: number }[] = [];
  const shapes = items.sort((a, b) => Number(b.selected) - Number(a.selected) || b.base.bottom - a.base.bottom)
    .map(({ id, number, base, heading, selected }) => {
      const x = x0 + base.x * unit, z = z0 + base.z * unit;
      const w = base.width * unit, d = base.depth * unit;
      const offset = w < 22 || d < 32 ? d / 2 + 12 : 0;
      const angle = heading * Math.PI / 180;
      const label = { x: x - Math.sin(angle) * offset, z: z - Math.cos(angle) * offset };
      const show = reserved.every(other => Math.hypot(other.x - label.x, other.z - label.z) >= 21);
      if (show) reserved.push(label);
      if (selected && offset) reserved.push({ x, z });
      return { id, number, selected, heading, x, z, w, d, height: base.bottom, label: show ? label : null };
    }).reverse();
  return { shapes, x0, z0, step, grid: step * unit };
}

/** 정밀 편집에서 가로 여유가 있을 때만 배치 목록을 위에서 본다. 조절은 목록에서만 한다. */
export function StudioRoomLayoutPlan({ objects, selectedId, selectedName }: {
  readonly objects: readonly Studio3DObjectInstance[];
  readonly selectedId: string | null;
  readonly selectedName: string | undefined;
}) {
  const bt = useBilingual("StudioMultiObjectPanel");
  const pattern = useId();
  const plan = project(objects, selectedId);
  if (!plan) return null;
  const { shapes, x0, z0, step, grid } = plan;
  const active = shapes.find(shape => shape.selected);

  return (
    <figure className="hidden w-full min-w-0 max-w-[19rem] justify-self-center space-y-1.5 @[1160px]/roomplan:block" data-testid="stage-layout-plan">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h4 className="text-sm font-semibold">{bt("배치 예정", "Planned layout")}</h4>
        <span className="text-fg-2">{bt(`한 칸 ${step} m`, `${step} m grid`)}</span>
      </div>
      <svg role="img" aria-label={bt("위에서 본 소품의 위치와 방향", "Top view of prop positions and directions")}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full rounded-lg border border-line bg-panel">
        <defs>
          <pattern id={pattern} x={x0} y={z0} width={grid} height={grid} patternUnits="userSpaceOnUse">
            <path d={`M 0 ${grid} V 0 H ${grid}`} fill="none" stroke="currentColor" strokeOpacity={0.2} />
          </pattern>
        </defs>
        <rect width={WIDTH} height={HEIGHT} fill={`url(#${pattern})`} />
        <path d={`M 0 ${z0} H ${WIDTH} M ${x0} 0 V ${HEIGHT}`} stroke="currentColor" strokeOpacity={0.3} />
        {/* +Z는 도면 아래쪽이다. 위에서 보면 양의 Y축 회전은 반시계 방향이다. */}
        {shapes.map(({ id, x, z, w, d, heading, selected }) => (
          <g key={id} data-object-id={id} data-selected={selected} className={selected ? "text-accent" : "text-fg-2"}
            transform={`translate(${x} ${z}) rotate(${-heading})`} fill="currentColor">
            <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={Math.min(2, w / 6, d / 6)}
              fillOpacity={selected ? 0.32 : 0.13} stroke="currentColor" strokeWidth={selected ? 2.5 : 1.25} />
            <path d="M 0 0 l -4 -5 h 8 z" transform={`translate(0 ${d / 2}) scale(${Math.min(1, w / 8, d / 5)})`} />
          </g>
        ))}
        {shapes.map(({ id, number, label, selected }) => label && (
          <g key={id} transform={`translate(${label.x} ${label.z})`}>
            <circle r={9.5} className={selected ? "fill-accent stroke-accent" : "fill-card stroke-line"} />
            <text y={4.5} textAnchor="middle" fontSize={13} fontWeight={600}
              className={selected ? "fill-on-accent" : "fill-fg"}>{number}</text>
          </g>
        ))}
      </svg>
      <figcaption className="tabular-nums">
        {active ? <><strong>{active.number}. {selectedName}</strong> · {bt("높이", "Height")} {active.height.toFixed(3)} m · {Math.round(active.heading)}°</>
          : bt("번호는 목록 순서, 삼각형은 정면입니다.", "Numbers match the list. Triangles face forward.")}
      </figcaption>
    </figure>
  );
}

import type { StageGroundAxis, StagePlanAxes } from "./studio-stage-floor-axis";

export interface StagePlanOption {
  readonly id: string;
  readonly linkedId?: string;
  readonly name: string;
  readonly active?: boolean;
  readonly locked?: boolean;
}

export interface StagePlanAnchor extends StagePlanOption, StageGroundAxis {
  readonly kind: "character" | "environment" | "prop";
  readonly seated?: boolean;
  readonly yaw?: number;
  readonly outline?: readonly StageGroundAxis[];
}

interface Point { readonly x: number; readonly y: number }
const gap = 46;
const padding = 24;
const limit = 6;

/** 발밑의 실제 점은 고정하고 번호만 비어 있는 가장 가까운 자리로 뺀다. */
function numberPosition(point: Point, occupied: readonly Point[], width: number, height: number) {
  const xs = [point.x, padding, width - padding, ...occupied.flatMap(p => [p.x - gap, p.x + gap])];
  const ys = [point.y, padding, height - padding, ...occupied.flatMap(p => [p.y - gap, p.y + gap])];
  let best: Point | undefined;
  let nearest = Infinity;
  for (const x of xs) for (const y of ys) {
    if (x < padding || x > width - padding || y < padding || y > height - padding) continue;
    const distance = (x - point.x) ** 2 + (y - point.y) ** 2;
    if (distance >= nearest || occupied.some(p => Math.abs(x - p.x) < gap - 0.01 && Math.abs(y - p.y) < gap - 0.01)) continue;
    best = { x, y };
    if (!distance) return best;
    nearest = distance;
  }
  return best;
}

/** 좁은 화면 가운데 한 점에 몰리면 두 열 이상을 확보한 뒤 가까운 칸부터 채운다. */
function placeNumbers(points: readonly Point[], width: number, height: number) {
  const badges: Point[] = [];
  for (const point of points) {
    const next = numberPosition(point, badges, width, height);
    if (!next) break;
    badges.push(next);
  }
  if (badges.length === points.length) return badges;
  const columns = Math.floor((width - padding * 2) / gap) + 1;
  const rows = Math.ceil(points.length / columns);
  const cells = Array.from({ length: columns * rows }, (_, i) => ({
    x: width / 2 + (i % columns - (columns - 1) / 2) * gap,
    y: height / 2 + (Math.floor(i / columns) - (rows - 1) / 2) * gap,
  }));
  return points.map(point => {
    const distance = (c: Point) => (c.x - point.x) ** 2 + (c.y - point.y) ** 2;
    cells.sort((a, b) => distance(a) - distance(b));
    return cells.shift();
  });
}

const rank = { character: 0, environment: 1, prop: 2 };

/** 수평·깊이에 같은 축척을 쓴다. 넓은 장소의 외곽과 멀리 있는 카메라가 인물 사이 간격을 압축하지 않는다. */
export function stageOverheadPlan(
  objects: readonly StagePlanAnchor[], { right, toward }: StagePlanAxes, width: number,
) {
  const items = objects.filter(p => Number.isFinite(p.x) && Number.isFinite(p.z))
    .sort((a, b) => rank[a.kind] - rank[b.kind]);
  if (!items.length || !Number.isFinite(width) || width < 96) return null;
  // 선택한 물체의 자리는 먼저 확보하되, 화면의 번호 순서는 유지한다.
  const selected = items.filter(item => item.active).slice(0, limit);
  const other = items.filter(item => !item.active).slice(0, limit - selected.length);
  const shown = items.filter(item => selected.includes(item) || other.includes(item));
  const project = (p: StageGroundAxis) => ({ x: p.x * right.x + p.z * right.z, y: p.x * toward.x + p.z * toward.z });
  const positions = shown.map(project);
  const xs = positions.map(p => p.x), ys = positions.map(p => p.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const across = Math.max(...xs) - left, deep = Math.max(...ys) - top;
  // 좁은 패널에서도 여섯 개의 44px 버튼을 2열 3행으로 놓을 공간은 남긴다.
  const height = width < 320 ? padding * 2 + gap * 2 : 188;
  // 10 cm 단위 조절을 양쪽 가장자리에 고정된 두 점으로 오해하지 않도록 축척을 일정 구간 유지한다.
  const span = (length: number) => Math.max(1.5, Math.ceil(length * 2) / 2);
  const scale = Math.min((width - 2 * padding) / span(across), (height - 2 * padding) / span(deep));
  const pixel = (p: Point) => ({
    x: width / 2 + (p.x - left - across / 2) * scale,
    y: height / 2 + (p.y - top - deep / 2) * scale,
  });
  const badges = placeNumbers(positions.map(pixel), width, height);
  const markers = shown.map((item, index) => {
    const heading = item.yaw != null && Number.isFinite(item.yaw)
      ? project({ x: Math.sin(item.yaw), z: Math.cos(item.yaw) }) : null;
    return {
      item, point: pixel(positions[index]), badge: badges[index], number: index + 1,
      angle: heading ? Math.atan2(heading.x, -heading.y) * 180 / Math.PI : null,
      outline: item.outline?.map(p => pixel(project(p))),
    };
  });
  const people = markers.filter(m => m.item.kind === "character");
  const first = markers.find(m => m.item.active) ?? people[0];
  const others = first && people.filter(m => m !== first).map(m => ({
    ...(first.item.seated && m.item.seated ? { seated: true } : {}),
    number: m.number, distance: Math.hypot(m.item.x - first.item.x, m.item.z - first.item.z),
    depth: Math.round((project(first.item).y - project(m.item).y) * 100),
  }));
  const nearest = others?.sort((a, b) => a.distance - b.distance)[0];
  return {
    width, height, markers, right, toward, grid: pixel({ x: 0, y: 0 }), scale, more: items.length - shown.length,
    spacing: first && nearest ? { from: first.number, ...nearest } : null,
  };
}

export type StageOverheadPlan = NonNullable<ReturnType<typeof stageOverheadPlan>>;

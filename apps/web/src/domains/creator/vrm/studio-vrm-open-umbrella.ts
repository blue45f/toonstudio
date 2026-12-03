import type { BufferGeometry, Vector3 } from "three";

/** 손 소품과 장면 소품이 같은 재단을 쓴다. 일반 카탈로그에 Three 런타임을 미리 싣지 않는다. */
export type UmbrellaGeometryFactory = Pick<typeof import("three"), "BufferGeometry" | "Float32BufferAttribute" | "Vector3">;

type Surface = { positions: number[]; indices: number[] };
const RADIAL_ROWS = 7;
const PANEL_COLUMNS = 6;
const PANELS = 8;

function surface(): Surface {
  return { positions: [], indices: [] };
}

function vertex(buffer: Surface, p: Vector3) {
  const index = buffer.positions.length / 3;
  buffer.positions.push(p.x, p.y, p.z);
  return index;
}

/** 재질이 같은 살·마디·테두리는 하나의 버퍼에 이어 넣어 부품 수만큼 그리기 호출이 늘지 않게 한다. */
function tube(three: UmbrellaGeometryFactory, buffer: Surface, path: Vector3[], radius: number, sides = 6, roundedEnd = false) {
  const first = buffer.positions.length / 3;
  const tangent = new three.Vector3(), normal = new three.Vector3(), across = new three.Vector3(), point = new three.Vector3();
  for (let i = 0; i < path.length; i++) {
    tangent.subVectors(path[Math.min(path.length - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
    if (i === 0) normal.set(Math.abs(tangent.x) > 0.85 ? 0 : 1, Math.abs(tangent.x) > 0.85 ? 1 : 0, 0);
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    across.crossVectors(tangent, normal);
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides;
      vertex(buffer, point.copy(path[i]!).addScaledVector(normal, radius * Math.cos(angle)).addScaledVector(across, radius * Math.sin(angle)));
      if (i === 0) continue;
      const a = first + (i - 1) * sides + j, b = first + (i - 1) * sides + (j + 1) % sides;
      buffer.indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  let last = first + (path.length - 1) * sides;
  for (let j = 1; j < sides - 1; j++) buffer.indices.push(first, first + j + 1, first + j);
  if (roundedEnd) {
    const end = path[path.length - 1]!;
    for (const latitude of [Math.PI / 6, Math.PI / 3]) {
      const next = buffer.positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const a = j * Math.PI * 2 / sides;
        vertex(buffer, point.copy(end).addScaledVector(tangent, radius * Math.sin(latitude))
          .addScaledVector(normal, radius * Math.cos(latitude) * Math.cos(a))
          .addScaledVector(across, radius * Math.cos(latitude) * Math.sin(a)));
        const k = (j + 1) % sides;
        buffer.indices.push(last + j, last + k, next + j, last + k, next + k, next + j);
      }
      last = next;
    }
    const tip = vertex(buffer, point.copy(end).addScaledVector(tangent, radius));
    for (let j = 0; j < sides; j++) buffer.indices.push(last + j, last + (j + 1) % sides, tip);
  } else {
    for (let j = 1; j < sides - 1; j++) buffer.indices.push(last, last + j, last + j + 1);
  }
}

export function buildOpenUmbrella(three: UmbrellaGeometryFactory, color: string) {
  const cloth = surface(), metal = surface(), wood = surface(), trim = surface();
  const p = (x: number, y: number, z: number) => new three.Vector3(x, y, z);
  function clothPoint(panel: number, column: number, radial: number) {
    const angle = (panel + column) * Math.PI * 2 / PANELS;
    const bow = Math.sin(Math.PI * column);
    // 살 사이의 천이 안으로 당겨져 끝점 사이에 얕은 물결이 생긴다.
    const distance = 0.2985 * radial * (1 - 0.075 * radial * bow);
    return p(distance * Math.cos(angle), 0.414 - 0.132 * radial ** 1.75 + 0.013 * radial ** 1.4 * bow, distance * Math.sin(angle));
  }
  for (let panel = 0; panel < PANELS; panel++) {
    const apex = vertex(cloth, p(0, 0.414, 0));
    for (let row = 1; row <= RADIAL_ROWS; row++) {
      for (let column = 0; column <= PANEL_COLUMNS; column++) {
        const current = vertex(cloth, clothPoint(panel, column / PANEL_COLUMNS, row / RADIAL_ROWS));
        if (column === 0) continue;
        if (row === 1) cloth.indices.push(apex, current, current - 1);
        else {
          const upper = current - PANEL_COLUMNS - 1;
          cloth.indices.push(upper - 1, upper, current - 1, upper, current, current - 1);
        }
      }
    }
    const rib = Array.from({ length: RADIAL_ROWS + 1 }, (_, i) => {
      const v = clothPoint(panel, 0, i / RADIAL_ROWS); v.y -= 0.0025; return v;
    });
    tube(three, metal, rib, 0.0017, 5);
    tube(three, metal, [p(0, 0.220, 0), rib[4]!], 0.0014, 5);
    const hem = Array.from({ length: PANEL_COLUMNS + 1 }, (_, i) => clothPoint(panel, i / PANEL_COLUMNS, 1));
    tube(three, trim, hem, 0.0016, 4);
  }
  tube(three, metal, [p(0, -0.274, 0), p(0, 0.413, 0)], 0.008, 12);
  tube(three, metal, [p(0, 0.207, 0), p(0, 0.233, 0)], 0.012, 12);
  tube(three, metal, [p(0, 0.410, 0), p(0, 0.425, 0)], 0.006, 10);
  const handle = Array.from({ length: 7 }, (_, i) => {
    const t = i / 6; return p(-0.015 * (1 - Math.cos(t * Math.PI)), -0.277 - 0.052 * t, 0);
  });
  // 저장된 주손 접점 (-0.03, -0.35, 0)을 곧은 나무 손잡이가 통과한다. 보조손은 위의 축을 쥔다.
  handle.push(p(-0.030, -0.35, 0));
  for (let i = 0; i <= 12; i++) {
    const angle = i * Math.PI / 12;
    handle.push(p(-0.055 + 0.025 * Math.cos(angle), -0.355 - 0.025 * Math.sin(angle), 0));
  }
  handle.push(p(-0.080, -0.339, 0));
  tube(three, wood, handle, 0.008, 10, true);
  tube(three, trim, [p(0, -0.281, 0), p(0, -0.272, 0)], 0.009, 12);
  function geometry(buffer: Surface): BufferGeometry {
    const result = new three.BufferGeometry();
    result.setAttribute("position", new three.Float32BufferAttribute(buffer.positions, 3));
    result.setIndex(buffer.indices);
    result.computeVertexNormals();
    return result;
  }
  return [
    { name: "canopy", geometry: geometry(cloth), color, roughness: 0.86, metalness: 0 },
    { name: "frame", geometry: geometry(metal), color: "#45575a", roughness: 0.48, metalness: 0.47 },
    { name: "handle", geometry: geometry(wood), color: "#9d6d42", roughness: 0.62, metalness: 0 },
    { name: "binding", geometry: geometry(trim), color: "#bb7057", roughness: 0.78, metalness: 0.03 },
  ];
}

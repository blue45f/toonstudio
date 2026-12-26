import { BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Ray, Vector3, type Mesh } from "three";

import type { QuickExpressionPresetId } from "./studio-3d-tactile-pose-controls";
import type { StudioMannequinSpec } from "./studio-mannequin-model";

/** 눈의 반높이와 기울기, 눈썹 중심과 기울기, 입의 반너비·반높이와 입꼬리 높이. 단위는 머리 길이다. */
const EXPRESSIONS = {
  calm:     { lid: 0.027, tilt:  0.001, arch: 0.003, brow: 0.666, slope: -0.003, width: 0.084, gap: 0.007, corner:  0.003 },
  smile:    { lid: 0.014, tilt:  0.003, arch: 0.016, brow: 0.675, slope: -0.007, width: 0.110, gap: 0.009, corner:  0.035 },
  angry:    { lid: 0.018, tilt:  0.013, arch: 0.002, brow: 0.642, slope:  0.024, width: 0.084, gap: 0.008, corner: -0.012 },
  sad:      { lid: 0.019, tilt: -0.011, arch: 0.004, brow: 0.670, slope: -0.024, width: 0.076, gap: 0.007, corner: -0.027 },
  surprise: { lid: 0.041, tilt:  0.000, arch: 0.004, brow: 0.712, slope: -0.004, width: 0.043, gap: 0.036, corner:  0.000 },
} as const;

// 머리 관절 안에서 실제 삼각형을 읽는다. 둥근 머리와 면으로 깎은 머리는 같은 위치에서도 깊이가 다르다.
function skinDepth(shell: Mesh, unit: number) {
  shell.updateMatrix();
  const position = shell.geometry.getAttribute("position");
  const index = shell.geometry.index;
  const vertices = Array.from({ length: position.count }, (_, i) =>
    new Vector3().fromBufferAttribute(position, i).applyMatrix4(shell.matrix).divideScalar(unit));
  // 표정이 바뀔 때마다 정점 610개를 얼굴 전체와 대조하지 않도록 높이별로 후보를 추린다.
  type Facet = { a: Vector3; b: Vector3; c: Vector3; left: number; right: number };
  const rows = Array.from({ length: 32 }, (): Facet[] => []);
  const row = (y: number) => Math.max(0, Math.min(rows.length - 1, Math.floor(y * rows.length)));
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = vertices[index?.getX(i) ?? i];
    const b = vertices[index?.getX(i + 1) ?? i + 1];
    const c = vertices[index?.getX(i + 2) ?? i + 2];
    const bottom = Math.min(a.y, b.y, c.y), top = Math.max(a.y, b.y, c.y);
    if (bottom > 0.8 || top < 0.25 || Math.max(a.z, b.z, c.z) < 0.1) continue;
    const facet = { a, b, c, left: Math.min(a.x, b.x, c.x), right: Math.max(a.x, b.x, c.x) };
    for (let r = row(bottom); r <= row(top); r++) rows[r].push(facet);
  }
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const hit = new Vector3();
  return (x: number, y: number) => {
    ray.origin.set(x, y, 1);
    let front = -Infinity;
    for (const { a, b, c, left, right } of rows[row(y)]) {
      if (x < left || x > right) continue;
      if (ray.intersectTriangle(a, b, c, false, hit)) front = Math.max(front, hit.z);
    }
    if (!Number.isFinite(front)) throw new Error("표정을 놓을 인형 얼굴의 앞면이 없어요.");
    return front;
  };
}

const LENGTH_STEPS = 16;
const SIDES = 8;
const STRIDE = (LENGTH_STEPS - 1) * SIDES + 2;

/** 양 눈과 눈썹, 입을 재질 하나로 묶고, 각 단면의 뒤쪽을 피부 안에 묻는다. */
export function createStudioMannequinFace(shell: Mesh, spec: StudioMannequinSpec) {
  const { headUnit: unit, params: { faceWidth = 1, eyeScale = 1, chinLength = 1 } } = spec;
  const depth = skinDepth(shell, unit);
  const geometry = new BufferGeometry();
  const points = new Float32BufferAttribute(5 * STRIDE * 3, 3).setUsage(DynamicDrawUsage);
  const normals = new Float32BufferAttribute(5 * STRIDE * 3, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", points);
  geometry.setAttribute("normal", normals);
  const indices: number[] = [];
  for (let start = 0; start < points.count; start += STRIDE) {
    const vertex = (i: number, j: number) => {
      if (i === 0) return start;
      if (i === LENGTH_STEPS) return start + STRIDE - 1;
      return start + 1 + (i - 1) * SIDES + j % SIDES;
    };
    for (let i = 0; i < LENGTH_STEPS; i++) {
      for (let j = 0; j < SIDES; j++) {
        const b = vertex(i, j + 1), c = vertex(i + 1, j);
        if (i > 0) indices.push(vertex(i, j), b, c);
        if (i + 1 < LENGTH_STEPS) indices.push(b, vertex(i + 1, j + 1), c);
      }
    }
  }
  geometry.setIndex(indices);

  function feature(
    part: number, center: number, radius: number, thickness: number, relief: number, curve: (t: number) => number,
  ) {
    let index = part * STRIDE;
    for (let i = 0; i <= LENGTH_STEPS; i++) {
      const tip = i === 0 || i === LENGTH_STEPS;
      const t = -Math.cos(Math.PI * i / LENGTH_STEPS);
      const taper = tip ? 0 : Math.sin(Math.PI * i / LENGTH_STEPS);
      const x = (center + t * radius) * faceWidth;
      for (let j = 0; j < (tip ? 1 : SIDES); j++) {
        const angle = 2 * Math.PI * j / SIDES;
        const y = curve(t) + thickness * taper * Math.cos(angle);
        const z = depth(x, y) - 0.001 + relief * taper * Math.sin(angle);
        points.setXYZ(index++, x * unit, y * unit, z * unit);
      }
    }
  }

  function shape(expression: QuickExpressionPresetId) {
    const pose = EXPRESSIONS[expression];
    for (const side of [-1, 1]) {
      const offset = side < 0 ? 0 : 2;
      feature(offset, side * 0.17, 0.055 * eyeScale, pose.lid * eyeScale, 0.011,
        t => 0.59 + side * t * pose.tilt + pose.arch * (0.5 - t * t));
      feature(offset + 1, side * 0.17, 0.075, 0.009, 0.006,
        t => pose.brow + side * t * pose.slope + 0.012 * (1 - t * t));
    }
    feature(4, 0, pose.width, pose.gap, 0.006, t => 0.363 - 0.02 * (chinLength - 1) + pose.corner * (t * t - 0.4));
    geometry.computeVertexNormals();
  }

  // 같은 두상에서 다시 고른 표정은 검산된 정점과 법선을 같은 GPU 버퍼에 돌려놓는다.
  const poses = new Map<QuickExpressionPresetId, { points: Float32Array; normals: Float32Array }>();
  let current: QuickExpressionPresetId | undefined;
  function apply(expression: QuickExpressionPresetId) {
    if (current === expression) return;
    const previous = poses.get(expression);
    if (previous) {
      points.array.set(previous.points);
      normals.array.set(previous.normals);
      normals.needsUpdate = true;
    } else {
      shape(expression);
      poses.set(expression, { points: new Float32Array(points.array), normals: new Float32Array(normals.array) });
    }
    points.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    current = expression;
  }
  return { geometry, apply };
}

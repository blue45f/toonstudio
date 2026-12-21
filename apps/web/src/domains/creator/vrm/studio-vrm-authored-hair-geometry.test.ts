import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  bendStudioVrmAuthoredHairAlongSpine,
  createStudioVrmAuthoredHairClumpGeometry,
  createStudioVrmAuthoredHairGeometry,
  mergeStudioVrmAuthoredHairGeometry,
  resolveStudioVrmAuthoredHairClumpCenter,
  studioVrmAuthoredCapHairlineHeight,
} from "./studio-vrm-authored-hair-geometry";

import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

const CLUMP: AvatarForgeHairPart = {
  id: "test-clump",
  role: "bang",
  primitive: "tapered-capsule",
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  baseColor: "#25171b",
  shadowColor: "#0d080a",
  tipColor: "#e09bad",
  taper: 0.72,
  curl: 0.35,
  shine: 0.65,
  wave: 0.4,
  waveFrequency: 2.4,
};

function bounds(geometry: THREE.BufferGeometry): THREE.Vector3 {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) throw new Error("missing bounds");
  return box.getSize(new THREE.Vector3());
}

describe("studio-vrm-authored-hair-geometry", () => {
  it("builds a closed faceted clump instead of a radial capsule", () => {
    const geometry = createStudioVrmAuthoredHairClumpGeometry(CLUMP);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const color = geometry.getAttribute("color");
    const uv = geometry.getAttribute("uv");

    expect(position.count).toBe((24 + 1) * (8 + 1) * 2);
    expect(normal.count).toBe(position.count);
    expect(color.count).toBe(position.count);
    expect(uv.count).toBe(position.count);
    const size = bounds(geometry);
    expect(size.x).toBeGreaterThan(size.z * 3);
    expect(size.y).toBeGreaterThan(size.x * 0.8);
    geometry.dispose();
  });

  it("tapers to a narrow tip and carries shadow-to-highlight vertex colour variation", () => {
    const geometry = createStudioVrmAuthoredHairClumpGeometry(CLUMP);
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const columns = 9;
    const rows = 25;

    const rowWidth = (row: number) => {
      let minimum = Number.POSITIVE_INFINITY;
      let maximum = Number.NEGATIVE_INFINITY;
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        minimum = Math.min(minimum, position.getX(index));
        maximum = Math.max(maximum, position.getX(index));
      }
      return maximum - minimum;
    };
    expect(rowWidth(rows - 1)).toBeLessThan(rowWidth(0) * 0.08);

    const edge = new THREE.Color(color.getX(0), color.getY(0), color.getZ(0));
    const ridgeIndex = Math.floor(columns / 2);
    const ridge = new THREE.Color(
      color.getX(ridgeIndex),
      color.getY(ridgeIndex),
      color.getZ(ridgeIndex),
    );
    expect(ridge.getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(
      edge.getHSL({ h: 0, s: 0, l: 0 }).l,
    );
    geometry.dispose();
  });

  it("모근은 짙게 남고 밝은 끝색이 중간부터 드러난다", () => {
    const geometry = createStudioVrmAuthoredHairClumpGeometry({
      ...CLUMP, baseColor: "#11101e", tipColor: "#f7f9ff", shine: 0,
    });
    try {
      const colors = geometry.getAttribute("color");
      // 앞면 9열 중 능선과 가장자리 사이에서 화면에 표시될 sRGB 밝기를 비교한다.
      const tone = (row: number) => new THREE.Color().fromBufferAttribute(colors, row * 9 + 2).convertLinearToSRGB().r;
      expect(tone(0)).toBeLessThan(0.12);
      expect(tone(6)).toBeLessThan(0.3);
      expect(tone(12)).toBeGreaterThan(tone(6));
      expect(tone(24)).toBeGreaterThan(0.52);
    } finally {
      geometry.dispose();
    }
  });

  it("pins the root and bounds extreme thin-part waves during style changes", () => {
    const extreme: AvatarForgeHairPart = {
      ...CLUMP,
      scale: [0.015, 2.8, 0.01],
      curl: 4,
      wave: 8,
      waveFrequency: 99,
    };
    expect(resolveStudioVrmAuthoredHairClumpCenter(extreme, 0)).toEqual([0, 0]);
    for (let step = 0; step <= 100; step += 1) {
      const centre = resolveStudioVrmAuthoredHairClumpCenter(extreme, step / 100);
      expect(centre.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(centre[0], centre[1])).toBeLessThan(0.72);
    }
  });

  it("clamps invalid progress and corrupt aspect values instead of emitting a broken buffer", () => {
    expect(resolveStudioVrmAuthoredHairClumpCenter(CLUMP, Number.NaN)).toEqual([0, 0]);
    expect(resolveStudioVrmAuthoredHairClumpCenter(CLUMP, -5)).toEqual([0, 0]);
    expect(resolveStudioVrmAuthoredHairClumpCenter(CLUMP, 5))
      .toEqual(resolveStudioVrmAuthoredHairClumpCenter(CLUMP, 1));
    const corrupt = {
      ...CLUMP,
      scale: [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
    } as AvatarForgeHairPart;
    expect(resolveStudioVrmAuthoredHairClumpCenter(corrupt, 0.6).every(Number.isFinite)).toBe(true);
  });

  it("preserves shell and bun parts while applying authored palette colours", () => {
    const cap = createStudioVrmAuthoredHairGeometry({
      ...CLUMP,
      id: "cap",
      role: "cap",
      primitive: "ellipsoid",
    });
    const bun = createStudioVrmAuthoredHairGeometry({
      ...CLUMP,
      id: "bun",
      role: "bun",
      primitive: "sphere",
    });
    expect(cap.getAttribute("color").count).toBe(cap.getAttribute("position").count);
    expect(bun.getAttribute("color").count).toBe(bun.getAttribute("position").count);
    cap.dispose();
    bun.dispose();
  });

  it("merges many authored parts into one renderable buffer", () => {
    const merged = mergeStudioVrmAuthoredHairGeometry([
      { part: CLUMP, matrix: new THREE.Matrix4().makeTranslation(-0.2, 0, 0) },
      {
        part: { ...CLUMP, id: "right" },
        matrix: new THREE.Matrix4().makeTranslation(0.2, 0, 0),
      },
      {
        part: { ...CLUMP, id: "cap", role: "cap", primitive: "ellipsoid" },
        matrix: new THREE.Matrix4(),
      },
    ]);
    expect(merged).not.toBeNull();
    expect(merged?.getAttribute("position").count).toBeGreaterThan(500);
    expect(merged?.getAttribute("color").count).toBe(merged?.getAttribute("position").count);
    merged?.dispose();
  });

  it("묶은 꼬리는 둥근 다발, 앞머리는 넓고 얕은 면이다 — 꼬리가 옆에서 막대 한 개로 보이지 않게", () => {
    const tail = bounds(createStudioVrmAuthoredHairClumpGeometry({ ...CLUMP, role: "tail", curl: 0, wave: 0 }));
    const bang = bounds(createStudioVrmAuthoredHairClumpGeometry({ ...CLUMP, curl: 0, wave: 0 }));
    expect(tail.z / tail.x).toBeGreaterThan(0.4);
    expect(bang.z / bang.x).toBeLessThan(0.33);
  });

  it("캡 헤어라인은 이마 상단 자연 위치(y≈0.14)에서 시작해 관자놀이·옆으로 부드럽게 내려간다(좌우 대칭)", () => {
    const center = studioVrmAuthoredCapHairlineHeight(0);
    expect(center).toBeCloseTo(0.14, 6);
    expect(center).toBeLessThan(0.18);
    expect(center).toBeGreaterThan(0.08);
    expect(studioVrmAuthoredCapHairlineHeight(0.5)).toBeLessThan(studioVrmAuthoredCapHairlineHeight(0.2));
    expect(studioVrmAuthoredCapHairlineHeight(0.9)).toBeLessThan(studioVrmAuthoredCapHairlineHeight(0.5));
    expect(studioVrmAuthoredCapHairlineHeight(-0.5)).toBeCloseTo(studioVrmAuthoredCapHairlineHeight(0.5), 9);
    expect(Number.isFinite(studioVrmAuthoredCapHairlineHeight(Number.NaN))).toBe(true);
  });

  it("가닥과 캡 모두 엔젤링(이방성 하이라이트) 밝기가 윤기(shine)에 비례해 살아 있고 측면에서도 끊기지 않는다", () => {
    const matte = createStudioVrmAuthoredHairClumpGeometry({ ...CLUMP, shine: 0.05 });
    const glossy = createStudioVrmAuthoredHairClumpGeometry({ ...CLUMP, shine: 0.85 });
    const ridgeLum = (geometry: THREE.BufferGeometry, row: number) => {
      const color = geometry.getAttribute("color");
      const idx = row * 9 + 4;
      return 0.299 * color.getX(idx) + 0.587 * color.getY(idx) + 0.114 * color.getZ(idx);
    };
    const glossyRing = ridgeLum(glossy, 8);
    const glossyRoot = ridgeLum(glossy, 0);
    const matteRing = ridgeLum(matte, 8);
    expect(glossyRing).toBeGreaterThan(glossyRoot * 1.2);
    expect(glossyRing).toBeGreaterThan(matteRing * 1.3);
    matte.dispose();
    glossy.dispose();

    const cap = createStudioVrmAuthoredHairGeometry({
      ...CLUMP,
      id: "cap",
      role: "cap",
      primitive: "ellipsoid",
      shine: 0.8,
    });
    const capPos = cap.getAttribute("position");
    const capCol = cap.getAttribute("color");
    let sideRingMax = 0;
    let napeLowMax = 0;
    for (let i = 0; i < capPos.count; i += 1) {
      const x = capPos.getX(i);
      const y = capPos.getY(i);
      const lum = 0.299 * capCol.getX(i) + 0.587 * capCol.getY(i) + 0.114 * capCol.getZ(i);
      if (Math.abs(x) > 0.55 && y > 0.35 && y < 0.62) sideRingMax = Math.max(sideRingMax, lum);
      if (y < -0.5) napeLowMax = Math.max(napeLowMax, lum);
    }
    expect(sideRingMax).toBeGreaterThan(napeLowMax * 1.15);
    cap.dispose();
  });

  it("가닥을 굽은 중심선을 따라 깐다 — 뿌리·끝이 중심선 양 끝에 오고 단면은 중심선 둘레에 머문다", () => {
    const part: AvatarForgeHairPart = { ...CLUMP, curl: 0, wave: 0 };
    const points = Array.from({ length: 9 }, (_, index) => {
      const t = index / 8;
      return new THREE.Vector3(0.01 * t, 0.1 - 0.1 * t, 0.05 + 0.02 * Math.sin(Math.PI * t));
    });
    const spine = {
      points,
      normals: points.map(() => new THREE.Vector3(0, 0, 1)),
      halfWidth: 0.012,
      thickness: 0.006,
    };
    const merged = mergeStudioVrmAuthoredHairGeometry([{ part, matrix: new THREE.Matrix4().makeScale(9, 9, 9), spine }]);
    expect(merged).not.toBeNull();
    const position = merged!.getAttribute("position");
    const columns = 9;
    const rowCentre = (row: number) => {
      const centre = new THREE.Vector3();
      for (let column = 0; column < columns; column += 1) {
        centre.add(new THREE.Vector3().fromBufferAttribute(position, row * columns + column));
      }
      return centre.divideScalar(columns);
    };
    expect(rowCentre(0).distanceTo(points[0]!)).toBeLessThan(spine.thickness);
    expect(rowCentre(24).distanceTo(points[8]!)).toBeLessThan(spine.thickness);
    // 행렬(×9 확대)은 무시되고, 모든 정점이 중심선에서 반폭 + 두께 안쪽이다.
    const segment = new THREE.Line3();
    const closest = new THREE.Vector3();
    for (let index = 0; index < position.count; index += 1) {
      const vertex = new THREE.Vector3().fromBufferAttribute(position, index);
      let nearest = Number.POSITIVE_INFINITY;
      for (let point = 0; point < points.length - 1; point += 1) {
        segment.set(points[point]!, points[point + 1]!).closestPointToPoint(vertex, true, closest);
        nearest = Math.min(nearest, closest.distanceTo(vertex));
      }
      expect(nearest).toBeLessThan(spine.halfWidth + spine.thickness);
    }
    // 앞면(국소 +z)은 중심선 법선(+z) 쪽, 뒷면은 반대쪽이다.
    expect(new THREE.Vector3().fromBufferAttribute(position, 12 * columns + 4).z).toBeGreaterThan(points[4]!.z);
    expect(new THREE.Vector3().fromBufferAttribute(position, (25 + 12) * columns + 4).z).toBeLessThan(points[4]!.z);
    const separate = createStudioVrmAuthoredHairClumpGeometry(part);
    bendStudioVrmAuthoredHairAlongSpine(separate, spine);
    for (const name of ["position", "normal", "color", "uv"]) {
      expect(merged!.getAttribute(name).array).toEqual(separate.getAttribute(name).array);
    }
    expect(merged!.getIndex()!.array).toEqual(separate.getIndex()!.array);
    separate.dispose();
    merged!.dispose();
  });

  it("중심선 점이 둘 미만이면 지오메트리를 건드리지 않는다", () => {
    const geometry = createStudioVrmAuthoredHairClumpGeometry(CLUMP);
    const before = Array.from(geometry.getAttribute("position").array);
    const spine = {
      points: [new THREE.Vector3()], normals: [new THREE.Vector3(0, 0, 1)], halfWidth: 1, thickness: 1,
    };
    bendStudioVrmAuthoredHairAlongSpine(geometry, spine);
    expect(Array.from(geometry.getAttribute("position").array)).toEqual(before);
    const merged = mergeStudioVrmAuthoredHairGeometry([{ part: CLUMP, matrix: new THREE.Matrix4().makeScale(2, 2, 2), spine }])!;
    for (const name of ["position", "normal"]) {
      expect(merged.getAttribute(name).array).toEqual(geometry.getAttribute(name).array);
    }
    merged.dispose();
    geometry.dispose();
  });

  it("캡 정수리 오프센터 가르마(x≈-0.18)가 두개골 바깥을 지키면서 자연스러운 골을 만들고 정점 백화를 억제한다", () => {
    const darkCap = createStudioVrmAuthoredHairGeometry({
      ...CLUMP,
      id: "cap",
      role: "cap",
      primitive: "ellipsoid",
      baseColor: "#352a28",
      shadowColor: undefined,
      tipColor: "#6b5148",
      shine: 0.42,
    });
    const pos = darkCap.getAttribute("position");
    const col = darkCap.getAttribute("color");
    const uv = darkCap.getAttribute("uv");
    let grooveSum = 0;
    let grooveCount = 0;
    let flankSum = 0;
    let flankCount = 0;
    let minRadius = Number.POSITIVE_INFINITY;
    let lumSum = 0;
    let lumMax = 0;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, y, z);
      minRadius = Math.min(minRadius, r);
      const lum = 0.299 * col.getX(i) + 0.587 * col.getY(i) + 0.114 * col.getZ(i);
      lumSum += lum;
      lumMax = Math.max(lumMax, lum);
      if (y > 0.55 && z > -0.2) {
        if (Math.abs(x + 0.18) < 0.08) {
          grooveSum += r;
          grooveCount += 1;
        }
        if (Math.abs(Math.abs(x + 0.18) - 0.22) < 0.08) {
          flankSum += r;
          flankCount += 1;
        }
      }
    }
    expect(minRadius).toBeGreaterThanOrEqual(1.003);
    expect(grooveCount).toBeGreaterThan(0);
    expect(flankCount).toBeGreaterThan(0);
    // 가르마 골이 양옆 모근 볼륨보다 명확히 낮아 헬멧형 매끈한 구 돔이 아니다.
    expect(flankSum / flankCount - grooveSum / grooveCount).toBeGreaterThan(0.018);
    // 어두운 밤색 모발의 정점 컬러가 뿌연 베이지로 백화되지 않고 깊은 본색을 유지한다.
    expect(lumSum / pos.count).toBeLessThan(0.09);
    expect(lumMax).toBeLessThan(0.2);
    // 캡 UV는 정수리(row=0)가 v=0, 헤어라인 끝(last)이 v=1 로 가닥과 일치한다.
    expect(uv.getY(0)).toBeCloseTo(0, 6);
    expect(uv.getY(uv.count - 1)).toBeCloseTo(1, 6);
    darkCap.dispose();
  });

  it("옆머리 좌/우 가닥은 얼굴 중심에 대해 대칭 S-웨이브와 안쪽 턱선 C-컬을 형성한다", () => {
    const leftSide: AvatarForgeHairPart = {
      ...CLUMP,
      id: "wavy-side-left",
      role: "side",
      position: [-0.44, -0.26, 0.08],
      curl: 0.28,
      wave: 0.55,
      waveFrequency: 2.8,
    };
    const rightSide: AvatarForgeHairPart = {
      ...leftSide,
      id: "wavy-side-right",
      position: [0.44, -0.26, 0.08],
    };
    expect(resolveStudioVrmAuthoredHairClumpCenter(leftSide, 0)).toEqual([0, 0]);
    expect(resolveStudioVrmAuthoredHairClumpCenter(rightSide, 0)).toEqual([0, 0]);
    for (const t of [0.25, 0.5, 0.75, 0.95]) {
      const [lx, lz] = resolveStudioVrmAuthoredHairClumpCenter(leftSide, t);
      const [rx, rz] = resolveStudioVrmAuthoredHairClumpCenter(rightSide, t);
      expect(lx).toBeCloseTo(-rx, 6);
      expect(lz).toBeCloseTo(rz, 6);
    }
    const [tipLx] = resolveStudioVrmAuthoredHairClumpCenter({ ...leftSide, wave: 0 }, 0.92);
    const [tipRx] = resolveStudioVrmAuthoredHairClumpCenter({ ...rightSide, wave: 0 }, 0.92);
    // 끝단 C-컬이 양쪽 모두 얼굴 안쪽(왼쪽은 +x, 오른쪽은 -x)으로 부드럽게 감긴다.
    expect(tipLx).toBeGreaterThan(0.05);
    expect(tipRx).toBeLessThan(-0.05);
  });
});

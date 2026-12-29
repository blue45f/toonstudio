import { Box3, BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3, type Object3D } from "three";

type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
type Section = readonly [y: number, x: number, z: number, radius: number];
type Flame = readonly Section[];

// 반지름이 0인 양 끝은 정점 하나로 닫는다. 화면에 붙는 평면 대신 어느 각도에서도 두께가 있는 불꽃이다.
function sculpt(geometry: BufferGeometry, flames: readonly Flame[]) {
  const sides = 12;
  const vertices: number[] = [], faces: number[] = [], uv: number[] = [];
  for (const flame of flames) {
    let previous = 0;
    for (let row = 0; row < flame.length; row++) {
      const [y, x, z, radius] = flame[row];
      const start = vertices.length / 3;
      for (let i = 0; i < (radius ? sides : 1); i++) {
        const angle = 2 * Math.PI * i / sides;
        vertices.push(x + radius * Math.cos(angle), y, z + radius * Math.sin(angle));
        uv.push(i / sides, row / (flame.length - 1));
      }
      if (row) {
        for (let i = 0; i < sides; i++) {
          const next = (i + 1) % sides;
          if (row === 1) faces.push(previous, start + i, start + next);
          else if (!radius) faces.push(previous + i, start, previous + next);
          else faces.push(previous + i, start + i, previous + next, previous + next, start + i, start + next);
        }
      }
      previous = start;
    }
  }
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.deleteAttribute("normal");
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function lick(x: number, z: number, tip: number, width: number, lean: number): Flame {
  return [
    [0.09, x * 0.65, z * 0.65, 0],
    [0.143, x * 0.88, z * 0.88, width],
    [0.174, x, z, width * 0.94],
    [0.16 + (tip - 0.16) * 0.52, x * 1.08 + lean, z * 1.06, width * 0.52],
    [0.16 + (tip - 0.16) * 0.78, x * 1.16 + lean, z, width * 0.22],
    [tip, x * 1.28 - lean * 0.2, z, 0],
  ];
}

function spark(x: number, y: number, z: number, r: number): Flame {
  return [[y - 1.4 * r, x, z, 0], [y, x, z, r], [y + 2.4 * r, x + 0.7 * r, z, 0]];
}

function flames(core: Part, outer: Part) {
  core.position.set(0, 0, 0);
  outer.position.set(0, 0, 0);
  sculpt(outer.geometry, [
    [[0.03, 0, 0, 0], [0.044, 0, 0, 0.048], [0.096, 0, 0, 0.077], [0.125, 0, 0, 0.113], [0.169, 0, 0, 0.137], [0.211, -0.011, 0, 0.119],
      [0.258, -0.01, -0.006, 0.09], [0.303, 0.012, -0.011, 0.066], [0.343, 0.037, -0.012, 0.047],
      [0.374, 0.041, -0.009, 0.032], [0.413, 0.033, 0.002, 0.015], [0.45, 0.005, 0.019, 0]],
    lick(-0.103, -0.031, 0.351, 0.056, -0.024),
    lick(0.099, 0.04, 0.298, 0.054, 0.011),
    lick(0.025, -0.107, 0.315, 0.053, -0.019),
    lick(-0.008, 0.104, 0.28, 0.05, 0.022),
    spark(-0.07, 0.378, 0.009, 0.011), spark(0.132, 0.357, -0.008, 0.007),
  ]);
  sculpt(core.geometry, [
    [[0.046, 0, 0, 0], [0.096, 0, 0, 0.081], [0.137, 0, 0, 0.152], [0.173, -0.004, 0, 0.147], [0.204, -0.017, 0, 0.104],
      [0.231, -0.015, 0, 0.075], [0.287, 0.012, 0, 0]],
    lick(-0.043, 0.104, 0.289, 0.051, 0.018),
    lick(0.087, 0.085, 0.228, 0.038, 0.006),
    lick(-0.089, -0.081, 0.238, 0.041, 0.013),
    lick(0.064, -0.108, 0.261, 0.049, -0.015),
    spark(-0.155, 0.288, 0.091, 0.007), spark(0.184, 0.313, 0.055, 0.01),
  ]);
  core.material.color.setHex(0xffaf16);
  core.material.emissive.setHex(0xffa517);
  core.material.emissiveIntensity = 1.4;
  outer.material.color.setHex(0xd93512);
  outer.material.emissive.setHex(0xf33906);
  outer.material.emissiveIntensity = 0.74;
}

/** 원본 UV의 위쪽 절반은 껍질, 아래쪽 절반의 두 원은 잘린 단면이다. 다섯 장작에 같은 작은 텍스처를 쓴다. */
function firewood() {
  const size = 128;
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      let color: number;
      if (v < 0.5) {
        const t = 2 * Math.PI * u;
        const grain = Math.sin(15 * t + 0.65 * Math.sin(13 * v + t)) + 0.4 * Math.sin(29 * t + v * 32);
        color = grain < -0.9 ? 0x3e2323 : grain > 0.85 ? 0x975338 : 0x683728;
      } else {
        const dx = (u % 0.5) - 0.25, dz = v - 0.75;
        const edge = Math.hypot(dx, dz);
        const angle = Math.atan2(dz, dx);
        const radius = Math.hypot(dx + 0.013, dz - 0.007) + 0.008 * Math.cos(3 * angle);
        const split = edge > 0.093 && Math.abs(angle - (u > 0.5 ? 0.8 : -2.2)) < 0.055;
        color = edge > 0.192 || split ? 0x552d21
          : radius < 0.028 || Math.abs(radius - 0.084) < 0.012 || Math.abs(radius - 0.145) < 0.011
            ? 0xac5c31 : 0xe09b59;
      }
      bytes.set([color >> 16, color >> 8 & 255, color & 255, 255], (y * size + x) * 4);
    }
  }
  const map = new DataTexture(bytes, size, size);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** 밑면이 평평한 낮은 돌. 둘레와 바닥은 원본에서 재고 윗면만 서로 다른 각도로 깎는다. */
function stoneRing(stones: readonly Part[], floor: number) {
  for (const [i, { geometry, scale, position, material }] of stones.entries()) {
    geometry.computeBoundingBox();
    const size = geometry.boundingBox?.getSize(new Vector3());
    if (!size) continue;
    const height = size.y * (1.05 + 0.22 * Math.cos(i * 5));
    const x = 0.084 * Math.cos(i), z = 0.088 * Math.sin(i);
    sculpt(geometry, [[[0, 0, 0, 0], [0, 0, 0, 0.82], [0.33, 0, 0, 1],
      [0.69, x, z, 0.93], [0.94, 2 * x, 2 * z, 0.54], [1, x, z, 0]]]);
    const points = geometry.getAttribute("position");
    for (let j = 0; j < points.count; j++) {
      const y = points.getY(j);
      const taper = 1 + 0.084 * Math.sin(i + (j % 12) * Math.PI / 2);
      const px = points.getX(j) * taper, pz = points.getZ(j) * taper;
      points.setXYZ(j, px, height * y * (1 + 0.17 * Math.sin(i) * px + 0.14 * Math.cos(2 * i) * pz), pz);
    }
    // 방향별 원본 바깥선을 지키면서 돌 사이 간격을 줄인다.
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box) continue;
    const center = box.getCenter(new Vector3()), span = box.getSize(new Vector3());
    geometry.translate(-center.x, 0, -center.z);
    geometry.scale((i % 4 === 0 ? 1 : 1.38) * size.x / span.x, 1, (i % 4 === 2 ? 1 : 1.47) * size.z / span.z);
    geometry.computeVertexNormals();
    position.y = floor;
    material.color.setHex(0x706963);
    scale.y = 0.64;
  }
}

/** 등록 원본의 장작 다섯 개는 원점이 같다. 아래 세 개 위에 두 개를 가로질러 얹는다. */
function stackLogs(logs: readonly Part[], floor: number) {
  const map = firewood();
  for (const [i, log] of logs.entries()) {
    const lower = i < 3;
    log.rotation.set(lower ? 0 : Math.PI / 2, 0, lower ? -Math.PI / 2 : 0);
    log.scale.y = [0.79, 0.85, 0.78, 0.82, 0.79][i];
    log.position.set(lower ? 0.01 * (1 - i) : i === 3 ? -0.08 : 0.08, 0, lower ? (i - 1) * 0.105 : i === 3 ? 0.01 : -0.01);
    const bounds = new Box3().setFromObject(log, true);
    log.position.y = floor - bounds.min.y;
    if (i === 2) floor += bounds.max.y - bounds.min.y;
    if (log.material.map !== map) {
      log.material.color.setHex(0xffffff);
      log.material.map = map;
      log.material.needsUpdate = true;
    }
    const uv = log.geometry.getAttribute("uv");
    for (let j = 0; j < uv.count; j++) {
      if (uv.getY(j) <= 0.5) uv.setY(j, 0.034 + 0.86 * uv.getY(j));
    }
  }
}

/** 원본 버퍼가 GPU에 올라가기 전에만 처리한다. 구성·재질이 다르거나 이미 조형한 모델이면 그대로 둔다. */
export function arrangeCampfire(root: Object3D) {
  const names = ["FlameInner", "FlameOuter", ...Array.from({ length: 5 }, (_, i) => "Log_" + i),
    ...Array.from({ length: 8 }, (_, i) => "Stone_" + i)];
  if (root.children.length !== names.length) return;
  const parts: Part[] = [];
  for (const [i, name] of names.entries()) {
    const part = root.children[i];
    const count = i === 0 ? 66 : i === 1 ? 90 : i < 7 ? 108 : 8640;
    const material = i === 0 ? "FlameCore" : i === 1 ? "FlameOrange" : i < 7 ? "CampLog" : "FireRingStone";
    if (!(part instanceof Mesh) || part.name !== "Campfire_" + name || part.children.length
      || !(part.geometry instanceof BufferGeometry) || part.geometry.index?.count !== count
      || !(part.material instanceof MeshStandardMaterial) || part.material.name !== material) return;
    parts.push(part);
  }
  const floor = new Box3().setFromObject(parts[2], true).min.y;
  flames(parts[0], parts[1]);
  stackLogs(parts.slice(2, 7), floor);
  stoneRing(parts.slice(7), floor);
  root.updateMatrixWorld(true);
}

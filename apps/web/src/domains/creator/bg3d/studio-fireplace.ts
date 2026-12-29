import {
  BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshStandardMaterial, SRGBColorSpace, Texture, type Object3D,
} from "three";

type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
type Point = readonly [number, number, number];

// 원본 GLB의 자식 순서·공유 재질·인덱스 수·중심·크기. 저장된 슬롯과 같은 경로를 유지한다.
const layout = [
  ["BackWall", 0, 36, 0, 0.625, -0.1, 1.3, 1.25, 0.18],
  ["FireboxTop", 1, 36, 0, 1.19, 0, 0.86, 0.12, 0.4],
  ["Flame_0", 2, 12768, -0.12, 0.14, 0.02, 0.7, 1.6, 0.7],
  ["Flame_1", 2, 12768, 0.05, 0.13, 0.02, 0.7, 1.6, 0.7],
  ["Flame_2", 2, 12768, -0.02, 0.2, 0.02, 0.7, 1.6, 0.7],
  ["HearthBase", 1, 36, 0, 0.035, 0, 1.5, 0.07, 0.62],
  ["LeftColumn", 0, 36, -0.54, 0.625, 0, 0.22, 1.25, 0.4],
  ["Log_0", 3, 132, -0.16, 0.09, 0.02, 1, 1, 1],
  ["Log_1", 3, 132, 0.02, 0.09, 0.02, 1, 1, 1],
  ["Log_2", 3, 132, 0.14, 0.09, 0.02, 1, 1, 1],
  ["Mantel", 4, 36, 0, 1.29, 0, 1.4, 0.09, 0.5],
  ["RightColumn", 0, 36, 0.54, 0.625, 0, 0.22, 1.25, 0.4],
] as const;

const finishes = [
  ["BrickRed", 0.55, 0.26, 0.2, 0.8], ["HearthStone", 0.75, 0.73, 0.68, 0.85],
  ["FireGlow", 1, 0.5, 0.1, 0.55], ["LogWood", 0.3, 0.19, 0.1, 0.9], ["MantelWood", 0.4, 0.26, 0.15, 0.55],
] as const;

function originalParts(root: Object3D) {
  if (root.children.length !== layout.length) return;
  const parts: Part[] = [], materials: MeshStandardMaterial[] = [];
  for (const [i, [name, slot, count, ...shape]] of layout.entries()) {
    const part = root.children[i];
    if (!(part instanceof Mesh) || part.name !== "Fireplace_" + name || part.children.length || !part.visible
      || !(part.geometry instanceof BufferGeometry) || part.geometry.index?.count !== count
      || !(part.material instanceof MeshStandardMaterial) || part.material.constructor !== MeshStandardMaterial) return;
    const { material, geometry, position, scale, rotation } = part;
    const { position: vertices, normal, uv } = geometry.attributes;
    if (!vertices || !normal || !uv || vertices.count !== uv.count || vertices.count !== normal.count
      || parts.some(p => p.geometry === geometry) || Math.abs(rotation.x - (slot === 3 ? Math.PI / 2 : 0)) > 1e-6
      || rotation.y || rotation.z || [...position, ...scale].some((v, j) => Math.abs(v - shape[j]) > 1e-6)) return;
    const [label, r, g, b, roughness] = finishes[slot];
    const channels = [...material.color, material.roughness, ...material.emissive];
    const glow = slot === 2 ? [1, 0.45, 0.08] : [0, 0, 0];
    if (material.name !== label || (materials[slot] && materials[slot] !== material)
      || Object.keys(material.userData).length || Object.values(material).some(value => value instanceof Texture)
      || material.version || material.transparent || material.opacity !== 1 || material.metalness
      || material.emissiveIntensity !== (slot === 2 ? 5 : 1)
      || [r, g, b, roughness, ...glow].some((v, j) => Math.abs(v - channels[j]) > 1e-6)) return;
    materials[slot] = material;
    parts.push(part);
  }
  return parts;
}

function paint(material: MeshStandardMaterial, width: number, height: number, pixel: (x: number, y: number) => number) {
  const bytes = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = pixel(x, y);
      bytes[i++] = rgb >> 16;
      bytes[i++] = rgb >> 8;
      bytes[i++] = rgb;
      bytes[i++] = 255;
    }
  }
  const map = new DataTexture(bytes, width, height);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  material.color.setHex(0xffffff);
  material.map = map;
  material.needsUpdate = true;
}

// 같은 벽돌 재질의 왼쪽에는 바깥 면, 오른쪽에는 그을음과 불빛이 닿는 안쪽 면을 그린다.
function brick(x: number, y: number) {
  const u = x % 128, row = Math.floor(y / 10), joint = (u + row % 2 * 11) % 22;
  const gap = !joint || y % 10 === 0;
  const shade = (Math.floor((u + row % 2 * 11) / 22) * 3 + row * 7) % 5;
  if (x < 128) {
    if (gap) return 0x602f29;
    if (joint === 1 || y % 10 === 9) return 0xe59a67;
    return [0xab5037, 0x903d2c, 0xb35c43, 0x984332, 0xa74a2d][shade];
  }
  const glow = Math.max(0, 1 - Math.hypot((u - 64) / 48, (y - 32) / 66));
  return (gap ? 0x1e141b : 0x2b1c21 + shade * 0x030101) + (Math.round(96 * glow) << 16) + (Math.round(31 * glow) << 8);
}

function masonry(wall: Part, left: Part, right: Part) {
  wall.scale.set(0.86, 1.175, 0.08);
  wall.position.z = -0.16;
  for (const part of [wall, left, right]) {
    part.position.y = 0.6575;
    part.scale.y = 1.175;
    const { position, normal, uv } = part.geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const inside = part === wall ? normal.getZ(i) > 0 : normal.getX(i) * part.position.x < 0;
      const x = normal.getX(i) ? position.getZ(i) * part.scale.z : position.getX(i) * part.scale.x + part.position.x;
      uv.setXY(i, ((inside ? 192 : 64) + x * 96) / 256, (64 + position.getY(i) * 120) / 128);
    }
  }
  paint(wall.material, 256, 128, brick);
}

function reshape(part: Part, points: number[], uv: number[], triangles: number[]) {
  const { geometry } = part;
  part.position.setScalar(0);
  part.scale.setScalar(1);
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.deleteAttribute("normal");
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// 앞면과 화구 천장의 법선을 분리하고 아치 위로는 기둥과 같은 줄눈을 잇는다.
function arch(part: Part, wall: Part) {
  const points: number[] = [], uv: number[] = [], triangles: number[] = [];
  function face(...quad: [Point, Point, Point, Point]) {
    const start = points.length / 3;
    const side = quad.every(p => p[0] === quad[0][0]);
    const flat = quad.every(p => p[2] === quad[0][2]);
    for (const p of quad) {
      points.push(...p);
      const depth = (p[2] + 0.12) / 0.345;
      uv.push(side ? depth : 0.5 + p[0] / 0.86, flat || side ? (p[1] - 0.71) / 0.535 : depth);
    }
    triangles.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const crest = (x: number) => 0.94 - 0.23 * (x / 0.43) ** 2;
  const back = -0.12, front = 0.225, height = 0.14;
  const { position, uv: originalUv } = wall.geometry.attributes;
  const brickPoints: number[] = [], brickUv = Array.from(originalUv.array);
  const brickFaces = Array.from(wall.geometry.index?.array ?? []);
  for (let i = 0; i < position.count; i++) {
    brickPoints.push(position.getX(i) * wall.scale.x, position.getY(i) * wall.scale.y + wall.position.y,
      position.getZ(i) * wall.scale.z + wall.position.z);
  }
  for (let i = 0; i < 12; i++) {
    const a = 0.43 * (i - 6) / 6, b = 0.43 * (i - 5) / 6;
    const y = crest(a), h = crest(b);
    face([a, y, front], [b, h, front], [b, h + height, front], [a, y + height, front]);
    face([a, y, back], [a, y + height, back], [b, h + height, back], [b, h, back]);
    face([a, y, back], [b, h, back], [b, h, front], [a, y, front]);
    face([a, y + height, front], [b, h + height, front], [b, h + height, back], [a, y + height, back]);
    const start = brickPoints.length / 3;
    for (const [x, level] of [[a, y + height], [b, h + height], [b, 1.245], [a, 1.245]]) {
      brickPoints.push(x, level, 0.2);
      brickUv.push((64 + x * 96) / 256, (64 + (level - 0.6575) / 1.175 * 120) / 128);
    }
    brickFaces.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  for (const x of [-0.43, 0.43]) {
    const a = x < 0 ? back : front, b = x < 0 ? front : back;
    face([x, crest(x), a], [x, crest(x), b], [x, crest(x) + height, b], [x, crest(x) + height, a]);
  }
  reshape(wall, brickPoints, brickUv, brickFaces);
  reshape(part, points, uv, triangles);
  part.material.color.setHex(0xd9ab7c);
}

function firewood(logs: readonly Part[]) {
  // 지름 12cm의 두 받침 장작을 바닥돌에 붙이고, 그 위에 가로로 한 개를 올린다.
  for (const [i, part] of logs.entries()) {
    const across = i === 2;
    part.scale.set(0.06 / 0.035, across ? 1.32 : 0.68, 0.06 / 0.035);
    part.rotation.set(across ? 0 : Math.PI / 2, 0, across ? -Math.PI / 2 : 0);
    part.position.set(across ? 0 : i ? 0.20 : -0.20, across ? 0.25 : 0.13, i ? 0.08 : 0.09);
  }
  paint(logs[0].material, 64, 64, (x, y) => {
    if (y < 32) {
      const grain = (x + 0.8 * Math.sin(y / 5 + x)) % 6;
      return grain < 1 ? 0x29191b : grain < 2 ? 0xab5230 : 0x562b22;
    }
    const dx = x % 32 - 15.5, dy = y - 47.5, ring = Math.hypot(dx, dy);
    if (ring > 12 || (dy > 3 && Math.abs(dx - dy / 2) < 1)) return 0x422325;
    return ring % 5 < 1.6 ? 0xa54e27 : 0xe39951;
  });
}

/** 각 불길에 굽은 단면을 쌓는다. 장작 가까이에서 밝은 속불이 앞쪽으로 보인다. */
function flame(part: Part, x: number, z: number, top: number, width: number, lean: number, hot: boolean) {
  const points: number[] = [], uv: number[] = [], triangles: number[] = [];
  const sides = 12;
  const rings = [[0, 0, 0], [0.15, 0.87, 0], [0.27, 1, -0.18], [0.45, 0.77, 0.24],
    [0.62, 0.51, 1], [0.83, 0.27, 0.86], [1, 0, -0.28]];
  let previous = 0;
  for (const [row, [height, size, bend]] of rings.entries()) {
    const start = points.length / 3;
    for (let i = 0; i < (size ? sides : 1); i++) {
      const angle = Math.PI * 2 * i / sides;
      points.push(x + lean * bend + width * size * Math.cos(angle), 0.23 + height * (top - 0.23),
        z + 0.081 * size * Math.sin(angle));
      uv.push(hot ? 0.97 - height * 0.47 : 0.68 - height * 0.64, 0.5);
    }
    if (row) {
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        if (row === 1) triangles.push(previous, start + i, start + next);
        else if (!size) triangles.push(previous + i, start, previous + next);
        else triangles.push(previous + i, start + i, previous + next, previous + next, start + i, start + next);
      }
    }
    previous = start;
  }
  reshape(part, points, uv, triangles);
}

/** 원본 확인을 거친 GLB의 자원 소유권을 기록하기 전에만 호출한다. */
export function arrangeFireplace(root: Object3D): void {
  const parts = originalParts(root);
  if (!parts) return;
  const [wall, top, left, right, core, , leftColumn, leftLog, rightLog, across, mantel, rightColumn] = parts;
  masonry(wall, leftColumn, rightColumn);
  arch(top, wall);
  mantel.material.color.setHex(0x653427);
  firewood([leftLog, rightLog, across]);
  flame(left, -0.105, 0.048, 0.788, 0.145, 0.064, false);
  flame(right, 0.109, 0.065, 0.644, 0.143, -0.041, false);
  flame(core, 0.008, 0.101, 0.563, 0.116, 0.047, true);
  const colors = [0xb62312, 0xf13c0b, 0xff6512, 0xff8e09, 0xffaa0a, 0xffd324, 0xffea73, 0xfff2ac];
  paint(core.material, colors.length, 1, x => colors[x]);
  core.material.emissive.setHex(0xff5b04);
  core.material.emissiveIntensity = 0.48;
  root.updateMatrixWorld(true);
}

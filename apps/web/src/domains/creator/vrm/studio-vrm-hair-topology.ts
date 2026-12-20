import * as THREE from "three";
import { mergeAttributes } from "three/addons/utils/BufferGeometryUtils.js";

export const CLUMP_LENGTH_SEGMENTS = 24;
export const CLUMP_CROSS_SEGMENTS = 8;

// 단면 격자는 길이나 굵기와 무관하다. 계산한 원본을 노출하지 않고 각 가닥이 별도 버퍼를 소유한다.
function clumpGrid() {
  const columns = CLUMP_CROSS_SEGMENTS + 1;
  const layerStride = columns * (CLUMP_LENGTH_SEGMENTS + 1);
  const uvs = new Float32Array(layerStride * 4);
  const indices: number[] = [];
  for (let i = 0; i < layerStride; i++) {
    uvs[i * 2] = (i % columns) / CLUMP_CROSS_SEGMENTS;
    uvs[i * 2 + 1] = Math.floor(i / columns) / CLUMP_LENGTH_SEGMENTS;
  }
  uvs.copyWithin(layerStride * 2, 0, layerStride * 2);

  for (let row = 0; row < CLUMP_LENGTH_SEGMENTS; row += 1) {
    for (let column = 0; column < CLUMP_CROSS_SEGMENTS; column += 1) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);

      const backOffset = layerStride;
      const ba = backOffset + a;
      const bb = backOffset + b;
      const bc = backOffset + c;
      const bd = backOffset + d;
      indices.push(ba, bb, bc, bb, bd, bc);
    }
  }

  const connectEdge = (column: number, reverse: boolean) => {
    for (let row = 0; row < CLUMP_LENGTH_SEGMENTS; row += 1) {
      const frontA = row * columns + column;
      const frontB = (row + 1) * columns + column;
      const backA = layerStride + frontA;
      const backB = layerStride + frontB;
      if (reverse) indices.push(frontA, backA, frontB, frontB, backA, backB);
      else indices.push(frontA, frontB, backA, frontB, backB, backA);
    }
  };
  connectEdge(0, true);
  connectEdge(CLUMP_CROSS_SEGMENTS, false);

  for (const row of [0, CLUMP_LENGTH_SEGMENTS]) {
    for (let column = 0; column < CLUMP_CROSS_SEGMENTS; column += 1) {
      const frontA = row * columns + column;
      const frontB = frontA + 1;
      const backA = layerStride + frontA;
      const backB = backA + 1;
      if (row === 0) indices.push(frontA, frontB, backA, frontB, backB, backA);
      else indices.push(frontA, backA, frontB, frontB, backA, backB);
    }
  }

  return { uvs, indices: new Uint16Array(indices) };
}

let grid: ReturnType<typeof clumpGrid> | undefined;

export function setHairClumpGrid(geometry: THREE.BufferGeometry) {
  grid ??= clumpGrid();
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(grid.uvs, 2));
  geometry.setIndex(new THREE.Uint16BufferAttribute(grid.indices, 1));
}

/**
 * 절차형 헤어는 인덱스가 있는 삼각형과 같은 종류의 정점 속성만 만든다.
 * 모든 삼각형을 숫자 배열에 한 번 더 쌓지 않고 최종 인덱스 버퍼에 바로 적는다.
 */
export function mergeHairSurfaces(surfaces: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const first = surfaces[0];
  if (!first) return null;
  let count = 0;
  let vertices = 0;
  for (const surface of surfaces) {
    const position = surface.getAttribute("position");
    if (!surface.index || !position || position.itemSize !== 3) return null;
    count += surface.index.count;
    vertices += position.count;
  }
  const indices = vertices > 65535
    ? new THREE.Uint32BufferAttribute(count, 1)
    : new THREE.Uint16BufferAttribute(count, 1);
  let offset = 0;
  let vertex = 0;
  for (const surface of surfaces) {
    const index = surface.index;
    if (!index) return null;
    for (let i = 0; i < index.count; i++) indices.array[offset++] = vertex + index.getX(i);
    vertex += surface.getAttribute("position").count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setIndex(indices);
  for (const name of Object.keys(first.attributes)) {
    const attributes: THREE.BufferAttribute[] = [];
    for (const surface of surfaces) {
      const attribute = surface.getAttribute(name);
      if (!(attribute instanceof THREE.BufferAttribute)) return null;
      attributes.push(attribute);
    }
    const mergedAttribute = mergeAttributes(attributes);
    if (!mergedAttribute) return null;
    merged.setAttribute(name, mergedAttribute);
  }
  return merged;
}

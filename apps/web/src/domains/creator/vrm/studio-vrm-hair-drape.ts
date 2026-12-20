import * as THREE from "three";

import { drapeBehindCollar, sampleStudioVrmHairDrape } from "./studio-vrm-hair-surface-fit";

/** 단위 두상(+z가 얼굴)에서 귀 뒤와 뒤통수를 연속으로 감싸는 모발 안쪽 층. */
export function createStudioVrmHairDrape(length: number, wave: number, napeLayer: boolean): THREE.BufferGeometry {
  // 울프컷 안쪽 층은 단발처럼 짧아도 바깥 목덜미 가닥과 함께 어깨 뒤를 지나야 한다.
  const shoulderLength = napeLayer ? Math.max(length, 2.12) : length;
  const columns = 48;
  const rows = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stride = columns + 1;
  const layerSize = stride * (rows + 1);
  for (const inner of [false, true]) {
    for (let row = 0; row <= rows; row += 1) {
      const t = row / rows;
      for (let col = 0; col <= columns; col += 1) {
        const u = col / columns;
        positions.push(...drapeBehindCollar(sampleStudioVrmHairDrape(length, wave, t, u, inner), shoulderLength));
        uvs.push(3 * u, t);
      }
    }
  }
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, d, a, d, c);
  for (let row = 0; row <= rows; row += 1) {
    for (let col = 0; col <= columns; col += 1) {
      const a = row * stride + col;
      if (row < rows && col < columns) {
        quad(a, a + stride, a + 1, a + stride + 1);
        quad(a + layerSize, a + layerSize + 1, a + layerSize + stride, a + layerSize + stride + 1);
      }
      if ((row === 0 || row === rows) && col < columns) {
        if (row === 0) quad(a, a + 1, a + layerSize, a + layerSize + 1);
        else quad(a, a + layerSize, a + 1, a + layerSize + 1);
      }
      if ((col === 0 || col === columns) && row < rows) {
        if (col === 0) quad(a, a + layerSize, a + stride, a + layerSize + stride);
        else quad(a, a + stride, a + layerSize, a + layerSize + stride);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

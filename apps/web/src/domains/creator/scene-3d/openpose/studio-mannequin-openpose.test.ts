import { createHash } from "node:crypto";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { clipStudioOpenPoseLimb, projectStudioOpenPosePoint, renderStudioOpenPoseRgba, visibleStudioOpenPosePoint, type StudioOpenPosePoint } from "./studio-mannequin-openpose";

const outside = (): StudioOpenPosePoint[] => Array.from({ length: 18 }, () => [4, 4, 0, 1]);
const sample = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => [...rgba.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];

describe("현재 카메라의 COCO 18 투영과 PNG 원본 픽셀", () => {
  it("좁은 행 범위 최적화가 기존 전체 bbox 렌더의 20개 경계 fixture 바이트를 보존한다", () => {
    let seed = 17891;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x1_0000_0000; };
    const hash = createHash("sha256");
    const sizes = [[129, 97], [17, 213], [201, 31], [113, 113], [65, 33]] as const;
    for (let frame = 0; frame < 20; frame += 1) {
      const size = sizes[frame % sizes.length];
      if (!size) throw new Error("Missing dimensions fixture");
      const [width, height] = size;
      const people = Array.from({ length: 2 }, () => Array.from({ length: 18 }, (): StudioOpenPosePoint => [random() * 6 - 3, random() * 6 - 3, random() * 4 - 2, 1]));
      const lead = people[0];
      if (!lead) throw new Error("Missing figure fixture");
      if (frame === 0) { lead[1] = [-0.9, 0, 0, 1]; lead[2] = [0.9, 1e-10, 0, 1]; }
      if (frame === 1) { lead[1] = [0, -0.9, 0, 1]; lead[2] = [1e-10, 0.9, 0, 1]; }
      hash.update(Uint8Array.from(renderStudioOpenPoseRgba({ width, height, people }, 100000)));
    }
    expect(hash.digest("hex")).toBe("f4cbddab0b90fe80780eef26592b697f27f361bbc8b2e8f880b310d6e2d84290");
  });

  it.each(["perspective", "orthographic"])("%s 실제 Three 카메라의 원근 나눗셈과 일치한다", (kind) => {
    const camera = kind === "perspective" ? new THREE.PerspectiveCamera(58, 1.5, 0.05, 60) : new THREE.OrthographicCamera(-2, 2, 1.5, -1.5, 0.05, 60);
    camera.position.set(2, 1.8, 4);
    camera.lookAt(0, 0.8, 0);
    camera.updateMatrixWorld(true);
    const matrix = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
    for (const world of [[0, 1, 0], [0.4, 0.5, -1], [-0.3, 1.6, 0.2]] as const) {
      const p = projectStudioOpenPosePoint(world, matrix.elements);
      const expected = new THREE.Vector3(...world).project(camera);
      expect(p[0] / p[3]).toBeCloseTo(expected.x, 10);
      expect(p[1] / p[3]).toBeCloseTo(expected.y, 10);
      expect(p[2] / p[3]).toBeCloseTo(expected.z, 10);
    }
  });

  it("near/far·카메라 뒤·화면 밖 관절을 배제하며 교차 선분만 경계에서 자른다", () => {
    for (const p of [[0, 0, 0, -1], [0, 0, -2, 1], [0, 0, 2, 1], [2, 0, 0, 1], [0, 2, 0, 1]] as const) expect(visibleStudioOpenPosePoint(p)).toBe(false);
    expect(clipStudioOpenPoseLimb([0, 0, 0, -1], [0.5, 0, 0, -1])).toBeNull();
    expect(clipStudioOpenPoseLimb([2, 0, 0, 1], [3, 0, 0, 1])).toBeNull();
    expect(clipStudioOpenPoseLimb([-2, 0, 0, 1], [2, 0, 0, 1])).toEqual([[-1, 0, 0, 1], [1, 0, 0, 1]]);
    const near = clipStudioOpenPoseLimb([0, 0, -2, 1], [0, 0.5, 0, 1]);
    expect(near?.[0][2]).toBe(-1);
    expect(near?.[1]).toEqual([0, 0.5, 0, 1]);
  });

  it("검은 불투명 배경과 관절별 색·선 색을 유지하며 두 인물을 함께 그린다", () => {
    const lead = outside();
    lead[1] = [-0.5, 0, 0, 1];
    lead[2] = [0.5, 0, 0, 1];
    const partner = outside();
    partner[0] = [0, -0.75, 0, 1];
    const rgba = renderStudioOpenPoseRgba({ width: 65, height: 33, people: [lead, partner] }, 10000);
    expect(rgba.length).toBe(65 * 33 * 4);
    expect(sample(rgba, 65, 16, 16)).toEqual([255, 85, 0, 255]);
    expect(sample(rgba, 65, 48, 16)).toEqual([255, 170, 0, 255]);
    expect(sample(rgba, 65, 26, 16)).toEqual([153, 0, 0, 255]);
    expect(sample(rgba, 65, 32, 28)).toEqual([255, 0, 0, 255]);
    expect(sample(rgba, 65, 0, 32)).toEqual([0, 0, 0, 255]);
    expect(rgba.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
  });

  it("화면 밖 점을 가장자리로 이동시키지 않고 뒤쪽 인물은 검정으로 남긴다", () => {
    const points = Array.from({ length: 18 }, (): StudioOpenPosePoint => [0, 0, 0, -1]);
    points[0] = [4, 4, 0, 1];
    const rgba = renderStudioOpenPoseRgba({ width: 20, height: 10, people: [points] }, 1000);
    expect(rgba.every((v, i) => v === (i % 4 === 3 ? 255 : 0))).toBe(true);
  });

  it("비정상 좌표·크기·인물 수는 큰 메모리를 할당하기 전에 거부한다", () => {
    for (const [width, height] of [[0, 1], [NaN, 1], [1.5, 1], [100000, 100000]]) {
      expect(() => renderStudioOpenPoseRgba({ width, height, people: [outside()] }, 10000)).toThrow();
    }
    expect(() => renderStudioOpenPoseRgba({ width: 1, height: 1, people: [] }, 10000)).toThrow();
    expect(() => renderStudioOpenPoseRgba({ width: 1, height: 1, people: [outside(), outside(), outside()] }, 10000)).toThrow();
    expect(() => projectStudioOpenPosePoint([NaN, 0, 0], new THREE.Matrix4().elements)).toThrow();
  });
});

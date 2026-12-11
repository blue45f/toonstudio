import { describe, expect, it } from "vitest";
import { assertPanoramaLayout, createPanoramaProjection, type PanoramaPlane } from "./creative-panorama-projection";

function plane(width: number, height: number, red: number): PanoramaPlane {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([red, 0, 0, 255], i);
  return { width, height, data };
}
function center(planes: readonly PanoramaPlane[], yaw: number, pitch = 0) {
  const rgba = new Uint8ClampedArray(4);
  createPanoramaProjection(planes, 1, 1, { yaw, pitch, fov: 90 })(rgba);
  return Array.from(rgba);
}
const cube = [10, 40, 70, 100, 130, 160].map((color) => plane(8, 8, color));

describe("전방위 사진과 큐브 여섯 면의 시점 투영", () => {
  it("정면·우측·뒤·좌측·천정·바닥의 순서와 회전 방향을 보존한다", () => {
    expect([0, 90, 180, 270, 360, -90].map((yaw) => center(cube, yaw)[0])).toEqual([10, 40, 70, 100, 10, 100]);
    expect(center(cube, 0, 90)[0]).toBe(130);
    expect(center(cube, 0, -90)[0]).toBe(160);
  });

  it("오른쪽과 위쪽 모서리를 이웃 면의 색으로 부드럽게 연결한다", () => {
    expect(center(cube, 45)[0]).toBe(25);
    expect(center(cube, -45)[0]).toBe(55);
    expect(center(cube, 0, 45)[0]).toBe(70);
    expect(center(cube, 90, -45)[0]).toBe(100);
  });

  it("화면에서 오른쪽과 위쪽으로 갈수록 해당 방향 픽셀을 읽고, 화각이 좁으면 정면을 유지한다", () => {
    const rgba = new Uint8ClampedArray(3 * 3 * 4);
    const read = (fov: number) => {
      createPanoramaProjection(cube, 3, 3, { yaw: 0, pitch: 0, fov })(rgba);
      return [1, 3, 4, 5, 7].map((pixel) => rgba[pixel * 4]);
    };
    expect(read(130)).toEqual([130, 100, 10, 40, 160]);
    expect(read(30)).toEqual([10, 10, 10, 10, 10]);
  });

  it("전방위 경계를 넘는 픽셀은 반대쪽 열과 보간하며, 투명 영역의 숨은 색이 새지 않는다", () => {
    const image = plane(4, 2, 40);
    for (const row of [0, 1]) image.data.set([160, 0, 0, 255], (row * 4 + 3) * 4);
    expect(center([image], 180)).toEqual([100, 0, 0, 255]);
    expect(center([image], -180)).toEqual(center([image], 180));
    for (const row of [0, 1]) image.data.set([0, 0, 255, 0], row * 4 * 4);
    expect(center([image], 180)).toEqual([160, 0, 0, 128]);
  });

  it("극점에서는 같은 행의 맞은편 경도를 반영하고 반대 극과 섞지 않는다", () => {
    const image = plane(4, 2, 0);
    for (const col of [1, 2]) image.data.set([100, 0, 0, 255], col * 4);
    expect(center([image], 0, 90)).toEqual([50, 0, 0, 255]);
    expect(center([image], 0, -90)).toEqual([0, 0, 0, 255]);
  });

  it("원본 2:1 픽셀은 원래 해상도에서 그대로 유지하고 분할 출력도 전체 출력과 같다", () => {
    const image = plane(8, 4, 0);
    for (let i = 0; i < image.data.length; i += 4) image.data.set([i, i + 1, i + 2, i + 3], i);
    const original = image.data.slice();
    const all = new Uint8ClampedArray(original.length);
    const project = createPanoramaProjection([image], 8, 4, null);
    project(all);
    expect(all).toEqual(original);
    const first = new Uint8ClampedArray(32), rest = new Uint8ClampedArray(96);
    project(first);
    project(rest, 1);
    expect([...first, ...rest]).toEqual([...all]);
    expect(image.data).toEqual(original);
    expect(() => project(rest, 2)).toThrow();
    expect(() => project(new Uint8ClampedArray(33))).toThrow();
  });

  it("여섯 장에서 만든 2:1 파노라마를 다시 열어도 모든 방위의 중심 색이 유지된다", () => {
    const image = plane(64, 32, 0);
    createPanoramaProjection(cube, image.width, image.height, null)(image.data);
    for (const [yaw, pitch] of [[0, 0], [90, 0], [180, 0], [-90, 0], [0, 90], [0, -90]] as const) {
      expect(center([image], yaw, pitch)).toEqual(center(cube, yaw, pitch));
    }
  });

  it("입력 수·비율·여섯 면 합계와 잘못된 화각 및 출력 크기를 투영 전에 거부한다", () => {
    expect(() => assertPanoramaLayout([])).toThrow();
    expect(() => assertPanoramaLayout(cube.slice(0, 4))).toThrow();
    expect(() => assertPanoramaLayout([plane(3, 2, 0)])).toThrow();
    expect(() => assertPanoramaLayout([plane(6, 6, 0), ...cube.slice(1)])).toThrow();
    expect(() => assertPanoramaLayout(Array.from({ length: 6 }, () => ({ width: 2048, height: 2048 })))).toThrow();
    expect(() => createPanoramaProjection([{ width: 4, height: 2, data: new Uint8ClampedArray(31) }], 4, 2, null)).toThrow();
    expect(() => createPanoramaProjection(cube, 3840, 2160, null)).toThrow();
    expect(() => createPanoramaProjection(cube, 8192, 4096, null)).toThrow();
    expect(() => createPanoramaProjection(cube, 1, 1, { yaw: NaN, pitch: 0, fov: 60 })).toThrow();
    expect(() => createPanoramaProjection(cube, 1, 1, { yaw: 0, pitch: 91, fov: 60 })).toThrow();
    expect(() => createPanoramaProjection(cube, 1, 1, { yaw: 0, pitch: 0, fov: 180 })).toThrow();
  });
});

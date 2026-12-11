import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, dragPanorama, projectPanorama, type PanoramaViewpoint } from "./panorama";

function raster(width: number, height: number) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

// 열과 행의 위치를 서로 다른 채널로 추적한다.
function coordinates() {
  const image = raster(8, 4);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    image.data.set([30 * x, 60 * y, 0, 255], (y * image.width + x) * 4);
  }
  return image;
}

function center(change: Partial<PanoramaViewpoint>) {
  const output = raster(1, 1);
  projectPanorama(coordinates(), output, { ...DEFAULT_VIEW, ...change });
  return Array.from(output.data);
}

describe("파노라마 구도 투영", () => {
  it("정면과 오른쪽 90도의 중심이 각각 적도 정중앙과 3/4 지점에 닿는다", () => {
    expect(center({})).toEqual([105, 90, 0, 255]);
    expect(center({ yaw: 90 })).toEqual([165, 90, 0, 255]);
    expect(center({ yaw: -90 })).toEqual([45, 90, 0, 255]);
  });

  it("양수로 기울이면 위로 향하고 양 극점은 반대편과 섞이지 않는다", () => {
    expect(center({ pitch: 45 })[1]).toBe(30);
    expect(center({ pitch: 90 })[1]).toBe(0);
    expect(center({ pitch: -90 })[1]).toBe(180);
  });

  it("뒤를 볼 때 좌우 끝 열을 연결하고 투명한 열의 색은 섞지 않는다", () => {
    const source = coordinates();
    for (let y = 0; y < 4; y++) source.data[y * 32 + 3] = 0;
    const copy = source.data.slice();
    for (const yaw of [-180, 180]) {
      const output = raster(1, 1);
      projectPanorama(source, output, { ...DEFAULT_VIEW, yaw });
      expect(Array.from(output.data)).toEqual([210, 90, 0, 128]);
    }
    expect(source.data).toEqual(copy);
  });

  it("세로 구도로 바꿔도 가로 시야각은 그대로이고 좁은 화각에서는 확대된다", () => {
    const source = coordinates();
    const wide = raster(3, 1);
    const vertical = raster(3, 5);
    const zoom = raster(3, 1);
    projectPanorama(source, wide, DEFAULT_VIEW);
    projectPanorama(source, vertical, DEFAULT_VIEW);
    projectPanorama(source, zoom, { ...DEFAULT_VIEW, fov: 30 });
    expect(vertical.data.slice(24, 36)).toEqual(wide.data);
    expect(zoom.data[0]).toBeGreaterThan(wide.data[0]);
    expect(zoom.data[8]).toBeLessThan(wide.data[8]);
    expect(zoom.data[4]).toEqual(wide.data[4]);
  });

  it("잘못된 입력이나 겹치는 버퍼는 원본을 바꾸기 전에 거부한다", () => {
    const source = coordinates();
    const previous = source.data.slice();
    const output = raster(2, 2);
    expect(() => projectPanorama(source, source, DEFAULT_VIEW)).toThrow(RangeError);
    expect(() => projectPanorama(raster(3, 2), output, DEFAULT_VIEW)).toThrow(RangeError);
    expect(() => projectPanorama(source, raster(1025, 1), DEFAULT_VIEW)).toThrow(RangeError);
    expect(() => projectPanorama({ ...source, data: new Uint8ClampedArray(4) }, output, DEFAULT_VIEW)).toThrow(RangeError);
    for (const item of [{ yaw: NaN }, { pitch: 91 }, { fov: 0 }, { fov: Infinity }]) {
      expect(() => projectPanorama(source, output, { ...DEFAULT_VIEW, ...item })).toThrow(RangeError);
    }
    expect(source.data).toEqual(previous);
  });

  it("드래그는 가로 이음선을 넘고 상하 각도는 제한한다", () => {
    expect(dragPanorama({ ...DEFAULT_VIEW, yaw: 170, pitch: 80 }, -100, 100, 200)).toEqual({
      yaw: -145, pitch: 90, fov: 90,
    });
    expect(dragPanorama(DEFAULT_VIEW, 10, 10, 0)).toBe(DEFAULT_VIEW);
    expect(dragPanorama(DEFAULT_VIEW, NaN, 10, 200)).toBe(DEFAULT_VIEW);
  });
});

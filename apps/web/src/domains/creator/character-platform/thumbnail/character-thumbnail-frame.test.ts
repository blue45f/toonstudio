import { describe, expect, it } from "vitest";

import { frameCharacterThumbnail } from "./character-thumbnail-frame";

describe("카드에 맞춘 캐릭터 캡처", () => {
  it("가로 캔버스의 빈 좌우를 줄이고 손끝과 신발, 반투명 가닥까지 원래 비율로 남긴다", () => {
    const size = { width: 320, height: 180 };
    const rgba = new Uint8ClampedArray(size.width * size.height * 4);
    rgba.set([111, 0, 99, 1], (10 * size.width + 66) * 4);
    rgba.set([23, 44, 98, 255], (169 * size.width + 171) * 4);
    const result = frameCharacterThumbnail(rgba, size);
    expect(result.size).toEqual({ width: 122, height: 176 });
    expect([...result.rgba.slice((8 * 122 + 8) * 4, (8 * 122 + 9) * 4)]).toEqual([111, 0, 99, 1]);
    expect([...result.rgba.slice((167 * 122 + 113) * 4, (167 * 122 + 114) * 4)]).toEqual([23, 44, 98, 255]);
  });

  it("상하 경계에 걸린 인물을 자르지 않고 빈 화면과 가득 찬 화면은 복사하지 않는다", () => {
    const size = { width: 180, height: 320 };
    const rgba = new Uint8ClampedArray(size.width * size.height * 4);
    expect(frameCharacterThumbnail(rgba, size).rgba).toBe(rgba);
    rgba[3] = 128;
    rgba[((size.height - 1) * size.width + 20) * 4 + 3] = 255;
    const result = frameCharacterThumbnail(rgba, size);
    expect(result.size).toEqual({ width: 37, height: 320 });
    expect(result.rgba[3]).toBe(128);
    expect(result.rgba[(319 * 37 + 20) * 4 + 3]).toBe(255);
    rgba.fill(255);
    expect(frameCharacterThumbnail(rgba, size).rgba).toBe(rgba);
  });
});

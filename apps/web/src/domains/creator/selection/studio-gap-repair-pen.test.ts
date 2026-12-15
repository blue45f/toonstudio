// @vitest-environment node
import { createRequire } from "node:module";
import type { CV } from "@techstark/opencv-js";
import { describe, expect, it } from "vitest";
import { createStudioOpenCvImageProvider } from "../workspace/opencv-image-provider";
import { gapCandidates, repairGapPixels } from "./studio-gap-repair-pen";

const palette = {
  K: [25, 24, 23, 255], R: [240, 52, 35, 255], B: [30, 70, 210, 255],
  W: [255, 255, 255, 255], A: [255, 255, 255, 127], _: [0, 0, 0, 0],
};
async function apply(rows: string[], unbrushed: number[] = [], alphaLocked = false) {
  const width = rows[0]!.length, height = rows.length;
  const pixels = new Uint8ClampedArray(rows.join("").split("").flatMap(c => palette[c as keyof typeof palette]));
  const before = pixels.slice();
  const brush = new Uint8ClampedArray(width * height).fill(255);
  for (const p of unbrushed) brush[p] = 0;
  const runtime = await (createRequire(import.meta.url)("@techstark/opencv-js") as Promise<CV>);
  const provider = createStudioOpenCvImageProvider({ requestEpoch: 0, runtimeLoader: () => runtime });
  try {
    const result = await provider.execute({ operation: "connected-components", requestEpoch: 0, connectivity: 4,
      image: { width, height, channels: 1, data: gapCandidates(pixels, alphaLocked) } });
    if (!result.ok) throw new Error(result.detail);
    if (result.artifact.operation !== "connected-components") throw new Error("레이블 없음");
    const changed = repairGapPixels(pixels, brush, result.artifact, alphaLocked);
    return { changed, before, pixels, at: (x: number, y: number) => [...pixels.slice((y * width + x) * 4, (y * width + x + 1) * 4)] };
  } finally { provider.dispose(); }
}

describe("원고의 덜 칠한 부분 보정 펜", () => {
  it("한 획에서 이웃색을 가까운 쪽부터 전파하고 먹선과 브러시 마스크 밖 픽셀은 보존한다", async () => {
    const result = await apply(["KKKKKKKKKKK", "KRRRKKKBBBK", "KR___K_W_BK", "KRRRKKKBBBK", "KKKKKKKKKKK"], [2 * 11 + 3]);
    expect(result.changed).toBe(5);
    expect(result.at(2, 2)).toEqual(palette.R);
    expect(result.at(3, 2)).toEqual(palette._);
    expect(result.at(4, 2)).toEqual(palette.R);
    expect(result.at(5, 2)).toEqual(palette.K);
    expect(result.at(6, 2)).toEqual(palette.B);
    expect(result.at(7, 2)).toEqual(palette.B);
    expect(result.at(8, 2)).toEqual(palette.B);
  });
  it("알파가 잠긴 레이어에서는 투명한 픽셀과 반투명 종이의 알파를 보존한다", async () => {
    const result = await apply(["KKKKKKK", "KR_A_RK", "KKKRKKK"], [], true);
    expect(result.changed).toBe(1);
    expect(result.at(2, 1)).toEqual(palette._);
    expect(result.at(3, 1)).toEqual([240, 52, 35, 127]);
    expect(result.at(4, 1)).toEqual(palette._);
  });
  it("한 성분에서 서로 다른 두 경계색을 각각 유지한다", async () => {
    const result = await apply(["KKKKKKKK", "KR____BK", "KKKKKKKK"]);
    expect(result.at(2, 1)).toEqual(palette.R);
    expect(result.at(3, 1)).toEqual(palette.R);
    expect(result.at(4, 1)).toEqual(palette.B);
    expect(result.at(5, 1)).toEqual(palette.B);
  });
  it("열린 배경, 64픽셀보다 큰 영역, 먹선만 맞닿은 영역은 건너뛴다", async () => {
    const rows = ["_RRRRRRRRRRRRR", ...Array<string>(9).fill("KR_________RRK"), "KKKKKKKKKKKKKK", "K_KRRRRRRRRRRK", "KKKKKKKKKKKKKK"];
    const result = await apply(rows);
    expect(result.changed).toBe(0);
    expect(result.pixels).toEqual(result.before);
  });
});

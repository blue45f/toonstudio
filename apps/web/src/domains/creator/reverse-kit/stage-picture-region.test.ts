// @vitest-environment jsdom
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { detectInStagePicture, focusStagePicture, mapStagePicturePoints } from "./stage-picture-region";

afterEach(() => vi.restoreAllMocks());

it("가로 컷에서는 정사각형 얼굴을, 세로 컷에서는 어깨가 들어가는 몸 구도를 가장자리 안에 둔다", () => {
  const eye = focusStagePicture({ width: 800, height: 400 }, true, 50, 0, 1);
  expect(eye).toEqual({ x: 0, y: 0.5, width: 0.25, height: 0.5 });
  const body = focusStagePicture({ width: 700, height: 2000 }, false, 100, 1, 0);
  expect(body).toEqual({ x: 0, y: 0, width: 1, height: 0.5 });
  const take = [{ x: 0.8, y: 0.25, values: { mouth: -0.1 } }];
  expect(mapStagePicturePoints(take, eye)).toEqual([{ ...take[0], x: 0.2, y: 0.625 }]);
  expect(mapStagePicturePoints(take, undefined)).toBe(take);
  expect(take[0].x).toBe(0.8);
});

it("원본은 그대로 쓰고 영역 분석은 실제 디코딩 방향에서 잘라 임시 픽셀을 즉시 해제한다", () => {
  const raw = new Image();
  Object.defineProperties(raw, { naturalWidth: { value: 4000 }, naturalHeight: { value: 6000 } });
  const draw = vi.fn();
  const context = vi.fn(() => ({ drawImage: draw }));
  const original = HTMLCanvasElement.prototype.getContext;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: context, configurable: true });
  onTestFinished(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: original, configurable: true });
  });
  expect(detectInStagePicture(raw, undefined, image => image)).toBe(raw);
  expect(context).not.toHaveBeenCalled();
  const region = { x: 0.1, y: 0.25, width: 0.8, height: 0.5 };
  expect(detectInStagePicture(raw, region, image => [image.width, image.height])).toEqual([1536, 1440]);
  expect(draw).toHaveBeenCalledWith(raw, 400, 1500, 3200, 3000, 0, 0, 1536, 1440);
  expect(context.mock.contexts[0]).toMatchObject({ width: 0, height: 0 });
  expect(() => detectInStagePicture(raw, region, () => { throw new Error("판독 중단"); })).toThrow("판독 중단");
  expect(context.mock.contexts[1]).toMatchObject({ width: 0, height: 0 });
});

it("경계 밖이거나 비정상인 좌표는 판독기에 전달하지 않는다", () => {
  const read = vi.fn();
  for (const x of [-0.1, 0.9, NaN]) {
    expect(() => detectInStagePicture(new Image(), { x, y: 0, width: 0.25, height: 1 }, read)).toThrow();
  }
  expect(read).not.toHaveBeenCalled();
});

import { describe, expect, it } from "vitest";
import { resolveStudioVrmDisplayDpr, resolveStudioVrmStillPreviewDpr } from "./studio-vrm-render-policy";

describe("VRM 표시용 픽셀 예산", () => {
  it("모바일 Retina(DPR 3)는 2배 백킹 해상도를 유지하고 기기 확대 비율을 강제로 올리지 않는다", () => {
    expect(resolveStudioVrmDisplayDpr({ width: 390, height: 600, devicePixelRatio: 3, coarse: true })).toBe(2);
    expect(resolveStudioVrmDisplayDpr({ width: 390, height: 600, devicePixelRatio: 0.8, coarse: true })).toBe(0.8);
  });
  it.each([true, false])("큰 작업면에서도 프로필의 실제 픽셀 상한을 지킨다: %s", (coarse) => {
    const width = 7680, height = 4320;
    const dpr = resolveStudioVrmDisplayDpr({ width, height, devicePixelRatio: 3, coarse });
    expect(dpr).toBeGreaterThan(0);
    expect(width * height * dpr * dpr).toBeLessThanOrEqual((coarse ? 1_500_000 : 4_000_000) + 0.001);
  });
  it("데스크톱 Retina는 하드웨어·SwiftShader(tier: low) 모두 2배 백킹 해상도를 유지한다", () => {
    expect(resolveStudioVrmDisplayDpr({ width: 800, height: 600, devicePixelRatio: 3, coarse: false })).toBe(2);
    expect(resolveStudioVrmDisplayDpr({ width: 862, height: 622, devicePixelRatio: 2, coarse: false, tier: "low" })).toBe(2);
  });
  it.each([0, -1, NaN, Infinity])("측정 전 유효하지 않은 크기는 기본 표시를 사용한다: %s", (width) => {
    expect(resolveStudioVrmDisplayDpr({ width, height: 600, devicePixelRatio: 2, coarse: true })).toBe(1);
  });
  it("확정 저사양 모바일에서만 픽셀 예산과 DPR 상한을 낮춘다", () => {
    expect(resolveStudioVrmDisplayDpr({ width: 390, height: 600, devicePixelRatio: 3, coarse: true, tier: "low", lowEndMobile: true })).toBe(1);
    const width = 1200, height = 900;
    const dpr = resolveStudioVrmDisplayDpr({ width, height, devicePixelRatio: 2, coarse: true, tier: "low", lowEndMobile: true });
    expect(width * height * dpr * dpr).toBeLessThanOrEqual(700_000 + 0.001);
  });
  it("등급을 생략하면 기존 standard 예산과 같다", () => {
    expect(resolveStudioVrmDisplayDpr({ width: 800, height: 600, devicePixelRatio: 3, coarse: false, tier: "standard" })).toBe(2);
  });
});

describe("작업실 정지 화면의 가장자리 보정", () => {
  const desktop = { width: 847, height: 470, devicePixelRatio: 1, coarse: false, tier: "low" } as const;
  const mobile = { ...desktop, width: 357, height: 239, coarse: true };

  it.each([desktop, mobile])("소프트웨어 렌더러의 작은 작업면도 2배로 표시한다 ($width × $height)", input => {
    expect(resolveStudioVrmStillPreviewDpr(input, false)).toBe(2);
    expect(resolveStudioVrmDisplayDpr(input)).toBe(1);
    expect(resolveStudioVrmStillPreviewDpr(input, true)).toBeUndefined();
  });

  it.each([
    { ...desktop, width: 847, height: 603.046875, devicePixelRatio: 2 },
    { ...mobile, width: 372, height: 419, devicePixelRatio: 3 },
  ])("운영 회귀의 작업면에서 정지 화면을 2배로 표시한다 ($width × $height)", input => {
    expect(resolveStudioVrmStillPreviewDpr(input, false)).toBe(2);
    expect(resolveStudioVrmStillPreviewDpr(input, true)).toBeUndefined();
  });

  it.each([
    { ...desktop, width: 1000, height: 600, limit: 1_600_000 },
    { ...mobile, width: 400, height: 480, limit: 500_000 },
    { ...desktop, width: 1000, height: 600, devicePixelRatio: 2, limit: 2_100_000 },
    { ...mobile, width: 400, height: 480, devicePixelRatio: 3, limit: 650_000 },
  ])("실제 픽셀 수가 $limit 이내에서만 커진다", input => {
    const dpr = resolveStudioVrmStillPreviewDpr(input, false) ?? 1;
    expect(dpr).toBeGreaterThanOrEqual(1.5);
    expect(input.width * input.height * dpr ** 2).toBeLessThanOrEqual(input.limit + 0.001);
  });

  it("기존 배율을 낮추거나 측정 전·축소된 작업면을 확대하지 않는다", () => {
    for (const devicePixelRatio of [1.5, 2, 3]) {
      expect(resolveStudioVrmStillPreviewDpr({ ...desktop, width: 2400, devicePixelRatio }, false)).toBeUndefined();
    }
    for (const devicePixelRatio of [0.8, 0, NaN, Infinity]) {
      expect(resolveStudioVrmStillPreviewDpr({ ...mobile, devicePixelRatio }, false)).toBeUndefined();
    }
    expect(resolveStudioVrmStillPreviewDpr({ ...mobile, lowEndMobile: true }, false)).toBeUndefined();
    expect(resolveStudioVrmStillPreviewDpr({ ...desktop, width: 0 }, false)).toBeUndefined();
  });
});

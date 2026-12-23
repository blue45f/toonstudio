import { describe, expect, it } from "vitest";

import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";
import {
  isStudioMultiTouchTap,
  isStudioPinchSpreadChange,
  studioPinchSpreadThresholdPx,
  resolveStudioTouchTapAction,
  studioMultiTouchSpreadChangePx,
  studioMultiTouchTravelPx,
  STUDIO_MULTI_TOUCH_TAP_MAX_MS,
} from "./studio-touch-gesture-policy";
import { studioTouchGestureHint } from "./studio-palm-rejection";

import type { StudioTouchTapPreferences } from "./studio-touch-gesture-policy";

const TWO_FINGER = ["pan-zoom", "none"] as const;
const TWO_TAP = ["undo", "none"] as const;
const THREE = ["redo", "undo", "toggle-ui", "none"] as const;
const CASES: StudioTouchTapPreferences[] = TWO_FINGER.flatMap((twoFinger) =>
  TWO_TAP.flatMap((twoFingerTap) => THREE.map((threeFinger) => ({ twoFinger, twoFingerTap, threeFinger }))));

const en = (_ko: string, english: string) => english;

describe("Studio 터치 제스처 설정과 안내", () => {
  it("새 사용자: 두 손가락 톡=되돌리기, 세 손가락 톡=다시, 네 손가락 톡=캔버스만 보기, 두 손가락 끌기=이동·확대", () => {
    const { touch } = defaultStudioAppSettings();
    expect(touch.twoFinger).toBe("pan-zoom");
    expect(resolveStudioTouchTapAction(2, touch)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, touch)).toBe("redo");
    expect(resolveStudioTouchTapAction(4, touch)).toBe("toggle-ui");
    expect(studioTouchGestureHint(touch)).toBe(
      "두 손가락으로 캔버스를 이동·확대해요. 두 손가락으로 톡 치면 되돌려요. "
      + "세 손가락으로 톡 치면 다시 해요. 네 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.",
    );
  });

  it.each([undefined, 1, 2])("저장 형식 %s도 현재 기본값과 독립적인 끌기·톡 설정을 따른다", (schemaVersion) => {
    const partial = normalizeStudioAppSettings({ schemaVersion, touch: { twoFinger: "pan-zoom", threeFinger: "undo" } }).touch;
    expect(partial.twoFinger).toBe("pan-zoom");
    expect(resolveStudioTouchTapAction(2, partial)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, partial)).toBe("undo");
    // 지원하지 않는 끌기 값만 현재 기본값으로 바꾸고, 유효한 톡 설정은 유지한다.
    const unsupported = normalizeStudioAppSettings({ schemaVersion, touch: { twoFinger: "undo-redo", threeFinger: "toggle-ui" } }).touch;
    expect(unsupported.twoFinger).toBe("pan-zoom");
    expect(resolveStudioTouchTapAction(2, unsupported)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, unsupported)).toBe("toggle-ui");
    expect(studioTouchGestureHint(unsupported)).toContain("두 손가락으로 캔버스를 이동·확대해요.");
    const turnedOff = normalizeStudioAppSettings({ schemaVersion, touch: { twoFinger: "undo-redo", twoFingerTap: "none", threeFinger: "undo" } }).touch;
    expect(turnedOff.twoFinger).toBe("pan-zoom");
    expect(resolveStudioTouchTapAction(2, turnedOff)).toBeNull();
    expect(resolveStudioTouchTapAction(3, turnedOff)).toBe("undo");
  });

  it("정규화 전 부분 입력의 톡 생략 처리도 명시적인 비활성화 설정을 우선한다", () => {
    expect(resolveStudioTouchTapAction(2, { twoFinger: "undo-redo", threeFinger: "none" })).toBe("undo");
    expect(resolveStudioTouchTapAction(2, { twoFinger: "pan-zoom", threeFinger: "none" })).toBeNull();
    expect(resolveStudioTouchTapAction(2, { twoFinger: "undo-redo", twoFingerTap: "none", threeFinger: "none" })).toBeNull();
  });

  it("지원하지 않는 제스처 설정은 현재 기본값을 따른다", () => {
    const { touch } = normalizeStudioAppSettings({
      schemaVersion: 2,
      touch: { twoFinger: "unsupported-drag", twoFingerTap: "unsupported-tap", threeFinger: "unsupported-tap" },
    });
    expect(touch).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "redo" });
    expect(resolveStudioTouchTapAction(2, touch)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, touch)).toBe("redo");
    expect(studioTouchGestureHint(touch)).toBe(studioTouchGestureHint(defaultStudioAppSettings().touch));
  });

  it("현재 지원하는 끌기와 톡 설정은 서로 독립적으로 유지된다", () => {
    const configured: StudioTouchTapPreferences[] = [
      { twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "undo" },
      { twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "undo" },
      { twoFinger: "none", twoFingerTap: "undo", threeFinger: "toggle-ui" },
      { twoFinger: "none", twoFingerTap: "none", threeFinger: "none" },
    ];
    for (const preferences of configured) {
      const { touch } = normalizeStudioAppSettings({ schemaVersion: 2, touch: preferences });
      expect(touch).toMatchObject(preferences);
      expect(resolveStudioTouchTapAction(2, touch)).toBe(preferences.twoFingerTap === "undo" ? "undo" : null);
      expect(resolveStudioTouchTapAction(3, touch)).toBe(preferences.threeFinger === "none" ? null : preferences.threeFinger);
      expect(studioTouchGestureHint(touch)).toBe(studioTouchGestureHint(preferences));
    }
  });

  it.each(CASES)("실행과 안내가 같은 설정을 읽는다: %j", (preferences) => {
    const hint = studioTouchGestureHint(preferences);
    expect(resolveStudioTouchTapAction(2, preferences)).toBe(preferences.twoFingerTap === "undo" ? "undo" : null);
    expect(resolveStudioTouchTapAction(3, preferences)).toBe(preferences.threeFinger === "none" ? null : preferences.threeFinger);
    expect(resolveStudioTouchTapAction(4, preferences)).toBe("toggle-ui");
    expect(hint.includes("두 손가락으로 캔버스를 이동·확대해요.")).toBe(preferences.twoFinger === "pan-zoom");
    expect(hint.includes("두 손가락으로 톡 치면 되돌려요.")).toBe(preferences.twoFingerTap === "undo");
    expect(hint.includes("세 손가락으로 톡 치면 다시 해요.")).toBe(preferences.threeFinger === "redo");
    expect(hint.includes("세 손가락으로 톡 치면 되돌려요.")).toBe(preferences.threeFinger === "undo");
    expect(hint.includes("세 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.")).toBe(preferences.threeFinger === "toggle-ui");
    expect(hint).toContain("네 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.");
    // 영어 화면에는 한글이 남지 않는다.
    expect(studioTouchGestureHint(preferences, en)).not.toMatch(/[가-힣]/u);
  });

  it.each([0, 1, 5, -1, 2.5, Number.NaN])("지원하지 않는 손가락 수 %s는 명령을 실행하지 않는다", (count) => {
    expect(resolveStudioTouchTapAction(count, defaultStudioAppSettings().touch)).toBeNull();
  });
});

describe("여러 손가락 톡과 끌기·확대의 구분", () => {
  const start = [{ x: 100, y: 300 }, { x: 250, y: 300 }];
  const sampleOf = (latest: { x: number; y: number }[], durationMs = 140) => ({
    durationMs,
    start,
    maxTravelPx: studioMultiTouchTravelPx(start, latest),
    maxSpreadChangePx: studioMultiTouchSpreadChangePx(start, latest),
  });

  it("1~2px 흔들림·320ms 이하는 톡이다", () => {
    expect(isStudioMultiTouchTap(sampleOf([{ x: 101, y: 301 }, { x: 250.5, y: 299 }]))).toBe(true);
    expect(isStudioMultiTouchTap(sampleOf([{ x: 101, y: 301 }, { x: 250.5, y: 299 }], STUDIO_MULTI_TOUCH_TAP_MAX_MS + 1))).toBe(false);
  });

  it("두 손가락 거리가 1% 넘게 바뀌면(화면 확대가 일어남) 이동 거리가 작아도 톡이 아니다", () => {
    // 150px 간격에서 양쪽이 1.25px씩 벌어짐 → 2.5px(1.67%) 변화, 각 손가락 이동은 1.25px.
    const latest = [{ x: 98.75, y: 300 }, { x: 251.25, y: 300 }];
    expect(studioMultiTouchSpreadChangePx(start, latest)).toBeCloseTo(2.5);
    expect(isStudioMultiTouchTap(sampleOf(latest))).toBe(false);
  });

  it("배율 1% 기준은 센서 흔들림 2px보다 작아지지 않는다", () => {
    // 60px 간격: 1%는 0.6px라 흔들림에 묻힌다 → 2px까지는 확대로 보지 않는다.
    expect(isStudioPinchSpreadChange(60, 1.5)).toBe(false);
    expect(isStudioPinchSpreadChange(60, 2.1)).toBe(true);
    // 400px 간격: 1% = 4px가 기준.
    expect(isStudioPinchSpreadChange(400, 3.9)).toBe(false);
    expect(isStudioPinchSpreadChange(400, 4.1)).toBe(true);
  });

  it("캔버스 핀치 기준선이 쓰는 문턱 값은 톡 판정의 경계와 같다", () => {
    for (const spread of [40, 60, 200, 400, 900]) {
      const threshold = studioPinchSpreadThresholdPx(spread);
      expect(threshold).toBe(Math.max(spread * 0.01, 2));
      expect(isStudioPinchSpreadChange(spread, threshold)).toBe(false);
      expect(isStudioPinchSpreadChange(spread, threshold + 0.01)).toBe(true);
    }
  });

  it("두 손가락이 같이 12px 넘게 움직이면(화면 이동) 거리가 그대로여도 톡이 아니다", () => {
    const latest = [{ x: 113, y: 300 }, { x: 263, y: 300 }];
    expect(studioMultiTouchSpreadChangePx(start, latest)).toBe(0);
    expect(isStudioMultiTouchTap(sampleOf(latest))).toBe(false);
  });

  it("세 손가락 이상은 거리 변화를 따지지 않고 이동 거리로만 가른다", () => {
    const three = [...start, { x: 400, y: 300 }];
    expect(studioMultiTouchSpreadChangePx(three, three.map((p, i) => ({ x: p.x + i * 3, y: p.y })))).toBe(0);
  });
});

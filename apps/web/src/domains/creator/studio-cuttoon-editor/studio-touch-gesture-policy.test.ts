import { describe, expect, it } from "vitest";

import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";
import {
  isStudioMultiTouchTap,
  isStudioPinchSpreadChange,
  studioPinchSpreadThresholdPx,
  resolveStudioTouchTapAction,
  studioMultiTouchSpreadChangePx,
  studioMultiTouchTravelPx,
  studioTouchGestureHint,
  STUDIO_MULTI_TOUCH_TAP_MAX_MS,
} from "./studio-touch-gesture-policy";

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

  it("1판 저장값 사용자는 이행 뒤에도 실행 결과가 그대로다", () => {
    // 1판 기본(이동·확대 + 세 손가락 되돌리기): 그리기 도구에서 늘 되던 두 손가락 톡 되돌리기가 그대로 남는다.
    const legacyDefault = normalizeStudioAppSettings({ touch: { twoFinger: "pan-zoom", threeFinger: "undo" } }).touch;
    expect(legacyDefault.twoFinger).toBe("pan-zoom");
    expect(resolveStudioTouchTapAction(2, legacyDefault)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, legacyDefault)).toBe("undo");
    // 2판에서 두 손가락 톡을 직접 끈 사용자는 꺼진 채로 남는다.
    const turnedOff = normalizeStudioAppSettings({ schemaVersion: 2, touch: { twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "undo" } }).touch;
    expect(resolveStudioTouchTapAction(2, turnedOff)).toBeNull();
    // 1판 "실행취소·다시실행": 두 손가락 톡=되돌리기, 두 손가락 끌기는 화면을 움직이지 않는다.
    const legacyUndo = normalizeStudioAppSettings({ touch: { twoFinger: "undo-redo", threeFinger: "toggle-ui" } }).touch;
    expect(legacyUndo.twoFinger).toBe("none");
    expect(resolveStudioTouchTapAction(2, legacyUndo)).toBe("undo");
    expect(resolveStudioTouchTapAction(3, legacyUndo)).toBe("toggle-ui");
    // 톡 값이 없는 1판 모양의 호출(다른 화면이 넘기는 부분 객체)도 같은 결과를 낸다.
    expect(resolveStudioTouchTapAction(2, { twoFinger: "undo-redo", threeFinger: "none" })).toBe("undo");
    expect(resolveStudioTouchTapAction(2, { twoFinger: "pan-zoom", threeFinger: "none" })).toBeNull();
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

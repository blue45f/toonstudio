import { describe, expect, it } from "vitest";

import { defaultStudioAppSettings, STUDIO_APP_SETTINGS_TABS } from "../studio-app-settings";
import {
  STUDIO_APP_SETTINGS_EXPORT_KIND,
  STUDIO_APP_SETTINGS_EXPORT_VERSION,
  STUDIO_APP_SETTINGS_IMPORT_MAX_BYTES,
  STUDIO_APP_SETTINGS_PROFILE_IDS,
  applyStudioAppSettingsProfile,
  countStudioAppSettingsDifferences,
  countStudioAppSettingsTabDifferences,
  detectStudioSettingsEnvironment,
  importStudioAppSettings,
  resetStudioAppSettingsTab,
  searchStudioAppSettings,
  serializeStudioAppSettings,
} from "../inspector/app-settings-management";

describe("Studio application settings management", () => {
  it("프로필은 사용자 단축키와 도구막대를 보존하면서 실제 입력 설정만 조정한다", () => {
    const base = defaultStudioAppSettings();
    const current = {
      ...base,
      shortcuts: { ...base.shortcuts, "tool-pen": "K" },
      toolbar: { visibleIds: base.toolbar.visibleIds.slice().reverse() },
    };
    const next = applyStudioAppSettingsProfile(current, "pen-display");

    expect(next.shortcuts["tool-pen"]).toBe("K");
    expect(next.toolbar.visibleIds).toEqual(current.toolbar.visibleIds);
    expect(next.general.showStrokeGuide).toBe(true);
    expect(next.touch.oneFingerDrag).toBe("pan");
    expect(next.touch.palmRejection).toBe(true);
  });

  it("균형형·펜 디스플레이·터치 우선은 새 기본 손가락 배치(두 손가락 톡=되돌리기, 세 손가락 톡=다시)를 쓴다", () => {
    const base = defaultStudioAppSettings();
    // 휠=확대, 두 손가락 톡 끔, 세 손가락 톡=되돌리기로 바꿔 둔 상태에서 프로필을 고른다.
    const legacyHands = {
      ...base,
      mouse: { ...base.mouse, wheel: "zoom" as const },
      touch: { ...base.touch, twoFingerTap: "none" as const, threeFinger: "undo" as const },
    };
    for (const profileId of ["balanced", "pen-display", "touch-first"] as const) {
      const next = applyStudioAppSettingsProfile(legacyHands, profileId);
      expect(next.touch, profileId).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "redo" });
    }
    expect(applyStudioAppSettingsProfile(legacyHands, "balanced").mouse.wheel).toBe("pan");
    expect(applyStudioAppSettingsProfile(base, "balanced").mouse).toEqual(base.mouse);
    expect(applyStudioAppSettingsProfile(base, "balanced").touch).toEqual(base.touch);
  });

  it("어느 프로필을 골라도 두 손가락 톡과 세 손가락 톡이 같은 동작이 되지 않는다", () => {
    const base = defaultStudioAppSettings();
    const starts = [
      base,
      { ...base, touch: { ...base.touch, twoFingerTap: "none" as const, threeFinger: "undo" as const } },
      { ...base, touch: { ...base.touch, twoFingerTap: "undo" as const, threeFinger: "toggle-ui" as const } },
    ];
    for (const start of starts) {
      for (const profileId of STUDIO_APP_SETTINGS_PROFILE_IDS) {
        const { touch } = applyStudioAppSettingsProfile(start, profileId);
        if (touch.twoFingerTap === "undo") {
          expect(touch.threeFinger, `${profileId} from ${JSON.stringify(start.touch)}`).not.toBe("undo");
        }
      }
    }
  });

  it("탭 초기화는 다른 카테고리의 사용자 설정을 유지한다", () => {
    const base = defaultStudioAppSettings();
    const current = {
      ...base,
      mouse: { ...base.mouse, wheel: "brush-size" as const },
      other: { ...base.other, reduceMotion: true },
    };
    const next = resetStudioAppSettingsTab(current, "mouse");

    expect(next.mouse).toEqual(base.mouse);
    expect(next.other.reduceMotion).toBe(true);
  });

  it("한국어·영문 키워드로 설정 카테고리를 검색한다", () => {
    expect(searchStudioAppSettings("필압")[0]).toMatchObject({ tab: "other", id: "pressure" });
    expect(searchStudioAppSettings("gesture").some((entry) => entry.tab === "touch")).toBe(true);
    for (const query of ["누르는 동안", "일시 전환", "hold"]) {
      expect(searchStudioAppSettings(query).map(({ id }) => id)).toContain("tool-key-hold");
    }
    expect(searchStudioAppSettings("없는설정")).toEqual([]);
  });

  it("기본값과 다른 leaf 설정 및 탭별 변경량을 계산한다", () => {
    const base = defaultStudioAppSettings();
    const current = {
      ...base,
      general: { ...base.general, showStrokeGuide: true },
      other: { ...base.other, reduceMotion: true },
    };

    expect(countStudioAppSettingsDifferences(current)).toBe(2);
    expect(countStudioAppSettingsTabDifferences(current, "general")).toBe(1);
    expect(countStudioAppSettingsTabDifferences(current, "mouse")).toBe(0);
  });

  it("현재 JSON 설정 백업을 내보내고 같은 선택값으로 복원한다", () => {
    const base = defaultStudioAppSettings();
    const settings = {
      ...base,
      general: { ...base.general, densityMode: "full" as const },
      other: { ...base.other, pressureCurve: 1.4 },
    };
    const raw = serializeStudioAppSettings(settings, "2026-09-09T00:00:00.000Z");
    const parsed = JSON.parse(raw) as { kind: string; exportedAt: string };
    const imported = importStudioAppSettings(raw);

    expect(parsed.kind).toBe(STUDIO_APP_SETTINGS_EXPORT_KIND);
    expect(parsed.exportedAt).toBe("2026-09-09T00:00:00.000Z");
    expect(imported).toMatchObject({ ok: true });
    if (imported.ok) expect(imported.settings).toEqual(settings);
  });

  it("형식 식별자가 없는 설정 객체를 현재 백업으로 추측하지 않는다", () => {
    for (const settings of [defaultStudioAppSettings(), { general: { densityMode: "focus" } }]) {
      expect(importStudioAppSettings(JSON.stringify(settings)))
        .toMatchObject({ ok: false, reason: "unsupported-kind" });
    }
  });

  it.each([undefined, 1, 999])("현재 설정 스키마가 아닌 백업(%s)을 변환하지 않는다", (schemaVersion) => {
    expect(importStudioAppSettings(JSON.stringify({
      kind: STUDIO_APP_SETTINGS_EXPORT_KIND,
      version: STUDIO_APP_SETTINGS_EXPORT_VERSION,
      settings: { ...defaultStudioAppSettings(), schemaVersion },
    }))).toMatchObject({ ok: false, reason: "unsupported-version" });
  });

  it.each(STUDIO_APP_SETTINGS_TABS)("%s 설정 섹션이 없거나 손상된 백업을 거부한다", (tab) => {
    for (const invalidSection of [undefined, null, [], {}, "broken"]) {
      expect(importStudioAppSettings(JSON.stringify({
        kind: STUDIO_APP_SETTINGS_EXPORT_KIND,
        version: STUDIO_APP_SETTINGS_EXPORT_VERSION,
        settings: { ...defaultStudioAppSettings(), [tab]: invalidSection },
      }))).toMatchObject({ ok: false, reason: "invalid-settings" });
    }
  });

  it("손상·무관·미지원·과대 설정 파일을 거부한다", () => {
    expect(importStudioAppSettings("not-json")).toMatchObject({ ok: false, reason: "invalid-json" });
    expect(importStudioAppSettings(JSON.stringify({
      kind: STUDIO_APP_SETTINGS_EXPORT_KIND,
      version: 999,
      settings: {},
    }))).toMatchObject({ ok: false, reason: "unsupported-version" });
    expect(importStudioAppSettings(JSON.stringify({
      kind: STUDIO_APP_SETTINGS_EXPORT_KIND,
      version: STUDIO_APP_SETTINGS_EXPORT_VERSION,
      settings: {},
    }))).toMatchObject({ ok: false, reason: "invalid-settings" });
    expect(importStudioAppSettings(JSON.stringify({
      kind: STUDIO_APP_SETTINGS_EXPORT_KIND,
      version: STUDIO_APP_SETTINGS_EXPORT_VERSION,
      settings: {
        ...defaultStudioAppSettings(),
        general: "broken",
      },
    }))).toMatchObject({ ok: false, reason: "invalid-settings" });
    expect(importStudioAppSettings(JSON.stringify({
      unrelated: { value: true },
    }))).toMatchObject({ ok: false, reason: "unsupported-kind" });
    expect(importStudioAppSettings("x".repeat(STUDIO_APP_SETTINGS_IMPORT_MAX_BYTES + 1)))
      .toMatchObject({ ok: false, reason: "too-large" });
  });

  it("환경 진단은 주어진 capability만 보고한다", () => {
    const environment = detectStudioSettingsEnvironment({
      navigator: { maxTouchPoints: 5, storage: { persist: () => Promise.resolve(true) } },
      PointerEvent: class PointerEvent {},
      showOpenFilePicker: () => undefined,
      showSaveFilePicker: () => undefined,
      matchMedia: (query) => ({ matches: query.includes("reduced-motion") }),
    });

    expect(environment).toEqual({
      touchPoints: 5,
      pointerEvents: true,
      coarsePointer: false,
      reducedMotionRequested: true,
      fileSystemAccess: true,
      persistentStorageApi: true,
    });
  });
});

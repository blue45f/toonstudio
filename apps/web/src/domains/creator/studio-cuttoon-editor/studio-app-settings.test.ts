import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_RAIL_TOOL_ORDER,
  DEFAULT_STUDIO_RAIL_VISIBLE_IDS,
  DEFAULT_STUDIO_SHOW_ALIGNMENT_GUIDES,
  DEFAULT_STUDIO_SNAP_TO_PIXEL_GRID,
  defaultStudioAppSettings,
  formatStudioShortcutChord,
  hideStudioRailTool,
  listStudioShortcutConflicts,
  matchStudioShortcut,
  moveStudioRailTool,
  normalizeStudioAppSettings,
  normalizeStudioRailVisibleIds,
  normalizeStudioShortcutChordKey,
  parseStudioShortcutChord,
  showStudioRailTool,
  studioRailHiddenIds,
  STUDIO_APP_SETTINGS_TABS,
  STUDIO_RAIL_TOOL_CATALOG,
  STUDIO_SHORTCUT_ACTIONS,
  studioRailToolLabel,
  studioShortcutActionLabel,
} from "../studio-app-settings";
import { resolveTranslationForDisplay } from "@/shared/lib/i18n-core";

describe("studio-app-settings", () => {
  it("starts new users with the standard layout and a predictable core rail", () => {
    expect(STUDIO_APP_SETTINGS_TABS).toEqual([
      "general",
      "shortcuts",
      "mouse",
      "touch",
      "toolbar",
      "grids",
      "other",
    ]);
    const defaults = defaultStudioAppSettings();
    expect(defaults.general.densityMode).toBe("simple");
    expect(defaults.toolbar.visibleIds).toEqual(DEFAULT_STUDIO_RAIL_VISIBLE_IDS);
    expect(DEFAULT_STUDIO_RAIL_VISIBLE_IDS).toHaveLength(8);
    expect(DEFAULT_STUDIO_RAIL_VISIBLE_IDS).toEqual([
      "select",
      "pen",
      "eraser",
      "fill",
      "marquee-rect",
      "smart-shape",
      "text",
      "image",
    ]);
    expect(Object.keys(defaults.shortcuts).length).toBe(STUDIO_SHORTCUT_ACTIONS.length);
    expect(defaults.shortcuts["toggle-chrome"]).toBe("`");
    expect(defaults.shortcuts["quick-hud"]).toBe("Shift+Space");
    expect(defaults.shortcuts["flip-canvas"]).toBe("H");
    expect(defaults.shortcuts["tool-crop"]).toBe("C");
    expect(defaults.shortcuts["toggle-transparent-color"]).toBe("Shift+C");
    expect(STUDIO_RAIL_TOOL_CATALOG.find(({ id }) => id === "hand")?.defaultShortcut).toBe("Space");
    expect(STUDIO_RAIL_TOOL_CATALOG.find(({ id }) => id === "zoom-fit")).toMatchObject({
      label: "화면 맞춤",
      defaultShortcut: "Home",
    });
    expect(defaults.general.toolHintMode).toBe("rich");
    expect(defaults.general.showStrokeGuide).toBe(false);
    expect(defaults.touch.toolHintHoldMs).toBe(480);
    expect(defaults.mouse.wheel).toBe("pan");
    expect(defaults.touch.oneFingerDrag).toBe("draw");
    expect(defaults.touch).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "redo" });
    expect(defaults.general.toolIconStyle).toBe("line");
    expect(defaults.schemaVersion).toBe(2);
    expect(defaults.grids.showCanvasRulers).toBe(false);
    expect(defaults.grids.snapToPixelGrid).toBe(DEFAULT_STUDIO_SNAP_TO_PIXEL_GRID);
    expect(defaults.grids.showAlignmentGuides).toBe(DEFAULT_STUDIO_SHOW_ALIGNMENT_GUIDES);
    expect(listStudioShortcutConflicts(defaults.shortcuts).size).toBe(0);
  });

  it("저장값이 있는 1판 사용자는 휠·두 손가락·세 손가락 동작이 그대로 이행된다", () => {
    // 1판 저장 형식 그대로(스키마 버전 없음). saveStudioAppSettings가 늘 전체를 썼다.
    const storedDefault = normalizeStudioAppSettings({
      mouse: { wheel: "zoom", reverseWheel: false, middleButton: "pan", rightButton: "context" },
      touch: { oneFingerDrag: "draw", twoFinger: "pan-zoom", threeFinger: "undo", palmRejection: true, toolHintHoldMs: 480 },
    });
    expect(storedDefault.schemaVersion).toBe(2);
    expect(storedDefault.mouse.wheel).toBe("zoom");
    // 1판에는 두 손가락 톡 칸이 없었지만 그리기 도구에서 늘 되돌리기였다. 그 동작을 이어 준다.
    expect(storedDefault.touch).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "undo" });

    const storedUndoRedo = normalizeStudioAppSettings({
      mouse: { wheel: "brush-size" },
      touch: { twoFinger: "undo-redo", threeFinger: "toggle-ui" },
    });
    expect(storedUndoRedo.mouse.wheel).toBe("brush-size");
    expect(storedUndoRedo.touch).toMatchObject({ twoFinger: "none", twoFingerTap: "undo", threeFinger: "toggle-ui" });

    // 1판 기록에서 빠진 칸은 그때 기본값으로 채운다(새 기본값을 슬쩍 얹지 않는다).
    const partialLegacy = normalizeStudioAppSettings({ general: { densityMode: "full" } });
    expect(partialLegacy.mouse.wheel).toBe("zoom");
    expect(partialLegacy.touch).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "undo" });

    // 다시 저장하고 읽어도(2판) 같은 값이며, 정규화는 몇 번을 거쳐도 같다.
    const roundTrip = normalizeStudioAppSettings(JSON.parse(JSON.stringify(storedDefault)));
    expect(roundTrip).toEqual(storedDefault);
    expect(normalizeStudioAppSettings(roundTrip)).toEqual(roundTrip);
  });

  it("저장값이 없는 새 사용자만 새 기본값(휠=이동, 두 손가락 톡=되돌리기, 세 손가락 톡=다시)을 받는다", () => {
    for (const fresh of [normalizeStudioAppSettings(undefined), normalizeStudioAppSettings(null), defaultStudioAppSettings()]) {
      expect(fresh.mouse.wheel).toBe("pan");
      expect(fresh.touch).toMatchObject({ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "redo" });
    }
    // 2판 기록은 사용자가 고른 값을 지키고, 모르는 값만 2판 기본값으로 되돌린다.
    const v2 = normalizeStudioAppSettings({
      schemaVersion: 2,
      mouse: { wheel: "zoom" },
      touch: { twoFinger: "none", twoFingerTap: "none", threeFinger: "toggle-ui" },
      general: { toolIconStyle: "illustrated" },
    });
    expect(v2.mouse.wheel).toBe("zoom");
    expect(v2.touch).toMatchObject({ twoFinger: "none", twoFingerTap: "none", threeFinger: "toggle-ui" });
    // 그림 아이콘은 은퇴했다: 예전에 "그림"을 저장한 사람도 선 글리프로 읽는다(깨지지 않는다).
    expect(v2.general.toolIconStyle).toBe("line");
    const v2Unknown = normalizeStudioAppSettings({ schemaVersion: 2, mouse: { wheel: "spin" }, touch: { threeFinger: "five" }, general: { toolIconStyle: "3d" } });
    expect(v2Unknown.mouse.wheel).toBe("pan");
    expect(v2Unknown.touch.threeFinger).toBe("redo");
    expect(v2Unknown.general.toolIconStyle).toBe("line");
  });

  it("이전 캐릭터 도구 고정과 프로필을 하나의 작업실로 복원한다", () => {
    const toolbar = normalizeStudioAppSettings({
      toolbar: {
        visibleIds: ["pen", "character-shaper", "eraser", "vrm3d", "retired-tool"],
        profiles: [{ id: "posing", name: "포즈", visibleIds: ["tool:character-shaper", "vrm3d", "image"] }],
        activeProfileId: "posing",
      },
    }).toolbar;
    expect(toolbar.visibleIds).toEqual(["pen", "vrm3d", "eraser"]);
    expect(toolbar.profiles?.[0]?.visibleIds).toEqual(["vrm3d", "image"]);
    expect(toolbar.archivedIds).toEqual(["retired-tool"]);
    expect(toolbar.activeProfileId).toBe("posing");
    expect(normalizeStudioRailVisibleIds(["character-shaper"])).toEqual(["vrm3d"]);
  });

  it("migrates legacy settings to a visible stroke guide and preserves an explicit opt-out", () => {
    expect(normalizeStudioAppSettings({ general: {} }).general.showStrokeGuide).toBe(false);
    expect(
      normalizeStudioAppSettings({
        general: { showStrokeGuide: false },
      }).general.showStrokeGuide
    ).toBe(false);
  });

  it("keeps selection, retouch, and view tools aligned across both catalogs", () => {
    const expected = [
      { railId: "blend", actionId: "tool-blend", label: "색 경계 섞기", shortcut: "N" },
      { railId: "liquify", actionId: "tool-liquify", label: "밀어서 모양 바꾸기", shortcut: "J" },
      { railId: "marquee-circle", actionId: "tool-marquee-circle", label: "원형 선택", shortcut: "Shift+M" },
      { railId: "crop", actionId: "tool-crop", label: "자르기", shortcut: "C" },
      { railId: "comment", actionId: "tool-comment", label: "위치 댓글", shortcut: "Alt+C" },
      { railId: "zoom", actionId: "tool-zoom", label: "화면 확대·축소", shortcut: "Z" },
      { railId: "rotate-view", actionId: "tool-rotate-view", label: "화면 회전", shortcut: "R" },
    ] as const;
    const defaults = defaultStudioAppSettings();

    expect(new Set(STUDIO_RAIL_TOOL_CATALOG.map(({ id }) => id)).size).toBe(
      STUDIO_RAIL_TOOL_CATALOG.length
    );
    expect(new Set(STUDIO_SHORTCUT_ACTIONS.map(({ id }) => id)).size).toBe(
      STUDIO_SHORTCUT_ACTIONS.length
    );
    expect(
      DEFAULT_STUDIO_RAIL_TOOL_ORDER.filter((id) =>
        expected.some(({ railId }) => railId === id)
      )
    ).toEqual(expected.map(({ railId }) => railId));

    for (const item of expected) {
      expect(STUDIO_RAIL_TOOL_CATALOG.find(({ id }) => id === item.railId)).toMatchObject({
        label: item.label,
        defaultShortcut: item.shortcut,
      });
      expect(STUDIO_SHORTCUT_ACTIONS.find(({ id }) => id === item.actionId)).toMatchObject({
        label: item.label,
        defaultKeys: item.shortcut,
      });
      expect(defaults.shortcuts[item.actionId]).toBe(item.shortcut);
    }

    expect(
      matchStudioShortcut(defaults.shortcuts["tool-marquee-circle"], {
        key: "m",
        shiftKey: true,
      })
    ).toBe(true);
    expect(
      matchStudioShortcut(defaults.shortcuts["tool-marquee-circle"], {
        key: "m",
        shiftKey: false,
      })
    ).toBe(false);
    expect(STUDIO_RAIL_TOOL_CATALOG.find(({ id }) => id === "text")?.defaultShortcut).toBe("T");
    expect(STUDIO_RAIL_TOOL_CATALOG.find(({ id }) => id === "bubble")?.defaultShortcut).toBe("T");
    expect(STUDIO_SHORTCUT_ACTIONS.find(({ id }) => id === "tool-lettering")).toMatchObject({
      label: "글자·말풍선",
      defaultKeys: "T",
    });
    expect(defaults.shortcuts["tool-lettering"]).toBe("T");
    expect(
      matchStudioShortcut(defaults.shortcuts["tool-comment"], {
        key: "ç",
        code: "KeyC",
        altKey: true,
      })
    ).toBe(true);
    expect(matchStudioShortcut("B", { key: "x", code: "KeyB" })).toBe(false);
  });

  it("adds new shortcut defaults when normalizing a legacy shortcut payload", () => {
    const normalized = normalizeStudioAppSettings({
      shortcuts: { "tool-pen": "K" },
    });

    expect(normalized.shortcuts).toMatchObject({
      "tool-pen": "K",
      "tool-marquee-circle": "Shift+M",
      "tool-crop": "C",
      "tool-comment": "Alt+C",
      "tool-blend": "N",
      "tool-liquify": "J",
      "tool-lettering": "T",
      "tool-zoom": "Z",
      "tool-rotate-view": "R",
      "toggle-transparent-color": "Shift+C",
    });
  });

  it("migrates the legacy C/C crop and transparent-ink collision", () => {
    const normalized = normalizeStudioAppSettings({
      shortcuts: {
        "tool-crop": "C",
        "toggle-transparent-color": "C",
      },
    });

    expect(normalized.shortcuts["tool-crop"]).toBe("C");
    expect(normalized.shortcuts["toggle-transparent-color"]).toBe("Shift+C");
    expect(listStudioShortcutConflicts(normalized.shortcuts).size).toBe(0);
  });

  it("normalizes broken payloads without throwing", () => {
    const normalized = normalizeStudioAppSettings({
      general: { densityMode: "nope", toolHintMode: "cinema", showToolHints: "x" },
      toolbar: { visibleIds: ["pen", "pen", "ghost", "eraser"] },
      grids: { pixelGridSize: 47 },
      other: { pressureCurve: 99 },
      shortcuts: { "tool-pen": " P " },
    });
    expect(normalized.general.densityMode).toBe("simple");
    expect(normalized.general.toolHintMode).toBe("rich");
    expect(normalized.toolbar.visibleIds).toEqual(["pen", "eraser"]);
    expect(normalized.grids.pixelGridSize).toBe(50);
    expect(normalized.grids.showCanvasRulers).toBe(false);
    expect(
      normalizeStudioAppSettings({ grids: { showCanvasRulers: true } }).grids
        .showCanvasRulers
    ).toBe(true);
    expect(normalized.other.pressureCurve).toBe(2.5);
    expect(normalized.shortcuts["tool-pen"]).toBe("P");
    expect(normalizeStudioAppSettings({ shortcuts: { "toggle-chrome": "Tab" } }).shortcuts["toggle-chrome"]).toBe("`");
  });

  it("migrates legacy tool-hint settings and clamps the touch hold delay", () => {
    expect(normalizeStudioAppSettings({ general: { showToolHints: false } }).general.toolHintMode).toBe(
      "off"
    );
    expect(
      normalizeStudioAppSettings({
        general: { toolHintMode: "compact" },
        touch: { toolHintHoldMs: 111 },
      }).general.toolHintMode
    ).toBe("compact");
    expect(normalizeStudioAppSettings({ touch: { toolHintHoldMs: 111 } }).touch.toolHintHoldMs).toBe(
      300
    );
    expect(normalizeStudioAppSettings({ touch: { toolHintHoldMs: 999 } }).touch.toolHintHoldMs).toBe(
      900
    );
  });

  it("rail hide/show/move preserves a useful guided fallback", () => {
    const only = hideStudioRailTool(["pen"], "pen");
    expect(only).toEqual(DEFAULT_STUDIO_RAIL_VISIBLE_IDS);
    expect(normalizeStudioRailVisibleIds([])).toEqual(DEFAULT_STUDIO_RAIL_VISIBLE_IDS);
    let list = normalizeStudioRailVisibleIds(["select", "pen", "eraser"]);
    list = moveStudioRailTool(list, "pen", -1);
    expect(list[0]).toBe("pen");
    list = hideStudioRailTool(list, "eraser");
    expect(list).not.toContain("eraser");
    expect(studioRailHiddenIds(list)).toContain("eraser");
    list = showStudioRailTool(list, "eraser");
    expect(list.at(-1)).toBe("eraser");

    const full = [...DEFAULT_STUDIO_RAIL_VISIBLE_IDS];
    expect(showStudioRailTool(full, "hand")).toEqual([...full, "hand"]);
    expect(normalizeStudioRailVisibleIds(DEFAULT_STUDIO_RAIL_TOOL_ORDER))
      .toEqual(DEFAULT_STUDIO_RAIL_TOOL_ORDER);
  });

  it("shortcut chords parse and match events", () => {
    expect(parseStudioShortcutChord("Mod+Shift+Z")).toEqual({
      key: "Z",
      mod: true,
      shift: true,
      alt: false,
    });
    expect(
      matchStudioShortcut("B", { key: "b", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })
    ).toBe(true);
    expect(
      matchStudioShortcut("Mod+D", { key: "d", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false })
    ).toBe(true);
    expect(
      matchStudioShortcut("Mod+D", { key: "d", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })
    ).toBe(false);
    expect(formatStudioShortcutChord("Mod+Shift+I")).toContain("⌘");
  });

  it("remaps canvas flip without retaining a hidden hard-coded H binding", () => {
    const shortcuts = { ...defaultStudioAppSettings().shortcuts, "flip-canvas": "K" };
    expect(matchStudioShortcut(shortcuts["flip-canvas"], { key: "k", code: "KeyK" })).toBe(true);
    expect(matchStudioShortcut(shortcuts["flip-canvas"], { key: "h", code: "KeyH" })).toBe(false);
  });

  it("exposes configured chord conflicts so dispatch priority can remain deterministic", () => {
    const shortcuts = {
      ...defaultStudioAppSettings().shortcuts,
      "tool-pen": "K",
      "flip-canvas": "K",
    };
    const matches = STUDIO_SHORTCUT_ACTIONS
      .filter(({ id }) => matchStudioShortcut(shortcuts[id], { key: "k", code: "KeyK" }))
      .map(({ id }) => id);
    expect(matches).toEqual(["tool-pen", "flip-canvas"]);
  });

  it("listStudioShortcutConflicts maps deliberate collisions and skips empty bindings", () => {
    expect(listStudioShortcutConflicts(defaultStudioAppSettings().shortcuts).size).toBe(0);

    const shortcuts = {
      ...defaultStudioAppSettings().shortcuts,
      "tool-pen": "K",
      "flip-canvas": "k",
      "tool-eraser": "",
      "swap-colors": "  ",
      "toggle-chrome": "Mod+Shift+z",
      redo: "mod+shift+Z",
    };
    const conflicts = listStudioShortcutConflicts(shortcuts);
    expect(conflicts.get("K")).toEqual(["tool-pen", "flip-canvas"]);
    expect(conflicts.get("Mod+Shift+Z")).toEqual(["redo", "toggle-chrome"]);
    expect(conflicts.has("E")).toBe(false);
    expect(normalizeStudioShortcutChordKey("BracketLeft")).toBe("[");
    expect(normalizeStudioShortcutChordKey("")).toBeNull();
  });

  it("matches Backquote / Space physical codes for registry chords", () => {
    expect(matchStudioShortcut("`", { code: "Backquote" })).toBe(true);
    expect(matchStudioShortcut("`", { key: "`" })).toBe(true);
    expect(matchStudioShortcut("Space", { code: "Space" })).toBe(true);
  });

  it("번역이 없는 도구·단축키는 키를 다듬은 영문 대신 작성한 한국어 이름을 보여 준다", () => {
    const displayT = (key: string, fallback?: string) =>
      resolveTranslationForDisplay("en", `synthetic.absent.${key}`, undefined, fallback);
    expect(studioRailToolLabel("hybrid-dcc", displayT)).toBe("외부 3D 편집 연결");
    expect(studioShortcutActionLabel("correct-current-stroke", displayT)).toBe("현재 스트로크 교정");
    expect(studioRailToolLabel("hybrid-dcc", (key) => key)).toBe("외부 3D 편집 연결");
    expect(studioRailToolLabel("vrm3d", () => "3D Character Studio")).toBe("3D Character Studio");
    const english = (key: string, fallback?: string) => resolveTranslationForDisplay("en", key, undefined, fallback);
    expect(studioRailToolLabel("select", english)).toBe("Select");
  });
});

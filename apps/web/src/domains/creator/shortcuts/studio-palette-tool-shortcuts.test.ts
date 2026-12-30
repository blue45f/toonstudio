import { describe, expect, it } from "vitest";

import { planStudioHandShortcutMigration } from "../canvas/studio-hand-shortcut-policy";
import { defaultStudioAppSettings } from "../studio-app-settings";

import { PALETTE_STUDIO_TOOLS } from "@/shared/components/command-palette-data";

/** 설정에서 바꿀 수 있는 키: 명령 검색의 도구 → 편집기 단축키 항목. */
const SETTING_BY_TOOL: Readonly<Record<string, string>> = {
  "tool-pen": "tool-pen",
  "tool-eraser": "tool-eraser",
  "tool-fill": "tool-fill",
  "tool-reference-layer": "tool-fill",
  "tool-eyedropper": "tool-eyedropper",
  "tool-select": "tool-select",
  "tool-lasso": "tool-lasso",
  "tool-marquee": "tool-marquee",
  "tool-marquee-circle": "tool-marquee-circle",
  "tool-text": "tool-lettering",
  "tool-hand": "tool-hand",
  "tool-zoom": "tool-zoom",
  "tool-liquify": "tool-liquify",
  "tool-flip-canvas": "flip-canvas",
};

/** 편집기가 고정해 둔 키(`studio-page-shortcut-dispatcher.ts`). */
const FIXED_KEY_BY_TOOL: Readonly<Record<string, string>> = { "tool-clipping": "⌥⌘G", "tool-quick-menu": "Shift+Q" };

describe("명령 검색에 적힌 스튜디오 단축키", () => {
  it("편집기가 실제로 그 일에 쓰는 키만 보여 준다", () => {
    const { shortcuts } = defaultStudioAppSettings();
    // 편집기는 열릴 때 손 도구와 캔버스 반전이 겹치지 않게 키를 옮긴다.
    const moved = planStudioHandShortcutMigration(shortcuts)!;
    const real: Record<string, string> = { ...shortcuts, "tool-hand": moved.handShortcut, "flip-canvas": moved.canvasFlipShortcut };
    const shown = PALETTE_STUDIO_TOOLS.filter((tool) => tool.shortcutKey).map((tool) => [tool.id, tool.shortcutKey]);
    const expected = shown.map(([id = ""]) => [id, FIXED_KEY_BY_TOOL[id] ?? real[SETTING_BY_TOOL[id] ?? ""] ?? "받는 곳 없음"]);
    expect(shown).toEqual(expected);
    expect(shown).toHaveLength(Object.keys(SETTING_BY_TOOL).length + Object.keys(FIXED_KEY_BY_TOOL).length);
  });
});

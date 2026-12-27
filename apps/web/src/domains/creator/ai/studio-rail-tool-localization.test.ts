import { describe, expect, it } from "vitest";

import {
  localizeStudioRailShellText,
  localizeStudioRailToolLabel,
  studioRailShortcutSuffix,
} from "../studio-rail-tool-localization";

const ko: Record<string, string> = {
  "studio.settings.tool.select": "선택",
  "studio.settings.tool.hand": "화면 이동",
  "studio.settings.tool.fill": "색 채우기",
  "studio.settings.tool.eyedropper": "색 가져오기",
};
const t = (key: string) => ko[key] ?? key;

describe("studio rail tool localization", () => {
  it("uses the same plain Korean names as settings", () => {
    expect(localizeStudioRailToolLabel({
      toolId: "hand",
      authoredLabel: "핸드 (팬)",
      lang: "ko",
      t,
    })).toBe("화면 이동");
    expect(localizeStudioRailToolLabel({
      toolId: "fill",
      authoredLabel: "채우기 (G)",
      lang: "ko",
      t,
    })).toBe("색 채우기 (G)");
    expect(localizeStudioRailToolLabel({
      toolId: "eyedropper",
      authoredLabel: "스포이드 (I / Alt+클릭)",
      lang: "ko",
      t,
    })).toBe("색 가져오기 (I / Alt+클릭)");
  });

  it("keeps key hints but drops synonym-only suffixes", () => {
    expect(studioRailShortcutSuffix("선택 (V)")).toBe("V");
    expect(studioRailShortcutSuffix("스포이드 (I / Alt+클릭)")).toBe("I / Alt+클릭");
    expect(studioRailShortcutSuffix("핸드 (팬)")).toBeNull();
  });

  it("keeps shell labels authored in Korean", () => {
    expect(localizeStudioRailShellText("그리기", "ko", t)).toBe("그리기");
  });

  it("preserves state-dependent labels for lasso, smart-shape, comment, and frame-anim even with a loaded locale pack", () => {
    const tWithAll = (key: string) => {
      if (key === "studio.settings.tool.lasso") return "Lasso";
      if (key === "studio.settings.tool.smartShape") return "Smart shape";
      if (key === "studio.settings.tool.comment") return "Location comment";
      if (key === "studio.settings.tool.frameAnim") return "Frame animation";
      return ko[key] ?? key;
    };

    expect(localizeStudioRailToolLabel({
      toolId: "lasso",
      authoredLabel: "자유 올가미 · 다시 누르면 다각형 올가미",
      lang: "en",
      t: tWithAll,
    })).toBe("자유 올가미 · 다시 누르면 다각형 올가미");
    expect(localizeStudioRailToolLabel({
      toolId: "lasso",
      authoredLabel: "다각형 올가미 · 다시 누르면 끄기",
      lang: "ko",
      t: tWithAll,
    })).toBe("다각형 올가미 · 다시 누르면 끄기");
    expect(localizeStudioRailToolLabel({
      toolId: "smart-shape",
      authoredLabel: "스마트 도형 끄기",
      lang: "en",
      t: tWithAll,
    })).toBe("스마트 도형 끄기");
    expect(localizeStudioRailToolLabel({
      toolId: "comment",
      authoredLabel: "댓글 핀 배치 취소",
      lang: "en",
      t: tWithAll,
    })).toBe("댓글 핀 배치 취소");
    expect(localizeStudioRailToolLabel({
      toolId: "frame-anim",
      authoredLabel: "이미지 선택하기",
      lang: "en",
      t: tWithAll,
    })).toBe("이미지 선택하기");
    expect(localizeStudioRailToolLabel({
      toolId: "lasso",
      authoredLabel: "올가미 선택",
      lang: "en",
      t: tWithAll,
    })).toBe("Lasso");
  });
});

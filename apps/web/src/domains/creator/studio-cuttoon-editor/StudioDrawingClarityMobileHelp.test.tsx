// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";

import { StudioDrawingClarityMobileHelp } from "./StudioDrawingClarityMobileHelp";
import { studioTouchGestureHint } from "./studio-palm-rejection";

import type { StudioTouchTapPreferences } from "./studio-touch-gesture-policy";

import { useI18n } from "@/shared/lib/i18n";

function gestureHelp(touch: StudioTouchTapPreferences): string {
  render(<StudioDrawingClarityMobileHelp touch={touch} onClose={() => undefined} onTutorial={() => undefined} />);
  const paragraph = screen.getByRole("dialog", { hidden: true }).querySelector("[data-studio-touch-gesture-help]");
  if (!paragraph) throw new Error("손가락 안내 문단이 없습니다.");
  return paragraph.textContent ?? "";
}

describe("모바일 그리기·손가락 안내", () => {
  beforeEach(() => useI18n.getState().setLang("ko"));
  afterEach(() => {
    cleanup();
    useI18n.getState().setLang("ko");
  });

  it("새 사용자 기본값은 두 손가락 톡=되돌리기, 세 손가락 톡=다시를 설정 화면과 같은 말로 안내한다", () => {
    const touch = defaultStudioAppSettings().touch;
    const text = gestureHelp(touch);
    expect(text).toBe(studioTouchGestureHint(touch));
    expect(text).toContain("두 손가락으로 톡 치면 되돌려요.");
    expect(text).toContain("세 손가락으로 톡 치면 다시 해요.");
    const diagrams = screen.getByRole("dialog", { hidden: true }).querySelectorAll("svg[data-gesture]");
    expect(Array.from(diagrams, (svg) => svg.getAttribute("data-gesture"))).toEqual(["pinch", "tap", "tap", "tap"]);
    expect(Array.from(diagrams, (svg) => svg.querySelectorAll(".touch-point").length)).toEqual([2, 2, 3, 4]);
    expect(text).not.toMatch(/짧게 탭하면|도구막대를 숨기거나/u);
  });

  it("1판 설정(두 손가락·세 손가락 톡 모두 되돌리기)은 그 동작만 안내한다", () => {
    const touch = normalizeStudioAppSettings({ touch: { twoFinger: "pan-zoom", threeFinger: "undo" } }).touch;
    const text = gestureHelp(touch);
    expect(text).toBe(studioTouchGestureHint(touch));
    expect(text).toContain("두 손가락으로 톡 치면 되돌려요.");
    expect(text).toContain("세 손가락으로 톡 치면 되돌려요.");
    expect(text).not.toContain("다시 해요");
  });

  it("두 손가락 톡을 끈 설정은 그 톡을 안내하지 않는다", () => {
    const touch = normalizeStudioAppSettings({ schemaVersion: 2, touch: { twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "redo" } }).touch;
    const text = gestureHelp(touch);
    expect(text).toBe(studioTouchGestureHint(touch));
    expect(document.querySelectorAll('svg[data-gesture="tap"]')).toHaveLength(2);
    expect(text).not.toContain("두 손가락으로 톡 치면 되돌려요.");
    expect(text).toContain("세 손가락으로 톡 치면 다시 해요.");
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.getState().setLang("en");
    const touch = defaultStudioAppSettings().touch;
    const text = gestureHelp(touch);
    expect(text).toContain("Tap with two fingers to undo.");
    expect(text).toContain("Tap with three fingers to redo.");
    expect(text).not.toMatch(/[가-힣]/u);
  });
});

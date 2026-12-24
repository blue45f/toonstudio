// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { useStudioVrmViewportHints } from "./studio-vrm-viewport-hint-i18n";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("3D 화면 단추의 도움말 풍선", () => {
  it("턴테이블은 지금 상태가 아니라 누르면 일어날 일을 알린다", () => {
    const { result, rerender } = renderHook(({ turning }) => useStudioVrmViewportHints(turning), { initialProps: { turning: false } });
    expect(result.current.turntable).toMatchObject({ title: "턴테이블 회전 시작", preview: "camera-orbit", previewVariant: "start" });
    rerender({ turning: true });
    expect(result.current.turntable).toMatchObject({ title: "턴테이블 회전 중지", preview: "camera-orbit", previewVariant: "stop" });
  });

  it("언어를 바꾸면 풍선의 이름과 설명이 그 언어로 바뀌고, 그림과 단축키는 그대로다", () => {
    const { result } = renderHook(() => useStudioVrmViewportHints(false));
    const korean = result.current;
    for (const lang of ["en", "fr"]) {
      setTestLanguage(lang);
      expect(JSON.stringify(result.current)).not.toMatch(/[가-힣]/u);
      expect(result.current.undo).toMatchObject({ id: korean.undo.id, preview: "undo", shortcut: korean.undo.shortcut });
    }
  });
});

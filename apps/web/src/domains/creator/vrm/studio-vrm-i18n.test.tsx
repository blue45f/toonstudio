// @vitest-environment jsdom

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defineStudioVrmTexts, studioVrmTextPrefixes, useStudioVrmBilingual } from "./studio-vrm-i18n";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";

import { getI18nRuntimeTranslationSources, i18nDict, triggerTranslationBundleUpdate, useI18n } from "@/shared/lib/i18n";

// 구역의 사전은 모두 `*-i18n.ts`에 있다. 새로 더한 사전도 여기서 함께 불러와 두 언어의 짝을 확인한다.
import.meta.glob("./*-i18n.ts", { eager: true });

const originalLang = useI18n.getState().lang;
const sample = defineStudioVrmTexts("studio.vrmSampleTest.", { hello: "안녕, {name}" }, { hello: "Hello, {name}" });

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("고급 편집의 문구 묶음", () => {
  it("고른 언어로 읽고, 번역이 없는 언어는 영어로 떨어진다", () => {
    function Greeting() {
      const text = sample.useText();
      return <p>{text("hello", { name: "루미" })}</p>;
    }
    render(<Greeting />);
    expect(screen.getByText("안녕, 루미")).toBeTruthy();
    expect(sample.textNow("hello", { name: "루미" })).toBe("안녕, 루미");
    for (const lang of ["en", "fr"]) {
      setTestLanguage(lang);
      expect(screen.getByText("Hello, 루미")).toBeTruthy();
      expect(sample.textNow("hello", { name: "루미" })).toBe("Hello, 루미");
    }
  });

  it("같은 언어에서는 같은 함수를 돌려주고, 번역 묶음이 바뀌면 새 함수를 돌려준다", () => {
    const { result, rerender } = renderHook(() => sample.useText());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    act(() => triggerTranslationBundleUpdate());
    expect(result.current).not.toBe(first);
  });

  it("모든 묶음의 문구가 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    const placeholders = (text: string | undefined) => [...new Set(text?.match(/\{\w+\}/gu))].sort();
    expect(studioVrmTextPrefixes().length).toBeGreaterThan(0);
    for (const prefix of studioVrmTextPrefixes()) {
      const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {}).filter((key) => key.startsWith(prefix)).sort();
      const keys = keysOf("ko");
      expect(keysOf("en"), prefix).toEqual(keys);
      for (const key of keys) {
        expect(sources.get(key), key).toBe("en");
        expect(i18nDict.en?.[key]?.trim(), key).toBeTruthy();
        expect(i18nDict.en?.[key], key).not.toMatch(/[가-힣]/u);
        expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
      }
    }
  });

  it("두 말을 나란히 적는 구역도 같은 언어에서는 같은 함수를, 번역 묶음이 바뀌면 새 함수를 쓴다", () => {
    const { result, rerender } = renderHook(() => useStudioVrmBilingual("StudioVrmSampleTest"));
    const first = result.current;
    expect(first("소품 놓기", "Place prop")).toBe("소품 놓기");
    rerender();
    expect(result.current).toBe(first);
    act(() => triggerTranslationBundleUpdate());
    expect(result.current).not.toBe(first);
    setTestLanguage("en");
    expect(result.current("소품 놓기", "Place prop")).toBe("Place prop");
  });
});

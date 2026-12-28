// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PANEL_TABS } from "./studio-vrm-poser-catalogs";
import { useStudioVrmPoserFrameText } from "./studio-vrm-poser-frame-i18n";

import { getI18nRuntimeTranslationSources, i18nDict, triggerTranslationBundleUpdate, useI18n } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;
const originalLang = useI18n.getState().lang;
const setLang = (lang: string) => act(() => useI18n.setState({ lang }));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLang(originalLang);
});

describe("고급 편집 창의 틀의 언어", () => {
  it("탭과 단추를 고른 언어로 읽는다", () => {
    function Frame() {
      const frame = useStudioVrmPoserFrameText();
      return (
        <>
          <p>{frame.text("eyebrow")}</p>
          <h2>{frame.text("title")}</h2>
          <p>{frame.text("addsTransparent", { model: "루미" })}</p>
          {PANEL_TABS.map(({ id }) => <button key={id} type="button" title={frame.tab(id, "hint")}>{frame.tab(id, "name")}</button>)}
        </>
      );
    }
    render(<Frame />);
    expect(screen.getByRole("heading").textContent).toBe("3D 캐릭터 작업실");
    expect(screen.getByText("고급 편집")).toBeTruthy();
    for (const { label, hint } of PANEL_TABS) expect(screen.getByRole("button", { name: label }).title).toBe(hint);
    setLang("en");
    expect(screen.getByRole("heading").textContent).toBe("3D Character Studio");
    expect(screen.getByText("Advanced editing")).toBeTruthy();
    expect(screen.getByText("루미 · Adds only the character to the panel as a transparent PNG")).toBeTruthy();
    expect(screen.getAllByRole("button").map((tab) => tab.textContent)).toEqual(["Character", "Pose", "Face", "Scene", "Props"]);
  });

  it("문구 묶음은 번역이 바뀔 때만 새로 만든다", () => {
    setLang("en");
    const { result, rerender } = renderHook(() => useStudioVrmPoserFrameText());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    act(() => triggerTranslationBundleUpdate());
    expect(result.current).not.toBe(first);
  });

  it("창과 3D 화면에는 한국어를 직접 적지 않는다", () => {
    for (const file of ["StudioVrmPoserDialog", "StudioVrmPoserViewport"]) {
      const source = readFileSync(`apps/web/src/domains/creator/vrm/${file}.tsx`, "utf8")
        .replace(/\/\*[\s\S]*?\*\//gu, "").replace(/^\s*\/\/.*$/gmu, "");
      // 이미 키로 옮긴 문구는 한국어 원문을 폴백으로 함께 넘긴다.
      const written = source.split("\n").filter((line) => HANGUL.test(line) && !/\w*Text\(|\bt\("/u.test(line));
      expect(written, file).toEqual([]);
    }
  });

  it("모든 문구가 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {})
      .filter((key) => key.startsWith("studio.vrmPoserFrame.")).sort();
    const keys = keysOf("ko");
    expect(keysOf("en")).toEqual(keys);
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    const placeholders = (text: string | undefined) => text?.match(/\{\w+\}/gu)?.sort() ?? [];
    for (const key of keys) {
      expect(sources.get(key), key).toBe("en");
      expect(i18nDict.en?.[key], key).not.toMatch(HANGUL);
      expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
    }
  });
});

// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADVANCED_WEBTOON_POSES } from "./studio-3d-advanced-poses-library";
import { studioWebtoonPoseNameKey } from "./studio-webtoon-pose-grid-i18n";
import { StudioVrmWebtoonPoseSection } from "../vrm/StudioVrmWebtoonPoseSection";
import { StudioWebtoonPoseFavoritesShare, StudioWebtoonPosePresetGrid } from "./StudioWebtoonPosePresetGrid";

import { getI18nRuntimeTranslationSources, i18nDict, useI18n } from "@/shared/lib/i18n";

const GRID_SOURCE = "apps/web/src/domains/creator/scene-3d/StudioWebtoonPosePresetGrid.tsx";
const HANGUL = /[가-힣]/u;
const originalLang = useI18n.getState().lang;
const setLang = (lang: string) => act(() => useI18n.setState({ lang }));
const visibleTexts = (root: HTMLElement) => [
  root.textContent ?? "",
  ...[...root.querySelectorAll("[title], [aria-label], [placeholder]")]
    .flatMap((node) => ["title", "aria-label", "placeholder"].map((name) => node.getAttribute(name) ?? "")),
].join("\n");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLang(originalLang);
});

describe("웹툰 포즈 카드의 언어", () => {
  it("한국어 카드는 짧은 이름을 보이고 영어까지 적힌 원래 이름을 읽는다", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={vi.fn()} />);
    const card = screen.getByRole("button", { name: "머그잔 마시기 (Coffee Sip) 포즈 적용" });
    expect(within(card).getByText("머그잔 마시기")).toBeTruthy();
    expect(within(card).getByText("일상 · 1인")).toBeTruthy();
    expect(card.title).toBe("머그잔 마시기 (Coffee Sip). 클릭하면 바로 적용돼요.");
  });

  // 번역이 아직 없는 언어(프랑스어)는 한국어가 아니라 영어로 떨어진다.
  it.each(["en", "fr"])("%s 화면에는 이름·분류·검색·최근·즐겨찾기에 한글이 남지 않는다", (lang) => {
    setLang(lang);
    const onApply = vi.fn();
    const { container } = render(<StudioWebtoonPosePresetGrid onApplyPreset={onApply} />);
    expect(visibleTexts(container)).not.toMatch(HANGUL);
    fireEvent.click(screen.getByRole("button", { name: "Apply pose: Coffee Sip" }));
    fireEvent.click(screen.getByRole("button", { name: "Pin to favorites: Coffee Sip" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith("daily-coffee-sip");
    expect(screen.getByRole("region", { name: "Recently used poses" }).textContent).toContain("Coffee Sip");
    expect(screen.getByRole("region", { name: "Favorite poses" }).textContent).toContain("Daily · Solo");
    expect(visibleTexts(container)).not.toMatch(HANGUL);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "nothing matches this" } });
    expect(visibleTexts(container)).not.toMatch(HANGUL);
  });

  it("고급 편집의 접는 제목도 언어를 바꾸면 함께 바뀐다", () => {
    const { container } = render(<StudioVrmWebtoonPoseSection hidden={false} disabled={false} onApply={vi.fn()} />);
    expect(container.querySelector("summary")?.textContent).toBe("웹툰 포즈 프리셋");
    setLang("en");
    expect(container.querySelector("summary")?.textContent).toBe("Webtoon pose presets");
    expect(visibleTexts(container)).not.toMatch(HANGUL);
  });

  it("내보내기와 가져오기의 결과도 고른 언어로 알린다", async () => {
    setLang("en");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:pose", revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const onMessage = vi.fn();
    const { container } = render(
      <StudioWebtoonPoseFavoritesShare favorites={["daily-coffee-sip"]} onFavoritesChange={vi.fn()} onMessage={onMessage} scope="scopeWebtoon" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Export: Webtoon favorites" }));
    expect(onMessage).toHaveBeenLastCalledWith("Favorites exported as JSON: 1.");
    fireEvent.change(container.querySelector("input")!, { target: { files: [new File(["{}"], "pose.json")] } });
    await waitFor(() => expect(onMessage).toHaveBeenLastCalledWith(
      "This file can’t be imported. Check that it is a webtoon pose share JSON.",
    ));
    expect(visibleTexts(container)).not.toMatch(HANGUL);
  });

  it("화면에 보이는 이름으로도, 한국어 이름으로도 찾는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const source = new URL(String(input), "https://example.test").searchParams.get("q");
      return source === null
        ? new Response("{}", { status: 404 })
        : Response.json({ responseStatus: 200, responseData: { translatedText: source === "Coffee Sip" ? "コーヒーを飲む" : `訳 ${source}` } });
    }));
    setLang("ja");
    render(<StudioWebtoonPosePresetGrid onApplyPreset={vi.fn()} />);
    // React Compiler가 문구를 `t`에 묶어 기억하면 실제 빌드에서는 늦게 도착한 번역이 화면에 닿지 않는다.
    expect(await screen.findByText("コーヒーを飲む", {}, { timeout: 25_000 })).toBeTruthy();
    expect(readFileSync(GRID_SOURCE, "utf8")).toMatch(/^"use no memo";/u);
    for (const query of ["コーヒー", "머그잔", "coffee"]) {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: query } });
      expect(screen.getByText("コーヒーを飲む"), query).toBeTruthy();
      expect(document.querySelectorAll('[role="group"] svg[role="img"]'), query).toHaveLength(1);
    }
  }, 35_000);

  it("모든 문구가 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {})
      .filter((key) => key.startsWith("studio.webtoonPoseGrid.")).sort();
    const keys = keysOf("ko");
    expect(keysOf("en")).toEqual(keys);
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    const placeholders = (text: string | undefined) => text?.match(/\{\w+\}/gu)?.sort() ?? [];
    for (const key of keys) {
      expect(sources.get(key), key).toBe("en");
      expect(i18nDict.en?.[key], key).not.toMatch(HANGUL);
      expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
    }
    const english = ADVANCED_WEBTOON_POSES.map(({ id }) => i18nDict.en?.[studioWebtoonPoseNameKey(id)]);
    expect(new Set(english).size).toBe(ADVANCED_WEBTOON_POSES.length);
  });
});

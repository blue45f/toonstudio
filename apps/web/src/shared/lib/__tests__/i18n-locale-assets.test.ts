import { readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  appI18nAssetUrl,
  getAppI18nFallbackChain,
  getAppI18nLocaleStatus,
  getAppI18nTranslatedRatio,
  getLanguageOptions,
  i18nDict,
  isFullyTranslatedAppLocale,
  loadAppI18nLocale,
  parseAppI18nDictionary,
  resolveAppI18nAssetLocale,
  resolveI18nValue,
} from "@/shared/lib/i18n";
import {
  APP_I18N_ASSET_LOCALES,
  APP_I18N_BUILT_IN_LOCALES,
  APP_I18N_LOCALE_TRANSLATED_RATIO,
  APP_I18N_TRANSLATED_LOCALE_THRESHOLD,
} from "@/shared/lib/i18n-locale-catalog";
import {
  buildCatalogSource,
  measureTranslatedRatio,
  readAppLocaleDictionaries,
} from "../../../../../../scripts/generate-app-i18n-catalog.mjs";

const ASSET_DIRECTORY = path.resolve(process.cwd(), "apps/web/public", "i18n", "app");
const REFERENCE_LOCALE = "en";
/**
 * 번역 하한(APP_I18N_TRANSLATED_LOCALE_THRESHOLD)에 못 미치는 로케일의 동결 목록(래칫).
 *
 * 카탈로그는 영어 기준 키 중 영어 원문과 다른 값을 가진 비율을 실측한다. 정본 영어 키가 1,047개에서
 * 1,356개로 늘어나는 동안 — market·productionHub 같은 신규 네임스페이스는 ko/en 만 작성되고 나머지
 * 로케일은 영어 원문 폴백을 받는다(I18N_GUIDE §3) — 번역된 값은 그대로여서 ko·en 을 뺀 73개 로케일의
 * 비율이 0.40~0.44 로 내려가 모두 하한(0.5) 아래다. 이 상태를 숨기지 않고 목록으로 고정한다.
 * 목록은 줄어들기만 해야 한다. 번역이 채워져 하한을 넘은 로케일은 목록에서 빼야 테스트가 통과하고(`ja`·`zh`·`de`·`fr`·
 * `zh-hant`·`es`·`gu`·`hi`·`ml`·`mr` 은 검수 번역 반영으로 하한을 넘어 2026-10-22 에, `or`·`pa`·`ru`·`bg`·`bn`·`el`·`uk`·`id`·`vi`·`th`·`pt`·`fil`·`ur`·`nl`·`gl`·`ar`·`fa`·`tr`·`ka`·`te`·`kn`·`ta`·`mk`·`it`·`ne`·`pl`·`sr`·`ms`·`zu`·`am`·`cs`·`uz`·`my`·`ro`·`sv`·`si`·`be`·`km`·`is`·`kk`·`ky`·`as`·`lt`·`hu`·`da`·`az`·`he`·`af`·`sw`·`hr`·`hy`·`sq`·`mn`·`sk`·`fi`·`no`·`et`·`ca`·`eu`·`lo`·`lv`·`bs`·`sl` 은 2026-10-23 에 뺐다),
 * `sl` 을 마지막으로 동결 목록이 비었다 — 비내장 73개 로케일 전종이 하한을 넘은 상태다 (2026-10-23 고도화 43라운드, G7 종결).
 * 새 로케일이나 ko·en 이 하한 아래로 내려가면 목록에 더하지 말고 원인을 고친다.
 */
const BELOW_TRANSLATED_FLOOR: readonly string[] = [];
/** The app-shell key surface every published dictionary was authored against. */
const BASELINE_APP_KEY_COUNT = 525;
/**
 * Every published key must be reachable through the fallback chain, which starts at the
 * reference locale. `contact` / `play` / `fortune` used to publish translations for six
 * locales while ko/en published nothing, leaving 17 keys unreachable; those namespaces now
 * publish ko/en like every other namespace, so the tolerated orphan set is empty and any
 * new orphan is a bug rather than a silent accumulation.
 */

function readAsset(locale: string): Record<string, string> {
  return JSON.parse(
    readFileSync(path.join(ASSET_DIRECTORY, `${locale}.json`), "utf8"),
  ) as Record<string, string>;
}

describe("published app locale assets", () => {
  it("keeps the generated catalog in sync with the assets on disk", () => {
    const regenerated = buildCatalogSource(readAppLocaleDictionaries());
    const committed = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/lib/i18n-locale-catalog.ts"),
      "utf8",
    );

    // Drift here means the shipped translation ratios no longer describe the shipped assets —
    // exactly the state that let 70 locales look translated while rendering English.
    expect(regenerated).toBe(committed);
  });

  it("publishes one dictionary per catalog locale, each covering the baseline key surface", () => {
    const reference = readAsset(REFERENCE_LOCALE);
    const referenceKeys = Object.keys(reference);
    expect(referenceKeys.length).toBeGreaterThanOrEqual(BASELINE_APP_KEY_COUNT);

    for (const locale of APP_I18N_ASSET_LOCALES) {
      const dictionary = readAsset(locale);
      const missing = referenceKeys.filter((key) => typeof dictionary[key] !== "string");
      // 언어 선택 그룹 이름까지 각 namespace에 게시되어 모든 기준 키를 보존해야 한다.
      expect(missing.sort(), `${locale} omits unexpected keys`).toEqual([]);
      expect(
        Object.values(dictionary).every((value) => typeof value === "string"),
        `${locale} has a non-string value`,
      ).toBe(true);

      // An asset key the reference locale does not publish can never be reached through the
      // fallback chain. No orphan set is tolerated; anything new is a bug.
      const orphans = Object.keys(dictionary).filter((key) => reference[key] === undefined);
      expect(orphans, `${locale} introduced unreachable keys`).toEqual([]);
    }
  });

  it("passes the shipped parser for every published asset", () => {
    for (const locale of APP_I18N_ASSET_LOCALES) {
      const parsed = parseAppI18nDictionary(
        readFileSync(path.join(ASSET_DIRECTORY, `${locale}.json`), "utf8"),
      );
      expect(parsed, `${locale} failed parseAppI18nDictionary`).not.toBeNull();
    }
  });

  it("rejects malformed dictionaries instead of registering partial data", () => {
    expect(parseAppI18nDictionary("")).toBeNull();
    expect(parseAppI18nDictionary("not json")).toBeNull();
    expect(parseAppI18nDictionary("[]")).toBeNull();
    expect(parseAppI18nDictionary("{}")).toBeNull();
    expect(parseAppI18nDictionary('{"a": 1}')).toBeNull();
    expect(parseAppI18nDictionary('{"a": "ok"}')).toEqual({ a: "ok" });
    // "" is a translation, not a hole: several locales render no unit suffix at all.
    expect(parseAppI18nDictionary('{"a": ""}')).toEqual({ a: "" });
  });

  it("stops an empty English string from falling through to the Korean fallback", () => {
    // en publishes "" for the age-gate unit suffixes; ko publishes 년/월/일. A truthiness-based
    // resolver skipped the empty English value and rendered Korean units to every other locale.
    expect(i18nDict.en["ageGate.yearSuffix"]).toBe("");
    expect(i18nDict.ko["ageGate.yearSuffix"]).toBe("년");
    expect(resolveI18nValue("en", "ageGate.yearSuffix")).toBe("");
    expect(resolveI18nValue("en-US", "ageGate.daySuffix")).toBe("");
    expect(resolveI18nValue("ko", "ageGate.yearSuffix")).toBe("년");
  });
});

describe("measured translation coverage", () => {
  it("번역 하한 아래 로케일은 동결 목록과 정확히 같고 내장 쌍은 하한 위에 있다", () => {
    const belowFloor = APP_I18N_ASSET_LOCALES.filter((locale) =>
      APP_I18N_LOCALE_TRANSLATED_RATIO[locale] < APP_I18N_TRANSLATED_LOCALE_THRESHOLD,
    );

    expect(APP_I18N_ASSET_LOCALES).toHaveLength(75);
    // 목록과 어긋나면 어느 쪽으로든 실패한다: 새로 하한 아래가 된 로케일(퇴보)도, 하한을 넘어
    // 목록에서 빠져야 하는 로케일(개선)도 명시적인 갱신 없이는 지나갈 수 없다.
    expect([...belowFloor].sort()).toEqual([...BELOW_TRANSLATED_FLOOR].sort());
    for (const locale of APP_I18N_BUILT_IN_LOCALES) {
      expect(APP_I18N_LOCALE_TRANSLATED_RATIO[locale], `${locale} must clear the translated floor`)
        .toBeGreaterThanOrEqual(APP_I18N_TRANSLATED_LOCALE_THRESHOLD);
    }
  });

  it("영어 placeholder가 많은 사전을 번역 완료로 계산하지 않는다", () => {
    const reference = { first: "First", second: "Second", third: "Third", fourth: "Fourth" };
    const mostlyEnglish = { ...reference, first: "첫째" };
    const halfTranslated = { ...mostlyEnglish, second: "둘째" };
    expect(APP_I18N_TRANSLATED_LOCALE_THRESHOLD).toBe(0.5);
    expect(measureTranslatedRatio(mostlyEnglish, reference)).toBe(0.25);
    expect(measureTranslatedRatio(mostlyEnglish, reference)).toBeLessThan(APP_I18N_TRANSLATED_LOCALE_THRESHOLD);
    expect(measureTranslatedRatio(halfTranslated, reference)).toBe(APP_I18N_TRANSLATED_LOCALE_THRESHOLD);
    expect(isFullyTranslatedAppLocale("cy")).toBe(false);
    expect(getAppI18nTranslatedRatio("cy")).toBe(0);
    for (const locale of APP_I18N_ASSET_LOCALES) {
      expect(isFullyTranslatedAppLocale(locale)).toBe(
        APP_I18N_LOCALE_TRANSLATED_RATIO[locale] >= APP_I18N_TRANSLATED_LOCALE_THRESHOLD,
      );
    }
  });

  it("measures ratios from the namespaced runtime assets rather than a hand-maintained list", () => {
    const dictionaries = readAppLocaleDictionaries();
    const reference = dictionaries.get(REFERENCE_LOCALE);
    expect(reference).toBeDefined();

    for (const locale of ["af", "es", "ja"]) {
      const dictionary = dictionaries.get(locale);
      expect(dictionary).toBeDefined();
      expect(measureTranslatedRatio(dictionary ?? {}, reference ?? {})).toBe(
        APP_I18N_LOCALE_TRANSLATED_RATIO[locale],
      );
    }
  });

  it("carries coverage onto every language option, including region variants", () => {
    const options = getLanguageOptions("en");
    const byCode = new Map(options.map((option) => [option.code, option]));

    // 옵션의 fullyTranslated 는 카탈로그 비율과 하한에서 그대로 나온다. 내장 쌍은 번역 언어이고,
    // 동결 목록은 비어 있다 — ja·af·sl 을 포함한 비내장 전 로케일이 검수 번역 반영으로 하한을 넘어
    // 번역 완료로 표시된다 (sl 이 마지막으로 2026-10-23 에 빠졌다).
    expect(byCode.get("ko")?.fullyTranslated).toBe(true);
    expect(byCode.get("en")?.fullyTranslated).toBe(true);
    for (const code of ["ja", "sl"]) {
      expect(byCode.get(code)?.fullyTranslated).toBe(
        APP_I18N_LOCALE_TRANSLATED_RATIO[code] >= APP_I18N_TRANSLATED_LOCALE_THRESHOLD,
      );
    }
    expect(BELOW_TRANSLATED_FLOOR).toEqual([]);
    expect(BELOW_TRANSLATED_FLOOR).not.toContain("sl");
    expect(BELOW_TRANSLATED_FLOOR).not.toContain("ja");
    expect(BELOW_TRANSLATED_FLOOR).not.toContain("af");
    expect(byCode.get("sl")?.fullyTranslated).toBe(true);
    expect(byCode.get("ja")?.fullyTranslated).toBe(true);
    expect(byCode.get("af")?.fullyTranslated).toBe(true);
    // es-419 has no asset of its own; it inherits the Spanish asset's measured coverage.
    expect(byCode.get("es-419")?.translatedRatio).toBe(
      APP_I18N_LOCALE_TRANSLATED_RATIO.es,
    );
    // A Google Play locale with no dictionary at all is reported as 0, not as "probably fine".
    expect(byCode.get("cy")?.translatedRatio).toBe(0);
  });
});

describe("explicit fallback chain", () => {
  it("walks requested locale → en → ko", () => {
    expect(getAppI18nFallbackChain("af")).toEqual(["af", "en", "ko"]);
    expect(getAppI18nFallbackChain("zh-Hant-TW")).toEqual([
      "zh-hant-tw",
      "zh-hant",
      "zh",
      "en",
      "ko",
    ]);
  });

  it("narrows a requested locale to the asset that will actually serve it", () => {
    expect(resolveAppI18nAssetLocale("af")).toBe("af");
    expect(resolveAppI18nAssetLocale("es-419")).toBe("es");
    expect(resolveAppI18nAssetLocale("zh-Hant-TW")).toBe("zh-hant");
    // The fallback chain must not be mistaken for an asset — otherwise "no dictionary published"
    // becomes indistinguishable from "English dictionary published".
    expect(resolveAppI18nAssetLocale("eo")).toBeNull();
    expect(resolveAppI18nAssetLocale("cy")).toBeNull();
  });

  it("builds asset URLs under the published app namespace", () => {
    expect(appI18nAssetUrl("af", "/")).toBe("/i18n/app/nav/af.json");
    expect(appI18nAssetUrl("af", "/base")).toBe("/base/i18n/app/nav/af.json");
  });
});

describe("lazy locale loading", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("serves the built-in pair without touching the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));

    for (const locale of [...APP_I18N_BUILT_IN_LOCALES, "en-US", "ko-KR"]) {
      const status = await loadAppI18nLocale(locale);
      expect(status.state, `${locale} should resolve from the shell`).toBe("builtin");
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("loads only the requested locale and registers it under the serving asset", async () => {
    const status = await loadAppI18nLocale("sv");

    expect(status.state).toBe("loaded");
    expect(status.served).toBe("sv");
    expect(status.chain).toEqual(["sv", "en", "ko"]);
    expect(resolveI18nValue("sv", "nav.home")).toBe("Hem");

    // Loading Swedish must not drag any other published app dictionary into memory. (Studio
    // route assets are registered separately by the Vitest setup, so probe an app-shell key.)
    expect(i18nDict.no?.["nav.home"]).toBeUndefined();
    expect(i18nDict.pt?.["nav.home"]).toBeUndefined();
  });

  it("reports an unpublished locale instead of silently rendering English", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));

    const status = await loadAppI18nLocale("cy");

    expect(status.state).toBe("unavailable");
    expect(status.served).toBeNull();
    expect(status.reason).toContain("cy");
    expect(status.chain).toEqual(["cy", "en", "ko"]);
    expect(fetchSpy).not.toHaveBeenCalled();
    // The screen still works — through the chain that the status just made explicit.
    expect(resolveI18nValue("cy", "nav.home")).toBe(i18nDict.en["nav.home"]);
  });

  it("records a failed asset load and keeps rendering through the chain", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    // An injected fetch bypasses the on-disk test source, so this exercises the real HTTP path.
    const status = await loadAppI18nLocale("da", {
      fetchImpl: (() => Promise.resolve(new Response("", { status: 404 }))) as unknown as typeof fetch,
      baseUrl: "/",
    });

    expect(status.state).toBe("failed");
    expect(status.served).toBe("da");
    expect(status.chain).toEqual(["da", "en", "ko"]);
    expect(status.reason).toContain("404");
    // A failed load is loud, not silent: it is both recorded and reported.
    expect(getAppI18nLocaleStatus("da")).toBe(status);
    expect(warnSpy).toHaveBeenCalled();
    // And the screen still renders — through the chain the status just made explicit.
    expect(resolveI18nValue("da", "nav.home")).toBe(i18nDict.en["nav.home"]);
  });

  it("단일 로케일 번들이 200 OK면 분할 요청 없이 1회 fetch로 등록한다", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ "nav.home": "Kodu" }), { status: 200 }));
    const status = await loadAppI18nLocale("et", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      baseUrl: "/preview",
    });

    expect(status.state).toBe("loaded");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/preview/i18n/app/et.json", {
      cache: "force-cache",
      credentials: "same-origin",
    });
    expect(resolveI18nValue("et", "nav.home")).toBe("Kodu");
  });

  it("단일 로케일 번들이 500이면 분할 fetch로 폴백하지 않고 실패를 기록한다", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => new Response("server error", { status: 500 }));
    const status = await loadAppI18nLocale("fi", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      baseUrl: "/",
    });

    expect(status.state).toBe("failed");
    expect(status.reason).toContain("HTTP 500");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("3,000키를 넘는 단일 로케일 번들도 상한 5,000키·1,024,000자 안에서 파싱한다", () => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < 3_050; i += 1) {
      entries[`sample.key.${i}`] = `값-${i}`;
    }
    const source = JSON.stringify(entries);
    expect(source.length).toBeGreaterThan(0);
    expect(source.length).toBeLessThanOrEqual(1_024_000);
    const parsed = parseAppI18nDictionary(source);
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed ?? {})).toHaveLength(3_050);
  });
});

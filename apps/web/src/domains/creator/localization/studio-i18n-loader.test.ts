import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { resolveI18nValue } from "@/shared/lib/i18n";
import { STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";

import {
  loadStudioI18nDictionaries,
  loadStudioI18nLocale,
  parseStudioI18nBundleDictionary,
  parseStudioI18nDictionary,
  STUDIO_I18N_ASSET_LOCALES,
  STUDIO_I18N_MAX_BUNDLE_CHARACTERS,
  STUDIO_I18N_MAX_BUNDLE_ENTRY_COUNT,
  studioI18nAssetUrl,
  studioI18nBundleUrl,
} from "./studio-i18n-loader";

const assetCache = new Map<string, string>();
function readAsset(locale: string): string {
  const cached = assetCache.get(locale);
  if (cached !== undefined) return cached;
  const merged: Record<string, string> = {};
  for (const namespace of STUDIO_I18N_NAMESPACES) {
    const file = path.resolve(process.cwd(), "apps/web/public/i18n/studio", namespace, `${locale}.json`);
    Object.assign(merged, JSON.parse(readFileSync(file, "utf8")));
  }
  const serialized = JSON.stringify(merged);
  assetCache.set(locale, serialized);
  return serialized;
}

const dictionaryCache = new Map<string, Record<string, string> | null>();
function assetDictionary(locale: string): Record<string, string> | null {
  if (dictionaryCache.has(locale)) return dictionaryCache.get(locale) ?? null;
  // 병합 사전은 단일 번들과 같은 규모다(2,047키) — 네임스페이스 자산 상한(2,000키)이 아니라
  // 번들 상한으로 검증한다. 런타임도 네임스페이스별 자산은 parseStudioI18nDictionary로,
  // 평면 번들은 parseStudioI18nBundleDictionary로 나눠 파싱한다.
  const parsed = parseStudioI18nBundleDictionary(readAsset(locale));
  dictionaryCache.set(locale, parsed);
  return parsed;
}

describe("Studio lazy i18n assets", () => {
  it("keeps complete, validated Korean and English dictionaries", () => {
    for (const locale of STUDIO_I18N_ASSET_LOCALES) {
      const dictionary = assetDictionary(locale);
      expect(dictionary).not.toBeNull();
      // 1_323 → 1_325: 컴패니언 창의 막다른 상태에 붙인 탈출구 두 줄
      // (studio.toolsCompanion.exit.disconnected / .editor).
      // 1_325 → 1_328: 모바일 도크 "페이지" 버튼의 라벨·열기·닫기 aria 세 키
      // (studio.mobileDock.tool.pages / .pagesOpen / .pagesClose) — 하드코딩 한국어가 `en` 도구막대에
      // 남아 있던 결함.
      // 1_328 → 1_333: 도크 내보내기·찾기 진입점(studio.mobileDock.tool.export / .search / .search.title),
      // 통합 검색 라벨(studio.commandSearch.label), 도구 복합 메뉴 제목(studio.mainMenu.group.tools.label)
      // — UX 감사 2026-09-02 반영분. 이 숫자는 래칫이므로 키를 늘리거나 줄이는 변경은 여기서 한 번 더
      // 눈에 띄어야 한다.
      // 1_333 → 1_334: 필터 메뉴 polar-coordinates 행(studio.mainMenu.item.filter.polar-coordinates).
      // 1_334 → 1_335: Scene assistant의 characterShaper 설정 라벨(studio.settings.tool.characterShaper).
      // 1_335 → 1_371: VRM 포저 blocking alert() 36건을 논블로킹 notice로 교체하며 추가한
      // studio.vrmPoser.notice.* 36키 (2026-09-30).
      // 1_371 → 1_499: 캐릭터 도구(포즈 V3·헤어 가이드 등) studio.character.* 122키, 모드 전환
      // studio.modeSwitch.* 4키, 설정 2키를 전용 네임스페이스(character·modeSwitch)로 게시하며 합쳐진
      // 사전에 포함됐다(2026-10-01). 75개 팩 모두 같은 키 집합을 가진다.
      // 유니온 웨이브의 마지막 행만 75개 팩 어디에도 키가 없어 `en` 메뉴바에 "극좌표 변환"이 남아
      // 있었다(2026-09-06). 미번역 팩은 위 관례대로 영어 카탈로그 라벨을 든다.
      // 1_499 → 1_530: 네임스페이스 정본에는 있었지만 평면 팩이 아직 못 따라간 31키를 동기화로
      // 맞췄다(2026-10-15). Studio 쉘 로딩·경로 오류·소재 진입 안내 studio.canvas.shell.* 26키와
      // 캐릭터 선반 조작 안내 studio.character.shelf.interactionHint{Touch,Mouse,Keyboard}·
      // shapeNote·favoritesNote 5키이며, 75개 팩이 모두 같은 키 집합을 가진다. 래칫이므로 이후
      // 키를 늘리거나 줄이는 변경은 여기서 한 번 더 눈에 띄어야 한다.
      // 1_530 → 1_635: 네임스페이스 정본에 있던 103키를 동기화로 평면 팩에 옮겼다(2026-10-22). canvas 네임스페이스의
      // studio.canvas.panelLoading.* 69키, customFonts 네임스페이스의 studio.customFonts.* 33키, aiToolPopover 의
      // studio.aiToolPopover.masterEditAiCutDisabled 1키다. 여기에 평면 팩에만 있어 정본이 없던
      // studio.settings.advancedTools.{expand,collapse} 2키를 settings 네임스페이스로 옮겨 105키가 늘었다.
      // 에디터 호스트의 상태 문구(studio.hostStatus.* 등)는 TS 등록이라 이 숫자에 들지 않는다.
      // 동기화(sync-i18n-legacy-assets)로 75개 팩이 모두 같은 키 집합을 가진다.
      // 1_635 → 1_726: 3D 배경 편집기의 태그·컴포넌트·장면 정보 화면과 .skp 원본 이름·소재 이름 검색 안내를 전용 네임스페이스
      // (studio.bg3dScene.*) 91키로 게시했다(2026-10-22). 75개 팩이 모두 같은 키 집합을 가진다.
      // 1_726 → 1_735: 60269e38 이 필터 레지스트리에 더한 CSP 호환 필터 9종의 메뉴 행
      // studio.mainMenu.item.filter.* 9키(2026-10-29). 75개 팩이 모두 같은 키 집합을 가진다.
      // 1_735 → 1_736: 필터 ▸ 필터 갤러리 메뉴 행 studio.mainMenu.item.filter.filter-gallery 1키(2026-10-29).
      // 1_736 → 1_794: 선으로 면 나누기 UI 20키·오류 30키·안내 8키를
      // studio.bg3dScene.boundaryChord.* 정본에 추가했다(2026-10-30).
      // 정상 동기화로 75개 팩 모두 같은 58키를 포함한다.
      // 1_794 → 1_841: 공유 모서리 치유 UI 15키·오류 24키·안내 8키를
      // studio.bg3dScene.coplanarEdgeHeal.* 정본에 추가했다(2026-10-31).
      // 1_841 → 1_843: 기존 넓게 보기 studio.mainMenu.item.view.wide.open과
      // 평면 팩에만 있던 studio.bubble.insertSelectedFrame을 포함해 정본·75개 팩을 맞췄다.
      // 1_843 → 1_879: 앞·옆·뒷머리 커트와 색 조절에 쓰는 studio.character.hairParts.* 36키.
      // 1_879 → 1_880: 3D 캐릭터 메뉴 행 studio.mainMenu.item.3d.character 1키(PR #3164).
      // 1_880 → 1_881: 겹친 자유선 채움 라벨 studio.shape.fillEvenodd 1키.
      // 1_881 → 1_974: 색감 맞춤 studio.imageAdjustments.colorMatch.* 93키를 평면 팩에 동기화했다.
      // 1_974 → 2_047: 메뉴바 힌트 번들 73키 — 메인 메뉴 그룹 10개 라벨·설명·팁 29키와
      // 도움말 힌트 3키, 전문 도구·직군 핵심 4키(mainMenu), 메뉴바·명령 바 힌트 제목·설명·팁과
      // 같은 컨트롤 aria 37키(commandBar). 영어 모드에 한국어가 남던 툴팁을 팩으로 옮긴 것이다.
      expect(Object.keys(dictionary ?? {})).toHaveLength(2_047);
      expect(dictionary?.["studio.bubble.insertSelectedFrame"]).toBeTruthy();
      expect(dictionary?.["studio.mainMenu.item.view.wide.open"]).toBeTruthy();
    }
    // The mobile dock used to hardcode Korean labels; every pack must now carry the keys that
    // replaced them, so an `en` viewport cannot fall back to Korean chrome.
    for (const key of [
      "studio.mobileDock.label",
      "studio.mobileDock.tool.pixel",
      "studio.mobileDock.tool.shape",
      "studio.mobileDock.tool.undo",
      "studio.mobileDock.tool.redo",
      "studio.mobileDock.brushSettings",
      "studio.mobileDock.tool.pages",
      "studio.mobileDock.pagesOpen",
      "studio.mobileDock.pagesClose",
      "studio.mobileDock.tool.export",
      "studio.mobileDock.tool.search",
      "studio.commandSearch.label",
      "studio.mainMenu.group.tools.label",
      "studio.creativeModes.title",
      "studio.mainMenu.item.view.wide.open",
      "studio.bubble.insertSelectedFrame",
    ]) {
      for (const locale of STUDIO_I18N_ASSET_LOCALES) {
        expect(assetDictionary(locale)?.[key]).toBeTruthy();
      }
      expect(resolveI18nValue("ko", key)).not.toBe(key);
    }
    expect(resolveI18nValue("en", "studio.mobileDock.tool.shape")).toBe("Shape");
    expect(resolveI18nValue("ko", "studio.mobileDock.tool.shape")).toBe("도형");
    expect(assetDictionary("ko")?.["studio.bubble.insertSelectedFrame"]).toBe("선택한 컷에 대사 넣기");
    expect(assetDictionary("en")?.["studio.bubble.insertSelectedFrame"]).toBe("Add dialogue to the selected panel");
    // The filter menu generates a row per pack kind, but 28 kinds (the advanced blurs, the
    // clean-up filters and the whole union wave) had no locale keys, so an `en` menubar showed
    // "렌즈 블러" between English rows. Every pack now carries the keys — untranslated locales
    // deliberately hold the English catalogue label, the same pending-translation convention the
    // mobile-dock keys established, because a French reader is better served by "Lens blur"
    // than by Hangul.
    for (const key of [
      "studio.mainMenu.item.filter.lens-blur",
      "studio.mainMenu.item.filter.tilt-shift-blur",
      "studio.mainMenu.item.filter.screentone-removal",
      "studio.mainMenu.item.filter.god-rays",
      "studio.mainMenu.item.filter.wave-warp",
    ]) {
      for (const locale of STUDIO_I18N_ASSET_LOCALES) {
        expect(assetDictionary(locale)?.[key]).toBeTruthy();
      }
    }
    expect(resolveI18nValue("en", "studio.mainMenu.item.filter.lens-blur")).toBe("Lens blur");
    expect(resolveI18nValue("ko", "studio.mainMenu.item.filter.lens-blur")).toBe("렌즈 블러");
    expect(resolveI18nValue("ko", "studio.mainMenu.item.filter.god-rays")).toBe("빛줄기");
    expect(resolveI18nValue("ko", "studio.canvas.wheelMode.zoom")).toBe(
      "휠: 캔버스 확대·축소",
    );
    expect(resolveI18nValue("en", "studio.canvas.wheelMode.zoom")).toBe(
      "Wheel: zoom canvas",
    );
    expect(resolveI18nValue("ko", "studio.settings.state.hide")).toBe("숨김");
    // The menubar command bar strip, its slot editor, and the two menu rows that
    // reach the strip and the layer border effect shipped Korean literals. Every
    // pack now carries them translated — these keys must never regress to the
    // "English everywhere" pending-translation shape the filter rows use, because
    // the strip is chrome a reader sees on every screen.
    for (
      const key of [
        "studio.mainMenu.item.window.command-bar",
        "studio.mainMenu.item.window.command-bar.open",
        "studio.mainMenu.item.window.command-bar.unavailable",
        "studio.mainMenu.item.layer.border-effect",
        "studio.mainMenu.item.layer.border-effect.unavailable",
        "studio.commandBar.aria",
        "studio.commandBar.settings",
        "studio.commandBar.settingsDescription",
        "studio.commandBar.settingsTip",
        "studio.commandBar.settingsClose",
        "studio.commandBar.settingsStorageNote",
        "studio.commandBar.showSlots",
        "studio.commandBar.slot",
        "studio.commandBar.slotAria",
        "studio.commandBar.slotEmpty",
        "studio.commandBar.resetDefaults",
        "studio.commandBar.command.undo",
        "studio.commandBar.command.redo",
        "studio.commandBar.command.save",
        "studio.commandBar.command.publish",
        "studio.commandBar.command.download",
        "studio.commandBar.command.export-open",
        "studio.commandBar.command.zoom-fit",
        "studio.commandBar.command.assets",
        "studio.commandBar.command.bubbles",
        "studio.commandBar.command.project",
      ]
    ) {
      const values = STUDIO_I18N_ASSET_LOCALES.map(
        (locale) => assetDictionary(locale)?.[key],
      );
      for (const value of values) expect(value).toBeTruthy();
      // A key left untranslated shows up as ~75 copies of the English value. The
      // ceiling is loose rather than 1 because loanwords legitimately collide —
      // "Slot {index}" is the same string in Dutch, German, Czech, Malay and more.
      const english = assetDictionary("en")?.[key];
      expect(values.filter((value) => value === english).length).toBeLessThan(20);
    }
    // Korean stays the authored source of truth for the literals these replaced.
    expect(resolveI18nValue("ko", "studio.commandBar.aria")).toBe("빠른 명령 바");
    expect(resolveI18nValue("ko", "studio.commandBar.settings")).toBe("명령 바 설정");
    expect(resolveI18nValue("ko", "studio.commandBar.slotEmpty")).toBe("빈 슬롯");
    expect(resolveI18nValue("ko", "studio.mainMenu.item.layer.border-effect")).toBe(
      "경계 효과…",
    );
    expect(resolveI18nValue("en", "studio.commandBar.aria")).toBe("Quick command bar");
    expect(resolveI18nValue("en", "studio.mainMenu.item.window.command-bar")).toBe(
      "Show command bar",
    );
    expect(resolveI18nValue("en", "studio.mainMenu.item.window.command-bar.open")).toBe(
      "Hide command bar",
    );
    // Both slot rows interpolate the same placeholder the rest of the packs use.
    for (const key of ["studio.commandBar.slot", "studio.commandBar.slotAria"]) {
      for (const locale of STUDIO_I18N_ASSET_LOCALES) {
        expect(assetDictionary(locale)?.[key], `${locale}/${key}`).toContain("{index}");
      }
    }
  });

  it("슬롯 번호를 번역 보호 토큰 대신 실제 값으로 보간한다", () => {
    expect(assetDictionary("it")?.["studio.commandBar.slot"]?.replace("{index}", "3")).toBe("Slot 3");
    expect(assetDictionary("fil")?.["studio.commandBar.slotAria"]?.replace("{index}", "3")).toBe("Command slot 3");
  });

  it("loads both assets in parallel before either Studio route commits", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const asset = String(input).replace(/^\/preview\//u, "");
      return new Response(readFileSync(path.join(process.cwd(), "apps/web/public", asset), "utf8"));
    });

    await loadStudioI18nDictionaries({
      fetchImpl: fetchMock as typeof fetch,
      baseUrl: "/preview/",
    });

    expect(fetchMock).toHaveBeenCalledTimes(STUDIO_I18N_NAMESPACES.length * 2);
    expect(resolveI18nValue("ko", "studio.character.hairParts.title")).toBe("앞·옆·뒷머리 조합");
    expect(resolveI18nValue("en", "studio.character.hairParts.title")).toBe("Mix hair sections");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/preview/i18n/studio/");
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("/preview/i18n/studio/");
    expect(studioI18nAssetUrl("ko", "/preview")).toBe(
      "/preview/i18n/studio/mainMenu/ko.json",
    );
  });

  it("rejects malformed, foreign-namespace and oversized dictionaries", () => {
    expect(parseStudioI18nDictionary("{")).toBeNull();
    expect(parseStudioI18nDictionary('{"common.close":"Close"}')).toBeNull();
    expect(parseStudioI18nDictionary("{}")).toBeNull();
    expect(
      parseStudioI18nDictionary(
        JSON.stringify({ "studio.invalid": "x".repeat(4_001) }),
      ),
    ).toBeNull();
  });

  it("단일 번들 URL과 번들 크기·키 수 검증 계약을 유지한다", () => {
    expect(studioI18nBundleUrl("ko", "/preview")).toBe("/preview/i18n/studio/ko.json");
    expect(studioI18nBundleUrl("ko", "/preview/")).toBe("/preview/i18n/studio/ko.json");

    const koBundleSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/public/i18n/studio/ko.json"),
      "utf8",
    );
    const parsedKoBundle = parseStudioI18nBundleDictionary(koBundleSource);
    expect(parsedKoBundle).not.toBeNull();
    expect(Object.keys(parsedKoBundle ?? {})).toHaveLength(2_047);

    const expandedBundle: Record<string, string> = {};
    for (let index = 0; index < 2_050; index += 1) {
      expandedBundle[`studio.bundle.key.${index}`] = `값 ${index}`;
    }
    const expandedSource = JSON.stringify(expandedBundle);
    expect(parseStudioI18nDictionary(expandedSource)).toBeNull();
    expect(Object.keys(parseStudioI18nBundleDictionary(expandedSource) ?? {})).toHaveLength(2_050);

    const oversizedKeys: Record<string, string> = {};
    for (let index = 0; index < STUDIO_I18N_MAX_BUNDLE_ENTRY_COUNT + 1; index += 1) {
      oversizedKeys[`studio.bundle.over.${index}`] = "ok";
    }
    expect(parseStudioI18nBundleDictionary(JSON.stringify(oversizedKeys))).toBeNull();
    expect(parseStudioI18nBundleDictionary(`{"studio.a":"${"x".repeat(STUDIO_I18N_MAX_BUNDLE_CHARACTERS)}"}`)).toBeNull();
    expect(parseStudioI18nBundleDictionary('{"common.close":"Close"}')).toBeNull();
    expect(parseStudioI18nBundleDictionary(JSON.stringify({ "studio.invalid": "x".repeat(4_001) }))).toBeNull();
  });

  it("preferBundle 옵션과 기본 globalThis.fetch 경로는 단일 번들 1회로 로케일을 로드한다", async () => {
    const jaSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/public/i18n/studio/ja.json"),
      "utf8",
    );
    const jaExpected = JSON.parse(jaSource)["studio.character.hairParts.title"] as string;
    const explicitFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("/bundle-ja/i18n/studio/ja.json");
      expect(init).toEqual({ cache: "force-cache", credentials: "same-origin" });
      return new Response(jaSource);
    });

    await loadStudioI18nLocale("ja", {
      baseUrl: "/bundle-ja/",
      fetchImpl: explicitFetch as typeof fetch,
      preferBundle: true,
    });
    expect(explicitFetch).toHaveBeenCalledTimes(1);
    expect(resolveI18nValue("ja", "studio.character.hairParts.title")).toBe(jaExpected);

    const deSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/public/i18n/studio/de.json"),
      "utf8",
    );
    const deExpected = JSON.parse(deSource)["studio.character.hairParts.title"] as string;
    const ambientFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("/bundle-de/i18n/studio/de.json");
      expect(init).toEqual({ cache: "force-cache", credentials: "same-origin" });
      return new Response(deSource);
    });
    vi.stubGlobal("fetch", ambientFetch);
    try {
      await loadStudioI18nLocale("de", { baseUrl: "/bundle-de/" });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(ambientFetch).toHaveBeenCalledTimes(1);
    expect(resolveI18nValue("de", "studio.character.hairParts.title")).toBe(deExpected);
  });

  it("단일 번들이 404·네트워크 오류·파싱 실패를 내면 네임스페이스 분할 로드로 폴백한다", async () => {
    const cases: ReadonlyArray<{ locale: string; baseUrl: string; mode: "missing" | "throw" | "invalid" }> = [
      { locale: "es", baseUrl: "/bundle-es-missing/", mode: "missing" },
      { locale: "it", baseUrl: "/bundle-it-throw/", mode: "throw" },
      { locale: "vi", baseUrl: "/bundle-vi-invalid/", mode: "invalid" },
    ];
    for (const testCase of cases) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === `${testCase.baseUrl}i18n/studio/${testCase.locale}.json`) {
          if (testCase.mode === "missing") return new Response("missing", { status: 404 });
          if (testCase.mode === "throw") throw new Error("network down");
          return new Response("{invalid");
        }
        const asset = url.slice(testCase.baseUrl.length);
        return new Response(readFileSync(path.join(process.cwd(), "apps/web/public", asset), "utf8"));
      });

      await loadStudioI18nLocale(testCase.locale, {
        baseUrl: testCase.baseUrl,
        fetchImpl: fetchMock as typeof fetch,
        preferBundle: true,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1 + STUDIO_I18N_NAMESPACES.length);
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${testCase.baseUrl}i18n/studio/${testCase.locale}.json`);
      const expected = JSON.parse(
        readFileSync(
          path.resolve(process.cwd(), "apps/web/public/i18n/studio/character", `${testCase.locale}.json`),
          "utf8",
        ),
      )["studio.character.hairParts.title"] as string;
      expect(resolveI18nValue(testCase.locale, "studio.character.hairParts.title")).toBe(expected);
    }
  });

  it("keeps Studio strings out of the eagerly loaded global dictionary source", () => {
    const i18nSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/lib/i18n.ts"),
      "utf8",
    );
    const studioPageSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/domains/creator/StudioPage.tsx"),
      "utf8",
    );
    const companionSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/domains/creator/StudioToolsCompanionPage.tsx"),
      "utf8",
    );
    const creatorRoutePagesSource = readFileSync(
      path.resolve(
        process.cwd(),
        "apps/web/src/app/routes/groups/creator-route-pages.ts",
      ),
      "utf8",
    );

    expect(i18nSource).not.toMatch(/^\s+"studio\.[^"]+":/mu);
    expect(studioPageSource).not.toContain("studio-i18n");
    expect(companionSource).not.toContain("studio-i18n");
    expect(creatorRoutePagesSource).toContain("preloadStudioI18nCore()");
    expect(creatorRoutePagesSource).toContain("startStudioI18nCorePreload()");
  });
});

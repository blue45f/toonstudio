import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, afterEach, beforeEach, expect } from "vitest";
import { APP_I18N_NAMESPACES, STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import { DICT, registerI18nLocaleEntries, setAppI18nAssetSource } from "@/shared/lib/i18n";
import { parseStudioI18nDictionary, STUDIO_I18N_ASSET_LOCALES } from "@/domains/creator/localization/studio-i18n-loader";
import "@/domains/catalog/references/reference-i18n";

const WEB_PUBLIC = path.resolve(import.meta.dirname, "apps/web/public");
const EAGER_STUDIO_LOCALES = new Set<string>(["ko", "en"]);

function loadStudioLocaleEntries(locale: string): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const namespace of STUDIO_I18N_NAMESPACES) {
    const source = readFileSync(path.join(WEB_PUBLIC, "i18n", "studio", namespace, `${locale}.json`), "utf8");
    const dictionary = parseStudioI18nDictionary(source);
    if (!dictionary) throw new Error(`Invalid Studio test translation asset: ${locale}/${namespace}`);
    Object.assign(merged, dictionary);
  }
  return merged;
}

for (const locale of STUDIO_I18N_ASSET_LOCALES) {
  if (EAGER_STUDIO_LOCALES.has(locale)) {
    registerI18nLocaleEntries(locale, loadStudioLocaleEntries(locale));
    continue;
  }
  if (Object.getOwnPropertyDescriptor(DICT, locale)) continue;
  Object.defineProperty(DICT, locale, {
    configurable: true,
    enumerable: true,
    get() {
      const loaded = loadStudioLocaleEntries(locale);
      Object.defineProperty(DICT, locale, {
        value: loaded,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return loaded;
    },
  });
}

setAppI18nAssetSource(async (assetLocale) => {
  const merged: Record<string, string> = {};
  for (const namespace of APP_I18N_NAMESPACES) {
    const assetPath = path.join(WEB_PUBLIC, "i18n", "app", namespace, `${assetLocale}.json`);
    // contact/fortune/play ship only for a subset of locales (orphan key surfaces).
    if (!existsSync(assetPath)) continue;
    Object.assign(merged, JSON.parse(readFileSync(assetPath, "utf8")));
  }
  return Object.keys(merged).length > 0 ? JSON.stringify(merged) : null;
});
//
// The timer is captured here, at setup time, because a test file that installs fake timers and
// never restores them would otherwise leave this hook awaiting a `setTimeout` that never fires —
// which is exactly how the first attempt at this hung StudioCompanionReferenceDisplay for 30s.
const scheduleRealMacrotask = globalThis.setTimeout;
const PROJECT_CENTER_TEST_STORAGE_KEYS = Object.freeze([
  "toonstudio-studio-project-center:favorites:v1",
  "toonstudio-studio-project-center:recent-actions:v1",
]);

function isStudioMenubarContentTest(testPath: unknown): testPath is string {
  return typeof testPath === "string"
    && testPath.replaceAll("\\", "/").endsWith("/StudioMenubarContent.test.tsx");
}

if (typeof document !== "undefined") {
  // Pure Node suites do not need React DOM. Keep DOM cleanup and file isolation unchanged.
  const { cleanup } = await import("@testing-library/react");
  afterEach(() => {
    // Vitest does not expose its hooks as globals in this repository. Testing Library's
    // implicit auto-cleanup therefore never registers, leaving prior React roots and DOM
    // nodes alive for the next test in the same file. Always unmount explicitly.
    cleanup();
  });

  beforeEach(() => {
    // Project Center persistence is product behaviour and must remain visible to its own tests.
    // Only the broad Menubar fixture needs isolation because delegated actions in that same file
    // intentionally create recent/favourite proxy buttons with duplicate accessible names.
    if (!isStudioMenubarContentTest(expect.getState().testPath)) return;
    for (const key of PROJECT_CENTER_TEST_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
  });

  afterAll(async () => {
    await new Promise((resolve) => { scheduleRealMacrotask(resolve, 0); });
  });
}
